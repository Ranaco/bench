/** Pointing at a piece: the nearest one that shows, or, looking through the part, the nearest one inside it. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { pieceUnder } from './pick';

const mesh = (inside = false) => {
  const made = new THREE.Mesh();
  if (inside) made.userData.inside = true;
  return made;
};

describe('the piece under the pointer', () => {
  const [shell, rotor, magnet, stray] = [mesh(), mesh(true), mesh(true), mesh()];
  const names = new Map<THREE.Object3D, string>([
    [shell, 'shell'],
    [rotor, 'rotor'],
    [magnet, 'magnet'],
  ]);
  const pieceOf = (object: THREE.Object3D) => names.get(object);
  const all = () => true;

  it('is the nearest piece of the model, as the part stands', () => {
    expect(pieceUnder([shell, rotor, magnet], false, pieceOf, all)).toBe('shell');
    expect(pieceUnder([stray, shell], false, pieceOf, all)).toBe('shell');
    expect(pieceUnder([], false, pieceOf, all)).toBeUndefined();
    expect(pieceUnder([stray], false, pieceOf, all)).toBeUndefined();
  });

  it('is the nearest piece inside, looked through: the outside is no longer in the way', () => {
    expect(pieceUnder([shell, rotor, magnet], true, pieceOf, all)).toBe('rotor');
    expect(pieceUnder([shell, magnet, rotor], true, pieceOf, all)).toBe('magnet');
    // Where there's nothing inside under the pointer, it's the outside after all.
    expect(pieceUnder([shell], true, pieceOf, all)).toBe('shell');
  });

  it('passes over a piece that’s hidden', () => {
    const shown = (object: THREE.Object3D) => object !== shell && object !== rotor;
    expect(pieceUnder([shell, rotor, magnet], false, pieceOf, shown)).toBe('magnet');
    expect(pieceUnder([shell, rotor, magnet], true, pieceOf, shown)).toBe('magnet');
  });
});
