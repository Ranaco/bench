package com.ranaco.hologram.ui

import android.webkit.WebView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionOnScreen
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.ranaco.hologram.track.Glass
import com.ranaco.hologram.track.ScreenRect
import com.ranaco.hologram.track.Seen
import com.ranaco.hologram.track.Which
import java.util.Locale
import kotlin.math.abs

private val QUIET = Color(0xFFAEAEB2)
private val TEXT = Color(0xFFF2F2F7)
private val SMALL = TextStyle(color = QUIET, fontSize = 13.sp, fontFeatureSettings = "tnum")
private val CARD = Color(0xCC1C1C1E)

/** What the readouts show, besides what the camera sees. */
data class Readout(val glass: Glass?, val bottomHeight: Double?, val angle: Float?, val cameraDenied: Boolean, val which: Which = Which.BOTH)

private val EYE_NAMES = mapOf(Which.BOTH to "both eyes (between them)", Which.LEFT to "your left eye", Which.RIGHT to "your right eye")

/**
 * The app's one screen: the glass over all of it (both halves when half-folded), with nothing on top while your eyes
 * are followed. A tap shows or hides the readouts.
 *
 * @param placed where the glass is on the screen, pixels, whenever it moves.
 */
@Composable
fun Hologram(webView: WebView, seen: Seen, readout: Readout, placed: (ScreenRect) -> Unit, choose: (Which) -> Unit) {
    var showing by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { webView },
            modifier = Modifier.fillMaxSize().onGloballyPositioned { at ->
                val corner = at.positionOnScreen()
                placed(ScreenRect(corner.x.toDouble(), corner.y.toDouble(), at.size.width.toDouble(), at.size.height.toDouble()))
            },
        )
        // Over the glass, catching taps (the page needs none).
        Box(Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures { showing = !showing } })
        val lines = if (showing) details(seen, readout) else listOfNotNull(problem(seen, readout.cameraDenied))
        if (lines.isNotEmpty()) {
            Column(
                Modifier.align(Alignment.BottomCenter).padding(16.dp).fillMaxWidth().background(CARD, RoundedCornerShape(14.dp)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (line in lines) BasicText(line, style = SMALL)
                if (showing) {
                    // Each tap moves to the next: both, left, right.
                    val next = Which.entries[(readout.which.ordinal + 1) % Which.entries.size]
                    BasicText(
                        "Drawn for ${EYE_NAMES.getValue(readout.which)} · tap to change",
                        Modifier.clickable { choose(next) }.padding(vertical = 8.dp),
                        TextStyle(color = TEXT, fontSize = 15.sp),
                    )
                }
            }
        }
    }
}

/** What's wrong, if anything: shown even with the readouts hidden. */
private fun problem(seen: Seen, cameraDenied: Boolean): String? = when {
    cameraDenied -> "The camera's off, so the glass can't follow your eyes."
    seen.eye != null -> null
    seen.faceFound -> "Face found, but not your eyes"
    seen.perSecond > 0 -> "Looking for your face…"
    else -> "Starting the camera…"
}

private fun details(seen: Seen, readout: Readout): List<String> = buildList {
    add(problem(seen, readout.cameraDenied) ?: "Following your eyes · ${seen.perSecond} a second")
    seen.eye?.let { eye ->
        val across = if (abs(eye.x) < 5) "in the middle" else String.format(Locale.ROOT, "%.0f mm %s", abs(eye.x), if (eye.x > 0) "right" else "left")
        val up = String.format(Locale.ROOT, "%.0f mm %s", abs(eye.y), if (eye.y >= 0) "up" else "down")
        add(String.format(Locale.ROOT, "Your eye: %s, %s, %.1f cm from the upper glass", across, up, eye.z / 10))
    }
    readout.glass?.let { glass ->
        val lower = readout.bottomHeight?.let { String.format(Locale.ROOT, ", lower half %.1f mm", it) }.orEmpty()
        add(String.format(Locale.ROOT, "Upper glass %.1f × %.1f mm%s", glass.width, glass.height, lower))
        add(String.format(Locale.ROOT, "Camera %.1f mm above the upper glass's middle", glass.camera.y))
    }
    readout.angle?.let { add(String.format(Locale.ROOT, "Fold open %.0f°", it)) }
    add("Not paired with Bench yet: showing a test room. Tap to hide.")
}
