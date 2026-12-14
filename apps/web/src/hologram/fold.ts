import type { Eye, Screen, Vec } from './window';

/**
 * A phone half-folded on a desk, its fold across: the lower half lying on the desk, the upper half standing up from
 * the fold at `angle` degrees to it (180 is open flat, 90 upright). The whole inner screen is drawn on, as two
 * screens: the upper `top` mm tall, the lower `bottom`, both `width` across.
 */
export interface Fold {
  readonly width: number;
  readonly top: number;
  readonly bottom: number;
  readonly angle: number;
}

/** The two screens of a half-folded phone, in the desk's frame, and the upper one's directions up it and out of it. */
export interface FoldScreens {
  readonly top: Screen;
  readonly bottom: Screen;
  readonly upward: Vec;
  readonly outward: Vec;
}

/**
 * The desk's frame, mm: the fold's middle is the origin, x to the right, y up off the desk, z along the desk towards
 * you. The lower screen lies on it (y = 0, from the fold towards you); the upper one rises from the fold, leaning
 * back by (angle − 90°). The bend of the screen round the fold, a few millimetres, is taken as a sharp corner.
 */
export function foldScreens(fold: Fold): FoldScreens {
  const lean = ((fold.angle - 90) * Math.PI) / 180;
  const upward: Vec = [0, Math.cos(lean), -Math.sin(lean)];
  const outward: Vec = [0, Math.sin(lean), Math.cos(lean)];
  const half = fold.width / 2;
  return {
    top: { lowerLeft: [-half, 0, 0], lowerRight: [half, 0, 0], upperLeft: [-half, upward[1] * fold.top, upward[2] * fold.top] },
    // Looked at from above, the lower screen's top is at the fold.
    bottom: { lowerLeft: [-half, 0, fold.bottom], lowerRight: [half, 0, fold.bottom], upperLeft: [-half, 0, 0] },
    upward,
    outward,
  };
}

/** An eye as the camera in the upper screen gives it (window.ts: from that screen's middle), in the desk's frame. */
export function eyeOnDesk(fold: Fold, eye: Eye): Vec {
  const { upward, outward } = foldScreens(fold);
  const up = fold.top / 2 + eye.y;
  return [eye.x, upward[1] * up + outward[1] * eye.z, upward[2] * up + outward[2] * eye.z];
}
