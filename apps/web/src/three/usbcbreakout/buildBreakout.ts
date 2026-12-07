import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, extrudeUp, tube } from '../core/geometry';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { alongX, stadium } from '../usbc/mouth';
import { BOB15100 as B, BOB_PINS, BOB_ROW, SOCKET_HIGH } from './bob15100';
import { BREAKOUT_PIECES, type BreakoutPiece } from './pieces';

/**
 * SparkFun's USB-C Breakout (BOB-15100) as three.js meshes (docs/3d.md), one group per piece, from its board file
 * (bob15100.ts): the board with its holes, the socket at its far edge (the tongue and its contacts inside), its two
 * 5.1 kΩ resistors, and a header strip under it, its pins down into whatever board it's in. Built as its footprint
 * lies (layout/footprints.ts): the row of pins along x about the middle, the socket's mouth towards −z.
 */
export type BreakoutModel = Model3d<BreakoutPiece>;

const MADE_OF: Readonly<Record<BreakoutPiece, FinishName>> = {
  board: 'redMask',
  socket: 'steel',
  tongue: 'blackBody',
  contacts: 'gold',
  resistors: 'blackBody',
  header: 'blackBody',
  pins: 'gold',
};

const P = B.pitch.mm;
/** The board's bottom and top: it rests on the header's plastic. */
const BOARD_BOTTOM = B.headerTall.mm;
const BOARD_TOP = BOARD_BOTTOM + B.thick.mm;
/** The board's edges along z: the header's (towards +z) and the socket's (towards −z). */
const NEAR = B.headerIn.mm;
const FAR = NEAR - B.wide.mm;
/** Each pin's x, pin 1 first. */
const PIN_X = BOB_PINS.map((_, i) => (i - (BOB_PINS.length - 1) / 2) * P);

/** The board: its outline, less its two mounting holes and its six pins' holes. */
function boardGeometry(): THREE.BufferGeometry {
  const half = B.long.mm / 2;
  // The shape's y is the model's −z (extrudeUp).
  const shape = new THREE.Shape();
  shape.moveTo(-half, -NEAR);
  shape.lineTo(half, -NEAR);
  shape.lineTo(half, -FAR);
  shape.lineTo(-half, -FAR);
  shape.closePath();
  const hole = (x: number, z: number, radius: number) => {
    const path = new THREE.Path();
    path.absarc(x, -z, radius, 0, Math.PI * 2, true);
    shape.holes.push(path);
  };
  for (const side of [-1, 1]) hole(side * (half - B.mountIn.mm), FAR + B.mountIn.mm, B.mountHole.mm / 2);
  for (const x of PIN_X) hole(x, 0, B.hole.mm / 2);
  return extrudeUp(shape, BOARD_BOTTOM, B.thick.mm);
}

/**
 * The socket, built along +x from its back (x = 0) to its mouth, then turned so the mouth faces −z and set on the board
 * with its mouth past the far edge.
 */
function socketParts() {
  const H = SOCKET_HIGH;
  const long = B.socketLong.mm;
  const wall = B.wall.mm;
  const backZ = FAR - B.socketOut.mm + long;
  const place = (geometry: THREE.BufferGeometry) => geometry.rotateY(Math.PI / 2).translate(0, BOARD_TOP, backZ);
  const ring = stadium(B.socketWide.mm, H, H / 2);
  ring.holes.push(stadium(B.socketWide.mm - 2 * wall, H - 2 * wall, H / 2));
  const tubePart = alongX(ring, wall, long - wall);
  const plate = alongX(stadium(B.socketWide.mm, H, H / 2), 0, wall);
  const shell = place(mergeGeometries([tubePart, plate]));
  tubePart.dispose();
  plate.dispose();
  const tongueLong = long - wall - B.tongueShort.mm;
  const tongueMiddle = wall + tongueLong / 2;
  const tongue = place(box(tongueLong, B.tongueThick.mm, B.tongueWide.mm, tongueMiddle, H / 2, 0));
  // Twelve contacts on each face of the tongue, as a USB-C socket with its data pins has.
  const strips = [-1, 1].flatMap((face) =>
    Array.from({ length: 12 }, (_, n) =>
      box(tongueLong * 0.7, B.contactThick.mm, B.contactWide.mm, tongueMiddle, H / 2 + face * (B.tongueThick.mm / 2 + B.contactThick.mm / 2), (n - 5.5) * B.contactsApart.mm),
    ),
  );
  const contacts = place(mergeGeometries(strips));
  for (const geometry of strips) geometry.dispose();
  return { shell, tongue, contacts };
}

/** One 0603 resistor, lying along z: its body and its two tinned ends (each a fifth of it, as small parts are drawn). */
function resistor(x: number, z: number) {
  const long = B.resistorLong.mm;
  const wide = B.resistorWide.mm;
  const high = B.resistorHigh.mm;
  const end = long / 5;
  const y = BOARD_TOP + high / 2;
  const body = box(wide, high, long - 2 * end, x, y, z);
  const ends = [-1, 1].map((side) => box(wide, high, end, x, y, z + side * (long / 2 - end / 2)));
  return { body, ends };
}

export function buildBreakout(): BreakoutModel {
  // Taken apart: the socket lifts off the board, its tongue out of it, the resistors off the board.
  const k = kit(BREAKOUT_PIECES, MADE_OF, { board: 0, socket: 8, tongue: 4, contacts: 4, resistors: 3, header: 0, pins: 0 });
  const tin = k.own(materialFor('tin'));

  // The board, with a tinned ring round each pin's hole on top.
  k.add('board', boardGeometry());
  k.add('board', mergeGeometries(PIN_X.map((x) => tube(B.pad.mm / 2, B.hole.mm / 2, BOARD_TOP, BOARD_TOP + 0.03, x, 0))), tin);

  const { shell, tongue, contacts } = socketParts();
  k.add('socket', shell);
  k.addInside('tongue', tongue);
  k.addInside('contacts', contacts);

  for (const side of [-1, 1]) {
    const { body, ends } = resistor((side * B.resistorsApart.mm) / 2, -B.resistorsIn.mm);
    k.add('resistors', body);
    k.add('resistors', mergeGeometries(ends), tin);
    for (const geometry of ends) geometry.dispose();
  }

  // The header: its plastic on the table, its pins down into the board below and up through this one.
  k.add('header', box(BOB_PINS.length * P, B.headerTall.mm, P, 0, B.headerTall.mm / 2, 0));
  const from = -B.below.mm;
  const to = BOARD_TOP + B.above.mm;
  const pin = B.pin.mm;
  k.add('pins', mergeGeometries(PIN_X.map((x) => box(pin, to - from, pin, x, (from + to) / 2, 0))));

  // Each pin's name hangs just past the board's near edge, by its pin.
  const anchors: Record<string, THREE.Object3D> = Object.fromEntries(BOB_PINS.map((id, i) => [id, k.anchor('pins', PIN_X[i], 0, NEAR + 1.2)]));
  // Its socket's mouth (and a point a millimetre inside it): where a cable's plug goes in.
  const mouthZ = FAR - B.socketOut.mm;
  anchors.mouth = k.anchor('board', 0, BOARD_TOP + SOCKET_HIGH / 2, mouthZ);
  anchors.mouthIn = k.anchor('board', 0, BOARD_TOP + SOCKET_HIGH / 2, mouthZ + 1);
  const first = PIN_X[0];
  const pins: PinDecl[] = BOB_PINS.map((id, i) => ({ id, name: BOB_ROW[i], at: [PIN_X[i] - first, 0, 0], direction: [0, -1, 0], widthMm: pin }));
  return k.model([first, 0, 0], pins, anchors);
}
