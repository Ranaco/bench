import * as THREE from 'three';
import { box } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { CABLE, MICRO_B, WIRE_PAINT } from './microb';
import { USB_PIECES, type UsbPiece } from './pieces';

/**
 * Bench's USB supply as three.js meshes (docs/3d.md), one group per piece: a Micro-B plug to the USB specification's
 * sizes, its moulding, a little of its cable, and the two power wires it's wired by (microb.ts). The red wire's end is
 * the origin.
 */
export type UsbModel = Model3d<UsbPiece>;

/** What each piece is made of (docs/3d.md §4): stand-ins. The wires are painted their own colours. */
const MADE_OF: Readonly<Record<UsbPiece, FinishName>> = {
  plug: 'steel',
  overmould: 'blackBody',
  cable: 'greyBody',
  plusWire: 'blackBody',
  minusWire: 'blackBody',
};

/** A cylinder lying along z, from z0 to z1, its axis at (x, y). */
function along(radius: number, z0: number, z1: number, x: number, y: number, segments = 20): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radius, radius, z1 - z0, segments);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(x, y, (z0 + z1) / 2);
  return geometry;
}

export function buildUsb(): UsbModel {
  // Taken apart: the plug draws out of the moulding along the table; nothing lifts.
  const lift: Record<UsbPiece, number> = { plug: 0, overmould: 0, cable: 0, plusWire: 0, minusWire: 0 };
  const k = kit(USB_PIECES, MADE_OF, lift);
  const { add } = k;
  const m = MICRO_B;
  /** The middle of the moulding's height: the plug, the cable and the wires are all on it. */
  const mid = m.mouldHigh.mm / 2;
  add('overmould', box(m.mouldWide.mm, m.mouldHigh.mm, CABLE.mouldLong.mm, 0, mid, CABLE.mouldLong.mm / 2));
  add('plug', box(m.shellWide.mm, m.shellHigh.mm, m.tip.mm, 0, mid, CABLE.mouldLong.mm + m.tip.mm / 2));
  add('cable', along(CABLE.across.mm / 2, -CABLE.long.mm, 0, 0, mid));
  const cut = -CABLE.long.mm;
  const end = cut - CABLE.wireLong.mm;
  const half = CABLE.wiresApart.mm / 2;
  for (const [piece, x, colour] of [
    ['plusWire', -half, WIRE_PAINT.plus],
    ['minusWire', half, WIRE_PAINT.minus],
  ] as const) {
    k.materials[piece].color.set(colour);
    k.materials[piece].roughness = 0.6;
    // A little way back into the cable's end, so there's no gap where it comes out.
    add(piece, along(CABLE.wire.mm / 2, end, cut + 1, x, mid, 12));
  }
  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x + half, 0, 0], direction: [0, 0, -1], widthMm: CABLE.wire.mm });
  const anchors = {
    plus: k.anchor('plusWire', -half, mid + 2, end),
    minus: k.anchor('minusWire', half, mid + 2, end),
  };
  return k.model([-half, mid, end], [pin('plus', '+', -half), pin('minus', '−', half)], anchors);
}
