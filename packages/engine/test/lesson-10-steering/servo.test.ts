/**
 * Tests for your servo (packages/engine/src/lesson-10-steering/servo.ts). They wait as "todo" until aim() stops
 * throwing NotWrittenYet; then each job's tests check it, in order: job 1's pass once you've written it, job 2's
 * once you've written that too, and so on.
 */
import { describe, expect, it } from 'vitest';
import { Battery, Circuit, GROUND, TICK, TOWERPRO_SG90, type Code, type Node } from '../../src/index';
import { expectConserved, isWritten, SpyStamp } from '../fixtures';
import { implementations } from '../implementations';

const SHEET = TOWERPRO_SG90;
/** The middle of its travel, and the pulse for it. */
const MIDDLE = SHEET.travelDegrees / 2;
const MIDDLE_PULSE = (SHEET.endPulses[0] + SHEET.endPulses[1]) / 2;
/** A step bigger than any turn: all the way there. */
const ANY = 1000;
/** Microseconds of pulse to a degree of travel: 1000 µs over 180°. */
const US_PER_DEGREE = (SHEET.endPulses[1] - SHEET.endPulses[0]) / SHEET.travelDegrees;

describe('The SG90’s sheet, as Bench reads it', () => {
  it('turns 180° for 1000 to 2000 µs, 60° in 0.1 s at 4.8 V, and ignores less than 10 µs', () => {
    expect(SHEET.endPulses).toEqual([1000, 2000]);
    expect(SHEET.travelDegrees).toBe(180);
    expect(SHEET.secondsPer60).toBe(0.1);
    expect(SHEET.ratedVolts).toBe(4.8);
    expect(SHEET.deadbandMicroseconds).toBe(10);
  });
});

/** The class under test: Bench's default, or yours. */
type ServoClass = Code['servo'];

function suite(Servo: ServoClass, label: string) {
  const written = isWritten(() => {
    new Servo('SV1', 1 as Node, GROUND, 2 as Node).stamp(new SpyStamp());
  });

  if (!written) {
    it.todo(`Servo: aim(), job 1 first (${label})`);
    return;
  }

  /** A servo with its arm at `angle`, turning already if `moving`. */
  const servoAt = (angle: number, moving = false) => Object.assign(new Servo('SV1', 1 as Node, GROUND, 2 as Node, SHEET, angle), { moving });

  /** A servo on a `volts` supply, getting pulses of `microseconds`; `run(seconds)` steps it on. */
  function rig(microseconds: number, volts = SHEET.ratedVolts) {
    const c = new Circuit();
    const vplus = c.node('V+');
    const signal = c.node('SIG');
    c.add(new Battery('B1', vplus, GROUND, volts, 0.001));
    const servo = c.add(new Servo('SV1', vplus, GROUND, signal));
    servo.pulse = () => microseconds;
    const run = (seconds: number) => {
      for (let t = 0; t < seconds - 1e-9; t += TICK) expect(c.step(TICK).converged).toBe(true);
      return servo.angle;
    };
    return { c, servo, run };
  }

  describe(`Servo, job 1: where the pulse says (${label})`, () => {
    it('turns each end’s pulse into that end, and the middle’s into the middle', () => {
      expect(servoAt(MIDDLE).aim(SHEET.endPulses[0], ANY)).toBeCloseTo(0, 9);
      expect(servoAt(MIDDLE).aim(SHEET.endPulses[1], ANY)).toBeCloseTo(SHEET.travelDegrees, 9);
      expect(servoAt(0).aim(MIDDLE_PULSE, ANY)).toBeCloseTo(MIDDLE, 9);
    });

    it('is in step with the pulse in between: 1250 µs is 45°, 1750 µs is 135°', () => {
      expect(servoAt(MIDDLE).aim(1250, ANY)).toBeCloseTo(45, 9);
      expect(servoAt(MIDDLE).aim(1750, ANY)).toBeCloseTo(135, 9);
    });

    it('on a board, its arm gets to where the pulse says, and holds', () => {
      const { c, servo, run } = rig(1750);
      expect(run(1)).toBeCloseTo(135, 6);
      expect(servo.mode()).toBe('holding');
      expectConserved(c);
    });

    it('past either end, its arm is against the stop', () => {
      const { run } = rig(544);
      expect(run(1)).toBe(0);
    });
  });

  describe(`Servo, job 2: at its own speed (${label})`, () => {
    it('goes no further than its step towards where it’s told, either way', () => {
      expect(servoAt(MIDDLE).aim(SHEET.endPulses[1], 10)).toBeCloseTo(MIDDLE + 10, 9);
      expect(servoAt(MIDDLE).aim(SHEET.endPulses[0], 10)).toBeCloseTo(MIDDLE - 10, 9);
    });

    it('stops where it’s told, and doesn’t go past it', () => {
      expect(servoAt(85, true).aim(MIDDLE_PULSE, 10)).toBeCloseTo(MIDDLE, 9);
      expect(servoAt(95, true).aim(MIDDLE_PULSE, 10)).toBeCloseTo(MIDDLE, 9);
    });

    it('on a board at 4.8 V, turns 60° in 0.1 s, as its sheet says, and draws more while it does', () => {
      const { c, servo, run } = rig(SHEET.endPulses[1]);
      expect(run(0.1)).toBeCloseTo(MIDDLE + 60, 0);
      expect(servo.mode()).toBe('moving');
      const reading = { time: c.time, dt: TICK, ambient: 25, voltage: (n: Node) => c.voltage(n), across: (a: Node, b: Node) => c.across(a, b), branchCurrent: () => 0 };
      expect(servo.current(reading)).toBeCloseTo(SHEET.movingAmps, 3);
      expect(run(0.1)).toBeCloseTo(SHEET.travelDegrees, 6);
      run(TICK);
      expect(servo.mode()).toBe('holding');
      expect(servo.current(reading)).toBeCloseTo(SHEET.idleAmps, 4);
      expectConserved(c);
    });

    it('turns slower on less: at 3.6 V, 45° in 0.1 s', () => {
      const { run } = rig(SHEET.endPulses[1], 3.6);
      expect(run(0.1)).toBeCloseTo(MIDDLE + 45, 0);
    });
  });

  describe(`Servo, job 3: its dead band (${label})`, () => {
    it('holding still, doesn’t answer a change smaller than its dead band', () => {
      const small = MIDDLE_PULSE + 0.5 * SHEET.deadbandMicroseconds;
      expect(servoAt(MIDDLE).aim(small, 10)).toBe(MIDDLE);
    });

    it('does answer one bigger than it', () => {
      const bigger = MIDDLE_PULSE + 1.5 * SHEET.deadbandMicroseconds;
      expect(servoAt(MIDDLE).aim(bigger, 10)).toBeCloseTo(MIDDLE + (1.5 * SHEET.deadbandMicroseconds) / US_PER_DEGREE, 9);
    });

    it('once moving, goes all the way, however close', () => {
      const small = MIDDLE_PULSE + 0.5 * SHEET.deadbandMicroseconds;
      expect(servoAt(MIDDLE, true).aim(small, 10)).toBeCloseTo(MIDDLE + (0.5 * SHEET.deadbandMicroseconds) / US_PER_DEGREE, 9);
    });

    it('on a board, a pulse wobbling by a few µs leaves it still', () => {
      const c = new Circuit();
      const vplus = c.node('V+');
      c.add(new Battery('B1', vplus, GROUND, SHEET.ratedVolts, 0.001));
      const servo = c.add(new Servo('SV1', vplus, GROUND, c.node('SIG')));
      let width = MIDDLE_PULSE;
      servo.pulse = () => width;
      for (let n = 0; n < 200; n++) {
        width = MIDDLE_PULSE + (n % 2 === 0 ? 3 : -3);
        c.step(TICK);
      }
      expect(servo.angle).toBe(MIDDLE);
      expect(servo.mode()).toBe('holding');
    });
  });
}

describe.each(implementations('servo'))('$label', ({ code, label }) => {
  suite(code, label);
});
