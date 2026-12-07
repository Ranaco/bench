/**
 * The board's edits that take more than one step: a part put down and seated in a board's holes, a part put in by one
 * of its legs, everything picked taken away, turned, nudged or pasted. Each takes a board and gives the next one, so
 * the session (session.ts) and Claude's commands (control/) make exactly the same changes, and each is one undo step.
 */
import type { Point } from '../geometry';
import { footprintOfPart } from '../layout/footprints';
import { holeLanding } from '../layout/holes';
import { PITCH } from '../layout/breadboard';
import type { BoardKind } from '../layout/boards';
import { layoutOf, moveCircuitBoards, pasteCircuitBoards, removeCircuitBoards, removeTracks, rotateCircuitBoards, snapMm, type CircuitBoardDoc } from '../layout/doc';
import { placeWhere, settleParts } from '../layout/mount';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import type { Props } from '../kinds/kind';
import { addPart, copyParts, isPoint, moveParts, pasteClip, removeItems, rotateParts, turnPartTo, type Board, type Clip, type PartKind, type Rotation } from './board';
import { GRID, rotate, snap } from './catalog';
import { partBox } from './route';
import type { Selection } from './selection';

/** A part put down at a board point (its middle, drawing units), as from the parts box: into a board's holes if it's over one (turned to fit, if that's what fits), else on the grid. */
export function placePart(board: Board, kind: PartKind, at: Point, props: Props): { board: Board; id: string } {
  const added = addPart(board, kind, snap(at.x), snap(at.y), props);
  return { board: placeWhere(added.board, added.id, at, true), id: added.id };
}

/**
 * A part put into a circuit board by one of its legs: `pin`'s leg in the hole, the rest where the part's footprint puts
 * them, turned `turn` first. Without a pin, its middle goes over the hole. Undefined if there's no such hole or pin, or
 * the part doesn't go into a board.
 */
export function placePartInto(
  board: Board,
  kind: PartKind,
  into: { readonly board: string; readonly hole: string; readonly pin?: string },
  turn: Rotation,
  props: Props,
): { board: Board; id: string } | undefined {
  const landing = holeLanding(board, into.board, into.hole);
  if (!landing) return undefined;
  const added = addPart(board, kind, landing.at.x, landing.at.y, props);
  const turned = turnPartTo(added.board, added.id, turn);
  const part = turned.parts.find((one) => one.id === added.id);
  const footprint = part && footprintOfPart(part);
  if (!part || !footprint) return undefined;
  let centre = landing.at;
  if (into.pin !== undefined) {
    const leg = footprint.pins[into.pin] as Point | undefined;
    if (!leg) return undefined;
    const offset = rotate({ x: leg.x * UNITS_PER_MM, y: leg.y * UNITS_PER_MM }, turn);
    centre = { x: landing.at.x - offset.x, y: landing.at.y - offset.y };
  }
  const moved = { ...turned, parts: turned.parts.map((one) => (one.id === added.id ? { ...one, x: centre.x, y: centre.y } : one)) };
  return { board: placeWhere(moved, added.id, centre), id: added.id };
}

/** Everything picked taken away: parts (with their wires), wires, circuit boards (with what's on them), PCB tracks. */
export function removeAll(board: Board, picked: Selection): Board {
  return removeTracks(removeCircuitBoards(removeItems(board, picked.parts, picked.wires), picked.boards), picked.boards);
}

/** The circuit boards among these ids (not the PCB tracks). */
export const circuitIds = (board: Board, ids: readonly string[]): string[] => ids.filter((id) => layoutOf(board).boards.some((doc) => doc.id === id));

/** The parts among these that aren't on one of `boards` (those go with their board). */
export const notOn = (board: Board, ids: readonly string[], boards: readonly string[]): string[] =>
  ids.filter((id) => {
    const on = board.parts.find((p) => p.id === id)?.onBoard;
    return on === undefined || !boards.includes(on);
  });

/**
 * Parts and circuit boards turned a quarter. A part on a circuit board stays in it if its legs still fit the holes,
 * and comes off it if they don't; a circuit board turned takes what's on it round with it.
 */
export function turnAll(board: Board, ids: readonly string[], boards: readonly string[]): Board {
  const own = notOn(board, ids, boards);
  return rotateCircuitBoards(settleParts(rotateParts(board, own), own), boards);
}

/** What's picked moved one step (a grid step, `step`): a circuit board, and a part on one, a hole at a time. */
export function nudgeAll(board: Board, picked: Selection, step: Point): Board {
  const boards = circuitIds(board, picked.boards);
  const own = notOn(board, picked.parts, boards);
  const on = own.filter((id) => board.parts.find((p) => p.id === id)?.onBoard !== undefined);
  const off = own.filter((id) => !on.includes(id));
  const hole = (PITCH * UNITS_PER_MM) / GRID;
  let next = moveCircuitBoards(moveParts(board, off, step.x, step.y), boards, (step.x / GRID) * PITCH, (step.y / GRID) * PITCH);
  for (const id of on) {
    const part = next.parts.find((p) => p.id === id);
    if (part) next = placeWhere(next, id, { x: part.x + step.x * hole, y: part.y + step.y * hole });
  }
  return next;
}

/** What's copied: parts and the wires among them, and circuit boards (with the parts on them among the parts). */
export interface Copied extends Clip {
  readonly boards: readonly CircuitBoardDoc[];
}

/** What's picked, as a clip: its parts and the wires among them, and its circuit boards with what's on them. */
export function clipOf(board: Board, picked: Selection): Copied {
  const boards = layoutOf(board).boards.filter((doc) => picked.boards.includes(doc.id));
  const on = board.parts.filter((p) => p.onBoard !== undefined && boards.some((doc) => doc.id === p.onBoard)).map((p) => p.id);
  return { ...copyParts(board, [...new Set([...picked.parts, ...on])]), boards };
}

/** The clip without parts this board can't use, and without wires to them; without the kinds of circuit board it can't have. */
export function allowedClip(clip: Copied, kinds: readonly PartKind[], boardKinds: readonly BoardKind[]): Copied {
  // Junctions come with the wires they join: they're never in the parts box, but always allowed. A wire's end in a
  // hole comes only with its board.
  const boards = clip.boards.filter((doc) => boardKinds.includes(doc.kind));
  const parts = clip.parts.filter((p) => (isPoint(p.kind) || kinds.includes(p.kind)) && (p.kind !== 'hole' || boards.some((doc) => doc.id === p.onBoard)));
  const ids = new Set(parts.map((p) => p.id));
  return { parts, wires: clip.wires.filter((w) => ids.has(w.a.part) && ids.has(w.b.part)), boards };
}

export const isClipEmpty = (clip: Copied) => clip.parts.length === 0 && clip.boards.length === 0;

/** The middle of a clip's parts and circuit boards, on the grid. */
export function clipCentre(clip: Copied): Point {
  const boxes = [
    ...clip.parts.map(partBox),
    ...clip.boards.map((doc) => ({ x: doc.x * UNITS_PER_MM, y: doc.y * UNITS_PER_MM, width: doc.width * UNITS_PER_MM, height: doc.height * UNITS_PER_MM })),
  ];
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: snap((left + right) / 2), y: snap((top + bottom) / 2) };
}

/**
 * A clip pasted, shifted by (dx, dy): a circuit board on the half-pitch grid with what's on it in the same holes, the
 * rest into a board's holes if they fit there, else on the grid. What it made, to pick (as the originals were), and
 * each original's copy.
 */
export function pasteAt(board: Board, clip: Copied, dx: number, dy: number): { board: Board; selection: Selection; renamed: ReadonlyMap<string, string> } {
  const mm = { x: snapMm(dx * MM_PER_UNIT), y: snapMm(dy * MM_PER_UNIT) };
  const riding = new Set(clip.parts.filter((p) => clip.boards.some((doc) => doc.id === p.onBoard)).map((p) => p.id));
  const fix = { x: mm.x * UNITS_PER_MM - dx, y: mm.y * UNITS_PER_MM - dy };
  const shifted = { ...clip, parts: clip.parts.map((p) => (riding.has(p.id) ? { ...p, x: p.x + fix.x, y: p.y + fix.y } : p)) };
  const pasted = pasteClip(board, shifted, dx, dy);
  const placed = pasteCircuitBoards(pasted.board, clip.boards, pasted.renamed, mm.x, mm.y);
  const rode = new Set([...riding].map((id) => pasted.renamed.get(id)));
  const settledBoard = settleParts(placed.board, pasted.parts.filter((id) => !rode.has(id)));
  const ridingWire = (id: string) => {
    const wire = placed.board.wires.find((w) => w.id === id);
    return wire !== undefined && rode.has(wire.a.part) && rode.has(wire.b.part);
  };
  return {
    board: settledBoard,
    selection: { parts: pasted.parts.filter((id) => !rode.has(id)), wires: pasted.wires.filter((id) => !ridingWire(id)), boards: placed.ids },
    renamed: pasted.renamed,
  };
}
