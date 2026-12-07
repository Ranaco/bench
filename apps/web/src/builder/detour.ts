import type { Box } from '../components/useCamera';
import type { Point } from '../geometry';
import { isPoint, netsOf, type Board, type PlacedPart, type WireDoc } from './board';
import { CATALOG, GRID, pinAt } from './catalog';
import { labelSpot, partBox, pinFacing, routeBetween, simplify, wireEnds, wireRoute } from './route';

/**
 * Wires that go round parts. `routeBetween` draws a wire with one turn, or two: it knows nothing of what's in the way,
 * so on a crowded board it can run a wire straight through a part, or along a row of another part's pins. Here every
 * wire's usual route is checked against the parts on the board; one that hits something is found a way round, on the
 * grid, with as few turns as it can. A wire whose usual route is clear keeps it exactly, and so does one you've bent
 * by hand. If there's no clear way at all (a pin walled in), the usual route stands: a wire is always drawn.
 *
 * It's built for big boards, and for a board that changes a little at a time (a part being dragged gives a new one
 * with every move of the pointer):
 *
 * - What's in the way is set out once and kept in step with the board (`Obstacles`), so asking about a point costs
 *   the same on a board of any size.
 * - Each wire's route is kept with what it was worked out from: the squares of the board it looked at. The next
 *   board works out again only the wires that looked where something has changed (a part, or the route of a wire
 *   before it). The rest are known to come out the same, so the routes are always exactly what they'd be worked out
 *   from nothing: the same board is always drawn the same way, whatever was on the table before.
 * - Looking for a way round is the slow part, and the page can ask for only so many milliseconds of it at a time
 *   (`boardRoutesWithin`). A wire whose turn doesn't come is drawn as it was, or its usual way, for now, and the
 *   next asking carries on: a few frames after the board stops changing, every wire is where it belongs.
 */

type Parts = Pick<Board, 'parts' | 'wires'>;

/**
 * A point as one number, for sets and maps: quicker than a string of it. Points are whole drawing units, well
 * within a million either side of the middle.
 */
const SPAN = 2 ** 21;
const at = (x: number, y: number) => (x + SPAN / 2) * SPAN + (y + SPAN / 2);
const atPoint = (p: Point) => at(p.x, p.y);

/** The board is looked at in squares this many drawing units a side: what's changed is known square by square. */
const SQUARE = 8 * GRID;
const square = (x: number, y: number) => at(Math.floor(x / SQUARE), Math.floor(y / SQUARE));

/** Room for a part's label, two short lines of it, from where it's anchored: its size isn't measured, only allowed for. */
const LABEL = { wide: 90, high: 40 };

function labelBox(part: PlacedPart): Box {
  const spot = labelSpot(part);
  const x = spot.anchor === 'start' ? spot.at.x : spot.anchor === 'end' ? spot.at.x - LABEL.wide : spot.at.x - LABEL.wide / 2;
  const y = spot.stack === 'up' ? spot.at.y - LABEL.high : spot.stack === 'down' ? spot.at.y : spot.at.y - LABEL.high / 2;
  return { x, y, width: LABEL.wide, height: LABEL.high };
}

/** Whether a point is inside a box, by more than `inset` (negative: within that much of it). */
const inside = (box: Box, x: number, y: number, inset: number) =>
  x > box.x + inset && x < box.x + box.width - inset && y > box.y + inset && y < box.y + box.height - inset;

/** The grid points inside a box by more than `inset`. */
function gridPointsIn(box: Box, inset: number): Point[] {
  const points: Point[] = [];
  for (let x = Math.ceil((box.x + inset) / GRID) * GRID; x < box.x + box.width - inset; x += GRID) {
    for (let y = Math.ceil((box.y + inset) / GRID) * GRID; y < box.y + box.height - inset; y += GRID) {
      if (inside(box, x, y, inset)) points.push({ x, y });
    }
  }
  return points;
}

/** How far a detour keeps from a part's box, drawing units: under half a grid step, so the next grid line out is free. */
const CLEAR = GRID / 2 - 1;

/** What one part puts in a wire's way. Worked out once for a part where it stands: a part that's moved is a new one. */
interface PartObstacles {
  readonly box: Box | undefined;
  readonly pins: readonly number[];
  readonly fronts: readonly number[];
  readonly walls: readonly number[];
  readonly labels: readonly number[];
  /** Every square of the board any of those is in. */
  readonly squares: readonly number[];
}

const partObstacles = new WeakMap<PlacedPart, PartObstacles>();

function obstaclesOfPart(part: PlacedPart): PartObstacles {
  const known = partObstacles.get(part);
  if (known) return known;
  const solid = !isPoint(part.kind);
  const box = solid ? partBox(part) : undefined;
  const pins = CATALOG[part.kind].pins.map((pin) => pinAt(part, pin.id));
  const fronts = solid
    ? CATALOG[part.kind].pins.map((pin) => {
        const [from, facing] = [pinAt(part, pin.id), pinFacing(part, pin.id)];
        return { x: from.x + facing.x * GRID, y: from.y + facing.y * GRID };
      })
    : [];
  const walls = box ? gridPointsIn(box, -CLEAR) : [];
  const labels = solid && part.kind !== 'ground' ? gridPointsIn(labelBox(part), 0) : [];
  const squares = new Set([...pins, ...fronts, ...walls, ...labels].map((p) => square(p.x, p.y)));
  if (box) {
    for (let x = Math.floor(box.x / SQUARE); x <= Math.floor((box.x + box.width) / SQUARE); x++) {
      for (let y = Math.floor(box.y / SQUARE); y <= Math.floor((box.y + box.height) / SQUARE); y++) squares.add(at(x, y));
    }
  }
  const made: PartObstacles = { box, pins: pins.map(atPoint), fronts: fronts.map(atPoint), walls: walls.map(atPoint), labels: labels.map(atPoint), squares: [...squares] };
  partObstacles.set(part, made);
  return made;
}

/** How far the parts' boxes reach each way. */
interface Reach {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Counts one more (or one fewer) of something at a point: two parts can put the same thing in the same place. */
function count(counts: Map<number, number>, where: number, by: number): void {
  const now = (counts.get(where) ?? 0) + by;
  if (now > 0) counts.set(where, now);
  else counts.delete(where);
}

/**
 * What wires keep clear of: each part's box (not a tap's: it sits on its wire), and every pin. Kept in step with a
 * board's parts by `sync`, which takes out what the parts that have gone or moved put there and puts in what the
 * new ones do, and counts a change against every square of the board either touches.
 */
export class Obstacles {
  private readonly parts = new Set<PlacedPart>();
  private list: readonly PlacedPart[] = [];
  private readonly pins = new Map<number, number>();
  private readonly fronts = new Map<number, number>();
  private readonly walls = new Map<number, number>();
  private readonly labels = new Map<number, number>();
  private readonly boxes = new Map<number, Box[]>();
  private readonly changed = new Map<number, number>();
  private edges: Reach | undefined;
  private edgesKnown = false;

  /** Whether there's a pin at this point. */
  pin(where: number): boolean {
    return this.pins.has(where);
  }

  /** Whether this is the grid point just out from a pin: where its own wire starts, so others pass a step further out. */
  front(where: number): boolean {
    return this.fronts.has(where);
  }

  /** Whether a detour can't use this grid point: it's in a part's box, or too close beside one. */
  wall(where: number): boolean {
    return this.walls.has(where);
  }

  /** Whether this grid point is roughly under a part's name and value: a detour goes round them when it can. */
  label(where: number): boolean {
    return this.labels.has(where);
  }

  /** Whether a point is inside a part's box, by more than a hair. */
  inBox(x: number, y: number): boolean {
    return this.boxes.get(square(x, y))?.some((box) => inside(box, x, y, 1)) ?? false;
  }

  /** How many times what's in a square of the board has changed. */
  changes(where: number): number {
    return this.changed.get(where) ?? 0;
  }

  /** The furthest any box reaches each way (nothing, with no boxes). */
  get reach(): Reach | undefined {
    if (!this.edgesKnown) {
      let edges: Reach | undefined;
      for (const part of this.parts) {
        const box = obstaclesOfPart(part).box;
        if (!box) continue;
        edges = {
          left: Math.min(edges?.left ?? Infinity, box.x),
          right: Math.max(edges?.right ?? -Infinity, box.x + box.width),
          top: Math.min(edges?.top ?? Infinity, box.y),
          bottom: Math.max(edges?.bottom ?? -Infinity, box.y + box.height),
        };
      }
      this.edges = edges;
      this.edgesKnown = true;
    }
    return this.edges;
  }

  /** Brings it in line with these parts. */
  sync(parts: readonly PlacedPart[]): void {
    if (parts === this.list) return;
    this.list = parts;
    const now = new Set(parts);
    for (const part of this.parts) {
      if (now.has(part)) continue;
      this.parts.delete(part);
      this.put(part, -1);
    }
    for (const part of parts) {
      if (this.parts.has(part)) continue;
      this.parts.add(part);
      this.put(part, 1);
    }
  }

  private put(part: PlacedPart, by: number): void {
    const own = obstaclesOfPart(part);
    for (const where of own.pins) count(this.pins, where, by);
    for (const where of own.fronts) count(this.fronts, where, by);
    for (const where of own.walls) count(this.walls, where, by);
    for (const where of own.labels) count(this.labels, where, by);
    for (const where of own.squares) this.changed.set(where, (this.changed.get(where) ?? 0) + 1);
    const box = own.box;
    if (!box) return;
    this.edgesKnown = false;
    for (let x = Math.floor(box.x / SQUARE); x <= Math.floor((box.x + box.width) / SQUARE); x++) {
      for (let y = Math.floor(box.y / SQUARE); y <= Math.floor((box.y + box.height) / SQUARE); y++) {
        const where = at(x, y);
        const there = this.boxes.get(where);
        if (by > 0) {
          if (there) there.push(box);
          else this.boxes.set(where, [box]);
        } else if (there) {
          there.splice(there.indexOf(box), 1);
          if (there.length === 0) this.boxes.delete(where);
        }
      }
    }
  }
}

/** What's in the way on a board with these parts. */
export function obstaclesOf(parts: readonly PlacedPart[]): Obstacles {
  const obstacles = new Obstacles();
  obstacles.sync(parts);
  return obstacles;
}

/**
 * What a route was worked out from: the squares of the board it asked about, and how far out its search went. A
 * route stands for as long as nothing in those squares has changed.
 */
class Seen {
  readonly squares = new Set<number>();
  private last = NaN;
  /** Whether the search was stopped by the edge of the board… */
  stopped = false;
  /** …and the furthest grid points it asked about, each way. */
  left = Infinity;
  right = -Infinity;
  top = Infinity;
  bottom = -Infinity;

  /** Notes that the point (x, y) was asked about. */
  point(x: number, y: number): void {
    const where = square(x, y);
    if (where === this.last) return;
    this.last = where;
    this.squares.add(where);
  }
}

/**
 * Calls `visit` with each grid step's worth of points along a straight run, its ends included (and its ends alone, if
 * it isn't square to the grid), until one returns true: then so does this.
 */
function someAlongRun(from: Point, to: Point, visit: (x: number, y: number) => boolean): boolean {
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  if (dx !== 0 && dy !== 0) return visit(from.x, from.y) || visit(to.x, to.y);
  const steps = Math.round((Math.abs(to.x - from.x) + Math.abs(to.y - from.y)) / GRID);
  for (let i = 0; i <= steps; i++) if (visit(from.x + dx * i * GRID, from.y + dy * i * GRID)) return true;
  return false;
}

/**
 * Whether a wire's route hits something: runs through the inside of a part's box, or over a pin that isn't one of its
 * own two ends. Its ends are on their own parts' edges, which is where a wire starts.
 */
export function collides(route: readonly Point[], obstacles: Obstacles, seen?: Seen): boolean {
  const [first, last] = [atPoint(route[0]), atPoint(route[route.length - 1])];
  const hits = (x: number, y: number) => {
    const here = at(x, y);
    if (here === first || here === last) return false;
    seen?.point(x, y);
    return obstacles.pin(here) || obstacles.inBox(x, y);
  };
  for (let i = 1; i < route.length; i++) if (someAlongRun(route[i - 1], route[i], hits)) return true;
  return false;
}

/** A straight step of the grid, as one number: its lower end, and whether it goes across or down. */
const stepKey = (x: number, y: number, across: boolean) => at(x, y) * 2 + (across ? 0 : 1);

/** The straight steps of the grid a wire runs along, and the square of the board each is in (its lower end's). */
function stepsOf(route: readonly Point[]): { readonly steps: number[]; readonly squares: number[] } {
  const steps: number[] = [];
  const squares: number[] = [];
  for (let i = 1; i < route.length; i++) {
    let before: Point | undefined;
    someAlongRun(route[i - 1], route[i], (x, y) => {
      if (before) {
        const [lowX, lowY, across] = before.y === y ? [Math.min(before.x, x), y, true] : [before.x, Math.min(before.y, y), false];
        steps.push(stepKey(lowX, lowY, across));
        squares.push(square(lowX, lowY));
      }
      before = { x, y };
      return false;
    });
  }
  return { steps, squares };
}

/** What a turn costs against a step along the grid, and running along another signal's wire: few bends, no doubling up. */
const TURN = 2;
const SHARED = 6;
/** …and each step across a part's label: worth a few steps round, never a wall (a pin can sit right beside one). */
const OVER_LABEL = 4;
/** …and each step along the row just out from a part's pins, where their own wires start. */
const BY_PINS = 3;
/** The most grid points a detour looks at before giving up: a board many times the size of any yet. */
const MOST = 60000;
/** How far past the parts a detour may go, grid steps: room to go round everything, and no further. */
const MARGIN = 3;

/** The four ways along the grid, in the order a detour tries them: right, down, left, up. */
const STEP_X = [1, 0, -1, 0];
const STEP_Y = [0, 1, 0, -1];

/** One end of a wire, for a detour: its pin, which way a wire leaves it, and whether it steps out first (not from a tap). */
export interface DetourEnd {
  readonly at: Point;
  readonly facing: Point | undefined;
}

/** Where a detour starts and ends on the grid: a step out from each pin, the way it faces. */
const steppedOut = (end: DetourEnd): Point => (end.facing ? { x: end.at.x + end.facing.x * GRID, y: end.at.y + end.facing.y * GRID } : end.at);

/** The grid points a detour between two places may use: out to MARGIN steps past the parts, and past its own ends. */
function roomFor(reach: Reach | undefined, start: Point, goal: Point): Reach {
  return {
    left: Math.floor(Math.min(reach?.left ?? Infinity, start.x, goal.x) / GRID - MARGIN) * GRID,
    top: Math.floor(Math.min(reach?.top ?? Infinity, start.y, goal.y) / GRID - MARGIN) * GRID,
    right: Math.ceil(Math.max(reach?.right ?? -Infinity, start.x, goal.x) / GRID + MARGIN) * GRID,
    bottom: Math.ceil(Math.max(reach?.bottom ?? -Infinity, start.y, goal.y) / GRID + MARGIN) * GRID,
  };
}

/** A place a detour has reached: the grid point, the way it came in, what it's cost so far, and where from. */
interface Reached {
  readonly x: number;
  readonly y: number;
  readonly direction: number;
  readonly cost: number;
  /** The cost, and the least the rest of the way can: what the heap is sorted by. */
  readonly rank: number;
  readonly from: Reached | undefined;
}

/**
 * A clear way from one end to the other along the grid, by the cheapest of steps, turns and shared runs (A*), or
 * undefined if there's none. `taken` holds the grid steps other wires run along, and whose signal each is.
 */
function wayRound(a: DetourEnd, b: DetourEnd, obstacles: Obstacles, taken: ReadonlyMap<number, string>, own: ReadonlySet<string>, seen?: Seen): Point[] | undefined {
  const [start, goal] = [steppedOut(a), steppedOut(b)];
  if ([start, goal].some((p) => p.x % GRID !== 0 || p.y % GRID !== 0)) return undefined;
  const [endA, endB] = [atPoint(a.at), atPoint(b.at)];
  const blocked = (here: number) => (obstacles.pin(here) && here !== endA && here !== endB) || obstacles.wall(here);
  seen?.point(start.x, start.y);
  seen?.point(goal.x, goal.y);
  if (blocked(atPoint(start)) || blocked(atPoint(goal))) return undefined;
  const room = roomFor(obstacles.reach, start, goal);

  const facingIndex = (facing: Point | undefined) => (facing ? STEP_X.findIndex((x, i) => x === facing.x && STEP_Y[i] === facing.y) : -1);
  const leaving = facingIndex(a.facing);
  // Into B against the way it faces: the last step of the wire, from `goal` onto the pin.
  const arriving = b.facing ? facingIndex({ x: -b.facing.x, y: -b.facing.y }) : -1;
  // A place and the way into it, as one number (the way in is −1 at the start, with no way in yet).
  const key = (here: number, direction: number) => here * 8 + direction + 1;
  const guess = (x: number, y: number) => (Math.abs(goal.x - x) + Math.abs(goal.y - y)) / GRID;

  // The places still to look from, cheapest first, counting the way still to go: a heap.
  const open: Reached[] = [];
  const push = (entry: Reached) => {
    let i = open.push(entry) - 1;
    for (let up = (i - 1) >> 1; i > 0 && open[up].rank > entry.rank; i = up, up = (i - 1) >> 1) open[i] = open[up];
    open[i] = entry;
  };
  const pop = (): Reached | undefined => {
    const top = open.at(0);
    const last = open.pop();
    if (!top || !last || open.length === 0) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= open.length) break;
      if (child + 1 < open.length && open[child + 1].rank < open[child].rank) child += 1;
      if (open[child].rank >= last.rank) break;
      open[i] = open[child];
      i = child;
    }
    open[i] = last;
    return top;
  };
  push({ x: start.x, y: start.y, direction: leaving, cost: 0, rank: guess(start.x, start.y), from: undefined });
  const best = new Map<number, number>([[key(atPoint(start), leaving), 0]]);
  for (let looked = 0; looked < MOST; looked++) {
    const node = pop();
    if (!node) break;
    if (node.x === goal.x && node.y === goal.y) {
      const points: Point[] = [];
      for (let n: Reached | undefined = node; n; n = n.from) points.unshift({ x: n.x, y: n.y });
      return simplify([a.at, ...points, b.at]);
    }
    if ((best.get(key(at(node.x, node.y), node.direction)) ?? Infinity) < node.cost) continue;
    for (let direction = 0; direction < 4; direction++) {
      // Never straight back the way it came.
      if (node.direction >= 0 && (direction + 2) % 4 === node.direction) continue;
      const x = node.x + STEP_X[direction] * GRID;
      const y = node.y + STEP_Y[direction] * GRID;
      if (x < room.left || x > room.right || y < room.top || y > room.bottom) {
        if (seen) seen.stopped = true;
        continue;
      }
      if (seen) {
        seen.point(x, y);
        if (x < seen.left) seen.left = x;
        if (x > seen.right) seen.right = x;
        if (y < seen.top) seen.top = y;
        if (y > seen.bottom) seen.bottom = y;
      }
      const here = at(x, y);
      if (blocked(here)) continue;
      const other = taken.get(STEP_X[direction] !== 0 ? stepKey(Math.min(x, node.x), y, true) : stepKey(x, Math.min(y, node.y), false));
      const atGoal = x === goal.x && y === goal.y;
      const cost =
        node.cost +
        1 +
        (node.direction >= 0 && direction !== node.direction ? TURN : 0) +
        (other !== undefined && !own.has(other) ? SHARED : 0) +
        (obstacles.label(here) ? OVER_LABEL : 0) +
        (!atGoal && obstacles.front(here) ? BY_PINS : 0) +
        (atGoal && arriving >= 0 && direction !== arriving ? TURN : 0);
      const k = key(here, direction);
      if (cost >= (best.get(k) ?? Infinity)) continue;
      best.set(k, cost);
      push({ x, y, direction, cost, rank: cost + guess(x, y), from: node });
    }
  }
  return undefined;
}

/** A wire's route, kept with everything it was worked out from. */
interface Planned {
  readonly wire: WireDoc;
  readonly a: PlacedPart;
  readonly b: PlacedPart;
  /** The signals its two ends are on, and the first as a number. */
  readonly nets: string;
  readonly net: string;
  readonly usual: Point[];
  readonly route: Point[];
  /** The squares of the board it asked about, and how many times each had changed by then. */
  readonly squares: readonly number[];
  readonly changes: readonly number[];
  /**
   * For one that went looking for a way round: the steps of the wires before it in each of those squares, as two
   * running sums (see `Router.before`), and how its search stood against the edge of the board.
   */
  readonly searched: { readonly sums: readonly number[]; readonly seen: Seen; readonly room: Reach; readonly start: Point; readonly goal: Point } | undefined;
  /** The grid steps it runs along… */
  readonly steps: readonly number[];
  /** …and what they add to each square's running sums: (square, first sum, second sum), one after another. */
  readonly marks: readonly number[];
  /** True for a route that's only standing in: it needed a way round, and there wasn't the time to look for one. */
  readonly waiting: boolean;
}

/**
 * Whether two parts are the same as far as a wire can tell: the same kind in the same place, turned the same way (and,
 * for a tap, lying along its wire the same way). A part whose value has been changed, or that's being held where it
 * was, is still the same part to a wire.
 */
const sameToWires = (a: PlacedPart, b: PlacedPart) =>
  a === b || (a.kind === b.kind && a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.props.axis === b.props.axis);

/** A signal's name as a number, the same one every time. */
const netNumbers = new Map<string, number>();
function netNumber(net: string): number {
  let number = netNumbers.get(net);
  if (number === undefined) {
    number = netNumbers.size + 1;
    netNumbers.set(net, number);
  }
  return number;
}

const nets = new WeakMap<readonly WireDoc[], (ref: WireDoc['a']) => string>();

/**
 * Works out every wire's route on a board, and remembers them for the next board it's given (see the top of this
 * file). A new one starts from nothing.
 */
export class Router {
  private readonly obstacles = new Obstacles();
  /** Each part as it was first seen where it stands, by id: the one its obstacles and its wires' routes are kept by. */
  private known = new Map<string, PlacedPart>();
  private planned = new Map<string, Planned>();
  /** The plans of the board last worked on, in the board's order. */
  private plans: Planned[] = [];
  private board: Parts | undefined;
  private routes: ReadonlyMap<string, Point[]> = new Map();
  /** False while some wire is still waiting for its way round to be looked for. */
  private settled = true;
  /** The grid steps wires run along, and whose signal each is: those of the first `takenUpTo` plans. */
  private readonly taken = new Map<number, string>();
  private takenUpTo = 0;
  /**
   * For each square of the board, the steps in it of every wire so far in this pass, as two running sums (two, so
   * that different steps can't be taken for the same by chance). They depend on the order: a wire's route can only
   * depend on the wires before it, and its sums are those of the wires before it.
   */
  private readonly before = [new Map<number, number>(), new Map<number, number>()];
  /** How many detours it has looked for since it was made: for tests and timings. */
  searches = 0;

  /** Every wire's route on the board, by wire id. */
  route(board: Parts): ReadonlyMap<string, Point[]> {
    this.work(board, Infinity);
    return this.routes;
  }

  /**
   * The same, giving no more than `milliseconds` to looking for ways round (though always time for one). `settled`
   * is false when that wasn't enough: some wires are standing in for now, and asking again carries on.
   */
  routeWithin(board: Parts, milliseconds: number): { readonly routes: ReadonlyMap<string, Point[]>; readonly settled: boolean } {
    this.work(board, milliseconds);
    return { routes: this.routes, settled: this.settled };
  }

  /** The route a wire being drawn on the board would take (see draftRoute). */
  draft(board: Parts, a: DetourEnd, b: DetourEnd, joining: readonly string[]): Point[] {
    this.work(board, Infinity);
    const usual = routeBetween(a.at, a.facing, b.at, b.facing, { a: a.facing ? GRID : 0, b: b.facing ? GRID : 0 });
    if (!collides(usual, this.obstacles)) return usual;
    this.takeUpTo(this.plans.length);
    return wayRound(a, b, this.obstacles, this.taken, new Set(joining)) ?? usual;
  }

  private work(board: Parts, milliseconds: number): void {
    if (this.settled && this.board?.parts === board.parts && this.board.wires === board.wires) return;
    this.board = board;
    this.settled = true;
    const until = milliseconds === Infinity ? Infinity : performance.now() + milliseconds;
    const searchesBefore = this.searches;
    const parts = new Map<string, PlacedPart>();
    for (const part of board.parts) {
      const was = this.known.get(part.id);
      parts.set(part.id, was && sameToWires(was, part) ? was : part);
    }
    this.known = parts;
    this.obstacles.sync([...parts.values()]);
    let net = nets.get(board.wires);
    if (!net) {
      net = netsOf(board);
      nets.set(board.wires, net);
    }
    const [first, second] = this.before;
    first.clear();
    second.clear();
    this.taken.clear();
    this.takenUpTo = 0;
    this.plans = [];
    const planned = new Map<string, Planned>();
    const routes = new Map<string, Point[]>();
    for (const wire of board.wires) {
      const a = parts.get(wire.a.part);
      const b = parts.get(wire.b.part);
      if (!a || !b) continue;
      const [netA, netB] = [net(wire.a), net(wire.b)];
      const names = `${netA} ${netB}`;
      const old = this.planned.get(wire.id);
      const same = old?.wire === wire && old.a === a && old.b === b;
      // Out of time once it has looked for one way round, and the clock says so.
      const hurried = this.searches > searchesBefore && performance.now() >= until;
      const plan = same && old.nets === names && this.holds(old) ? old : this.plan(wire, parts, a, b, netA, netB, same ? old : undefined, hurried);
      if (!plan) continue;
      if (plan.waiting) this.settled = false;
      this.plans.push(plan);
      planned.set(wire.id, plan);
      routes.set(wire.id, plan.route);
      for (let i = 0; i < plan.marks.length; i += 3) {
        const where = plan.marks[i];
        first.set(where, (Math.imul(first.get(where) ?? 0, 31) + plan.marks[i + 1]) | 0);
        second.set(where, (Math.imul(second.get(where) ?? 0, 0x9e3779b1) ^ plan.marks[i + 2]) | 0);
      }
    }
    this.planned = planned;
    this.routes = routes;
  }

  /** Whether a route would come out the same again: nothing it was worked out from has changed. */
  private holds(plan: Planned): boolean {
    if (plan.waiting) return false;
    const { squares, changes, searched } = plan;
    for (let i = 0; i < squares.length; i++) if (this.obstacles.changes(squares[i]) !== changes[i]) return false;
    if (!searched) return true;
    const [first, second] = this.before;
    for (let i = 0; i < squares.length; i++) {
      if ((first.get(squares[i]) ?? 0) !== searched.sums[2 * i] || (second.get(squares[i]) ?? 0) !== searched.sums[2 * i + 1]) return false;
    }
    // The edge of the board: if the search was stopped by it, it has to be where it was; if not, it only has to
    // be no nearer than the search went.
    const room = roomFor(this.obstacles.reach, searched.start, searched.goal);
    const was = searched.room;
    if (searched.seen.stopped) return room.left === was.left && room.right === was.right && room.top === was.top && room.bottom === was.bottom;
    return room.left <= searched.seen.left && room.right >= searched.seen.right && room.top <= searched.seen.top && room.bottom >= searched.seen.bottom;
  }

  /**
   * Works a wire's route out: its usual one, or, where that hits something, a way round. `old` is its last plan, if
   * its ends haven't moved since. `hurried` says there's no time to look for a way round now: a wire that needs one
   * keeps the route it had (or its usual one) and waits.
   */
  private plan(wire: WireDoc, parts: ReadonlyMap<string, PlacedPart>, a: PlacedPart, b: PlacedPart, netA: string, netB: string, old: Planned | undefined, hurried: boolean): Planned | undefined {
    const usual = old ? old.usual : wireRoute(parts, wire);
    if (!usual) return undefined;
    const seen = new Seen();
    let route = usual;
    let searched: Planned['searched'];
    let waiting = false;
    // Bent by hand, or looped round its own part: left as it is. Otherwise, round whatever its usual route hits.
    if (!wire.bends && wire.a.part !== wire.b.part && collides(usual, this.obstacles, seen)) {
      // Out of each end the way its pin really faces: the usual route may have doubled back over the pin.
      const ends = wireEnds(parts, wire);
      if (ends && hurried) {
        waiting = true;
        route = old?.route ?? usual;
      } else if (ends) {
        this.takeUpTo(this.plans.length);
        this.searches += 1;
        route = wayRound(ends[0], ends[1], this.obstacles, this.taken, new Set([netA, netB]), seen) ?? usual;
        const [start, goal] = [steppedOut(ends[0]), steppedOut(ends[1])];
        searched = { sums: [], seen, room: roomFor(this.obstacles.reach, start, goal), start, goal };
      }
    }
    const squares = [...seen.squares];
    if (searched) {
      const sums = searched.sums as number[];
      for (const where of squares) sums.push(this.before[0].get(where) ?? 0, this.before[1].get(where) ?? 0);
    }
    // What its own steps add to each square's sums, for the wires after it.
    const stepped = stepsOf(route);
    const number = netNumber(netA);
    const adds = new Map<number, [number, number]>();
    for (const [i, step] of stepped.steps.entries()) {
      const where = stepped.squares[i];
      const sums = adds.get(where) ?? [number, number];
      // A step's number is bigger than 32 bits hold: both halves of it go in.
      const [low, high] = [step % 2 ** 32 | 0, Math.floor(step / 2 ** 32) | 0];
      sums[0] = (Math.imul(sums[0], 0x01000193) ^ low ^ Math.imul(high, 0x85ebca6b)) | 0;
      sums[1] = (Math.imul(sums[1] ^ low, 0xc2b2ae35) + high) | 0;
      adds.set(where, sums);
    }
    return {
      wire,
      a,
      b,
      nets: `${netA} ${netB}`,
      net: netA,
      usual,
      route,
      squares,
      changes: squares.map((where) => this.obstacles.changes(where)),
      searched,
      steps: stepped.steps,
      marks: [...adds].flatMap(([where, sums]) => [where, ...sums]),
      waiting,
    };
  }

  /** Makes `taken` the steps of the first `count` plans, in order (a later wire's signal is the one on a shared step). */
  private takeUpTo(count: number): void {
    for (; this.takenUpTo < count; this.takenUpTo++) {
      const plan = this.plans[this.takenUpTo];
      for (const step of plan.steps) this.taken.set(step, plan.net);
    }
  }
}

const router = new Router();

/** Every wire's route on the 2D board, by wire id: its usual one where that's clear, else a way round the parts. */
export function boardRoutes(board: Parts): ReadonlyMap<string, Point[]> {
  return router.route(board);
}

/**
 * The same for a page that has a frame to draw: no more than `milliseconds` go on looking for ways round. While
 * `settled` is false some wires are standing in (as they were, or straight across), and it wants asking again.
 */
export function boardRoutesWithin(board: Parts, milliseconds: number): { readonly routes: ReadonlyMap<string, Point[]>; readonly settled: boolean } {
  return router.routeWithin(board, milliseconds);
}

/**
 * The route a wire being drawn would take between two ends, as it will be once it's let go: the usual one if that's
 * clear, else a way round the parts and clear of the wires already there. `joining` names the signals it's about to
 * join (its two ends'): it may run along their wires, as it will be able to once it's one of them.
 */
export function draftRoute(board: Parts, a: DetourEnd, b: DetourEnd, joining: readonly string[] = []): Point[] {
  return router.draft(board, a, b, joining);
}
