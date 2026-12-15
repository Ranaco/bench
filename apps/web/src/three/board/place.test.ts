/** Models standing on the board: every pin joined, every model on the table and over its own symbol. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PartKind, PlacedPart, Rotation } from '../../builder/board';
import { CATALOG, GRID, rotate } from '../../builder/catalog';
import { cameraFrame } from '../../builder/homography';
import { keepAboveTable, pinsInWorld, place, poseOf, setPose, stemSegments, stemsOf, turnTowards } from './place';
import { MOTOR_MODELS } from '../../kinds/motor/model';
import { SUPPLIES } from '../../kit';
import { outsideBox } from '../core/model';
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
    expect(modelled.sort()).toEqual(['axle', 'battery', 'button', 'capacitor', 'diode', 'driver', 'esp32', 'joystick', 'knob', 'led', 'motor', 'powerbank', 'resistor', 'servo', 'switch', 'transistor', 'usbc', 'usbcbreakout', 'usbcplug']);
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

      it('comes apart upwards on the table: no piece goes lower than it sits, however the part is turned', () => {
        for (const rotation of ROTATIONS) {
          const part = partOf(kind, rotation, props);
          const model = kind3d.build(part.props);
          if (!model) throw new Error(`${kind} builds nothing by default`);
          const { group } = place(part, kind3d, model);
          const heights = () => {
            group.updateMatrixWorld(true);
            // (A piece that isn't in the model just now, a transistor's sketched layers, has nowhere to be.)
            return new Map(model.pieces.flatMap((piece) => model.root.getObjectByName(piece)?.getWorldPosition(new THREE.Vector3()).y ?? []).map((y, n) => [n, y] as const));
          };
          const together = heights();
          model.setExplode(1);
          group.updateMatrixWorld(true);
          keepAboveTable(model);
          for (const [piece, y] of heights()) expect(y, `piece ${String(piece)}, turned ${String(rotation)}°`).toBeGreaterThanOrEqual((together.get(piece) ?? 0) - 1e-9);
          // And put together, every piece is back where it sits.
          model.setExplode(0);
          for (const [piece, y] of heights()) expect(y, `piece ${String(piece)}, together again`).toBeCloseTo(together.get(piece) ?? 0, 9);
          model.dispose();
        }
      });

      it('takes a pin with the piece it’s on when it’s taken apart, and brings it back when it’s put together', () => {
        const part = partOf(kind, 90, props);
        const model = kind3d.build(part.props);
        if (!model) throw new Error(`${kind} builds nothing by default`);
        const together = place(part, kind3d, model).pins;
        const riding = new Map(Object.entries(kind3d.pins(part.props)).map(([partPin, modelPin]) => [partPin, model.pins.find((pin) => pin.id === modelPin)?.piece]));
        for (const piece of riding.values()) if (piece !== undefined) expect(model.pieces, `${piece} is one of its pieces`).toContain(piece);
        model.setExplode(1);
        const apart = pinsInWorld(part, kind3d, model);
        for (const [pin, at] of together) {
          const went = apart.get(pin)?.distanceTo(at) ?? Infinity;
          // A pin on a piece that lifts has gone with it; any other is where it was.
          if (riding.get(pin) === undefined) expect(went, pin).toBeLessThan(1e-9);
          else expect(went, pin).toBeGreaterThan(1);
        }
        model.setExplode(0);
        const again = pinsInWorld(part, kind3d, model);
        for (const [pin, at] of together) expect(again.get(pin)?.distanceTo(at) ?? Infinity, `${pin}, put together`).toBeLessThan(1e-9);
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
          // The box the board measures a part by: its outside, whatever is turning inside it.
          const box = outsideBox(placement.group);
          // (A model with no pins at all, a steering axle, stands on the table.)
          const intoBoard = model.pins.length > 0 && model.pins.every((pin) => pin.direction[1] === -1);
          // A model that rests on a height of its own (a steering axle: its beam, its wheels hanging below it).
          const base = kind3d.stance(part.props, model).base;
          if (intoBoard) {
            // Its pins where they go into the table, and its leads' ends below it.
            for (const [pin, at] of placement.pins) expect(at.y, pin).toBeCloseTo(0, 3);
            expect(box.min.y).toBeLessThan(0);
          } else if (base !== undefined) expect(box.min.y, 'hanging below what it rests on').toBeLessThan(0);
          else expect(box.min.y, 'its lowest point on the table').toBeCloseTo(0, 3);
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

  it('turns what a model stands beside itself across the view, front to the camera, however the part is turned and wherever it’s seen from', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      for (const azimuth of [0, 0.6, -2.2, Math.PI]) {
        const frame = cameraFrame({ cx: 0, cy: 0, distance: 900, polar: 0.9, azimuth });
        const group = new THREE.Group();
        const model = new THREE.Group();
        group.add(model);
        setPose(group, poseOf({ id: 'p', kind: 'capacitor', label: 'C1', x: 120, y: -40, rotation, props: CATALOG.capacitor.defaults }));
        // Something of the model's that points along its own x, and faces along its own z: turned as asked.
        const extra = new THREE.Group();
        model.add(extra);
        extra.rotation.y = turnTowards(model, new THREE.Vector3(...frame.right));
        extra.updateWorldMatrix(true, false);
        const turn = extra.getWorldQuaternion(new THREE.Quaternion());
        const along = new THREE.Vector3(1, 0, 0).applyQuaternion(turn);
        const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(turn);
        const said = `part turned ${String(rotation)}, seen from ${String(azimuth)}`;
        // It points to the right of the view...
        expect(along.dot(new THREE.Vector3(...frame.right)), said).toBeCloseTo(1, 9);
        // ...and its front is towards the camera, as far as anything upright can be.
        const level = new THREE.Vector3(frame.back[0], 0, frame.back[2]).normalize();
        expect(facing.dot(level), said).toBeCloseTo(1, 9);
      }
    }
  });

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

  it('has a card for every piece of every model, and no piece id shared by two different models of one kind: a kind’s cards are looked up by piece', () => {
    const settings: readonly (readonly [PartKind, PlacedPart['props']])[] = [
      ...modelled.map((kind) => [kind, CATALOG[kind].defaults] as const),
      ...SUPPLIES.map((supply) => ['battery', { supply: supply.id }] as const),
      ...MOTOR_MODELS.map((motor) => ['motor', { model: motor.id }] as const),
    ];
    const owner = new Map<string, string>();
    for (const [kind, props] of settings) {
      const kind3d = KIND3D[kind];
      const model = kind3d?.build(props);
      if (!kind3d || !model) throw new Error(`${kind} builds nothing`);
      // Two models with the very same pieces are one model twice over (a pack of two cells, and of four): they share
      // their cards rightly. Two that differ mustn't share a piece's id, or one of them shows the other's card.
      const which = model.pieces.join(' ');
      for (const piece of model.pieces) {
        expect(Object.hasOwn(kind3d.info, piece), `${kind} ${kind3d.key(props)}: ${piece} has no card`).toBe(true);
        const before = owner.get(`${kind} ${piece}`);
        expect(before === undefined || before === which, `${kind}: ${piece} is a piece of two different models (${String(before)}; ${which})`).toBe(true);
        owner.set(`${kind} ${piece}`, which);
      }
      model.dispose();
    }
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
