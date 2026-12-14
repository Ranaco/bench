/**
 * The TT gear motor in 3D: Adafruit's own model of it, against the three sizes the drawing on its page prints, lying on
 * its side with its output shaft level and its two terminals one above the other.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADAFRUIT_3777_TT as TT } from '@bench/engine';
import { motor } from '../../kinds/motor/model';
import type { PartReading } from '../../sim';
import { place } from '../board/place';
import { KIND3D } from '../board/registry';
import { MM_PER_UNIT } from '../board/scale';
import { centresApart, tipRadius } from '../core/gears';
import { boxOf, isInside, outsideBox } from '../core/model';
import { shellOf, withShellsServed } from '../shells/forTests';
import type { Shell } from '../shells/load';
import { buildTt, type TtModel } from './buildTt';
import { TT_INFO, TT_PIECES } from './pieces';
import { GEARS, MODEL, TEETH, TT3777 } from './tt3777';

let shell: Shell;
beforeAll(async () => {
  shell = await shellOf('motor-tt');
});

const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
const boxOfPiece = (model: TtModel, name: string) => {
  const piece = model.root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  model.root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};

describe('Adafruit’s TT gear motor', () => {
  it('is the height and the shaft’s length its drawing prints, and 0.6 mm longer than the drawing’s 70.00', () => {
    const model = buildTt(shell);
    const all = sizeOf(outsideBox(model.root));
    // Lying on its narrow side: its length along z, its shaft along x, its height up.
    expect(all.x).toBeCloseTo(TT3777.acrossShaft.mm, 1);
    expect(all.y).toBeCloseTo(TT3777.high.mm, 1);
    expect(all.z).toBeCloseTo(MODEL.long.mm, 1);
    expect(all.z - TT3777.long.mm).toBeGreaterThan(0);
    expect(all.z - TT3777.long.mm).toBeLessThan(0.7);
    model.dispose();
  });

  it('has its output shaft level, through the gearbox and out both sides, and turns it about its own axis', () => {
    const model = buildTt(shell);
    const shaft = boxOfPiece(model, 'outputShaft');
    const gearbox = boxOfPiece(model, 'gearbox');
    expect(sizeOf(shaft).x).toBeCloseTo(TT3777.acrossShaft.mm, 1);
    expect(shaft.min.x).toBeLessThan(gearbox.min.x);
    expect(shaft.max.x).toBeGreaterThan(gearbox.max.x);
    // Turned, it stays where it is: its box is the same but for the flats on it.
    model.setShaft(Math.PI / 2);
    const turned = boxOfPiece(model, 'outputShaft');
    expect(turned.getCenter(new THREE.Vector3()).distanceTo(shaft.getCenter(new THREE.Vector3()))).toBeLessThan(0.05);
    expect(sizeOf(turned).x).toBeCloseTo(sizeOf(shaft).x, 6);
    expect(model.shaft.rotation.x).toBeCloseTo(Math.PI / 2, 9);
    model.dispose();
  });

  it('has its two terminals on the motor’s end cap, 10 mm apart, the upper one + and the origin', () => {
    const model = buildTt(shell);
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(motor.pins.map((pin) => pin.id).sort());
    const [plus, minus] = model.pins;
    expect([plus.id, ...plus.at]).toEqual(['plus', 0, 0, 0]);
    expect(minus.id).toBe('minus');
    expect(minus.at[0]).toBe(0);
    expect(minus.at[1]).toBeCloseTo(-MODEL.terminalsApart.mm, 1);
    expect(minus.at[2]).toBe(0);
    // The pins are on the terminals: at their outer face, at the motor's end of the whole thing.
    const terminals = boxOfPiece(model, 'terminals');
    expect(terminals.max.x).toBeCloseTo(0, 4);
    expect(terminals.max.y).toBeGreaterThan(0);
    expect(terminals.min.y).toBeLessThan(-MODEL.terminalsApart.mm);
    const all = boxOf(model);
    expect(terminals.getCenter(new THREE.Vector3()).z).toBeLessThan(all.getCenter(new THREE.Vector3()).z - 10);
    model.dispose();
  });

  /** Every corner of a piece's meshes, where it is now. */
  const cornersOf = (model: TtModel, piece: string) => {
    model.root.updateWorldMatrix(true, true);
    const corners: THREE.Vector3[] = [];
    for (const mesh of model.pickables.filter((one) => model.pieceOf(one) === piece)) {
      const at = mesh.geometry.getAttribute('position');
      for (let c = 0; c < at.count; c++) corners.push(new THREE.Vector3().fromBufferAttribute(at, c).applyMatrix4(mesh.matrixWorld));
    }
    return corners;
  };
  const roundCorners = (corners: readonly THREE.Vector3[]) => new THREE.Box3().setFromPoints([...corners]);

  it('has its gears inside the gearbox, its rotor and magnets inside the motor, however far it has turned, and is no bigger for them', () => {
    const model = buildTt(shell);
    const gearbox = boxOfPiece(model, 'gearbox');
    const motor = boxOfPiece(model, 'can').union(boxOfPiece(model, 'cap'));
    const outside = outsideBox(model.root);
    for (const angle of [0, 0.3, 1.1, 2.9, -4.2]) {
      model.setShaft(angle);
      // The gears' own corners, not a box round them as they turn: inside the gearbox, clear of its top and bottom.
      const gears = roundCorners(cornersOf(model, 'gears'));
      expect(gearbox.containsBox(gears), `gears at ${String(angle)}`).toBe(true);
      expect(gears.max.y).toBeLessThan(gearbox.max.y - 1);
      expect(gears.min.y).toBeGreaterThan(gearbox.min.y + 1);
      // The rotor is in the can and the cap, but for its shaft, which runs on into the gearbox to the motor's gear.
      const rotor = roundCorners(cornersOf(model, 'rotor'));
      expect(motor.clone().union(gearbox).containsBox(rotor), `rotor at ${String(angle)}`).toBe(true);
      const wound = roundCorners(cornersOf(model, 'rotor').filter((corner) => Math.hypot(corner.x - rotor.getCenter(new THREE.Vector3()).x, corner.y - rotor.getCenter(new THREE.Vector3()).y) > 1.5));
      expect(motor.containsBox(wound), `windings at ${String(angle)}`).toBe(true);
      expect(boxOfPiece(model, 'can').containsBox(roundCorners(cornersOf(model, 'magnets')))).toBe(true);
      // Turning what's inside changes nothing about the box it's measured by.
      expect(outsideBox(model.root).min.toArray()).toEqual(outside.min.toArray());
      expect(outsideBox(model.root).max.toArray()).toEqual(outside.max.toArray());
    }
    for (const piece of ['gears', 'rotor', 'magnets']) {
      expect(model.pickables.filter((mesh) => model.pieceOf(mesh) === piece).every(isInside), piece).toBe(true);
    }
    for (const piece of ['gearbox', 'outputShaft', 'can', 'cap', 'tail', 'terminals']) {
      expect(model.pickables.filter((mesh) => model.pieceOf(mesh) === piece).some(isInside), piece).toBe(false);
    }
    model.dispose();
  });

  it('draws a train of gears whose teeth multiply to the printed 1:48, each turning at its own speed', () => {
    expect((TEETH.crown / TEETH.motor) * (TEETH.big / TEETH.small) ** 2).toBe(TT.gearRatio);
    const model = buildTt(shell);
    expect(Math.abs(model.motorTurns)).toBeCloseTo(TT.gearRatio ?? 0, 9);
    const gears = model.pickables.filter((mesh) => model.pieceOf(mesh) === 'gears');
    // The output shaft's gear, the two pairs on their pins, the motor's gear, and the pins themselves.
    expect(gears).toHaveLength(5);
    const [output, second, first, motorGear] = gears;
    const at = (drive: number) => {
      model.setShaft(drive);
      return [output.rotation.x, second.rotation.x, first.rotation.x, motorGear.rotation.z];
    };
    const rest = at(0);
    const turned = at(0.01);
    const rates = turned.map((angle, n) => (angle - rest[n]) / 0.01);
    expect(rates[0]).toBeCloseTo(1, 6);
    expect(rates[1]).toBeCloseTo(-4, 6);
    expect(rates[2]).toBeCloseTo(16, 6);
    expect(Math.abs(rates[3])).toBeCloseTo(48, 6);
    // The output shaft's gear turns with the shaft itself, about the same axis.
    expect(output.rotation.x - model.shaft.rotation.x).toBeCloseTo(rest[0], 9);
    // The pins are a meshing distance apart, in a line back from the output shaft, and the big gears fit the gearbox.
    const apart = centresApart(TEETH.small, TEETH.big, GEARS.module.mm);
    expect(output.position.z - second.position.z).toBeCloseTo(apart, 9);
    expect(second.position.z - first.position.z).toBeCloseTo(apart, 9);
    expect(tipRadius(TEETH.big, GEARS.module.mm)).toBeLessThan(TT3777.high.mm / 2 - 1);
    // The rotor and its shaft turn with the motor's gear.
    const spinning = model.pickables.filter((mesh) => model.pieceOf(mesh) === 'rotor');
    for (const mesh of spinning) expect(mesh.rotation.z).toBeCloseTo(motorGear.rotation.z, 9);
    model.dispose();
  });

  it('explains every piece, says where its shape comes from, and has something to point at for each', () => {
    const model = buildTt(shell);
    expect(model.pieces).toEqual(TT_PIECES);
    for (const piece of TT_PIECES) {
      expect(TT_INFO[piece].does.length, piece).toBeGreaterThan(20);
      expect(TT_INFO[piece].source.length, piece).toBeGreaterThan(10);
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === piece), piece).toBe(true);
    }
    expect(model.pieceOf(model.shaft)).toBe('outputShaft');
    model.dispose();
  });

  it('turns its output shaft once for every 48 turns of the motor, at its true speed, where the Faulhaber’s is drawn slowed', async () => {
    const kind = KIND3D.motor;
    if (!kind?.update) throw new Error('no motor on the board');
    await withShellsServed(async () => {
      await kind.preload?.({ model: 'tt' });
    });
    const model = kind.build({ model: 'tt' }) as TtModel;
    const part = { id: 'M1', kind: 'motor', label: 'M1', x: 0, y: 0, rotation: 0, props: { model: 'tt' } } as const;
    const reading = (turns: number) => ({ written: true, motor: { turns } }) as PartReading;
    kind.update(model, part, reading(0));
    expect(model.shaft.rotation.x).toBeCloseTo(0, 9);
    // Twelve turns of the motor: a quarter turn of the shaft.
    expect(kind.update(model, part, reading(12))).toBe(true);
    expect(Math.abs(model.shaft.rotation.x)).toBeCloseTo(Math.PI / 2, 6);
    expect(kind.update(model, part, reading(12))).toBe(false);
    // 48 more: a whole turn, back where it was.
    kind.update(model, part, reading(60));
    expect(Math.abs(model.shaft.rotation.x)).toBeCloseTo(Math.PI / 2, 6);
    expect(TT.gearRatio).toBe(48);
    model.dispose();
  });

  it('stands flipped upside down with its output shaft where it was, as high, facing the other way', async () => {
    const kind = KIND3D.motor;
    if (!kind) throw new Error('no motor on the board');
    await withShellsServed(async () => {
      await kind.preload?.({ model: 'tt' });
    });
    const shaftOf = (mount: string) => {
      const props = { model: 'tt', mount };
      const model = kind.build(props) as TtModel;
      place({ id: 'M1', kind: 'motor', label: 'M1', x: 0, y: 0, rotation: 0, props }, kind, model);
      const at = boxOfPiece(model, 'outputShaft').getCenter(new THREE.Vector3()).multiplyScalar(MM_PER_UNIT);
      const axis = new THREE.Vector3(1, 0, 0).transformDirection(model.shaft.matrixWorld);
      model.dispose();
      return { at, axis };
    };
    const upright = shaftOf('upright');
    const flipped = shaftOf('flipped');
    // As high off the table (it's in the middle of the gearbox's height) and as far along the motor, to a tenth of a mm.
    expect(Math.abs(flipped.at.y - upright.at.y)).toBeLessThan(0.1);
    expect(Math.abs(flipped.at.z - upright.at.z)).toBeLessThan(0.1);
    expect(flipped.axis.dot(upright.axis)).toBeCloseTo(-1, 6);
    expect(kind.key({ model: 'tt', mount: 'flipped' })).not.toBe(kind.key({ model: 'tt' }));
  });

  it('leaves Adafruit’s shapes as they were for the next motor built from them', () => {
    const before = shell.shaft.getAttribute('position').getY(0);
    buildTt(shell).dispose();
    expect(shell.shaft.getAttribute('position').getY(0)).toBe(before);
  });
});
