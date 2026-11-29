/**
 * What's inside a part: marked as it's added, and left out of the box the part is measured by, so that a gear turning
 * inside a case never moves the case.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { box } from './geometry';
import { boxOf, isInside, kit, outsideBox } from './model';

const PIECES = ['shell', 'gear'] as const;

function build() {
  const k = kit(PIECES, { shell: 'blackBody', gear: 'whiteBody' }, { shell: 0, gear: 10 });
  const shell = k.add('shell', box(10, 10, 10, 0, 0, 0));
  // A wide, flat thing inside, as big across as the shell is: turned an eighth of a turn, the box round it is bigger.
  const gear = k.addInside('gear', box(9.8, 1, 9.8, 0, 0, 0));
  return { model: k.model([0, 0, 0], [], {}), shell, gear };
}

describe('what’s inside a part', () => {
  it('is marked as it’s added, and is still a piece you can point at', () => {
    const { model, shell, gear } = build();
    expect(isInside(gear)).toBe(true);
    expect(isInside(shell)).toBe(false);
    expect(model.pickables).toContain(gear);
    expect(model.pieceOf(gear)).toBe('gear');
    model.dispose();
  });

  it('is left out of the part’s box, which is the same as three.js’s own when nothing is inside', () => {
    const { model, gear } = build();
    const whole = boxOf(model);
    const outside = outsideBox(model.root);
    expect(outside.min.toArray()).toEqual(whole.min.toArray());
    expect(outside.max.toArray()).toEqual(whole.max.toArray());
    // Turned, the inside's own box swells past the shell: three.js's box of the whole grows, the outside's doesn't.
    gear.rotation.y = Math.PI / 4;
    expect(boxOf(model).max.x).toBeGreaterThan(5.5);
    expect(outsideBox(model.root).max.x).toBeCloseTo(5, 9);
    expect(outsideBox(model.root).min.x).toBeCloseTo(-5, 9);
    model.dispose();
  });

  it('boxes each mesh where it is, however its part is turned or moved', () => {
    const { model } = build();
    const holder = new THREE.Group();
    holder.add(model.root);
    holder.position.set(3, 0, -2);
    holder.scale.setScalar(2);
    const moved = outsideBox(holder);
    expect(moved.min.toArray()).toEqual(new THREE.Box3().setFromObject(holder.children[0].children[0].children[0]).min.toArray());
    expect(moved.max.x).toBeCloseTo(13, 9);
    expect(moved.min.z).toBeCloseTo(-12, 9);
    model.dispose();
  });
});
