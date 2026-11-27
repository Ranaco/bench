import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * A reused outside (docs/3d.md §1): a model from KiCad's or Adafruit's library, turned into a .glb by
 * tools/models/convert.js. One geometry per named piece, in millimetres, y up, like everything Bench builds. It has
 * no colours of its own: the model built round it gives each piece one of Bench's finishes.
 */
export type Shell = Readonly<Record<string, THREE.BufferGeometry>>;

/** Reads a shell's bytes. Three's own loader, with nothing fetched from anywhere (no Draco, no textures). */
export async function parseShell(bytes: ArrayBuffer): Promise<Shell> {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  const pieces: Record<string, THREE.BufferGeometry> = {};
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh) pieces[object.name] = object.geometry as THREE.BufferGeometry;
  });
  return pieces;
}

const loading = new Map<string, Promise<Shell>>();

/** Fetches a shell once, however many parts are built from it. */
export function loadShell(url: string): Promise<Shell> {
  let shell = loading.get(url);
  if (!shell) {
    shell = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Couldn’t load a 3D model (${url}): ${response.statusText}`);
        return response.arrayBuffer();
      })
      .then(parseShell);
    loading.set(url, shell);
  }
  return shell;
}

/** The box round some of a shell's pieces (all of them, unless named), in millimetres. */
export function shellBox(shell: Shell, pieces: readonly string[] = Object.keys(shell)): THREE.Box3 {
  const box = new THREE.Box3();
  for (const id of pieces) {
    if (!Object.hasOwn(shell, id)) throw new Error(`This shell has no piece called ${id}`);
    const geometry = shell[id];
    geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(geometry.boundingBox);
  }
  return box;
}
