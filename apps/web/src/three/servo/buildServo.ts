import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { centresApart, meshedWith, onShaftOf, spurGear, turnOf, type Turning } from '../core/gears';
import { box, cylinder } from '../core/geometry';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { SERVO_PIECES, type ServoPiece } from './pieces';
import { INSIDE, SERVO_TEETH, SG90, SHAPE } from './sg90';

/**
 * The SG90 as three.js meshes (docs/3d.md), one group per piece, built from the sizes on TowerPro's page (sg90.ts).
 * It stands on its base, its output shaft up at the +x end of its body; its three wires leave the other end. The
 * ground wire's end is the origin.
 */
export interface Servo3d extends Model3d<ServoPiece> {
  /** Points the arm: degrees as the servo counts them, 0 along +x, 90 towards −z, 180 along −x. */
  setAngle(degrees: number): void;
  /** The arm's own mesh, which turns. */
  readonly arm: THREE.Mesh;
  /** Where the output shaft's axis is, in the model's own frame: what the arm turns about. */
  readonly axis: readonly [x: number, z: number];
  /** How many times the motor's gear turns for one turn of the arm, as the gears drawn work out. */
  readonly motorTurns: number;
}

/** What each piece is made of (docs/3d.md §4): stand-ins. */
const MADE_OF: Readonly<Record<ServoPiece, FinishName>> = {
  case: 'blueBody',
  shaft: 'whiteBody',
  horn: 'whiteBody',
  wires: 'blackBody',
  // Plastic gears, drawn white; a steel can; a dark body for the sensor; a board the green of Bench's others.
  gears: 'whiteBody',
  motor: 'steel',
  pot: 'greyBody',
  board: 'greenMask',
};

/** A gear built flat in x–y, stood up: its axis along y from `y`, a tooth pointing along +x. */
const stood = (gear: THREE.BufferGeometry, y: number) => gear.rotateX(-Math.PI / 2).translate(0, y, 0);

/** A big gear with a small one on top of it, as one shape: the pair turns as one. */
function pair(big: number, small: number, module: number, thick: number, smallLong: number, bore: number): THREE.BufferGeometry {
  const parts = [spurGear(big, module, thick, bore), spurGear(small, module, smallLong, bore).translate(0, 0, thick)];
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

/** The three wires' colours, as the one-page SG90 sheet names them: ground, supply, signal. Paint, by eye. */
export const WIRE_PAINT = { gnd: '#6b4a2b', vcc: '#c8372d', signal: '#e8862a' } as const;

export function buildServo(): Servo3d {
  // Taken apart: what's in the case lifts out above it, the board lowest and the gears highest, then the shaft and
  // the arm above them.
  const lift: Record<ServoPiece, number> = { case: 0, wires: 0, board: 27, motor: 28, pot: 28, gears: 31, shaft: 33, horn: 36 };
  const k = kit(SERVO_PIECES, MADE_OF, lift);
  const { add, addInside } = k;
  const s = SG90;
  const half = s.long.mm / 2;
  const shaftX = half - SHAPE.shaftFromEnd.mm;

  // The case: the body up to its flat top, the raised part the gears are under, and the two tabs.
  const body = [
    box(s.long.mm, SHAPE.shoulder.mm, s.wide.mm, 0, SHAPE.shoulder.mm / 2, 0),
    cylinder(SHAPE.turret.mm / 2, SHAPE.shoulder.mm, s.caseTop.mm, shaftX, 0, 40),
    box(s.acrossTabs.mm, SHAPE.tabThick.mm, s.wide.mm, 0, s.tabs.mm + SHAPE.tabThick.mm / 2, 0),
  ].map((geometry) => geometry.toNonIndexed());
  add('case', mergeGeometries(body));
  for (const geometry of body) geometry.dispose();

  // The output shaft, up out of the raised part.
  add('shaft', cylinder(SHAPE.shaft.mm / 2, s.caseTop.mm, s.shaftTop.mm, shaftX, 0, 24));

  // The arm: built about the model's own up axis, pointing along +x, then stood on the shaft. It turns about itself.
  const hub = cylinder(SHAPE.hornWide.mm / 2, 0, SHAPE.hornThick.mm, 0, 0, 24).toNonIndexed();
  const blade = box(SHAPE.hornLong.mm, SHAPE.hornThick.mm, SHAPE.hornWide.mm * 0.6, SHAPE.hornLong.mm / 2, SHAPE.hornThick.mm / 2, 0).toNonIndexed();
  const arm = add('horn', mergeGeometries([hub, blade]));
  hub.dispose();
  blade.dispose();
  arm.position.set(shaftX, s.shaftTop.mm, 0);

  // What's in the case (sg90.ts, INSIDE). The gears: the output shaft's own at the top, and below it three pairs,
  // each a big gear with a small one on it, by turns on a pin beside the output shaft and loose on the shaft itself;
  // the motor's gear turns the lowest. Each pair is a layer higher than the one that turns it.
  const i = INSIDE;
  const t = SERVO_TEETH;
  const m = i.module.mm;
  const pinX = shaftX - centresApart(t.small, t.big, m);
  const motorX = pinX - centresApart(t.motor, t.first, m);
  const layer = (n: number) => i.gearsFrom.mm + n * (i.gearThick.mm + i.gearGap.mm);
  const bore = i.outputInside.mm;
  const firstPair = addInside('gears', stood(pair(t.first, t.small, m, i.gearThick.mm, i.smallLong.mm, i.pin.mm), layer(0)));
  const secondPair = addInside('gears', stood(pair(t.big, t.small, m, i.gearThick.mm, i.smallLong.mm, bore), layer(1)));
  const thirdPair = addInside('gears', stood(pair(t.big, t.small, m, i.gearThick.mm, i.smallLong.mm, i.pin.mm), layer(2)));
  // The last gear, and the output shaft inside the case: up from the sensor, through the loose pair, to the case's top.
  const potTop = i.potFrom.mm + i.potHigh.mm;
  const last = [stood(spurGear(t.big, m, i.gearThick.mm), layer(3)), cylinder(bore / 2, potTop, s.caseTop.mm, 0, 0, 24).toNonIndexed()];
  const lastGear = addInside('gears', mergeGeometries(last));
  for (const part of last) part.dispose();
  const motorGear = addInside('gears', stood(spurGear(t.motor, m, i.gearThick.mm + 2 * i.gearGap.mm), layer(0) - i.gearGap.mm));
  for (const onPin of [firstPair, thirdPair]) onPin.position.x = pinX;
  for (const onShaft of [secondPair, lastGear]) onShaft.position.x = shaftX;
  motorGear.position.x = motorX;
  // The pin the first and third pairs turn on: it doesn't turn.
  addInside('gears', cylinder(i.pin.mm / 2, layer(0) - 0.7, layer(2) + i.gearThick.mm + i.smallLong.mm + 0.3, pinX, 0, 12), k.own(materialFor('steel')));

  // How each turns for a turn of the arm. Angles go round as the arm's do: from +x towards −z. The pin is back
  // along the body (−x) from the output shaft, and the motor further back still.
  const lastTurning: Turning = { teeth: t.big, rest: 0, rate: 1 };
  const thirdTurning = meshedWith(lastTurning, t.small, Math.PI);
  const secondTurning = meshedWith(onShaftOf(thirdTurning, t.big), t.small, 0);
  const firstTurning = meshedWith(onShaftOf(secondTurning, t.big), t.small, Math.PI);
  const motorTurning = meshedWith(onShaftOf(firstTurning, t.first), t.motor, Math.PI);

  // The motor, standing at the end away from the shaft, its own shaft up to its gear.
  const motorTop = i.motorFrom.mm + i.motorHigh.mm;
  const motor = [cylinder(i.motor.mm / 2, i.motorFrom.mm, motorTop, motorX, 0, 32), cylinder(i.motorShaft.mm / 2, motorTop, layer(0) + i.gearThick.mm, motorX, 0, 12)];
  addInside('motor', mergeGeometries(motor));
  for (const part of motor) part.dispose();

  // The position sensor under the output shaft, on three legs down to the board.
  const boardTop = i.board.mm + i.boardThick.mm;
  addInside('pot', cylinder(i.pot.mm / 2, i.potFrom.mm, potTop, shaftX, 0, 32));
  const legs = [-1, 0, 1].map((n) => box(i.potLeg.mm, i.potFrom.mm - boardTop, i.potLeg.mm, shaftX + i.pot.mm / 2 - i.potLeg.mm, (i.potFrom.mm + boardTop) / 2, n * i.potLegsApart.mm));
  addInside('pot', mergeGeometries(legs), k.own(materialFor('tin')));
  for (const leg of legs) leg.dispose();

  // The board across the bottom, with its chip, under the motor.
  addInside('board', box(s.long.mm - 2 * i.boardInset.mm, i.boardThick.mm, s.wide.mm - 2 * i.boardInset.mm, 0, i.board.mm + i.boardThick.mm / 2, 0));
  addInside('board', box(i.chip.mm, i.chipHigh.mm, i.chip.mm, motorX + 2, boardTop + i.chipHigh.mm / 2, 0), k.own(materialFor('blackBody')));

  // The three wires, out of the end away from the shaft, low down: ground, supply, signal, each in its own colour.
  // They leave the case side by side and spread out to their ends, so each end can be pointed at on its own.
  const out = -half - SHAPE.wireLong.mm;
  const leaves = (i: number) => (i - 1) * SHAPE.wirePitch.mm;
  const wireAt = (i: number) => (i - 1) * SHAPE.endsPitch.mm;
  (['gnd', 'vcc', 'signal'] as const).forEach((id, i) => {
    // From a little inside the case to its end.
    const from = new THREE.Vector3(-half + 1, SHAPE.wireUp.mm, leaves(i));
    const to = new THREE.Vector3(out, SHAPE.wireUp.mm, wireAt(i));
    const wire = new THREE.CylinderGeometry(SHAPE.wire.mm / 2, SHAPE.wire.mm / 2, from.distanceTo(to), 12);
    wire.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    wire.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    add('wires', wire, k.own(new THREE.MeshStandardMaterial({ color: WIRE_PAINT[id], metalness: 0, roughness: 0.6 })));
  });

  const pin = (id: string, name: string, i: number): PinDecl => ({ id, name, at: [0, 0, wireAt(i) - wireAt(0)], direction: [-1, 0, 0], widthMm: SHAPE.wire.mm });
  const anchors = {
    gnd: k.anchor('wires', out - 1.5, SHAPE.wireUp.mm, wireAt(0)),
    vcc: k.anchor('wires', out - 1.5, SHAPE.wireUp.mm + 1.5, wireAt(1)),
    signal: k.anchor('wires', out - 1.5, SHAPE.wireUp.mm, wireAt(2)),
    arm: k.anchor('horn', shaftX, s.shaftTop.mm + 3, 0),
  };
  const origin = [out, SHAPE.wireUp.mm, wireAt(0)] as const;
  const base = k.model(origin, [pin('gnd', 'GND (brown)', 0), pin('vcc', 'V+ (red)', 1), pin('signal', 'signal (orange)', 2)], anchors);
  const setAngle = (degrees: number) => {
    const turned = (degrees * Math.PI) / 180;
    arm.rotation.y = turned;
    lastGear.rotation.y = turnOf(lastTurning, turned);
    thirdPair.rotation.y = turnOf(thirdTurning, turned);
    secondPair.rotation.y = turnOf(secondTurning, turned);
    firstPair.rotation.y = turnOf(firstTurning, turned);
    motorGear.rotation.y = turnOf(motorTurning, turned);
  };
  setAngle(90);
  return { ...base, setAngle, arm, axis: [shaftX - origin[0], -origin[2]], motorTurns: motorTurning.rate };
}
