import type { Node, Part, Readings, Stamp } from '../types';

/**
 * A hobby servo: a small motor, gears and a position sensor in one case, with a circuit that turns the arm to where
 * its pulses say and holds it there. Three wires: GND, V+, and a signal that carries one pulse every 20 ms, whose
 * width is the angle.
 *
 * A pulse of 1–2 ms can't show in a circuit solved once a millisecond, so the signal pin is only a light load on
 * the circuit (its input), and the pulse width reaches the servo directly from whatever's sending it (`pulse`, set
 * by whoever wired it up; see apps/web/src/sim/sim.ts). Its supply is a load that draws more while the arm moves.
 */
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
 * TowerPro's SG90, the blue 9 g micro servo in every kit. TowerPro publishes no datasheet PDF: its product page gives
 * the supply and speed, and the one-page "SG90 9 g Micro Servo" sheet copied everywhere gives the pulses.
 *
 *   - "Operating voltage: 4.8v" (towerpro.com.tw/product/sg90-7). "Voltages from 4.8V – 6V are fine": TowerPro,
 *     answering a review on that page. Past 6 V, Bench warns.
 *   - "Operating speed: 0.1sec/60degree(4.8v)" (same page; Rapid's 37-1330 sheet and the one-page sheet agree). Bench
 *     scales it with the supply: FEETECH's FS90, a servo of the same kind, is 0.12 s at 4.8 V and 0.10 s at 6 V, near
 *     enough in step with its voltage.
 *   - "Position "0" (1.5 ms pulse) is middle, "90" (~2 ms pulse) is all the way to the right, "-90" (~1 ms pulse) is
 *     all the way to the left", and "approximately 180 degrees" of travel (the one-page sheet). TowerPro, answering a
 *     review, says its servos turn 0–150°, without pulse widths: Bench goes by the sheet, the one source that pairs
 *     angles with pulses. Bench's 0° is the sheet's −90°.
 *   - "Dead band width: 10 µs" (the one-page sheet and Rapid's; TowerPro's pages say 1 µs).
 *   - Current: not published for the SG90. FEETECH's FS90 datasheet (pololu.com/file/0J1435/FS90-specs.pdf): "Idle
 *     current(at stopped)" 5 mA and "Running current(at no load)" 100 mA, at 4.8 V. Bench uses those.
 *   - Estimates, not published: it stops turning below 3 V, and its signal input is 100 kΩ to GND.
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

export class ServoMotor implements Part {
  /** Where the arm points, degrees: 0 at one end of its travel. */
  angle: number;
  /** Where the last pulses told it to go, degrees; undefined with none. */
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

  /** The angle a pulse of `microseconds` asks for: along its travel in step with the width, held to its ends. */
  angleFor(microseconds: number): number {
    const [low, high] = this.spec.endPulses;
    const share = (microseconds - low) / (high - low);
    return Math.min(this.spec.travelDegrees, Math.max(0, share * this.spec.travelDegrees));
  }

  /** The smallest change it answers, as an angle: its dead band along its travel. */
  get deadbandDegrees(): number {
    const [low, high] = this.spec.endPulses;
    return (this.spec.deadbandMicroseconds / (high - low)) * this.spec.travelDegrees;
  }

  /**
   * Where the arm is after one more step, told `microseconds` and able to turn `step` degrees in it: towards where the
   * pulse says, no further than `step`; and not at all, holding still, for a change smaller than its dead band (once
   * moving, it goes all the way). Lesson 10's part to write (lesson-10-steering/servo.ts) is this, in three jobs.
   */
  aim(microseconds: number, step: number): number {
    const told = this.angleFor(microseconds);
    const gap = told - this.angle;
    if (!this.moving && Math.abs(gap) <= this.deadbandDegrees) return this.angle;
    return this.angle + Math.sign(gap) * Math.min(Math.abs(gap), step);
  }

  /** How fast it turns on `volts`, degrees a second: its rated speed, in proportion to the supply. */
  degreesPerSecond(volts: number): number {
    return (60 / this.spec.secondsPer60) * (volts / this.spec.ratedVolts);
  }

  /** What it draws, as a resistance's worth at its rated supply: holding, or turning. */
  private siemens(): number {
    return (this.moving ? this.spec.movingAmps : this.spec.idleAmps) / this.spec.ratedVolts;
  }

  stamp(s: Stamp): void {
    s.conductance(this.vplus, this.gnd, this.siemens());
    s.conductance(this.signal, this.gnd, 1 / this.spec.inputOhms);
  }

  /** Into V+, out at GND. */
  current(r: Readings): number {
    return r.across(this.vplus, this.gnd) * this.siemens();
  }

  /** Turns the arm towards where its pulses say, for `dt` seconds. */
  settle(r: Readings, dt: number): void {
    const volts = r.across(this.vplus, this.gnd);
    const width = this.pulse();
    this.starved = volts < this.spec.minVolts;
    if (width === undefined || this.starved) {
      // No pulses (or no power): its circuit stops driving, and the arm stays where it is.
      this.target = width === undefined ? undefined : this.angleFor(width);
      this.moving = false;
      return;
    }
    const target = this.angleFor(width);
    this.target = target;
    const before = this.angle;
    this.angle = this.aim(width, this.degreesPerSecond(volts) * dt);
    // Turning while it moved this step and isn't there yet: held by its dead band, it didn't move at all.
    this.moving = this.angle !== before && Math.abs(target - this.angle) > 1e-9;
  }

  mode(): ServoMode {
    if (this.starved) return 'starved';
    if (this.target === undefined) return 'no pulses';
    return this.moving ? 'moving' : 'holding';
  }
}
