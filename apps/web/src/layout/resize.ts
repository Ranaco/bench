/**
 * A circuit board resized by its handles, as a picked shape is in a drawing program: drag an edge, or a corner (two
 * edges), and it grows or shrinks, fitted to its kind. Its holes stay where they are on the table (an edge moves by
 * whole hole spacings), so whatever is in them stays in them, and it can't be made smaller than what's on it.
 *
 * A breadboard grows and shrinks along its length a column at a time, or with power rails six (a rail's group of five
 * holes and the gap after it), so its rail holes stay where they are too; across, it's either as wide as one with
 * power rails or as narrow as one without (dragged out past halfway between them, the rails come; in, they go, unless
 * something's in them), its rows staying where they are.
 */
import type { Board, PlacedPart } from '../builder/board';
import { CATALOG, pinAt } from '../builder/catalog';
import type { Point } from '../geometry';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { ACROSS, breadboardLength, END, PITCH, RAIL_GROUP, rowY } from './breadboard';
import { FEWEST_HOLES, SMALLEST_CHASSIS, SMALLEST_PCB, stripsAlongRows, type Rect } from './boards';
import { PAD_DIAMETER } from './copper';
import { holeAt, holesMoved, layoutOf, type CircuitBoardDoc } from './doc';
import { settleParts } from './mount';

/** An edge of a board: a handle on a side moves that one, a corner's the two that meet there. */
export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** How big a resize handle is on the screen, pixels a side, whatever the zoom. */
export const RESIZE_HANDLE = 9;

/** Each handle: which edges it moves, and where it is along the board's width and height (0 to 1). */
export const RESIZE_HANDLES: readonly { readonly edges: readonly Edge[]; readonly fx: number; readonly fy: number }[] = [
  { edges: ['left', 'top'], fx: 0, fy: 0 },
  { edges: ['top'], fx: 0.5, fy: 0 },
  { edges: ['right', 'top'], fx: 1, fy: 0 },
  { edges: ['right'], fx: 1, fy: 0.5 },
  { edges: ['right', 'bottom'], fx: 1, fy: 1 },
  { edges: ['bottom'], fx: 0.5, fy: 1 },
  { edges: ['left', 'bottom'], fx: 0, fy: 1 },
  { edges: ['left'], fx: 0, fy: 0.5 },
];

/** What a PCB's right and bottom edges move by, mm (its sizes are to this); its left and top go by the pad grid's. */
const PCB_STEP = 0.5;
const PCB_GRID = 1.27;
/** How far a PCB's edge stays out from a pad's middle or a track, mm: the pad's own half, and half a millimetre. */
const PCB_KEEP = PAD_DIAMETER / 2 + 0.5;

/** Where everything on a board is, mm: its parts' legs, wires' ends in its holes, and a PCB's tracks. */
function occupied(board: Board, doc: CircuitBoardDoc): Point[] {
  const points: Point[] = [];
  for (const part of board.parts) {
    if (part.onBoard !== doc.id) continue;
    for (const pin of CATALOG[part.kind].pins) {
      const at = pinAt(part, pin.id);
      points.push({ x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });
    }
  }
  for (const track of doc.tracks ?? []) points.push(...track.points);
  return points;
}

/** The nearest of `from`'s steps to `to`; the last at or before it; the first at or after it. */
const nearestStep = (from: number, to: number, step: number) => from + Math.round((to - from) / step) * step;
const stepAtOrBefore = (from: number, to: number, step: number) => from + Math.floor((to - from) / step + 1e-6) * step;
const stepAtOrAfter = (from: number, to: number, step: number) => from + Math.ceil((to - from) / step - 1e-6) * step;

/**
 * The board's rectangle with `edges` dragged to `at` (mm): each moving edge on its kind's steps, no closer to the
 * other side than the kind's smallest, and no further in than what's on the board.
 */
export function resizedRect(board: Board, doc: CircuitBoardDoc, edges: readonly Edge[], at: Point): Rect {
  const points = occupied(board, doc);
  const low = { x: Math.min(...points.map((p) => p.x)), y: Math.min(...points.map((p) => p.y)) };
  const high = { x: Math.max(...points.map((p) => p.x)), y: Math.max(...points.map((p) => p.y)) };
  if (doc.kind === 'breadboard') return breadboardResized(doc, edges, at, points, low, high);

  const pcb = doc.kind === 'pcb';
  // A chassis: any size, a millimetre at a time; nothing is in it to keep clear of.
  const chassis = doc.kind === 'chassis';
  const least = chassis ? SMALLEST_CHASSIS : pcb ? SMALLEST_PCB : FEWEST_HOLES * PITCH;
  // From a hole's middle to the edge of a board with holes is half a spacing: the edge a hole further out.
  const keep = chassis ? 0 : pcb ? PCB_KEEP : PITCH / 2;
  const startStep = chassis ? 1 : pcb ? PCB_GRID : PITCH;
  const endStep = chassis ? 1 : pcb ? PCB_STEP : PITCH;
  const side = (start: number, end: number, low: number, high: number, to: number, moveStart: boolean, moveEnd: boolean) => {
    let [a, b] = [start, end];
    if (moveStart) a = Math.min(nearestStep(start, to, startStep), stepAtOrBefore(start, end - least, startStep), stepAtOrBefore(start, low - keep, startStep));
    if (moveEnd) b = Math.max(nearestStep(end, to, endStep), stepAtOrAfter(end, start + least, endStep), stepAtOrAfter(end, high + keep, endStep));
    return [a, b] as const;
  };
  const [left, right] = side(doc.x, doc.x + doc.width, low.x, high.x, at.x, edges.includes('left'), edges.includes('right'));
  const [top, bottom] = side(doc.y, doc.y + doc.height, low.y, high.y, at.y, edges.includes('top'), edges.includes('bottom'));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function breadboardResized(doc: CircuitBoardDoc, edges: readonly Edge[], at: Point, points: readonly Point[], low: Point, high: Point): Rect {
  const across = doc.width >= doc.height;
  // Across it: its rows' middle line stays put.
  const middle = across ? doc.y + doc.height / 2 : doc.x + doc.width / 2;
  const crossing = across ? edges.includes('top') || edges.includes('bottom') : edges.includes('left') || edges.includes('right');
  const hadRails = (across ? doc.height : doc.width) > (ACROSS.rails + ACROSS.bare) / 2;
  let rails = crossing ? Math.abs((across ? at.y : at.x) - middle) * 2 >= (ACROSS.rails + ACROSS.bare) / 2 : hadRails;
  // A leg or a wire's end out past rows A and J is in a rail: those stay.
  const rows = ACROSS.bare / 2 - rowY({ columns: 5, rails: false }, 'a');
  if (points.some((p) => Math.abs((across ? p.y : p.x) - middle) > rows + PITCH / 2)) rails = true;
  const wide = rails ? ACROSS.rails : ACROSS.bare;

  // Along it: the columns' middles staying where they are; never shorter than it's wide (else it would be a board
  // standing the other way), nor than what's on it. With rails, a rail's group of five and the gap after it at a time:
  // its rails' groups are centred on its columns, so any other step would slide every rail hole along under what's in
  // them (railColumns).
  const step = (hadRails && rails ? RAIL_GROUP : 1) * PITCH;
  const fewest = Math.ceil((wide - 2 * END) / PITCH - 1e-6) + 1;
  const least = breadboardLength(fewest);
  const [start, end] = across ? [doc.x, doc.x + doc.width] : [doc.y, doc.y + doc.height];
  const [lowAlong, highAlong, to] = across ? [low.x, high.x, at.x] : [low.y, high.y, at.y];
  const moveStart = edges.includes(across ? 'left' : 'top');
  const moveEnd = edges.includes(across ? 'right' : 'bottom');
  let [a, b] = [start, end];
  if (moveStart) a = Math.min(nearestStep(start, to, step), stepAtOrBefore(start, end - least, step), stepAtOrBefore(start, lowAlong - END, step));
  if (moveEnd) b = Math.max(nearestStep(end, to, step), stepAtOrAfter(end, a + least, step), stepAtOrAfter(end, highAlong + END, step));
  // Grown across (rails come) on a short board: it gets as long as it's wide.
  if (b - a < least - 1e-6) b = stepAtOrAfter(end, a + least, PITCH);
  return across ? { x: a, y: middle - wide / 2, width: b - a, height: wide } : { x: middle - wide / 2, y: a, width: wide, height: b - a };
}

/**
 * The board with one circuit board resized to `rect` (from resizedRect): a stripboard's strips run the way they did,
 * its cuts and its solder stay at their holes, a wire's end stays in its hole (whose name may change: columns are counted from one
 * end), and the parts on a board with holes stay in theirs.
 */
export function resizeCircuitBoard(board: Board, id: string, rect: Rect): Board {
  const layout = layoutOf(board);
  const doc = layout.boards.find((one) => one.id === id);
  if (!doc) return board;
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  if (same(doc.x, rect.x) && same(doc.y, rect.y) && same(doc.width, rect.width) && same(doc.height, rect.height)) return board;
  const strips = doc.kind === 'stripboard' ? { strips: doc.strips ?? (stripsAlongRows(doc) ? ('rows' as const) : ('columns' as const)) } : {};
  const placed: CircuitBoardDoc = { ...doc, ...rect, ...strips };
  // A hole's name may change (rows and columns are counted from a corner): each cut, joint and bridge goes with the
  // hole it's at.
  const next: CircuitBoardDoc = { ...placed, ...holesMoved(doc, placed) };
  const parts = board.parts.map((part): PlacedPart => {
    if (part.onBoard !== id || part.kind !== 'hole') return part;
    const at = { x: part.x * MM_PER_UNIT, y: part.y * MM_PER_UNIT };
    const hole = holeAt(next, at, PITCH / 4) ?? holeAt(next, at, 2 * PITCH);
    return hole ? { ...part, x: hole.at.x * UNITS_PER_MM, y: hole.at.y * UNITS_PER_MM, props: { ...part.props, hole: hole.id } } : part;
  });
  const resized = { ...board, parts, layout: { ...layout, boards: layout.boards.map((one) => (one.id === id ? next : one)) } };
  // A PCB's parts stay just where they are (their tracks end on their pads); in holes, a part stays in its holes. A
  // chassis holds nothing in place.
  if (doc.kind === 'pcb' || doc.kind === 'chassis') return resized;
  return settleParts(
    resized,
    parts.filter((part) => part.onBoard === id && part.kind !== 'hole').map((part) => part.id),
  );
}
