import { awgArea, JUMPER } from '@bench/engine';
import * as THREE from 'three';
import { netsOf, type Board, type PlacedPart } from '../../builder/board';
import type { Point } from '../../geometry';
import { CATALOG } from '../../builder/catalog';
import { crossing } from '../../builder/tableRoute';
import { UNITS_PER_MM } from './scale';

/**
 * The board's wires in 3D (docs/3d.md): each a jumper wire from pin to pin, lying on the table along a clean square
 * route (or the bends it's been given), hopping over the wires it crosses. Plain geometry, testable without a browser:
 * BoardScene turns these into meshes.
 */

/**
 * A wire's insulation, across: 1.47 mm. Bench's jumpers are 22 AWG solid copper (engine: JUMPER), and solid 22 AWG
 * hook-up wire to UL 1007 is printed as 0.058 inch outside, with 0.015 inch of PVC round a 0.0253 inch core
 * (docs/3d-sizes.md, "Wires").
 */
export const WIRE_MM = 1.47;
export const WIRE_RADIUS = (WIRE_MM / 2) * UNITS_PER_MM;
/**
 * The copper inside it, across, mm: worked out from the gauge of the very jumper the engine's circuit is made of
 * (22 AWG: 0.644 mm, ASTM B258), which is also what gives the wire its resistance. Through x-ray it's all of a wire
 * that's drawn.
 */
export const CORE_MM = 2 * Math.sqrt(awgArea(JUMPER.gauge) / Math.PI) * 1000;
export const CORE_RADIUS = (CORE_MM / 2) * UNITS_PER_MM;
/** The breadboard's pitch, in drawing units: a wire into the table goes in the next hole out from a part. */
export const HOLE = 2.54 * UNITS_PER_MM;

/** A wire lying on the table: its middle one radius up. */
export const LYING = WIRE_RADIUS;
/** How high a wire hops over one it crosses (clear of it), and over how long a run either side: drawn. */
export const HOP = { high: WIRE_RADIUS * 2.2, half: WIRE_RADIUS * 3 };
/** How round a wire's corners are, drawing units. */
export const CORNER = WIRE_RADIUS * 2;
/** How far apart two wires lie side by side, middle to middle: touching, with a hair between them. Drawn. */
export const LANE = WIRE_RADIUS * 2.15;
/** How many places either side of its own route a wire is tried in, before it's left lying on the ones there. */
const MOST_LANES = 4;
/**
 * How far from a wire's own route anything laid before it can change where it lies: the furthest place it's tried in,
 * and a wire's width beyond. A wire nothing has changed within this of lies where it lay.
 */
const LANE_REACH = LANE * (MOST_LANES + 1);
/** Two runs along each other for less than this aren't lying on each other: a wire's width. */
const SHARED = WIRE_RADIUS * 2;
/** Two runs count as going the same way (or dead against each other) within this: the sine of about three degrees. */
const ALONG = 0.05;
/** How many pieces a corner is measured in, for placing current's dots along it. */
const CORNER_LENGTH_PIECES = 12;

/**
 * A wire in 3D, as points: from its end at A (`leadA`, from the pin or breadboard hole outward) down to the table,
 * along its route lying there, hopping over the wires it crosses (at the fractions along each run in `hops`), and up
 * `leadB` (listed from B's end outward) to its end at B.
 */
/**
 * What a wire lies on, where it isn't the table: a circuit board's top. `top` is how high whatever's under a point
 * is; `edges` where along a run from one point to the next (0 to 1) it crosses a board's edge, so it steps up onto
 * the board there and down off it.
 */
export interface Ground {
  readonly top: (x: number, z: number) => number;
  readonly edges: (from: Point, to: Point) => readonly number[];
}

/** The table, and nothing on it. */
const FLAT: Ground = { top: () => 0, edges: () => [] };

/**
 * What a wire lies on, no lower than `floor` (drawing units): a wire both of whose ends are up on a circuit board (in
 * its holes, or a part sat on it) is a short jumper held up there, not one that hangs down to the table wherever its
 * route strays past the board's edge. On the table (a floor of 0) it's what lies there, just as it was.
 */
export function onFloor(ground: Ground, floor: number): Ground {
  if (floor <= 0) return ground;
  const top = (x: number, z: number) => Math.max(ground.top(x, z), floor);
  return {
    top,
    // Only the edges it still steps at: a board's no higher than the floor is under it, not under its feet.
    edges: (from, to) =>
      ground.edges(from, to).filter((t) => {
        const at = (f: number) => top(from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f);
        return Math.abs(at(Math.max(t - 1e-3, 0)) - at(Math.min(t + 1e-3, 1))) > 1e-6;
      }),
  };
}

export function wirePoints(
  leadA: readonly THREE.Vector3[],
  route: readonly Point[],
  leadB: readonly THREE.Vector3[],
  hops: readonly (readonly number[])[] = [],
  ground: Ground = FLAT,
): THREE.Vector3[] {
  const points = leadA.map((p) => p.clone());
  route.forEach((here, i) => {
    points.push(new THREE.Vector3(here.x, LYING + ground.top(here.x, here.y), here.y));
    const next = route.at(i + 1);
    if (!next) return;
    const length = Math.hypot(next.x - here.x, next.y - here.y);
    if (length < 1e-6) return;
    const at = (f: number) => ({ x: here.x + (next.x - here.x) * f, y: here.y + (next.y - here.y) * f });
    const along = (f: number, y: number) => new THREE.Vector3(at(f).x, y + ground.top(at(f).x, at(f).y), at(f).y);
    const half = HOP.half / length;
    // Where it crosses a board's edge: up onto the board (or down off it) there, a hair either side of the edge.
    const step = Math.min(0.5 / length, 0.01);
    const marks = [
      ...[...(hops[i] ?? [])].map((t) => ({ t, hop: true })),
      ...ground.edges(here, next).map((t) => ({ t, hop: false })),
    ].sort((x, y) => x.t - y.t);
    for (const mark of marks) {
      if (mark.hop) points.push(along(Math.max(mark.t - half, 0.001), LYING), along(mark.t, LYING + HOP.high), along(Math.min(mark.t + half, 0.999), LYING));
      else points.push(along(Math.max(mark.t - step, 0.001), LYING), along(Math.min(mark.t + step, 0.999), LYING));
    }
  });
  points.push(...[...leadB].reverse().map((p) => p.clone()));
  return points.filter((p, i) => i === 0 || p.distanceTo(points[i - 1]) > 1e-6);
}

/** A path through points with its corners rounded (by `radius`, or less where the runs are short), for a tube to follow. */
export function roundedCurve(points: readonly THREE.Vector3[], radius = CORNER): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  if (points.length < 2) {
    const only = points.at(0) ?? new THREE.Vector3();
    path.add(new THREE.LineCurve3(only.clone(), only.clone().add(new THREE.Vector3(0, 1e-3, 0))));
    return path;
  }
  let from = points[0].clone();
  for (let i = 1; i < points.length; i++) {
    const here = points[i];
    const next = points.at(i + 1);
    if (!next) {
      path.add(new THREE.LineCurve3(from, here.clone()));
      break;
    }
    const into = here.clone().sub(points[i - 1]);
    const out = next.clone().sub(here);
    const r = Math.min(radius, into.length() / 2, out.length() / 2);
    const enter = here.clone().addScaledVector(into.normalize(), -r);
    const leave = here.clone().addScaledVector(out.normalize(), r);
    if (from.distanceTo(enter) > 1e-6) path.add(new THREE.LineCurve3(from, enter));
    const corner = new THREE.QuadraticBezierCurve3(enter, here.clone(), leave);
    // A corner is a couple of units long: its length is measured in a few pieces, not three.js's usual two hundred.
    corner.arcLengthDivisions = CORNER_LENGTH_PIECES;
    path.add(corner);
    from = leave;
  }
  return path;
}

/** The side of the squares laid runs are sorted into, drawing units: a few grid steps. */
const RUN_SQUARE = 120;

/**
 * The straight runs of the wires laid so far, sorted into squares of the table, so a new run is checked only against
 * the ones near it: on a big board nearly every run is nowhere near. It gives exactly the crossings checking every
 * run would, in the order the runs were laid.
 */
export class LaidRuns {
  private readonly runs: (readonly [Point, Point])[] = [];
  private readonly squares = new Map<number, number[]>();
  /** The last new run each laid run was offered to: one in several squares is looked at once. */
  private readonly offered: number[] = [];
  private asking = 0;

  /** The squares a run passes through, and with `margin`, those within that of it. */
  private squaresOf(from: Point, to: Point, visit: (key: number) => void, margin = 0): void {
    const [left, right] = [Math.floor((Math.min(from.x, to.x) - margin) / RUN_SQUARE), Math.floor((Math.max(from.x, to.x) + margin) / RUN_SQUARE)];
    const [top, bottom] = [Math.floor((Math.min(from.y, to.y) - margin) / RUN_SQUARE), Math.floor((Math.max(from.y, to.y) + margin) / RUN_SQUARE)];
    for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) visit((x + 2 ** 20) * 2 ** 21 + (y + 2 ** 20));
  }

  add(from: Point, to: Point): void {
    const index = this.runs.push([from, to]) - 1;
    this.offered.push(0);
    this.squaresOf(from, to, (key) => {
      const there = this.squares.get(key);
      if (there) there.push(index);
      else this.squares.set(key, [index]);
    });
  }

  /** How far along the run from `from` to `to` each laid run crosses it. */
  crossings(from: Point, to: Point): number[] {
    this.asking += 1;
    const near: number[] = [];
    this.squaresOf(from, to, (key) => {
      for (const index of this.squares.get(key) ?? []) {
        if (this.offered[index] === this.asking) continue;
        this.offered[index] = this.asking;
        near.push(index);
      }
    });
    near.sort((a, b) => a - b);
    return near.flatMap((index) => crossing(from, to, this.runs[index][0], this.runs[index][1])?.t ?? []);
  }

  /** How many laid runs cross the run from `from` to `to`. */
  crossingCount(from: Point, to: Point): number {
    this.asking += 1;
    let count = 0;
    this.squaresOf(from, to, (key) => {
      for (const index of this.squares.get(key) ?? []) {
        if (this.offered[index] === this.asking) continue;
        this.offered[index] = this.asking;
        if (crossing(from, to, this.runs[index][0], this.runs[index][1])) count += 1;
      }
    });
    return count;
  }

  /**
   * Whether a run laid before lies where this one would: going the same way (or dead against it), nearer than two
   * wires can lie side by side, for more than a wire's width.
   */
  lainOn(from: Point, to: Point): boolean {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length < 1e-6) return false;
    const [dx, dy] = [(to.x - from.x) / length, (to.y - from.y) / length];
    this.asking += 1;
    let found = false;
    this.squaresOf(
      from,
      to,
      (key) => {
        if (found) return;
        for (const index of this.squares.get(key) ?? []) {
          if (this.offered[index] === this.asking) continue;
          this.offered[index] = this.asking;
          const [p, q] = this.runs[index];
          const other = Math.hypot(q.x - p.x, q.y - p.y);
          if (other < 1e-6 || Math.abs(dx * (q.y - p.y) - dy * (q.x - p.x)) > ALONG * other) continue;
          // Where the laid run's ends are, measured along this run and across it.
          const [pAlong, pAcross] = [(p.x - from.x) * dx + (p.y - from.y) * dy, (p.y - from.y) * dx - (p.x - from.x) * dy];
          const [qAlong, qAcross] = [(q.x - from.x) * dx + (q.y - from.y) * dy, (q.y - from.y) * dx - (q.x - from.x) * dy];
          if (Math.abs(pAcross) >= LANE * 0.9 || Math.abs(qAcross) >= LANE * 0.9) continue;
          if (Math.min(Math.max(pAlong, qAlong), length) - Math.max(Math.min(pAlong, qAlong), 0) > SHARED) {
            found = true;
            return;
          }
        }
      },
      LANE,
    );
    return found;
  }

  /**
   * A route for a wire about to be laid, moved over run by run so that it lies beside the wires laid before it and
   * not on top of them: two wires that take the same way (out of one pin, or down the same gap between two parts)
   * would otherwise be drawn as one. Each run that would lie on another goes to the nearest free place beside it,
   * on the side that leaves less of the wire lying on others (a slant out of a pin can lie on another wire's) and,
   * that being equal, crosses fewer of them. Its ends stay where they are: a first or last run that moves over
   * leaves its end at a slant. The route itself comes back if nothing needs moving.
   */
  beside(route: readonly Point[]): readonly Point[] {
    const points = route.filter((point, i) => i === 0 || Math.hypot(point.x - route[i - 1].x, point.y - route[i - 1].y) > 1e-6);
    const runs = points.length - 1;
    if (runs < 1) return route;
    const ways = Array.from({ length: runs }, (_, i) => {
      const length = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
      return { x: (points[i + 1].x - points[i].x) / length, y: (points[i + 1].y - points[i].y) / length, length };
    });
    const shifts = ways.map(() => 0);
    let moved = false;
    for (let i = 0; i < runs; i++) {
      if (!this.lainOn(points[i], points[i + 1])) continue;
      // The wire as it would lie with this run left where it is (the runs before it already moved, the ones after
      // not yet): what each place for this run is compared with.
      const asItIs = movedOver(points, ways, shifts) ?? points;
      let best: { shift: number; lain: number; crossings: number } | undefined;
      // The nearest place out with a free side; of its two sides, the better.
      for (let lane = 1; lane <= MOST_LANES && !best; lane++) {
        for (const side of [1, -1]) {
          const shift = side * lane * LANE;
          const [x, y] = [-ways[i].y * shift, ways[i].x * shift];
          if (this.lainOn({ x: points[i].x + x, y: points[i].y + y }, { x: points[i + 1].x + x, y: points[i + 1].y + y })) continue;
          shifts[i] = shift;
          const tried = movedOver(points, ways, shifts);
          if (!tried) continue;
          // Only the stretch that moving this run changes is looked at (this run, and the ends of the two beside
          // it): the rest of the wire lies and crosses the same wherever this run goes.
          const [head, tail] = sameEnds(tried, asItIs);
          let lain = 0;
          let crossings = 0;
          for (let k = head + 1; k < tried.length - tail; k++) {
            if (this.lainOn(tried[k - 1], tried[k])) lain += 1;
            crossings += this.crossingCount(tried[k - 1], tried[k]);
          }
          if (!best || lain < best.lain || (lain === best.lain && crossings < best.crossings)) best = { shift, lain, crossings };
        }
      }
      shifts[i] = best?.shift ?? 0;
      if (best) moved = true;
    }
    return (moved ? movedOver(points, ways, shifts) : undefined) ?? route;
  }
}

/** How many runs two routes share at their start, and how many at their end (never the same run counted twice). */
function sameEnds(a: readonly Point[], b: readonly Point[]): [head: number, tail: number] {
  const same = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
  const most = Math.min(a.length, b.length) - 1;
  let head = 0;
  while (head < most && same(a[head], b[head]) && same(a[head + 1], b[head + 1])) head += 1;
  let tail = 0;
  while (tail < most - head && same(a[a.length - 1 - tail], b[b.length - 1 - tail]) && same(a[a.length - 2 - tail], b[b.length - 2 - tail])) tail += 1;
  return [head, tail];
}

/** The box round some points of the table. */
interface Patch {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** The box round a route, and `margin` beyond it. */
function patchOf(route: readonly Point[], margin = 0): Patch {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const point of route) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
}

const patchesMeet = (a: Patch, b: Patch) => a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;

/** A wire as it's laid: where it lies along the table, and how far along each run of that it hops over a wire laid before it. */
export interface Laying {
  readonly lying: readonly Point[];
  readonly hops: readonly (readonly number[])[];
}

/** One layout of a board's wires, a wire at a time, in the order they were given to `WireLayout.begin`. */
export interface WirePass {
  /**
   * Lays the next wire along `route`: beside the wires laid before it wherever it would lie right on one, unless it
   * was `bent` by hand (then it lies where it was put), and hopping over the ones it crosses. Give the very same
   * route as last time, not a copy, if nothing it's worked out from has changed: that's how it's known not to have.
   */
  lay(id: string, route: readonly Point[], bent: boolean): Laying;
  /** A wire that's on the board but can't be laid (one of its ends has gone): whatever lay beside it may close up. */
  skip(id: string): void;
}

/**
 * A board's wires laid out, time after time (docs/3d.md §9). A layout always comes out as laying every wire afresh
 * would, in order: but a wire whose own route hasn't changed, with no wire lying differently from last time anywhere
 * near it, lies where it lay, without its place being looked for again.
 *
 * While something on the board is on the move (a part being dragged), layouts come every frame, and only the wires
 * that move with it look for room: the rest keep their places whatever sweeps past them. Such a layout is a rough
 * one, and the first layout after things come to rest places every wire afresh.
 */
export class WireLayout {
  private order: readonly string[] = [];
  private roughly = false;
  private places = new Map<string, { readonly route: readonly Point[]; readonly lying: readonly Point[]; readonly reach: Patch }>();
  /** In the last layout: how many wires had their place looked for, and how many kept the one they had. */
  readonly tally = { placed: 0, kept: 0 };

  begin(ids: readonly string[], moving: boolean): WirePass {
    // Nothing is kept if these aren't the wires laid last time, in the same order: the order decides which of two
    // wires makes way for the other.
    const sameWires = ids.length === this.order.length && ids.every((id, i) => id === this.order[i]);
    const keep = sameWires && (moving || !this.roughly);
    this.order = ids;
    this.roughly = moving;
    this.tally.placed = 0;
    this.tally.kept = 0;
    const before = this.places;
    const now: typeof before = new Map();
    this.places = now;
    const laid = new LaidRuns();
    /** Where wires lie differently from last time, so far in this layout. */
    const changed: Patch[] = [];
    const samePoints = (a: readonly Point[], b: readonly Point[]) => a === b || (a.length === b.length && a.every((point, i) => point.x === b[i].x && point.y === b[i].y));
    return {
      lay: (id, route, bent) => {
        const was = before.get(id);
        /** Its place last time, if its route is the very one it had then. */
        const unchanged = was?.route === route ? was : undefined;
        const asBefore = keep && unchanged !== undefined && (moving || !changed.some((patch) => patchesMeet(patch, unchanged.reach)));
        const lying = bent ? route : asBefore ? unchanged.lying : laid.beside(route);
        if (!bent) this.tally[asBefore ? 'kept' : 'placed'] += 1;
        if (!was || !samePoints(was.lying, lying)) {
          if (was) changed.push(patchOf(was.lying));
          changed.push(patchOf(lying));
        }
        // Where it hops over the wires laid before it: those can have moved under it though it hasn't moved itself.
        const hops: number[][] = [];
        for (let i = 1; i < lying.length; i++) hops.push(laid.crossings(lying[i - 1], lying[i]));
        for (let i = 1; i < lying.length; i++) laid.add(lying[i - 1], lying[i]);
        now.set(id, { route, lying, reach: unchanged?.reach ?? patchOf(route, LANE_REACH) });
        return { lying, hops };
      },
      skip: (id) => {
        const was = before.get(id);
        if (was) changed.push(patchOf(was.lying));
      },
    };
  }
}

/** Which way a run goes (a unit step along it), and how long it is. */
interface Way {
  readonly x: number;
  readonly y: number;
  readonly length: number;
}

/**
 * A route with each of its runs moved sideways by its own amount (to its right, looking along it, on a board whose y
 * runs down). Corners go where the moved runs meet; the two ends stay put, a moved first or last run leaving its end
 * at a slant. Undefined if that would turn a run round: a short one, between two that moved towards each other.
 */
function movedOver(points: readonly Point[], ways: readonly Way[], shifts: readonly number[]): Point[] | undefined {
  const runs = ways.length;
  /** A point of run `i`, moved over with it: `along` from `from`. */
  const moved = (i: number, from: Point, along = 0): Point => ({
    x: from.x + ways[i].x * along - ways[i].y * shifts[i],
    y: from.y + ways[i].y * along + ways[i].x * shifts[i],
  });
  const last = runs - 1;
  const slant = (i: number) => Math.min(ways[i].length / 2, Math.abs(shifts[i]));
  // Where each run starts and ends once it's moved.
  const starts: Point[] = [shifts[0] === 0 ? points[0] : moved(0, points[0], slant(0))];
  const ends: Point[] = [];
  for (let i = 1; i < runs; i++) {
    const [a, b] = [moved(i - 1, points[i - 1]), moved(i, points[i])];
    const turn = ways[i - 1].x * ways[i].y - ways[i - 1].y * ways[i].x;
    if (Math.abs(turn) > 1e-6) {
      // A corner: where the two lines the runs now lie on meet.
      const t = ((b.x - a.x) * ways[i].y - (b.y - a.y) * ways[i].x) / turn;
      const corner = { x: a.x + ways[i - 1].x * t, y: a.y + ways[i - 1].y * t };
      ends.push(corner);
      starts.push(corner);
    } else {
      // Straight on (or straight back): each run's own end of the join.
      ends.push(moved(i - 1, points[i]));
      starts.push(b);
    }
  }
  ends.push(shifts[last] === 0 ? points[runs] : moved(last, points[runs], -slant(last)));
  const out: Point[] = [points[0]];
  const add = (point: Point) => {
    const before = out[out.length - 1];
    if (Math.hypot(point.x - before.x, point.y - before.y) > 1e-9) out.push(point);
  };
  for (let i = 0; i < runs; i++) {
    if ((ends[i].x - starts[i].x) * ways[i].x + (ends[i].y - starts[i].y) * ways[i].y < -1e-6) return undefined;
    add(starts[i]);
    add(ends[i]);
  }
  add(points[runs]);
  return out;
}

/** How many flat sides a wire's tube has, and how many pieces each rounded corner is cut into: drawn. */
export const TUBE_SIDES = 8;
const CORNER_PIECES = 6;
/** How long each of those pieces is, round a full quarter turn of the usual roundness. */
const CORNER_PIECE = (CORNER * (Math.PI / 2)) / CORNER_PIECES;

/**
 * The points a tube along a rounded path has to pass through: the ends of every straight run (a straight run needs
 * nothing in between), and a few along each rounded corner.
 */
export function tubePoints(path: THREE.CurvePath<THREE.Vector3>): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const add = (point: THREE.Vector3) => {
    const last = points.at(-1);
    if (!last || last.distanceToSquared(point) > 1e-10) points.push(point);
  };
  for (const curve of path.curves) {
    if (curve instanceof THREE.LineCurve3) {
      add(curve.v1.clone());
      add(curve.v2.clone());
    } else if (curve instanceof THREE.QuadraticBezierCurve3) {
      // As many pieces as the corner is long: a full quarter turn gets them all, a slight or a tight one fewer.
      const [into, out] = [curve.v1.clone().sub(curve.v0), curve.v2.clone().sub(curve.v1)];
      const pieces = Math.min(CORNER_PIECES, Math.max(2, Math.ceil((into.length() * into.angleTo(out)) / CORNER_PIECE)));
      for (let i = 0; i <= pieces; i++) add(curve.getPoint(i / pieces));
    } else {
      for (let i = 0; i <= CORNER_PIECES; i++) add(curve.getPoint(i / CORNER_PIECES));
    }
  }
  return points;
}

/** Round a ring of so many sides: each corner's cosine and sine, worked out once. */
const rounds = new Map<number, Float64Array>();
function roundOf(sides: number): Float64Array {
  let round = rounds.get(sides);
  if (!round) {
    round = new Float64Array(2 * sides);
    for (let j = 0; j < sides; j++) {
      round[2 * j] = Math.cos((j / sides) * 2 * Math.PI);
      round[2 * j + 1] = Math.sin((j / sides) * 2 * Math.PI);
    }
    rounds.set(sides, round);
  }
  return round;
}

/** A tube's surface, as plain numbers: three to a corner for where and which way out, and three corners to a triangle. */
export interface Tube {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * A round tube through `points`, `radius` thick, open at both ends (a wire's ends are in a pin or the table): a ring
 * of `sides` corners at each point, joined to the next. The rings are carried along without twisting, so the sides
 * line up from one to the next.
 */
export function tubeThrough(points: readonly THREE.Vector3[], radius: number, sides = TUBE_SIDES): Tube {
  const rings = points.length;
  const round = roundOf(sides);
  const positions = new Float32Array(rings * sides * 3);
  const normals = new Float32Array(rings * sides * 3);
  const indices = new Uint32Array(Math.max(rings - 1, 0) * sides * 6);
  const along = new THREE.Vector3();
  const before = new THREE.Vector3();
  const out = new THREE.Vector3();
  const across = new THREE.Vector3();
  const axis = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    // Which way the tube runs here: from the point before to the point after.
    along.subVectors(points[Math.min(i + 1, rings - 1)], points[Math.max(i - 1, 0)]);
    if (along.lengthSq() < 1e-12) along.set(1, 0, 0);
    along.normalize();
    if (i === 0) {
      // Any way out square to the first run: square to it and to whichever axis it runs least along.
      const [x, y, z] = [Math.abs(along.x), Math.abs(along.y), Math.abs(along.z)];
      out.set(x <= y && x <= z ? 1 : 0, y < x && y <= z ? 1 : 0, z < x && z < y ? 1 : 0);
      out.crossVectors(along, out).normalize();
    } else {
      // Turned as little as the tube itself turns between the two rings.
      axis.crossVectors(before, along);
      const turn = axis.length();
      if (turn > 1e-9) out.applyAxisAngle(axis.divideScalar(turn), Math.atan2(turn, before.dot(along)));
      // Rounding creeps in over many rings: kept square to the run.
      out.addScaledVector(along, -out.dot(along)).normalize();
    }
    before.copy(along);
    across.crossVectors(along, out);
    for (let j = 0; j < sides; j++) {
      const c = round[2 * j];
      const s = round[2 * j + 1];
      const at = (i * sides + j) * 3;
      const nx = c * out.x + s * across.x;
      const ny = c * out.y + s * across.y;
      const nz = c * out.z + s * across.z;
      normals[at] = nx;
      normals[at + 1] = ny;
      normals[at + 2] = nz;
      positions[at] = points[i].x + radius * nx;
      positions[at + 1] = points[i].y + radius * ny;
      positions[at + 2] = points[i].z + radius * nz;
    }
  }
  let k = 0;
  for (let i = 0; i + 1 < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const [a, b] = [i * sides + j, i * sides + ((j + 1) % sides)];
      const [c, d] = [a + sides, b + sides];
      // Two triangles to each flat side, wound so their faces look outwards.
      indices[k++] = a;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = b;
      indices[k++] = d;
      indices[k++] = c;
    }
  }
  return { positions, normals, indices };
}

/** What a net carries, by what's on it: ground, a supply, or a signal. */
export type NetKind = 'ground' | 'supply' | 'signal';

const SUPPLY_NAMES = new Set(['3V3', '5V', 'VCC', 'VMOT', 'V+']);

function kindOfPin(part: PlacedPart, pin: string): NetKind | undefined {
  if (part.kind === 'ground') return 'ground';
  if (part.kind === 'battery') return pin === 'minus' ? 'ground' : 'supply';
  const name = CATALOG[part.kind].pins.find((p) => p.id === pin)?.name;
  if (name === 'GND') return 'ground';
  if (name !== undefined && SUPPLY_NAMES.has(name)) return 'supply';
  return undefined;
}

/**
 * Insulation colours, as builders use them: black for ground, red for a supply, and every signal its own colour from
 * the rest, so a signal can be followed across the board. Drawn: Bench's wires have no colour of their own.
 */
export const WIRE_COLOURS = {
  // Black, as builders use for ground, but light enough to be seen lying on a black table.
  ground: '#5a5d66',
  supply: '#d63a2f',
  signals: ['#f2a33a', '#eed34a', '#3fae5f', '#3d7fe0', '#9b5fd6', '#e9e9e9', '#ef7cbf', '#4cc6c4'],
} as const;

/** Each wire's colour, by the net it's on: a ground on it makes it ground, else a supply makes it a supply. */
export function wireColours(board: Pick<Board, 'parts' | 'wires'>): Map<string, string> {
  const net = netsOf(board);
  const parts = new Map(board.parts.map((p) => [p.id, p]));
  const kinds = new Map<string, NetKind>();
  const visit = (ref: { part: string; pin: string }) => {
    const part = parts.get(ref.part);
    const id = net(ref);
    const found = part && kindOfPin(part, ref.pin);
    const now = kinds.get(id);
    if (found === 'ground' || (found === 'supply' && now !== 'ground')) kinds.set(id, found);
    else if (!now) kinds.set(id, 'signal');
  };
  for (const wire of board.wires) {
    visit(wire.a);
    visit(wire.b);
  }
  // Signals in the order their nets first turn up, so a board keeps its colours as it grows.
  const signals = new Map<string, string>();
  const colours = new Map<string, string>();
  for (const wire of board.wires) {
    const id = net(wire.a);
    const kind = kinds.get(id) ?? 'signal';
    if (kind !== 'signal') {
      colours.set(wire.id, WIRE_COLOURS[kind]);
      continue;
    }
    let colour = signals.get(id);
    if (!colour) {
      colour = WIRE_COLOURS.signals[signals.size % WIRE_COLOURS.signals.length];
      signals.set(id, colour);
    }
    colours.set(wire.id, colour);
  }
  return colours;
}

/** Points along a wire, `spacing` apart, starting `offset` along it: where current's dots are drawn. */
export function dotsAlong(curve: THREE.Curve<THREE.Vector3>, length: number, offset: number, spacing: number): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const first = ((offset % spacing) + spacing) % spacing;
  for (let along = first; along < length; along += spacing) points.push(curve.getPointAt(along / length));
  return points;
}

