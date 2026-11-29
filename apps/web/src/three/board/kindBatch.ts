import * as THREE from 'three';
import { isInside } from '../core/model';

/**
 * Parts at rest, drawn together (docs/3d.md). A model is dozens of small meshes, and a graphics card is told about
 * each one separately: a board of a hundred parts is thousands of those, and telling it is what takes the time, far
 * more than the drawing. But a board is mostly many of the same few parts. So every part of one kind that's just
 * standing there is drawn in one go with the others of its kind: each piece's shape once, with a list of where every
 * part's copy of it goes ("instancing").
 *
 * It's only a way of drawing. Each part still has its own model, which is what's pointed at, and what says where its
 * pieces are; a part being pointed at, picked, held or moved is drawn from that model itself, as ever, so it can glow
 * and move on its own.
 *
 * A copy can only be of the same shape. A part one of whose pieces has a shape of its own just now (a knob's model
 * redraws two arcs inside it as it turns) isn't drawn here while that piece shows: `show` says so, and the part is
 * drawn from its own model instead.
 *
 * A copy does take its own part's *colour*: each piece's copies are drawn in the colour that part's model has that
 * piece in just now, so an LED that's lit (its light is a piece, coloured by how bright it is) rests with the dark
 * ones. Nothing else of a finish is followed: a model that changed how rough or see-through a piece was would have
 * to be drawn on its own.
 *
 * The whole board can be looked at another way (for heat: heatLook.ts), every piece in a plain finish instead of its
 * own. Then the copies wear that finish too (`setLook`), still each in the colour its own part's model has the piece
 * in, and go back to their own when it's taken off.
 */

/**
 * The finishes a batch's copies wear in place of their own: one for a piece seen from outside only, one for a piece
 * seen from both sides (a can with no lid). Both white: each copy is drawn in its own part's colour.
 */
export interface BatchLook {
  readonly oneSided: THREE.Material;
  readonly twoSided: THREE.Material;
}

/** How many parts a batch has room for to begin with; it doubles when it's full. */
const ROOM = 8;

/** Nowhere and no size: where a piece goes that isn't to be drawn. */
const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * A model's meshes, in the order they're found in it (the same for every model built the same way), or undefined if
 * it holds anything that can't be drawn as copies of one shape: lines, points, sprites, a mesh that bends or already
 * holds copies. Such a model is always drawn on its own.
 */
export function piecesOf(root: THREE.Object3D): THREE.Mesh[] | undefined {
  const meshes: THREE.Mesh[] = [];
  /** How many things it holds that can't be drawn as copies. */
  let others = 0;
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh || object instanceof THREE.SkinnedMesh || object instanceof THREE.BatchedMesh) others += 1;
    else if (object instanceof THREE.Mesh) {
      if ((object.morphTargetInfluences?.length ?? 0) > 0) others += 1;
      meshes.push(object as THREE.Mesh);
    } else if (object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite) others += 1;
  });
  return others === 0 && meshes.length > 0 ? meshes : undefined;
}

/** A shape, to tell it from another: how many corners and triangle corners it has, and the box round it. */
type Shape = readonly number[];

function shapeOf(geometry: THREE.BufferGeometry): Shape {
  const corners = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!corners || corners.count === 0) return [0, geometry.getIndex()?.count ?? 0];
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  return [corners.count, geometry.getIndex()?.count ?? 0, ...box.min.toArray(), ...box.max.toArray()];
}

const sameShape = (a: Shape, b: Shape) => a.length === b.length && a.every((value, i) => Math.abs(value - b[i]) < 1e-4);

/** The colour of a piece that has one finish with a colour of its own (every piece but one with a finish per face). */
function colourOf(mesh: THREE.Mesh): THREE.Color | undefined {
  const finish = mesh.material;
  if (Array.isArray(finish)) return undefined;
  const colour: unknown = (finish as { color?: unknown }).color;
  return colour instanceof THREE.Color ? colour : undefined;
}

const WHITE = new THREE.Color(1, 1, 1);

/**
 * Whether a piece is light, not a thing: its finish adds its colour to what's behind it (an LED's glow). Light casts
 * no shadow, and none falls on it.
 */
export function isLight(material: THREE.Material | THREE.Material[]): boolean {
  return !Array.isArray(material) && material.blending === THREE.AdditiveBlending;
}

/**
 * Whether a piece isn't a thing but something laid over one: light, or a see-through print (the marking on a
 * transistor's face). Looked at for heat there's nothing of it to draw.
 */
export function isOverlay(material: THREE.Material | THREE.Material[]): boolean {
  if (Array.isArray(material)) return false;
  return isLight(material) || (material.transparent && (material as { map?: THREE.Texture | null }).map != null);
}

/** Whether a piece is seen from both sides: any of its finishes says so. */
export function isTwoSided(material: THREE.Material | THREE.Material[]): boolean {
  return (Array.isArray(material) ? material : [material]).some((one) => one.side === THREE.DoubleSide);
}

/** Whether an object is drawn: neither it nor anything it's inside is hidden. */
function shown(object: THREE.Object3D): boolean {
  for (let at: THREE.Object3D | null = object; at !== null; at = at.parent) if (!at.visible) return false;
  return true;
}

/** Every resting part of one kind: one mesh of copies for each piece of its model. */
export class KindBatch {
  /** How many meshes a model of this kind has: a part whose model has another number isn't one of these. */
  readonly pieces: number;
  private copies: THREE.InstancedMesh[];
  /** The shape of each piece, as copied. */
  private readonly shapes: Shape[];
  /** Whether each piece's copies take their own part's colour. */
  private readonly coloured: boolean[];
  /** Each piece's own finish: what its copies wear unless the board is looked at another way. */
  private readonly finishes: (THREE.Material | THREE.Material[])[];
  /** Whether each piece is inside its part (core/model.ts, `isInside`): its copies are drawn only when looked through. */
  private readonly inside: boolean[];
  /** What the copies wear instead, while it is; and whether the board is being looked through. */
  private look: BatchLook | undefined;
  private through = false;
  private room = ROOM;
  /** Places handed out so far, and those handed back since. */
  private places = 0;
  private readonly free: number[] = [];
  private readonly owned: { dispose(): void }[] = [];

  /**
   * `model` is any one part's meshes: the batch takes copies of their shapes and finishes for itself, so it outlives
   * that part, and so its finishes never glow.
   */
  constructor(
    private readonly layer: THREE.Object3D,
    model: readonly THREE.Mesh[],
  ) {
    this.pieces = model.length;
    // A finish is copied once however many pieces share it: once as it is, and once white, for the pieces whose
    // copies are each drawn in their own part's colour (the colour a copy is given multiplies its finish's).
    const asTheyAre = new Map<THREE.Material, THREE.Material>();
    const white = new Map<THREE.Material, THREE.Material>();
    const finish = (material: THREE.Material, coloured: boolean) => {
      const finishes = coloured ? white : asTheyAre;
      let copy = finishes.get(material);
      if (!copy) {
        copy = material.clone();
        if (copy instanceof THREE.MeshStandardMaterial) copy.emissiveIntensity = 0;
        if (coloured) (copy as THREE.Material & { color: THREE.Color }).color.copy(WHITE);
        finishes.set(material, copy);
        this.owned.push(copy);
      }
      return copy;
    };
    this.shapes = model.map((mesh) => shapeOf(mesh.geometry));
    this.inside = model.map(isInside);
    this.coloured = model.map((mesh) => colourOf(mesh) !== undefined);
    this.finishes = model.map((mesh, i) => (Array.isArray(mesh.material) ? mesh.material.map((one) => finish(one, false)) : finish(mesh.material, this.coloured[i])));
    this.copies = model.map((mesh, i) => {
      const geometry = mesh.geometry.clone();
      this.owned.push(geometry);
      return this.mesh(geometry, i, this.room);
    });
  }

  /** What a piece's copies wear now: its own finish, or the look's. */
  private wearing(i: number): THREE.Material | THREE.Material[] {
    const look = this.look;
    if (!look) return this.finishes[i];
    return isTwoSided(this.finishes[i]) ? look.twoSided : look.oneSided;
  }

  /** Whether a piece's copies are drawn at all: what's inside a part, only while the board is looked through. */
  private drawing(i: number): boolean {
    return this.through || !this.inside[i];
  }

  private mesh(geometry: THREE.BufferGeometry, i: number, room: number): THREE.InstancedMesh {
    const copies = new THREE.InstancedMesh(geometry, this.wearing(i), room);
    copies.count = 0;
    // A colour for each copy, from the start (three makes the list on the first colour set): white, which changes
    // nothing, for a piece whose copies don't take their part's colour.
    copies.setColorAt(0, WHITE);
    // What's inside a part is under what casts its shadow, and takes none.
    const solid = !isLight(this.finishes[i]) && !this.inside[i];
    copies.castShadow = solid;
    copies.receiveShadow = solid;
    copies.visible = this.drawing(i);
    // Its copies are all over the board: there's no one place to judge it out of sight from.
    copies.frustumCulled = false;
    this.layer.add(copies);
    return copies;
  }

  /**
   * Has every copy wear the look's finish in place of its piece's own, or its own again (undefined). `through` says
   * the board is being looked through (x-ray), which is when what's inside the parts is drawn too. The parts in the
   * batch are drawn as they were until each is shown again, which whoever changes the look does.
   */
  setLook(look: BatchLook | undefined, through = false): void {
    this.look = look;
    this.through = through;
    for (const [i, copies] of this.copies.entries()) {
      copies.material = this.wearing(i);
      copies.visible = this.drawing(i);
    }
  }

  /** A place in the batch for one more part: nothing is drawn there until it's shown. */
  take(): number {
    const again = this.free.pop();
    if (again !== undefined) return again;
    if (this.places === this.room) this.grow();
    const place = this.places++;
    for (const copies of this.copies) {
      copies.count = this.places;
      copies.setMatrixAt(place, NOTHING);
      copies.instanceMatrix.needsUpdate = true;
    }
    return place;
  }

  /** Hands a place back: nothing is drawn there, and the next part to come can have it. */
  give(place: number): void {
    this.hide(place);
    this.free.push(place);
  }

  /** How many parts hold a place. */
  get parts(): number {
    return this.places - this.free.length;
  }

  /**
   * Draws a part in its place: each piece where its own model has it now (a hidden piece, nowhere), in the colour its
   * own model has it in. False, and nothing drawn there, if a piece of it that shows isn't the shape the copies are
   * of: the part has to be drawn on its own.
   *
   * Under a look, every piece that wears it takes its colour from the model (which wears the look's colours itself),
   * and a piece that's only light or print isn't drawn, unless it's one that keeps its own finish.
   */
  show(place: number, model: readonly THREE.Mesh[]): boolean {
    const showing = model.map(shown);
    if (model.some((mesh, i) => showing[i] && !sameShape(shapeOf(mesh.geometry), this.shapes[i]))) {
      this.hide(place);
      return false;
    }
    for (const [i, copies] of this.copies.entries()) {
      const look = this.look;
      const drawn = showing[i] && this.drawing(i) && !(look && isOverlay(this.finishes[i]));
      copies.setMatrixAt(place, drawn ? model[i].matrixWorld : NOTHING);
      copies.instanceMatrix.needsUpdate = true;
      const colour = (look || this.coloured[i] ? colourOf(model[i]) : undefined) ?? WHITE;
      copies.setColorAt(place, colour);
      if (copies.instanceColor) copies.instanceColor.needsUpdate = true;
    }
    return true;
  }

  /** Stops drawing a part in its place (it's being drawn from its own model). */
  hide(place: number): void {
    for (const copies of this.copies) {
      copies.setMatrixAt(place, NOTHING);
      copies.instanceMatrix.needsUpdate = true;
    }
  }

  private grow(): void {
    this.room *= 2;
    this.copies = this.copies.map((old, i) => {
      const bigger = this.mesh(old.geometry, i, this.room);
      bigger.instanceMatrix.array.set(old.instanceMatrix.array);
      bigger.count = old.count;
      bigger.instanceMatrix.needsUpdate = true;
      if (old.instanceColor && bigger.instanceColor) {
        bigger.instanceColor.array.set(old.instanceColor.array);
        bigger.instanceColor.needsUpdate = true;
      }
      this.layer.remove(old);
      old.dispose();
      return bigger;
    });
  }

  dispose(): void {
    for (const copies of this.copies) {
      this.layer.remove(copies);
      copies.dispose();
    }
    for (const thing of this.owned) thing.dispose();
  }
}
