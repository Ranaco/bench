import { describe, expect, it } from 'vitest';
import { heatStep } from '../../heat/palette';
import { pieceSteps } from './pieceSteps';

describe('the heat step each piece of a model is drawn at', () => {
  const SPOTS = { regulator: ['regulator'], chip: ['chip', 'can'] };

  it('is cold all over when nothing is known of the part', () => {
    const steps = pieceSteps(undefined, undefined);
    expect(steps.of('body')).toBe(0);
    expect(steps.of(undefined)).toBe(0);
  });

  it('is one step all over for a part that only says how much heat it gives off', () => {
    const steps = pieceSteps({ watts: 0.25 }, undefined);
    expect(heatStep(0.25)).toBeGreaterThan(0);
    for (const piece of ['body', 'leads', undefined]) expect(steps.of(piece)).toBe(heatStep(0.25));
  });

  it('is one step all over when the kind names hot spots but the reading does not share the heat out', () => {
    const steps = pieceSteps({ watts: 0.25 }, SPOTS);
    expect(steps.of('chip')).toBe(heatStep(0.25));
    expect(steps.of('board')).toBe(heatStep(0.25));
  });

  it('gives each hot spot its own step, and leaves the rest of the model cold', () => {
    const steps = pieceSteps({ watts: 0.7, spots: { regulator: 0.4, chip: 0.3 } }, SPOTS);
    expect(steps.of('regulator')).toBe(heatStep(0.4));
    expect(steps.of('chip')).toBe(heatStep(0.3));
    expect(steps.of('can')).toBe(heatStep(0.3));
    expect(steps.of('board')).toBe(0);
    expect(steps.of(undefined)).toBe(0);
  });

  it('is cold at a spot the reading says nothing of', () => {
    expect(pieceSteps({ watts: 0.4, spots: { regulator: 0.4 } }, SPOTS).of('chip')).toBe(0);
  });

  it('has a key that changes only when a step does', () => {
    const a = pieceSteps({ watts: 0.7, spots: { regulator: 0.4, chip: 0.3 } }, SPOTS);
    const same = pieceSteps({ watts: 0.7001, spots: { regulator: 0.4001, chip: 0.3001 } }, SPOTS);
    const hotter = pieceSteps({ watts: 5, spots: { regulator: 4.7, chip: 0.3 } }, SPOTS);
    expect(same.key).toBe(a.key);
    expect(hotter.key).not.toBe(a.key);
    expect(pieceSteps({ watts: 0.25 }, undefined).key).toBe(String(heatStep(0.25)));
  });
});
