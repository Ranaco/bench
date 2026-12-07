import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * An axial part's two leads, bent to holes `span` mm apart: each from its end of the body (`from`, `to`, along x)
 * out level with the body's axis to over its hole, round a bend, and straight down through the board to `below` mm
 * under it. Pin 1's hole is at x = 0 and pin 2's at x = `span`, as a model built along x has them (docs/3d.md §2).
 * The bend's radius is Bench's estimate: about twice the lead's thickness, as leads are bent by hand.
 */
export function bentLeads(span: number, from: number, to: number, axis: number, radius: number, below: number): THREE.BufferGeometry {
  const bend = Math.min(axis, Math.max(radius * 4, 0.6));
  const lead = (hole: number, end: number) => {
    const out = Math.sign(end - hole) || 1;
    const path = new THREE.CurvePath<THREE.Vector3>();
    const corner = new THREE.Vector3(hole, axis, 0);
    path.add(new THREE.LineCurve3(new THREE.Vector3(end, axis, 0), new THREE.Vector3(hole + out * bend, axis, 0)));
    path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(hole + out * bend, axis, 0), corner, new THREE.Vector3(hole, axis - bend, 0)));
    path.add(new THREE.LineCurve3(new THREE.Vector3(hole, axis - bend, 0), new THREE.Vector3(hole, -below, 0)));
    return new THREE.TubeGeometry(path, 48, radius, 10, false);
  };
  const both = [lead(0, from), lead(span, to)];
  const merged = mergeGeometries(both);
  for (const one of both) one.dispose();
  return merged;
}
