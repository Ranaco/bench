import type * as THREE from 'three';

/** A piece's finish: one material, or one for each of its faces. */
export type Finish = THREE.Material | THREE.Material[];

/**
 * What a model wears in place of its own finishes while the board is looked at another way (for heat: heatLook.ts).
 * Its own are never changed, only set aside: taking the others off puts back the very same objects, so whatever the
 * model does to them meanwhile (an LED keeps setting its light's colour) is there when they come back.
 */
export interface Worn {
  /** Each mesh's own finish, as it was before anything was put on. */
  readonly own: ReadonlyMap<THREE.Mesh, Finish>;
  /** A word for what it wears now: it's dressed again only when that changes. */
  readonly wearing: string;
}

/**
 * Has each mesh wear the finish `finishFor` gives for it (told the mesh's own, which it may give straight back: a
 * piece that keeps its own finish under this look). `worn` is what the model wears already, if anything: its own
 * finishes are still the ones first set aside, however many times it's dressed again.
 */
export function putOn(meshes: readonly THREE.Mesh[], worn: Worn | undefined, wearing: string, finishFor: (mesh: THREE.Mesh, own: Finish) => Finish): Worn {
  const own = worn?.own ?? new Map<THREE.Mesh, Finish>(meshes.map((mesh) => [mesh, mesh.material]));
  for (const [mesh, finish] of own) mesh.material = finishFor(mesh, finish);
  return { own, wearing };
}

/** Puts every mesh's own finish back. */
export function takeOff(worn: Worn): void {
  for (const [mesh, finish] of worn.own) mesh.material = finish;
}
