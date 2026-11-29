import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { centresApart, meshedWith, onShaftOf, pitchRadius, spurGear, turnOf, type Turning } from '../core/gears';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { TT_PIECES, type TtPiece } from './pieces';
import { GEARS, MOTOR_INSIDE, TEETH, TERMINAL } from './tt3777';

/**
 * The TT gear motor as three.js meshes (docs/3d.md), one group per piece: Adafruit's own model of it, reused (give
 * `buildTt` the loaded shell). It lies on its narrow side: its length along z, the motor's end towards −z, and its
 * output shaft level, along x. The upper terminal, Bench's +, is the origin.
 */
export interface TtModel extends Model3d<TtPiece> {
  /** Turns the output shaft to an angle, radians. */
  setShaft(angle: number): void;
  /** The output shaft's own mesh, which turns. */
  readonly shaft: THREE.Mesh;
  /** How many times the motor's own shaft turns for one turn of the output shaft, as the gears drawn work out: negative, as it goes the other way round its own axis. */
  readonly motorTurns: number;
}

/** What each piece is made of (docs/3d.md §4): stand-ins. The gearbox's yellow is Adafruit's model's. */
const MADE_OF: Readonly<Record<TtPiece, FinishName>> = {
  gearbox: 'yellowBody',
  outputShaft: 'whiteBody',
  can: 'steel',
  cap: 'blackBody',
  tail: 'steel',
  terminals: 'tin',
  // Plastic gears, drawn white; the rotor's windings are copper; the magnets a dark grey of no measured kind.
  gears: 'whiteBody',
  rotor: 'copper',
  magnets: 'greyBody',
};

const QUARTER = Math.PI / 2;

/** Pieces of one gear, as one shape. */
function joined(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const plain = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  const whole = mergeGeometries(plain);
  for (const part of new Set([...parts, ...plain])) part.dispose();
  return whole;
}

/**
 * A crown gear, built like a spur gear's blank: flat in the x–y plane from z = 0, a disc with its teeth standing up
 * from its face round the rim, one of them centred on +x.
 */
function crownGear(teeth: number, module: number, disc: number, tooth: number): THREE.BufferGeometry[] {
  const rim = pitchRadius(teeth, module);
  const blank = new THREE.CylinderGeometry(rim + module, rim + module, disc, 48);
  blank.rotateX(QUARTER);
  blank.translate(0, 0, disc / 2);
  const pitch = (2 * Math.PI) / teeth;
  const stood = Array.from({ length: teeth }, (_, n) => {
    const one = new THREE.BoxGeometry(2.2 * module, 0.42 * pitch * rim, tooth);
    one.translate(rim - 0.1 * module, 0, disc + tooth / 2);
    one.rotateZ(n * pitch);
    return one;
  });
  return [blank, ...stood];
}

/** A gear built flat in x–y, turned to stand across the gearbox: its axis along x from `x`, a tooth pointing up (+y). */
const across = (gear: THREE.BufferGeometry, x: number) => gear.rotateY(QUARTER).rotateX(QUARTER).translate(x, 0, 0);

/** A round bar along z, from z0 to z1, about the z axis. */
function alongZ(radius: number, z0: number, z1: number, segments = 24): THREE.BufferGeometry {
  const bar = new THREE.CylinderGeometry(radius, radius, z1 - z0, segments);
  bar.rotateX(QUARTER);
  bar.translate(0, 0, (z0 + z1) / 2);
  return bar;
}

/** A magnet: a curved slab between two radii, `span` radians wide about the direction `about`, from z0 to z1. */
function arcSlab(outer: number, inner: number, about: number, span: number, z0: number, z1: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, about - span / 2, about + span / 2, false);
  shape.absarc(0, 0, inner, about + span / 2, about - span / 2, true);
  shape.closePath();
  const slab = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 16 });
  slab.translate(0, 0, z0);
  return slab;
}

/** The rotor's three wound poles, as one outline about the z axis: three lobes on a round middle, from z0 to z1. */
function threePoles(outer: number, hub: number, z0: number, z1: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const third = (2 * Math.PI) / 3;
  const half = third * 0.36;
  for (let pole = 0; pole < 3; pole++) {
    const at = pole * third;
    shape.absarc(0, 0, outer, at - half, at + half, false);
    shape.absarc(0, 0, hub, at + half, at + third - half, false);
  }
  shape.closePath();
  const poles = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 10 });
  poles.translate(0, 0, z0);
  return poles;
}

/** A piece of Adafruit's model, laid on its side: the shaft it has standing up (along y) goes level (along x). */
const laid = (geometry: THREE.BufferGeometry) => geometry.clone().rotateZ(-Math.PI / 2);

export function buildTt(shell: Shell): TtModel {
  // Taken apart: the output shaft lifts clear of the gearbox, then the gears out of it; the rotor lifts out of the
  // motor's can, and the magnets after it.
  const lift: Record<TtPiece, number> = { gearbox: 0, outputShaft: 14, can: 0, cap: 0, tail: 0, terminals: 6, rotor: 22, gears: 28, magnets: 42 };
  const k = kit(TT_PIECES, MADE_OF, lift);
  const { add, addInside } = k;
  add('gearbox', laid(shell.gearboxBack));
  add('gearbox', laid(shell.gearboxFront));
  // The output shaft is on the model's own x axis, so it turns about it where it is.
  const shaft = add('outputShaft', laid(shell.shaft));
  add('can', laid(shell.can));
  add('cap', laid(shell.cap));
  add('tail', laid(shell.tail));
  const terminals = laid(shell.terminals);
  add('terminals', terminals, k.own(materialFor('tin')));

  // The gears (tt3777.ts, GEARS): the output shaft's big gear, then back towards the motor a pair on each of two
  // pins, each pair a small gear fixed to a big one, and last the crown gear, which the motor's own gear turns from
  // the side. They're in a line along the gearbox, each standing across it as the output shaft does.
  const g = GEARS;
  const m = g.module.mm;
  const apart = centresApart(TEETH.small, TEETH.big, m);
  const [secondZ, firstZ] = [-apart, -2 * apart];
  const motorReach = pitchRadius(TEETH.motor, g.crownModule.mm);
  // Across the gearbox (x): the crown gear's face is beside the motor's gear; the big gears are staggered to pass.
  const crownBack = -motorReach + 0.1 - g.crownTooth.mm - g.crownDisc.mm;
  const outputGear = addInside('gears', across(spurGear(TEETH.big, m, g.thick.mm), crownBack));
  const second = addInside(
    'gears',
    across(joined([spurGear(TEETH.small, m, -crownBack), spurGear(TEETH.big, m, g.thick.mm).translate(0, 0, -crownBack)]), crownBack),
  );
  const first = addInside(
    'gears',
    across(
      joined([
        ...crownGear(TEETH.crown, g.crownModule.mm, g.crownDisc.mm, g.crownTooth.mm),
        spurGear(TEETH.small, m, g.thick.mm - crownBack - g.crownDisc.mm).translate(0, 0, g.crownDisc.mm),
      ]),
      crownBack,
    ),
  );
  second.position.z = secondZ;
  first.position.z = firstZ;
  // The motor's gear, on the motor's own shaft: where the crown gear's rim comes nearest the motor.
  const motorGearZ = firstZ - pitchRadius(TEETH.crown, g.crownModule.mm);
  const motorGear = addInside('gears', spurGear(TEETH.motor, g.crownModule.mm, g.motorGearLong.mm).translate(0, 0, motorGearZ - g.motorGearLong.mm / 2));
  // The two pins the middle gears turn on: they don't turn themselves.
  const pins = [secondZ, firstZ].map((z) => new THREE.CylinderGeometry(g.pin.mm / 2, g.pin.mm / 2, g.pinLong.mm, 16).rotateZ(QUARTER).translate(0, 0, z));
  addInside('gears', mergeGeometries(pins), k.own(materialFor('steel')));
  for (const pin of pins) pin.dispose();

  // How each turns for a turn of the output shaft. Angles here go round the output shaft's axis, from up (+y)
  // towards +z, and each pin is straight back (−z) from the one before.
  const back = -QUARTER;
  const outputTurning: Turning = { teeth: TEETH.big, rest: back, rate: 1 };
  const secondTurning = meshedWith(outputTurning, TEETH.small, back);
  const firstTurning = meshedWith(onShaftOf(secondTurning, TEETH.big), TEETH.small, back);
  // The crown gear is beside the motor's gear, not in line with it, so the motor's gear goes round its own axis
  // (along the gearbox) the other way to the crown gear's turn about its own.
  const motorTurns = -firstTurning.rate * (TEETH.crown / TEETH.motor);

  // What's in the motor's can (tt3777.ts, MOTOR_INSIDE): the rotor on its shaft, which runs from the end that shows
  // at the back right through to the motor's gear, and a magnet either side of it.
  const mi = MOTOR_INSIDE;
  const [canBox, capBox, tailBox] = [shell.can, shell.cap, shell.tail].map((piece) => {
    const turned = laid(piece);
    turned.computeBoundingBox();
    const around = (turned.boundingBox ?? new THREE.Box3()).clone();
    turned.dispose();
    return around;
  });
  const [rotorFrom, rotorTo] = [canBox.min.z + mi.clear.mm, canBox.max.z - mi.clear.mm];
  const shaftAcross = tailBox.max.y - tailBox.min.y;
  const wound = joined([
    threePoles(mi.rotor.mm / 2, mi.hub.mm / 2, rotorFrom, rotorTo),
    alongZ(mi.commutator.mm / 2, canBox.min.z - mi.commutatorLong.mm - 0.3, canBox.min.z - 0.3),
  ]);
  const rotor = addInside('rotor', wound);
  const motorShaft = addInside('rotor', alongZ(shaftAcross / 2, capBox.min.z, motorGearZ + g.motorGearLong.mm / 2), k.own(materialFor('steel')));
  const magnetOuter = mi.magnetOuter.mm / 2;
  const magnets = [QUARTER, -QUARTER].map((about) => arcSlab(magnetOuter, magnetOuter - mi.magnetThick.mm, about, 1.4, rotorFrom, rotorTo));
  addInside('magnets', mergeGeometries(magnets));
  for (const magnet of magnets) magnet.dispose();

  // The two terminals: on the side of the end cap, one above the motor's axis and one below. Each one's pin is the
  // middle of its outer face.
  const [above, below] = [new THREE.Box3(), new THREE.Box3()];
  const corners = terminals.getAttribute('position');
  const corner = new THREE.Vector3();
  for (let i = 0; i < corners.count; i++) {
    corner.fromBufferAttribute(corners, i);
    (corner.y > 0 ? above : below).expandByPoint(corner);
  }
  const out = above.max.x;
  const along = (above.min.z + above.max.z) / 2;
  const [upper, lower] = [(above.min.y + above.max.y) / 2, (below.min.y + below.max.y) / 2];
  const pin = (id: string, name: string, y: number): PinDecl => ({ id, name, at: [0, y - upper, 0], direction: [1, 0, 0], widthMm: TERMINAL.wide.mm, piece: 'terminals' });
  const anchors = {
    plus: k.anchor('terminals', out + 2, upper, along),
    minus: k.anchor('terminals', out + 2, lower, along),
    shaft: k.anchor('outputShaft', 20, 0, 0),
  };
  const base = k.model([out, upper, along], [pin('plus', '+', upper), pin('minus', '−', lower)], anchors);
  const setShaft = (angle: number) => {
    shaft.rotation.x = angle;
    outputGear.rotation.x = turnOf(outputTurning, angle);
    second.rotation.x = turnOf(secondTurning, angle);
    first.rotation.x = turnOf(firstTurning, angle);
    for (const spinning of [motorGear, rotor, motorShaft]) spinning.rotation.z = motorTurns * angle;
  };
  setShaft(0);
  return { ...base, shaft, motorTurns, setShaft };
}
