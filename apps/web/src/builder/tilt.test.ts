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

describe('where a board point is on screen', () => {
  it('is the point the same camera reads back as that board point, on the board and at any height above it', () => {
    const camera = new TableCamera();
    camera.resize(SIZE);
    for (const pose of POSES) {
      camera.set(pose);
      for (const height of [0, 30, 120]) {
        for (const at of [
          { x: 0, y: 0 },
          { x: 140, y: -60 },
          { x: -220, y: 90 },
        ]) {
          const on = camera.screenAt(at, height);
          if (!on) throw new Error('a point in front of the camera has a place in the view');
          const back = camera.boardAt(on, height);
          expect(back.x).toBeCloseTo(at.x, 6);
          expect(back.y).toBeCloseTo(at.y, 6);
          // And it's the same map the board itself is tilted by.
          expect(on).toEqual(apply(boardToScreen(pose, SIZE, height), at));
        }
      }
      // Higher up is higher on the screen, seen from above the table.
      expect(camera.screenAt({ x: 0, y: 0 }, 120)?.y).toBeLessThan(camera.screenAt({ x: 0, y: 0 }, 0)?.y ?? -Infinity);
    }
  });

  it('is nowhere for a board point behind the camera', () => {
    const camera = new TableCamera();
    camera.resize(SIZE);
    // Leaning well back and looking along +y... the table goes on behind the camera's feet.
    camera.set({ cx: 0, cy: 0, distance: 1400, polar: 0.9, azimuth: 0 });
    // The camera stands over y = 1400 sin(0.9), about 1097: a point on the table five times as far that way is behind it.
    expect(camera.screenAt({ x: 0, y: 5500 })).toBeUndefined();
    expect(camera.screenAt({ x: 0, y: 0 })).toBeDefined();
    expect(camera.screenAt({ x: 0, y: -4000 })).toBeDefined();
  });

  it('passes on how tall a part’s model stands once the 3D parts say, and tells whoever asked when that changes', () => {
    const camera = new TableCamera();
    expect(camera.topOf('p1')).toBeUndefined();
    let told = 0;
    const stop = camera.subscribeTops(() => {
      told++;
    });
    const withdraw = camera.offerTops((part) => (part === 'p1' ? 42 : undefined));
    expect(camera.topOf('p1')).toBe(42);
    expect(camera.topOf('p2')).toBeUndefined();
    const before = camera.getTopsSeen();
    camera.topsMoved();
    expect(told).toBe(1);
    expect(camera.getTopsSeen()).toBe(before + 1);
    stop();
    camera.topsMoved();
    expect(told).toBe(1);
    withdraw();
    expect(camera.topOf('p1')).toBeUndefined();
  });
});
