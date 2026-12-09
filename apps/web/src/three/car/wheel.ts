/**
 * A car's wheel in 3D: Adafruit's thin white wheel for the TT motor (product 3763), drawn to its page's 65 × 18 mm
 * (its rim, spokes and tread aren't published), in millimetres, its axle along z.
 */
import * as THREE from 'three';
import { ADAFRUIT_3763 } from '@bench/engine';

export const WHEEL_RADIUS = ADAFRUIT_3763.radius * 1000;
export const WHEEL_WIDTH = ADAFRUIT_3763.width * 1000;

export function wheelMesh(): THREE.Group {
  const group = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_RADIUS - 3, WHEEL_RADIUS - 3, WHEEL_WIDTH * 0.8, 40), new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.6 }));
  const tread = new THREE.Mesh(
    new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_WIDTH, 48, 1, true),
    new THREE.MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.9, side: THREE.DoubleSide }),
  );
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(WHEEL_RADIUS * 1.6, WHEEL_WIDTH * 0.82, 6), new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.6 }));
  for (const mesh of [rim, tread, spoke]) {
    mesh.rotation.x = Math.PI / 2;
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Frees what a wheel was made of. */
export function disposeWheels(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mesh = object as THREE.Mesh;
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
  });
}
