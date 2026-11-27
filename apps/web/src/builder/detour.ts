import type { Box } from '../components/useCamera';
import type { Point } from '../geometry';
import { netsOf, type Board, type PlacedPart } from './board';
import { CATALOG, GRID, pinAt } from './catalog';
import { labelSpot, partBox, pinFacing, routeBetween, simplify, wireEnds, wireRoute } from './route';

/**
 * Wires that go round parts. `routeBetween` draws a wire with one turn, or two: it knows nothing of what's in the way,
 * so on a crowded board it can run a wire straight through a part, or along a row of another part's pins. Here every
 * wire's usual route is checked against the parts on the board; one that hits something is found a way round, on the
 * grid, with as few turns as it can. A wire whose usual route is clear keeps it exactly, and so does one you've bent
 * by hand. If there's no clear way at all (a pin walled in), the usual route stands: a wire is always drawn.
 */

type Parts = Pick<Board, 'parts' | 'wires'>;

/** What wires keep clear of: each part's box (not a tap's: it sits on its wire), and every pin. */
export interface Obstacles {
  readonly boxes: readonly Box[];
  /** Every pin on the board, as "x,y". */
  readonly pins: ReadonlySet<string>;
  /** Roughly where each part's name and value are written: a detour goes round them when it can. */
  readonly labels: readonly Box[];
  /** The grid point just out from every pin, as "x,y": where its own wire starts, so others pass a step further out. */
  readonly fronts: ReadonlySet<string>;
}

const at = (p: Point) => `${String(p.x)},${String(p.y)}`;

export function obstaclesOf(parts: readonly PlacedPart[]): Obstacles {
  const boxes = parts.filter((p) => p.kind !== 'junction').map(partBox);
  const pins = new Set(parts.flatMap((p) => CATALOG[p.kind].pins.map((pin) => at(pinAt(p, pin.id)))));
  const fronts = new Set(
    parts
      .filter((p) => p.kind !== 'junction')
      .flatMap((p) =>
        CATALOG[p.kind].pins.map((pin) => {
          const [from, facing] = [pinAt(p, pin.id), pinFacing(p, pin.id)];
          return at({ x: from.x + facing.x * GRID, y: from.y + facing.y * GRID });
        }),
      ),
  );
  return { boxes, pins, fronts, labels: parts.filter((p) => p.kind !== 'junction' && p.kind !== 'ground').map(labelBox) };
}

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

/** The grid points along a straight run, its ends included (and its ends alone, if it isn't square to the grid). */
function alongRun(from: Point, to: Point): Point[] {
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  if (dx !== 0 && dy !== 0) return [from, to];
  const steps = Math.round((Math.abs(to.x - from.x) + Math.abs(to.y - from.y)) / GRID);
  return Array.from({ length: steps + 1 }, (_, i) => ({ x: from.x + dx * i * GRID, y: from.y + dy * i * GRID }));
}

/**
 * Whether a wire's route hits something: runs through the inside of a part's box, or over a pin that isn't one of its
 * own two ends. Its ends are on their own parts' edges, which is where a wire starts.
 */
export function collides(route: readonly Point[], obstacles: Obstacles): boolean {
  const ends = new Set([at(route[0]), at(route[route.length - 1])]);
  for (let i = 1; i < route.length; i++) {
    for (const point of alongRun(route[i - 1], route[i])) {
      if (ends.has(at(point))) continue;
      if (obstacles.pins.has(at(point))) return true;
      if (obstacles.boxes.some((box) => inside(box, point.x, point.y, 1))) return true;
    }
  }
  return false;
}

/** The straight steps of the grid a wire runs along, each named by its lower end and which way it goes. */
function stepsOf(route: readonly Point[]): string[] {
  const steps: string[] = [];
  for (let i = 1; i < route.length; i++) {
    const points = alongRun(route[i - 1], route[i]);
    for (let k = 1; k < points.length; k++) {
      const [p, q] = [points[k - 1], points[k]];
      steps.push(p.y === q.y ? `${String(Math.min(p.x, q.x))},${String(p.y)},h` : `${String(p.x)},${String(Math.min(p.y, q.y))},v`);
    }
  }
  return steps;
}

/** How far a detour keeps from a part's box, drawing units: under half a grid step, so the next grid line out is free. */
const CLEAR = GRID / 2 - 1;
/** What a turn costs against a step along the grid, and running along another signal's wire: few bends, no doubling up. */
const TURN = 2;
const SHARED = 6;
/** …and each step across a part's label: worth a few steps round, never a wall (a pin can sit right beside one). */
const OVER_LABEL = 4;
/** …and each step along the row just out from a part's pins, where their own wires start. */
const BY_PINS = 3;
/** The most grid points a detour looks at before giving up: a board many times the size of any yet. */
const MOST = 60000;

const DIRECTIONS: readonly Point[] = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

/** One end of a wire, for a detour: its pin, which way a wire leaves it, and whether it steps out first (not from a tap). */
export interface DetourEnd {
  readonly at: Point;
  readonly facing: Point | undefined;
}

/**
 * A clear way from one end to the other along the grid, by the cheapest of steps, turns and shared runs (A*), or
 * undefined if there's none. `taken` holds the grid steps other wires run along, and whose signal each is.
 */
function wayRound(a: DetourEnd, b: DetourEnd, obstacles: Obstacles, taken: ReadonlyMap<string, string>, own: ReadonlySet<string>): Point[] | undefined {
  const out = (end: DetourEnd) => (end.facing ? { x: end.at.x + end.facing.x * GRID, y: end.at.y + end.facing.y * GRID } : end.at);
  const [start, goal] = [out(a), out(b)];
  if ([start, goal].some((p) => p.x % GRID !== 0 || p.y % GRID !== 0)) return undefined;
  const ends = new Set([at(a.at), at(b.at)]);
  const blocked = (p: Point) => (obstacles.pins.has(at(p)) && !ends.has(at(p))) || obstacles.boxes.some((box) => inside(box, p.x, p.y, -CLEAR));
  if (blocked(start) || blocked(goal)) return undefined;

  // Room to go round everything, and no further.
  const xs = [...obstacles.boxes.flatMap((box) => [box.x, box.x + box.width]), start.x, goal.x];
  const ys = [...obstacles.boxes.flatMap((box) => [box.y, box.y + box.height]), start.y, goal.y];
  const low = { x: Math.floor(Math.min(...xs) / GRID - 3) * GRID, y: Math.floor(Math.min(...ys) / GRID - 3) * GRID };
  const high = { x: Math.ceil(Math.max(...xs) / GRID + 3) * GRID, y: Math.ceil(Math.max(...ys) / GRID + 3) * GRID };

  const facingIndex = (facing: Point | undefined) => DIRECTIONS.findIndex((d) => d.x === facing?.x && d.y === facing.y);
  const leaving = facingIndex(a.facing);
  // Into B against the way it faces: the last step of the wire, from `goal` onto the pin.
  const arriving = b.facing ? facingIndex({ x: -b.facing.x, y: -b.facing.y }) : -1;
  const key = (p: Point, direction: number) => `${at(p)},${String(direction)}`;
  const guess = (p: Point) => (Math.abs(goal.x - p.x) + Math.abs(goal.y - p.y)) / GRID;

  interface Node {
    readonly p: Point;
    readonly direction: number;
    readonly cost: number;
    readonly from: Node | undefined;
  }
  // The places still to look from, cheapest first, counting the way still to go: a heap.
  const open: { readonly node: Node; readonly rank: number }[] = [];
  const push = (node: Node) => {
    const entry = { node, rank: node.cost + guess(node.p) };
    let i = open.push(entry) - 1;
    for (let up = (i - 1) >> 1; i > 0 && open[up].rank > entry.rank; i = up, up = (i - 1) >> 1) open[i] = open[up];
    open[i] = entry;
  };
  const pop = (): Node | undefined => {
    const top = open.at(0);
    const last = open.pop();
    if (!top || !last || open.length === 0) return top?.node;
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
    return top.node;
  };
  push({ p: start, direction: leaving, cost: 0, from: undefined });
  const best = new Map<string, number>([[key(start, leaving), 0]]);
  for (let looked = 0; looked < MOST; looked++) {
    const node = pop();
    if (!node) break;
    if (node.p.x === goal.x && node.p.y === goal.y) {
      const points: Point[] = [];
      for (let n: Node | undefined = node; n; n = n.from) points.unshift(n.p);
      return simplify([a.at, ...points, b.at]);
    }
    if ((best.get(key(node.p, node.direction)) ?? Infinity) < node.cost) continue;
    DIRECTIONS.forEach((step, direction) => {
      // Never straight back the way it came.
      if (node.direction >= 0 && (direction + 2) % 4 === node.direction) return;
      const p = { x: node.p.x + step.x * GRID, y: node.p.y + step.y * GRID };
      if (p.x < low.x || p.x > high.x || p.y < low.y || p.y > high.y || blocked(p)) return;
      const edge = step.x !== 0 ? `${String(Math.min(p.x, node.p.x))},${String(p.y)},h` : `${String(p.x)},${String(Math.min(p.y, node.p.y))},v`;
      const other = taken.get(edge);
      const atGoal = p.x === goal.x && p.y === goal.y;
      const cost =
        node.cost +
        1 +
        (node.direction >= 0 && direction !== node.direction ? TURN : 0) +
        (other !== undefined && !own.has(other) ? SHARED : 0) +
        (obstacles.labels.some((box) => inside(box, p.x, p.y, 0)) ? OVER_LABEL : 0) +
        (!atGoal && obstacles.fronts.has(at(p)) ? BY_PINS : 0) +
        (atGoal && arriving >= 0 && direction !== arriving ? TURN : 0);
      const k = key(p, direction);
      if (cost >= (best.get(k) ?? Infinity)) return;
      best.set(k, cost);
      push({ p, direction, cost, from: node });
    });
  }
  return undefined;
}

let remembered: { readonly key: string; readonly routes: ReadonlyMap<string, Point[]>; readonly taken: ReadonlyMap<string, string>; readonly obstacles: Obstacles } | undefined;

/** Everything a route depends on: where each part is and which way it's turned, and each wire's ends and bends. */
const signature = (board: Parts) =>
  JSON.stringify([
    board.parts.map((p) => [p.id, p.kind, p.x, p.y, p.rotation]),
    board.wires.map((w) => [w.id, w.a.part, w.a.pin, w.a.through, w.b.part, w.b.pin, w.b.through, w.bends]),
  ]);

function work(board: Parts) {
  const key = signature(board);
  if (remembered?.key === key) return remembered;
  const parts = new Map(board.parts.map((p) => [p.id, p]));
  const obstacles = obstaclesOf(board.parts);
  const net = netsOf(board);
  const routes = new Map<string, Point[]>();
  const taken = new Map<string, string>();
  for (const wire of board.wires) {
    const usual = wireRoute(parts, wire);
    if (!usual) continue;
    let route = usual;
    // Bent by hand, or looped round its own part: left as it is. Otherwise, round whatever its usual route hits.
    if (!wire.bends && wire.a.part !== wire.b.part && collides(usual, obstacles)) {
      // Out of each end the way its pin really faces: the usual route may have doubled back over the pin.
      const ends = wireEnds(parts, wire);
      route = (ends && wayRound(ends[0], ends[1], obstacles, taken, new Set([net(wire.a), net(wire.b)]))) ?? usual;
    }
    routes.set(wire.id, route);
    for (const step of stepsOf(route)) taken.set(step, net(wire.a));
  }
  remembered = { key, routes, taken, obstacles };
  return remembered;
}

/** Every wire's route on the 2D board, by wire id: its usual one where that's clear, else a way round the parts. */
export function boardRoutes(board: Parts): ReadonlyMap<string, Point[]> {
  return work(board).routes;
}

/**
 * The route a wire being drawn would take between two ends, as it will be once it's let go: the usual one if that's
 * clear, else a way round the parts and clear of the wires already there. `joining` names the signals it's about to
 * join (its two ends'): it may run along their wires, as it will be able to once it's one of them.
 */
export function draftRoute(board: Parts, a: DetourEnd, b: DetourEnd, joining: readonly string[] = []): Point[] {
  const { obstacles, taken } = work(board);
  const usual = routeBetween(a.at, a.facing, b.at, b.facing, { a: a.facing ? GRID : 0, b: b.facing ? GRID : 0 });
  if (!collides(usual, obstacles)) return usual;
  return wayRound(a, b, obstacles, taken, new Set(joining)) ?? usual;
}
