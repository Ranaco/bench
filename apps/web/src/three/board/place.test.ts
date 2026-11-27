/** Models standing on the board: every pin joined, every model on the table and over its own symbol. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PartKind, PlacedPart, Rotation } from '../../builder/board';
import { CATALOG, GRID, rotate } from '../../builder/catalog';
import { pinsInWorld, place, poseOf, setPose, stemSegments, stemsOf } from './place';
import header from '../shells/kicad/pinheader-1x08.glb?inline';
import { KIND3D, NO_MODEL_NEEDED } from './registry';

// What reused outsides the models are built from, loaded first: here every model file is fetched from its bytes.
beforeAll(async () => {
  const binary = atob(header.slice(header.indexOf(',') + 1));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0)).buffer;
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(bytes)));
  for (const kind of Object.values(KIND3D)) await kind.preload?.({});
  vi.unstubAllGlobals();
});

const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];
const modelled = Object.keys(KIND3D) as PartKind[];

const partOf = (kind: PartKind, rotation: Rotation, props = CATALOG[kind].defaults): PlacedPart => ({ id: `${kind}-${String(rotation)}`, kind, label: 'X1', x: 100, y: 200, rotation, props });

/** The part's box on the board, turned as the part is. */
function boardBox(part: PlacedPart) {
  const { x, y, width, height } = CATALOG[part.kind].box;
  const corners = [
    { x, y },
    { x: x + width, y },
    { x, y: y + height },
    { x: x + width, y: y + height },
  ].map((corner) => rotate(corner, part.rotation));
  const xs = corners.map((c) => c.x + part.x);
  const ys = corners.map((c) => c.y + part.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

describe('a model moved with its part', () => {
  it('ends up just where a model placed there afresh would: the same pins, the same box', () => {
    for (const kind of modelled) {
      const kind3d = KIND3D[kind];
      if (!kind3d) continue;
      const from = partOf(kind, 0);
      const to = { ...from, x: from.x + 140, y: from.y - 60, rotation: 270 as Rotation };
      const model = kind3d.build(from.props);
      const fresh = kind3d.build(to.props);
      if (!model || !fresh) throw new Error(`${kind} builds nothing by default`);
      const moved = place(from, kind3d, model);
      setPose(moved.group, poseOf(to));
      const placed = place(to, kind3d, fresh);
      const pins = pinsInWorld(to, kind3d, model);
      for (const [pin, at] of placed.pins) expect(pins.get(pin)?.distanceTo(at) ?? Infinity, `${kind} ${pin}`).toBeLessThan(1e-6);
      const a = new THREE.Box3().setFromObject(moved.group);
      const b = new THREE.Box3().setFromObject(placed.group);
      expect(a.min.distanceTo(b.min) + a.max.distanceTo(b.max), kind).toBeLessThan(1e-6);
      model.dispose();
      fresh.dispose();
    }
  });

  it('lifts off the table by as much as it’s held up, its stems running down to the pads', () => {
    const kind3d = KIND3D.knob;
    if (!kind3d) throw new Error('no knob');
    const part = partOf('knob', 0);
    const model = kind3d.build(part.props);
    if (!model) throw new Error('no knob model');
    const placement = place(part, kind3d, model);
    setPose(placement.group, { ...poseOf(part), lift: 18 });
    const stems = stemsOf(part, { pins: pinsInWorld(part, kind3d, model) });
    for (const stem of stems) {
      expect(stem.from.y, stem.pin).toBeCloseTo(18, 3);
      const segments = stemSegments(stem);
      expect(segments.length, 'down to the table, then along it').toBe(12);
      expect(segments.slice(-3)).toEqual([stem.pad.x, 0, stem.pad.y]);
    }
    model.dispose();
  });
});

describe('models on the board', () => {
  it('covers every kind but ground and wire taps, by a model or by a "no model yet" marker', () => {
    expect(modelled.filter((kind) => NO_MODEL_NEEDED.has(kind))).toEqual([]);
    expect(modelled.sort()).toEqual(['battery', 'capacitor', 'driver', 'esp32', 'knob', 'motor', 'transistor']);
  });

  for (const kind of modelled) {
    const kind3d = KIND3D[kind];
    if (!kind3d) continue;
    describe(kind, () => {
      it('joins every one of the part’s pins to a pin of its model', () => {
        const model = kind3d.build(CATALOG[kind].defaults);
        if (!model) throw new Error(`${kind} builds nothing by default`);
        const map = kind3d.pins(CATALOG[kind].defaults);
        expect(Object.keys(map).sort()).toEqual(CATALOG[kind].pins.map((pin) => pin.id).sort());
        const ids = new Set(model.pins.map((pin) => pin.id));
        for (const [partPin, modelPin] of Object.entries(map)) expect(ids.has(modelPin), `${partPin} → ${modelPin}`).toBe(true);
        model.dispose();
      });

      for (const rotation of ROTATIONS) {
        it(`stands on the table, over its own symbol, turned ${String(rotation)}°`, () => {
          const part = partOf(kind, rotation);
          const model = kind3d.build(part.props);
          if (!model) throw new Error(`${kind} builds nothing by default`);
          const placement = place(part, kind3d, model);
          const box = new THREE.Box3().setFromObject(placement.group);
          const intoBoard = model.pins.every((pin) => pin.direction[1] === -1);
          if (intoBoard) {
            // Its pins where they go into the table, and its leads' ends below it.
            for (const [pin, at] of placement.pins) expect(at.y, pin).toBeCloseTo(0, 3);
            expect(box.min.y).toBeLessThan(0);
          } else expect(box.min.y, 'its lowest point on the table').toBeCloseTo(0, 3);
          // A model may reach past its symbol's box by one grid square at most (docs/3d.md §2).
          const symbol = boardBox(part);
          expect(box.min.x, 'left').toBeGreaterThanOrEqual(symbol.minX - GRID);
          expect(box.max.x, 'right').toBeLessThanOrEqual(symbol.maxX + GRID);
          expect(box.min.z, 'top').toBeGreaterThanOrEqual(symbol.minY - GRID);
          expect(box.max.z, 'bottom').toBeLessThanOrEqual(symbol.maxY + GRID);

          // Every pin gets a stem, ending on the table at that pin's place on the board.
          const stems = stemsOf(part, placement);
          expect(stems.map((stem) => stem.pin).sort()).toEqual(CATALOG[kind].pins.map((pin) => pin.id).sort());
          for (const stem of stems) {
            const points = stemSegments(stem);
            expect(points.slice(-3)).toEqual([stem.pad.x, 0, stem.pad.y]);
            expect(stem.from.y, `${stem.pin} is at or above the table`).toBeGreaterThanOrEqual(-1e-6);
          }
          model.dispose();
        });
      }
    });
  }

  it('turns a part a quarter clockwise on the board as a quarter turn about −y', () => {
    const kind3d = KIND3D.motor;
    if (!kind3d) throw new Error('no motor');
    const plain = place(partOf('motor', 0), kind3d, buildOrThrow('motor'));
    const turned = place(partOf('motor', 90), kind3d, buildOrThrow('motor'));
    // The + pin at the top of an unturned symbol is at the right of one turned a quarter clockwise.
    const plus = (placement: typeof plain) => placement.pins.get('plus') ?? new THREE.Vector3();
    expect(plus(plain).z).toBeLessThan(200);
    expect(plus(turned).x).toBeGreaterThan(100);
  });

  it('builds nothing for settings with no model yet, so they show a marker instead', () => {
    expect(KIND3D.battery?.build({ supply: '4aa' })).toBeUndefined();
    expect(KIND3D.motor?.build({ model: 'tt' })).toBeUndefined();
  });
});

function buildOrThrow(kind: PartKind) {
  const model = KIND3D[kind]?.build(CATALOG[kind].defaults);
  if (!model) throw new Error(`${kind} builds nothing`);
  return model;
}
