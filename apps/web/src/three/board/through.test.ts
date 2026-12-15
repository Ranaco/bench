/** Looked through: which piece inside a part the pointer is on, and which inside pieces can be pointed at at all. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PartKind, PlacedPart } from '../../builder/board';
import { CATALOG } from '../../builder/catalog';
import { MOTOR_MODELS } from '../../kinds/motor/model';
import { SUPPLIES } from '../../kit';
import { isInside, type Model3d } from '../core/model';
import { withShellsServed } from '../shells/forTests';
import { KIND3D } from './registry';
import { insideUnder, type Meeting } from './through';

const thing = (name: string) => Object.assign(new THREE.Object3D(), { name });
/** A mesh the ray goes into at `from` and comes out of at `to`. */
const across = (object: THREE.Object3D, from: number, to: number): Meeting[] => [
  { object, distance: from },
  { object, distance: to },
];

describe('the piece inside a part that the pointer is on', () => {
  it('is nothing where the ray meets nothing', () => {
    expect(insideUnder([])).toBeUndefined();
  });

  it('is the only one there is', () => {
    const cell = thing('cell');
    expect(insideUnder(across(cell, 10, 14))).toBe(cell);
  });

  it('is the nearer of two that are one behind the other', () => {
    const [near, far] = [thing('near'), thing('far')];
    expect(insideUnder([...across(far, 20, 24), ...across(near, 10, 14)])).toBe(near);
  });

  it('is the one within another, however the meetings are ordered', () => {
    const [zinc, pin] = [thing('zinc'), thing('pin')];
    expect(insideUnder([...across(zinc, 10, 20), ...across(pin, 14, 16)])).toBe(pin);
    expect(insideUnder([...across(pin, 14, 16), ...across(zinc, 10, 20)])).toBe(pin);
  });

  it('goes as far in as there is to go', () => {
    const [ring, zinc, pin] = [thing('ring'), thing('zinc'), thing('pin')];
    expect(insideUnder([...across(ring, 10, 30), ...across(zinc, 13, 27), ...across(pin, 19, 21)])).toBe(pin);
  });

  it('stays with the outer one where the ray misses what is inside it', () => {
    const [ring, zinc] = [thing('ring'), thing('zinc')];
    expect(insideUnder(across(ring, 10, 30))).toBe(ring);
    expect(insideUnder([...across(ring, 10, 30), ...across(zinc, 40, 50)])).toBe(ring);
  });

  it('does not go through a skin to what it coats: one nearly as long along the ray is no deeper in', () => {
    const [film, rod] = [thing('film'), thing('rod')];
    expect(insideUnder([...across(film, 10, 12.4), ...across(rod, 10.02, 12.38)])).toBe(film);
  });

  it('counts a mesh the ray goes in and out of several times as one stretch', () => {
    const [coil, magnet] = [thing('coil'), thing('magnet')];
    const meetings = [...across(coil, 10, 10.2), ...across(coil, 15.8, 16), ...across(magnet, 11, 15)];
    expect(insideUnder(meetings)).toBe(magnet);
  });

  it('takes a mesh met only once (a ray that grazes it) as it comes', () => {
    const [shell, sliver] = [thing('shell'), thing('sliver')];
    expect(insideUnder([...across(shell, 10, 20), { object: sliver, distance: 15 }])).toBe(sliver);
  });
});

/** Every model that has pieces inside it: each kind, in each of the shapes its settings give it. */
const MODELS: readonly { readonly name: string; readonly kind: PartKind; readonly props: PlacedPart['props'] }[] = [
  ...(Object.keys(KIND3D) as PartKind[]).filter((kind) => kind !== 'battery' && kind !== 'motor').map((kind) => ({ name: kind, kind, props: CATALOG[kind].defaults })),
  ...SUPPLIES.map((supply) => ({ name: `battery ${supply.id}`, kind: 'battery' as const, props: { ...CATALOG.battery.defaults, supply: supply.id } })),
  ...MOTOR_MODELS.map((motor) => ({ name: `motor ${motor.id}`, kind: 'motor' as const, props: { ...CATALOG.motor.defaults, model: motor.id } })),
];

/**
 * Which way the board is looked at from, as rays going into it: straight down, and leaning back as far as the view
 * opens at (50° from straight down), from each of four sides.
 */
const LEAN = (50 * Math.PI) / 180;
const WAYS: readonly THREE.Vector3[] = [
  new THREE.Vector3(0, -1, 0),
  ...[0, 90, 180, 270].map((turn) => {
    const round = (turn * Math.PI) / 180;
    return new THREE.Vector3(-Math.sin(LEAN) * Math.sin(round), -Math.cos(LEAN), -Math.sin(LEAN) * Math.cos(round));
  }),
];
/** How many places on each inside mesh a ray is sent through, from each way. */
const PLACES = 48;

/** The pieces inside a model that some ray reaches, as the board finds them (BoardScene.pick), and those none does. */
function reached(model: Model3d): { readonly reached: Set<string>; readonly inside: Set<string> } {
  // Looked through, every finish is two-sided: a ray meets a mesh going in and coming out.
  const twoSided = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const mesh of model.pickables) mesh.material = twoSided;
  model.root.updateMatrixWorld(true);
  const insides = model.pickables.filter(isInside);
  const found = new Set<string>();
  const ray = new THREE.Raycaster();
  const at = new THREE.Vector3();
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const mesh of insides) {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const faces = (index ? index.count : position.count) / 3;
    for (let n = 0; n < PLACES; n++) {
      // The middle of one of its faces, spread evenly through them.
      const face = Math.floor(((n + 0.5) / PLACES) * faces);
      corners.forEach((corner, i) => corner.fromBufferAttribute(position, index ? index.getX(face * 3 + i) : face * 3 + i));
      at.copy(corners[0]).add(corners[1]).add(corners[2]).divideScalar(3).applyMatrix4(mesh.matrixWorld);
      for (const way of WAYS) {
        ray.set(at.clone().addScaledVector(way, -500), way);
        const within = insideUnder(ray.intersectObjects(insides, false));
        const piece = within && model.pieceOf(within);
        if (piece !== undefined) found.add(piece);
      }
    }
  }
  twoSided.dispose();
  return { reached: found, inside: new Set(insides.map((mesh) => model.pieceOf(mesh) ?? '')) };
}

/**
 * The inside pieces no ray reaches, by model: their cards are still in Focus's list of pieces, and Focus takes the
 * part apart.
 *
 * - The knob's carbon track and its wiper lie flat under the rotor, a disc that covers both from each of the five
 *   ways tried here: the pointer meets the rotor first, and they are behind it, not within it. (In the app, from
 *   where the view opens, a sweep of the pointer found the track at one place and the wiper at none.)
 *
 * Nothing else: even a resistor's rod is reached, between the turns of the film wound round it.
 */
const NOT_REACHED: Readonly<Record<string, readonly string[]>> = { knob: ['track', 'wiper'] };

describe('pointing at what is inside each part, with the board looked through', () => {
  beforeAll(() =>
    withShellsServed(async () => {
      for (const kind of Object.values(KIND3D)) await kind.preload?.({});
      await KIND3D.motor?.preload?.({ model: 'tt' });
    }),
  );

  // It grows with every model Bench has: past Vitest's 5 s when the whole check runs at once.
  it('reaches every piece inside every model, from the ways the board is looked at, but for those listed', { timeout: 15_000 }, () => {
    const missed: Record<string, string[]> = {};
    let withInsides = 0;
    for (const { name, kind, props } of MODELS) {
      const model = KIND3D[kind]?.build(props);
      if (!model) throw new Error(`${name} builds nothing`);
      const { reached: found, inside } = reached(model);
      if (inside.size > 0) withInsides++;
      const not = [...inside].filter((piece) => !found.has(piece)).sort();
      if (not.length > 0) missed[name] = not;
      model.dispose();
    }
    expect(missed).toEqual(NOT_REACHED);
    // Every model has pieces inside it, but the steering axle's: all of it is on show.
    expect(withInsides).toBe(MODELS.filter((one) => one.kind !== 'axle').length);
  });

  it('gives a card for every piece it can reach', () => {
    for (const { name, kind, props } of MODELS) {
      const kind3d = KIND3D[kind];
      const model = kind3d?.build(props);
      if (!kind3d || !model) throw new Error(`${name} builds nothing`);
      for (const mesh of model.pickables) {
        const piece = model.pieceOf(mesh);
        expect(piece !== undefined && piece in kind3d.info, `${name} ${String(piece)}`).toBe(true);
      }
      model.dispose();
    }
  });
});
