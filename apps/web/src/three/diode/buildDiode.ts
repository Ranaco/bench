import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box } from '../core/geometry';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { shellBox, type Shell } from '../shells/load';
import { bentLeads } from '../core/bentLeads';
import { FITTED, INSIDE, KICAD } from './do41';
import { DIODE_PIECES, type DiodePiece } from './pieces';

/**
 * The diode as three.js meshes (docs/3d.md), one group per piece: KiCad's model of a DO-41 diode, reused (give
 * `buildDiode` the loaded shell). The cathode, at the band's end, is the origin; the anode is along +x.
 */
export type Diode3d = Model3d<DiodePiece>;

/** What each piece is made of (docs/3d.md §4): stand-ins. The band's colour is KiCad's. */
const MADE_OF: Readonly<Record<DiodePiece, FinishName>> = {
  body: 'blackBody',
  band: 'whiteBody',
  leads: 'tin',
  heads: 'tin',
  // The N-type layer; the P-type one has a finish of its own.
  die: 'nSilicon',
};

/** A round bar along the body's axis, from one x to another. */
function bar(radius: number, from: number, to: number, axis: number): THREE.BufferGeometry {
  const made = new THREE.CylinderGeometry(radius, radius, to - from, 32);
  made.rotateZ(Math.PI / 2); // its axis along the body's
  made.translate((from + to) / 2, axis, 0);
  return made;
}

/**
 * `span`: how far apart its leads go into the board, mm: as it comes, KiCad's four holes; bent (a rail to a row), its
 * body stays in the middle and each lead runs out to its hole and down into it.
 */
export function buildDiode(shell: Shell, span: number = FITTED.pitch.mm): Diode3d {
  // Taken apart, the body lifts off what it's moulded round, and the band off the body.
  const lift: Record<DiodePiece, number> = { leads: 0, heads: 0, die: 0, body: 4, band: 7 };
  const k = kit(DIODE_PIECES, MADE_OF, lift);
  const pitch = FITTED.pitch.mm;
  const shift = (span - pitch) / 2;
  const bentTo = Math.abs(shift) > 0.005;
  const body = shellBox(shell, ['body']);
  for (const piece of ['body', 'band'] as const) k.add(piece, shell[piece].clone().translate(shift, 0, 0));
  k.add(
    'leads',
    bentTo ? bentLeads(span, body.min.x + shift, body.max.x + shift, (body.min.y + body.max.y) / 2, KICAD.lead.mm / 2, FITTED.below.mm) : shell.leads.clone(),
  );

  // What the body is moulded round (do41.ts, INSIDE): the silicon at its middle, N-type towards the cathode (pin 1,
  // the band's end) and P-type towards the anode, and each lead carried on from the body's face to a head against it.
  const i = INSIDE;
  const around = shellBox(shell, ['body']);
  const middle = (around.min.x + around.max.x) / 2 + shift;
  const axis = (around.min.y + around.max.y) / 2;
  const layer = i.dieThick.mm / 2;
  k.addInside('die', box(layer, i.die.mm, i.die.mm, middle - layer / 2, axis, 0));
  k.addInside('die', box(layer, i.die.mm, i.die.mm, middle + layer / 2, axis, 0), k.own(materialFor('pSilicon')));
  const cathodeHead = middle - layer - i.headThick.mm;
  const anodeHead = middle + layer + i.headThick.mm;
  const carried = [
    bar(i.head.mm / 2, cathodeHead, middle - layer, axis),
    bar(i.head.mm / 2, middle + layer, anodeHead, axis),
    bar(KICAD.lead.mm / 2, around.min.x + shift, cathodeHead, axis),
    bar(KICAD.lead.mm / 2, anodeHead, around.max.x + shift, axis),
  ];
  k.addInside('heads', mergeGeometries(carried));
  for (const one of carried) one.dispose();

  const anchors = {
    cathode: k.anchor('leads', -1.5, 1.85, 0),
    anode: k.anchor('leads', span + 1.5, 1.85, 0),
  };
  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x, 0, 0], direction: [0, -1, 0], widthMm: KICAD.lead.mm });
  return k.model([0, 0, 0], [pin('cathode', 'cathode (−), the band', 0), pin('anode', 'anode (+)', span)], anchors);
}
