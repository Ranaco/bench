import * as THREE from 'three';
import { materialFor, type FinishName } from './materials';
import type { PinDecl } from './units';

/** A piece's card: what it's called, what it does, and where its shape comes from. */
export interface PieceInfo {
  readonly name: string;
  readonly does: string;
  readonly source: string;
}

/**
 * A part in 3D (docs/3d.md §3): one group per piece, in millimetres, with pin 1
 * at the origin on the surface it sits on. The viewer scales it to metres.
 */
export interface Model3d<P extends string = string> {
  readonly root: THREE.Group;
  readonly pieces: readonly P[];
  /** Every mesh you can point at. */
  readonly pickables: readonly THREE.Mesh[];
  /** Which piece a mesh belongs to. */
  pieceOf(object: THREE.Object3D): P | undefined;
  /** Points to hang labels on, by name. */
  readonly anchors: Readonly<Record<string, THREE.Object3D>>;
  readonly pins: readonly PinDecl[];
  /** 0 is put together; 1 has each piece lifted clear of the one below. */
  setExplode(amount: number): void;
  setHidden(hidden: ReadonlySet<P>): void;
  setHighlight(hovered: P | undefined, selected: P | undefined): void;
  dispose(): void;
}

/**
 * Whether a mesh is inside its part: covered by the pieces round it, which is where x-ray finds it. It's drawn and
 * pointed at like any other mesh, but it's no part of the part's outline.
 */
export const isInside = (object: THREE.Object3D): boolean => object.userData.inside === true;

/**
 * The box round a part's outside, as it stands: each mesh's own box, moved to where the mesh is, which is how
 * three.js boxes an object. What's inside the part is left out. It can't reach past the outside; and a box round
 * something that turns (a gear, a rotor) swells and shrinks as it turns, which would move whatever is measured from
 * the part's box: how it sits on the table, where its wires leave it.
 */
export function outsideBox(object: THREE.Object3D): THREE.Box3 {
  object.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const one = new THREE.Box3();
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || isInside(child)) return;
    const geometry = child.geometry as THREE.BufferGeometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(one.copy(geometry.boundingBox).applyMatrix4(child.matrixWorld));
  });
  return box;
}

/** The glow on the piece you've picked (stronger) or are pointing at. */
const HIGHLIGHT = '#3f7cff';

/**
 * What every model shares: a group per piece, a material per piece, picking,
 * lifting apart, hiding and lighting up. A builder adds its geometry with
 * `add`, then calls `model` to finish.
 */
export function kit<P extends string>(pieces: readonly P[], finishes: Readonly<Record<P, FinishName>>, lift: Readonly<Record<P, number>>) {
  const root = new THREE.Group();
  /** The model in its builder's own frame: moved so that pin 1 lands on the root's origin. */
  const frame = new THREE.Group();
  root.add(frame);
  const groups = {} as Record<P, THREE.Group>;
  const materials = {} as Record<P, THREE.MeshStandardMaterial>;
  const owner = new Map<THREE.Object3D, P>();
  const pickables: THREE.Mesh[] = [];
  const disposables: { dispose(): void }[] = [];

  for (const id of pieces) {
    const group = new THREE.Group();
    group.name = id;
    frame.add(group);
    groups[id] = group;
    const material = materialFor(finishes[id], { emissive: HIGHLIGHT, emissiveIntensity: 0 });
    materials[id] = material;
    disposables.push(material);
  }

  /** A mesh for a piece, in its material unless others are given (an array: one per geometry group). */
  const add = (id: P, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[] = materials[id]) => {
    const mesh = new THREE.Mesh(geometry, material);
    owner.set(mesh, id);
    groups[id].add(mesh);
    pickables.push(mesh);
    disposables.push(geometry);
    return mesh;
  };

  /** A mesh for a piece that's inside the part, covered by its outside: see `isInside`. */
  const addInside = (id: P, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[] = materials[id]) => {
    const mesh = add(id, geometry, material);
    mesh.userData.inside = true;
    return mesh;
  };

  /** A point to hang a label on, inside a piece's group, so it moves with it. */
  const anchor = (id: P, x: number, y: number, z: number) => {
    const point = new THREE.Object3D();
    point.position.set(x, y, z);
    groups[id].add(point);
    return point;
  };

  /** Anything else the model made that needs freeing: materials of its own, textures. */
  const own = <T extends { dispose(): void }>(thing: T) => {
    disposables.push(thing);
    return thing;
  };

  /** Finishes the model: `pin1` is where pin 1 is in the builder's frame, and becomes the origin. */
  const model = (pin1: readonly [number, number, number], pins: readonly PinDecl[], anchors: Record<string, THREE.Object3D>): Model3d<P> => {
    frame.position.set(-pin1[0], -pin1[1], -pin1[2]);
    return {
      root,
      pieces,
      pickables,
      pieceOf: (object) => owner.get(object),
      anchors,
      pins,
      setExplode(amount) {
        for (const id of pieces) groups[id].position.y = lift[id] * amount;
      },
      setHidden(hidden) {
        for (const id of pieces) groups[id].visible = !hidden.has(id);
      },
      setHighlight(hovered, selected) {
        for (const id of pieces) materials[id].emissiveIntensity = id === selected ? 0.32 : id === hovered ? 0.16 : 0;
      },
      dispose() {
        for (const d of disposables) d.dispose();
      },
    };
  };

  return { root, groups, materials, owner, pickables, add, addInside, anchor, own, model };
}

/**
 * The whole model's box in world units, as it stands, with whatever is inside it or lifted out of it: for framing a
 * part that's being looked at on its own. For where a part stands, use `outsideBox`.
 */
export function boxOf(model: Model3d): THREE.Box3 {
  model.root.updateWorldMatrix(true, true);
  // From every corner of every mesh, not from each mesh's own box moved to where it is: a gear that has turned is
  // no bigger than it was, and its own box turned with it would say it was.
  return new THREE.Box3().setFromObject(model.root, true);
}
