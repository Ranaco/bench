/**
 * A net: everything joined by wires, at one voltage. Picking a wire picks out its net, the way KiCad and Altium
 * highlight one: every wire on it, and every part's pin it reaches (a junction is just where wires meet).
 */
import { isPoint, type Board, type PinRef } from './board';
import { electricalNets } from '../layout/copper';
import { CATALOG } from './catalog';

export interface Net {
  /** The wires on it. */
  readonly wires: readonly string[];
  /** The parts' pins it reaches, junctions left out, in the board's order. */
  readonly pins: readonly PinRef[];
}

/** The net a wire is on, or undefined if there's no such wire. */
export function netOfWire(board: Board, wireId: string): Net | undefined {
  const wire = board.wires.find((one) => one.id === wireId);
  if (!wire) return undefined;
  const netOf = electricalNets(board);
  const net = netOf(wire.a);
  const wires = board.wires.filter((one) => netOf(one.a) === net).map((one) => one.id);
  const pins: PinRef[] = [];
  for (const part of board.parts) {
    if (isPoint(part.kind)) continue;
    for (const pin of CATALOG[part.kind].pins) {
      const ref = { part: part.id, pin: pin.id };
      if (netOf(ref) === net) pins.push(ref);
    }
  }
  return { wires, pins };
}

/** A pin in words: "R1 right", "D1 anode (+)". */
export function pinText(board: Board, ref: PinRef): string {
  const part = board.parts.find((one) => one.id === ref.part);
  if (!part) return ref.pin;
  const name = CATALOG[part.kind].pins.find((pin) => pin.id === ref.pin)?.name ?? ref.pin;
  return `${part.label} ${name}`;
}
