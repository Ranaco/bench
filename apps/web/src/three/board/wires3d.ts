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

/** A wire's insulation, across: drawn, a typical 22 AWG jumper's (Bench's jumpers are 22 AWG; their sleeve isn't measured). */
export const WIRE_RADIUS = (1.6 / 2) * UNITS_PER_MM;
/** The breadboard's pitch, in drawing units: a wire into the table goes in the next hole out from a part. */
export const HOLE = 2.54 * UNITS_PER_MM;

/** A wire lying on the table: its middle one radius up. */
export const LYING = WIRE_RADIUS;
/** How high a wire hops over one it crosses (clear of it), and over how long a run either side: drawn. */
export const HOP = { high: WIRE_RADIUS * 2.2, half: WIRE_RADIUS * 3 };
/** How round a wire's corners are, drawing units. */
export const CORNER = WIRE_RADIUS * 2;
/** How many pieces a corner is measured in, for placing current's dots along it. */
const CORNER_LENGTH_PIECES = 12;

/**
 * A wire in 3D, as points: from its end at A (`leadA`, from the pin or breadboard hole outward) down to the table,
 * along its route lying there, hopping over the wires it crosses (at the fractions along each run in `hops`), and up
 * `leadB` (listed from B's end outward) to its end at B.
 */
export function wirePoints(
  leadA: readonly THREE.Vector3[],
  route: readonly Point[],
  leadB: readonly THREE.Vector3[],
  hops: readonly (readonly number[])[] = [],
): THREE.Vector3[] {
  const points = leadA.map((p) => p.clone());
  route.forEach((here, i) => {
    points.push(new THREE.Vector3(here.x, LYING, here.y));
    const next = route.at(i + 1);
    if (!next) return;
    const length = Math.hypot(next.x - here.x, next.y - here.y);
    if (length < 1e-6) return;
    const along = (f: number, y: number) => new THREE.Vector3(here.x + (next.x - here.x) * f, y, here.y + (next.y - here.y) * f);
    const half = HOP.half / length;
    for (const t of [...(hops[i] ?? [])].sort((x, y) => x - y)) {
      points.push(along(Math.max(t - half, 0.001), LYING), along(t, LYING + HOP.high), along(Math.min(t + half, 0.999), LYING));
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

  private squaresOf(from: Point, to: Point, visit: (key: number) => void): void {
    const [left, right] = [Math.floor(Math.min(from.x, to.x) / RUN_SQUARE), Math.floor(Math.max(from.x, to.x) / RUN_SQUARE)];
    const [top, bottom] = [Math.floor(Math.min(from.y, to.y) / RUN_SQUARE), Math.floor(Math.max(from.y, to.y) / RUN_SQUARE)];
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
}

/** How many flat sides a wire's tube has, and how many pieces each rounded corner is cut into: drawn. */
export const TUBE_SIDES = 8;
const CORNER_PIECES = 6;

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

