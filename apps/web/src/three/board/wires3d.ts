import * as THREE from 'three';
import { netsOf, type Board, type PlacedPart } from '../../builder/board';
import type { Point } from '../../geometry';
import { CATALOG } from '../../builder/catalog';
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
    path.add(new THREE.QuadraticBezierCurve3(enter, here.clone(), leave));
    from = leave;
  }
  return path;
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

