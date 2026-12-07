import { describe, expect, it } from 'vitest';
import { along, ease, moveMs } from './path';

describe('the hand’s path', () => {
  it('starts and ends exactly where it should, still at both ends', () => {
    const a = { x: 10, y: 20 };
    const b = { x: 410, y: 120 };
    expect(along(a, b, 0)).toEqual(a);
    expect(along(a, b, 1).x).toBeCloseTo(b.x, 9);
    expect(along(a, b, 1).y).toBeCloseTo(b.y, 9);
    expect(ease(0.001)).toBeLessThan(1e-7);
    expect(1 - ease(0.999)).toBeLessThan(1e-7);
  });

  it('bows a little to one side on the way, and takes longer the further it goes, within a hand’s times', () => {
    const middle = along({ x: 0, y: 0 }, { x: 400, y: 0 }, 0.5);
    expect(middle.x).toBeCloseTo(200, 6);
    expect(Math.abs(middle.y)).toBeGreaterThan(10);
    expect(moveMs(10)).toBe(280);
    expect(moveMs(560)).toBe(400);
    expect(moveMs(5000)).toBe(900);
    expect(moveMs(560, 0.45)).toBeCloseTo(180, 6);
  });
});
