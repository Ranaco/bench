package com.ranaco.hologram.track

/** A point in the glass's frame, mm: from the middle of the drawing on the screen, x right, y up, z out towards you. */
data class GlassPoint(val x: Double, val y: Double, val z: Double)

/**
 * The drawing on the real screen: how big it is, mm, and where the front camera is from its middle (on the glass, so
 * at z = 0).
 */
data class Glass(val width: Double, val height: Double, val camera: GlassPoint)

/** A rectangle on the screen, pixels. */
data class ScreenRect(val left: Double, val top: Double, val width: Double, val height: Double)

private const val MM_PER_INCH = 25.4

/**
 * The drawing's rectangle on the screen and the camera's middle (screen pixels) as millimetres, from the screen's
 * pixels per inch across and down.
 */
fun glassOf(drawing: ScreenRect, camera: Pixel, xdpi: Double, ydpi: Double): Glass {
    val mmX = MM_PER_INCH / xdpi
    val mmY = MM_PER_INCH / ydpi
    val middleX = drawing.left + drawing.width / 2
    val middleY = drawing.top + drawing.height / 2
    return Glass(drawing.width * mmX, drawing.height * mmY, GlassPoint((camera.x - middleX) * mmX, -(camera.y - middleY) * mmY, 0.0))
}

/**
 * A phone half-folded, drawn on over its whole inner screen: the upper half as a glass (the camera's in it), the
 * lower half's height, mm, and where the upper half ends and the lower starts, as shares of the drawing's height.
 */
data class FoldGlass(val top: Glass, val bottomHeight: Double, val topEnd: Double, val bottomStart: Double)

/** The drawing over the whole screen, split at the fold (its top and bottom edges, screen pixels down). */
fun foldOf(drawing: ScreenRect, foldTop: Double, foldBottom: Double, camera: Pixel, xdpi: Double, ydpi: Double): FoldGlass {
    val upper = ScreenRect(drawing.left, drawing.top, drawing.width, foldTop - drawing.top)
    val lowerHeight = drawing.top + drawing.height - foldBottom
    return FoldGlass(
        top = glassOf(upper, camera, xdpi, ydpi),
        bottomHeight = lowerHeight * MM_PER_INCH / ydpi,
        topEnd = (foldTop - drawing.top) / drawing.height,
        bottomStart = (foldBottom - drawing.top) / drawing.height,
    )
}

/**
 * An eye the front camera sees, in the glass's frame. The camera looks out of the screen at you, and the picture it
 * gives isn't mirrored: you moving to your right is you moving to its left. So its x runs against the glass's, its y
 * (down the picture) against the glass's up, and its z (out of the lens) is the glass's.
 */
fun inGlass(eye: CameraPoint, glass: Glass) = GlassPoint(glass.camera.x - eye.x, glass.camera.y - eye.y, eye.z)
