/** Models standing on the board: every pin joined, every model on the table and over its own symbol. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PartKind, PlacedPart, Rotation } from '../../builder/board';
import { CATALOG, GRID, rotate } from '../../builder/catalog';
import { pinsInWorld, place, poseOf, setPose, stemSegments, stemsOf } from './place';
import { MOTOR_MODELS } from '../../kinds/motor/model';
import { SUPPLIES } from '../../kit';
import { withShellsServed } from '../shells/forTests';
import { KIND3D, NO_MODEL_NEEDED } from './registry';

// What reused outsides the models are built from, loaded first: each from its own file, by the address it's asked for.
beforeAll(() =>
  withShellsServed(async () => {
    for (const kind of Object.values(KIND3D)) await kind.preload?.({});
    // And what a kind's other settings are built from.
    await KIND3D.motor?.preload?.({ model: 'tt' });
  }),
);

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
    expect(modelled.sort()).toEqual(['battery', 'button', 'capacitor', 'diode', 'driver', 'esp32', 'knob', 'led', 'motor', 'resistor', 'servo', 'switch', 'transistor']);
  });

  // Every kind as it's first put down, and the settings that give a kind another model.
  const STANDING: readonly (readonly [name: string, kind: PartKind, props: PlacedPart['props']])[] = [
    ...modelled.map((kind) => [kind, kind, CATALOG[kind].defaults] as const),
    ['battery, 2 × AA', 'battery', { supply: 'aa' }],
    ['battery, 4 × AA', 'battery', { supply: '4aa' }],
    ['battery, 4 × AA worn', 'battery', { supply: '4aa-worn' }],
    ['battery, USB', 'battery', { supply: 'usb' }],
    ['motor, TT', 'motor', { model: 'tt' }],
  ];
  for (const [name, kind, props] of STANDING) {
    const kind3d = KIND3D[kind];
    if (!kind3d) continue;
    describe(name, () => {
      it('joins every one of the part’s pins to a pin of its model', () => {
        const model = kind3d.build(props);
        if (!model) throw new Error(`${kind} builds nothing by default`);
        const map = kind3d.pins(props);
        expect(Object.keys(map).sort()).toEqual(CATALOG[kind].pins.map((pin) => pin.id).sort());
        const ids = new Set(model.pins.map((pin) => pin.id));
        for (const [partPin, modelPin] of Object.entries(map)) expect(ids.has(modelPin), `${partPin} → ${modelPin}`).toBe(true);
        model.dispose();
      });

      // Which way round it is: a model turned end for end would still stand over its symbol, with its + over the −.
      // (A 9 V battery can't be told this way: both its snaps are at one end, as far from one pad as from the other.)
      it('is the right way round: no two of its pins would be nearer their places on the board if they swapped', () => {
        for (const rotation of ROTATIONS) {
          const part = partOf(kind, rotation, props);
          const model = kind3d.build(part.props);
          if (!model) throw new Error(`${kind} builds nothing by default`);
          const stems = stemsOf(part, place(part, kind3d, model));
          const along = (stem: (typeof stems)[number], pad: { x: number; y: number }) => Math.hypot(stem.from.x - pad.x, stem.from.z - pad.y);
          for (const [i, one] of stems.entries()) {
            for (const other of stems.slice(i + 1)) {
              const asItIs = along(one, one.pad) + along(other, other.pad);
              const swapped = along(one, other.pad) + along(other, one.pad);
              expect(asItIs, `${one.pin} and ${other.pin}, turned ${String(rotation)}°`).toBeLessThanOrEqual(swapped + 1e-6);
            }
          }
          model.dispose();
        }
      });

      for (const rotation of ROTATIONS) {
        it(`stands on the table, over its own symbol, turned ${String(rotation)}°`, () => {
          const part = partOf(kind, rotation, props);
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

  it('has a model for every supply and every motor in the kit: none shows a marker', () => {
    for (const supply of SUPPLIES) expect(KIND3D.battery?.build({ supply: supply.id }), supply.id).toBeDefined();
    for (const motor of MOTOR_MODELS) expect(KIND3D.motor?.build({ model: motor.id }), motor.id).toBeDefined();
    // And every kind of part there is, but the two that are only wiring.
    expect([...modelled, ...NO_MODEL_NEEDED].sort()).toEqual((Object.keys(CATALOG) as PartKind[]).sort());
  });
});

function buildOrThrow(kind: PartKind) {
  const model = KIND3D[kind]?.build(CATALOG[kind].defaults);
  if (!model) throw new Error(`${kind} builds nothing`);
  return model;
}
