import type { Point } from '../geometry';

/**
 * Where the board is on screen: how a pointer finds a board point, and a board point its place on screen. The 2D
 * board answers with its zoom and pan. In 3D the same board lies tilted as a table (docs/3d.md), and the answers
 * come from the camera instead; everything the board does with a pointer goes through here, so it works either way.
 */
export interface TableView {
  /** The board point under a screen point. */
  toBoard(clientX: number, clientY: number): Point;
  /** Where a board point is drawn, in pixels from the canvas's top-left corner. */
  toCanvas(point: Point): Point;
  /** Screen pixels to a drawing unit at a board point: the zoom, in 2D; in 3D, less the further away it is. */
  scaleAt(point: Point): number;
}
