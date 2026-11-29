import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cylinder } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { BUTTON_PIECES, type ButtonPiece } from './pieces';
import { INSIDE, LEG, TL1105 } from './tl1105';

/**
 * The push button as three.js meshes (docs/3d.md), one group per piece. Its body, cover and cap are KiCad's model of
 * a 6 mm tact switch, reused (give `buildButton` the loaded shell); its legs are built here, to E-Switch's drawing.
 * Its cap goes down when it's pressed, by the travel its datasheet prints.
 */
export interface Button3d extends Model3d<ButtonPiece> {
  /** Presses the cap down, or lets it up. */
  setPressed(down: boolean): void;
  /** The cap's own mesh, which moves. */
  readonly cap: THREE.Mesh;
  /** The dome's mesh, which the cap flattens. */
  readonly dome: THREE.Mesh;
}

/** What each piece is made of (docs/3d.md §4): stand-ins, apart from the legs' silver plate. */
const MADE_OF: Readonly<Record<ButtonPiece, FinishName>> = {
  body: 'blackBody',
  cover: 'steel',
  cap: 'blackBody',
  legsA: 'silver',
  legsB: 'silver',
  // The dome's metal isn't on the datasheet: steel-coloured, as a spring would be.
  dome: 'steel',
};

/** The dome, its rim at height 0 about the origin: the top of a ball big enough to rise `high` over a rim `across`. */
function bowed(across: number, high: number): THREE.BufferGeometry {
  const rim = across / 2;
  const ball = (rim * rim + high * high) / (2 * high);
  const made = new THREE.SphereGeometry(ball, 40, 8, 0, Math.PI * 2, 0, Math.asin(rim / ball));
  made.translate(0, high - ball, 0);
  return made;
}

/**
 * One leg, as flat strips end to end: down the body's side to the board, out to where the pair is widest, back in to
 * where its foot is, and straight on to its tip. `side` is −1 for the leg on the left of the body's middle (`x`), 1 for
 * the one on the right.
 */
function leg(x: number, side: number, z: number): THREE.BufferGeometry[] {
  const t = TL1105.legThick.mm;
  const foot = TL1105.across.mm / 2;
  const widest = TL1105.bow.mm / 2 - t / 2;
  // Down its middle: how far out from the body's middle, and how high.
  const line: readonly (readonly [number, number])[] = [
    [foot, LEG.up.mm],
    [foot, 0],
    [widest, -TL1105.bowBelow.mm],
    [foot, -LEG.straight.mm],
    [foot, -TL1105.legsBelow.mm],
  ];
  return line.slice(1).map(([out, y], i) => {
    const [fromOut, fromY] = line[i];
    const [dx, dy] = [side * (out - fromOut), y - fromY];
    const strip = new THREE.BoxGeometry(t, Math.hypot(dx, dy), TL1105.legWide.mm);
    strip.rotateZ(Math.atan2(-dx, dy));
    strip.translate(x + (side * (out + fromOut)) / 2, (y + fromY) / 2, z);
    return strip;
  });
}

export function buildButton(shell: Shell): Button3d {
  // Taken apart: the cap lifts off, then the cover, then the dome out of the body; the legs stay in the body.
  const lift: Record<ButtonPiece, number> = { body: 0, legsA: 0, legsB: 0, dome: 4, cover: 7, cap: 10 };
  const k = kit(BUTTON_PIECES, MADE_OF, lift);
  // KiCad's outside, as it is.
  for (const piece of ['body', 'cover'] as const) k.add(piece, shell[piece].clone());
  const cap = k.add('cap', shell.cap.clone());

  // The legs, two to a contact: each pair either side of the body's middle, the pairs 4.5 mm apart about it.
  shell.body.computeBoundingBox();
  const middle = (shell.body.boundingBox ?? new THREE.Box3()).getCenter(new THREE.Vector3());
  const apart = TL1105.apart.mm;
  const rows = { legsA: middle.z - apart / 2, legsB: middle.z + apart / 2 };
  for (const [piece, z] of Object.entries(rows) as [keyof typeof rows, number][]) {
    const pair = [-1, 1].flatMap((side) => leg(middle.x, side, z));
    k.add(piece, mergeGeometries(pair));
    for (const geometry of pair) geometry.dispose();
  }

  // What's in the body (tl1105.ts, INSIDE). Each pair's legs are one strip through the body, level with the legs'
  // tops. The dome's rim rests on a tab of the first pair's strip; the second pair's has a tongue that passes under
  // the rim to a pad below the dome's middle, which is as far under it as the cap travels.
  const i = INSIDE;
  const floor = LEG.up.mm;
  const reach = TL1105.across.mm + TL1105.legThick.mm;
  const strip = (z: number) => box(reach, i.strip.mm, TL1105.legWide.mm, middle.x, floor - i.strip.mm / 2, z);
  const inner = { a: rows.legsA + TL1105.legWide.mm / 2, b: rows.legsB - TL1105.legWide.mm / 2 };
  const joinedA = [strip(rows.legsA), box(i.rest.mm, i.strip.mm, i.restWide.mm, middle.x, floor - i.strip.mm / 2, inner.a + i.restWide.mm / 2)];
  k.addInside('legsA', mergeGeometries(joinedA));
  const low = floor - i.tongueUnder.mm;
  const padTop = floor + i.domeHigh.mm - TL1105.travel.mm;
  const joinedB = [
    strip(rows.legsB),
    box(i.tongue.mm, i.strip.mm, inner.b - middle.z, middle.x, low - i.strip.mm / 2, (inner.b + middle.z) / 2),
    cylinder(i.pad.mm / 2, low - i.strip.mm, padTop, middle.x, middle.z, 24),
  ];
  k.addInside('legsB', mergeGeometries(joinedB));
  for (const geometry of [...joinedA, ...joinedB]) geometry.dispose();
  // The dome, built with its rim at its own origin so that pressing it is squashing it flat towards its rim.
  const dome = k.addInside('dome', bowed(i.dome.mm, i.domeHigh.mm));
  dome.position.set(middle.x, floor, middle.z);
  // The cap's stem, down through the cover to just above the dome.
  shell.cap.computeBoundingBox();
  const capFoot = (shell.cap.boundingBox ?? new THREE.Box3()).min.y;
  const stem = k.addInside('cap', cylinder(i.stem.mm / 2, floor + i.domeHigh.mm + i.stemClear.mm, capFoot, middle.x, middle.z, 24));

  const left = middle.x - TL1105.across.mm / 2;
  const anchors = {
    a: k.anchor('legsA', left - 1.5, 1, rows.legsA),
    b: k.anchor('legsB', left - 1.5, 1, rows.legsB),
  };
  const pin = (id: string, name: string, z: number): PinDecl => ({ id, name, at: [0, 0, z], direction: [0, -1, 0], widthMm: TL1105.legWide.mm });
  // Pin 1: the first pair's leg on the left, where it goes into the board.
  const base = k.model([left, 0, rows.legsA], [pin('a', 'one contact', 0), pin('b', 'the other contact', apart)], anchors);
  const setPressed = (down: boolean) => {
    const drop = down ? -TL1105.travel.mm : 0;
    cap.position.y = drop;
    stem.position.y = drop;
    dome.scale.y = (i.domeHigh.mm + drop) / i.domeHigh.mm;
  };
  return { ...base, setPressed, cap, dome };
}
