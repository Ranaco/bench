/**
 * A part on a circuit board: its legs in holes. A part with a footprint (footprints.ts) put down over a board with
 * holes sits with every leg in one, the nearest that fit them all; if they can't all go in (a leg over the channel, a
 * part hanging off the edge), it stays off the board, a symbol as before. Off a board, a part is drawn as its symbol;
 * on one, as itself, true size.
 */
import { moveParts, offBoard as offBoardOf, type Board, type PlacedPart, type Rotation } from '../builder/board';
import { CATALOG, pinAt, rotate, snap } from '../builder/catalog';
import type { Point } from '../geometry';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { PITCH } from './breadboard';
import { hasHoles, holesOn, type TableHole } from './boards';
import { isOver, layoutOf, type CircuitBoardDoc } from './doc';
import { BEND, footprintOf, footprintOfPart, LEAD_SPACING, type Footprint } from './footprints';

/** How near a leg has to come to a hole's middle to be in it, mm. */
const IN_HOLE = 0.3;

/** A board's holes by where they are, to look up a leg quickly. Worked out once a board. */
const holeMaps = new WeakMap<CircuitBoardDoc, Map<string, TableHole>>();
const key = (at: Point) => `${String(Math.round(at.x * 10))}:${String(Math.round(at.y * 10))}`;
/** Where round a leg its hole's key is looked for, mm. */
const NEAR_STEPS = [-0.1, -0.05, 0, 0.05, 0.1];

function holesByPlace(doc: CircuitBoardDoc): Map<string, TableHole> {
  let map = holeMaps.get(doc);
  if (!map) {
    map = new Map(holesOn(doc).map((hole) => [key(hole.at), hole]));
    holeMaps.set(doc, map);
  }
  return map;
}

/** The hole a leg at `at` is in, if any (within IN_HOLE). */
export function holeUnder(doc: CircuitBoardDoc, at: Point): TableHole | undefined {
  const map = holesByPlace(doc);
  const exact = map.get(key(at));
  if (exact) return exact;
  // Rounding can put a leg a tenth either side of the hole's key. Looked for in half-tenths: a leg a hair under a hole
  // at x.x5 mm has the key below the hole's, and a whole tenth up from it rounds to the key above.
  for (const dx of NEAR_STEPS) {
    for (const dy of NEAR_STEPS) {
      const near = map.get(key({ x: at.x + dx, y: at.y + dy }));
      if (near && Math.hypot(near.at.x - at.x, near.at.y - at.y) <= IN_HOLE) return near;
    }
  }
  return undefined;
}

/** A footprint's legs on the table, mm, its middle at `centre` (mm), turned. */
export function legsAt(footprint: Footprint, centre: Point, rotation: Rotation): Record<string, Point> {
  return Object.fromEntries(
    Object.entries(footprint.pins).map(([id, pin]) => {
      const turned = rotate(pin, rotation);
      return [id, { x: centre.x + turned.x, y: centre.y + turned.y }];
    }),
  );
}

/** Where a part sits on a board: its middle (board units), the board, and which way it's turned. */
export interface Seat {
  readonly at: Point;
  readonly onBoard: string;
  readonly rotation: Rotation;
  /** An axial part's legs, bent this far apart (mm) to go into the holes they're in; left out, as they come. */
  readonly span?: number;
}

/**
 * How far a part put down over a board may go to find holes that take all its legs, mm: a few holes. Put down near
 * an edge, or with a leg over the channel, it goes in where it fits nearest rather than falling off the board.
 */
const SEAT_REACH = 4 * PITCH;
/**
 * How far a leg of a part moved over a board may be from a hole and still go into it, mm: to the nearest hole, even
 * between four, but never as far as the next along. The part follows the pointer a hole at a time, each leg into the
 * hole under it, and a move of a hole never lands back where it was.
 */
const ALIGN_REACH = PITCH * Math.SQRT1_2 + 0.05;
/** How far past a board's edge a part's middle may be put down and still go into that board's holes, mm. */
const EDGE_REACH = 5;

/** The holes of a board with something in them already (a leg, a wire's end), other than part `own`'s legs. */
function takenHoles(board: Board, doc: CircuitBoardDoc, own: string | undefined): Set<string> {
  const taken = new Set<string>();
  for (const part of board.parts) {
    if (part.onBoard !== doc.id || part.id === own) continue;
    if (part.kind === 'hole') {
      taken.add(String(part.props.hole));
      continue;
    }
    for (const pin of CATALOG[part.kind].pins) {
      const at = pinAt(part, pin.id);
      const hole = holeUnder(doc, { x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });
      if (hole) taken.add(hole.id);
    }
  }
  return taken;
}

/**
 * Its legs' places in a board's free holes, if they all fit near `centre` (mm) turned so: the board, the shift that
 * puts them there (the least), and whether they'd all be in one strip (the part bypassed, doing nothing: taken only
 * if no other way fits near). The board is the one under its middle, or under all its legs.
 */
function fit(
  board: Board,
  footprint: Footprint,
  centre: Point,
  rotation: Rotation,
  own: string | undefined,
  /** Whether to look past a spot that joins nothing for one that does (a new part); else, the nearest spot, as put. */
  useful: boolean,
): { readonly doc: CircuitBoardDoc; readonly shift: Point; readonly bypassed: boolean } | undefined {
  const legs = Object.values(legsAt(footprint, centre, rotation));
  const first = legs.at(0);
  if (!first) return undefined;
  // The last drawn, if two overlap.
  const boards = [...layoutOf(board).boards].reverse().filter((one) => hasHoles(one.kind));
  // Its middle just past a board's edge (aimed at holes by the edge, a part's middle can end up a millimetre or two
  // off the board): that board still, its holes being within reach.
  const near = (one: CircuitBoardDoc) => isOver({ x: one.x - EDGE_REACH, y: one.y - EDGE_REACH, width: one.width + 2 * EDGE_REACH, height: one.height + 2 * EDGE_REACH }, centre);
  const doc = boards.find((one) => isOver(one, centre)) ?? boards.find((one) => legs.every((leg) => isOver(one, leg))) ?? boards.find(near);
  if (!doc) return undefined;
  const taken = takenHoles(board, doc, own);
  // Try the holes nearest its first leg, nearest first: the first that takes every leg, each in a hole of its own,
  // is where it sits. A spot that joins something may be a little further (twice as far) than one that doesn't.
  const nearest = holesOn(doc)
    .map((hole) => ({ hole, distance: Math.hypot(hole.at.x - first.x, hole.at.y - first.y) }))
    .filter((one) => one.distance <= 2 * SEAT_REACH)
    .sort((a, b) => a.distance - b.distance);
  let bypassed: { readonly doc: CircuitBoardDoc; readonly shift: Point; readonly bypassed: boolean } | undefined;
  for (const { hole, distance } of nearest) {
    const shift = { x: hole.at.x - first.x, y: hole.at.y - first.y };
    const into = legs.map((leg) => holeUnder(doc, { x: leg.x + shift.x, y: leg.y + shift.y }));
    if (!into.every((one) => one !== undefined && !taken.has(one.id))) continue;
    // Every leg in the one strip (a resistor along a rail): the part would do nothing. A spot a little further that
    // joins something is what was meant.
    if (legs.length > 1 && new Set(into.map((one) => one?.strip)).size === 1) {
      // Put there by hand, it goes there: a part bypassed is a mistake worth seeing (the board's checks say so).
      if (!useful) return { doc, shift, bypassed: true };
      if (distance <= SEAT_REACH) bypassed ??= { doc, shift, bypassed: true };
      continue;
    }
    return { doc, shift, bypassed: false };
  }
  return bypassed;
}

/** The board a part put down with its middle at `centre` (mm) goes onto: under its middle, under all its legs, or just past its edge. */
function boardFor(board: Board, centre: Point, legs: readonly Point[], kind: 'holes' | 'pcb'): CircuitBoardDoc | undefined {
  // The last drawn, if two overlap.
  const boards = [...layoutOf(board).boards].reverse().filter((one) => (kind === 'pcb' ? one.kind === 'pcb' : hasHoles(one.kind)));
  const near = (one: CircuitBoardDoc) => isOver({ x: one.x - EDGE_REACH, y: one.y - EDGE_REACH, width: one.width + 2 * EDGE_REACH, height: one.height + 2 * EDGE_REACH }, centre);
  return boards.find((one) => isOver(one, centre)) ?? boards.find((one) => legs.every((leg) => isOver(one, leg))) ?? boards.find(near);
}

/**
 * A part moved over a board with holes: where it goes, as a part on a real one does, a hole at a time. Its legs line
 * up with the holes under them (the most legs in holes, then the least way to move): a leg that comes down over the
 * channel, or off the edge, isn't in a hole, and isn't joined to anything (the board's checks say so).
 */
function align(board: Board, footprint: Footprint, centre: Point, rotation: Rotation): { readonly doc: CircuitBoardDoc; readonly shift: Point } | undefined {
  const legs = Object.values(legsAt(footprint, centre, rotation));
  const doc = boardFor(board, centre, legs, 'holes');
  if (!doc) return undefined;
  const holes = holesOn(doc);
  let best: { readonly shift: Point; readonly legsIn: number; readonly far: number } | undefined;
  for (const leg of legs) {
    for (const hole of holes) {
      const far = Math.hypot(hole.at.x - leg.x, hole.at.y - leg.y);
      if (far > ALIGN_REACH) continue;
      const shift = { x: hole.at.x - leg.x, y: hole.at.y - leg.y };
      const legsIn = legs.filter((one) => holeUnder(doc, { x: one.x + shift.x, y: one.y + shift.y }) !== undefined).length;
      if (!best || legsIn > best.legsIn || (legsIn === best.legsIn && far < best.far)) best = { shift, legsIn, far };
    }
  }
  return { doc, shift: best?.shift ?? { x: 0, y: 0 } };
}

/** How far off the line its legs are on a hole may be and still take a bent leg, mm. */
const ON_LINE = 0.3;

/**
 * An axial part dragged over a board, its legs bending to fit: each leg into the hole nearest where it would be as it
 * comes (four holes apart), both on the line the part lies along, as near or far apart as its leads bend (BEND). So
 * one goes into a rail and the other into a row, say, where they aren't a whole number of holes apart. Undefined if
 * no two holes on that line take them.
 */
function alignBent(board: Board, footprint: Footprint, centre: Point, rotation: Rotation, bend: { readonly min: number; readonly max: number }): { readonly doc: CircuitBoardDoc; readonly middle: Point; readonly span: number } | undefined {
  const legs = Object.values(legsAt(footprint, centre, rotation));
  const [a, b] = legs;
  if (legs.length !== 2) return undefined;
  const doc = boardFor(board, centre, legs, 'holes');
  if (!doc) return undefined;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const holes = holesOn(doc);
  const near = (leg: Point) => holes.filter((hole) => Math.hypot(hole.at.x - leg.x, hole.at.y - leg.y) <= ALIGN_REACH);
  let best: { readonly middle: Point; readonly span: number; readonly far: number } | undefined;
  for (const ha of near(a)) {
    for (const hb of near(b)) {
      const apart = { x: hb.at.x - ha.at.x, y: hb.at.y - ha.at.y };
      const span = apart.x * along.x + apart.y * along.y;
      const off = Math.abs(apart.x * along.y - apart.y * along.x);
      if (off > ON_LINE || span < bend.min || span > bend.max) continue;
      const far = Math.hypot(ha.at.x - a.x, ha.at.y - a.y) + Math.hypot(hb.at.x - b.x, hb.at.y - b.y);
      if (!best || far < best.far) best = { middle: { x: (ha.at.x + hb.at.x) / 2, y: (ha.at.y + hb.at.y) / 2 }, span, far };
    }
  }
  return best && { doc, middle: best.middle, span: best.span };
}

/** A PCB's grid for its parts' pads, mm: 0.05 in, half the hole spacing. */
export const PCB_GRID = PITCH / 2;

/** Its legs' pads on a PCB under them all, the first on the PCB's grid (from its corner): the shift that puts them there. */
function fitPcb(board: Board, footprint: Footprint, centre: Point, rotation: Rotation): { readonly doc: CircuitBoardDoc; readonly shift: Point } | undefined {
  const legs = Object.values(legsAt(footprint, centre, rotation));
  const first = legs.at(0);
  const doc = [...layoutOf(board).boards].reverse().find((one) => one.kind === 'pcb' && legs.every((leg) => isOver(one, leg)));
  if (!doc || !first) return undefined;
  const onGrid = (value: number, origin: number) => origin + Math.round((value - origin) / PCB_GRID) * PCB_GRID;
  const shift = { x: onGrid(first.x, doc.x) - first.x, y: onGrid(first.y, doc.y) - first.y };
  return legs.every((leg) => isOver(doc, { x: leg.x + shift.x, y: leg.y + shift.y })) ? { doc, shift } : undefined;
}

/**
 * Where a part sits if it's put down with its middle at `wanted` (board units): on the board under it.
 *
 * Moved (or turned) over a board, it goes where it's put, a hole at a time, turned as it is, each leg into the hole
 * under it (align): what's put there by hand stays there, a leg that's not in a hole simply not joined to anything.
 * A `fresh` one, just taken from the parts box, is put in as you'd put one in: into the nearest free holes that take
 * all its legs, turned a quarter if that fits it (a chip to straddle a breadboard's channel), and where it joins
 * something rather than nothing (an LED upright in one column of five). Undefined off any board.
 */
export function seatFor(board: Board, part: PlacedPart, wanted: Point, fresh = false, bend = false): Seat | undefined {
  // As it comes (new, or dragged: its legs bend afresh each time), or as its legs are bent now (turned, nudged).
  const footprint = fresh || bend ? footprintOf(part.kind, part.props) : footprintOfPart(part);
  if (!footprint) return undefined;
  const centre = { x: wanted.x * MM_PER_UNIT, y: wanted.y * MM_PER_UNIT };
  // A part whose pins are pads on the board's surface goes on a PCB, or nowhere: no hole takes it.
  if (footprint.pcbOnly) {
    const pcb = fitPcb(board, footprint, centre, part.rotation);
    return pcb && { at: { x: (centre.x + pcb.shift.x) * UNITS_PER_MM, y: (centre.y + pcb.shift.y) * UNITS_PER_MM }, onBoard: pcb.doc.id, rotation: part.rotation };
  }
  // Each way it can be turned that fits, and how far it would go: turned as it is, unless a quarter turn fits it more
  // than a hole nearer.
  const options: { readonly seat: Seat; readonly far: number; readonly bypassed: boolean }[] = [];
  for (const rotation of fresh ? [part.rotation, ((part.rotation + 90) % 360) as Rotation] : [part.rotation]) {
    const found = fresh ? fit(board, footprint, centre, rotation, part.id, true) : undefined;
    if (!found) {
      // On a PCB there are no holes till its parts make them: its pads go on the 0.05 in grid.
      const pcb = fitPcb(board, footprint, centre, rotation);
      if (pcb) return { at: { x: (centre.x + pcb.shift.x) * UNITS_PER_MM, y: (centre.y + pcb.shift.y) * UNITS_PER_MM }, onBoard: pcb.doc.id, rotation };
      continue;
    }
    const at = { x: centre.x + found.shift.x, y: centre.y + found.shift.y };
    const far = Math.hypot(found.shift.x, found.shift.y) + (rotation === part.rotation ? 0 : PITCH);
    options.push({ seat: { at: { x: at.x * UNITS_PER_MM, y: at.y * UNITS_PER_MM }, onBoard: found.doc.id, rotation }, far, bypassed: found.bypassed });
  }
  const best = (list: typeof options) => [...list].sort((a, b) => a.far - b.far).at(0)?.seat;
  const chosen = best(options.filter((one) => !one.bypassed)) ?? best(options);
  if (chosen) return chosen;
  // Dragged (or new, fitting nowhere near), an axial part's legs bend to go into the holes under them.
  const bends = BEND[part.kind];
  if ((bend || fresh) && bends) {
    const bent = alignBent(board, footprint, centre, part.rotation, bends);
    if (bent) {
      // Exactly as far apart as the holes (the 3D model rounds it, for its own sake).
      const span = Math.abs(bent.span - LEAD_SPACING) < 0.01 ? undefined : bent.span;
      return { at: { x: bent.middle.x * UNITS_PER_MM, y: bent.middle.y * UNITS_PER_MM }, onBoard: bent.doc.id, rotation: part.rotation, ...(span === undefined ? {} : { span }) };
    }
  }
  // Moved by hand (or new, but fitting nowhere near): where it's put, a hole at a time, its legs as they are.
  const lined = align(board, footprint, centre, part.rotation);
  const span = fresh || bend ? undefined : part.span;
  if (lined) return { at: { x: (centre.x + lined.shift.x) * UNITS_PER_MM, y: (centre.y + lined.shift.y) * UNITS_PER_MM }, onBoard: lined.doc.id, rotation: part.rotation, ...(span === undefined ? {} : { span }) };
  return undefined;
}

/** The legs of a part on a board with holes that aren't in one: over the channel, or off the edge. */
export function legsOutOfHoles(board: Board, part: PlacedPart): string[] {
  const doc = part.onBoard === undefined ? undefined : layoutOf(board).boards.find((one) => one.id === part.onBoard);
  if (!doc || doc.kind === 'pcb' || part.kind === 'hole') return [];
  return CATALOG[part.kind].pins
    .filter((pin) => {
      const at = pinAt(part, pin.id);
      return holeUnder(doc, { x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT }) === undefined;
    })
    .map((pin) => pin.id);
}

/** A part as it would be put down with its middle at `wanted`: on a board if it fits one there, else off on the grid. */
export function settled(board: Board, part: PlacedPart, wanted: Point, offBoard: Point, fresh = false, bend = false): PlacedPart {
  const seat = seatFor(board, part, wanted, fresh, bend);
  if (seat) return { ...part, x: seat.at.x, y: seat.at.y, rotation: seat.rotation, onBoard: seat.onBoard, span: seat.span };
  return { ...offBoardOf(part), x: snap(offBoard.x), y: snap(offBoard.y) };
}

/** The board with these parts put down where they are now: each on a board if it fits, else off it on the grid. */
export function settleParts(board: Board, ids: readonly string[]): Board {
  const parts = board.parts.map((part) => {
    if (!ids.includes(part.id) || !footprintOf(part.kind, part.props)) return part;
    const next = settled(board, part, part, part);
    // Where it is already, give or take a hair of arithmetic: the same part, not a change.
    const same = (a: number | undefined, b: number | undefined) => a === b || (a !== undefined && b !== undefined && Math.abs(a - b) < 1e-6);
    return same(next.x, part.x) && same(next.y, part.y) && next.onBoard === part.onBoard && next.rotation === part.rotation && same(next.span, part.span) ? part : next;
  });
  return parts.some((part, i) => part !== board.parts[i]) ? { ...board, parts } : board;
}

/**
 * The board with one part put down with its middle at `wanted`: on a board if it fits there, else where it is.
 * `fresh`, it's just been taken from the parts box: it may be turned to fit (seatFor). `bend`, it's been dragged
 * there: an axial part's legs bend to the holes under them.
 */
export function placeWhere(board: Board, id: string, wanted: Point, fresh = false, bend = false): Board {
  const part = board.parts.find((one) => one.id === id);
  if (!part || !footprintOf(part.kind, part.props)) return board;
  const next = settled(board, part, wanted, part, fresh, bend);
  return { ...board, parts: board.parts.map((one) => (one.id === id ? next : one)) };
}

/**
 * Parts dragged: each that goes into a board is put down where the pointer took it (`raw`, board units), on a board
 * if it fits one there; the rest move by `grid`, whole grid steps, as ever.
 */
export function moveOnto(board: Board, ids: readonly string[], grid: Point, raw: Point): Board {
  let next = moveParts(board, ids, grid.x, grid.y);
  for (const id of ids) {
    const was = board.parts.find((one) => one.id === id);
    if (!was || !footprintOf(was.kind, was.props)) continue;
    // Dragged: its legs bend to the holes under them.
    next = placeWhere(next, id, { x: was.x + raw.x, y: was.y + raw.y }, false, true);
  }
  return next;
}
