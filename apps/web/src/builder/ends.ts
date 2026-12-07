import { rotateParts, type Board, type PartKind, type WireDoc, type WireEnd } from './board';
import { CATALOG } from './catalog';
import { settleParts } from '../layout/mount';

/** Whether a part has two ends to switch the wires of: exactly two pins (an LED, a resistor, a battery…). */
export const hasTwoEnds = (kind: PartKind) => CATALOG[kind].pins.length === 2;

/**
 * Switches the connections at the ends of each of these parts: what was wired to its first pin goes to its second,
 * and the other way round (an LED wired the wrong way round, put right). On a circuit board it's also turned end for
 * end, so its legs swap holes. A part with other than two pins is left as it is. A wire switched loses the bends it
 * was given, and finds its own way again.
 */
export function switchWires(board: Board, ids: readonly string[]): Board {
  const ends = new Map<string, readonly [string, string]>();
  for (const part of board.parts) {
    const pins = CATALOG[part.kind].pins;
    if (ids.includes(part.id) && pins.length === 2) ends.set(part.id, [pins[0].id, pins[1].id]);
  }
  if (ends.size === 0) return board;
  const other = (end: WireEnd): WireEnd => {
    const pins = ends.get(end.part);
    if (!pins) return end;
    return { ...end, pin: end.pin === pins[0] ? pins[1] : end.pin === pins[1] ? pins[0] : end.pin };
  };
  const wires = board.wires.map((wire): WireDoc => {
    const [a, b] = [other(wire.a), other(wire.b)];
    return a === wire.a && b === wire.b ? wire : { ...wire, a, b, bends: undefined, bends3d: undefined };
  });
  // On a board: half a turn, each leg into the hole the other was in (the nearest that fit, if it isn't even).
  const onBoard = board.parts.filter((part) => ends.has(part.id) && part.onBoard !== undefined).map((part) => part.id);
  const turned = onBoard.length === 0 ? { ...board, wires } : settleParts(rotateParts(rotateParts({ ...board, wires }, onBoard), onBoard), onBoard);
  return turned;
}
