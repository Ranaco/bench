import * as THREE from 'three';
import { box, cylinder, tube } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { INSIDE, OUTSIDE } from './faulhaber';
import { FAULHABER_PIECES, type FaulhaberPiece } from './pieces';

export interface FaulhaberModel extends Model3d<FaulhaberPiece> {
  /** Turns the shaft to an angle, radians. */
  setShaft(angle: number): void;
}

const FINISH: Readonly<Record<FaulhaberPiece, FinishName>> = {
  housing: 'steel',
  frontBoss: 'steel',
  shaft: 'steel',
  endCap: 'blackBody',
  plusTerminal: 'tin',
  minusTerminal: 'tin',
  // No magnet's finish is measured, nor the precious metals': steel and gold stand in, and their cards say so.
  magnet: 'steel',
  coil: 'copper',
  commutator: 'gold',
  brushes: 'gold',
};
/** Taken apart, how far each piece lifts clear of the housing, mm. */
const LIFT: Readonly<Record<FaulhaberPiece, number>> = {
  housing: 0,
  frontBoss: 8,
  shaft: 16,
  endCap: -8,
  plusTerminal: -14,
  minusTerminal: -14,
  magnet: 26,
  coil: 38,
  commutator: 50,
  brushes: -22,
};

/** A cylinder along the motor's axis (z), from `z0` to `z1`. */
function along(radius: number, z0: number, z1: number): THREE.BufferGeometry {
  // Built standing up, then laid over: what was up (y) now points along z.
  return cylinder(radius, z0, z1).rotateX(Math.PI / 2);
}

/** A tube along the axis, likewise. */
function tubeAlong(outer: number, inner: number, z0: number, z1: number): THREE.BufferGeometry {
  return tube(outer, inner, z0, z1).rotateX(Math.PI / 2);
}

/**
 * The motor lying on its side: its axis along z, the shaft towards +z, the terminals at the back. The tip of its
 * + terminal is the model's origin, the − terminal 10.6 mm along +x (docs/3d.md §2).
 */
export function buildFaulhaber(): FaulhaberModel {
  const o = OUTSIDE;
  const k = kit(FAULHABER_PIECES, FINISH, LIFT);
  const front = o.length.mm;

  // The housing: ø15, with the ø13 step at its front, up to the mounting face.
  k.add('housing', along(o.housing.mm / 2, 0, front - o.stepThick.mm));
  k.add('housing', along(o.step.mm / 2, front - o.stepThick.mm, front));
  k.add('frontBoss', along(o.pilot.mm / 2, front, front + o.pilotHigh.mm));
  k.add('frontBoss', along(o.bearing.mm / 2, front + o.pilotHigh.mm, front + o.bearingEnd.mm));

  // The shaft, in a group of its own that turns about the axis, with a dark line along it so the turning shows.
  const shaft = new THREE.Group();
  k.groups.shaft.add(shaft);
  const radius = o.shaft.mm / 2;
  const tip = front + o.shaftEnd.mm;
  const rod = k.add('shaft', along(radius, front + o.bearingEnd.mm, tip));
  const line = k.add('shaft', box(0.5, 0.1, 3, 0, radius, tip - 2), k.own(new THREE.MeshStandardMaterial({ color: '#1c1c1e', roughness: 0.6 })));
  // Inside, it runs on back through the magnet to the commutator.
  const i = INSIDE;
  const inner = k.addInside('shaft', along(radius, i.shaftFrom.mm, front + o.bearingEnd.mm));
  shaft.add(rod, line, inner);

  // What's inside (faulhaber.ts, INSIDE). The magnet stays still, fixed at the front; the coil is a cup round it,
  // carried at the back by a plate on the shaft, with the commutator behind that; a brush from each terminal rests
  // on the commutator. The coil and the commutator turn with the shaft: each in a group of its own that does.
  const magnetEnd = front - o.stepThick.mm - i.wall.mm;
  k.addInside('magnet', tubeAlong(i.magnet.mm / 2, i.magnetBore.mm / 2, magnetEnd - i.magnetLong.mm, magnetEnd));
  const plateEnd = i.plateFrom.mm + i.plate.mm;
  const coilTurns = new THREE.Group();
  k.groups.coil.add(coilTurns);
  coilTurns.add(k.addInside('coil', tubeAlong(i.coil.mm / 2, i.coil.mm / 2 - i.coilWall.mm, plateEnd, plateEnd + i.coilLong.mm)));
  const commutatorTurns = new THREE.Group();
  k.groups.commutator.add(commutatorTurns);
  commutatorTurns.add(
    k.addInside('commutator', along(i.coil.mm / 2, i.plateFrom.mm, plateEnd), k.own(new THREE.MeshStandardMaterial({ color: '#262525', roughness: 0.55 }))),
    k.addInside('commutator', along(i.commutator.mm / 2, i.plateFrom.mm - i.commutatorLong.mm, i.plateFrom.mm)),
  );

  k.add('endCap', along(o.capAcross.mm / 2, -o.cap.mm, 0));
  // The terminals: flat tabs out of the back, one each side of the axis.
  const half = o.terminalsApart.mm / 2;
  const back = -o.terminalEnd.mm;
  const tab = (x: number) => box(o.terminalThick.mm, o.terminalWide.mm, o.terminalEnd.mm - o.cap.mm, x, 0, (back - o.cap.mm) / 2);
  k.add('plusTerminal', tab(-half));
  k.add('minusTerminal', tab(half));
  // A brush from each terminal in to the commutator.
  const reach = half - i.commutator.mm / 2;
  for (const side of [-1, 1]) k.addInside('brushes', box(reach, i.brushWide.mm, i.brush.mm, side * (i.commutator.mm / 2 + reach / 2), 0, i.brushFrom.mm));

  const pins: PinDecl[] = [
    // Not said to ride on their terminals' pieces (PinDecl.piece): taken apart, this motor's end cap and terminals
    // come off downwards, which on a table is under it. Its wires stay where its terminals were.
    { id: 'plus', name: '+', at: [0, 0, 0], direction: [0, 0, -1], widthMm: o.terminalWide.mm },
    { id: 'minus', name: '−', at: [o.terminalsApart.mm, 0, 0], direction: [0, 0, -1], widthMm: o.terminalWide.mm },
  ];
  const anchors = {
    plus: k.anchor('plusTerminal', -half, 0, back - 1),
    minus: k.anchor('minusTerminal', half, 0, back - 1),
    shaft: k.anchor('shaft', 0, 0, tip + 1),
  };
  const base = k.model([-half, 0, back], pins, anchors);
  return {
    ...base,
    setShaft(angle) {
      for (const turning of [shaft, coilTurns, commutatorTurns]) turning.rotation.z = angle;
    },
  };
}
