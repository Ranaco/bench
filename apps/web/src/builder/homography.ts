import type { Point } from '../geometry';

/**
 * The maths that turns the board into a table seen in 3D (docs/3d.md): a camera looking at the board's plane, where
 * each board point lands on screen from there, and the CSS transform that tilts the real board to match. Plain
 * numbers, no three.js: the board can tilt before the 3D parts have loaded, and the 3D view sets its own camera
 * from the same pose, so the two always agree.
 *
 * The board is the plane y = 0 of a world measured in drawing units: board (x, y) is world (x, 0, y), and up is +y.
 */

/** The camera's field of view, top to bottom, degrees. The same in every 3D view (three/stage). */
export const FOV = 30;
const HALF = Math.tan((FOV * Math.PI) / 360);

/** A size in screen pixels. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** A rectangle on the board, in drawing units. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Where the camera is: looking at the board point (cx, cy) from `distance` drawing units away, leaning `polar`
 * radians away from straight down, from `azimuth` radians round (0: from the board's bottom edge, as in 2D).
 */
export interface Pose {
  readonly cx: number;
  readonly cy: number;
  readonly distance: number;
  readonly polar: number;
  readonly azimuth: number;
}

/** A 2D view: its centre on the board, and screen pixels to a drawing unit. */
export interface FlatView {
  readonly cx: number;
  readonly cy: number;
  readonly zoom: number;
}

/** Straight down, showing exactly what the 2D view shows. */
export function viewToPose(view: FlatView, size: Size): Pose {
  return { cx: view.cx, cy: view.cy, distance: Math.max(size.height, 1) / (2 * view.zoom * HALF), polar: 0, azimuth: 0 };
}

/** The 2D view that shows what a pose looks at, at the size it shows it in the middle of the screen. */
export function poseToView(pose: Pose, size: Size): FlatView {
  return { cx: pose.cx, cy: pose.cy, zoom: Math.max(size.height, 1) / (2 * pose.distance * HALF) };
}

/** The camera's own axes and where it is, in the world. `back` points from what it looks at towards it. */
export function cameraFrame(pose: Pose) {
  const sp = Math.sin(pose.polar);
  const cp = Math.cos(pose.polar);
  const sa = Math.sin(pose.azimuth);
  const ca = Math.cos(pose.azimuth);
  const back = [sp * sa, cp, sp * ca] as const;
  return {
    eye: [pose.cx + pose.distance * back[0], pose.distance * back[1], pose.cy + pose.distance * back[2]] as const,
    right: [ca, 0, -sa] as const,
    up: [-cp * sa, sp, -cp * ca] as const,
    back,
  };
}

const dot = (a: readonly [number, number, number], b: readonly [number, number, number]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Nine numbers, row by row: a board point (x, y, 1) to a screen point, after dividing by the last row's sum. */
export type Homography = readonly [number, number, number, number, number, number, number, number, number];

/**
 * The map from board points to pixels in a view of `size`, seen from `pose`: points on the board itself, or on a level
 * `height` drawing units above it (where a part is held while it's dragged by the top of its model). Seen from the
 * camera, that level is the board seen from `height` lower down.
 */
export function boardToScreen(pose: Pose, size: Size, height = 0): Homography {
  const frame = cameraFrame(pose);
  const { right, up, back } = frame;
  const eye = [frame.eye[0], frame.eye[1] - height, frame.eye[2]] as const;
  const w = Math.max(size.width, 1);
  const h = Math.max(size.height, 1);
  // Pixels per unit of slope: the view's height spans 2 tan(fov / 2).
  const s = h / (2 * HALF);
  // In front of the camera by: -(back . (P - eye)), for P = (x, 0, y).
  const depth = [-back[0], -back[2], dot(back, eye)] as const;
  const across = [right[0], right[2], -dot(right, eye)] as const;
  const upward = [up[0], up[2], -dot(up, eye)] as const;
  return [
    (w / 2) * depth[0] + s * across[0],
    (w / 2) * depth[1] + s * across[1],
    (w / 2) * depth[2] + s * across[2],
    (h / 2) * depth[0] - s * upward[0],
    (h / 2) * depth[1] - s * upward[1],
    (h / 2) * depth[2] - s * upward[2],
    depth[0],
    depth[1],
    depth[2],
  ];
}

/** Where a homography sends a point. */
export function apply(m: Homography, point: Point): Point {
  const w = m[6] * point.x + m[7] * point.y + m[8];
  return { x: (m[0] * point.x + m[1] * point.y + m[2]) / w, y: (m[3] * point.x + m[4] * point.y + m[5]) / w };
}

/** How far in front of the camera a board point is, in drawing units: zero or less is behind it. */
export const depthOf = (m: Homography, point: Point) => m[6] * point.x + m[7] * point.y + m[8];

/** The map the other way: screen pixels back to board points. */
export function inverse(m: Homography): Homography {
  const [a, b, c, d, e, f, g, h, i] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    (e * i - f * h) / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    (f * g - d * i) / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    (d * h - e * g) / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
  ];
}

/** Screen pixels to a drawing unit at a board point: how big things there are drawn (the square root of the area's scale). */
export function scaleAt(m: Homography, point: Point): number {
  const w = m[6] * point.x + m[7] * point.y + m[8];
  const x = (m[0] * point.x + m[1] * point.y + m[2]) / w;
  const y = (m[3] * point.x + m[4] * point.y + m[5]) / w;
  const xx = (m[0] - x * m[6]) / w;
  const xy = (m[1] - x * m[7]) / w;
  const yx = (m[3] - y * m[6]) / w;
  const yy = (m[4] - y * m[7]) / w;
  return Math.sqrt(Math.abs(xx * yy - xy * yx));
}

/**
 * The patch of board in view: the box round where the screen's four corners look. Every point of it is in front
 * of the camera while the camera leans no more than MAX_POLAR, which is what lets the browser find what's under
 * the pointer on a tilted board.
 */
export function boardInView(pose: Pose, size: Size): Box {
  const back = inverse(boardToScreen(pose, size));
  const corners = [
    apply(back, { x: 0, y: 0 }),
    apply(back, { x: size.width, y: 0 }),
    apply(back, { x: size.width, y: size.height }),
    apply(back, { x: 0, y: size.height }),
  ];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The furthest the camera leans from straight down, radians: past about 65° parts of the board in view fall behind it. */
export const MAX_POLAR = (60 * Math.PI) / 180;

/**
 * The CSS transform for the board's element: laid out showing `box` at `k` pixels to a drawing unit, with its
 * top-left corner as the transform's origin, it lands where the camera sees that patch of board.
 */
export function tableTransform(m: Homography, box: Box, k: number): string {
  // Element pixel (ex, ey) is board (box.x + ex / k, box.y + ey / k).
  const a = m[0] / k;
  const b = m[1] / k;
  const c = m[0] * box.x + m[1] * box.y + m[2];
  const d = m[3] / k;
  const e = m[4] / k;
  const f = m[3] * box.x + m[4] * box.y + m[5];
  const g = m[6] / k;
  const h = m[7] / k;
  const i = m[6] * box.x + m[7] * box.y + m[8];
  const n = (value: number) => (value / i).toFixed(12);
  return `matrix3d(${n(a)}, ${n(d)}, 0, ${n(g)}, ${n(b)}, ${n(e)}, 0, ${n(h)}, 0, 0, 1, 0, ${n(c)}, ${n(f)}, 0, 1)`;
}
