/**
 * A PCB's copper as it lies on the board: its tracks, each a run of straight pieces as wide as it's drawn, and a pad
 * round each leg of a part on it. Copper that touches is one piece, an island, whatever was meant: a track drawn
 * before any part's put there, a track's end on another track, a track across a pad, two pads touching.
 *
 * Within an island, current runs along the tracks. Each track is cut wherever something meets it (a pad, another
 * track) and at its bends; each piece between two cuts is its copper's resistance for its length (1 oz, as wide as the
 * track: layout/copper.ts trackOhms). A leg is joined to its pad only once it's soldered (layout/solder.ts).
 */
import { conductorOhms, COPPER } from '@bench/engine';
import type { Board, PinRef } from '../builder/board';
import { CATALOG, pinAt } from '../builder/catalog';
import type { Point } from '../geometry';
import { MM_PER_UNIT } from '../three/board/scale';
import type { CircuitBoardDoc, Track } from './doc';
import { footprintOfPart } from './footprints';
import { isSoldered } from './solder';

/**
 * A pad round each leg on a PCB, mm across (drawn: a common through-hole pad, not from a maker's sheet), unless its
 * footprint gives its own (layout/footprints.ts: a USB-C socket's are far smaller).
 */
export const PAD_DIAMETER = 1.8;
/** Copper on a board: 1 oz, 34.8 µm thick (Eurocircuits' and JLCPCB's figure for 1 oz/ft²). */
export const COPPER_M = 34.8e-6;
/**
 * The least resistance any join in the copper is given, Ω: about a solder joint's (layout/copper.ts SOLDER_OHMS). Less,
 * next to the rest of a circuit, leaves the solver's equations too lopsided to trust.
 */
export const LEAST_OHMS = 0.145e-3;
/** Two places along a track nearer than this, mm, are one place: a piece of copper shorter isn't worth a node. */
const SAME = 0.05;

/** A track's resistance for `mm` of its length, Ω: 1 oz copper as wide as the track (and never less than LEAST_OHMS). */
export const trackPieceOhms = (width: number, mm: number) => Math.max(conductorOhms(COPPER, mm / 1000, (width / 1000) * COPPER_M, 20), LEAST_OHMS);

/** A part's pad on a PCB: which leg, where (mm), how wide (mm), and whether the leg's soldered to it. */
export interface PcbPad {
  readonly ref: PinRef;
  readonly at: Point;
  readonly size: number;
  readonly soldered: boolean;
}

export const padKey = (ref: PinRef) => `${ref.part}.${ref.pin}`;

/** The pads of the parts on a PCB. */
export function padsOf(board: Pick<Board, 'parts'>, doc: CircuitBoardDoc): PcbPad[] {
  return board.parts
    .filter((part) => part.onBoard === doc.id && part.kind !== 'hole')
    .flatMap((part) => {
      const size = footprintOfPart(part)?.pad ?? PAD_DIAMETER;
      return CATALOG[part.kind].pins.map((pin) => {
        const at = pinAt(part, pin.id);
        const ref = { part: part.id, pin: pin.id };
        return { ref, at: { x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT }, size, soldered: isSoldered(doc, padKey(ref)) };
      });
    });
}

/** The point of a segment nearest `p`: how far along it (0 to 1), and how far from it. */
function nearestOn(p: Point, a: Point, b: Point): { t: number; apart: number } {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return { t, apart: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) };
}

/** Where two segments come nearest: how far along each (0 to 1), and how far apart (0 where they cross). */
function nearestBetween(a1: Point, a2: Point, b1: Point, b2: Point): { ta: number; tb: number; apart: number } {
  const [rx, ry, sx, sy] = [a2.x - a1.x, a2.y - a1.y, b2.x - b1.x, b2.y - b1.y];
  const across = rx * sy - ry * sx;
  if (Math.abs(across) > 1e-12) {
    const ta = ((b1.x - a1.x) * sy - (b1.y - a1.y) * sx) / across;
    const tb = ((b1.x - a1.x) * ry - (b1.y - a1.y) * rx) / across;
    if (ta >= 0 && ta <= 1 && tb >= 0 && tb <= 1) return { ta, tb, apart: 0 };
  }
  // Not crossing: nearest at an end of one of them.
  const tries = [
    { ...nearestOn(a1, b1, b2), end: 'a1' as const },
    { ...nearestOn(a2, b1, b2), end: 'a2' as const },
    { ...nearestOn(b1, a1, a2), end: 'b1' as const },
    { ...nearestOn(b2, a1, a2), end: 'b2' as const },
  ].sort((p, q) => p.apart - q.apart);
  const best = tries[0];
  if (best.end === 'a1') return { ta: 0, tb: best.t, apart: best.apart };
  if (best.end === 'a2') return { ta: 1, tb: best.t, apart: best.apart };
  if (best.end === 'b1') return { ta: best.t, tb: 0, apart: best.apart };
  return { ta: best.t, tb: 1, apart: best.apart };
}

/** A track's straight pieces, each with how far along the track it starts, mm. */
function piecesOf(track: Track): { a: Point; b: Point; from: number; long: number }[] {
  const pieces: { a: Point; b: Point; from: number; long: number }[] = [];
  let from = 0;
  for (let i = 1; i < track.points.length; i++) {
    const [a, b] = [track.points[i - 1], track.points[i]];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long > 1e-9) pieces.push({ a, b, from, long });
    from += long;
  }
  return pieces;
}

/**
 * The ends of a PCB's tracks that touch nothing: no pad, no other track. A track joins only what its copper touches,
 * so an end that stops short of a pad joins nothing (KiCad's design check calls it a track with an unconnected end).
 * Fine while a board's still being drawn: a part put there later joins it.
 */
export function danglingEnds(tracks: readonly Track[], pads: readonly { readonly at: Point; readonly size: number }[]): { readonly track: string; readonly at: Point }[] {
  const ends: { track: string; at: Point }[] = [];
  for (const track of tracks) {
    const first = track.points.at(0);
    const last = track.points.at(-1);
    if (!first || !last) continue;
    for (const end of first === last ? [first] : [first, last]) {
      const onPad = pads.some((pad) => Math.hypot(pad.at.x - end.x, pad.at.y - end.y) < pad.size / 2 + track.width / 2);
      const onTrack = tracks.some(
        (other) =>
          other !== track &&
          (other.points.length === 1
            ? Math.hypot(other.points[0].x - end.x, other.points[0].y - end.y) < (other.width + track.width) / 2
            : piecesOf(other).some((piece) => nearestOn(end, piece.a, piece.b).apart < (other.width + track.width) / 2)),
      );
      if (!onPad && !onTrack) ends.push({ track: track.id, at: end });
    }
  }
  return ends;
}

/** Where on a PCB its copper touches: what touches what, and where along each track. */
export interface CopperTouch {
  /** A pad touching a track: the pad, the track, how far along it (mm), and whether that's at one of its ends. */
  readonly pads: readonly { readonly pad: PcbPad; readonly track: Track; readonly along: number; readonly atEnd: boolean }[];
  /** Two tracks touching: how far along each, and whether that's at an end of either (a junction, not a crossing). */
  readonly tracks: readonly { readonly a: Track; readonly b: Track; readonly alongA: number; readonly alongB: number; readonly atEnd: boolean }[];
  /** Two pads touching each other. */
  readonly padPads: readonly (readonly [PcbPad, PcbPad])[];
}

/** Everywhere a PCB's copper touches. */
export function touchingOn(board: Pick<Board, 'parts'>, doc: CircuitBoardDoc): CopperTouch {
  const tracks = doc.tracks ?? [];
  const pads = padsOf(board, doc);
  const reachOf = (pad: PcbPad, track: Track) => pad.size / 2 + track.width / 2;
  const padTouches: CopperTouch['pads'][number][] = [];
  for (const track of tracks) {
    const pieces = piecesOf(track);
    const length = pieces.reduce((sum, piece) => sum + piece.long, 0);
    for (const pad of pads) {
      let best: { along: number; apart: number } | undefined;
      for (const piece of pieces) {
        const near = nearestOn(pad.at, piece.a, piece.b);
        if (near.apart < reachOf(pad, track) && (!best || near.apart < best.apart)) best = { along: piece.from + near.t * piece.long, apart: near.apart };
      }
      // At an end: the track's end is on (or within) the pad.
      if (best) padTouches.push({ pad, track, along: best.along, atEnd: best.along < pad.size / 2 + SAME || best.along > length - pad.size / 2 - SAME });
    }
  }
  const trackTouches: CopperTouch['tracks'][number][] = [];
  tracks.forEach((a, i) => {
    const aPieces = piecesOf(a);
    const aLength = aPieces.reduce((sum, piece) => sum + piece.long, 0);
    for (const b of tracks.slice(i + 1)) {
      const bPieces = piecesOf(b);
      const bLength = bPieces.reduce((sum, piece) => sum + piece.long, 0);
      let best: { alongA: number; alongB: number; apart: number } | undefined;
      for (const p of aPieces) {
        for (const q of bPieces) {
          const near = nearestBetween(p.a, p.b, q.a, q.b);
          if (near.apart < (a.width + b.width) / 2 && (!best || near.apart < best.apart)) best = { alongA: p.from + near.ta * p.long, alongB: q.from + near.tb * q.long, apart: near.apart };
        }
      }
      if (!best) continue;
      const endOf = (along: number, length: number, width: number) => along < width + SAME || along > length - width - SAME;
      trackTouches.push({ a, b, alongA: best.alongA, alongB: best.alongB, atEnd: endOf(best.alongA, aLength, b.width) || endOf(best.alongB, bLength, a.width) });
    }
  });
  const padPads: (readonly [PcbPad, PcbPad])[] = [];
  pads.forEach((pad, i) => {
    for (const other of pads.slice(i + 1)) if (Math.hypot(pad.at.x - other.at.x, pad.at.y - other.at.y) < (pad.size + other.size) / 2) padPads.push([pad, other]);
  });
  return { pads: padTouches, tracks: trackTouches, padPads };
}

/** A join in a PCB's copper: between two of its places (`n3`), or a leg and its pad's place; for a track, which. */
export interface IslandLink {
  readonly a: PinRef | { readonly node: string };
  readonly b: PinRef | { readonly node: string };
  readonly ohms: number;
  readonly track?: string;
}

/** One island of a PCB's copper: what's joined in it (its legs, soldered), and how. */
export interface Island {
  readonly links: readonly IslandLink[];
  /** The legs it joins (soldered to its pads), and every pad on it, soldered or not. */
  readonly pins: readonly PinRef[];
  readonly pads: readonly PinRef[];
  readonly tracks: readonly string[];
}

/** A PCB's copper, island by island (those with any copper on them: a pad alone is an island of its own). */
export function islandsOf(board: Pick<Board, 'parts'>, doc: CircuitBoardDoc): Island[] {
  const tracks = doc.tracks ?? [];
  const pads = padsOf(board, doc);
  const touch = touchingOn(board, doc);

  // Places: each pad's, and along each track, where something meets it and where it bends. Those that are the same
  // place (a track touching a pad there, two tracks touching) are made one.
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    let at = id;
    for (let up = parent.get(at); up !== undefined && up !== at; up = parent.get(at)) at = up;
    return at;
  };
  const join = (a: string, b: string) => {
    const [ra, rb] = [root(a), root(b)];
    if (ra !== rb) parent.set(rb, ra);
  };
  for (const pad of pads) parent.set(`pad:${padKey(pad.ref)}`, `pad:${padKey(pad.ref)}`);
  const stops = new Map<string, { along: number; place: string }[]>();
  const stop = (track: Track, along: number, place: string) => {
    if (!parent.has(place)) parent.set(place, place);
    stops.set(track.id, [...(stops.get(track.id) ?? []), { along, place }]);
  };
  for (const track of tracks) {
    // Its bends and ends.
    let along = 0;
    track.points.forEach((point, i) => {
      if (i > 0) along += Math.hypot(point.x - track.points[i - 1].x, point.y - track.points[i - 1].y);
      stop(track, along, `${track.id}#${String(i)}`);
    });
  }
  for (const one of touch.pads) stop(one.track, one.along, `pad:${padKey(one.pad.ref)}`);
  touch.tracks.forEach((one, i) => {
    const place = `x${String(i)}`;
    stop(one.a, one.alongA, place);
    stop(one.b, one.alongB, place);
  });
  for (const [a, b] of touch.padPads) join(`pad:${padKey(a.ref)}`, `pad:${padKey(b.ref)}`);

  // Each track's copper between each two of its places, along it.
  const pieces: { a: string; b: string; ohms: number; track: string }[] = [];
  for (const track of tracks) {
    const along = [...(stops.get(track.id) ?? [])].sort((p, q) => p.along - q.along);
    for (let i = 1; i < along.length; i++) {
      const long = along[i].along - along[i - 1].along;
      if (long < SAME) join(along[i - 1].place, along[i].place);
      else pieces.push({ a: along[i - 1].place, b: along[i].place, ohms: trackPieceOhms(track.width, long), track: track.id });
    }
  }

  // The islands: places joined by copper.
  const island = new Map<string, string>();
  const groups = new Map<string, string>();
  const group = (place: string): string => {
    let at = root(place);
    for (let up = groups.get(at); up !== undefined && up !== at; up = groups.get(at)) at = up;
    return at;
  };
  for (const place of parent.keys()) groups.set(root(place), root(place));
  for (const piece of pieces) {
    const [ga, gb] = [group(piece.a), group(piece.b)];
    if (ga !== gb) groups.set(gb, ga);
  }
  for (const place of parent.keys()) island.set(place, group(place));

  // Each island's places, numbered, its pieces between them, and its soldered legs on its pads.
  const byIsland = new Map<string, { links: IslandLink[]; pins: PinRef[]; pads: PinRef[]; tracks: Set<string> }>();
  const of = (place: string) => {
    const id = island.get(place) ?? place;
    let entry = byIsland.get(id);
    if (!entry) {
      entry = { links: [], pins: [], pads: [], tracks: new Set() };
      byIsland.set(id, entry);
    }
    return entry;
  };
  const numbers = new Map<string, string>();
  const nodeOf = (place: string) => {
    const at = root(place);
    let name = numbers.get(at);
    if (name === undefined) {
      name = `n${String(numbers.size)}`;
      numbers.set(at, name);
    }
    return { node: name };
  };
  for (const piece of pieces) {
    if (root(piece.a) === root(piece.b)) continue;
    const entry = of(piece.a);
    entry.links.push({ a: nodeOf(piece.a), b: nodeOf(piece.b), ohms: piece.ohms, track: piece.track });
    entry.tracks.add(piece.track);
  }
  for (const track of tracks) of(`${track.id}#0`).tracks.add(track.id);
  for (const pad of pads) {
    const place = `pad:${padKey(pad.ref)}`;
    const entry = of(place);
    entry.pads.push(pad.ref);
    if (!pad.soldered) continue;
    entry.links.push({ a: pad.ref, b: nodeOf(place), ohms: LEAST_OHMS });
    entry.pins.push(pad.ref);
  }
  return [...byIsland.values()].map((entry) => ({ links: entry.links, pins: entry.pins, pads: entry.pads, tracks: [...entry.tracks] }));
}
