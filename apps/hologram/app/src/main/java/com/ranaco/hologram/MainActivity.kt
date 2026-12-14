package com.ranaco.hologram

import android.Manifest
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Bundle
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import com.google.mediapipe.tasks.core.Delegate
import com.ranaco.hologram.track.Glass
import com.ranaco.hologram.track.Pixel
import com.ranaco.hologram.track.ScreenRect
import com.ranaco.hologram.track.Seen
import com.ranaco.hologram.track.Tracker
import com.ranaco.hologram.track.Which
import com.ranaco.hologram.track.foldOf
import com.ranaco.hologram.track.glassOf
import com.ranaco.hologram.ui.GlassLink
import com.ranaco.hologram.ui.Hologram
import com.ranaco.hologram.ui.Readout
import com.ranaco.hologram.ui.glassView
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

/**
 * The fastest the screen is asked to draw. 60 a second: the eye comes 30 to 45 times a second, and drawing faster
 * took processor time the face tracker needed (on the Razr, tracking fell to under 30 a second at 120).
 */
private const val MOST_HZ = 60.5f

/** Where the eye choice is kept. */
private const val EYE = "eye"

/** The fold's angle is passed on when it has moved this far, degrees. */
private const val ANGLE_STEP = 0.5f

class MainActivity : ComponentActivity(), SensorEventListener {
    private val link = GlassLink()
    private lateinit var webView: WebView
    private lateinit var sensors: SensorManager

    /** The upper glass (the one the camera's in) as the tracker reads it, from its own thread. */
    private val glassNow = AtomicReference<Glass?>(null)
    private var seen by mutableStateOf(Seen(null, 0, false))
    private var readout by mutableStateOf(Readout(null, null, null, false))

    /** The fold across the screen, while the phone has one (half-folded or open flat). */
    private var fold: FoldingFeature? = null
    private var drawing: ScreenRect? = null

    /** The hinge's angle, degrees, while its sensor reports one, and the last passed on. */
    private var hinge: Float? = null
    private var hingeSent: Float? = null

    private val tracker by lazy {
        // The CPU, for now: on the GPU the landmarker shares the chip with the page's 3D. Debug builds can be started on
        // the GPU for comparison: `am start ... --es delegate gpu`.
        val delegate = if (BuildConfig.DEBUG && intent.getStringExtra("delegate") == "gpu") Delegate.GPU else Delegate.CPU
        Tracker(this, delegate, glassNow::get, { which }) { latest ->
            link.eye(latest.eye, latest.speed)
            runOnUiThread { seen = latest }
        }
    }

    /** Which eye the picture's drawn for: kept between runs. */
    @Volatile private var which = Which.BOTH

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startTracking() else readout = readout.copy(cameraDenied = true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        fullScreen()
        sensors = getSystemService(SensorManager::class.java)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        // A web view whose drawing process has gone can't be used again: start the screen over with a new one.
        webView = glassView(this, link) { recreate() }
        which = runCatching { Which.valueOf(getPreferences(MODE_PRIVATE).getString(EYE, null).orEmpty()) }.getOrDefault(Which.BOTH)
        readout = readout.copy(which = which)
        setContent { Hologram(webView, seen, readout, ::placed, ::choose) }
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                WindowInfoTracker.getOrCreate(this@MainActivity).windowLayoutInfo(this@MainActivity).collect { info ->
                    fold = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull { it.orientation == FoldingFeature.Orientation.HORIZONTAL }
                    relayout()
                }
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startTracking() else askCamera.launch(Manifest.permission.CAMERA)
    }

    override fun onResume() {
        super.onResume()
        sensors.getDefaultSensor(Sensor.TYPE_HINGE_ANGLE)?.let { sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME) }
    }

    override fun onPause() {
        sensors.unregisterListener(this)
        super.onPause()
    }

    override fun onDestroy() {
        tracker.stop()
        webView.destroy()
        super.onDestroy()
    }

    override fun onSensorChanged(event: SensorEvent) {
        val angle = event.values[0]
        hinge = angle
        val sent = hingeSent
        if (sent == null || abs(angle - sent) >= ANGLE_STEP) relayout()
    }

    override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

    private fun choose(eye: Which) {
        which = eye
        readout = readout.copy(which = eye)
        getPreferences(MODE_PRIVATE).edit { putString(EYE, eye.name) }
    }

    private fun startTracking() {
        lifecycleScope.launch { tracker.start(this@MainActivity) }
    }

    /** The glass has moved on the screen. */
    private fun placed(rect: ScreenRect) {
        if (rect == drawing) return
        drawing = rect
        relayout()
    }

    /**
     * Tells the page how the screen is laid out: over both halves of a fold (at the hinge sensor's angle; without
     * one, upright when half-folded and flat when open), or as one window.
     */
    private fun relayout() {
        val drawing = drawing ?: return
        val metrics = resources.displayMetrics
        val camera = cameraOnScreen()
        val fold = fold
        if (fold != null) {
            val origin = IntArray(2).also(window.decorView::getLocationOnScreen)
            val top = (origin[1] + fold.bounds.top).toDouble()
            val bottom = (origin[1] + fold.bounds.bottom).toDouble()
            val split = foldOf(drawing, top, bottom, camera, metrics.xdpi.toDouble(), metrics.ydpi.toDouble())
            val angle = hinge ?: if (fold.state == FoldingFeature.State.HALF_OPENED) 90f else 180f
            hingeSent = angle
            glassNow.set(split.top)
            readout = readout.copy(glass = split.top, bottomHeight = split.bottomHeight, angle = angle)
            link.fold(split, angle)
        } else {
            val glass = glassOf(drawing, camera, metrics.xdpi.toDouble(), metrics.ydpi.toDouble())
            glassNow.set(glass)
            readout = readout.copy(glass = glass, bottomHeight = null, angle = null)
            link.glass(glass)
        }
    }

    /**
     * The front camera's middle on the screen, pixels: the middle of the screen's cut-out for it along the top (the
     * Razr's is 90 × 108 px round the lens hole, so this is within a few millimetres; an estimate). Without one, the
     * top of the screen in the middle.
     */
    private fun cameraOnScreen(): Pixel {
        val origin = IntArray(2).also(window.decorView::getLocationOnScreen)
        val cutout = window.decorView.rootWindowInsets?.displayCutout?.boundingRects?.firstOrNull { it.top <= 0 && !it.isEmpty }
        return if (cutout != null) Pixel(origin[0] + cutout.exactCenterX().toDouble(), origin[1] + cutout.exactCenterY().toDouble()) else Pixel(resources.displayMetrics.widthPixels / 2.0, 0.0)
    }

    private fun fullScreen() {
        enableEdgeToEdge()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            // As smooth as the screen goes, up to MOST_HZ, at the size it's at now.
            val now = display.mode
            preferredDisplayModeId = display.supportedModes
                .filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight && it.refreshRate <= MOST_HZ }
                .maxByOrNull { it.refreshRate }?.modeId ?: 0
        }
        WindowCompat.getInsetsController(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }
}
