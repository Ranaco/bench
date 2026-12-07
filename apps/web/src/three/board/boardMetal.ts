/**
 * What joins a circuit board's holes, inside it or under it, as the x-ray lens shows it (BoardScene.dressSlab): the
 * metal a lead goes into, and what that metal runs on to.
 *
 *   A breadboard: under each column's five holes (A–E, and F–J) one spring clip, phosphor bronze, nickel plated
 *     (BusBoard's datasheets: layout/breadboard.ts), its fingers gripping each lead and its floor joining the five;
 *     under each power rail one clip the whole rail long, as BB830's drawing of its insides shows.
 *     The clips' sizes aren't printed by any maker: CLIP's are Bench's, drawn to sit in the board's 8.5 mm with room
 *     for the plastic over them and the backing under them.
 *   A stripboard: its copper strips on the underside, in pieces between its cuts, as wide as the top's are painted.
 *   A perfboard: a copper pad round each hole, on its own.
 *   A PCB: its tracks.
 *
 * Copper on a board is 1 oz, 34.8 µm thick (layout/copper.ts): far too thin to see from the side, so it's drawn
 * thicker (COPPER).
 */
import * as THREE from 'three';
import { columnX, PITCH, railColumns, railY, RAILS, rowY, type Row } from '../../layout/breadboard';
import { boardThickness, breadboardShape, stripsAlongRows } from '../../layout/boards';
import type { CircuitBoardDoc } from '../../layout/doc';
import { drawn, type Size } from '../core/units';
import { UNITS_PER_MM } from './scale';

/**
 * A breadboard's spring clips: drawn (see above). Each is drawn as the channel its fingers make, two walls and a
 * floor the length of its holes, so one clip's holes read as joined and the next clip's as apart.
 */
export const CLIP = {
  wide: drawn(1.1, 'a clip, across: between its two walls of fingers, a lead and a little more'),
  past: drawn(0.9, 'how far a clip runs on past its end holes'),
  metal: drawn(0.2, 'the clip’s metal, thick'),
  tall: drawn(3.5, 'its walls, tall'),
  under: drawn(1.4, 'from the board’s top down to the clips: the plastic over them'),
} as const satisfies Record<string, Size>;

/** Copper on a board, as thick as it's drawn: 1 oz is 34.8 µm, which no one would see. */
export const COPPER = drawn(0.12, 'copper, thick, drawn: 1 oz is 34.8 µm');
/** How far a joint's solder stands proud of the board's underside, drawn. */
export const SOLDER = drawn(0.6, 'a solder joint, proud of the copper, drawn: no sheet gives its shape');
/** A perfboard's pad, across, as the top's painting has it. */
const PAD = 1.8;
/** A stripboard's strips, across, as the top's painting has them: the gap between two is 0.6 mm. */
const STRIP_GAP = 0.6;
/** How many sides a round thing (a pad, a track's corner) is drawn with. */
const ROUND = 12;

/** A box in a board's own millimetres: x and y across its face (as the 2D board's), z up from its underside. */
export interface MetalBox {
  readonly kind: 'box';
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly z: readonly [number, number];
}

/** An upright prism: a flat shape (its corners, in the board's x and y, in order round it) between two heights. */
export interface MetalPrism {
  readonly kind: 'prism';
  readonly corners: readonly { readonly x: number; readonly y: number }[];
  readonly z: readonly [number, number];
}

export type MetalPiece = MetalBox | MetalPrism;

/** The pieces of one strip of metal: what one strip of a board (joined holes) is drawn with. */
export interface MetalStrip {
  readonly pieces: readonly MetalPiece[];
}

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): MetalBox => ({
  kind: 'box',
  x: [Math.min(x0, x1), Math.max(x0, x1)],
  y: [Math.min(y0, y1), Math.max(y0, y1)],
  z: [z0, z1],
});

const round = (x: number, y: number, r: number, z0: number, z1: number): MetalPrism => ({
  kind: 'prism',
  corners: Array.from({ length: ROUND }, (_, i) => ({ x: x + r * Math.cos((i / ROUND) * 2 * Math.PI), y: y + r * Math.sin((i / ROUND) * 2 * Math.PI) })),
  z: [z0, z1],
});

/** Every strip of metal in a board, in its own millimetres. A board with none (an empty PCB) has none. */
export function metalStrips(doc: CircuitBoardDoc): MetalStrip[] {
  switch (doc.kind) {
    case 'breadboard':
      return breadboardClips(doc);
    case 'stripboard':
      return [...stripboardCopper(doc), ...solderOn(doc)];
    case 'perfboard': {
      const strips: MetalStrip[] = [];
      for (let row = 1; row <= Math.round(doc.height / PITCH); row++) {
        for (let column = 1; column <= Math.round(doc.width / PITCH); column++) {
          strips.push({ pieces: [round((column - 0.5) * PITCH, (row - 0.5) * PITCH, PAD / 2, 0, COPPER.mm)] });
        }
      }
      return [...strips, ...solderOn(doc)];
    }
    case 'chassis':
      return [];
    case 'pcb': {
      const top = boardThickness(doc);
      return (doc.tracks ?? []).map((track) => {
        const points = track.points.map((p) => ({ x: p.x - doc.x, y: p.y - doc.y }));
        const half = track.width / 2;
        const pieces: MetalPiece[] = points.map((p) => round(p.x, p.y, half, top - COPPER.mm, top));
        for (let i = 1; i < points.length; i++) {
          const [a, b] = [points[i - 1], points[i]];
          const length = Math.hypot(b.x - a.x, b.y - a.y);
          if (length < 1e-9) continue;
          const [nx, ny] = [(-(b.y - a.y) / length) * half, ((b.x - a.x) / length) * half];
          pieces.push({
            kind: 'prism',
            corners: [
              { x: a.x + nx, y: a.y + ny },
              { x: b.x + nx, y: b.y + ny },
              { x: b.x - nx, y: b.y - ny },
              { x: a.x - nx, y: a.y - ny },
            ],
            z: [top - COPPER.mm, top],
          });
        }
        return { pieces };
      });
    }
  }
}

/** A breadboard's clips: one under each column's five holes on either side of the channel, and one along each rail. */
function breadboardClips(doc: CircuitBoardDoc): MetalStrip[] {
  const shape = breadboardShape(doc);
  const across = doc.width >= doc.height;
  const top = boardThickness(doc) - CLIP.under.mm;
  const bottom = top - CLIP.tall.mm;
  const { wide, past, metal } = { wide: CLIP.wide.mm, past: CLIP.past.mm, metal: CLIP.metal.mm };
  // Worked out lying long side across (`along` its length, `out` across it), then put as the board lies: standing,
  // it's turned a quarter clockwise, as layout/boards.ts holesOn turns it.
  const put = (along0: number, along1: number, out0: number, out1: number, z0: number, z1: number) =>
    across ? box(along0, along1, out0, out1, z0, z1) : box(doc.width - out0, doc.width - out1, along0, along1, z0, z1);
  /** A clip under `holes`, which run along the board's length (`runsAlong`) or across it, at `at` the other way. */
  const clip = (holes: readonly number[], at: number, runsAlong: boolean): MetalStrip => {
    const [first, last] = [Math.min(...holes), Math.max(...holes)];
    const pieces: MetalPiece[] = [];
    const piece = (lengthwise: readonly [number, number], sideways: readonly [number, number], z0: number, z1: number) =>
      runsAlong ? put(lengthwise[0], lengthwise[1], sideways[0], sideways[1], z0, z1) : put(sideways[0], sideways[1], lengthwise[0], lengthwise[1], z0, z1);
    const length = [first - past, last + past] as const;
    // Its floor, joining them all, and a wall of fingers either side of the leads.
    pieces.push(piece(length, [at - wide / 2 - metal, at + wide / 2 + metal], bottom, bottom + metal));
    for (const side of [-1, 1]) {
      const inner = at + side * (wide / 2);
      pieces.push(piece(length, [inner, inner + side * metal], bottom, top));
    }
    return { pieces };
  };
  const strips: MetalStrip[] = [];
  const sides: readonly (readonly Row[])[] = [
    ['a', 'b', 'c', 'd', 'e'],
    ['f', 'g', 'h', 'i', 'j'],
  ];
  for (let column = 1; column <= shape.columns; column++) {
    for (const rows of sides) strips.push(clip(rows.map((row) => rowY(shape, row)), columnX(shape, column), false));
  }
  if (shape.rails) {
    const holes = railColumns(shape).map((column) => columnX(shape, column));
    for (const rail of RAILS) strips.push(clip(holes, railY(shape, rail), true));
  }
  return strips;
}

/**
 * A board's solder, on its underside over its copper (layout/solder.ts): a blob on each soldered hole, as wide as its
 * pad, and a bar across each bridge's two. Drawn: a joint's shape is Bench's (SOLDER).
 */
function solderOn(doc: CircuitBoardDoc): MetalStrip[] {
  const at = (id: string) => {
    const [row, column] = id.split(':').map(Number);
    return { x: (column - 0.5) * PITCH, y: (row - 0.5) * PITCH };
  };
  const bottom = -SOLDER.mm;
  const blobs = (doc.joints ?? []).map((id) => ({ pieces: [round(at(id).x, at(id).y, PAD / 2 + 0.05, bottom, COPPER.mm)] }));
  const bridges = (doc.bridges ?? []).map((bridge) => {
    const [p, q] = bridge.split('|').map(at);
    const half = PAD / 2 - 0.05;
    return { pieces: [box(Math.min(p.x, q.x) - half, Math.max(p.x, q.x) + half, Math.min(p.y, q.y) - half, Math.max(p.y, q.y) + half, bottom, COPPER.mm)] };
  });
  return [...blobs, ...bridges];
}

/** A stripboard's copper, on its underside: each strip in pieces between its cuts, as its top is painted. */
function stripboardCopper(doc: CircuitBoardDoc): MetalStrip[] {
  const columns = Math.round(doc.width / PITCH);
  const rows = Math.round(doc.height / PITCH);
  const cuts = new Set(doc.cuts ?? []);
  const alongRows = stripsAlongRows(doc);
  const [lines, along] = alongRows ? [rows, columns] : [columns, rows];
  const strips: MetalStrip[] = [];
  for (let line = 1; line <= lines; line++) {
    let from = 1;
    for (let at = 1; at <= along + 1; at++) {
      const id = alongRows ? `${String(line)}:${String(at)}` : `${String(at)}:${String(line)}`;
      if (at <= along && !cuts.has(id)) continue;
      if (at > from) {
        const [start, end] = [(from - 1) * PITCH + STRIP_GAP / 2, (at - 1) * PITCH - STRIP_GAP / 2];
        const [side0, side1] = [(line - 1) * PITCH + STRIP_GAP / 2, line * PITCH - STRIP_GAP / 2];
        strips.push({ pieces: [alongRows ? box(start, end, side0, side1, 0, COPPER.mm) : box(side0, side1, start, end, 0, COPPER.mm)] });
      }
      from = at + 1;
    }
  }
  return strips;
}

/**
 * A board's metal as one geometry, in the scene's units about the middle of its slab (slabs.ts slabFor): a board's x
 * the scene's x, its y the scene's z, up the scene's y. Undefined if it has none.
 */
export function metalFor(doc: CircuitBoardDoc): THREE.BufferGeometry | undefined {
  const strips = metalStrips(doc);
  if (strips.length === 0) return undefined;
  const thick = boardThickness(doc);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const at = (x: number, y: number, z: number): [number, number, number] => [(x - doc.width / 2) * UNITS_PER_MM, (z - thick / 2) * UNITS_PER_MM, (y - doc.height / 2) * UNITS_PER_MM];
  /** A flat face through `corners` (in the scene's units, counter-clockwise seen from outside, which `normal` is). */
  const face = (corners: readonly (readonly [number, number, number])[], normal: readonly [number, number, number]) => {
    const start = positions.length / 3;
    for (const corner of corners) {
      positions.push(...corner);
      normals.push(...normal);
    }
    for (let i = 1; i + 1 < corners.length; i++) indices.push(start, start + i, start + i + 1);
  };
  for (const strip of strips) {
    for (const piece of strip.pieces) {
      const corners =
        piece.kind === 'box'
          ? [
              { x: piece.x[0], y: piece.y[0] },
              { x: piece.x[1], y: piece.y[0] },
              { x: piece.x[1], y: piece.y[1] },
              { x: piece.x[0], y: piece.y[1] },
            ]
          : piece.corners;
      prism(corners, piece.z, at, face);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * An upright prism's faces: its top, its underside and its sides. The corners go either way round; they're put the
 * way that has every face's front outward.
 */
function prism(
  given: readonly { readonly x: number; readonly y: number }[],
  [z0, z1]: readonly [number, number],
  at: (x: number, y: number, z: number) => [number, number, number],
  face: (corners: readonly (readonly [number, number, number])[], normal: readonly [number, number, number]) => void,
): void {
  // Round the way that, seen from above in the scene (its y up, the board's y its z), goes clockwise: the board's x
  // to its y. Twice the area, in the board's x and y, is then above nought.
  let area = 0;
  for (let i = 0; i < given.length; i++) {
    const [p, q] = [given[i], given[(i + 1) % given.length]];
    area += p.x * q.y - q.x * p.y;
  }
  const corners = area > 0 ? given : [...given].reverse();
  // Seen from above, counter-clockwise in the scene is the other way round from the board's: the top's corners
  // backwards, the underside's as they are.
  face(
    [...corners].reverse().map((c) => at(c.x, c.y, z1)),
    [0, 1, 0],
  );
  face(
    corners.map((c) => at(c.x, c.y, z0)),
    [0, -1, 0],
  );
  for (let i = 0; i < corners.length; i++) {
    const [p, q] = [corners[i], corners[(i + 1) % corners.length]];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 1e-9) continue;
    // Outward, square to the side: going round with the area above nought, the outside is on the right.
    const normal: [number, number, number] = [(q.y - p.y) / length, 0, -(q.x - p.x) / length];
    face([at(p.x, p.y, z0), at(p.x, p.y, z1), at(q.x, q.y, z1), at(q.x, q.y, z0)], normal);
  }
}
