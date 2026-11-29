/**
 * The camera maths behind the tilted board: it must agree with three.js's own camera (which draws the 3D parts over
 * the board), be the 2D view exactly when looking straight down, and keep the whole patch of board in view in front
 * of the camera.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  apply,
  boardInView,
  boardToScreen,
  cameraFrame,
  depthOf,
  FOV,
  inverse,
  MAX_POLAR,
  poseToView,
  scaleAt,
  tableTransform,
  viewToPose,
  type Pose,
  type Size,
} from './homography';

const SIZE: Size = { width: 1180, height: 760 };
const POSES: readonly Pose[] = [
  { cx: 0, cy: 0, distance: 1400, polar: 0.4, azimuth: 0 },
  { cx: 120, cy: -80, distance: 900, polar: 0.9, azimuth: 0.7 },
  { cx: -300, cy: 200, distance: 400, polar: MAX_POLAR, azimuth: -2.4 },
  { cx: 40, cy: 10, distance: 2500, polar: 0.05, azimuth: 3.1 },
];
const POINTS = [
  { x: 0, y: 0 },
  { x: 100, y: -60 },
  { x: -260, y: 180 },
  { x: 37.5, y: 412 },
];

/** Where three's camera, set from the same pose, draws a board point (its plane is y = 0; board y is world z). */
function threeProjects(pose: Pose, size: Size, point: { x: number; y: number }, height = 0) {
  const camera = new THREE.PerspectiveCamera(FOV, size.width / size.height, 1, 100000);
  const { eye } = cameraFrame(pose);
  camera.position.set(eye[0], eye[1], eye[2]);
  camera.lookAt(pose.cx, 0, pose.cy);
  camera.updateMatrixWorld(true);
  const ndc = new THREE.Vector3(point.x, height, point.y).project(camera);
  return { x: ((ndc.x + 1) / 2) * size.width, y: ((1 - ndc.y) / 2) * size.height };
}

describe('The tilted board’s camera', () => {
  it('puts every board point where three.js’s camera does', () => {
    for (const pose of POSES) {
      const m = boardToScreen(pose, SIZE);
      for (const point of POINTS) {
        const ours = apply(m, point);
        const theirs = threeProjects(pose, SIZE, point);
        expect(ours.x).toBeCloseTo(theirs.x, 6);
        expect(ours.y).toBeCloseTo(theirs.y, 6);
      }
    }
  });

  it('does the same for a level above the board: where a part is held by the top of its model', () => {
    for (const pose of POSES) {
      for (const height of [12, 60, 140]) {
        const m = boardToScreen(pose, SIZE, height);
        for (const point of POINTS) {
          const ours = apply(m, point);
          const theirs = threeProjects(pose, SIZE, point, height);
          expect(ours.x).toBeCloseTo(theirs.x, 6);
          expect(ours.y).toBeCloseTo(theirs.y, 6);
        }
      }
    }
  });

  it('looking straight down, is the 2D view: the same centre, the same zoom, nothing turned', () => {
    const view = { cx: 140, cy: -35, zoom: 1.6 };
    const m = boardToScreen(viewToPose(view, SIZE), SIZE);
    for (const point of POINTS) {
      const at = apply(m, point);
      expect(at.x).toBeCloseTo((point.x - view.cx) * view.zoom + SIZE.width / 2, 9);
      expect(at.y).toBeCloseTo((point.y - view.cy) * view.zoom + SIZE.height / 2, 9);
      expect(scaleAt(m, point)).toBeCloseTo(view.zoom, 9);
    }
    const back = poseToView(viewToPose(view, SIZE), SIZE);
    expect(back.cx).toBe(view.cx);
    expect(back.cy).toBe(view.cy);
    expect(back.zoom).toBeCloseTo(view.zoom, 12);
  });

  it('finds the board point under a screen point: there and back again', () => {
    for (const pose of POSES) {
      const m = boardToScreen(pose, SIZE);
      const back = inverse(m);
      for (const point of POINTS) {
        const again = apply(back, apply(m, point));
        expect(again.x).toBeCloseTo(point.x, 6);
        expect(again.y).toBeCloseTo(point.y, 6);
      }
    }
  });

  it('says how big things are drawn at a point: smaller further away', () => {
    const pose = POSES[1];
    const m = boardToScreen(pose, SIZE);
    for (const point of POINTS) {
      // Against the area of a small square round the point, as drawn.
      const e = 0.01;
      const a = apply(m, { x: point.x - e, y: point.y - e });
      const b = apply(m, { x: point.x + e, y: point.y - e });
      const c = apply(m, { x: point.x - e, y: point.y + e });
      const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      expect(scaleAt(m, point)).toBeCloseTo(Math.sqrt(area) / (2 * e), 3);
    }
    const near = apply(inverse(m), { x: SIZE.width / 2, y: SIZE.height - 1 });
    const far = apply(inverse(m), { x: SIZE.width / 2, y: 1 });
    expect(scaleAt(m, near)).toBeGreaterThan(scaleAt(m, far));
  });

  it('keeps the whole patch of board in view in front of the camera, at any angle up to the furthest lean', () => {
    let closest = Infinity;
    for (const aspect of [0.5, 1, 1.6, 3]) {
      const size = { width: 800 * aspect, height: 800 };
      for (let polar = 0; polar <= MAX_POLAR + 1e-9; polar += MAX_POLAR / 6) {
        for (let azimuth = -Math.PI; azimuth < Math.PI; azimuth += Math.PI / 12) {
          const pose = { cx: 50, cy: -20, distance: 700, polar, azimuth };
          const m = boardToScreen(pose, size);
          const box = boardInView(pose, size);
          for (const corner of [
            { x: box.x, y: box.y },
            { x: box.x + box.width, y: box.y },
            { x: box.x, y: box.y + box.height },
            { x: box.x + box.width, y: box.y + box.height },
          ]) {
            closest = Math.min(closest, depthOf(m, corner) / pose.distance);
          }
          // And it does hold everything on screen: the screen's corners land inside it.
          const back = inverse(m);
          for (const [x, y] of [[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]] as const) {
            const at = apply(back, { x, y });
            expect(at.x).toBeGreaterThanOrEqual(box.x - 1e-6);
            expect(at.x).toBeLessThanOrEqual(box.x + box.width + 1e-6);
            expect(at.y).toBeGreaterThanOrEqual(box.y - 1e-6);
            expect(at.y).toBeLessThanOrEqual(box.y + box.height + 1e-6);
          }
        }
      }
    }
    // The nearest any corner of the patch comes to the camera's own plane, as a share of the camera's distance.
    expect(closest).toBeGreaterThan(0.05);
  });

  it('writes the CSS transform that lands the board’s element where the camera sees it', () => {
    const pose = POSES[1];
    const m = boardToScreen(pose, SIZE);
    const box = boardInView(pose, SIZE);
    const k = 1.75;
    const css = tableTransform(m, box, k);
    const v = css.slice(css.indexOf('(') + 1, -1).split(',').map(Number);
    expect(v).toHaveLength(16);
    // matrix3d is written column by column; z stays out of it.
    const land = (ex: number, ey: number) => {
      const w = v[3] * ex + v[7] * ey + v[15];
      return { x: (v[0] * ex + v[4] * ey + v[12]) / w, y: (v[1] * ex + v[5] * ey + v[13]) / w };
    };
    for (const point of [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
      { x: pose.cx, y: pose.cy },
    ]) {
      const expected = apply(m, point);
      const got = land((point.x - box.x) * k, (point.y - box.y) * k);
      expect(got.x).toBeCloseTo(expected.x, 4);
      expect(got.y).toBeCloseTo(expected.y, 4);
    }
    // What the camera looks at is in the middle of the screen.
    const centre = land((pose.cx - box.x) * k, (pose.cy - box.y) * k);
    expect(centre.x).toBeCloseTo(SIZE.width / 2, 4);
    expect(centre.y).toBeCloseTo(SIZE.height / 2, 4);
  });
});
