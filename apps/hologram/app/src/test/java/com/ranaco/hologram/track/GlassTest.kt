package com.ranaco.hologram.track

import org.junit.Assert.assertEquals
import org.junit.Test

class GlassTest {
    @Test
    fun `the drawing and the camera in millimetres, from the screen's pixels per inch`() {
        // The Razr's top half: 1080 x 1240 px at 420 dpi, the camera's hole centred 54 px down from the top.
        val glass = glassOf(ScreenRect(0.0, 0.0, 1080.0, 1240.0), Pixel(540.0, 54.0), 420.0, 420.0)
        assertEquals(1080 / 420.0 * 25.4, glass.width, 1e-9)
        assertEquals(1240 / 420.0 * 25.4, glass.height, 1e-9)
        assertEquals(0.0, glass.camera.x, 1e-9)
        // 566 px above the middle.
        assertEquals(566 / 420.0 * 25.4, glass.camera.y, 1e-9)
    }

    @Test
    fun `half-folded, the whole screen splits at the fold into the upper glass and the lower half`() {
        // The Razr's inner screen, 1080 x 2640 px, folded across at 1320 px (a fold with no height of its own).
        val fold = foldOf(ScreenRect(0.0, 0.0, 1080.0, 2640.0), 1320.0, 1320.0, Pixel(540.0, 54.0), 420.0, 420.0)
        assertEquals(1320 / 420.0 * 25.4, fold.top.height, 1e-9)
        assertEquals(1320 / 420.0 * 25.4, fold.bottomHeight, 1e-9)
        assertEquals(0.5, fold.topEnd, 1e-12)
        assertEquals(0.5, fold.bottomStart, 1e-12)
        // The camera is in the upper glass, 606 px above its middle.
        assertEquals(606 / 420.0 * 25.4, fold.top.camera.y, 1e-9)
    }

    @Test
    fun `you moving right moves the eye right on the glass, and up moves it up`() {
        val glass = Glass(65.0, 75.0, GlassPoint(0.0, 34.0, 0.0))
        // The camera's picture isn't mirrored: you to your right is you to its left (camera x below 0), you higher up
        // is you higher in its picture (camera y below 0).
        val eye = inGlass(CameraPoint(-100.0, -50.0, 350.0), glass)
        assertEquals(100.0, eye.x, 1e-9)
        assertEquals(84.0, eye.y, 1e-9)
        assertEquals(350.0, eye.z, 1e-9)
    }
}
