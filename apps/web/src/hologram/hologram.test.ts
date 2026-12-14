import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EyeFollow, MOST_CARRIED } from './follow';
import { eyeOnDesk, foldScreens } from './fold';
import { NEAREST_EYE, throughGlass, throughScreen, type Screen, type Vec } from './window';

const GLASS = { width: 60, height: 80 };

/** Where a point (window mm) lands on the glass, seen from `eye` through `throughGlass`'s frustum: in mm on the glass. */
function onGlass(point: THREE.Vector3, eye: { x: number; y: number; z: number }) {
  const f = throughGlass(GLASS, eye, 10, 2000);
  const camera = new THREE.Camera();
  camera.position.set(eye.x, eye.y, eye.z);
  camera.updateMatrixWorld();
  camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far);
  const ndc = point.clone().project(camera);
  return { x: (ndc.x * GLASS.width) / 2, y: (ndc.y * GLASS.height) / 2 };
}

describe('the screen as a window', () => {
  it('draws the glass’s own corners on the screen’s corners, from wherever the eye is', () => {
    for (const eye of [{ x: 0, y: 0, z: 400 }, { x: 120, y: -40, z: 250 }, { x: -60, y: 90, z: 600 }]) {
      const corner = onGlass(new THREE.Vector3(GLASS.width / 2, GLASS.height / 2, 0), eye);
      expect(corner.x).toBeCloseTo(GLASS.width / 2, 6);
      expect(corner.y).toBeCloseTo(GLASS.height / 2, 6);
      const other = onGlass(new THREE.Vector3(-GLASS.width / 2, -GLASS.height / 2, 0), eye);
      expect(other.x).toBeCloseTo(-GLASS.width / 2, 6);
      expect(other.y).toBeCloseTo(-GLASS.height / 2, 6);
    }
  });

  it('lands a point behind the glass where the line from the eye to it crosses the glass', () => {
    const eye = { x: 80, y: 30, z: 350 };
    const point = new THREE.Vector3(10, -20, -100);
    // Where the eye-to-point line crosses z = 0, by hand.
    const t = eye.z / (eye.z - point.z);
    const crossing = { x: eye.x + (point.x - eye.x) * t, y: eye.y + (point.y - eye.y) * t };
    const drawn = onGlass(point, eye);
    expect(drawn.x).toBeCloseTo(crossing.x, 6);
    expect(drawn.y).toBeCloseTo(crossing.y, 6);
  });

  it('moves a point behind the glass the way the head moves (parallax), more the deeper it is', () => {
    const shallow = new THREE.Vector3(0, 0, -20);
    const deep = new THREE.Vector3(0, 0, -150);
    const left = { x: -100, y: 0, z: 400 };
    const right = { x: 100, y: 0, z: 400 };
    const shallowShift = onGlass(shallow, right).x - onGlass(shallow, left).x;
    const deepShift = onGlass(deep, right).x - onGlass(deep, left).x;
    // Behind the glass, a point drawn shifts with the head, and further the deeper it sits.
    expect(shallowShift).toBeGreaterThan(0);
    expect(deepShift).toBeGreaterThan(shallowShift);
  });

  it('takes an eye nearer than the nearest as at the nearest', () => {
    expect(throughGlass(GLASS, { x: 0, y: 0, z: 5 }, 10, 100)).toEqual(throughGlass(GLASS, { x: 0, y: 0, z: NEAREST_EYE }, 10, 100));
  });
});

describe('the screen as a window at any angle', () => {
  /** Where a point lands in a screen's NDC square, seen from `eye` through `throughScreen`. */
  function ndc(screen: Screen, eye: Vec, point: Vec) {
    const view = throughScreen(screen, eye, 10, 5000);
    if (!view) throw new Error('eye behind the screen');
    const camera = new THREE.Camera();
    camera.position.set(...eye);
    const axes = new THREE.Matrix4().makeBasis(new THREE.Vector3(...view.right), new THREE.Vector3(...view.up), new THREE.Vector3(...view.back));
    camera.quaternion.setFromRotationMatrix(axes);
    camera.updateMatrixWorld();
    const f = view.frustum;
    camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far);
    const p = new THREE.Vector3(...point).project(camera);
    return [p.x, p.y];
  }

  it('is the upright window’s frustum for an upright screen', () => {
    const screen: Screen = { lowerLeft: [-30, -40, 0], lowerRight: [30, -40, 0], upperLeft: [-30, 40, 0] };
    const view = throughScreen(screen, [20, -10, 300], 10, 900);
    const upright = throughGlass(GLASS, { x: 20, y: -10, z: 300 }, 10, 900);
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) expect(view?.frustum[edge]).toBeCloseTo(upright[edge], 9);
  });

  it('draws a leaning screen’s corners on the screen’s corners, from anywhere in front of it', () => {
    const { top, bottom } = foldScreens({ width: 66, top: 77, bottom: 80, angle: 115 });
    const eyes: Vec[] = [
      [0, 250, 300],
      [120, 300, 200],
      [-80, 180, 420],
    ];
    for (const eye of eyes) {
      for (const screen of [top, bottom]) {
        const [x0, y0] = ndc(screen, eye, screen.lowerLeft);
        expect(x0).toBeCloseTo(-1, 6);
        expect(y0).toBeCloseTo(-1, 6);
        const [x1, y1] = ndc(screen, eye, screen.upperLeft);
        expect(x1).toBeCloseTo(-1, 6);
        expect(y1).toBeCloseTo(1, 6);
        const [x2] = ndc(screen, eye, screen.lowerRight);
        expect(x2).toBeCloseTo(1, 6);
      }
    }
  });

  it('has no view from behind a screen', () => {
    const { bottom } = foldScreens({ width: 66, top: 77, bottom: 80, angle: 90 });
    expect(throughScreen(bottom, [0, -50, 40], 10, 900)).toBeUndefined();
  });
});

describe('a phone half-folded on a desk', () => {
  it('stands the upper screen up at 90°, and lays it flat beyond the fold at 180°', () => {
    const upright = foldScreens({ width: 66, top: 77, bottom: 80, angle: 90 });
    expect(upright.top.upperLeft[1]).toBeCloseTo(77);
    expect(upright.top.upperLeft[2]).toBeCloseTo(0);
    const flat = foldScreens({ width: 66, top: 77, bottom: 80, angle: 180 });
    expect(flat.top.upperLeft[1]).toBeCloseTo(0);
    expect(flat.top.upperLeft[2]).toBeCloseTo(-77);
  });

  it('puts the camera’s eye on the desk: out from the upper screen’s middle', () => {
    const fold = { width: 66, top: 77, bottom: 80, angle: 90 };
    const eye = eyeOnDesk(fold, { x: 12, y: 0, z: 350 });
    expect(eye[0]).toBeCloseTo(12);
    expect(eye[1]).toBeCloseTo(38.5);
    expect(eye[2]).toBeCloseTo(350);
    // Leaning back 30°, the same eye is higher off the desk and less far along it.
    const leaning = eyeOnDesk({ ...fold, angle: 120 }, { x: 0, y: 0, z: 350 });
    const lean = Math.PI / 6;
    expect(leaning[1]).toBeCloseTo(38.5 * Math.cos(lean) + 350 * Math.sin(lean));
    expect(leaning[2]).toBeCloseTo(-38.5 * Math.sin(lean) + 350 * Math.cos(lean));
  });
});

describe('the eye between camera frames', () => {
  it('carries the eye on along the app’s speed, for a while, and not in depth', () => {
    const follow = new EyeFollow();
    follow.push({ x: 10, y: 5, z: 400 }, 1000, { x: 200, y: -100 });
    expect(follow.at(1000)).toEqual({ x: 10, y: 5, z: 400 });
    const later = follow.at(1020);
    expect(later?.x).toBeCloseTo(14);
    expect(later?.y).toBeCloseTo(3);
    expect(later?.z).toBe(400);
    // Past MOST_CARRIED it holds.
    expect(follow.at(5000)?.x).toBeCloseTo(10 + (200 * MOST_CARRIED) / 1000);
  });

  it('carries on along its last two samples, then holds', () => {
    const follow = new EyeFollow(1.5);
    expect(follow.at(0)).toBeUndefined();
    follow.push({ x: 0, y: 0, z: 400 }, 0);
    expect(follow.at(10)).toEqual({ x: 0, y: 0, z: 400 });
    follow.push({ x: 10, y: -4, z: 400 }, 33);
    expect(follow.at(33)?.x).toBeCloseTo(10);
    expect(follow.at(49.5)?.x).toBeCloseTo(15);
    expect(follow.at(49.5)?.y).toBeCloseTo(-6);
    // Past 1.5 frames on, it stops where it got to.
    expect(follow.at(500)?.x).toBeCloseTo(25);
    follow.reset();
    expect(follow.at(600)).toBeUndefined();
  });
});
