import * as THREE from 'three';

/**
 * The studio every 3D view is lit by (docs/3d.md §5): four soft lights made in code, reflected in the metals, and
 * one sun for shading. The part window draws them with drei's Lightformer; the whole-board view, which has no React
 * scene, with `studioEnvironment` below. Positions are in the studio's own units, round the part at its middle.
 */
export interface StudioLight {
  readonly form: 'rect' | 'ring';
  readonly intensity: number;
  readonly position: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale: readonly [number, number, number];
}

export const STUDIO_LIGHTS: readonly StudioLight[] = [
  { form: 'rect', intensity: 2.2, position: [0, 4, 4], scale: [10, 4, 1] },
  { form: 'rect', intensity: 1.2, position: [-5, 2, 0], rotation: [0, Math.PI / 2, 0], scale: [8, 3, 1] },
  { form: 'ring', intensity: 1.6, position: [4, 3, -4], scale: [3, 3, 3] },
  { form: 'rect', intensity: 0.4, position: [0, -5, 0], rotation: [Math.PI / 2, 0, 0], scale: [12, 12, 1] },
];

/** The sun: which way it shines from, and how bright. */
export const STUDIO_SUN = { position: [0.3, 0.6, 0.4] as const, intensity: 1.2 };

/**
 * The studio as an environment map, for a scene drawn with plain three.js. Each light is what drei's Lightformer
 * makes: a white panel (or ring) at its brightness, turned to face the middle unless it is turned already. The map
 * is the target's texture; dispose the target when done with it.
 */
export function studioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const made: { dispose(): void }[] = [];
  for (const light of STUDIO_LIGHTS) {
    const geometry = light.form === 'ring' ? new THREE.RingGeometry(0.5, 1, 64) : new THREE.PlaneGeometry();
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(light.intensity), side: THREE.DoubleSide, toneMapped: false });
    const panel = new THREE.Mesh(geometry, material);
    panel.position.set(...light.position);
    panel.scale.set(...light.scale);
    if (light.rotation) panel.rotation.set(...light.rotation);
    else panel.lookAt(0, 0, 0);
    scene.add(panel);
    made.push(geometry, material);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0, 0.1, 100);
  pmrem.dispose();
  for (const thing of made) thing.dispose();
  return target;
}
