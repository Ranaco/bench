/**
 * Bench's USB supply in 3D: a Micro-B plug at the limits the USB specification prints, and two power wires to wire it
 * by, red for + and black for −.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { battery } from '../../kinds/battery/model';
import { boxOf } from '../core/model';
import { buildUsb, type UsbModel } from './buildUsb';
import { CABLE, MICRO_B, WIRE_PAINT } from './microb';
import { USB_INFO, USB_PIECES } from './pieces';

const boxOfPiece = (model: UsbModel, name: string) => {
  const piece = model.root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  model.root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
const middleOf = (box: THREE.Box3) => box.getCenter(new THREE.Vector3());

describe('the USB plug in 3D', () => {
  it('has a shell 6.85 × 1.8 mm, standing the least it may clear of the moulding: 5.4 mm', () => {
    const model = buildUsb();
    const plug = boxOfPiece(model, 'plug');
    const mould = boxOfPiece(model, 'overmould');
    expect(sizeOf(plug).x).toBeCloseTo(MICRO_B.shellWide.mm, 4);
    expect(sizeOf(plug).y).toBeCloseTo(MICRO_B.shellHigh.mm, 4);
    expect(plug.max.z - mould.max.z).toBeCloseTo(MICRO_B.tip.mm, 4);
    expect(plug.max.z - mould.max.z).toBeGreaterThanOrEqual(5.4 - 1e-4);
    // In the middle of the moulding, across and up.
    expect(middleOf(plug).x).toBeCloseTo(middleOf(mould).x, 4);
    expect(middleOf(plug).y).toBeCloseTo(middleOf(mould).y, 4);
    model.dispose();
  });

  it('has a moulding no bigger than the specification allows: 10.6 mm wide, 8.5 mm thick', () => {
    const model = buildUsb();
    const mould = sizeOf(boxOfPiece(model, 'overmould'));
    expect(mould.x).toBeLessThanOrEqual(10.6 + 1e-4);
    expect(mould.y).toBeLessThanOrEqual(8.5 + 1e-4);
    expect(mould.x).toBeCloseTo(MICRO_B.mouldWide.mm, 4);
    expect(mould.y).toBeCloseTo(MICRO_B.mouldHigh.mm, 4);
    model.dispose();
  });

  it('is wired by two power wires out of the cable’s far end: red for +, the origin, and black for −', () => {
    const model = buildUsb();
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(battery.pins.map((pin) => pin.id).sort());
    expect(model.pins.map((pin) => [pin.id, ...pin.at, ...pin.direction])).toEqual([
      ['plus', 0, 0, 0, 0, 0, -1],
      ['minus', CABLE.wiresApart.mm, 0, 0, 0, 0, -1],
    ]);
    const all = boxOf(model);
    expect(all.min.z).toBeCloseTo(0, 4);
    // The plug is at the other end from the wires.
    expect(boxOfPiece(model, 'plug').max.z).toBeCloseTo(all.max.z, 4);
    const paintOf = (piece: string) => {
      const mesh = model.pickables.find((one) => model.pieceOf(one) === piece);
      return (mesh?.material as THREE.MeshStandardMaterial).color.getHexString();
    };
    expect(paintOf('plusWire')).toBe(new THREE.Color(WIRE_PAINT.plus).getHexString());
    expect(paintOf('minusWire')).toBe(new THREE.Color(WIRE_PAINT.minus).getHexString());
    model.dispose();
  });

  it('explains every piece, says where its shape comes from, and has something to point at for each', () => {
    const model = buildUsb();
    expect(model.pieces).toEqual(USB_PIECES);
    for (const piece of USB_PIECES) {
      expect(USB_INFO[piece].does.length, piece).toBeGreaterThan(20);
      expect(USB_INFO[piece].source.length, piece).toBeGreaterThan(20);
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === piece), piece).toBe(true);
    }
    model.dispose();
  });
});
