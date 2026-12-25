import { NotWrittenYet, type Curve, type Node, type Part, type Readings, type Stamp } from '../types';

const FILE = 'packages/engine/src/lesson-9-power/regulator.ts';

/** What a linear regulator's datasheet says, in SI units. */
export interface RegulatorSpec {
  /** What it holds its output at, V ("output voltage", typical). */
  readonly volts: number;
  /** The least room it needs between its input and its output to hold that, V ("dropout voltage", typical). */
  readonly dropout: number;
  /** How far its output falls for each amp drawn from it while it holds, Ω (from "load regulation"). */
  readonly outputOhms: number;
  /** What it draws for itself, into ground, A ("quiescent current", typical)… */
  readonly quiescentAmps: number;
  /** …with this on its input, V: the condition the sheet quotes it at. */
  readonly quiescentAtVolts: number;
  /** The most its input may ever see, V (absolute maximum). */
  readonly maxInputVolts: number;
  /** Where it limits its output current, A (typical). Shown, not simulated: nothing on the board draws that much. */
  readonly limitAmps: number;
}

/**
 * Advanced Monolithic Systems AMS1117-3.3, the regulator on an ESP32-DevKitC, from its datasheet (ds1117.pdf at
 * advanced-monolithic.com, last changed 2009-08-27), Electrical Characteristics at 25 °C.
 */
export const AMS1117_33: RegulatorSpec = {
  // 3.300 V typical with 4.8 V in (3.201 to 3.399 V over load, line and temperature).
  volts: 3.3,
  // 1.1 V typical, 1.3 V most, measured at 0.8 A out. The sheet gives no other point, so Bench uses 1.1 V at every
  // load: a simplification (a lighter load needs a little less room).
  dropout: 1.1,
  // Load regulation, AMS1117-3.3: 7 mV typical from no load to 0.8 A, with 4.75 V in.
  outputOhms: 0.007 / 0.8,
  // 5 mA typical (11 mA most) with 1.5 V between input and output: 4.8 V in.
  quiescentAmps: 0.005,
  quiescentAtVolts: 4.8,
  // Absolute Maximum Ratings: input voltage 15 V.
  maxInputVolts: 15,
  // Current limit: 900 mA least, 1,100 typical, 1,500 most.
  limitAmps: 1.1,
};

/** What a regulator is doing: holding its voltage, short of room to (dropout), or putting out nothing. */
export type RegulatorMode = 'holding' | 'dropout' | 'off';

/** How close to its voltage counts as holding it: well over what its load regulation loses at the board's draw. */
const HOLDING_WITHIN = 0.02;
/** Below this out, it's off. */
const OFF_BELOW = 0.1;
/** The step for the slope of regulate(), V. */
const NUDGE = 1e-6;
/** How sharply the pass switch turns off below zero, V: small next to anything it's ever asked to drop. */
const SOFT = 1e-4;

/**
 * Voltage regulator: your ninth part, the one between the battery and the chip.
 *
 * An ESP32 runs on 3.3 V, and not much more or less. A battery gives whatever
 * it gives: 6 V from four fresh AA cells, less as they wear, and less again
 * for a moment whenever something else on it pulls hard. The regulator on the
 * ESP32 board sits between the two. It takes the battery in at the board's
 * 5V pin and holds its output, the 3V3 pin, steady at 3.3 V, by dropping the
 * difference across itself as heat.
 *
 * It can only ever take voltage away, never add any. And it needs room to
 * work: this one, the AMS1117, needs its input at least 1.1 V above its
 * output (its "dropout"). With less than that, it can't hold 3.3 V any more,
 * and its output just follows its input, 1.1 V lower.
 *
 * The physics (the switch it passes current through, what it draws itself)
 * is written for you. Your job is regulate(vin): given the volts coming in,
 * return the volts it puts out. this.spec.volts is the 3.3 V it holds, and
 * this.spec.dropout the 1.1 V of room it needs.
 *
 * Your three jobs, in this order. Each is a line or two.
 *
 *   1. Hold 3.3 V. Return this.spec.volts. With a fresh battery that's all
 *      it ever has to do: the board starts.
 *
 *   2. Not enough room. Return the input less the room it needs:
 *      vin - this.spec.dropout. (Try it alone first: with 6 V in, the board
 *      gets 4.9 V, too much for the chip. That's why job 3 exists.)
 *
 *   3. Choose. It puts out whichever of the two is lower, and never less than
 *      nothing (no battery, no output): Math.min and Math.max.
 *
 * Check yourself
 *   pnpm test:watch   the regulator tests go from "todo" to passing, job by job
 *   pnpm dev          then open Lesson 9
 */
export class Regulator implements Part {
  /** Where regulate() sets the output to: inside it. */
  private set: Node | undefined;
  private readonly target: Curve;
  private readonly pass: Curve;

  constructor(
    readonly name: string,
    readonly input: Node,
    readonly output: Node,
    readonly gnd: Node,
    readonly spec: RegulatorSpec = AMS1117_33,
  ) {
    // Written for you. The output regulate() asks for, as a current into a 1 Ω resistor inside it: that resistor
    // then sits at those volts.
    this.target = {
      current: (volts) => this.allowed(volts),
      slope: (volts) => (this.allowed(volts + NUDGE) - this.allowed(volts - NUDGE)) / (2 * NUDGE),
      knee: Infinity,
    };
    // Written for you. The pass switch, from input to output: current only ever flows one way through it.
    const siemens = 1 / spec.outputOhms;
    this.pass = {
      current: (volts) => (volts > 0 ? siemens * (volts + SOFT) : siemens * SOFT * Math.exp(volts / SOFT)),
      slope: (volts) => (volts > 0 ? siemens : siemens * Math.exp(volts / SOFT)),
      knee: Infinity,
    };
  }

  /** Your job: the volts it puts out, for `vin` volts in. */
  regulate(vin: number): number {
    return Math.max(0, Math.min(vin - this.spec.dropout, this.spec.volts));
  }

  /**
   * Written for you. What regulate() asks for, kept to what a regulator could ever do: no less than nothing and no
   * more than its input. A regulator is a valve; whatever's asked of it, it can't make power.
   */
  private allowed(vin: number): number {
    return Math.min(Math.max(this.regulate(vin), 0), Math.max(vin, 0));
  }

  /** Written for you. */
  stamp(s: Stamp): void {
    // Asked first, so a regulate() still to write keeps it, and its board, out of the circuit.
    this.regulate(0);
    const set = s.internal('set');
    this.set = set;
    s.controlledCurrent(this.gnd, set, this.input, this.gnd, this.target);
    s.conductance(set, this.gnd, 1);
    s.controlledCurrent(this.input, this.output, set, this.output, this.pass);
    // Its own draw: the resistance that takes its quiescent current at the sheet's input voltage.
    s.conductance(this.input, this.gnd, this.spec.quiescentAmps / this.spec.quiescentAtVolts);
  }

  /** Written for you. The current out of its output, into what it powers. */
  outputAmps(r: Readings): number {
    return this.set === undefined ? 0 : this.pass.current(r.across(this.set, this.output));
  }

  /** Written for you. The current into its input: what it passes on, and what it uses itself. */
  current(r: Readings): number {
    return this.outputAmps(r) + (r.across(this.input, this.gnd) * this.spec.quiescentAmps) / this.spec.quiescentAtVolts;
  }

  /** Written for you. What it's doing, from its input and output now. */
  mode(r: Readings): RegulatorMode {
    const out = r.across(this.output, this.gnd);
    if (out < OFF_BELOW) return 'off';
    return out >= this.spec.volts - HOLDING_WITHIN ? 'holding' : 'dropout';
  }
}
