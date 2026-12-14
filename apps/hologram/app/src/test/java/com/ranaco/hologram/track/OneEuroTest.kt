package com.ranaco.hologram.track

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.random.Random

class OneEuroTest {
    @Test
    fun `holding still, it takes the jitter out`() {
        val filter = OneEuro(minCutoff = 1.0, beta = 0.01)
        val noise = Random(7)
        var worst = 0.0
        for (frame in 0 until 600) {
            val out = filter.filter(100.0 + (noise.nextDouble() - 0.5) * 4.0, frame / 60.0)
            if (frame > 120) worst = maxOf(worst, abs(out - 100.0))
        }
        // Readings jitter ±2 mm; what comes out jitters less than half that.
        assertTrue("worst $worst", worst < 1.0)
    }

    @Test
    fun `moving, it keeps up`() {
        val filter = OneEuro(minCutoff = 1.0, beta = 0.01)
        var out = 0.0
        // A head moving 300 mm/s for half a second.
        for (frame in 0..30) out = filter.filter(frame * 5.0, frame / 60.0)
        assertTrue("lag ${150.0 - out}", 150.0 - out < 15.0)
    }

    @Test
    fun `looking ahead along its speed makes up for readings that come late`() {
        // A head moving 200 mm/s, each reading arriving 100 ms after its picture was taken.
        val plain = PointFilter(minCutoff = 1.2, beta = 0.02, depthCutoff = 0.4, depthBeta = 0.0)
        val ahead = PointFilter(minCutoff = 1.2, beta = 0.02, depthCutoff = 0.4, depthBeta = 0.0)
        var late = GlassPoint(0.0, 0.0, 0.0)
        var early = GlassPoint(0.0, 0.0, 0.0)
        for (frame in 0..40) {
            val seconds = frame / 40.0
            val reading = GlassPoint(200.0 * seconds, 0.0, 350.0)
            late = plain.filter(reading, seconds)
            early = ahead.filter(reading, seconds, ahead = 0.08)
        }
        // Where the head really is when the last reading arrives.
        val now = 200.0 * (1.0 + 0.1)
        assertTrue("plain ${now - late.x}, ahead ${now - early.x}", abs(now - early.x) < abs(now - late.x) / 2)
    }

    @Test
    fun `the first reading, and the first after a reset, come out as they are`() {
        val filter = OneEuro(minCutoff = 1.0, beta = 0.01)
        assertEquals(42.0, filter.filter(42.0, 0.0), 0.0)
        filter.filter(50.0, 0.1)
        filter.reset()
        assertEquals(-7.0, filter.filter(-7.0, 0.2), 0.0)
    }
}
