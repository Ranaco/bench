import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cylinder, tube } from '../core/geometry';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { BOARD, CHIP, CHIP_AT, CONTROL_ROW, HEADER, INSIDE, POWER_ROW, SMALL, type Placed } from './pololu713';
import { CARRIER_PIECES, type CarrierPiece } from './pieces';

/**
 * Pololu's TB6612FNG carrier as three.js meshes (docs/3d.md), one group per piece, from Pololu's drawing and the
 * chip's datasheet (pololu713.ts). Its two strips of pins are KiCad's header model, reused: give `buildCarrier` the
 * loaded shell. Taken apart, the parts lift off the board.
 */
export type CarrierModel = Model3d<CarrierPiece>;

const MADE_OF: Readonly<Record<CarrierPiece, FinishName>> = {
  board: 'greenMask',
  chip: 'blackBody',
  capacitors: 'ceramic',
  resistors: 'blackBody',
  protection: 'blackBody',
  powerHeader: 'blackBody',
  controlHeader: 'blackBody',
  die: 'silicon',
  wires: 'gold',
};

const P = BOARD.pitch.mm;
const M = BOARD.margin.mm;
/** The board's bottom and top: it rests on the headers' plastic. */
const BOARD_BOTTOM = HEADER.tall.mm;
const BOARD_TOP = BOARD_BOTTOM + BOARD.thick.mm;
/** The board's middle, in its own frame: pin 1 of the power header at the origin. */
const MID = { x: BOARD.rows.mm / 2, z: (7 * P) / 2 };

/** A small part's body and its two tinned ends, along whichever of its sides is longer (its leads are at the ends). */
function chipPart(at: Placed) {
  const x = at.x.mm;
  const z = at.z.mm;
  const across = at.across.mm;
  const along = at.along.mm;
  const tall = at.tall.mm;
  const lengthwise = along >= across;
  const long = lengthwise ? along : across;
  // Each end a fifth of its length, as small parts' ends are drawn: not measured.
  const end = long / 5;
  const body = lengthwise ? box(across, tall, along - 2 * end, x, BOARD_TOP + tall / 2, z) : box(across - 2 * end, tall, along, x, BOARD_TOP + tall / 2, z);
  const ends = [-1, 1].map((side) =>
    lengthwise
      ? box(across, tall, end, x, BOARD_TOP + tall / 2, z + side * (along / 2 - end / 2))
      : box(end, tall, along, x + side * (across / 2 - end / 2), BOARD_TOP + tall / 2, z),
  );
  return { body, ends: mergeGeometries(ends) };
}

/**
 * The chip: its body, the dot by pin 1, and 24 gull-wing leads. Seen from above with pin 1 top left, pins 1 to 12 run
 * down its left side and 13 to 24 back up its right (datasheet p.8).
 */
function chip() {
  const cx = CHIP_AT.x.mm;
  const cz = CHIP_AT.z.mm;
  const bottom = BOARD_TOP + CHIP.standoff.mm;
  const top = bottom + CHIP.thick.mm;
  const body = box(CHIP.wide.mm, CHIP.thick.mm, CHIP.long.mm, cx, (bottom + top) / 2, cz);
  // The dot: a shallow disc set into the top, near pin 1's corner.
  const dot = cylinder(CHIP.dot.mm / 2, top, top + 0.01, cx - CHIP.wide.mm / 2 + 1, cz - CHIP.long.mm / 2 + 1, 24);
  // Each lead: out of the body's side at half its height, down, and along the board as a foot. The bend's shape isn't
  // printed: drawn as three straight runs.
  const t = CHIP.leadThick.mm;
  const w = CHIP.lead.mm;
  const edge = CHIP.wide.mm / 2;
  const tip = CHIP.span.mm / 2;
  const knee = tip - CHIP.foot.mm;
  const shoulder = (bottom + top) / 2;
  const leads: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const z = cz + (i - 5.5) * CHIP.pitch.mm;
      leads.push(
        box(knee - edge, t, w, cx + side * (edge + knee) / 2, shoulder, z),
        box(t, shoulder - BOARD_TOP, w, cx + side * knee, (shoulder + BOARD_TOP) / 2, z),
        box(tip - knee, t, w, cx + side * (knee + tip) / 2, BOARD_TOP + t / 2, z),
      );
    }
  }
  // Inside the body (pololu713.ts, INSIDE): the silicon on its pad at the middle, and a wire from it out to where
  // each lead comes in through the body's side.
  const pad = box(INSIDE.pad.mm, INSIDE.padThick.mm, INSIDE.pad.mm, cx, shoulder, cz);
  const dieBottom = shoulder + INSIDE.padThick.mm / 2;
  const die = box(INSIDE.die.mm, INSIDE.dieThick.mm, INSIDE.die.mm, cx, dieBottom + INSIDE.dieThick.mm / 2, cz);
  const dieTop = dieBottom + INSIDE.dieThick.mm;
  const wires: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      // From a row of pads along the silicon's edge, fanning out to the leads' wider row.
      const from = new THREE.Vector3(cx + side * (INSIDE.die.mm / 2 - 0.15), dieTop, cz + ((i - 5.5) * (INSIDE.die.mm - 0.4)) / 11);
      const to = new THREE.Vector3(cx + side * (edge - 0.1), shoulder + t / 2, cz + (i - 5.5) * CHIP.pitch.mm);
      const wire = new THREE.BoxGeometry(from.distanceTo(to), INSIDE.wire.mm, INSIDE.wire.mm);
      wire.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), to.clone().sub(from).normalize()));
      wire.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      wires.push(wire);
    }
  }
  return { body, dot, leads: mergeGeometries(leads), pad, die, wires: mergeGeometries(wires) };
}

/** One of KiCad's header strips, turned over: plastic on the table, the long ends down into it, the short ends up through the board. */
function header(shell: Shell, x: number) {
  const turn = (geometry: THREE.BufferGeometry) => geometry.clone().rotateZ(Math.PI).translate(x, HEADER.tall.mm, 0);
  return { plastic: turn(shell.plastic), pins: turn(shell.pins) };
}

export function buildCarrier(headerShell: Shell): CarrierModel {
  const lift: Record<CarrierPiece, number> = { board: 0, chip: 9, capacitors: 3, resistors: 3, protection: 3, powerHeader: 0, controlHeader: 0, die: 4, wires: 6 };
  const k = kit(CARRIER_PIECES, MADE_OF, lift);
  const { add, addInside } = k;
  const tin = k.own(materialFor('tin'));
  const gold = k.own(materialFor('gold'));

  // The board, with a tinned ring round each of its 16 holes on top.
  const wide = BOARD.wide.mm;
  const long = BOARD.long.mm;
  add('board', box(wide, BOARD.thick.mm, long, MID.x, (BOARD_BOTTOM + BOARD_TOP) / 2, MID.z));
  const rings = [0, BOARD.rows.mm].flatMap((x) => Array.from({ length: 8 }, (_, i) => tube(BOARD.pad.mm / 2, BOARD.hole.mm / 2, BOARD_TOP, BOARD_TOP + 0.03, x, i * P)));
  add('board', mergeGeometries(rings), tin);

  const { body, dot, leads, pad, die, wires } = chip();
  add('chip', body);
  add('chip', dot, k.own(materialFor('greyBody')));
  add('chip', leads, tin);
  addInside('die', pad, tin);
  addInside('die', die);
  addInside('wires', wires);

  for (const at of [SMALL.bigCapacitor, SMALL.capacitorTop1, SMALL.capacitorTop2, SMALL.capacitorBottom]) {
    const part = chipPart(at);
    add('capacitors', part.body);
    add('capacitors', part.ends, tin);
  }
  for (const at of [SMALL.resistorTop, SMALL.resistorBottom]) {
    const part = chipPart(at);
    add('resistors', part.body);
    add('resistors', part.ends, tin);
  }
  for (const at of [SMALL.transistor, SMALL.zener]) {
    const part = chipPart(at);
    add('protection', part.body);
    add('protection', part.ends, tin);
  }

  for (const [id, x] of [
    ['powerHeader', 0],
    ['controlHeader', BOARD.rows.mm],
  ] as const) {
    const { plastic, pins } = header(headerShell, x);
    add(id, plastic);
    add(id, pins, gold);
  }

  // Where each pin's name hangs: just past its pin, outside the board.
  const anchors: Record<string, THREE.Object3D> = {};
  POWER_ROW.forEach((_, i) => {
    anchors[`power${String(i + 1)}`] = k.anchor('powerHeader', -M - 1, 0, i * P);
  });
  CONTROL_ROW.forEach((_, i) => {
    anchors[`control${String(i + 1)}`] = k.anchor('controlHeader', BOARD.rows.mm + M + 1, 0, i * P);
  });

  const pin = 0.64;
  const pins: PinDecl[] = [
    ...POWER_ROW.map((name, i) => ({ id: `power${String(i + 1)}`, name, at: [0, 0, i * P] as const, direction: [0, -1, 0] as const, widthMm: pin })),
    ...CONTROL_ROW.map((name, i) => ({ id: `control${String(i + 1)}`, name, at: [BOARD.rows.mm, 0, i * P] as const, direction: [0, -1, 0] as const, widthMm: pin })),
  ];
  return k.model([0, 0, 0], pins, anchors);
}
