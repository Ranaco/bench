/** The 3D view's camera, as the board uses it to raise a part by the handle above its model. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apply, boardToScreen, type Pose, type Size } from './homography';
import { TableCamera } from './tilt';

const SIZE: Size = { width: 1180, height: 760 };
const POSES: readonly Pose[] = [
  { cx: 0, cy: 0, distance: 1400, polar: 0.9, azimuth: -0.3 },
  { cx: 120, cy: -80, distance: 900, polar: 0.5, azimuth: 2.2 },
  { cx: -300, cy: 200, distance: 2000, polar: 1.0, azimuth: 0 },
];

// No browser here: nothing glides, so there's nothing to cancel.
beforeEach(() => {
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  return () => {
    vi.unstubAllGlobals();
  };
});

describe('the height under the pointer', () => {
  it('is the height of the point on a part’s upright line that the pointer is over', () => {
    const camera = new TableCamera();
    camera.resize(SIZE);
    for (const pose of POSES) {
      camera.set(pose);
      for (const at of [
        { x: 0, y: 0 },
        { x: 140, y: -60 },
        { x: -220, y: 90 },
      ]) {
        for (const height of [0, 25, 90, 260]) {
          const pixel = apply(boardToScreen(camera.getPose(), SIZE, height), at);
          expect(camera.heightAt(pixel, at)).toBeCloseTo(height, 6);
        }
      }
    }
  });

  it('can’t be told looking straight down, where every height is under the same pixel', () => {
    const camera = new TableCamera();
    camera.resize(SIZE);
    camera.set({ cx: 0, cy: 0, distance: 1400, polar: 0, azimuth: 0 });
    expect(camera.heightAt({ x: SIZE.width / 2, y: SIZE.height / 2 }, { x: 0, y: 0 })).toBeUndefined();
  });
});
