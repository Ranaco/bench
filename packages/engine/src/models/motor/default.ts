/**
 * Bench's default motor: what every motor runs once Lesson 7, Motors is finished, and what the tests check the engine
 * and the board against. The learner writes their own in that lesson; theirs is kept, and can be switched to.
 */
import { type Node, type Part, type Readings, type Stamp } from '../../types';

/** What a DC motor's datasheet says, in SI units. */
export interface MotorSpec {
  /** The voltage its figures are given at, V ("UN"). */
  readonly volts: number;
  /** Its winding's resistance, Ω ("R"). */
  readonly ohms: number;
  /** Its winding's inductance, H ("L"). */
  readonly henries: number;
  /** Torque per amp through it, N·m/A ("kM"). The same number is the volts it makes per radian a second it turns. */
  readonly torquePerAmp: number;
  /** Friction in its bearings and brushes, N·m ("MR"). */
  readonly frictionTorque: number;
  /** Its rotor's moment of inertia, kg·m² ("J"): how hard it is to speed up or slow down. */
  readonly inertia: number;
  /** Current with nothing on its shaft, A ("I0"). */
  readonly noLoadAmps: number;
  /** Speed with nothing on its shaft, rpm ("n0"). */
  readonly noLoadRpm: number;
  /** Torque it gives held still, N·m ("MH"). */
  readonly stallTorque: number;
  /** The most current it can carry for good without its winding overheating, A ("IN", its thermal limit). */
  readonly ratedAmps: number;
  /** The fastest it's built to turn, rpm ("nmax"). */
  readonly maxRpm: number;
  /**
   * For a gear motor: how many turns of the motor make one turn of its output shaft. Every other number here is the
   * motor's own, before the gears. Without gears, 1.
   */
  readonly gearRatio?: number;
}

/**
 * Faulhaber 1516 T 009 SR, a 15 mm DC micromotor with precious-metal brushes, from its datasheet (series 1516 … SR,
 * edition 2026 Jul. 28), the 9 V column. Unlike a hobby gear motor's, its sheet gives every number a model needs,
 * the winding's inductance and the rotor's inertia included.
 */
export const FAULHABER_1516_009SR: MotorSpec = {
  volts: 9,
  ohms: 32.5,
  henries: 229e-6,
  torquePerAmp: 6.25e-3,
  frictionTorque: 0.12e-3,
  inertia: 0.42e-7, // 0.42 g·cm²
  noLoadAmps: 0.0193,
  noLoadRpm: 12900,
  stallTorque: 1.61e-3,
  ratedAmps: 0.18,
  maxRpm: 15000,
};

/** Radians a second in one rpm. */
const RPM = (2 * Math.PI) / 60;

/** Adafruit's bench test of one TT motor (product 3777): volts, no-load amps, no-load output rpm, stall amps. */
const TT_BENCH_TEST = [
  [3, 0.15, 120, 1.1],
  [4.5, 0.155, 185, 1.2],
  [6, 0.16, 250, 1.5],
] as const;
const TT_GEARS = 48;
/** The winding: the middle measurement's stall, 4.5 V ÷ 1.2 A. */
const TT_OHMS = TT_BENCH_TEST[1][0] / TT_BENCH_TEST[1][3];
/** Volts per radian a second, the motor's own: what each no-load run leaves for turning, averaged over all three. */
const TT_TORQUE_PER_AMP =
  TT_BENCH_TEST.map(([volts, amps, rpm]) => (volts - amps * TT_OHMS) / (rpm * TT_GEARS * RPM)).reduce((a, b) => a + b) /
  TT_BENCH_TEST.length;

/**
 * The yellow "TT" gear motor nearly every two-wheeled robot kit uses, as Adafruit sells it (product 3777: 3 to 6 V,
 * gears 1:48), from what its page gives. Its maker publishes no datasheet, so most of these are worked out from
 * Adafruit's bench test of one motor (no load: 150 mA at 120 rpm on 3 V, 155 mA at 185 on 4.5 V, 160 mA at 250 on
 * 6 V; held still: 1.1, 1.2 and 1.5 A), and say so. Every figure is the motor's own, before its gears.
 *
 *   ohms           the 4.5 V stall, 4.5 V ÷ 1.2 A. The same motor measured 1.1 A at 3 V and 1.5 A at 6 V, which
 *                  this puts at 0.80 and 1.60 A: "there will be variation from motor to motor", as the page says.
 *   torquePerAmp   from the three no-load runs, averaged: each leaves (volts − current × ohms) for turning.
 *   frictionTorque what its 160 mA at no load, 6 V, pays for.
 *   noLoadRpm      250 rpm at the output on 6 V, × 48.
 *   henries,
 *   inertia        Bench's estimates: no maker of these publishes them. The inertia is a rotor about 13 mm across
 *                  and 12 mm long, mostly iron; the inductance only sets how fast its current rises, in about 0.05 ms,
 *                  far quicker than anything Bench shows.
 *   stallTorque    what this model gives held still on 6 V, its own. The page's 0.8 kg·cm at the output is after
 *                  gears that lose most of it, which Bench doesn't model yet.
 *   ratedAmps      its 6 V stall current: no continuous rating is published.
 *   maxRpm         the 6 V no-load speed, with the ±10% the page gives its speeds.
 */
export const ADAFRUIT_3777_TT: MotorSpec = {
  volts: 6,
  ohms: TT_OHMS,
  henries: 0.2e-3,
  torquePerAmp: TT_TORQUE_PER_AMP,
  frictionTorque: TT_TORQUE_PER_AMP * TT_BENCH_TEST[2][1],
  inertia: 1.6e-7,
  noLoadAmps: TT_BENCH_TEST[2][1],
  noLoadRpm: TT_BENCH_TEST[2][2] * TT_GEARS,
  stallTorque: TT_TORQUE_PER_AMP * (TT_BENCH_TEST[2][0] / TT_OHMS - TT_BENCH_TEST[2][1]),
  ratedAmps: TT_BENCH_TEST[2][3],
  maxRpm: TT_BENCH_TEST[2][2] * TT_GEARS * 1.1,
  gearRatio: TT_GEARS,
};

/**
 * Motor (DC, brushed): your seventh part, and the first that moves.
 *
 * Inside: a coil of wire on a shaft, between magnets. Current through the
 * coil makes a torque that turns the shaft, `torquePerAmp` newton-metres for
 * every amp. Three things decide how much current flows:
 *
 *   1. The winding is a long thin wire: a resistor, `spec.ohms`. Hold the
 *      shaft still and that's all a motor is.
 *   2. A coil turning between magnets is a generator. Spinning, the motor
 *      makes a voltage of its own, pushing back against whatever drives it:
 *      the back-EMF, `torquePerAmp × speed` volts (this.backEmf). The faster
 *      it turns, the less current gets through, until the current only just
 *      covers its friction. That's why a motor draws far more starting than
 *      running.
 *   3. The winding is a coil, and a coil's current can't change at once: it
 *      carries on from where it was, `this.amps`, and the voltage across it
 *      jumps to whatever it takes. That's the kick when you switch a motor off.
 *
 * Together, with `dt` the step:
 *
 *   volts = ohms × amps + backEmf + henries × (amps − this.amps) ÷ dt
 *
 * Written for you: settle(r, dt), which remembers the current and turns the
 * shaft (spin), and `held`, a finger on the shaft.
 */
export class Motor implements Part {
  /** Written for you. Its coil's current can change far faster than a tick: the circuit follows it in small steps. */
  readonly fast = true;
  /** The current through the winding, + to −, at the end of the last step, A: a coil carries on from there. */
  amps = 0;
  /** How fast the shaft turns, radians per second. Positive while current flows + to −. */
  speed = 0;
  /** How far the shaft has turned since it was put on the board, radians. */
  angle = 0;
  /** True while something holds the shaft still: a finger on it. */
  held = false;

  constructor(
    readonly name: string,
    readonly plus: Node,
    readonly minus: Node,
    readonly spec: MotorSpec = FAULHABER_1516_009SR,
  ) {}

  /** Written for you. The volts it makes by turning, pushing back against its supply. */
  get backEmf(): number {
    return this.spec.torquePerAmp * this.speed;
  }

  stamp(s: Stamp): void {
    // amps = (volts − backEmf + coil × this.amps) ÷ (ohms + coil), with coil = henries ÷ dt: a conductance and a
    // fixed current, as a capacitor is.
    const coil = this.spec.henries / s.dt;
    const siemens = 1 / (this.spec.ohms + coil);
    s.conductance(this.plus, this.minus, siemens);
    s.currentSource(this.minus, this.plus, siemens * (this.backEmf - coil * this.amps));
  }

  current(r: Readings): number {
    const coil = this.spec.henries / r.dt;
    return (r.across(this.plus, this.minus) - this.backEmf + coil * this.amps) / (this.spec.ohms + coil);
  }

  /** Written for you. Remember the current, for the coil, then turn the shaft. */
  settle(r: Readings, dt: number): void {
    this.amps = this.current(r);
    this.spin(dt);
  }

  /**
   * Written for you. The current's torque speeds the shaft up; friction holds it back, and can stop it but never turn
   * it the other way. Too little torque to beat friction and a stopped shaft stays stopped. How quickly it all
   * happens is the rotor's inertia: torque ÷ inertia is how fast the speed changes.
   */
  spin(dt: number): void {
    if (this.held) {
      this.speed = 0;
      return;
    }
    const { torquePerAmp, frictionTorque, inertia } = this.spec;
    const drive = torquePerAmp * this.amps;
    if (this.speed === 0 && Math.abs(drive) <= frictionTorque) return;
    const turning = this.speed === 0 ? Math.sign(drive) : Math.sign(this.speed);
    const next = this.speed + ((drive - turning * frictionTorque) / inertia) * dt;
    this.speed = Math.sign(next) === -turning ? 0 : next;
    this.angle += this.speed * dt;
  }
}
