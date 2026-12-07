import * as THREE from 'three';

/** A rounded rectangle, `wide` × `high`, its ends half-round, about (0, `middle`): a USB-C socket's mouth. */
export function stadium(wide: number, high: number, middle: number): THREE.Shape {
  const r = high / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-wide / 2 + r, middle - r);
  shape.lineTo(wide / 2 - r, middle - r);
  shape.absarc(wide / 2 - r, middle, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(-wide / 2 + r, middle + r);
  shape.absarc(-wide / 2 + r, middle, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  return shape;
}

/** A shape (its x across, its y up) pushed out along +x from `x0` by `long`. */
export function alongX(shape: THREE.Shape, x0: number, long: number): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: long, bevelEnabled: false, curveSegments: 24 });
  // Out along +z, then turned so +z is +x (and the shape's x, −z: it's the same either way).
  geometry.rotateY(Math.PI / 2);
  geometry.translate(x0, 0, 0);
  return geometry;
}
