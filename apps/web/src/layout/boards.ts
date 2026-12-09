/**
 * The kinds of circuit board, and how each one fits a rectangle drawn on the table.
 *
 *   Breadboard: no soldering; legs push into holes, and strips inside join them (breadboard.ts). As long as the
 *     rectangle, in whole columns; across, always a breadboard's width, with power rails if it's drawn wide enough.
 *   Perfboard: a board of holes, 0.1 in apart, each with its own copper pad and joined to nothing: you solder parts
 *     in and join them yourself. The rectangle, in whole holes.
 *   Stripboard: the same holes, with copper strips joining every hole along each row; cut a strip to break it. The
 *     rectangle, in whole holes, strips along its long side.
 *   PCB: a printed board, any shape you draw (to the nearest 0.5 mm): its copper is drawn next.
 *   Car chassis: not a circuit board at all, a plate for a car (to the nearest mm), with no holes and no copper. What's
 *     on it rides on it: its motors with their wheels, its steering axle, boards and the parts on them (car/make.ts).
 *
 * 0.1 in (2.54 mm) is the hole spacing of all three that have holes. A hole's and a pad's size are drawn, not taken
 * from a maker's sheet: nothing electrical depends on them.
 */
import type { Point } from '../geometry';
import { breadboardAcross, breadboardHoles, breadboardLength, breadboardStripText, PITCH, shapeFor, type BreadboardShape, type Hole } from './breadboard';

export type BoardKind = 'breadboard' | 'perfboard' | 'stripboard' | 'pcb' | 'chassis';

export interface BoardKindInfo {
  readonly kind: BoardKind;
  readonly name: string;
  /** Labels on the table: BB1, PB1, SB1, PCB1. */
  readonly prefix: string;
  readonly blurb: string;
  /** Other words it's found by. */
  readonly words: readonly string[];
}

export const BOARD_KINDS: readonly BoardKindInfo[] = [
  { kind: 'breadboard', name: 'Breadboard', prefix: 'BB', blurb: 'No soldering: legs push into its holes, and strips inside join each column of five', words: ['solderless', 'bread', 'plug'] },
  { kind: 'perfboard', name: 'Perfboard', prefix: 'PB', blurb: 'Holes to solder into, each on its own: you join them yourself', words: ['protoboard', 'prototype', 'perf', 'dot', 'solder'] },
  { kind: 'stripboard', name: 'Stripboard', prefix: 'SB', blurb: 'Holes with copper strips joining each row: cut a strip to break it', words: ['veroboard', 'vero', 'strip', 'solder'] },
  { kind: 'pcb', name: 'PCB', prefix: 'PCB', blurb: 'A printed circuit board, any shape: you draw its copper', words: ['printed', 'circuit', 'board'] },
  { kind: 'chassis', name: 'Car chassis', prefix: 'CH', blurb: 'A plate for a car: put its motors, steering axle and boards on it, and it drives', words: ['car', 'chassis', 'robot', 'plate', 'body', 'base', 'frame'] },
];

/** Every kind of board: what Build offers. */
export const ALL_BOARD_KINDS: readonly BoardKind[] = BOARD_KINDS.map((info) => info.kind);

/** Whether a kind of board is soldered: a perfboard, a stripboard, a PCB (as layout/solder.ts takesSolder). */
export const soldered = (kind: BoardKind) => kind === 'perfboard' || kind === 'stripboard' || kind === 'pcb';

/** Whether a board has holes that legs and wires' ends go into: a breadboard, a perfboard, a stripboard. */
export const hasHoles = (kind: BoardKind) => kind === 'breadboard' || kind === 'perfboard' || kind === 'stripboard';

export const kindInfo = (kind: BoardKind): BoardKindInfo => BOARD_KINDS.find((one) => one.kind === kind) ?? BOARD_KINDS[0];

/** A rectangle on the table, mm: its top-left corner and size. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A PCB's sizes go to the nearest this, mm. */
const PCB_STEP = 0.5;
/** The smallest PCB, mm a side; and the fewest holes a side on a perfboard or stripboard. */
export const SMALLEST_PCB = 5;
/** The smallest chassis, mm a side: room for a motor. */
export const SMALLEST_CHASSIS = 40;
export const FEWEST_HOLES = 2;

const round = (mm: number, step: number) => Math.round(mm / step) * step;

/** The board of this kind that a rectangle drawn on the table makes: the same corner, its size fitted to the kind. */
export function fitBoard(kind: BoardKind, rect: Rect): Rect {
  const { x, y } = rect;
  switch (kind) {
    case 'breadboard': {
      const across = rect.width >= rect.height;
      const shape = shapeFor(across ? rect.width : rect.height, across ? rect.height : rect.width);
      const long = breadboardLength(shape.columns);
      const short = breadboardAcross(shape);
      return across ? { x, y, width: long, height: short } : { x, y, width: short, height: long };
    }
    case 'perfboard':
    case 'stripboard':
      return { x, y, width: Math.max(FEWEST_HOLES, Math.round(rect.width / PITCH)) * PITCH, height: Math.max(FEWEST_HOLES, Math.round(rect.height / PITCH)) * PITCH };
    case 'pcb':
      return { x, y, width: Math.max(SMALLEST_PCB, round(rect.width, PCB_STEP)), height: Math.max(SMALLEST_PCB, round(rect.height, PCB_STEP)) };
    case 'chassis':
      return { x, y, width: Math.max(SMALLEST_CHASSIS, Math.round(rect.width)), height: Math.max(SMALLEST_CHASSIS, Math.round(rect.height)) };
  }
}

/** The rectangle between two corners, whichever way it was drawn. */
export function rectBetween(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** A board on the table: its kind and the rectangle it fills. */
export interface Placed extends Rect {
  readonly kind: BoardKind;
  /** A stripboard's cuts: the holes whose copper has been drilled away, breaking the strip there. */
  readonly cuts?: readonly string[];
  /**
   * Which way a stripboard's strips run: along its rows or its columns. Set when it's drawn (along its long side),
   * and kept when it's resized, as a real board's copper is; left out, they run along its long side.
   */
  readonly strips?: 'rows' | 'columns';
  /**
   * A stripboard's or perfboard's soldered holes: what's in one is joined to its copper (its strip, its pad); a leg or
   * a wire's end in a hole that isn't is loose, joined to nothing (layout/solder.ts). Left out (a board from before
   * the soldering iron), every hole is soldered.
   */
  readonly joints?: readonly string[];
  /**
   * Solder bridges, each a blob of solder across two neighbouring holes' pads ("2:3|2:4", the two in order): their
   * copper joined, as one pad (or one strip).
   */
  readonly bridges?: readonly string[];
  /**
   * How far above the table it's held, whole mm (seen in 3D, as a part's `raised` is): on standoffs, say, or on a
   * car's chassis. What's on it goes up with it. Left out, it lies on the table.
   */
  readonly raised?: number;
}

/** Whether a stripboard's strips run along its rows (left to right), else along its columns. */
export const stripsAlongRows = (board: Placed) => (board.strips === undefined ? board.width >= board.height : board.strips === 'rows');

/** Whether a breadboard lies long side across (or stands long side up). */
const lyingAcross = (board: Placed) => board.width >= board.height;

/** A breadboard's make-up, from its size. */
export function breadboardShape(board: Placed): BreadboardShape {
  const across = lyingAcross(board);
  return shapeFor(across ? board.width : board.height, across ? board.height : board.width);
}

/** One hole on the table: where it is (mm), and what joins it. */
export interface TableHole extends Hole {
  readonly at: Point;
}

/** Every hole of a board, where it is on the table. A PCB has none of its own (its parts' pads come next). */
export function holesOn(board: Placed): TableHole[] {
  switch (board.kind) {
    case 'breadboard': {
      const shape = breadboardShape(board);
      const across = lyingAcross(board);
      // Standing up, it's the board turned a quarter turn clockwise: its column 1 at the bottom.
      return breadboardHoles(shape).map((hole) => ({
        ...hole,
        at: across ? { x: board.x + hole.x, y: board.y + hole.y } : { x: board.x + board.width - hole.y, y: board.y + hole.x },
      }));
    }
    case 'perfboard':
    case 'stripboard': {
      const columns = Math.round(board.width / PITCH);
      const rows = Math.round(board.height / PITCH);
      // A stripboard's strips run along its long side; each cut breaks one into two, the cut hole joined to neither.
      const alongRows = stripsAlongRows(board);
      const cuts = new Set(board.cuts ?? []);
      const holes: TableHole[] = [];
      const pieces = new Map<number, number>();
      const holeAt = (row: number, column: number): TableHole => {
        const id = `${String(row)}:${String(column)}`;
        const line = alongRows ? row : column;
        let strip: string;
        if (board.kind === 'perfboard') strip = id;
        else if (cuts.has(id)) {
          strip = `cut${id}`;
          pieces.set(line, (pieces.get(line) ?? 0) + 1);
        } else strip = `${alongRows ? 'row' : 'column'}${String(line)}${(pieces.get(line) ?? 0) > 0 ? `.${String(pieces.get(line))}` : ''}`;
        const at = { x: board.x + (column - 0.5) * PITCH, y: board.y + (row - 0.5) * PITCH };
        return { id, x: at.x - board.x, y: at.y - board.y, strip, name: `row ${String(row)}, column ${String(column)}`, at };
      };
      // Along each strip in order, so the pieces between cuts are counted from its start.
      if (alongRows) for (let row = 1; row <= rows; row++) for (let column = 1; column <= columns; column++) holes.push(holeAt(row, column));
      else for (let column = 1; column <= columns; column++) for (let row = 1; row <= rows; row++) holes.push(holeAt(row, column));
      return bridged(holes, board.bridges ?? []);
    }
    case 'pcb':
    case 'chassis':
      return [];
  }
}

/** A stripboard's or perfboard's hole's row and column, from its id ("12:3"). */
const rowColumn = (id: string) => id.split(':').map(Number);

/** Whether two holes of a stripboard or perfboard are next to each other: a hole apart, along a row or a column. */
export function neighbours(a: string, b: string): boolean {
  const [[ra, ca], [rb, cb]] = [rowColumn(a), rowColumn(b)];
  return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
}

/**
 * Holes with what solder bridges join made one: every hole of two strips (or two pads) a bridge joins is on the same
 * strip, named as the first of them is.
 */
function bridged(holes: TableHole[], bridges: readonly string[]): TableHole[] {
  if (bridges.length === 0) return holes;
  const stripOf = new Map(holes.map((hole) => [hole.id, hole.strip]));
  const parent = new Map<string, string>();
  const root = (strip: string): string => {
    let at = strip;
    for (let up = parent.get(at); up !== undefined && up !== at; up = parent.get(at)) at = up;
    return at;
  };
  for (const bridge of bridges) {
    const [a, b] = bridge.split('|').map((id) => stripOf.get(id));
    if (a === undefined || b === undefined) continue;
    const [ra, rb] = [root(a), root(b)];
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  }
  return holes.map((hole) => {
    const strip = root(hole.strip);
    return strip === hole.strip ? hole : { ...hole, strip };
  });
}

/** In words, what joins a hole to others on its board. */
export function stripText(board: Placed, hole: Hole): string {
  switch (board.kind) {
    case 'breadboard':
      return breadboardStripText(breadboardShape(board), hole);
    case 'perfboard': {
      const pads = holesOn(board).filter((one) => one.strip === hole.strip).length;
      return pads > 1 ? `Bridged: ${String(pads)} pads joined by solder` : 'On its own: solder a wire to its leg, or bridge its pad to the next with solder';
    }
    case 'stripboard': {
      if (hole.strip.startsWith('cut')) return 'Cut: its copper’s drilled away, so it joins nothing, and the strip either side of it is two';
      const piece = holesOn(board).filter((one) => one.strip === hole.strip).length;
      const [line, part] = [...hole.strip.replace(/^(row|column)/, '').split('.'), undefined];
      const which = `${hole.strip.startsWith('row') ? 'Row' : 'Column'} ${line ?? ''}${part === undefined ? '' : `, piece ${String(Number(part) + 1)}`}`;
      return `${which}: ${String(piece)} holes joined by their copper strip`;
    }
    case 'pcb':
    case 'chassis':
      return '';
  }
}

/** A board in a few words: "Breadboard, 30 columns with power rails, 81.3 × 54.6 mm". */
export function describe(board: Placed): string {
  const size = `${format(board.width)} × ${format(board.height)} mm`;
  switch (board.kind) {
    case 'breadboard': {
      const shape = breadboardShape(board);
      return `Breadboard, ${String(shape.columns)} columns${shape.rails ? ' with power rails' : ', no rails'}, ${size}`;
    }
    case 'perfboard':
    case 'stripboard':
      return `${kindInfo(board.kind).name}, ${String(Math.round(board.width / PITCH))} × ${String(Math.round(board.height / PITCH))} holes, ${size}`;
    case 'pcb':
      return `PCB, ${size}`;
    case 'chassis':
      return `Car chassis, ${size}`;
  }
}

const format = (mm: number) => String(Math.round(mm * 10) / 10);

/**
 * How thick a board is, mm. A breadboard: BusBoard's BB830 and BB400 are 0.30 in (8.5 mm) thick, its narrow BB170
 * 0.4 in (9.4 mm), from their datasheets. A perfboard, a stripboard or a PCB: 1.6 mm, the standard board (1/16 in,
 * 1.57 mm, as every fab's sheet gives it: JLCPCB's, for one). A chassis: Bench's starter plate, 3 mm acrylic, the
 * sheet hobby car kits cut theirs from.
 */
export function boardThickness(board: Placed): number {
  if (board.kind === 'chassis') return CHASSIS_THICKNESS;
  if (board.kind !== 'breadboard') return 1.6;
  return breadboardShape(board).rails ? 8.5 : 9.4;
}

/** Bench's starter chassis plate's thickness, mm (see boardThickness). */
export const CHASSIS_THICKNESS = 3;

/**
 * How high a car's chassis's top stands off the floor on its wheels, mm: a 65 mm wheel's middle (Adafruit 3763) less
 * how high a TT motor's shaft is over what it lies on (11.2 mm, measured off Adafruit's model: car/make.ts), so the
 * motors' shafts are level with their wheels' middles.
 */
export const CHASSIS_DECK = 65 / 2 - 11.2;

/** The boards as they stand in 3D: a car's chassis up on its wheels (CHASSIS_DECK), whatever's on it with it. */
export function standOnWheels<T extends Placed>(boards: readonly T[]): readonly T[] {
  if (!boards.some((one) => one.kind === 'chassis')) return boards;
  const lifted = boards.map((doc) => (doc.kind === 'chassis' ? { ...doc, raised: (doc.raised ?? 0) + CHASSIS_DECK - CHASSIS_THICKNESS } : doc));
  return stackOnChassis(lifted);
}

/** How high a board's top is above the table, mm: as high as it's held, and as thick as it is. */
export const boardTop = (board: Placed) => (board.raised ?? 0) + boardThickness(board);

/** Whether a point (mm) is over a board. */
const over = (board: Rect, at: Point) => at.x >= board.x && at.x <= board.x + board.width && at.y >= board.y && at.y <= board.y + board.height;

/**
 * The boards as they stand: one lying on a car's chassis (its middle over it) held up by the chassis, as high again as
 * the chassis's top. A board not on one, and the chassis itself, as it is (the same object, so nothing redraws).
 */
export function stackOnChassis<T extends Placed>(boards: readonly T[]): readonly T[] {
  const chassis = boards.filter((one) => one.kind === 'chassis');
  if (chassis.length === 0) return boards;
  return boards.map((doc) => {
    if (doc.kind === 'chassis') return doc;
    const under = chassis.find((one) => over(one, { x: doc.x + doc.width / 2, y: doc.y + doc.height / 2 }));
    return under ? { ...doc, raised: (doc.raised ?? 0) + boardTop(under) } : doc;
  });
}
