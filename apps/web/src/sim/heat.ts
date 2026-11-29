/**
 * Where the board's power turns into heat, in watts: every part's and every wire's, averaged over the last readout
 * (four a second, as a meter's display changes), so a part a program switches thousands of times a second has one
 * steady number.
 *
 * A part's heat is what it took from the circuit in that time, which the engine adds up tick by tick. For most
 * parts that's all of it: a resistor, an LED (its light counted with its heat), a diode, a transistor, a wire. A few
 * kinds know better (KindModel.heat): a battery gives more than it takes, and the rest of what its cells push is
 * heat inside it; a motor's spin and a capacitor's charge are held, not lost; an ESP32 on USB is fed from outside
 * the circuit.
 *
 * No temperatures here: watts are what the circuit knows of every part. Degrees are only shown for the parts whose
 * code works them out (a resistor, an LED).
 */
import type { Node, Part, Readout } from '@bench/engine';
import type { PartContext } from '../kinds/kind';
import type { LivePart, LiveWire } from './live';

/** One part's heat. */
export interface PartHeat {
  /** Watts it turned into heat (and light), averaged over the readout. */
  readonly watts: number;
  /** For a part with more than one place that warms (an ESP32 board): how those watts are shared between them. */
  readonly spots?: Readonly<Record<string, number>>;
}

export interface BoardHeat {
  /** By part id. A part whose code isn't written yet isn't in it: there's nothing known of it. */
  readonly parts: Readonly<Record<string, PartHeat>>;
  /** Each wire's, by wire id. */
  readonly wires: Readonly<Record<string, number>>;
  /** All of it together, W. */
  readonly total: number;
  /** What the board's supplies put in over the same time, W: its batteries' cells, and any USB cable. */
  readonly supplied: number;
  /** The hottest part, if any is giving off heat at all. */
  readonly hottest: string | undefined;
  /** How long it was averaged over, s. */
  readonly seconds: number;
}

/** What the engine measured of one part over a readout, for its kind to work its heat out from. */
export interface HeatWindow {
  readonly seconds: number;
  /** Watts it took from the circuit, tick by tick then averaged: negative if it gave. */
  readonly watts: number;
  /** Its average current, A, in its own direction (out of a battery's plus). */
  readonly amps: number;
  /** A node's average volts over the same time. */
  readonly volts: (node: Node) => number;
}

/** What a kind says of a part's heat. */
export interface KindHeat {
  readonly watts: number;
  /** Watts it put into the board from a supply inside it, or from outside the circuit. */
  readonly supplied?: number;
  readonly spots?: Readonly<Record<string, number>>;
}

/** The scale heat is drawn on: from a milliwatt, the least worth showing, to ten watts, more than a board of these parts makes. */
export const HEAT_FROM = 1e-3;
export const HEAT_TO = 10;

/**
 * Where a heat falls on the scale, 0 to 1: nothing under a milliwatt, 1 at ten watts, and evenly by its number of
 * zeros between (0.25 at 10 mW, 0.5 at 100 mW, 0.75 at 1 W), so a milliwatt and a watt can both be seen.
 */
export function heatLevel(watts: number): number {
  if (!(watts > HEAT_FROM)) return 0;
  return Math.min(1, Math.log10(watts / HEAT_FROM) / Math.log10(HEAT_TO / HEAT_FROM));
}

/** Rounding left over from adding up millions of ticks isn't heat, and isn't a part cooling the room. */
const NOTHING = 1e-12;

/**
 * The board's heat over one readout. `context` gives a part's kind what it needs to look at the part itself (its
 * spin, its charge); a part the readout doesn't hold (its current() isn't written) is left out.
 */
export function boardHeat(
  readout: Readout,
  seconds: number,
  parts: ReadonlyMap<string, LivePart>,
  wires: ReadonlyMap<string, LiveWire>,
  context: (live: LivePart) => PartContext<Part, unknown>,
): BoardHeat {
  const volts = (node: Node) => readout.volts(node) ?? 0;
  const byPart: Record<string, PartHeat> = {};
  let total = 0;
  let supplied = 0;
  let hottest: { id: string; watts: number } | undefined;
  for (const [id, live] of parts) {
    const watts = readout.watts.get(live.part);
    const amps = readout.amps.get(live.part);
    if (watts === undefined || amps === undefined) continue;
    const ctx = context(live);
    if (!ctx.written || ctx.failed) continue;
    const said: KindHeat = live.kind.heat?.(ctx, { seconds, watts, amps, volts }) ?? { watts };
    const heat = said.watts > NOTHING ? said.watts : 0;
    byPart[id] = said.spots ? { watts: heat, spots: said.spots } : { watts: heat };
    total += heat;
    supplied += said.supplied ?? 0;
    if (heat > 0 && (!hottest || heat > hottest.watts)) hottest = { id, watts: heat };
  }
  const byWire: Record<string, number> = {};
  for (const [id, live] of wires) {
    const watts = readout.watts.get(live.wire);
    if (watts === undefined) continue;
    byWire[id] = watts > NOTHING ? watts : 0;
    total += byWire[id];
  }
  return { parts: byPart, wires: byWire, total, supplied, hottest: hottest?.id, seconds };
}
