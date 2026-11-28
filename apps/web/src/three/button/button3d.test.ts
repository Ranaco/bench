/**
 * The push button in 3D: KiCad's 6 mm tact switch the sizes E-Switch prints for the TL1105, two pairs of legs for its
 * two contacts, and a cap that goes down as far as the datasheet says when it's pressed.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { button } from '../../kinds/button/model';
import type { PartReading } from '../../sim';
import { KIND3D } from '../board/registry';
import { shellOf, withShellsServed } from '../shells/forTests';
import { shellBox, type Shell } from '../shells/load';
import { buildButton, type Button3d } from './buildButton';
import { BUTTON_INFO, BUTTON_PIECES } from './pieces';
import { TL1105 } from './tl1105';

let shell: Shell;
beforeAll(async () => {
  shell = await shellOf('button-6mm');
});

const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
const middleOf = (box: THREE.Box3) => box.getCenter(new THREE.Vector3());

describe('KiCad’s 6 mm push button, as an E-Switch TL1105', () => {
  it('is the sizes its datasheet prints: 6 mm square, 3.6 mm high, a 3.5 mm cap with its top at 4.3 mm', () => {
    const body = shellBox(shell, ['body', 'cover']);
    expect(sizeOf(body).x).toBeCloseTo(TL1105.body.mm, 2);
    expect(sizeOf(body).z).toBeCloseTo(TL1105.body.mm, 2);
    expect(shellBox(shell, ['cover']).max.y).toBeCloseTo(TL1105.bodyHigh.mm, 2);
    const cap = shellBox(shell, ['cap']);
    expect(sizeOf(cap).x).toBeCloseTo(TL1105.cap.mm, 2);
    expect(sizeOf(cap).z).toBeCloseTo(TL1105.cap.mm, 2);
    expect(cap.max.y).toBeCloseTo(TL1105.capTop.mm, 2);
    // The cap is in the middle of the body.
    expect(middleOf(cap).x).toBeCloseTo(middleOf(body).x, 2);
    expect(middleOf(cap).z).toBeCloseTo(middleOf(body).z, 2);
  });

  it('comes without its legs: KiCad’s bow out to 7.17 mm above the board, and the drawing prints 7.90 ± 0.3 below it', () => {
    expect(Object.keys(shell).sort()).toEqual(['body', 'cap', 'cover']);
    expect(shellBox(shell).min.y).toBeCloseTo(0, 2);
    expect(7.17).toBeLessThan(TL1105.bow.mm - 0.3);
  });
});

describe('the push button’s legs, built to the drawing', () => {
  /** A pair's corners, as [how far from the body's middle, how high] pairs. */
  const cornersOf = (model: Button3d, piece: string) => {
    model.root.updateWorldMatrix(true, true);
    const mesh = model.pickables.find((one) => model.pieceOf(one) === piece);
    if (!mesh) throw new Error(`no ${piece}`);
    const at = mesh.geometry.getAttribute('position');
    const middle = middleOf(new THREE.Box3().setFromObject(model.root.getObjectByName('body') ?? model.root));
    const point = new THREE.Vector3();
    return Array.from({ length: at.count }, (_, i) => {
      point.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
      return { out: point.x - middle.x, y: point.y, z: point.z };
    });
  };

  it('are 0.7 mm wide, 3.5 mm below the board, 6.5 mm apart at their feet and 7.9 mm across where they bow', () => {
    const model = buildButton(shell);
    for (const piece of ['legsA', 'legsB']) {
      const corners = cornersOf(model, piece);
      const zs = corners.map((corner) => corner.z);
      expect(Math.max(...zs) - Math.min(...zs), `${piece} wide`).toBeCloseTo(TL1105.legWide.mm, 6);
      expect(Math.min(...corners.map((corner) => corner.y)), `${piece} below`).toBeCloseTo(-TL1105.legsBelow.mm, 6);
      // Across the bow: within 7.90 ± 0.3, and it's below the board.
      const widest = Math.max(...corners.map((corner) => Math.abs(corner.out)));
      expect(2 * widest).toBeGreaterThanOrEqual(TL1105.bow.mm - 0.3);
      expect(2 * widest).toBeLessThanOrEqual(TL1105.bow.mm + 0.3);
      expect(corners.filter((corner) => Math.abs(corner.out) > TL1105.across.mm / 2 + TL1105.legThick.mm).every((corner) => corner.y < 0)).toBe(true);
      // At their tips, the two legs' middles are 6.5 mm apart (± 0.2), 0.3 mm thick, one each side of the body.
      const tips = corners.filter((corner) => corner.y < -TL1105.legsBelow.mm + 1e-6);
      for (const side of [-1, 1]) {
        const outs = tips.filter((corner) => Math.sign(corner.out) === side).map((corner) => Math.abs(corner.out));
        expect(Math.max(...outs) - Math.min(...outs), 'thick').toBeCloseTo(TL1105.legThick.mm, 6);
        expect(Math.max(...outs) + Math.min(...outs), 'feet apart').toBeCloseTo(TL1105.across.mm, 6);
      }
    }
    model.dispose();
  });

  it('are in two pairs 4.5 mm apart, either side of the body’s middle', () => {
    const model = buildButton(shell);
    const zOf = (piece: string) => {
      const zs = cornersOf(model, piece).map((corner) => corner.z);
      return (Math.max(...zs) + Math.min(...zs)) / 2;
    };
    const body = middleOf(new THREE.Box3().setFromObject(model.root.getObjectByName('body') ?? model.root));
    expect(zOf('legsB') - zOf('legsA')).toBeCloseTo(TL1105.apart.mm, 6);
    expect((zOf('legsA') + zOf('legsB')) / 2).toBeCloseTo(body.z, 4);
    // Pin 1, the origin, is the first pair's left foot where it goes into the board.
    expect(zOf('legsA')).toBeCloseTo(0, 6);
    model.dispose();
  });
});

describe('the push button’s model', () => {
  it('has a piece for the body, the cover, the cap and each pair of legs, each with a card', () => {
    const model = buildButton(shell);
    expect(model.pieces).toEqual(BUTTON_PIECES);
    expect(Object.keys(BUTTON_INFO).sort()).toEqual([...BUTTON_PIECES].sort());
    expect(model.pickables).toHaveLength(5);
    expect(model.pieceOf(model.cap)).toBe('cap');
    model.dispose();
  });

  it('has a pin on each pair of legs, where the part’s two pins are', () => {
    const model = buildButton(shell);
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(button.pins.map((pin) => pin.id).sort());
    expect(model.pins.find((pin) => pin.id === 'a')?.at).toEqual([0, 0, 0]);
    expect(model.pins.find((pin) => pin.id === 'b')?.at).toEqual([0, 0, TL1105.apart.mm]);
    model.dispose();
  });

  it('pushes its cap down by the 0.25 mm the datasheet gives, and lets it back up', () => {
    const model = buildButton(shell);
    const top = () => new THREE.Box3().setFromObject(model.cap).max.y;
    const up = top();
    model.setPressed(true);
    expect(up - top()).toBeCloseTo(TL1105.travel.mm, 6);
    model.setPressed(false);
    expect(top()).toBeCloseTo(up, 6);
    model.dispose();
  });
});

describe('the push button on the board', () => {
  const kind = KIND3D.button;
  if (!kind?.update) throw new Error('no push button on the board');
  const update: NonNullable<typeof kind.update> = (...given) => kind.update?.(...given) ?? false;
  const reading = (closed: boolean | undefined) => ({ written: true, closed }) as PartReading;
  const part = { id: 'S1', kind: 'button', label: 'S1', x: 0, y: 0, rotation: 0, props: {} } as const;
  let model: Button3d;
  beforeAll(async () => {
    await withShellsServed(async () => {
      await kind.preload?.({});
    });
    model = kind.build({}) as Button3d;
  });

  it('is pressed by its cap, and only that', () => {
    expect([...(kind.actuators ?? [])]).toEqual(['cap']);
  });

  it('goes down while its contacts are closed, and says it moved; says nothing changed when nothing did', () => {
    expect(update(model, part, reading(false))).toBe(true);
    expect(model.cap.position.y).toBe(0);
    expect(update(model, part, reading(true))).toBe(true);
    expect(model.cap.position.y).toBeCloseTo(-TL1105.travel.mm, 9);
    expect(update(model, part, reading(true))).toBe(false);
    expect(update(model, part, undefined)).toBe(true);
    expect(model.cap.position.y).toBe(0);
  });
});
