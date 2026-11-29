/** The 3D view's sun, as the light dial sets it. */
import { describe, expect, it } from 'vitest';
import { cleanLight, DEFAULT_LIGHT, MIN_ELEVATION, towardsSun } from './light';

describe('the light', () => {
  it('starts where the studio’s sun is: towards (0.3, 0.6, 0.4)', () => {
    const [x, y, z] = towardsSun(DEFAULT_LIGHT);
    const length = Math.hypot(0.3, 0.6, 0.4);
    expect(x).toBeCloseTo(0.3 / length, 9);
    expect(y).toBeCloseTo(0.6 / length, 9);
    expect(z).toBeCloseTo(0.4 / length, 9);
  });

  it('comes from where the dial says: 90° round is from the board’s right, 90° up straight overhead', () => {
    const [x, y, z] = towardsSun({ azimuth: 90, elevation: 0, intensity: 1 });
    expect([x, y, z].map((n) => Math.round(n * 1e9) / 1e9)).toEqual([1, 0, 0]);
    expect(towardsSun({ azimuth: 33, elevation: 90, intensity: 1 })[1]).toBeCloseTo(1, 9);
  });

  it('keeps within what the dial allows: never below its lowest, round in 0 to 360°, never brighter than its most', () => {
    const light = cleanLight({ azimuth: -90, elevation: -20, intensity: 99 });
    expect(light.azimuth).toBe(270);
    expect(light.elevation).toBe(MIN_ELEVATION);
    expect(light.intensity).toBe(3);
    expect(cleanLight({ azimuth: Number.NaN, elevation: 40, intensity: 1 }).azimuth).toBe(DEFAULT_LIGHT.azimuth);
  });
});
