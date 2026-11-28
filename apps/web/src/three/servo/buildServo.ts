import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cylinder } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { SERVO_PIECES, type ServoPiece } from './pieces';
import { SG90, SHAPE } from './sg90';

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
}

/** What each piece is made of (docs/3d.md §4): stand-ins. */
const MADE_OF: Readonly<Record<ServoPiece, FinishName>> = {
  case: 'blueBody',
  shaft: 'whiteBody',
  horn: 'whiteBody',
  wires: 'blackBody',
};

/** The three wires' colours, as the one-page SG90 sheet names them: ground, supply, signal. Paint, by eye. */
export const WIRE_PAINT = { gnd: '#6b4a2b', vcc: '#c8372d', signal: '#e8862a' } as const;

export function buildServo(): Servo3d {
  // Taken apart: the arm lifts off the shaft, and the shaft out of the case.
  const lift: Record<ServoPiece, number> = { case: 0, wires: 0, shaft: 6, horn: 12 };
  const k = kit(SERVO_PIECES, MADE_OF, lift);
  const { add } = k;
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
    arm.rotation.y = (degrees * Math.PI) / 180;
  };
  setAngle(90);
  return { ...base, setAngle, arm, axis: [shaftX - origin[0], -origin[2]] };
}
