import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box } from '../core/geometry';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { CELL, E91, PACK } from './e91';
import { AA_PIECES, type AaPiece } from './pieces';

/**
 * AA cells in a plain holder, as three.js meshes (docs/3d.md), one group per piece. The cells are Energizer's E91, the
 * sizes its datasheet prints (e91.ts); the holder, its strips and its terminals are drawn. It lies flat: the cells
 * along z, its two terminals out of the end towards −z, + on the left.
 */
export type AaPackModel = Model3d<AaPiece>;

const FINISH: Readonly<Record<AaPiece, FinishName>> = {
  cells: 'greyLabel',
  holder: 'blackBody',
  links: 'steel',
  plusTerminal: 'tin',
  minusTerminal: 'tin',
};
/** Taken apart, the cells lift out of the holder; the strips stay in its ends. */
const LIFT: Readonly<Record<AaPiece, number>> = { holder: 0, links: 0, plusTerminal: 0, minusTerminal: 0, cells: 24 };

/** A cell in the pack: where its axis is, and which way round it lies. */
export interface CellPlace {
  readonly x: number;
  readonly y: number;
  /** Whether its + nub is at the near end, where the pack's terminals are. */
  readonly plusNear: boolean;
}

const R = E91.across.mm / 2;
const P = PACK.pitch.mm;
const W = PACK.wall.mm;
/** From the near end wall's inside face to the far one's: a cell, and its spring. */
const INSIDE = E91.long.mm + PACK.spring.mm;
/** How high the bottom row's cells lie: on the holder's floor. */
const ROW = W + R;

/**
 * Where the cells lie, in the order the current goes through them: head to tail, so each one's flat end is beside the
 * next one's nub, and the first one's nub and the last one's flat end are both at the near end. Two lie side by side;
 * four are two on two, up one side and down the other.
 */
export function cellPlaces(count: 2 | 4): readonly CellPlace[] {
  const [left, right] = [-P / 2, P / 2];
  if (count === 2) {
    return [
      { x: left, y: ROW, plusNear: true },
      { x: right, y: ROW, plusNear: false },
    ];
  }
  return [
    { x: left, y: ROW, plusNear: true },
    { x: left, y: ROW + P, plusNear: false },
    { x: right, y: ROW + P, plusNear: true },
    { x: right, y: ROW, plusNear: false },
  ];
}

/** A cylinder lying along z, from z0 to z1, its axis at (x, y). */
function along(radius: number, z0: number, z1: number, x: number, y: number, segments = 32): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radius, radius, z1 - z0, segments);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(x, y, (z0 + z1) / 2);
  return geometry;
}

export function buildAaPack(count: 2 | 4): AaPackModel {
  const k = kit(AA_PIECES, FINISH, LIFT);
  const { add } = k;
  const steel = k.own(materialFor('steel'));
  const places = cellPlaces(count);
  const rows = count / 2;
  const strip = PACK.strip.mm;
  const far = INSIDE;

  // Each cell: its steel can, bare for a little at each end, the nub on its + end, and the label round the rest.
  const labels: THREE.BufferGeometry[] = [];
  const cans: THREE.BufferGeometry[] = [];
  const springs: THREE.BufferGeometry[] = [];
  for (const { x, y, plusNear } of places) {
    // From its nub's tip to its flat end, towards +z if the nub is at the near end.
    const way = plusNear ? 1 : -1;
    const tip = plusNear ? 0 : far;
    const shoulder = tip + way * E91.nubHigh.mm;
    const flat = tip + way * E91.long.mm;
    const [from, to] = [Math.min(shoulder, flat), Math.max(shoulder, flat)];
    cans.push(along(R - CELL.label.mm, from, to, x, y), along(E91.nubAcross.mm / 2, Math.min(tip, shoulder), Math.max(tip, shoulder), x, y, 24));
    labels.push(along(R, from + CELL.bare.mm, to - CELL.bare.mm, x, y));
    // The spring that presses on its flat end, from the end wall.
    const wall = plusNear ? far : 0;
    springs.push(along(PACK.springAcross.mm / 2, Math.min(flat, wall), Math.max(flat, wall), x, y, 16));
  }
  add('cells', mergeGeometries(labels));
  add('cells', mergeGeometries(cans), steel);
  for (const geometry of [...labels, ...cans]) geometry.dispose();

  // The holder: a floor and two end walls, a little wider than the cells.
  const wide = 2 * P + 2;
  const high = W + (rows - 1) * P + 2 * R + 1;
  const holder = [
    box(wide, W, INSIDE + 2 * W, 0, W / 2, INSIDE / 2),
    box(wide, high - W, W, 0, (high + W) / 2, -W / 2),
    box(wide, high - W, W, 0, (high + W) / 2, far + W / 2),
  ];
  add('holder', mergeGeometries(holder));
  for (const geometry of holder) geometry.dispose();

  // The strips in the end walls: each joins one cell's end to the next one's, where the two are side by side or one
  // above the other. They stand a hair proud of the wall, so they show.
  const proud = 0.05;
  const strips: THREE.BufferGeometry[] = [];
  for (let i = 0; i + 1 < places.length; i++) {
    const [a, b] = [places[i], places[i + 1]];
    // The end the current crosses at: the first cell's flat end.
    const z = a.plusNear ? far - proud + strip / 2 : proud - strip / 2;
    strips.push(box(Math.abs(b.x - a.x) + PACK.stripWide.mm, Math.abs(b.y - a.y) + PACK.stripWide.mm, strip, (a.x + b.x) / 2, (a.y + b.y) / 2, z));
  }
  const links = [...strips, ...springs.slice(0, -1)];
  add('links', mergeGeometries(links));
  for (const geometry of [...strips, ...springs]) geometry.dispose();

  // The two terminals: a contact on the inside of the near wall, and a tab through it to solder a wire to. The −
  // one has the last cell's spring on it.
  const [first, last] = [places[0], places[places.length - 1]];
  const reach = W + PACK.tabLong.mm;
  const terminal = (at: CellPlace) => [
    box(PACK.stripWide.mm, PACK.stripWide.mm, strip, at.x, at.y, proud - strip / 2),
    box(PACK.tabWide.mm, strip, reach, at.x, at.y, -reach / 2),
  ];
  const plus = terminal(first);
  const lastSpring = along(PACK.springAcross.mm / 2, 0, PACK.spring.mm, last.x, last.y, 16);
  const minus = [...terminal(last), lastSpring];
  add('plusTerminal', mergeGeometries(plus));
  add('minusTerminal', mergeGeometries(minus));
  for (const geometry of [...plus, ...minus]) geometry.dispose();

  const pin = (id: string, name: string, at: CellPlace): PinDecl => ({ id, name, at: [at.x - first.x, 0, 0], direction: [0, 0, -1], widthMm: PACK.tabWide.mm });
  const anchors = {
    plus: k.anchor('plusTerminal', first.x, first.y + 3, -reach),
    minus: k.anchor('minusTerminal', last.x, last.y + 3, -reach),
  };
  // The tip of the + terminal is the model's origin.
  return k.model([first.x, first.y, -reach], [pin('plus', '+', first), pin('minus', '−', last)], anchors);
}
