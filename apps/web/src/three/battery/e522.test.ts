/** The 9 V battery in 3D: inside every range Energizer's 522 datasheet prints. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boxOf } from '../core/model';
import { buildE522 } from './buildE522';
import { E522_INFO, E522_PIECES } from './pieces';

const boxOfPiece = (root: THREE.Object3D, name: string) => {
  const piece = root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
const within = (value: number, low: number, high: number) => value >= low - 1e-4 && value <= high + 1e-4;

describe('the 9 V battery in 3D', () => {
  it('is inside the datasheet’s ranges: 24.50–26.50 wide, 15.50–17.50 thick, 46.50–48.50 high, the case no higher than 46.40', () => {
    const model = buildE522();
    const all = sizeOf(boxOf(model));
    expect(within(all.x, 24.5, 26.5), `wide ${String(all.x)}`).toBe(true);
    expect(within(all.z, 15.5, 17.5), `thick ${String(all.z)}`).toBe(true);
    expect(within(all.y, 46.5, 48.5), `high ${String(all.y)}`).toBe(true);
    const top = boxOfPiece(model.root, 'top');
    const jacket = boxOfPiece(model.root, 'jacket');
    expect(top.max.y - jacket.min.y, 'case').toBeLessThanOrEqual(46.4 + 1e-4);
    model.dispose();
  });

  it('has its + stud at the origin and the − snap 12.7 mm along x, both on top', () => {
    const model = buildE522();
    expect(model.pins.map((pin) => [pin.id, ...pin.at])).toEqual([
      ['plus', 0, 0, 0],
      ['minus', 12.7, 0, 0],
    ]);
    const plus = boxOfPiece(model.root, 'plusSnap');
    const minus = boxOfPiece(model.root, 'minusSnap');
    const apart = (minus.min.x + minus.max.x) / 2 - (plus.min.x + plus.max.x) / 2;
    expect(within(apart, 12.45, 12.95), `apart ${String(apart)}`).toBe(true);
    expect(plus.max.y, 'the stud’s top is the origin').toBeCloseTo(0, 4);
    expect(minus.max.y).toBeCloseTo(0, 4);
    expect(sizeOf(minus).x, 'the − snap is the larger').toBeGreaterThan(sizeOf(plus).x);
    model.dispose();
  });

  it('holds six cells and their straps, all inside the jacket, and is no bigger outside for it', () => {
    const model = buildE522();
    const cells = model.pickables.filter((mesh) => model.pieceOf(mesh) === 'sixCells');
    expect(cells).toHaveLength(6);
    const jacket = boxOfPiece(model.root, 'jacket');
    const top = boxOfPiece(model.root, 'top');
    const shell = jacket.clone().union(top);
    for (const piece of ['sixCells', 'straps']) {
      const inside = boxOfPiece(model.root, piece);
      expect(shell.containsBox(inside), piece).toBe(true);
      // Clear of the jacket's faces, not just touching them.
      expect(sizeOf(inside).x, piece).toBeLessThan(sizeOf(jacket).x - 0.5);
      expect(sizeOf(inside).z, piece).toBeLessThan(sizeOf(jacket).z - 0.5);
    }
    const all = sizeOf(boxOf(model));
    expect(within(all.x, 24.5, 26.5) && within(all.z, 15.5, 17.5) && within(all.y, 46.5, 48.5)).toBe(true);
    model.dispose();
  });

  it('explains every piece, says where its shape comes from, and has something to point at for each', () => {
    const model = buildE522();
    for (const piece of E522_PIECES) {
      expect(E522_INFO[piece].does.length, piece).toBeGreaterThan(20);
      expect(E522_INFO[piece].source.length, piece).toBeGreaterThan(20);
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === piece), piece).toBe(true);
    }
    model.dispose();
  });
});
