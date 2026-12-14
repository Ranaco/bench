/**
 * The phone's screen as a window you look through (head-coupled perspective): the scene is drawn from where your eye
 * is, onto the glass, so it stays put behind the glass as your head moves and you see round it.
 *
 * Everything is in millimetres, in the window's own frame: its middle on the glass is the origin, x to the right, y
 * up, z out of the glass towards you. The camera sits at the eye and looks straight into the glass (never turned
 * towards the middle), and its frustum is the glass's rectangle seen from the eye. That is Kooima's generalized
 * perspective projection for a screen whose axes are the camera's ("Generalized Perspective Projection", 2008).
 */

export interface Eye {
  readonly x: number;
  readonly y: number;
  /** How far in front of the glass, > 0. */
  readonly z: number;
}

export interface Glass {
  readonly width: number;
  readonly height: number;
}

/** A frustum as glFrustum (and three's `makePerspective`) takes it: the near plane's edges, from the eye. */
export interface Frustum {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly near: number;
  readonly far: number;
}

/** The closest an eye is taken to be: nearer than this, the frustum is the one from here. */
export const NEAREST_EYE = 50;

/** The frustum from `eye` through the glass, for a near plane `near` mm in front of the eye and a far one `far`. */
export function throughGlass(glass: Glass, eye: Eye, near: number, far: number): Frustum {
  const z = Math.max(eye.z, NEAREST_EYE);
  const scale = near / z;
  return {
    left: (-glass.width / 2 - eye.x) * scale,
    right: (glass.width / 2 - eye.x) * scale,
    top: (glass.height / 2 - eye.y) * scale,
    bottom: (-glass.height / 2 - eye.y) * scale,
    near,
    far,
  };
}

/** A point or direction, mm, in the desk's frame (fold.ts): x right, y up off the desk, z along it towards you. */
export type Vec = readonly [number, number, number];

/** A screen anywhere: its lower-left, lower-right and upper-left corners, as you look at it. */
export interface Screen {
  readonly lowerLeft: Vec;
  readonly lowerRight: Vec;
  readonly upperLeft: Vec;
}

/** How to draw through a screen from an eye: the frustum, and the camera's axes (its right, its up, and back out of the screen). */
export interface View {
  readonly frustum: Frustum;
  readonly right: Vec;
  readonly up: Vec;
  readonly back: Vec;
}

const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => {
  const length = Math.hypot(...a);
  return [a[0] / length, a[1] / length, a[2] / length];
};

/**
 * Kooima's generalized perspective projection: the frustum from `eye` through a screen at any angle, with the camera
 * turned square to the screen (its axes the screen's). Undefined when the eye isn't in front of the screen.
 */
export function throughScreen(screen: Screen, eye: Vec, near: number, far: number): View | undefined {
  const right = unit(minus(screen.lowerRight, screen.lowerLeft));
  const up = unit(minus(screen.upperLeft, screen.lowerLeft));
  const back = unit(cross(right, up));
  const toLowerLeft = minus(screen.lowerLeft, eye);
  // How far the eye is in front of the screen's plane.
  const distance = -dot(back, toLowerLeft);
  if (distance <= 1e-6) return undefined;
  const scale = near / distance;
  return {
    frustum: {
      left: dot(right, toLowerLeft) * scale,
      right: dot(right, minus(screen.lowerRight, eye)) * scale,
      top: dot(up, minus(screen.upperLeft, eye)) * scale,
      bottom: dot(up, toLowerLeft) * scale,
      near,
      far,
    },
    right,
    up,
    back,
  };
}
