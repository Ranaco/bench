/**
 * Tests for your radio link (packages/engine/src/lesson-12-remote/radio.ts). They wait as "todo" until strength()
 * stops throwing NotWrittenYet; then each job's tests check it, in order: job 1's pass once you've written it, job 2's
 * once you've written that too, and so on.
 */
import { describe, expect, it } from 'vitest';
import { ESP32_RADIO, type Code } from '../../src/index';
import { isWritten } from '../fixtures';
import { implementations } from '../implementations';

const SPEC = ESP32_RADIO;
const WAVELENGTH = 299_792_458 / SPEC.frequency;
/** Free space's loss over `d` m, dB (the Friis equation). */
const freeLoss = (d: number) => 20 * Math.log10((4 * Math.PI * d) / WAVELENGTH);
/** A hand's height and a toy car's antenna's, m. */
const HAND = 1;
const CAR = 0.05;

/** The class under test: Bench's default, or yours. */
type RadioClass = Code['radio'];

function suite(Radio: RadioClass, label: string) {
  const written = isWritten(() => {
    new Radio('R1').strength({ metres: 1, heights: [HAND, HAND], walls: 0 });
  });
  if (!written) {
    it.todo(`Radio link: strength(), job 1 first (${label})`);
    return;
  }

  const strength = (metres: number, heights: readonly [number, number], walls = 0) => new Radio('R1').strength({ metres, heights, walls });

  describe(`Radio link, job 1: free space (${label})`, () => {
    // Both antennas high up: the floor's far away, and only the spreading counts.
    it('loses what the Friis equation says over the straight line between them', () => {
      for (const metres of [1, 10, 100]) expect(strength(metres, [20, 20])).toBeCloseTo(SPEC.txPower - freeLoss(metres), 6);
    });

    it('takes the straight line, heights and all: 3 m along and 4 m up is 5 m', () => {
      expect(strength(3, [20, 24])).toBeCloseTo(SPEC.txPower - freeLoss(5), 6);
    });

    it('loses 6 dB each time the distance doubles', () => {
      expect(strength(10, [20, 20]) - strength(20, [20, 20])).toBeCloseTo(20 * Math.log10(2), 6);
    });
  });

  describe(`Radio link, job 2: near the floor (${label})`, () => {
    const crossover = (4 * Math.PI * HAND * CAR) / WAVELENGTH;

    it('still loses only free space’s inside the crossover', () => {
      const metres = crossover / 2;
      expect(strength(metres, [HAND, CAR])).toBeCloseTo(SPEC.txPower - freeLoss(Math.hypot(metres, HAND - CAR)), 6);
    });

    it('past it, loses 40 log d − 20 log(one height × the other): about −86 dBm at 100 m to a car', () => {
      const expected = SPEC.txPower - (40 * Math.log10(100) - 20 * Math.log10(HAND * CAR));
      expect(strength(100, [HAND, CAR])).toBeCloseTo(expected, 6);
      expect(expected).toBeCloseTo(-86.5, 1);
    });

    it('loses 12 dB each time the distance doubles, past it', () => {
      expect(strength(50, [HAND, CAR]) - strength(100, [HAND, CAR])).toBeCloseTo(40 * Math.log10(2), 6);
    });

    it('comes to the ESP32’s sensitivity about 194 m from a car on the floor', () => {
      expect(strength(194, [HAND, CAR])).toBeCloseTo(SPEC.sensitivity, 0);
    });
  });

  describe(`Radio link, job 3: walls (${label})`, () => {
    it('takes a wall’s loss off for each wall between', () => {
      for (const walls of [1, 2, 3]) expect(strength(30, [HAND, CAR]) - strength(30, [HAND, CAR], walls)).toBeCloseTo(walls * SPEC.wallLoss, 6);
    });
  });
}

for (const { code, label } of implementations('radio')) suite(code, label);
