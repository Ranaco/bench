import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cylinder, extrudeUp, tube } from '../core/geometry';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { ADAFRUIT512 as A, STICK_OUT, STICK_PIN_IDS, STICK_ROW } from './adafruit512';
import { STICK_PIECES, type StickPiece } from './pieces';

/**
 * Adafruit's thumbstick breakout (product 512) as three.js meshes (docs/3d.md), one group per piece, from its board
 * file (adafruit512.ts): the board with its holes, a header strip under it, the stick's frame and its two pots and
 * button standing on it, and the dome and cap on top, which tilt about the gimbal's middle as the stick is pushed.
 * Built as its footprint lies (layout/footprints.ts): the row of pins along x about the middle, Vcc at −x, the board
 * reaching away towards −z.
 */
export interface Stick3d extends Model3d<StickPiece> {
  /** Tilts the dome and cap to where the stick's pushed (each −1 to 1), and presses them in. */
  setStick(x: number, y: number, pressed: boolean): void;
}

const MADE_OF: Readonly<Record<StickPiece, FinishName>> = {
  board: 'blueMask',
  header: 'blackBody',
  pins: 'gold',
  frame: 'steel',
  potX: 'blackBody',
  potY: 'blackBody',
  button: 'whiteBody',
  dome: 'blackBody',
  cap: 'greyBody',
};

const P = A.pitch.mm;
/** The board's bottom and top: it rests on the header's plastic. */
const BOARD_BOTTOM = A.headerTall.mm;
const BOARD_TOP = BOARD_BOTTOM + A.thick.mm;
/** The stick's middle, along z. */
const MIDDLE_Z = -STICK_OUT;
/** The gimbal's middle, what the dome and cap tilt about: half way up the frame (drawn). */
const PIVOT_Y = BOARD_TOP + A.frameHigh.mm / 2;
/** Where the dome's rim sits: on the frame's top. */
const DOME_RIM_Y = BOARD_TOP + A.frameHigh.mm;
/** How far the cap goes down pressed in: drawn, a small switch's travel. */
const PRESS_MM = 0.5;
/** Each pin's x, Vcc first. */
const PIN_X = STICK_PIN_IDS.map((_, i) => (i - (STICK_PIN_IDS.length - 1) / 2) * P);

/** The board: its outline, corners cut, less its four mounting holes and its five pins' holes. */
function boardGeometry(): THREE.BufferGeometry {
  const half = A.side.mm / 2;
  const cut = A.chamfer.mm;
  // The shape's y is the model's −z (extrudeUp), about the stick's middle.
  const at = (x: number, z: number): [number, number] => [x, -(MIDDLE_Z + z)];
  const corners: [number, number][] = [
    at(-half + cut, half),
    at(half - cut, half),
    at(half, half - cut),
    at(half, -half + cut),
    at(half - cut, -half),
    at(-half + cut, -half),
    at(-half, -half + cut),
    at(-half, half - cut),
  ];
  const shape = new THREE.Shape();
  shape.moveTo(...corners[0]);
  for (const corner of corners.slice(1)) shape.lineTo(...corner);
  shape.closePath();
  const hole = (x: number, z: number, radius: number) => {
    const path = new THREE.Path();
    path.absarc(x, -z, radius, 0, Math.PI * 2, true);
    shape.holes.push(path);
  };
  const holeAt = half - A.mountIn.mm;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) hole(sx * holeAt, MIDDLE_Z + sz * holeAt, A.mountHole.mm / 2);
  for (const x of PIN_X) hole(x, 0, A.hole.mm / 2);
  return extrudeUp(shape, BOARD_BOTTOM, A.thick.mm);
}

/** The top of a ball, its rim at height 0 about the origin, `high` over a rim `across`. */
function bowed(across: number, high: number): THREE.BufferGeometry {
  const rim = across / 2;
  const ball = (rim * rim + high * high) / (2 * high);
  const made = new THREE.SphereGeometry(ball, 48, 12, 0, Math.PI * 2, 0, Math.asin(rim / ball));
  made.translate(0, high - ball, 0);
  return made;
}

export function buildStick(): Stick3d {
  // Taken apart: the cap and dome lift off, then the frame and what stands on the board.
  const k = kit(STICK_PIECES, MADE_OF, { board: 0, header: 0, pins: 0, frame: 6, potX: 4, potY: 4, button: 4, dome: 14, cap: 22 });
  const tin = k.own(materialFor('tin'));

  k.add('board', boardGeometry());
  k.add('board', mergeGeometries(PIN_X.map((x) => tube(A.pad.mm / 2, A.hole.mm / 2, BOARD_TOP, BOARD_TOP + 0.03, x, 0))), tin);

  // The header: its plastic on the table, its pins down into the board below and up through this one.
  k.add('header', box(STICK_PIN_IDS.length * P, A.headerTall.mm, P, 0, A.headerTall.mm / 2, 0));
  const from = -A.below.mm;
  const to = BOARD_TOP + A.above.mm;
  const pin = A.pin.mm;
  k.add('pins', mergeGeometries(PIN_X.map((x) => box(pin, to - from, pin, x, (from + to) / 2, 0))));

  // The frame, standing on its four legs; the pots on its left (X) and its near side (Y); the button on its far side.
  const high = A.frameHigh.mm;
  // The frame is under the dome: x-ray shows it, the gimbal both pots turn with.
  k.addInside('frame', box(A.frame.mm, high, A.frameDeep.mm, 0, BOARD_TOP + high / 2, MIDDLE_Z));
  const potHigh = high * 0.8;
  k.add('potX', box(A.potDeep.mm, potHigh, A.potWide.mm, -A.potPins.mm + A.potDeep.mm / 2, BOARD_TOP + potHigh / 2, MIDDLE_Z));
  k.add('potY', box(A.potWide.mm, potHigh, A.potDeep.mm, 0, BOARD_TOP + potHigh / 2, MIDDLE_Z + A.potPins.mm - A.potDeep.mm / 2));
  const buttonHigh = high * 0.6;
  k.add('button', box(A.potWide.mm, buttonHigh, A.potDeep.mm + 2, 0, BOARD_TOP + buttonHigh / 2, MIDDLE_Z - A.potPins.mm));

  // The dome and the cap, built about the gimbal's middle so tilting them is turning them about it.
  const dome = k.add('dome', bowed(A.dome.mm, A.domeHigh.mm).translate(0, DOME_RIM_Y - PIVOT_Y, 0));
  dome.position.set(0, PIVOT_Y, MIDDLE_Z);
  const stemFoot = DOME_RIM_Y + A.domeHigh.mm - 1 - PIVOT_Y;
  const capFoot = stemFoot + 1 + A.stemHigh.mm;
  const capParts = [
    cylinder(A.stem.mm / 2, stemFoot, capFoot, 0, 0, 24),
    cylinder(A.cap.mm / 2, capFoot, capFoot + A.capHigh.mm - 1.5, 0, 0, 48),
    bowed(A.cap.mm, 1.5).translate(0, capFoot + A.capHigh.mm - 1.5, 0),
  ];
  const cap = k.add('cap', mergeGeometries(capParts));
  for (const geometry of capParts) geometry.dispose();
  cap.position.set(0, PIVOT_Y, MIDDLE_Z);

  // Each pin's name hangs just past the board's near edge, by its pin.
  const anchors: Record<string, THREE.Object3D> = Object.fromEntries(STICK_PIN_IDS.map((id, i) => [id, k.anchor('pins', PIN_X[i], 0, A.headerIn.mm + 1.2)]));
  anchors.cap = k.anchor('cap', 0, PIVOT_Y + capFoot + A.capHigh.mm, MIDDLE_Z);
  const first = PIN_X[0];
  const pins: PinDecl[] = STICK_PIN_IDS.map((id, i) => ({ id, name: STICK_ROW[i], at: [PIN_X[i] - first, 0, 0], direction: [0, -1, 0], widthMm: pin }));
  const base = k.model([first, 0, 0], pins, anchors);
  const tilt = (A.tilt.mm * Math.PI) / 180;
  const setStick = (x: number, y: number, pressed: boolean) => {
    // Right tips its top towards +x; away from the header, towards −z.
    for (const mesh of [dome, cap]) {
      mesh.rotation.set(-y * tilt, 0, -x * tilt);
      mesh.position.y = PIVOT_Y - (pressed ? PRESS_MM : 0);
    }
  };
  return { ...base, setStick };
}
