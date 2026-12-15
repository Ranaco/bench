/**
 * A kind of part on the board (a battery, an LED, an ESP32…), everything about it in one place: its pins and size,
 * the code it runs, and what it reads. Each kind lives in its own folder; the board, the simulation and the Inspector
 * loop over them instead of knowing about any one.
 */
import type { HeatWindow, KindHeat } from '../sim/heat';
import type { Circuit, Code, ModuleId, Node, Part } from '@bench/engine';
import type { PartKind, PlacedPart } from '../builder/board';
import type { ChipReadout, ChipPin, PartReading, RadioReading, ServoSignal, Trace } from '../sim/readings';
import type { PartGroup } from './groups';

/** A part's settings, as saved with the board. */
export type Props = Readonly<Record<string, string | number>>;

export interface PinDef {
  readonly id: string;
  /** Unrotated position relative to the part's centre. */
  readonly x: number;
  readonly y: number;
  /** What a meter or tooltip calls it. */
  readonly name: string;
}

/** Unrotated box around a part's centre: what you grab, and what labels keep clear of. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The program running on an ESP32, as far as reading its pins goes. */
export interface ChipProgram {
  /** The pins it has read with analogRead(). */
  readonly analogPins: ReadonlySet<number>;
  /** The pins a Servo is sending pulses on, with each pulse's width in µs. */
  readonly servoPins: ReadonlyMap<number, number>;
  /** Its pins as a multimeter would show them, refreshed a few times a second; undefined until the first. */
  readout(pins: Readonly<Record<string, ChipPin>>, supplyAmps: number): ChipReadout | undefined;
  /** What its radio is doing. */
  readonly radio: RadioReading;
}

/** A part on the board, as its kind's code sees it. */
export interface PartContext<P extends Part, M> {
  readonly c: Circuit;
  readonly part: P;
  readonly doc: PlacedPart;
  readonly nodes: Readonly<Record<string, Node>>;
  /** Its own record of what's happened to it over time (see KindModel.memo). */
  readonly memo: M;
  /** False while its code's stamp() isn't written, so it isn't in the circuit. */
  readonly written: boolean;
  /** The last step went wrong: nothing read from the circuit now means anything. */
  readonly failed: boolean;
}

/** The same, while the board is being read: with what's been measured already. */
export interface ReadContext<P extends Part, M> extends PartContext<P, M> {
  readonly amps: number | undefined;
  readonly watts: number;
  /** Volts from its first pin to its second. */
  readonly volts: number;
  /** Its current as an eye would see the light it makes: flicker too fast to see, smoothed to its average. */
  readonly seen: number | undefined;
  /** For an ESP32: the program running on it. */
  readonly program: ChipProgram | undefined;
  /** For a servo: what reaches its signal pin. */
  readonly servoSignal: ServoSignal | undefined;
}

/** What a kind adds to a part's reading. Anything left out keeps the plain value (nothing burnt, nothing over). */
export type KindReading = Partial<Omit<PartReading, 'amps' | 'watts' | 'written'>>;

export interface KindModel<P extends Part = Part, M = unknown> {
  readonly kind: PartKind;
  readonly name: string;
  /** What its tile in the Parts window says, when the name is too long for a tile. */
  readonly tile?: string;
  readonly blurb: string;
  /** The group it's found under in the parts box and the Add part picker; left out, it's never offered (a junction). */
  readonly group?: PartGroup;
  /** Other words people use for it, which find it in a search: "light" for an LED, "pot" for a knob. */
  readonly aliases?: readonly string[];
  readonly pins: readonly PinDef[];
  readonly box: Box;
  /** Its name goes above it even though it's tall: there's no room beside it (pins all the way down both sides). */
  readonly labelAbove?: boolean;
  readonly defaults: Props;
  /** The code modules its parts run: its own first, then any of the parts inside it. Empty for wiring. */
  readonly modules: readonly ModuleId[];
  /** Builds one, from `code`. */
  create(label: string, nodes: Readonly<Record<string, Node>>, props: Props, code: Code): P;
  /** A fresh record for one part of this kind, kept for as long as it's on the board. */
  memo?(): M;
  /** After every step: keep the record. */
  track?(ctx: PartContext<P, M>): void;
  /** What it reads, beyond the plain current, voltage and power. */
  read?(ctx: ReadContext<P, M>): KindReading;
  /** A push button: hold it down or let it go. True if that changed anything. */
  press?(part: P, down: boolean): boolean;
  /** A thumbstick: push it to (x, y), each −1 to 1, 0 at rest. True if that changed anything. */
  tilt?(part: P, x: number, y: number): boolean;
  /** A record over time the Graph can draw, from a part's memo: a capacitor's voltage, or one ESP32 pin's (`key`). */
  trace?(memo: M, key: string | undefined): Trace | undefined;
  /**
   * How its memo goes back in time (sim.ts, save and restore): for a memo with long records over time, which are cut
   * back to the moment time goes back to instead of being copied every time the board is saved. Left out: the memo
   * is saved whole.
   */
  rewind?: Rewinding<M>;
  /** A power source: whether it's supplying current right now. */
  supplies?(ctx: ReadContext<P, M>): boolean;
  /**
   * Its heat over one readout, where that isn't simply the watts it took from the circuit (sim/heat.ts): a battery,
   * whose cells push more than it gives; a motor or a capacitor, which hold some of what they take; a board fed from
   * outside the circuit. Left out: every watt it takes is heat.
   */
  heat?(ctx: PartContext<P, M>, window: HeatWindow): KindHeat;
  /** The ground symbol: voltages are measured from it while it's wired in. */
  readonly grounds?: boolean;
}

/** How a kind's memo goes back in time (KindModel.rewind): what's kept of it now, and putting it back to `time`. */
export interface Rewinding<M> {
  save(memo: M): unknown;
  restore(memo: M, saved: unknown, time: number): void;
}

/** Cuts a record over time back to `time`: what came after hasn't happened yet. */
export function cutBack(trace: { times: number[]; volts: number[] }, time: number): void {
  const after = trace.times.findIndex((t) => t > time);
  if (after === -1) return;
  trace.times.length = after;
  trace.volts.length = after;
}

/** Declares a kind. Its part and record types are its own business: the registry holds every kind alike. */
export const defineKind = <P extends Part, M = undefined>(kind: KindModel<P, M>): KindModel => kind;

/** A part's settings read as a number, or `fallback` when it's missing or isn't one. */
export function numberProp(props: Props, key: string, fallback: number): number {
  const value = Number(props[key]);
  return Number.isFinite(value) ? value : fallback;
}

/** What every kind's reading starts from. */
export const PLAIN: Omit<PartReading, 'amps' | 'volts' | 'watts' | 'written'> = {
  celsius: undefined,
  burnt: false,
  over: false,
  closed: undefined,
  knob: undefined,
  capacitor: undefined,
  transistor: undefined,
  motor: undefined,
  driver: undefined,
  chip: undefined,
  servo: undefined,
  axle: undefined,
  stick: undefined,
  flips: undefined,
  glowing: undefined,
  peakAmps: undefined,
  glowAmps: undefined,
};

/** The kinds a board can hold, for anything that needs the list. */
export type { PartKind };
