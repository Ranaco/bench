/**
 * Tests for your steering axle (packages/engine/src/lesson-11-car/axle.ts). They wait as "todo" until steer() stops
 * throwing NotWrittenYet; then each job's tests check it, in order: job 1's pass once you've written it, job 2's once
 * you've written that too, and so on.
 */
import { describe, expect, it } from 'vitest';
import { STARTER_AXLE, type Code } from '../../src/index';
import { isWritten } from '../fixtures';
import { implementations } from '../implementations';

const SPEC = STARTER_AXLE;
const WHEELBASE = 0.15;
const RADIANS = Math.PI / 180;
const cot = (degrees: number) => 1 / Math.tan(degrees * RADIANS);

/** The class under test: Bench's default, or yours. */
type AxleClass = Code['axle'];

function suite(Axle: AxleClass, label: string) {
  const written = isWritten(() => {
    new Axle('A1').steer(STARTER_AXLE.straight);
  });
  if (!written) {
    it.todo(`Steering axle: steer(), job 1 first (${label})`);
    return;
  }

  /** Each wheel's angle with the servo's arm at `arm`. */
  const steer = (arm: number) => {
    const axle = new Axle('A1');
    axle.wheelbase = WHEELBASE;
    return axle.steer(arm);
  };
  /** How far the link alone turns the wheels for the arm at `arm`. */
  const link = (arm: number) => (arm - SPEC.straight) * SPEC.linkRatio;

  describe(`Steering axle, job 1: through the link (${label})`, () => {
    it('points both wheels straight ahead with the arm in the middle', () => {
      const { left, right } = steer(SPEC.straight);
      expect(left).toBeCloseTo(0, 9);
      expect(right).toBeCloseTo(0, 9);
    });

    it('turns both wheels left (+) for the arm past the middle, and right (−) for it short of it', () => {
      const leftTurn = steer(SPEC.straight + 10);
      const rightTurn = steer(SPEC.straight - 10);
      expect(leftTurn.left).toBeGreaterThan(0);
      expect(leftTurn.right).toBeGreaterThan(0);
      expect(rightTurn.left).toBeLessThan(0);
      expect(rightTurn.right).toBeLessThan(0);
    });

    it('turns them about as far as the link says: the outer wheel no more, the inner no less', () => {
      for (const arm of [80, 95, 105, 110]) {
        const { left, right } = steer(arm);
        const [inner, outer] = arm > SPEC.straight ? [left, right] : [-right, -left];
        const angle = Math.abs(link(arm));
        expect(outer).toBeLessThanOrEqual(angle + 1e-9);
        expect(inner).toBeGreaterThanOrEqual(angle - 1e-9);
      }
    });
  });

  describe(`Steering axle, job 2: the inner wheel turns more (${label})`, () => {
    it('turns the inner wheel further than the outer one, whichever way it turns', () => {
      const leftTurn = steer(SPEC.straight + 15);
      expect(leftTurn.left).toBeGreaterThan(leftTurn.right);
      const rightTurn = steer(SPEC.straight - 15);
      expect(-rightTurn.right).toBeGreaterThan(-rightTurn.left);
    });

    it('turns both wheels round one point on the back axle’s line: cot(outer) − cot(inner) = track ÷ wheelbase', () => {
      for (const arm of [95, 100, 110]) {
        const { left, right } = steer(arm);
        expect(cot(right) - cot(left)).toBeCloseTo(SPEC.track / WHEELBASE, 9);
      }
    });

    it('puts that point where the link’s angle says: wheelbase ÷ tan(angle) from the car’s middle', () => {
      const arm = 100;
      const { left } = steer(arm);
      const radius = WHEELBASE / Math.tan(link(arm) * RADIANS);
      expect(left).toBeCloseTo(Math.atan2(WHEELBASE, radius - SPEC.track / 2) / RADIANS, 9);
    });
  });

  describe(`Steering axle, job 3: its stops (${label})`, () => {
    it('turns no wheel past its stop, either way, with the arm at either end of its travel', () => {
      for (const arm of [0, 180]) {
        const { left, right } = steer(arm);
        expect(Math.abs(left)).toBeLessThanOrEqual(SPEC.maxLock + 1e-9);
        expect(Math.abs(right)).toBeLessThanOrEqual(SPEC.maxLock + 1e-9);
      }
    });

    it('stops the inner wheel at its stop, turned hard, and the outer one where the rod tied to it leaves it', () => {
      // The inner wheel at maxLock goes round a point wheelbase ÷ tan(maxLock) away; the outer one is a track further.
      const outer = Math.atan2(WHEELBASE, WHEELBASE / Math.tan(SPEC.maxLock * RADIANS) + SPEC.track) / RADIANS;
      const leftTurn = steer(180);
      expect(leftTurn.left).toBeCloseTo(SPEC.maxLock, 9);
      expect(leftTurn.right).toBeCloseTo(outer, 9);
      const rightTurn = steer(0);
      expect(rightTurn.right).toBeCloseTo(-SPEC.maxLock, 9);
      expect(rightTurn.left).toBeCloseTo(-outer, 9);
    });
  });
}

for (const { code, label } of implementations('axle')) suite(code, label);
