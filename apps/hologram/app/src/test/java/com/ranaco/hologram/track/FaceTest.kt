package com.ranaco.hologram.track

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FaceTest {
    // The Razr 50 Ultra's front camera, as its Camera2 lens calibration gives it (fx = fy = 2336.18 px over its
    // 3264 px active array), scaled to a 1280 px wide picture: about 916 px.
    private val lens = Lens(916.0, 916.0, 480.0, 640.0)

    /** A face whose irises are `across` px wide, their middles at (x1, y) and (x2, y). */
    private fun face(x1: Double, x2: Double, y: Double, across: Double): List<Pixel> {
        val points = MutableList(Face.POINTS) { Pixel(0.0, 0.0) }
        for ((middle, x) in listOf(468 to x1, 473 to x2)) {
            points[middle] = Pixel(x, y)
            // Round the edge: right, top, left, bottom.
            points[middle + 1] = Pixel(x + across / 2, y)
            points[middle + 2] = Pixel(x, y - across / 2)
            points[middle + 3] = Pixel(x - across / 2, y)
            points[middle + 4] = Pixel(x, y + across / 2)
        }
        return points
    }

    @Test
    fun `an iris that looks smaller is further away, by the lens`() {
        // 11.7 mm across, 916 px focal length: 30.6 px across is 350 mm away.
        val near = Face.eye(face(440.0, 520.0, 640.0, 916.0 * 11.7 / 350.0), lens)!!
        assertEquals(350.0, near.z, 1e-6)
        val far = Face.eye(face(440.0, 520.0, 640.0, 916.0 * 11.7 / 700.0), lens)!!
        assertEquals(700.0, far.z, 1e-6)
    }

    @Test
    fun `the eye between the irises is where the picture puts it, at its depth`() {
        val across = 916.0 * 11.7 / 400.0
        // The irises' middle 229 px right of and 91.6 px above the principal point, 400 mm away: 100 mm right, 40 up.
        val eye = Face.eye(face(669.0, 749.0, 640.0 - 91.6, across), lens)!!
        assertEquals(400.0, eye.z, 1e-6)
        assertEquals(229.0 * 400.0 / 916.0, eye.x, 1e-6)
        assertEquals(-40.0, eye.y, 1e-6)
    }

    @Test
    fun `each eye on its own, both at the depth the irises give`() {
        val across = 916.0 * 11.7 / 400.0
        val (one, other) = Face.eyes(face(440.0, 520.0, 640.0, across), lens)!!
        assertEquals(400.0, one.z, 1e-6)
        assertEquals(400.0, other.z, 1e-6)
        // 80 px apart at 400 mm with a 916 px focal length: 34.9 mm.
        assertEquals(80.0 * 400.0 / 916.0, other.x - one.x, 1e-6)
    }

    @Test
    fun `an iris seen at a slant is measured by its longer line across`() {
        // Seen from below, the iris is squashed to half its height: its width still gives 400 mm.
        val across = 916.0 * 11.7 / 400.0
        val points = face(440.0, 520.0, 640.0, across).toMutableList()
        for (middle in listOf(468, 473)) {
            val c = points[middle]
            points[middle + 2] = Pixel(c.x, c.y - across / 4)
            points[middle + 4] = Pixel(c.x, c.y + across / 4)
        }
        assertEquals(400.0, Face.eye(points, lens)!!.z, 1e-6)
    }

    @Test
    fun `once the eyes' spacing is learnt, depth comes from how far apart they look`() {
        // Eyes 63 mm apart at 400 mm: 144.3 px apart, irises 26.8 px across.
        val apart = 916.0 * 63.0 / 400.0
        val across = 916.0 * 11.7 / 400.0
        val spacing = Spacing(needs = 3)
        val irises = Face.irises(face(480.0 - apart / 2, 480.0 + apart / 2, 640.0, across))!!
        assertEquals(null, spacing.mm)
        repeat(3) { spacing.learn(irises) }
        assertEquals(63.0, spacing.mm!!, 1e-6)
        // Further away, they look closer together: 500 mm.
        val further = Face.irises(face(480.0 - apart * 0.4, 480.0 + apart * 0.4, 640.0, across * 0.8))!!
        assertEquals(500.0, Face.depthBySpacing(further, lens, spacing.mm!!), 1e-6)
    }

    @Test
    fun `a spacing no adult has is a misread, and isn't learnt`() {
        val spacing = Spacing(needs = 1)
        // 30 mm apart.
        spacing.learn(Face.irises(face(480.0, 480.0 + 916.0 * 30.0 / 400.0, 640.0, 916.0 * 11.7 / 400.0))!!)
        assertEquals(null, spacing.mm)
    }

    @Test
    fun `no irises, or ones too small to measure, is no eye`() {
        assertNull(Face.eye(List(468) { Pixel(0.0, 0.0) }, lens))
        assertNull(Face.eye(face(440.0, 520.0, 640.0, 0.5), lens))
    }
}
