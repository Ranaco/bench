/**
 * Finding a circuit board's holes: by name (`e15` on a breadboard, `12:21` on a perfboard), or under a point on the
 * board (drawing units). What a wire's end lands in, and where a part's leg is put.
 */
import type { Board, HoleLanding } from '../builder/board';
import type { Point } from '../geometry';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { holesOn, type TableHole } from './boards';
import { layoutOf, type CircuitBoardDoc } from './doc';
import { holeUnder } from './mount';

/** A board's hole by its id (case aside), or undefined. */
export function holeById(doc: CircuitBoardDoc, id: string): TableHole | undefined {
  const wanted = id.toLowerCase();
  return holesOn(doc).find((hole) => hole.id.toLowerCase() === wanted);
}

/** A hole of one of the board's circuit boards, as a wire's end lands in it: undefined if there's no such hole. */
export function holeLanding(board: Board, boardId: string, hole: string): HoleLanding | undefined {
  const doc = layoutOf(board).boards.find((one) => one.id === boardId);
  const found = doc && holeById(doc, hole);
  return doc && found ? { board: doc.id, hole: found.id, at: { x: found.at.x * UNITS_PER_MM, y: found.at.y * UNITS_PER_MM } } : undefined;
}

/** The hole a leg at `at` (drawing units) is in, if any. */
export const holeUnderPoint = (doc: CircuitBoardDoc, at: Point): TableHole | undefined => holeUnder(doc, { x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });
