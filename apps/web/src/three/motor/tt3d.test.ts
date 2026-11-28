/**
 * The TT gear motor in 3D: Adafruit's own model of it, against the three sizes the drawing on its page prints, lying on
 * its side with its output shaft level and its two terminals one above the other.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADAFRUIT_3777_TT as TT } from '@bench/engine';
import { motor } from '../../kinds/motor/model';
import type { PartReading } from '../../sim';
import { KIND3D } from '../board/registry';
import { boxOf } from '../core/model';
import { shellOf, withShellsServed } from '../shells/forTests';
import type { Shell } from '../shells/load';
import { buildTt, type TtModel } from './buildTt';
import { TT_INFO, TT_PIECES } from './pieces';
import { MODEL, TT3777 } from './tt3777';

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
    const all = sizeOf(boxOf(model));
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

  it('leaves Adafruit’s shapes as they were for the next motor built from them', () => {
    const before = shell.shaft.getAttribute('position').getY(0);
    buildTt(shell).dispose();
    expect(shell.shaft.getAttribute('position').getY(0)).toBe(before);
  });
});
