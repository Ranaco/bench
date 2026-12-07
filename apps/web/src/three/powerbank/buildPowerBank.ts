import * as THREE from 'three';
import { box, extrudeUp } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { POWER_BANK_PIECES, type PowerBankPiece } from './pieces';
import { POWER_BANK } from './powerbank';

/**
 * A USB-C power bank as three.js meshes (docs/3d.md), one group per piece: its case, the USB-C port in its end, and
 * inside, its cell and its circuit board (powerbank.ts). Its cable's three wires leave the port: VBUS, CC, GND.
 */
export type PowerBankModel = Model3d<PowerBankPiece>;

/** What each piece is made of (docs/3d.md §4): stand-ins. */
const MADE_OF: Readonly<Record<PowerBankPiece, FinishName>> = {
  case: 'greyBody',
  port: 'steel',
  cells: 'greyLabel',
  circuit: 'greenMask',
};

/** A rectangle with its corners rounded, about the middle, for `extrudeUp` (x, then −z). */
function roundedRect(long: number, wide: number, r: number): THREE.Shape {
  const [x, y] = [long / 2, wide / 2];
  const shape = new THREE.Shape();
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x, y - r);
  shape.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-x + r, y);
  shape.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-x, -y + r);
  shape.absarc(-x + r, -y + r, r, Math.PI, (3 * Math.PI) / 2, false);
  return shape;
}

export function buildPowerBank(): PowerBankModel {
  const b = POWER_BANK;
  const [L, W, T] = [b.long.mm, b.wide.mm, b.thick.mm];
  // Taken apart, the case lifts off its cell and board.
  const k = kit(POWER_BANK_PIECES, MADE_OF, { case: T + 6, port: 0, cells: 0, circuit: 0 });

  k.add('case', extrudeUp(roundedRect(L, W, b.corner.mm), 0, T, 1));
  // The port, in the +x end, half its height in the middle of the case's.
  k.add('port', box(1.2, b.portHigh.mm, b.portWide.mm, L / 2, T / 2, 0));

  // Inside: its cell along it, and the board between it and the port.
  const r = b.cellAcross.mm / 2;
  const cell = new THREE.CylinderGeometry(r, r, b.cellLong.mm, 32);
  cell.rotateZ(Math.PI / 2);
  cell.translate(-L / 2 + 2 + b.cellLong.mm / 2, T / 2, 0);
  k.addInside('cells', cell);
  k.addInside('circuit', box(1.6, T - 6, W - 8, L / 2 - 2 - b.circuitLong.mm / 2, T / 2, 0));

  // Its cable's three wires, where they leave the port: VBUS, CC, GND, across it.
  const apart = b.pinsApart.mm;
  const pins: PinDecl[] = (
    [
      ['vbus', 'VBUS', -apart],
      ['cc', 'CC', 0],
      ['gnd', 'GND', apart],
    ] as const
  ).map(([id, name, z]) => ({ id, name, at: [0, 0, z + apart], direction: [1, 0, 0], widthMm: 1 }));
  const anchors = {
    vbus: k.anchor('port', L / 2 + 2, T / 2 + 3, -apart),
    cc: k.anchor('port', L / 2 + 2, T / 2 + 3, 0),
    gnd: k.anchor('port', L / 2 + 2, T / 2 + 3, apart),
    // Where its cable leaves the port (and a point a millimetre back inside it, for which way that is).
    cable: k.anchor('port', L / 2 + 0.6, T / 2, 0),
    cableIn: k.anchor('port', L / 2 - 0.4, T / 2, 0),
  };
  return k.model([L / 2 + 0.6, T / 2, -apart], pins, anchors);
}
