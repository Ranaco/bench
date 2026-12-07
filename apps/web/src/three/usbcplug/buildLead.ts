import * as THREE from 'three';
import { cylinder } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { LEAD } from './lead';
import { LEAD_PIECES, type LeadPiece } from './pieces';

/**
 * A USB-C plug lead's bare end as three.js meshes (docs/3d.md), one group per piece (lead.ts): the sleeve, and out of
 * it the red and black wires with their tinned ends, the copper inside them. Its cable to the plug is drawn with the
 * cable. Built lying along x, the wires' ends at −x.
 */
export type LeadModel = Model3d<LeadPiece>;

const MADE_OF: Readonly<Record<LeadPiece, FinishName>> = {
  sleeve: 'blackBody',
  red: 'redEpoxy',
  black: 'blackBody',
  ends: 'tin',
  cores: 'copper',
};

/** A round rod along x from `x0` to `x1`, `radius` thick, its middle at height `y`, across at `z`. */
function rod(radius: number, x0: number, x1: number, y: number, z: number): THREE.BufferGeometry {
  // A cylinder stands along y: laid down along x.
  const geometry = cylinder(radius, x0, x1, 0, 0, 20);
  geometry.rotateZ(-Math.PI / 2);
  geometry.translate(0, y, z);
  return geometry;
}

export function buildLead(): LeadModel {
  const l = LEAD;
  const k = kit(LEAD_PIECES, MADE_OF, { sleeve: 4, red: 0, black: 0, ends: 0, cores: 0 });
  const sleeveR = l.sleeveAcross.mm / 2;
  const wireR = l.wireAcross.mm / 2;
  // The sleeve, from x = 0 to its length, lying on the table.
  k.add('sleeve', rod(sleeveR, 0, l.sleeveLong.mm, sleeveR, 0));
  // Each wire, out of the sleeve's −x end, and on to its tinned end.
  const tipX = -l.wireLong.mm - l.bare.mm;
  for (const [piece, z] of [
    ['red', -l.wiresApart.mm / 2],
    ['black', l.wiresApart.mm / 2],
  ] as const) {
    k.add(piece, rod(wireR, -l.wireLong.mm, 0.5, wireR, z));
    k.add('ends', rod(l.core.mm / 2, tipX, -l.wireLong.mm, wireR, z));
    k.addInside('cores', rod(l.core.mm / 2 - 0.05, -l.wireLong.mm + 0.2, 0.3, wireR, z));
  }
  const pins: PinDecl[] = [
    { id: 'vbus', name: 'VBUS (red)', at: [0, 0, 0], direction: [-1, 0, 0], widthMm: l.core.mm },
    { id: 'gnd', name: 'GND (black)', at: [0, 0, l.wiresApart.mm], direction: [-1, 0, 0], widthMm: l.core.mm },
    { id: 'cc', name: 'Cable', at: [l.sleeveLong.mm - tipX, sleeveR - wireR, l.wiresApart.mm / 2], direction: [1, 0, 0], widthMm: l.sleeveAcross.mm },
  ];
  const anchors = {
    vbus: k.anchor('ends', tipX - 1.5, wireR, -l.wiresApart.mm / 2),
    gnd: k.anchor('ends', tipX - 1.5, wireR, l.wiresApart.mm / 2),
    cc: k.anchor('sleeve', l.sleeveLong.mm + 1.5, sleeveR, 0),
    // Where its cable leaves the sleeve (and a point a millimetre back inside it).
    cable: k.anchor('sleeve', l.sleeveLong.mm, sleeveR, 0),
    cableIn: k.anchor('sleeve', l.sleeveLong.mm - 1, sleeveR, 0),
  };
  return k.model([tipX, wireR, -l.wiresApart.mm / 2], pins, anchors);
}
