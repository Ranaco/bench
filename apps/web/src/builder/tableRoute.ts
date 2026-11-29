import type { Point } from '../geometry';
import { routeBetween } from './route';

/**
 * Where a 3D wire runs along the table (docs/3d.md): between where it meets the table at each end, the clean square
 * route the 2D board would take, or, bent by hand, straight runs through its bends. Plain geometry: the 3D layer lays
 * the wire along it, and the board puts the handles that bend it on it.
 */

/** Where a wire meets the table at one end, and which way it leaves along it (undefined for a tap: any way). */
export interface TableEnd {
  readonly at: Point;
  readonly facing: Point | undefined;
}

/** How far a wire runs straight out of its end before it turns, drawing units: about a breadboard hole and a half. */
const STRAIGHT_OUT = 8;

/** The route along the table from one end to the other: through its bends if it has them, else the clean square one. */
export function tableRoute(a: TableEnd, b: TableEnd, path?: readonly Point[]): Point[] {
  if (path) return [a.at, ...path, b.at];
  return routeBetween(a.at, a.facing, b.at, b.facing, { a: a.facing ? STRAIGHT_OUT : 0, b: b.facing ? STRAIGHT_OUT : 0 });
}

/** Where two straight runs cross, as fractions along each, if they do (not where they only touch at an end). */
export function crossing(a0: Point, a1: Point, b0: Point, b1: Point): { readonly t: number; readonly u: number } | undefined {
  const rx = a1.x - a0.x;
  const ry = a1.y - a0.y;
  const sx = b1.x - b0.x;
  const sy = b1.y - b0.y;
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-9) return undefined;
  const qx = b0.x - a0.x;
  const qy = b0.y - a0.y;
  const t = (qx * sy - qy * sx) / denominator;
  const u = (qx * ry - qy * rx) / denominator;
  const inside = (f: number) => f > 1e-6 && f < 1 - 1e-6;
  return inside(t) && inside(u) ? { t, u } : undefined;
}
