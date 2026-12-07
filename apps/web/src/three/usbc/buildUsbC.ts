import type * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { USBC_PADS } from '../../layout/footprints';
import { box } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { alongX, stadium } from './mouth';
import { USBC_PIECES, type UsbCPiece } from './pieces';
import { USB4125 } from './usb4125';

/**
 * A USB-C socket (GCT USB4125, power only) as three.js meshes (docs/3d.md), one group per piece: its shell, open at
 * the front, the tongue in its mouth with its contacts, its six pins lying on their pads and its four tabs
 * (usb4125.ts). Built as its footprint lies (layout/footprints.ts): its row of pins along z, its mouth towards +x.
 */
export type UsbCModel = Model3d<UsbCPiece>;

/** What each piece is made of (docs/3d.md §4): stand-ins, apart from the measured metals. */
const MADE_OF: Readonly<Record<UsbCPiece, FinishName>> = {
  shell: 'steel',
  tongue: 'blackBody',
  contacts: 'gold',
  leads: 'tin',
  tabs: 'steel',
};

export function buildUsbC(): UsbCModel {
  const s = USB4125;
  const H = s.high.mm;
  const back = s.ahead.mm - s.long.mm / 2;
  // Taken apart, the shell lifts off the tongue, which lifts off the pins.
  const k = kit(USBC_PIECES, MADE_OF, { shell: 8, tabs: 8, tongue: 4, contacts: 4, leads: 0 });

  // The shell: a steel tube round the mouth, closed at the back.
  const ring = stadium(s.wide.mm, H, H / 2);
  ring.holes.push(stadium(s.wide.mm - 2 * s.wall.mm, H - 2 * s.wall.mm, H / 2));
  const tube = alongX(ring, back + s.wall.mm, s.long.mm - s.wall.mm);
  const plate = alongX(stadium(s.wide.mm, H, H / 2), back, s.wall.mm);
  k.add('shell', mergeGeometries([tube, plate]));
  tube.dispose();
  plate.dispose();

  // The tongue, in the middle of the mouth, from the back to a little short of the front; its contacts along it,
  // three on each face (drawn: where they lie on it isn't in the footprint).
  const tongueLong = s.long.mm - s.wall.mm - s.tongueShort.mm;
  const tongueMiddle = back + s.wall.mm + tongueLong / 2;
  k.add('tongue', box(tongueLong, s.tongueThick.mm, s.tongueWide.mm, tongueMiddle, H / 2, 0));
  const contacts = [-1, 1].flatMap((face) =>
    [-1, 0, 1].map((n) =>
      box(tongueLong * 0.7, s.contactThick.mm, s.contactWide.mm, tongueMiddle, H / 2 + face * (s.tongueThick.mm / 2 + s.contactThick.mm / 2), n * s.contactsApart.mm),
    ),
  );
  k.addInside('contacts', mergeGeometries(contacts));
  for (const geometry of contacts) geometry.dispose();

  // The pins: out of the back of the shell, lying on their pads, from the pad's back end to inside the shell.
  const pads = Object.entries(USBC_PADS);
  const leadFrom = -s.leadOut.mm;
  const leadTo = back + 2 * s.wall.mm;
  const leads = pads.map(([, at]) => box(leadTo - leadFrom, s.leadThick.mm, s.leadWide.mm, (leadFrom + leadTo) / 2, s.leadThick.mm / 2, at.y));
  k.add('leads', mergeGeometries(leads));
  for (const geometry of leads) geometry.dispose();

  // The tabs: down each side, into their slots in the board.
  const tabs = [-1, 1].flatMap((side) =>
    [s.tabBack.mm, s.tabFront.mm].map((x) => box(s.tabLong.mm, H / 2 + s.tabsDown.mm, s.tabThick.mm / 2, x, (H / 2 - s.tabsDown.mm) / 2, (side * s.tabsAcross.mm) / 2)),
  );
  k.add('tabs', mergeGeometries(tabs));
  for (const geometry of tabs) geometry.dispose();

  // Pin 1 (the first pad) at the origin; the rest where the footprint has them from it.
  const first = pads[0][1];
  const pins: PinDecl[] = pads.map(([id, at]) => ({ id, name: id.toUpperCase(), at: [0, 0, at.y - first.y], direction: [0, -1, 0], widthMm: s.leadWide.mm }));
  const anchors: Record<string, THREE.Object3D> = Object.fromEntries(pads.map(([id, at]) => [id, k.anchor('leads', -s.leadOut.mm - 1.2, 0.5, at.y)]));
  // Its mouth, where a plug goes in (and a point a millimetre inside it, for which way that is): a cable's end goes here.
  const middle = (pads[0][1].y + pads[pads.length - 1][1].y) / 2;
  anchors.mouth = k.anchor('leads', s.ahead.mm + s.long.mm / 2, H / 2, middle);
  anchors.mouthIn = k.anchor('leads', s.ahead.mm + s.long.mm / 2 - 1, H / 2, middle);
  return k.model([0, 0, first.y], pins, anchors);
}
