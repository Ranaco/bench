import { NotWrittenYet, type Node, type Part, type Readings, type Stamp } from '../types';

const FILE = 'packages/engine/src/lesson-10-steering/servo.ts';

/** What a hobby servo's sheet says, in Bench's units. */
export interface ServoSpec {
  /** What the datasheet calls it. */
  readonly model: string;
  /** The supply it's rated for, V. */
  readonly ratedVolts: number;
  /** The most its supply may be, V: past it, Bench warns. */
  readonly maxVolts: number;
  /** Below this supply its circuit can't turn the arm at all, V. */
  readonly minVolts: number;
  /** Seconds to turn 60° with nothing on the arm, at `ratedVolts`. */
  readonly secondsPer60: number;
  /** The pulse widths for the two ends of its travel, µs: the first at 0°, the second at `travelDegrees`. */
  readonly endPulses: readonly [number, number];
  /** How far its arm can turn, degrees. */
  readonly travelDegrees: number;
  /** The smallest change in pulse width it answers, µs. */
  readonly deadbandMicroseconds: number;
  /** Current drawn holding still, A, at `ratedVolts`. */
  readonly idleAmps: number;
  /** Current drawn turning with nothing on the arm, A, at `ratedVolts`. */
  readonly movingAmps: number;
  /** Its signal input's resistance to GND, Ω. */
  readonly inputOhms: number;
}

/**
 * TowerPro's SG90, the blue 9 g micro servo in every kit. Where each number comes from is in Bench's own servo,
 * packages/engine/src/parts/servo.ts: TowerPro's product page for the supply and speed, the one-page SG90 sheet for
 * the pulses and dead band, FEETECH's FS90 sheet for the current.
 */
export const TOWERPRO_SG90: ServoSpec = {
  model: 'SG90',
  ratedVolts: 4.8,
  maxVolts: 6,
  minVolts: 3,
  secondsPer60: 0.1,
  endPulses: [1000, 2000],
  travelDegrees: 180,
  deadbandMicroseconds: 10,
  idleAmps: 0.005,
  movingAmps: 0.1,
  inputOhms: 100e3,
};

/** What a servo is doing. */
export type ServoMode = 'moving' | 'holding' | 'no pulses' | 'starved';

/** A step bigger than any turn it could be asked for, degrees: "all the way there", as a number to do sums with. */
const ALL_THE_WAY = 1000;

/**
 * Servo: your tenth part, the one that steers.
 *
 * A hobby servo is a small motor, gears and a position sensor in one case,
 * with a circuit that turns its arm to where it's told and holds it there.
 * Three wires: GND, V+, and a signal. The signal is a pulse every 20 ms, and
 * the pulse's width is the angle: on this one, the SG90, 1000 µs is one end
 * of its travel (0°), 2000 µs the other (180°), and 1500 µs the middle.
 *
 * Its circuit, its supply and how fast it can turn are written for you. Your
 * job is aim(microseconds, step): the pulse width it's getting, and how far
 * it can turn in one step of time; return where its arm is after that step.
 * this.angle is where the arm is now, and this.moving whether it's turning.
 * Only return the angle: don't change this.angle yourself (aim() is asked
 * more than once a step, and settle() moves the arm with what it returns).
 *
 * Your three jobs, in this order. Each is a line or two.
 *
 *   1. Where the pulse says. Turn the width into an angle along its travel:
 *      how far `microseconds` is from the first of this.spec.endPulses, as a
 *      share of the gap between the two, times this.spec.travelDegrees.
 *      Return that. (The arm then jumps there in one step, which no real
 *      servo can: a motor and gears take time. That's job 2.)
 *
 *   2. At its own speed. Go from this.angle towards that angle, but no
 *      further than `step` degrees, and stop when you're there:
 *      Math.sign() for which way, Math.min() for how far.
 *
 *   3. Its dead band. A change smaller than this.deadbandDegrees doesn't
 *      start it: if it isn't already moving, and where the pulse says is
 *      that close to this.angle, stay where you are (return this.angle).
 *      Once it's moving, it goes all the way. That's why a servo on a
 *      wobbly signal holds still instead of twitching.
 *
 * Check yourself
 *   pnpm test:watch   the servo tests go from "todo" to passing, job by job
 *   pnpm dev          then open Lesson 10
 */
export class ServoMotor implements Part {
  /** Where the arm points, degrees: 0 at one end of its travel. */
  angle: number;
  /** Where it's heading, degrees: where aim() would take it in one big step; undefined with no pulses. */
  target: number | undefined = undefined;
  moving = false;
  /** Too little supply to turn. */
  starved = false;
  /** The width of the pulses reaching its signal pin right now, µs, or undefined for none. Set by whoever wired it. */
  pulse: () => number | undefined = () => undefined;

  constructor(
    readonly name: string,
    readonly vplus: Node,
    readonly gnd: Node,
    readonly signal: Node,
    readonly spec: ServoSpec = TOWERPRO_SG90,
    /** Where its arm starts, degrees: the middle of its travel, unless given. */
    start = spec.travelDegrees / 2,
  ) {
    this.angle = start;
  }

  /** Your job: where the arm is after one more step, told `microseconds`, able to turn `step` degrees in it. */
  aim(microseconds: number, step: number): number {
    const [low, high] = this.spec.endPulses;
    const share = (microseconds - low) / (high - low);
    const told = share * this.spec.travelDegrees;
    const gap = told - this.angle;
    if(!this.moving && Math.abs(gap) <= this.deadbandDegrees) return this.angle;
    const move = Math.min(Math.abs(gap), step);
    return this.angle + Math.sign(gap) * move;
  }

  /** Written for you. The smallest change it answers, as an angle: its dead band along its travel. */
  get deadbandDegrees(): number {
    const [low, high] = this.spec.endPulses;
    return (this.spec.deadbandMicroseconds / (high - low)) * this.spec.travelDegrees;
  }

  /** Written for you. An angle kept to its travel: past either end, the arm is against its stop. */
  private allowed(degrees: number): number {
    return Math.min(this.spec.travelDegrees, Math.max(0, degrees));
  }

  /** Written for you. How fast it turns on `volts`, degrees a second: its rated speed, in proportion to the supply. */
  degreesPerSecond(volts: number): number {
    return (60 / this.spec.secondsPer60) * (volts / this.spec.ratedVolts);
  }

  /** Written for you. What it draws, as a resistance's worth at its rated supply: holding, or turning. */
  private siemens(): number {
    return (this.moving ? this.spec.movingAmps : this.spec.idleAmps) / this.spec.ratedVolts;
  }

  /** Written for you. */
  stamp(s: Stamp): void {
    // Asked first, so an aim() still to write keeps it out of the circuit.
    this.aim(this.spec.endPulses[0], 0);
    s.conductance(this.vplus, this.gnd, this.siemens());
    s.conductance(this.signal, this.gnd, 1 / this.spec.inputOhms);
  }

  /** Written for you. Into V+, out at GND. */
  current(r: Readings): number {
    return r.across(this.vplus, this.gnd) * this.siemens();
  }

  /** Written for you. Turns the arm, for `dt` seconds, by your aim(). */
  settle(r: Readings, dt: number): void {
    const volts = r.across(this.vplus, this.gnd);
    const width = this.pulse();
    this.starved = volts < this.spec.minVolts;
    if (width === undefined) {
      this.target = undefined;
      this.moving = false;
      return;
    }
    this.target = this.allowed(this.aim(width, ALL_THE_WAY));
    if (this.starved) {
      // No power to turn: its circuit stops driving, and the arm stays where it is.
      this.moving = false;
      return;
    }
    const before = this.angle;
    this.angle = this.allowed(this.aim(width, this.degreesPerSecond(volts) * dt));
    // Turning while it moved this step and isn't there yet.
    this.moving = this.angle !== before && Math.abs(this.target - this.angle) > 1e-9;
  }

  /** Written for you. */
  mode(): ServoMode {
    if (this.starved) return 'starved';
    if (this.target === undefined) return 'no pulses';
    return this.moving ? 'moving' : 'holding';
  }
}
