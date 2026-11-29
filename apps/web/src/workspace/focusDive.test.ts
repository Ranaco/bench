/** Where the board's view goes when a part is focused on, in 2D and in 3D. */
import { describe, expect, it } from 'vitest';
import type { PlacedPart } from '../builder/board';
import { CATALOG } from '../builder/catalog';
import { apply, boardToScreen, MAX_POLAR, poseToView, type Pose, type Size } from '../builder/homography';
import type { ModelBox } from '../builder/tilt';
import { DIVE_MS, FOCUS_CLOSEST, FOCUS_SPEED, diveView, middleOf, poseOn, viewBetween } from './focusDive';

const SIZE: Size = { width: 1200, height: 800 };
const part = (kind: PlacedPart['kind'], x: number, y: number, rotation: PlacedPart['rotation'] = 0): PlacedPart => ({ id: 'p1', kind, label: 'X1', x, y, rotation, props: CATALOG[kind].defaults });

describe('going down to a part in 2D', () => {
  it('puts the middle of its symbol in the middle of the view, turned as the part is', () => {
    const battery = part('battery', 300, -120, 90);
    const to = diveView(battery, { cx: 0, cy: 0, zoom: 0.9 }, SIZE);
    expect({ x: to.cx, y: to.cy }).toEqual(middleOf(battery));
    // Turned a quarter, its middle is somewhere else than it is unturned.
    expect(middleOf(battery)).not.toEqual(middleOf(part('battery', 300, -120, 0)));
  });

  it('goes in until the symbol takes up half the view’s shorter side', () => {
    const resistor = part('resistor', 0, 0);
    const box = CATALOG.resistor.box;
    const to = diveView(resistor, { cx: 500, cy: 500, zoom: 0.5 }, SIZE);
    expect(to.zoom * Math.max(box.width, box.height, 60)).toBeCloseTo(SIZE.height / 2, 6);
  });

  it('never goes closer than the board’s views go, and never further out than it was', () => {
    // A tiny part would want a zoom past the limit.
    expect(diveView(part('junction', 0, 0), { cx: 0, cy: 0, zoom: 1 }, { width: 4000, height: 3000 }).zoom).toBe(6);
    // Already closer than the part needs: it still goes in a little, not out.
    const board = part('esp32', 0, 0);
    expect(diveView(board, { cx: 0, cy: 0, zoom: 4 }, SIZE).zoom).toBeGreaterThan(4);
    expect(diveView(board, { cx: 0, cy: 0, zoom: 6 }, SIZE).zoom).toBe(6);
  });
});

describe('going down to a model in 3D', () => {
  const FROM: Pose = { cx: 40, cy: -30, distance: 2400, polar: (50 * Math.PI) / 180, azimuth: (-18 * Math.PI) / 180 };
  // A 9 V battery standing on the table, some way from the middle of the board.
  const BOX: ModelBox = { x: [280, 390], y: [-160, -88], up: [0, 204] };

  it('puts the middle of the model, half-way up it, in the middle of the view', () => {
    const pose = poseOn(BOX, FROM, SIZE, 0.5);
    const seen = apply(boardToScreen(pose, SIZE, 102), { x: 335, y: -124 });
    expect(seen.x).toBeCloseTo(SIZE.width / 2, 6);
    expect(seen.y).toBeCloseTo(SIZE.height / 2, 6);
  });

  it('does so however far the view leans, and however tall the model stands', () => {
    // Taken apart, the battery stands five times as tall; leaning as far back as the view goes, the camera is low.
    const tall: ModelBox = { ...BOX, up: [0, 1020] };
    for (const polar of [0, (30 * Math.PI) / 180, MAX_POLAR]) {
      for (const azimuth of [0, 1, -2.4]) {
        for (const box of [BOX, tall]) {
          const pose = poseOn(box, { ...FROM, polar, azimuth }, SIZE, 0.72);
          const seen = apply(boardToScreen(pose, SIZE, (box.up[0] + box.up[1]) / 2), { x: 335, y: -124 });
          expect(seen.x, `leaning ${String(polar)}, turned ${String(azimuth)}`).toBeCloseTo(SIZE.width / 2, 6);
          expect(seen.y, `leaning ${String(polar)}, turned ${String(azimuth)}`).toBeCloseTo(SIZE.height / 2, 6);
        }
      }
    }
    // Straight down, the camera looks at the spot under the model's middle.
    const down = poseOn(tall, { ...FROM, polar: 0 }, SIZE, 0.72);
    expect(down.cx).toBeCloseTo(335, 9);
    expect(down.cy).toBeCloseTo(-124, 9);
  });

  it('looks from the same side, as far over as before', () => {
    const pose = poseOn(BOX, FROM, SIZE, 0.5);
    expect(pose.polar).toBe(FROM.polar);
    expect(pose.azimuth).toBe(FROM.azimuth);
  });

  /** How far from the middle of the view the furthest corner of a box is drawn: 1 is at its edge. */
  const reach = (box: ModelBox, pose: Pose) => {
    let most = 0;
    for (const up of box.up) {
      for (const x of box.x) {
        for (const y of box.y) {
          const at = apply(boardToScreen(pose, SIZE, up), { x, y });
          most = Math.max(most, Math.abs(at.x - SIZE.width / 2) / (SIZE.width / 2), Math.abs(at.y - SIZE.height / 2) / (SIZE.height / 2));
        }
      }
    }
    return most;
  };

  it('is near enough that the box, corner to corner, takes up the share of the view asked for', () => {
    // The battery, and a board lying flat; taken apart, a part is given more of the view.
    const flat: ModelBox = { x: [200, 480], y: [-160, -50], up: [0, 40] };
    for (const [box, fill] of [
      [BOX, 0.5],
      [flat, 0.5],
      [flat, 0.72],
    ] as const) {
      const corner = Math.hypot(box.x[1] - box.x[0], box.y[1] - box.y[0], box.up[1] - box.up[0]);
      const pose = poseOn(box, FROM, SIZE, fill);
      expect(poseToView(pose, SIZE).zoom * corner).toBeCloseTo(SIZE.height * fill, 6);
      // All of it is inside the view at that, with room to spare.
      expect(reach(box, pose)).toBeLessThan(0.9);
    }
  });

  it('but never so near that a corner is outside the view: a tall part’s top is nearer the camera, and drawn bigger', () => {
    // A thin stack, as a capacitor taken apart is: here eleven times as tall as it is wide. By its size alone, its top would be
    // drawn off the top of the view from every lean but straight down.
    const stack: ModelBox = { x: [300, 340], y: [-140, -100], up: [0, 450] };
    const corner = Math.hypot(40, 40, 450);
    for (const polar of [(35 * Math.PI) / 180, (50 * Math.PI) / 180, MAX_POLAR]) {
      for (const azimuth of [0, 1, -2.4]) {
        const pose = poseOn(stack, { ...FROM, polar, azimuth }, SIZE, 0.72);
        const said = `leaning ${String(polar)}, turned ${String(azimuth)}`;
        expect(reach(stack, pose), said).toBeLessThanOrEqual(0.9 + 1e-9);
        expect(poseToView(pose, SIZE).zoom * corner, said).toBeLessThanOrEqual(SIZE.height * 0.72 + 1e-6);
      }
    }
    // Leaning right back, it's the corners that say how near: the one furthest out is just inside.
    expect(reach(stack, poseOn(stack, { ...FROM, polar: MAX_POLAR }, SIZE, 0.72))).toBeCloseTo(0.9, 6);
    // Straight down it's a small square, and its size says how near, as for any other part.
    expect(poseToView(poseOn(stack, { ...FROM, polar: 0 }, SIZE, 0.72), SIZE).zoom * corner).toBeCloseTo(SIZE.height * 0.72, 6);
  });

  it('backs off for a taller box: the same model taken apart', () => {
    const closed = poseOn(BOX, FROM, SIZE, 0.72);
    const apart = poseOn({ ...BOX, up: [0, 520] }, FROM, SIZE, 0.72);
    expect(apart.distance).toBeGreaterThan(closed.distance * 1.5);
    // And still has the middle of all of it in the middle of the view.
    const seen = apply(boardToScreen(apart, SIZE, 260), { x: 335, y: -124 });
    expect(seen.y).toBeCloseTo(SIZE.height / 2, 6);
  });

  it('goes closer than the board does by itself, for a small model, but only so close', () => {
    // A transistor's body: at the board's own closest (6) it would be a thumbnail.
    const small: ModelBox = { x: [0, 20], y: [0, 16], up: [0, 22] };
    const pose = poseOn(small, FROM, SIZE, 0.5);
    expect(poseToView(pose, SIZE).zoom).toBeGreaterThan(6);
    const tiny: ModelBox = { x: [0, 2], y: [0, 1], up: [0, 1.5] };
    expect(poseToView(poseOn(tiny, FROM, SIZE, 0.5), SIZE).zoom).toBeCloseTo(FOCUS_CLOSEST, 9);
    // And a model too small to see is gone down to as if it were bigger, not until it fills the view.
    const speck: ModelBox = { x: [0, 0.1], y: [0, 0.1], up: [0, 0.1] };
    expect(poseToView(poseOn(speck, FROM, { width: 300, height: 200 }, 0.5), { width: 300, height: 200 }).zoom).toBeLessThanOrEqual(200 / 10 + 1e-9);
  });
});

describe('the 2D view on its way to another', () => {
  const from = { cx: 0, cy: 100, zoom: 1 };
  const to = { cx: 200, cy: -100, zoom: 4 };

  it('starts where it was and ends where it’s going', () => {
    expect(viewBetween(from, to, 0)).toEqual(from);
    expect(viewBetween(from, to, 1)).toEqual(to);
  });

  it('zooms evenly in ratio, as the wheel does: half-way there is twice as close, not two and a half times', () => {
    const half = viewBetween(from, to, 0.5);
    expect(half.zoom).toBeCloseTo(2, 9);
    expect(half.cx).toBe(100);
    expect(half.cy).toBe(0);
  });
});

describe('the board while a part is in focus', () => {
  it('runs at a tenth of full speed, and takes about half a second to get there', () => {
    expect(FOCUS_SPEED).toBe(0.1);
    expect(DIVE_MS).toBeGreaterThanOrEqual(400);
    expect(DIVE_MS).toBeLessThanOrEqual(800);
  });
});
