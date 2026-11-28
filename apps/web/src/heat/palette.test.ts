/**
 * The heat map's colours: a thermal camera's rainbow on a blue table. A rainbow can't promise to be read by
 * brightness, so what's held here is what it can promise: its hues run one way, each step can be told from the
 * next, cold is far from every step and darker than everything, and everything shows on the table.
 */
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { HEAT_BANDS, HEAT_COLD, HEAT_COLD_BAND, HEAT_COLD_LINE, HEAT_DEEP, HEAT_RAMP, HEAT_STEPS, HEAT_TABLE, HEAT_WORDS, heatColour, heatStep, oklabOf, stepColour } from './palette';

const toLinear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How far apart two colours are in brightness, 1 to 21 (WCAG 2's contrast ratio). */
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
/** How different two colours look (the distance between them in OKLab: about 0.02 is the least the eye is sure of). */
const apart = (a: string, b: string) => {
  const [x, y] = [oklabOf(a), oklabOf(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const lightness = (hex: string) => oklabOf(hex)[0];
/** A colour's hue as an angle, counted so the scale's run from blue to pink never crosses the join (blue is 229°). */
const hue = (hex: string) => {
  const [, a, b] = oklabOf(hex);
  const degrees = (Math.atan2(b, a) * 180) / Math.PI;
  return degrees > 300 ? degrees - 360 : degrees < -60 ? degrees + 360 : degrees;
};
const STEPS = Array.from({ length: HEAT_STEPS }, (_, i) => stepColour(i + 1));
/** The words on the board, from the stylesheet. */
const token = (name: string) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(styles)?.[1] ?? '';

describe('The heat map’s colours', () => {
  it('run one way round the rainbow, blue to cyan to green to yellow to orange to red to pink, never doubling back', () => {
    const hues = STEPS.map(hue);
    for (let i = 1; i < hues.length; i++) expect(hues[i], `step ${String(i + 1)}`).toBeLessThan(hues[i - 1]);
    // From a light blue (about 229°) down through green (147°) and red (29°) to pink (-17°): less than once round.
    expect(hues[0]).toBeGreaterThan(215);
    expect(hues[0]).toBeLessThan(245);
    expect(hues[hues.length - 1]).toBeGreaterThan(-40);
    expect(hues[0] - hues[hues.length - 1]).toBeLessThan(330);
    expect(stepColour(HEAT_STEPS)).toBe(HEAT_RAMP[HEAT_RAMP.length - 1]);
    expect(heatColour(0)).toBe(HEAT_RAMP[0]);
  });

  it('can each be told from the next, the blues and greens too (where a rainbow goes flat)', () => {
    const steps = STEPS.slice(1).map((colour, i) => apart(colour, STEPS[i]));
    for (const [i, step] of steps.entries()) expect(step, `steps ${String(i + 1)} and ${String(i + 2)}`).toBeGreaterThan(0.035);
    // And much alike in size: no stretch of the scale where it barely moves.
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.7);
  });

  it('keep cold far from every step, and nothing like the pink of the hot end: a cold part is dark', () => {
    for (const cold of [HEAT_COLD, HEAT_DEEP]) {
      for (const step of STEPS) expect(apart(cold, step)).toBeGreaterThan(0.4);
      // Darker than the table, which is darker than every step of the scale: the colder, the darker.
      expect(lightness(cold)).toBeLessThan(lightness(HEAT_TABLE) - 0.08);
    }
    for (const step of STEPS) expect(lightness(step)).toBeGreaterThan(lightness(HEAT_TABLE) + 0.1);
  });

  it('draw a cold wire in violet: off the scale at the blue end, and far from every step of it', () => {
    for (const step of STEPS) expect(apart(HEAT_COLD_LINE, step)).toBeGreaterThan(0.25);
    // Past blue on the far side from cyan, where the scale doesn't go: between its blue (229°) and its pink (343°).
    expect(hue(HEAT_COLD_LINE)).toBeGreaterThan(hue(STEPS[0]) + 30);
    expect(hue(HEAT_COLD_LINE)).toBeLessThan(300);
  });

  it('all show on the table: by their colour, where they can’t by brightness', () => {
    // A blue table and a red part aren't far apart in brightness; what tells them apart is hue.
    for (const [i, colour] of STEPS.entries()) expect(apart(colour, HEAT_TABLE), `step ${String(i + 1)}`).toBeGreaterThan(0.3);
    expect(Math.min(...STEPS.map((colour) => contrast(colour, HEAT_TABLE)))).toBeGreaterThan(2.2);
    // A cold part is a darker shape on the table: its top not by much (it has only to be seen, not read), its
    // sides by more, down to the deepest shade.
    expect(apart(HEAT_COLD, HEAT_TABLE)).toBeGreaterThan(0.1);
    expect(contrast(HEAT_COLD, HEAT_TABLE)).toBeGreaterThan(1.4);
    expect(contrast(HEAT_DEEP, HEAT_TABLE)).toBeGreaterThan(1.8);
    // A thin cold line needs more than a cold face does: it's lighter than the table, and another hue.
    expect(contrast(HEAT_COLD_LINE, HEAT_TABLE)).toBeGreaterThan(1.8);
    expect(apart(HEAT_COLD_LINE, HEAT_TABLE)).toBeGreaterThan(0.15);
  });

  it('leave the board’s words readable on the table: its quieter ones are lightened for it', () => {
    expect(token('text')).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrast(token('text'), HEAT_TABLE)).toBeGreaterThan(7);
    expect(contrast(HEAT_WORDS.muted, HEAT_TABLE)).toBeGreaterThan(4.5);
    expect(contrast(HEAT_WORDS.faint, HEAT_TABLE)).toBeGreaterThan(3);
    // As they come, the quieter words wouldn't do: that's why they're changed.
    expect(contrast(token('muted'), HEAT_TABLE)).toBeLessThan(4.5);
    // Greys still: a word is never in a colour of the scale.
    for (const words of Object.values(HEAT_WORDS)) expect(Math.hypot(oklabOf(words)[1], oklabOf(words)[2])).toBeLessThan(0.04);
  });

  it('give nothing under a milliwatt, the first step just over it, the last at ten watts and beyond', () => {
    expect(heatStep(0)).toBe(0);
    expect(heatStep(0.001)).toBe(0);
    expect(heatStep(0.0011)).toBe(1);
    expect(heatStep(0.1)).toBe(HEAT_STEPS / 2);
    expect(heatStep(10)).toBe(HEAT_STEPS);
    expect(heatStep(400)).toBe(HEAT_STEPS);
  });
});

describe('The bands a model is drawn in', () => {
  it('are shades from the deepest dark up to cold, then cold, then every step of the scale', () => {
    expect(HEAT_BANDS).toHaveLength(HEAT_COLD_BAND + 1 + HEAT_STEPS);
    expect(HEAT_BANDS[0]).toBe(HEAT_DEEP);
    expect(HEAT_BANDS[HEAT_COLD_BAND]).toBe(HEAT_COLD);
    expect(HEAT_BANDS.slice(HEAT_COLD_BAND + 1)).toEqual(STEPS);
    // Under cold: each shade a little lighter than the one below.
    for (let i = 1; i <= HEAT_COLD_BAND; i++) {
      expect(lightness(HEAT_BANDS[i])).toBeGreaterThan(lightness(HEAT_BANDS[i - 1]));
      expect(apart(HEAT_BANDS[i], HEAT_BANDS[i - 1])).toBeGreaterThan(0.02);
    }
  });
});
