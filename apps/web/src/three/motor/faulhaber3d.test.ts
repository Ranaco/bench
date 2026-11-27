/** The FAULHABER 1516 … SR in 3D: the sizes its datasheet's drawing prints. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boxOf } from '../core/model';
import { buildFaulhaber } from './buildFaulhaber';
import { OUTSIDE } from './faulhaber';
import { FAULHABER_INFO, FAULHABER_PIECES } from './pieces';

const boxOfPiece = (root: THREE.Object3D, name: string) => {
  const piece = root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};
// Sizes are read off 32-bit vertex positions: good to about a ten-thousandth of a millimetre.
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());

describe('the FAULHABER 1516 … SR in 3D', () => {
  it('is the size the drawing prints: ø15 × 15.8 mm, the shaft ending 8.1 mm out', () => {
    const model = buildFaulhaber();
    const housing = boxOfPiece(model.root, 'housing');
    expect(sizeOf(housing).x, 'across').toBeCloseTo(OUTSIDE.housing.mm, 2);
    expect(sizeOf(housing).y, 'across, up').toBeCloseTo(OUTSIDE.housing.mm, 2);
    expect(sizeOf(housing).z, 'long').toBeCloseTo(15.8, 4);
    expect(boxOfPiece(model.root, 'shaft').max.z - housing.max.z, 'shaft end').toBeCloseTo(8.1, 4);
    expect(boxOfPiece(model.root, 'frontBoss').max.z - housing.max.z, 'bearing boss end').toBeCloseTo(2.1, 4);
    expect(sizeOf(boxOfPiece(model.root, 'shaft')).x, 'shaft across').toBeCloseTo(1.5, 2);
    // Terminal tips to shaft tip.
    expect(sizeOf(boxOf(model)).z, 'overall').toBeCloseTo(4.2 + 15.8 + 8.1, 4);
    model.dispose();
  });

  it('has its + terminal at the origin and the − terminal 10.6 mm along x, their tips 4.2 mm behind the housing', () => {
    const model = buildFaulhaber();
    expect(model.pins.map((pin) => [pin.id, ...pin.at])).toEqual([
      ['plus', 0, 0, 0],
      ['minus', 10.6, 0, 0],
    ]);
    const plus = boxOfPiece(model.root, 'plusTerminal');
    const minus = boxOfPiece(model.root, 'minusTerminal');
    expect((plus.min.x + plus.max.x) / 2).toBeCloseTo(0, 4);
    expect((minus.min.x + minus.max.x) / 2).toBeCloseTo(10.6, 4);
    expect(plus.min.z, 'the tip is the origin').toBeCloseTo(0, 4);
    expect(boxOfPiece(model.root, 'housing').min.z - plus.min.z).toBeCloseTo(4.2, 4);
    expect(sizeOf(plus).y, 'terminal wide').toBeCloseTo(2, 4);
    model.dispose();
  });

  it('turns its shaft, and nothing else', () => {
    const model = buildFaulhaber();
    const before = boxOfPiece(model.root, 'housing').clone();
    const tip = boxOfPiece(model.root, 'shaft').max.z;
    model.setShaft(1.3);
    expect(boxOfPiece(model.root, 'housing').equals(before)).toBe(true);
    expect(boxOfPiece(model.root, 'shaft').max.z).toBeCloseTo(tip, 4);
    model.dispose();
  });

  it('explains every piece, says where its shape comes from, and has something to point at for each', () => {
    const model = buildFaulhaber();
    for (const piece of FAULHABER_PIECES) {
      expect(FAULHABER_INFO[piece].does.length, piece).toBeGreaterThan(20);
      expect(FAULHABER_INFO[piece].source.length, piece).toBeGreaterThan(20);
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === piece), piece).toBe(true);
    }
    model.dispose();
  });
});
