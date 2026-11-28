/**
 * The servo in 3D: the six sizes TowerPro's page prints for the SG90, an arm that points where the servo's symbol's
 * does, and its three wires in the order the part's pins are.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { servo } from '../../kinds/servo/model';
import type { PartReading } from '../../sim';
import { KIND3D } from '../board/registry';
import { boxOf } from '../core/model';
import { buildServo, type Servo3d } from './buildServo';
import { SERVO_INFO, SERVO_PIECES } from './pieces';
import { SG90, SHAPE } from './sg90';

const boxOfPiece = (model: Servo3d, name: string) => {
  const piece = model.root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  model.root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
/** The corners of a piece's first mesh, as it was built. */
const cornersOf = (model: Servo3d, piece: string) => {
  const mesh = model.pickables.find((one) => model.pieceOf(one) === piece);
  if (!mesh) throw new Error(`no ${piece}`);
  return mesh.geometry.getAttribute('position');
};

describe('the SG90 in 3D', () => {
  it('is the sizes TowerPro’s page prints: 22.7 × 12.2 mm, 32.3 across the tabs, 27 to the top of the case, 30.3 to the top of the shaft', () => {
    const model = buildServo();
    const body = boxOfPiece(model, 'case');
    expect(sizeOf(body).x).toBeCloseTo(SG90.acrossTabs.mm, 4);
    expect(sizeOf(body).z).toBeCloseTo(SG90.wide.mm, 4);
    expect(sizeOf(body).y).toBeCloseTo(SG90.caseTop.mm, 4);
    const shaft = boxOfPiece(model, 'shaft');
    expect(shaft.max.y - body.min.y).toBeCloseTo(SG90.shaftTop.mm, 4);
    // The body itself, under the tabs: 22.7 long. Its corners below the tabs' height reach no further.
    const at = cornersOf(model, 'case');
    let [least, most] = [Infinity, -Infinity];
    for (let i = 0; i < at.count; i++) {
      if (at.getY(i) >= SG90.tabs.mm - 1e-6) continue;
      least = Math.min(least, at.getX(i));
      most = Math.max(most, at.getX(i));
    }
    expect(most - least).toBeCloseTo(SG90.long.mm, 4);
    model.dispose();
  });

  it('has its tabs 17 mm up, and its shaft towards one end of the body, off its middle', () => {
    const model = buildServo();
    const body = boxOfPiece(model, 'case');
    const at = cornersOf(model, 'case');
    // The lowest corner out past the body's end is the tabs' underside.
    let under = Infinity;
    for (let i = 0; i < at.count; i++) if (Math.abs(at.getX(i)) > SG90.long.mm / 2 + 1e-6) under = Math.min(under, at.getY(i));
    expect(under).toBeCloseTo(SG90.tabs.mm, 4);
    const shaft = boxOfPiece(model, 'shaft').getCenter(new THREE.Vector3());
    const middle = body.getCenter(new THREE.Vector3());
    expect(shaft.x - middle.x).toBeCloseTo(SG90.long.mm / 2 - SHAPE.shaftFromEnd.mm, 4);
    expect(shaft.z).toBeCloseTo(middle.z, 4);
    model.dispose();
  });

  it('has three wires out of the end away from the shaft, in the order of the part’s pins: ground, supply, signal', () => {
    const model = buildServo();
    expect(model.pins.map((pin) => pin.id)).toEqual(servo.pins.map((pin) => pin.id));
    // Their ends are spread to 2.54 mm apart: no closer than an ESP32 board's pins, which can each be pointed at.
    expect(model.pins.map((pin) => pin.at[2])).toEqual([0, SHAPE.endsPitch.mm, 2 * SHAPE.endsPitch.mm]);
    expect(SHAPE.endsPitch.mm).toBeGreaterThanOrEqual(2.54);
    // Each wire's own end is where its pin is.
    const wires = model.pickables.filter((mesh) => model.pieceOf(mesh) === 'wires');
    expect(wires).toHaveLength(3);
    model.root.updateWorldMatrix(true, true);
    wires.forEach((wire, i) => {
      const box = new THREE.Box3().setFromObject(wire);
      // (A wire that slants has an end that isn't square to x: its rim is a hair either side of the pin.)
      expect(Math.abs(box.min.x)).toBeLessThan(0.2);
      const corners = wire.geometry.getAttribute('position');
      // The end of it furthest out: its corners there are round the pin.
      let [least, most] = [Infinity, -Infinity];
      const at = new THREE.Vector3();
      for (let c = 0; c < corners.count; c++) {
        at.fromBufferAttribute(corners, c).applyMatrix4(wire.matrixWorld);
        if (at.x > 0.6) continue;
        least = Math.min(least, at.z);
        most = Math.max(most, at.z);
      }
      expect((least + most) / 2).toBeCloseTo(model.pins[i].at[2], 0);
    });
    for (const pin of model.pins) expect(pin.direction).toEqual([-1, 0, 0]);
    // The ground wire's end is the origin, and nothing reaches further that way than the wires' own ends.
    const all = boxOf(model);
    expect(Math.abs(all.min.x)).toBeLessThan(0.2);
    expect(boxOfPiece(model, 'shaft').getCenter(new THREE.Vector3()).x).toBeGreaterThan(boxOfPiece(model, 'case').getCenter(new THREE.Vector3()).x);
    model.dispose();
  });

  it('points its arm as the symbol’s points: 0 along the body towards the shaft’s end, 90 across it, 180 back along it', () => {
    const model = buildServo();
    const tip = () => {
      const box = boxOfPiece(model, 'horn');
      const shaft = boxOfPiece(model, 'shaft').getCenter(new THREE.Vector3());
      // The arm's far end: the corner of its box furthest from the shaft.
      const far = new THREE.Vector3(Math.abs(box.max.x - shaft.x) > Math.abs(box.min.x - shaft.x) ? box.max.x : box.min.x, 0, Math.abs(box.max.z - shaft.z) > Math.abs(box.min.z - shaft.z) ? box.max.z : box.min.z);
      return { x: far.x - shaft.x, z: far.z - shaft.z };
    };
    model.setAngle(0);
    expect(tip().x).toBeCloseTo(SHAPE.hornLong.mm, 4);
    model.setAngle(90);
    // Up, on the symbol: towards the top of the board, which is −z.
    expect(tip().z).toBeCloseTo(-SHAPE.hornLong.mm, 4);
    model.setAngle(180);
    expect(tip().x).toBeCloseTo(-SHAPE.hornLong.mm, 4);
    // It turns about the shaft, where it stands: that's the axis the model gives for it.
    const stood = model.arm.getWorldPosition(new THREE.Vector3());
    const shaft = boxOfPiece(model, 'shaft').getCenter(new THREE.Vector3());
    expect(stood.x).toBeCloseTo(shaft.x, 4);
    expect(stood.z).toBeCloseTo(shaft.z, 4);
    expect(model.axis[0]).toBeCloseTo(shaft.x, 4);
    expect(model.axis[1]).toBeCloseTo(shaft.z, 4);
    model.dispose();
  });

  it('explains every piece, says where its shape comes from, and has something to point at for each', () => {
    const model = buildServo();
    expect(model.pieces).toEqual(SERVO_PIECES);
    for (const piece of SERVO_PIECES) {
      expect(SERVO_INFO[piece].does.length, piece).toBeGreaterThan(20);
      expect(SERVO_INFO[piece].source.length, piece).toBeGreaterThan(20);
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === piece), piece).toBe(true);
    }
    model.dispose();
  });
});

describe('the servo on the board', () => {
  const kind = KIND3D.servo;
  if (!kind?.update) throw new Error('no servo on the board');
  const update: NonNullable<typeof kind.update> = (...given) => kind.update?.(...given) ?? false;
  const part = { id: 'SV1', kind: 'servo', label: 'SV1', x: 0, y: 0, rotation: 0, props: {} } as const;
  const reading = (angle: number) => ({ written: true, servo: { angle } }) as PartReading;

  it('points its arm where the circuit says, straight across when it isn’t running, and says when it moved', () => {
    const model = kind.build({}) as Servo3d;
    update(model, part, undefined);
    expect(model.arm.rotation.y).toBeCloseTo(Math.PI / 2, 9);
    expect(update(model, part, undefined)).toBe(false);
    expect(update(model, part, reading(30))).toBe(true);
    expect(model.arm.rotation.y).toBeCloseTo(Math.PI / 6, 9);
    expect(update(model, part, reading(30))).toBe(false);
    model.dispose();
  });
});
