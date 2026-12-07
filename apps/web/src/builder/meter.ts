import { partTitle, type Board, type PinRef, type Split } from './board';
import { CATALOG } from './catalog';
import type { BoardSnapshot } from '../sim';
import { holesOn } from '../layout/boards';
import { occupantsOf } from '../layout/copper';
import { layoutOf } from '../layout/doc';

/**
 * The multimeter. In Volts it's a voltmeter: red and black leads on any two
 * points, reading red minus black. In Amps it's a clamp meter: the jaws close
 * round a wire and read the current along it without breaking the circuit.
 * While a program switches pins, it reads what the Inspector does: averages,
 * four times a second, as a real meter's display does (see sim/readout.ts).
 */

export type MeterMode = 'volts' | 'amps';
export type Tool = 'red' | 'black' | 'clamp';

/**
 * Where a lead touches: a pin, a point a fraction `t` of the way along a wire, or a hole in a circuit board (a probe
 * pushed into it, touching the metal clip or copper strip under it, as a real one is).
 */
export type ProbeTarget =
  | { readonly kind: 'pin'; readonly pin: PinRef }
  | { readonly kind: 'wire'; readonly wire: string; readonly t: number }
  | { readonly kind: 'hole'; readonly board: string; readonly hole: string };

/** A hole a lead is in: its board, the hole, and every pin its strip joins (none, if the strip is empty). */
function holeOf(board: Board, target: { readonly board: string; readonly hole: string }) {
  const doc = layoutOf(board).boards.find((one) => one.id === target.board);
  const hole = doc && holesOn(doc).find((one) => one.id === target.hole);
  if (!doc || !hole) return undefined;
  return { doc, hole, joined: (occupantsOf(board, doc).get(hole.strip) ?? []).map((one) => one.ref) };
}

export interface MeterState {
  readonly mode: MeterMode;
  /** Leads that are on the board; any not listed are in their sockets. */
  readonly leads: Readonly<Partial<Record<Tool, ProbeTarget>>>;
}

export const METER_START: MeterState = { mode: 'volts', leads: {} };

export interface Measurement {
  /** Identifies what's measured, so a guess belongs to one measurement. */
  readonly key: string;
  readonly value: number;
  readonly unit: 'V' | 'A';
  /** What the leads are on, in words. */
  readonly what: string;
}

/** The target if it's still on the board, or undefined once its pin or wire has gone. */
export function liveTarget(board: Board, target: ProbeTarget | undefined): ProbeTarget | undefined {
  if (!target) return undefined;
  if (target.kind === 'wire') return board.wires.some((w) => w.id === target.wire) ? target : undefined;
  if (target.kind === 'hole') return holeOf(board, target) ? target : undefined;
  const part = board.parts.find((p) => p.id === target.pin.part);
  return part && CATALOG[part.kind].pins.some((pin) => pin.id === target.pin.pin) ? target : undefined;
}

/** A lead on a wire that's just been cut moves onto the half it was on, at the same spot. */
export function afterSplits(target: ProbeTarget, splits: readonly Split[]): ProbeTarget {
  let current = target;
  for (const split of splits) {
    if (current.kind !== 'wire' || current.wire !== split.wire) continue;
    current =
      current.t <= split.t
        ? { kind: 'wire', wire: split.halves[0], t: current.t / split.t }
        : { kind: 'wire', wire: split.halves[1], t: (current.t - split.t) / (1 - split.t) };
  }
  return current;
}

const pinKey = (pin: PinRef) => `${pin.part}.${pin.pin}`;

/** A pin's volts as the meter shows them: averaged while a program switches pins, as they are otherwise. */
const pinVolts = (snapshot: BoardSnapshot, pin: PinRef) => snapshot.readout?.pins[pinKey(pin)] ?? snapshot.pins[pinKey(pin)];

/**
 * Volts at a target, from ground (or from wherever the circuit floats, without
 * one: only differences mean anything then, and a voltmeter only reads differences).
 * Along a wire it's between its two ends in proportion: a uniform wire drops
 * its voltage evenly along its length.
 */
export function voltsAt(board: Board, snapshot: BoardSnapshot, target: ProbeTarget): number | undefined {
  if (target.kind === 'pin') return pinVolts(snapshot, target.pin);
  // In a hole: the strip's metal, at the voltage of whatever's in it (all one, give or take a clip's half-milliohm).
  if (target.kind === 'hole') {
    const pin = holeOf(board, target)?.joined[0];
    return pin && pinVolts(snapshot, pin);
  }
  const wire = board.wires.find((w) => w.id === target.wire);
  const a = wire && pinVolts(snapshot, wire.a);
  const b = wire && pinVolts(snapshot, wire.b);
  return a === undefined || b === undefined ? undefined : a + (b - a) * target.t;
}

/** What a lead is on, in words: "D1 anode (+)", "wire W2". */
export function describeTarget(board: Board, target: ProbeTarget): string {
  if (target.kind === 'wire') return `wire ${board.wires.find((w) => w.id === target.wire)?.label ?? ''}`;
  if (target.kind === 'hole') {
    const found = holeOf(board, target);
    return found ? `${found.doc.label} ${found.hole.name}` : 'nothing';
  }
  const part = board.parts.find((p) => p.id === target.pin.part);
  if (!part) return 'nothing';
  if (part.kind === 'junction') return `junction ${part.label}`;
  if (part.kind === 'hole') return `hole ${String(part.props.hole).toUpperCase()}`;
  const name = CATALOG[part.kind].pins.find((p) => p.id === target.pin.pin)?.name ?? target.pin.pin;
  return `${partTitle(part)} ${name}`;
}

/** Same spot for a guess: a pin, a wire (anywhere along it), or a hole. */
const targetKey = (target: ProbeTarget) => (target.kind === 'pin' ? pinKey(target.pin) : target.kind === 'hole' ? `hole:${target.board}.${target.hole}` : `wire:${target.wire}`);

/** A lead in a hole whose strip has nothing in it: its metal is joined to nothing, so there's no voltage to read. */
const emptyStrip = (board: Board, target: ProbeTarget) => target.kind === 'hole' && holeOf(board, target)?.joined.length === 0;

/** What the meter reads, or what to do next when it can't read anything yet. */
export function measure(meter: MeterState, board: Board, snapshot: BoardSnapshot): Measurement | string {
  if (meter.mode === 'volts') {
    const red = liveTarget(board, meter.leads.red);
    const black = liveTarget(board, meter.leads.black);
    if (red && black) {
      for (const [lead, target] of [['red', red], ['black', black]] as const) {
        if (emptyStrip(board, target)) return `The ${lead} lead is in ${describeTarget(board, target)}: nothing is plugged into that strip, so its metal isn't joined to anything and there's no voltage to read. Put it in a hole whose strip has something in it.`;
      }
      const high = voltsAt(board, snapshot, red);
      const low = voltsAt(board, snapshot, black);
      if (high === undefined || low === undefined) return 'Reading…';
      return {
        key: `V:${targetKey(red)}:${targetKey(black)}`,
        value: high - low,
        unit: 'V',
        what: `Red on ${describeTarget(board, red)}, black on ${describeTarget(board, black)}.`,
      };
    }
    if (red) return 'Now put the black lead on another pin, wire or hole.';
    if (black) return 'Now put the red lead on a pin, wire or hole.';
    return 'Drag the red and black leads from the bottom-left of the board onto two pins, wires or holes.';
  }
  const clamp = liveTarget(board, meter.leads.clamp);
  if (clamp?.kind !== 'wire') return 'Drag the clamp from the bottom-left of the board onto a wire.';
  const amps = snapshot.readout?.wires[clamp.wire] ?? snapshot.wires[clamp.wire]?.amps;
  if (amps === undefined) return 'Reading…';
  return { key: `A:${clamp.wire}`, value: Math.abs(amps), unit: 'A', what: `Current along ${describeTarget(board, clamp)}.` };
}
