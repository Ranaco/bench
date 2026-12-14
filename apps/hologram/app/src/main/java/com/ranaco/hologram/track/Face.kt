package com.ranaco.hologram.track

import kotlin.math.hypot

/** A point in the upright camera image, pixels: x to the right, y down. */
data class Pixel(val x: Double, val y: Double)

/** The camera's lens, for the upright image it gives: focal lengths and principal point, in that image's pixels. */
data class Lens(val fx: Double, val fy: Double, val cx: Double, val cy: Double)

/** A point in front of the camera, mm: x to the image's right, y down the image, z out of the lens. */
data class CameraPoint(val x: Double, val y: Double, val z: Double)

/**
 * What the landmarker's points say about your eyes, in the picture: each iris's middle, how far apart they are, and
 * how wide an iris looks (pixels).
 */
data class Irises(val one: Pixel, val other: Pixel, val apart: Double, val across: Double)

/** Where your eyes are, from the points MediaPipe's face landmarker finds on a face. */
object Face {
    /**
     * The iris is about 11.7 mm across (± 0.5 mm) in most adults: "the horizontal iris diameter of the human eye
     * remains roughly constant at 11.7±0.5 mm across a wide population" (Google, "MediaPipe Iris: Real-time Iris
     * Tracking & Depth Estimation", 2020). How big it looks gives how far away it is.
     */
    const val IRIS_MM = 11.7

    /** The face mesh's points: 478 with the irises, each iris its middle and four points round its edge. */
    const val POINTS = 478
    private val IRISES = listOf(468 to listOf(469, 470, 471, 472), 473 to listOf(474, 475, 476, 477))

    /**
     * The irises in the picture; undefined without them, or with irises too small to measure. An iris's width is the
     * longer of its two lines across: an iris seen at a slant (you looking down at a phone below your eyes) is
     * squashed one way, never the other.
     */
    fun irises(points: List<Pixel>): Irises? {
        if (points.size < POINTS) return null
        val across = IRISES.map { (_, edge) -> maxOf(apart(points[edge[0]], points[edge[2]]), apart(points[edge[1]], points[edge[3]])) }.average()
        if (across < 1.0) return null
        val (one, other) = IRISES.map { (middle, _) -> points[middle] }
        return Irises(one, other, apart(one, other), across)
    }

    /** How far away the eyes are by the irises' size, mm. */
    fun depthByIris(irises: Irises, lens: Lens) = (lens.fx + lens.fy) / 2 * IRIS_MM / irises.across

    /** How far away the eyes are by how far apart they look, for eyes `spacing` mm apart, mm. */
    fun depthBySpacing(irises: Irises, lens: Lens, spacing: Double) = (lens.fx + lens.fy) / 2 * spacing / irises.apart

    /** Each eye in front of the camera, mm, both at depth `z`. */
    fun eyesAt(irises: Irises, lens: Lens, z: Double): Pair<CameraPoint, CameraPoint> {
        fun at(p: Pixel) = CameraPoint((p.x - lens.cx) * z / lens.fx, (p.y - lens.cy) * z / lens.fy, z)
        return at(irises.one) to at(irises.other)
    }

    /** Each eye's iris middle, in front of the camera, mm, both at the depth the irises' size gives. */
    fun eyes(points: List<Pixel>, lens: Lens): Pair<CameraPoint, CameraPoint>? = irises(points)?.let { eyesAt(it, lens, depthByIris(it, lens)) }

    /** The point between your eyes, in front of the camera, mm, at the depth the irises' size gives. */
    fun eye(points: List<Pixel>, lens: Lens): CameraPoint? = eyes(points, lens)?.let { (a, b) -> CameraPoint((a.x + b.x) / 2, (a.y + b.y) / 2, a.z) }

    private fun apart(a: Pixel, b: Pixel) = hypot(a.x - b.x, a.y - b.y)
}

/**
 * How far apart your eyes are, mm, learnt as you're watched. How far away you are is then read from how far apart
 * they look: they're several times further apart in the picture than an iris is wide, so a pixel's error matters
 * several times less, and you looking down at the phone doesn't squash it. What's learnt is what the iris size
 * says, as the middle (median) of the readings so far, so a few bad ones don't move it.
 */
class Spacing(private val keep: Int = 600, private val needs: Int = 30) {
    private val seen = ArrayDeque<Double>()
    private var sorted: List<Double> = emptyList()

    /** The spacing learnt so far, mm; undefined until enough readings have come. */
    val mm: Double? get() = if (seen.size >= needs) sorted[sorted.size / 2] else null

    fun learn(irises: Irises) {
        val spacing = Face.IRIS_MM * irises.apart / irises.across
        // Adults' eyes are 52 to 78 mm apart (Dodgson, "Variation and extrema of human interpupillary distance",
        // 2004): a reading outside that is a misread.
        if (spacing !in 45.0..85.0) return
        seen.addLast(spacing)
        if (seen.size > keep) seen.removeFirst()
        sorted = seen.sorted()
    }
}
