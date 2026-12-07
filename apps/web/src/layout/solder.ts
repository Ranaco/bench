/**
 * Soldering, on the boards that need it: a stripboard, a perfboard and a PCB (a breadboard's clips grip a lead). A leg,
 * or a wire's end, put through one of a stripboard's or perfboard's holes is loose there until the hole is soldered:
 * joined to nothing, not its strip or pad, nor a wire drawn to it. Solder a hole and what's in it is joined to its
 * copper. A solder bridge, a blob across two neighbouring holes' pads, joins those two pads (or strips) as one, and
 * solders both. On a PCB, which has no holes of its own, each leg of a part is soldered to its pad: its joints are its
 * parts' legs ("p12.a"), not holes.
 *
 * A board from before the soldering iron keeps no joints: every one of its holes is soldered, as it always was. The
 * first time the iron's used on one, the holes with something in them are what's soldered, and it goes on from there.
 */
import { holeUnderPoint } from './holes';
import type { Board } from '../builder/board';
import { CATALOG, pinAt } from '../builder/catalog';
import { holesOn, neighbours, type Placed } from './boards';
import { layoutOf, type CircuitBoardDoc } from './doc';

/** Whether a board is soldered by hand, hole by hole (or, a PCB, leg by leg). */
export const takesSolder = (doc: Pick<Placed, 'kind'>) => doc.kind === 'stripboard' || doc.kind === 'perfboard' || doc.kind === 'pcb';

/** Whether a hole of a board is soldered: on a board that takes solder, only if it's been (or the board is older). */
export const isSoldered = (doc: Pick<Placed, 'kind' | 'joints'>, hole: string) => !takesSolder(doc) || doc.joints === undefined || doc.joints.includes(hole);

/** A bridge's key: its two holes, in order. */
export const bridgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The holes of a board with a leg or a wire's end in them; on a PCB, the legs of the parts on it ("p12.a"). */
export function takenHoles(board: Pick<Board, 'parts'>, doc: CircuitBoardDoc): string[] {
  const taken = new Set<string>();
  for (const part of board.parts) {
    if (part.onBoard !== doc.id) continue;
    if (doc.kind === 'pcb') {
      if (part.kind !== 'hole') for (const pin of CATALOG[part.kind].pins) taken.add(`${part.id}.${pin.id}`);
      continue;
    }
    if (part.kind === 'hole') {
      taken.add(String(part.props.hole));
      continue;
    }
    for (const pin of CATALOG[part.kind].pins) {
      const at = pinAt(part, pin.id);
      const hole = holeUnderPoint(doc, at);
      if (hole) taken.add(hole.id);
    }
  }
  return [...taken];
}

/** The board with one circuit board that takes solder changed. */
function changed(board: Board, id: string, change: (doc: CircuitBoardDoc) => CircuitBoardDoc): Board {
  const layout = layoutOf(board);
  const doc = layout.boards.find((one) => one.id === id);
  if (!doc || !takesSolder(doc)) return board;
  return { ...board, layout: { ...layout, boards: layout.boards.map((one) => (one.id === id ? change(one) : one)) } };
}

/** A board's joints as a list, even an older board's, which keeps none: what's in its holes, soldered. */
const jointsOf = (board: Pick<Board, 'parts'>, doc: CircuitBoardDoc): readonly string[] => doc.joints ?? takenHoles(board, doc);

/** Solders a hole, or (soldered already) takes its solder off, and any bridge from it with it: a wick soaks up the lot. */
export function toggleJoint(board: Board, id: string, hole: string): Board {
  return changed(board, id, (doc) => {
    if (doc.kind === 'pcb' ? !takenHoles(board, doc).includes(hole) : !holesOn(doc).some((one) => one.id === hole)) return doc;
    const joints = jointsOf(board, doc);
    if (!joints.includes(hole)) return { ...doc, joints: [...joints, hole] };
    const bridges = (doc.bridges ?? []).filter((bridge) => !bridge.split('|').includes(hole));
    return { ...doc, joints: joints.filter((one) => one !== hole), bridges: bridges.length > 0 ? bridges : undefined };
  });
}

/**
 * Bridges two neighbouring holes with solder (both soldered with it), or takes the bridge off if it's there (their
 * joints stay). Holes that aren't neighbours can't be bridged.
 */
export function toggleBridge(board: Board, id: string, a: string, b: string): Board {
  if (!neighbours(a, b)) return board;
  return changed(board, id, (doc) => {
    const holes = new Set(holesOn(doc).map((one) => one.id));
    if (!holes.has(a) || !holes.has(b)) return doc;
    const key = bridgeKey(a, b);
    const bridges = doc.bridges ?? [];
    if (bridges.includes(key)) {
      const left = bridges.filter((one) => one !== key);
      return { ...doc, bridges: left.length > 0 ? left : undefined };
    }
    return { ...doc, joints: [...new Set([...jointsOf(board, doc), a, b])], bridges: [...bridges, key] };
  });
}

/**
 * A board's soldered holes as they're seen: its joints; a board from before the iron, which keeps none, soldered
 * wherever something's in it.
 */
export const jointsShown = (board: Pick<Board, 'parts'>, doc: CircuitBoardDoc): readonly string[] => (takesSolder(doc) ? jointsOf(board, doc) : []);

/**
 * The holes from `a` to `b` (not `a`, but `b`), a hole at a time, along a row or a column: across first (columns),
 * then down (rows). What the iron passes over when it's drawn quickly from one hole to another.
 */
export function holesBetween(a: string, b: string): string[] {
  const [[ra, ca], [rb, cb]] = [a, b].map((id) => id.split(':').map(Number));
  const holes: string[] = [];
  const stepC = Math.sign(cb - ca);
  for (let c = ca + stepC; stepC !== 0 && c !== cb + stepC; c += stepC) holes.push(`${String(ra)}:${String(c)}`);
  const stepR = Math.sign(rb - ra);
  for (let r = ra + stepR; stepR !== 0 && r !== rb + stepR; r += stepR) holes.push(`${String(r)}:${String(cb)}`);
  return holes;
}

/**
 * A line of solder, run along `holes` (each the next to the one before): every one of them soldered, and each joined
 * to the one before it by a bridge. Only adds: what's soldered already stays.
 */
export function solderLine(board: Board, id: string, holes: readonly string[]): Board {
  // On a PCB, the iron drawn over pads solders each one's leg: the copper between them is tracks, not solder.
  const doc = layoutOf(board).boards.find((one) => one.id === id);
  if (doc?.kind === 'pcb') return solderPads(board, id, holes);
  return changed(board, id, (doc) => {
    const own = new Set(holesOn(doc).map((one) => one.id));
    const line = holes.filter((hole) => own.has(hole));
    if (line.length === 0) return doc;
    const bridges = new Set(doc.bridges ?? []);
    for (let i = 1; i < line.length; i++) if (neighbours(line[i - 1], line[i])) bridges.add(bridgeKey(line[i - 1], line[i]));
    return { ...doc, joints: [...new Set([...jointsOf(board, doc), ...line])], bridges: bridges.size > 0 ? [...bridges] : undefined };
  });
}

/** Solders legs of the parts on a PCB to their pads (`legs`: "p12.a"), as the iron's drawn over them. Only adds. */
export function solderPads(board: Board, id: string, legs: readonly string[]): Board {
  return changed(board, id, (doc) => {
    const own = new Set(takenHoles(board, doc));
    const some = legs.filter((leg) => own.has(leg));
    return some.length === 0 ? doc : { ...doc, joints: [...new Set([...jointsOf(board, doc), ...some])] };
  });
}

/** Solders every hole with something in it, on the boards given (every board that takes solder, if none are). */
export function solderAll(board: Board, ids?: readonly string[]): Board {
  let next = board;
  for (const doc of layoutOf(board).boards) {
    if (!takesSolder(doc) || (ids && !ids.includes(doc.id))) continue;
    next = changed(next, doc.id, (one) => ({ ...one, joints: [...new Set([...(one.joints ?? []), ...takenHoles(next, one)])] }));
  }
  return next;
}

/** On every board that takes solder, the holes with something in them not yet soldered: how many, and on which. */
export function unsoldered(board: Board): { readonly doc: CircuitBoardDoc; readonly holes: readonly string[] }[] {
  return layoutOf(board)
    .boards.filter(takesSolder)
    .map((doc) => ({ doc, holes: takenHoles(board, doc).filter((hole) => !isSoldered(doc, hole)) }))
    .filter((one) => one.holes.length > 0);
}
