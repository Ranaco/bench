import { awgArea } from '@bench/engine';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { CABLE, INSIDE, MICRO_B, WIRE_PAINT } from './microb';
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
  // Gold-coloured, as contacts usually are: the specification's plating isn't taken here.
  contacts: 'gold',
  conductors: 'copper',
};

/** How thick the copper in a power wire is, mm: its gauge's own size. */
export const CONDUCTOR_MM = 2 * Math.sqrt(awgArea(INSIDE.conductorGauge) / Math.PI) * 1000;

/** A cylinder lying along z, from z0 to z1, its axis at (x, y). */
function along(radius: number, z0: number, z1: number, x: number, y: number, segments = 20): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radius, radius, z1 - z0, segments);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(x, y, (z0 + z1) / 2);
  return geometry;
}

export function buildUsb(): UsbModel {
  // Taken apart: the copper and the contacts lift up out of the moulding; the rest stays on the table.
  const lift: Record<UsbPiece, number> = { plug: 0, overmould: 0, cable: 0, plusWire: 0, minusWire: 0, conductors: 7, contacts: 10 };
  const k = kit(USB_PIECES, MADE_OF, lift);
  const { add, addInside } = k;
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
  // What's inside (microb.ts, INSIDE): the five contacts in a row across the shell, from a little way back in the
  // moulding to just short of the plug's tip, and the copper of each power wire from its bared end to the back of
  // its contact: contact 1 for the red wire, the last for the black.
  const i = INSIDE;
  const mould = CABLE.mouldLong.mm;
  const contactsFrom = mould - i.contactBack.mm;
  const contactsTo = mould + m.tip.mm - i.contactShort.mm;
  const fingers = Array.from({ length: i.contacts }, (_, n) =>
    box(i.contactWide.mm, i.contactThick.mm, contactsTo - contactsFrom, (n - (i.contacts - 1) / 2) * i.contactPitch.mm, mid - i.contactBelow.mm, (contactsFrom + contactsTo) / 2),
  );
  addInside('contacts', mergeGeometries(fingers));
  const outer = ((i.contacts - 1) / 2) * i.contactPitch.mm;
  const cores = [-outer, outer].map((x) => along(CONDUCTOR_MM / 2, end, contactsFrom + 0.5, x, mid - i.contactBelow.mm + i.contactThick.mm / 2 + CONDUCTOR_MM / 2, 10));
  addInside('conductors', mergeGeometries(cores));
  for (const geometry of [...fingers, ...cores]) geometry.dispose();

  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x + half, 0, 0], direction: [0, 0, -1], widthMm: CABLE.wire.mm });
  const anchors = {
    plus: k.anchor('plusWire', -half, mid + 2, end),
    minus: k.anchor('minusWire', half, mid + 2, end),
  };
  return k.model([-half, mid, end], [pin('plus', '+', -half), pin('minus', '−', half)], anchors);
}
