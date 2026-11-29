/**
 * A hobby servo, on its own: its arm goes where the pulse width says at its rated speed, holds there, ignores changes
 * inside its dead band, stays put with no pulses or too little supply, and draws more while it turns.
 */
import { describe, expect, it } from 'vitest';
import { Circuit, GROUND, ServoMotor, TICK, TOWERPRO_SG90 } from '../../src/index';
import { expectConserved, Source } from '../fixtures';

const SPEC = TOWERPRO_SG90;
const [LOW, HIGH] = SPEC.endPulses;
const MIDDLE = (LOW + HIGH) / 2;

/** A servo on a supply of `volts`, its pulses whatever `width` holds. */
function rig(volts = SPEC.ratedVolts, start?: number) {
  const c = new Circuit();
  const vplus = c.node('V+');
  const signal = c.node('signal');
  c.add(new Source('V1', vplus, GROUND, volts));
  const servo = c.add(new ServoMotor('SV1', vplus, GROUND, signal, SPEC, start));
  const width: { us: number | undefined } = { us: undefined };
  servo.pulse = () => width.us;
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += TICK) c.step(TICK);
  };
  return { c, servo, width, run };
}

describe('A hobby servo', () => {
  it('starts in the middle of its travel, and maps the pulse width along it, held to its ends', () => {
    const { servo } = rig();
    expect(servo.angle).toBe(SPEC.travelDegrees / 2);
    expect(servo.angleFor(LOW)).toBe(0);
    expect(servo.angleFor(MIDDLE)).toBe(SPEC.travelDegrees / 2);
    expect(servo.angleFor(HIGH)).toBe(SPEC.travelDegrees);
    expect(servo.angleFor(LOW - 300)).toBe(0);
    expect(servo.angleFor(HIGH + 300)).toBe(SPEC.travelDegrees);
  });

  it('turns to where its pulses say at its rated speed, then holds', () => {
    const { servo, width, run } = rig();
    width.us = HIGH; // all the way: half its travel from the middle
    const seconds = (SPEC.travelDegrees / 2 / 60) * SPEC.secondsPer60;
    run(seconds / 2);
    expect(servo.moving).toBe(true);
    expect(servo.angle).toBeCloseTo(SPEC.travelDegrees / 2 + SPEC.travelDegrees / 4, 0);
    run(seconds / 2 + 0.01);
    expect(servo.angle).toBeCloseTo(SPEC.travelDegrees, 6);
    expect(servo.moving).toBe(false);
    expect(servo.mode()).toBe('holding');
  });

  it('turns slower on less supply, in proportion', () => {
    const fast = rig(SPEC.ratedVolts);
    const slow = rig(SPEC.ratedVolts * 0.8);
    fast.width.us = HIGH;
    slow.width.us = HIGH;
    fast.run(0.05);
    slow.run(0.05);
    const middle = SPEC.travelDegrees / 2;
    expect((slow.servo.angle - middle) / (fast.servo.angle - middle)).toBeCloseTo(0.8, 1);
  });

  it('ignores a change inside its dead band, but answers one past it', () => {
    const { servo, width, run } = rig();
    width.us = MIDDLE + SPEC.deadbandMicroseconds / 2;
    run(0.1);
    expect(servo.angle).toBe(SPEC.travelDegrees / 2);
    width.us = MIDDLE + SPEC.deadbandMicroseconds * 3;
    run(0.1);
    expect(servo.angle).toBeCloseTo(servo.angleFor(MIDDLE + SPEC.deadbandMicroseconds * 3), 6);
  });

  it('stays where it is with no pulses, or with too little supply', () => {
    const quiet = rig();
    quiet.run(0.2);
    expect(quiet.servo.angle).toBe(SPEC.travelDegrees / 2);
    expect(quiet.servo.mode()).toBe('no pulses');
    const starved = rig(SPEC.minVolts / 2);
    starved.width.us = HIGH;
    starved.run(0.2);
    expect(starved.servo.angle).toBe(SPEC.travelDegrees / 2);
    expect(starved.servo.mode()).toBe('starved');
  });

  it('draws its moving current while it turns and its idle current holding, and every amp is accounted for', () => {
    const { c, servo, width, run } = rig();
    run(0.01);
    expect(c.currentThrough(servo)).toBeCloseTo(SPEC.idleAmps, 6);
    width.us = HIGH;
    run(0.02);
    expect(c.currentThrough(servo)).toBeCloseTo(SPEC.movingAmps, 6);
    expectConserved(c);
    run(1);
    expect(c.currentThrough(servo)).toBeCloseTo(SPEC.idleAmps, 6);
    expectConserved(c);
  });

  it('doesn’t move when no time passes: a solve straight after an edit isn’t a step', () => {
    const { c, servo, width } = rig();
    width.us = HIGH;
    for (let i = 0; i < 10; i++) c.step(0);
    expect(servo.angle).toBe(SPEC.travelDegrees / 2);
  });
});
