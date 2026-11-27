/**
 * Bench's default voltage regulator: what the ESP32 board's AMS1117 runs once Lesson 9, Power is finished, and what
 * the tests check the engine and the board against. The learner writes regulate() in that lesson; theirs is kept,
 * and can be switched to.
 */
import type { Curve, Node, Part, Readings, Stamp } from '../../types';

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
 * It takes whatever its input gets (6 V from four fresh AA cells, less from worn ones) and holds its output steady
 * at 3.3 V, by dropping the difference across itself. It can only ever take voltage away, never add it, and it
 * needs some room to work: 1.1 V for this one. With less than 3.3 + 1.1 = 4.4 V coming in, its output is simply
 * its input, 1.1 V lower.
 *
 * Bench's: the switch it passes current through, and the room it needs. Yours, in Lesson 9: regulate().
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
    // The output it asks for, as a current into a 1 Ω resistor inside it: that resistor then sits at those volts.
    // Its slope is measured, so any regulate() works; no limit on how far a guess may jump, since it's straight lines.
    this.target = {
      current: (volts) => this.allowed(volts),
      slope: (volts) => (this.allowed(volts + NUDGE) - this.allowed(volts - NUDGE)) / (2 * NUDGE),
      knee: Infinity,
    };
    // The pass switch, from input to output, by how far the output sits below where it's set: a straight line of
    // 1 / outputOhms while it's below, curving smoothly to nothing above, so current only ever flows one way.
    const siemens = 1 / spec.outputOhms;
    this.pass = {
      current: (volts) => (volts > 0 ? siemens * (volts + SOFT) : siemens * SOFT * Math.exp(volts / SOFT)),
      slope: (volts) => (volts > 0 ? siemens : siemens * Math.exp(volts / SOFT)),
      knee: Infinity,
    };
  }

  /**
   * The volts it puts out for `vin` volts in: 3.3 V while it has room, else 1.1 V less than it gets, and never less
   * than nothing.
   */
  regulate(vin: number): number {
    return Math.max(0, Math.min(this.spec.volts, vin - this.spec.dropout));
  }

  /**
   * What regulate() asks for, kept to what a regulator could ever do: no less than nothing and no more than its
   * input. A regulator is a valve; whatever's asked of it, it can't make power.
   */
  private allowed(vin: number): number {
    return Math.min(Math.max(this.regulate(vin), 0), Math.max(vin, 0));
  }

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

  /** The current out of its output, into what it powers. */
  outputAmps(r: Readings): number {
    return this.set === undefined ? 0 : this.pass.current(r.across(this.set, this.output));
  }

  /** The current into its input: what it passes on, and what it uses itself. */
  current(r: Readings): number {
    return this.outputAmps(r) + (r.across(this.input, this.gnd) * this.spec.quiescentAmps) / this.spec.quiescentAtVolts;
  }

  /** What it's doing, from its input and output now. */
  mode(r: Readings): RegulatorMode {
    const out = r.across(this.output, this.gnd);
    if (out < OFF_BELOW) return 'off';
    return out >= this.spec.volts - HOLDING_WITHIN ? 'holding' : 'dropout';
  }
}
