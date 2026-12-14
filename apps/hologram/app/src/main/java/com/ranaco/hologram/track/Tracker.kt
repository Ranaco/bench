package com.ranaco.hologram.track

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureRequest
import android.os.SystemClock
import android.util.Log
import android.util.Range
import android.util.Size
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.camera2.interop.cameraCharacteristics
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.lifecycle.awaitInstance
import androidx.lifecycle.LifecycleOwner
import com.ranaco.hologram.BuildConfig
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import java.util.concurrent.ExecutorService
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Which eye the picture is drawn for. A phone shows one picture to both eyes, so the trick is at its strongest with one
 * eye shut and the picture drawn for the open one; with both open, the point between them.
 */
enum class Which { BOTH, LEFT, RIGHT }

/** What the tracker last saw: your eye in the glass's frame (null: none), how many pictures a second, and whether a face was. */
data class Seen(val eye: GlassPoint?, val perSecond: Int, val faceFound: Boolean, val speed: GlassPoint? = null)

/**
 * Watches you with the front camera and says where your eye is, in the glass's frame (Glass.kt), as each picture is
 * looked at. The lens comes from the camera's own calibration (Camera2), the depth from the iris (Face.kt), and the
 * result is smoothed with the 1€ filter.
 */
class Tracker(
    private val context: Context,
    private val delegate: Delegate,
    private val glass: () -> Glass?,
    private val which: () -> Which,
    private val seen: (Seen) -> Unit,
) {
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private var landmarker: FaceLandmarker? = null
    private var provider: ProcessCameraProvider? = null

    /** The front camera's lens over its sensor's active array, pixels: fx, fy, cx, cy (cx and cy 0 if not known). */
    private var sensorLens: FloatArray? = null

    /** The lens for the upright pictures, once the first has come. */
    @Volatile private var lens: Lens? = null
    // Not yet tuned by feel. Set from what each costs in lag: a cut-off of f Hz lags by about 1/(2πf) s, so 1.5 Hz still
    // is ~110 ms, and beta 0.05 opens it to ~11 Hz (~15 ms) at 200 mm/s. The speed itself is read quickly (2.5 Hz), so
    // the filter opens as a move starts, and the look-ahead has a speed that's current. The first values (1.2 Hz,
    // 0.02, 0.4 Hz depth, 1 Hz speed) felt very laggy on the Razr.
    // Fitted to readings logged on the Razr (2026-12-10: the "Eye" log below, replayed on the PC), scoring each setting
    // by how far it put the eye from where it really was when its picture was on screen, and how much of that was
    // jitter. Raw noise there: 2.1 mm across, 1.4 mm up, 10.4 mm in depth. These were the best balance found: 13.9 mm
    // off with 5.4 mm of it jitter, against 12.0 / 8.4 for the settings before (felt very jittery) and 26.3 / 4.1 for
    // the first (felt very laggy). Depth: 1 Hz, never opened up by its own noisy speed, and never looked ahead.
    // Then smoothed more while still (1.5 Hz there still showed jitter on the Razr): 1 Hz, opening more slowly.
    private val filter = PointFilter(minCutoff = 1.0, beta = 0.01, depthCutoff = 1.0, depthBeta = 0.0, speedCutoff = 1.0)

    /** Your eyes' spacing, learnt as you're watched: what depth is read by once known. */
    private val spacing = Spacing()

    /** Readings in a row that jumped too far from the smoothed eye to believe. */
    private var unlikely = 0
    private var last: GlassPoint? = null
    private var count = 0
    private var countFrom = SystemClock.elapsedRealtime()

    @Volatile private var perSecond = 0

    private var drawnFor = Which.BOTH

    /**
     * For the log once a second: time spent turning pictures upright, how long after the camera took them they came,
     * how long the landmarker took, and how far behind the camera results are in all.
     */
    private var turningMs = 0.0
    private var arrivingMs = 0.0
    private var markingMs = 0.0
    private var behindMs = 0.0

    /** When each picture handed to the landmarker came (elapsed realtime, ms), by its timestamp. */
    private val handedAt = java.util.concurrent.ConcurrentHashMap<Long, Long>()

    suspend fun start(owner: LifecycleOwner) {
        // Made on the thread that will use it: on the GPU, MediaPipe needs the one thread throughout.
        worker.execute { landmarker = makeLandmarker() }
        val provider = ProcessCameraProvider.awaitInstance(context)
        this.provider = provider
        val front = provider.availableCameraInfos.firstOrNull { it.lensFacing == CameraSelector.LENS_FACING_FRONT } ?: return
        val analysis = analysisFor(front)
        analysis.setAnalyzer(worker, ::look)
        provider.unbindAll()
        provider.bindToLifecycle(owner, CameraSelector.DEFAULT_FRONT_CAMERA, analysis)
    }

    fun stop() {
        provider?.unbindAll()
        worker.execute {
            landmarker?.close()
            landmarker = null
        }
        worker.shutdown()
    }

    @OptIn(ExperimentalCamera2Interop::class)
    private fun analysisFor(front: CameraInfo): ImageAnalysis {
        val camera2 = front.cameraCharacteristics
        sensorLens = lensOf(camera2)
        val builder = ImageAnalysis.Builder()
            .setResolutionSelector(
                ResolutionSelector.Builder()
                    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                    .setResolutionStrategy(ResolutionStrategy(PICTURE, ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                    .build(),
            )
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            // CameraX turns the pictures upright itself, in native code: far quicker than a Bitmap turned here.
            .setOutputImageRotationEnabled(true)
        // 60 pictures a second where the camera offers it at this size (the Razr's front camera lists 60-60), else 30.
        val ranges = camera2.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES).orEmpty()
        val sixty = ranges.any { it.lower == 60 && it.upper == 60 } && fastEnough(camera2)
        // CameraX 1.7 moves capture request options to its SessionConfig API; one use case doesn't need that yet.
        @Suppress("DEPRECATION")
        Camera2Interop.Extender(builder).setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, if (sixty) Range(60, 60) else Range(30, 30))
        Log.i(TAG, "front camera: ${if (sixty) 60 else 30} a second, lens ${sensorLens?.joinToString()}")
        return builder.build()
    }

    /** Whether the camera can give pictures of this size every 1/60 s. */
    private fun fastEnough(camera2: CameraCharacteristics): Boolean {
        val map = camera2.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP) ?: return false
        val shortest = map.getOutputMinFrameDuration(ImageFormat.YUV_420_888, PICTURE)
        return shortest in 1..16_700_000L
    }

    /** The lens over the sensor's active array: its calibration if it has one, else from focal length and sensor size. */
    private fun lensOf(camera2: CameraCharacteristics): FloatArray? {
        val calibration = camera2.get(CameraCharacteristics.LENS_INTRINSIC_CALIBRATION)
        if (calibration != null && calibration[0] > 0f) return calibration
        val focal = camera2.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.firstOrNull() ?: return null
        val size = camera2.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE) ?: return null
        val pixels = camera2.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE) ?: return null
        return floatArrayOf(focal * pixels.width / size.width, focal * pixels.height / size.height, 0f, 0f, 0f)
    }

    private fun makeLandmarker(): FaceLandmarker {
        fun options(delegate: Delegate) = FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath(MODEL).setDelegate(delegate).build())
            .setRunningMode(RunningMode.LIVE_STREAM)
            .setNumFaces(1)
            .setResultListener(::found)
            .setErrorListener { error -> Log.w(TAG, "face landmarker", error) }
            .build()
        return try {
            FaceLandmarker.createFromOptions(context, options(delegate))
        } catch (error: RuntimeException) {
            Log.w(TAG, "the face landmarker can't run on $delegate; using the CPU", error)
            FaceLandmarker.createFromOptions(context, options(Delegate.CPU))
        }
    }

    /** A picture from the camera: turned upright and handed to the landmarker. */
    private fun look(image: ImageProxy) {
        image.use { picture ->
            val started = SystemClock.elapsedRealtimeNanos()
            val turns = picture.imageInfo.rotationDegrees
            if (lens == null) Log.i(TAG, "pictures ${picture.width} x ${picture.height}, still to turn $turns°")
            val upright = if (turns == 0) {
                picture.toBitmap()
            } else {
                Bitmap.createBitmap(picture.toBitmap(), 0, 0, picture.width, picture.height, Matrix().apply { postRotate(turns.toFloat()) }, false)
            }
            turningMs += (SystemClock.elapsedRealtimeNanos() - started) / 1e6
            if (lens == null) lens = uprightLens(picture, upright)
            val stamp = picture.imageInfo.timestamp / 1_000_000
            val now = SystemClock.elapsedRealtime()
            arrivingMs += now - stamp
            handedAt[stamp] = now
            landmarker?.detectAsync(BitmapImageBuilder(upright).build(), stamp)
        }
    }

    /** The lens for upright pictures: the sensor's, scaled to the picture, its axis where the calibration puts it. */
    private fun uprightLens(picture: ImageProxy, upright: Bitmap): Lens? {
        val sensor = sensorLens ?: return null
        // How much smaller the picture is than the sensor's active array.
        val toBuffer = picture.imageInfo.sensorToBufferTransformMatrix
        val ends = floatArrayOf(0f, 0f, 1000f, 0f)
        toBuffer.mapPoints(ends)
        val scale = hypot((ends[2] - ends[0]).toDouble(), (ends[3] - ends[1]).toDouble()) / 1000.0
        // Where the lens's axis meets the picture: from the calibration if it says, else the picture's middle.
        val axis = if (sensor[2] > 0f && sensor[3] > 0f) {
            val point = floatArrayOf(sensor[2], sensor[3])
            toBuffer.mapPoints(point)
            // The picture's own turn, moved back into view as Bitmap.createBitmap does.
            val turn = Matrix().apply { postRotate(picture.imageInfo.rotationDegrees.toFloat()) }
            val corners = floatArrayOf(0f, 0f, picture.width.toFloat(), picture.height.toFloat())
            turn.mapPoints(corners)
            turn.postTranslate(-minOf(corners[0], corners[2]), -minOf(corners[1], corners[3]))
            turn.mapPoints(point)
            Pixel(point[0].toDouble(), point[1].toDouble())
        } else {
            Pixel(upright.width / 2.0, upright.height / 2.0)
        }
        val fx = sensor[0] * scale
        val fy = sensor[1] * scale
        // A quarter turn swaps across and down.
        return if (picture.imageInfo.rotationDegrees % 180 != 0) Lens(fy, fx, axis.x, axis.y) else Lens(fx, fy, axis.x, axis.y)
    }

    /** What the landmarker found in a picture. */
    private fun found(result: FaceLandmarkerResult, picture: MPImage) {
        // The camera's timestamps are on the elapsed-realtime clock (the Razr's front camera reports REALTIME).
        val behind = SystemClock.elapsedRealtime() - result.timestampMs()
        behindMs += behind
        handedAt.remove(result.timestampMs())?.let { markingMs += SystemClock.elapsedRealtime() - it }
        tick()
        val face = result.faceLandmarks().firstOrNull()
        val lens = lens
        val glass = glass()
        val points = face?.map { Pixel(it.x().toDouble() * picture.width, it.y().toDouble() * picture.height) }
        val irises = points?.let(Face::irises)
        if (irises != null) spacing.learn(irises)
        val learnt = spacing.mm
        // How far away: by how far apart the eyes look, once their spacing's learnt; by the irises' size till then.
        val depth = when {
            irises == null || lens == null -> null
            learnt != null -> Face.depthBySpacing(irises, lens, learnt)
            else -> Face.depthByIris(irises, lens)
        }
        val eyes = if (irises != null && lens != null && depth != null) Face.eyesAt(irises, lens, depth) else null
        if (eyes == null || glass == null) {
            filter.reset()
            last = null
            unlikely = 0
            seen(Seen(null, perSecond, face != null))
            return
        }
        // Your left eye is the one further left on the glass.
        val (left, right) = listOf(inGlass(eyes.first, glass), inGlass(eyes.second, glass)).sortedBy { it.x }
        val wanted = which()
        if (wanted != drawnFor) filter.reset()
        drawnFor = wanted
        val eye = when (wanted) {
            Which.BOTH -> GlassPoint((left.x + right.x) / 2, (left.y + right.y) / 2, (left.z + right.z) / 2)
            Which.LEFT -> left
            Which.RIGHT -> right
        }
        // Every raw reading, for fitting the smoothing on the PC: debug builds only.
        if (BuildConfig.DEBUG) {
            val iris = irises?.let { Face.depthByIris(it, lens ?: return@let null) } ?: 0.0
            Log.v(EYE_LOG, String.format(Locale.ROOT, "%d %d %.2f %.2f %.2f %.2f %.2f %.1f", result.timestampMs(), behind, eye.x, eye.y, eye.z, irises?.apart ?: 0.0, irises?.across ?: 0.0, iris))
        }
        // A wild reading (a face misread for a frame: on the Razr once, depth leapt from 50 cm to 1 m) is skipped,
        // unless a few in a row agree: then the head really is there, and the filter starts again from it.
        val before = last
        if (before != null && unlikely < TRUST_AFTER && jumped(before, eye)) {
            unlikely += 1
            return
        }
        if (unlikely >= TRUST_AFTER) filter.reset()
        unlikely = 0
        // Part of the way to now: all of it would overshoot each time the head stops, and jitter.
        val ahead = minOf(behind, MOST_AHEAD_MS) * AHEAD_SHARE / 1000.0
        val smooth = filter.filter(eye, result.timestampMs() / 1000.0, ahead)
        last = smooth
        seen(Seen(smooth, perSecond, true, filter.speed))
    }

    /** Whether a reading is further from the smoothed eye than a head moves between two pictures. */
    private fun jumped(from: GlassPoint, to: GlassPoint) = abs(to.x - from.x) > MOST_JUMP_MM || abs(to.y - from.y) > MOST_JUMP_MM || abs(to.z - from.z) > MOST_JUMP_MM * 2

    private fun tick() {
        count += 1
        val now = SystemClock.elapsedRealtime()
        if (now - countFrom >= 1000) {
            perSecond = (count * 1000 / (now - countFrom)).toInt()
            Log.i(
                TAG,
                String.format(
                    Locale.ROOT,
                    "%d a second on %s: pictures come %.0f ms after they're taken, turning %.1f ms, landmarks %.0f ms; %.0f ms behind in all",
                    perSecond, delegate, arrivingMs / count, turningMs / count, markingMs / count, behindMs / count,
                ),
            )
            // Pictures the landmarker dropped never come back.
            handedAt.keys.removeIf { it < now - 2000 }
            turningMs = 0.0
            arrivingMs = 0.0
            markingMs = 0.0
            behindMs = 0.0
            count = 0
            countFrom = now
        }
    }

    private companion object {
        const val TAG = "Tracker"
        const val EYE_LOG = "Eye"

        /**
         * The most a head moves between two readings, mm (a fast head turn is about 1 m/s, ~25 mm at 40 a second; this
         * allows three times that), and how many unlikely readings in a row are believed.
         */
        const val MOST_JUMP_MM = 75.0
        const val TRUST_AFTER = 3
        const val MODEL = "face_landmarker.task"

        /**
         * The picture asked for. The landmarker looks at the face cropped to 256 × 256, so a face that fills a quarter
         * of this picture's width loses nothing, and a smaller picture is quicker to turn upright.
         */
        val PICTURE = Size(640, 480)

        /** How far ahead the eye is carried, as a share of how far behind the camera the result is, and at most (ms). */
        const val AHEAD_SHARE = 0.4
        const val MOST_AHEAD_MS = 150L
    }
}
