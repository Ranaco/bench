/**
 * The slide switch in 3D: the sizes E-Switch's EG1218 drawing prints, three terminals in a row with common in the
 * middle, and a slider that sits at the end of its travel nearest the side it joins common to.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { slideSwitch } from '../../kinds/switch/model';
import { KIND3D } from '../board/registry';
import { buildSwitch, type Switch3d } from './buildSwitch';
import { EG1218, INSIDE } from './eg1218';
import { SWITCH_INFO, SWITCH_PIECES } from './pieces';

const boxOfPiece = (model: Switch3d, name: string) => {
  const piece = model.root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  model.root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
const middleOf = (box: THREE.Box3) => box.getCenter(new THREE.Vector3());

describe('the slide switch in 3D', () => {
  it('is the size its drawing prints: 11.6 × 4.0 mm, 5.4 mm high, a 2 mm slider standing 2 mm above it', () => {
    const model = buildSwitch();
    const housing = boxOfPiece(model, 'housing');
    expect(sizeOf(housing).x).toBeCloseTo(EG1218.long.mm, 6);
    expect(sizeOf(housing).z).toBeCloseTo(EG1218.wide.mm, 6);
    // The slot drawn on its top is a hair proud of it.
    expect(housing.max.y).toBeCloseTo(EG1218.high.mm, 1);
    expect(housing.min.y).toBeCloseTo(0, 6);
    const slider = boxOfPiece(model, 'slider');
    expect(sizeOf(slider).x).toBeCloseTo(EG1218.slider.mm, 6);
    expect(sizeOf(slider).z).toBeCloseTo(EG1218.slider.mm, 6);
    expect(slider.max.y).toBeCloseTo(EG1218.high.mm + EG1218.sliderHigh.mm, 6);
    model.dispose();
  });

  it('has three terminals 2.5 mm apart, 0.6 × 0.5 mm, 4.7 mm below the body, common in the middle of it', () => {
    const model = buildSwitch();
    const [a, common, b] = ['terminalA', 'common', 'terminalB'].map((name) => boxOfPiece(model, name));
    for (const terminal of [a, common, b]) {
      expect(sizeOf(terminal).x).toBeCloseTo(EG1218.terminalWide.mm, 6);
      expect(sizeOf(terminal).z).toBeCloseTo(EG1218.terminalThick.mm, 6);
      expect(terminal.min.y).toBeCloseTo(-EG1218.below.mm, 6);
    }
    expect(middleOf(a).x).toBeCloseTo(0, 6);
    expect(middleOf(common).x - middleOf(a).x).toBeCloseTo(EG1218.pitch.mm, 6);
    expect(middleOf(b).x - middleOf(common).x).toBeCloseTo(EG1218.pitch.mm, 6);
    expect(middleOf(common).x).toBeCloseTo(middleOf(boxOfPiece(model, 'housing')).x, 6);
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(slideSwitch.pins.map((pin) => pin.id).sort());
    expect(model.pins.map((pin) => [pin.id, pin.at[0]])).toEqual([
      ['a', 0],
      ['common', EG1218.pitch.mm],
      ['b', 2 * EG1218.pitch.mm],
    ]);
    model.dispose();
  });

  it('slides 2.5 mm from one side to the other, towards the terminal it joins common to, as the drawing shows it', () => {
    const model = buildSwitch();
    const at = () => middleOf(boxOfPiece(model, 'slider')).x;
    const common = middleOf(boxOfPiece(model, 'common')).x;
    model.setSide('a');
    const onA = at();
    model.setSide('b');
    const onB = at();
    expect(onB - onA).toBeCloseTo(EG1218.travel.mm, 6);
    // Either side of the middle terminal, by the same amount: side A towards terminal 1.
    expect(common - onA).toBeCloseTo(EG1218.travel.mm / 2, 6);
    expect(onB - common).toBeCloseTo(EG1218.travel.mm / 2, 6);
    // It never leaves the body.
    const housing = boxOfPiece(model, 'housing');
    for (const side of ['a', 'b'] as const) {
      model.setSide(side);
      const slider = boxOfPiece(model, 'slider');
      expect(slider.min.x).toBeGreaterThan(housing.min.x);
      expect(slider.max.x).toBeLessThan(housing.max.x);
    }
    model.dispose();
  });

  it('carries a bridge inside that joins common to the side the slider is at, and to neither on the way across', () => {
    const model = buildSwitch();
    const housing = boxOfPiece(model, 'housing');
    const touches = (name: string) => {
      const terminal = boxOfPiece(model, name);
      const bridge = boxOfPiece(model, 'bridge');
      // Resting on the terminal's top, and over all of it.
      return Math.abs(bridge.min.y - terminal.max.y) < 1e-6 && bridge.min.x <= terminal.min.x + 1e-6 && bridge.max.x >= terminal.max.x - 1e-6;
    };
    model.setSide('a');
    expect([touches('terminalA'), touches('common'), touches('terminalB')]).toEqual([true, true, false]);
    expect(middleOf(boxOfPiece(model, 'bridge')).x).toBeCloseTo(middleOf(boxOfPiece(model, 'slider')).x, 6);
    model.setSide('b');
    expect([touches('terminalA'), touches('common'), touches('terminalB')]).toEqual([false, true, true]);
    expect(middleOf(boxOfPiece(model, 'bridge')).x).toBeCloseTo(middleOf(boxOfPiece(model, 'slider')).x, 6);
    // Inside the body either way, clear of its walls, with the slider's stem reaching down to it.
    for (const side of ['a', 'b'] as const) {
      model.setSide(side);
      const bridge = boxOfPiece(model, 'bridge');
      expect(housing.containsBox(bridge)).toBe(true);
      expect(sizeOf(bridge).z).toBeLessThan(EG1218.wide.mm - 1);
      expect(boxOfPiece(model, 'slider').min.y).toBeCloseTo(bridge.max.y, 6);
    }
    // Non-shorting: half way across, it would have let go of one side before reaching the other.
    const half = INSIDE.bridge.mm / 2;
    const midway = EG1218.pitch.mm;
    expect(midway - half).toBeGreaterThan(EG1218.terminalWide.mm / 2);
    expect(midway + half).toBeLessThan(2 * EG1218.pitch.mm - EG1218.terminalWide.mm / 2);
    expect(model.pieceOf(model.bridge)).toBe('bridge');
    model.dispose();
  });

  it('explains every piece, says where its shape comes from, and has something to point at for each', () => {
    const model = buildSwitch();
    expect(model.pieces).toEqual(SWITCH_PIECES);
    for (const piece of SWITCH_PIECES) {
      expect(SWITCH_INFO[piece].does.length, piece).toBeGreaterThan(20);
      expect(SWITCH_INFO[piece].source.length, piece).toBeGreaterThan(20);
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === piece), piece).toBe(true);
    }
    expect(model.pieceOf(model.knob)).toBe('slider');
    model.dispose();
  });
});

describe('the slide switch on the board', () => {
  const kind = KIND3D.switch;
  if (!kind?.update) throw new Error('no slide switch on the board');
  const update: NonNullable<typeof kind.update> = (...given) => kind.update?.(...given) ?? false;
  const part = (side: string) => ({ id: 'S1', kind: 'switch', label: 'S1', x: 0, y: 0, rotation: 0, props: { side } }) as const;

  it('is worked by its slider, and only that', () => {
    expect([...(kind.actuators ?? [])]).toEqual(['slider']);
  });

  it('follows the side its part is set to, and says it moved only when it did', () => {
    const model = kind.build({ side: 'a' }) as Switch3d;
    update(model, part('a'), undefined);
    const onA = model.knob.position.x;
    expect(update(model, part('a'), undefined)).toBe(false);
    expect(update(model, part('b'), undefined)).toBe(true);
    expect(model.knob.position.x - onA).toBeCloseTo(EG1218.travel.mm, 9);
    expect(update(model, part('a'), undefined)).toBe(true);
    expect(model.knob.position.x).toBeCloseTo(onA, 9);
    model.dispose();
  });
});
