import * as THREE from 'three';
import type { PlacedPart } from '../../builder/board';
import { pinAt } from '../../builder/catalog';
import type { Point } from '../../geometry';
import { outsideBox, type Model3d } from '../core/model';
import { modelProps, type Kind3d } from './kind3d';
import { UNITS_PER_MM } from './scale';

/**
 * Where a model stands on the board (docs/3d.md). The world is the board's: drawing units, the board's (x, y) at
 * world (x, 0, y), y up. A part's group is at its middle, turned as the part is (a quarter turn clockwise on the
 * board is a quarter turn about −y) and scaled from millimetres; inside it, its stance turns the model and sets it
 * on the table.
 *
 * A model whose pins all go down into a board (a knob, a capacitor) sits as it would on one: its pins where they
 * enter the table, and its leads' ends below it, where the table hides them (the 3D view cuts everything below the
 * table away). Any other model (a motor, a battery) rests on its lowest point.
 */
export interface Placement {
  /** Put in the scene: everything below it moves with the part. */
  readonly group: THREE.Group;
  /** The model's pins in the world, by the part's own pin ids. */
  readonly pins: ReadonlyMap<string, THREE.Vector3>;
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Stands a model over its part. */
export function place(part: PlacedPart, kind: Kind3d, model: Model3d): Placement {
  const stance = new THREE.Group();
  const how = kind.stance(modelProps(part), model);
  stance.rotation.set(...how.euler);
  stance.add(model.root);
  // Lowered onto the table, with the chosen point (or the middle of its footprint) over the part's middle.
  const holder = new THREE.Group();
  holder.add(stance);
  holder.updateWorldMatrix(true, true);
  const box = outsideBox(stance);
  // On a circuit board, the middle of its legs goes over the part's middle: its footprint's, so its legs are in the
  // holes its footprint is in (layout/footprints.ts).
  const at =
    part.onBoard !== undefined && model.pins.length > 0
      ? legsMiddle(model, stance)
      : how.at
        ? new THREE.Vector3(...how.at).applyEuler(stance.rotation)
        : box.getCenter(new THREE.Vector3());
  stance.position.set(-at.x, -(how.base ?? seatOf(model, stance, box)), -at.z);
  holder.remove(stance);

  const group = new THREE.Group();
  group.name = part.id;
  group.scale.setScalar(UNITS_PER_MM);
  group.add(stance);
  setPose(group, poseOf(part));
  return { group, pins: pinsInWorld(part, kind, model) };
}

/**
 * Where a placed model is on the table: over the board point (x, y), turned `angle` radians clockwise as seen from
 * above (a part's rotation), and lifted `lift` drawing units off the table (while it's held).
 */
export interface Pose3d {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly lift: number;
}

/** Where a part's model goes, resting on the table. */
export const poseOf = (part: PlacedPart): Pose3d => ({ x: part.x, y: part.y, angle: toRadians(part.rotation), lift: 0 });

/** Moves a placed model's group: a quarter turn clockwise on the board is a quarter turn about −y. */
export function setPose(group: THREE.Group, pose: Pose3d): void {
  group.position.set(pose.x, pose.lift, pose.y);
  group.rotation.y = -pose.angle;
  group.updateWorldMatrix(true, true);
}

/**
 * How far round its own upright a standing model has to turn something that points along its own x (a foil pulled
 * out of a roll, a sketch stood beside it) for it to point along `across` instead: a level direction in the world,
 * the right-hand side of the view. Its front (its own z) is then towards whoever is looking. Turning by t about the
 * upright takes x to (cos t, 0, -sin t).
 */
export function turnTowards(model: THREE.Object3D, across: THREE.Vector3): number {
  model.updateWorldMatrix(true, false);
  const own = across.clone().applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()).invert());
  return Math.atan2(-own.z, own.x);
}

/** Which way each of the model's pins points in the world (along it, towards its end), by the part's own pin ids. */
export function pinDirectionsInWorld(part: PlacedPart, kind: Kind3d, model: Model3d): Map<string, THREE.Vector3> {
  const byModelId = new Map(model.pins.map((pin) => [pin.id, pin]));
  const directions = new Map<string, THREE.Vector3>();
  for (const [partPin, modelPin] of Object.entries(kind.pins(modelProps(part)))) {
    const pin = byModelId.get(modelPin);
    if (pin) directions.set(partPin, new THREE.Vector3(...pin.direction).transformDirection(model.root.matrixWorld));
  }
  return directions;
}

/** The model's pins in the world, by the part's own pin ids, wherever its group is now. */
export function pinsInWorld(part: PlacedPart, kind: Kind3d, model: Model3d): Map<string, THREE.Vector3> {
  const byModelId = new Map(model.pins.map((pin) => [pin.id, pin]));
  const pins = new Map<string, THREE.Vector3>();
  for (const [partPin, modelPin] of Object.entries(kind.pins(modelProps(part)))) {
    const pin = byModelId.get(modelPin);
    if (!pin) continue;
    const at = model.root.localToWorld(new THREE.Vector3(...pin.at));
    // On a piece that has lifted away (the part is taken apart): as far from where it was as its piece is.
    const lifted = pin.piece === undefined ? undefined : liftedBy(model, pin.piece);
    pins.set(partPin, lifted ? at.add(lifted) : at);
  }
  return pins;
}

/**
 * On a table, nothing comes apart downwards. A model is drawn to come apart in a view of its own, where a piece can
 * come off underneath (a motor's end cap and terminals, off the back of it): standing on the board, underneath is
 * under the table, where nothing is drawn. So once a standing model has been taken apart some way (`setExplode`),
 * any piece of it that has moved down is moved as far up instead.
 */
export function keepAboveTable(model: Model3d): void {
  for (const piece of model.pieces) {
    const lifted = liftedBy(model, piece);
    if (lifted && lifted.y < -1e-9) model.root.getObjectByName(piece)?.position.negate();
  }
}

/**
 * How far one of a model's pieces is from where it sits when the part is together, in the world: nothing, unless
 * the part is taken apart and that piece is one that lifts.
 */
function liftedBy(model: Model3d, piece: string): THREE.Vector3 | undefined {
  const group = model.root.getObjectByName(piece);
  const holder = group?.parent;
  if (!group || !holder || group.position.lengthSq() === 0) return undefined;
  holder.updateWorldMatrix(true, false);
  return holder.localToWorld(group.position.clone()).sub(holder.localToWorld(new THREE.Vector3()));
}

/** The middle of a model's pins, in the holder its stance stands in. */
function legsMiddle(model: Model3d, stance: THREE.Group): THREE.Vector3 {
  const sum = new THREE.Vector3();
  for (const pin of model.pins) sum.add(stance.localToWorld(new THREE.Vector3(...pin.at).applyMatrix4(model.root.matrix)));
  return sum.divideScalar(model.pins.length);
}

const DOWN = new THREE.Vector3(0, -1, 0);

/** The height, in the turned model, that goes on the table: its pins' if they all point down into it, else its bottom. */
function seatOf(model: Model3d, stance: THREE.Group, box: THREE.Box3): number {
  const turned = (v: readonly [number, number, number]) => new THREE.Vector3(...v).applyEuler(stance.rotation);
  const intoBoard = model.pins.length > 0 && model.pins.every((pin) => turned(pin.direction).dot(DOWN) > 0.999);
  if (!intoBoard) return box.min.y;
  return Math.min(...model.pins.map((pin) => stance.localToWorld(new THREE.Vector3(...pin.at).applyMatrix4(model.root.matrix)).y));
}

/** A stem: from a model's pin straight down to the table, then along it to the pin's place on the board. */
export interface Stem {
  readonly part: string;
  readonly pin: string;
  readonly from: THREE.Vector3;
  readonly pad: Point;
}

/** The stems joining a placed model to its part's pins on the board. */
export function stemsOf(part: PlacedPart, placement: Pick<Placement, 'pins'>): Stem[] {
  return [...placement.pins].map(([pin, from]) => ({ part: part.id, pin, from, pad: pinAt(part, pin) }));
}

/** A stem as line segments, three numbers to a point: up to two segments (a pin already on the table has one). */
export function stemSegments(stem: Stem): number[] {
  const { from, pad } = stem;
  const down = from.y > 1e-6 ? [from.x, from.y, from.z, from.x, 0, from.z] : [];
  return [...down, from.x, 0, from.z, pad.x, 0, pad.y];
}
