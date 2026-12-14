package com.ranaco.hologram.track

import kotlin.math.PI
import kotlin.math.abs

/**
 * The 1€ filter (Casiez, Roussel and Vogel, "1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in
 * Interactive Systems", CHI 2012): smooths hard while the value holds still, so it doesn't jitter, and less the faster
 * it moves, so it doesn't lag.
 *
 * @param minCutoff the cut-off when still, Hz: lower is smoother.
 * @param beta how much faster movement opens it up: higher is less lag.
 * @param speedCutoff the cut-off for the speed it measures, Hz.
 */
class OneEuro(private val minCutoff: Double, private val beta: Double, private val speedCutoff: Double = 1.0) {
    private var value = 0.0
    private var at = Double.NaN

    /** How fast the value is moving, per second: smoothed, so it can be used to look ahead. */
    var speed = 0.0
        private set

    /** The smoothed value for a reading `reading` taken at `seconds`. */
    fun filter(reading: Double, seconds: Double): Double {
        if (at.isNaN() || seconds <= at) {
            value = reading
            speed = 0.0
            at = seconds
            return reading
        }
        val dt = seconds - at
        speed += alpha(speedCutoff, dt) * ((reading - value) / dt - speed)
        value += alpha(minCutoff + beta * abs(speed), dt) * (reading - value)
        at = seconds
        return value
    }

    /** Starts again: the next reading is taken as it is. */
    fun reset() {
        at = Double.NaN
    }

    // A first-order low-pass's smoothing factor for a cut-off frequency and a time step.
    private fun alpha(cutoff: Double, dt: Double): Double = 1.0 / (1.0 + 1.0 / (2 * PI * cutoff * dt))
}

/**
 * The 1€ filter on each of a point's three coordinates, able to look ahead: what a reading says is where the eye was
 * when the camera took its picture, some time ago.
 */
class PointFilter(minCutoff: Double, beta: Double, depthCutoff: Double, depthBeta: Double, speedCutoff: Double = 1.0) {
    private val x = OneEuro(minCutoff, beta, speedCutoff)
    private val y = OneEuro(minCutoff, beta, speedCutoff)
    // Depth comes from how big the iris looks, a few pixels across: far noisier, so smoothed far more.
    private val z = OneEuro(depthCutoff, depthBeta, speedCutoff)

    /**
     * The smoothed point for a reading taken at `seconds`, carried on along its speed for `ahead` seconds: across and
     * up only, as depth's speed is mostly its noise.
     */
    fun filter(point: GlassPoint, seconds: Double, ahead: Double = 0.0) = GlassPoint(
        x.filter(point.x, seconds) + x.speed * ahead,
        y.filter(point.y, seconds) + y.speed * ahead,
        z.filter(point.z, seconds),
    )

    /** How fast the point is moving across and up, mm/s, as smoothed: depth's speed is mostly noise, so 0. */
    val speed: GlassPoint get() = GlassPoint(x.speed, y.speed, 0.0)

    fun reset() {
        x.reset()
        y.reset()
        z.reset()
    }
}
