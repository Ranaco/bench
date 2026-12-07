/** The metal inside a circuit board, as x-ray shows it: one piece for each strip of joined holes. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { breadboardShape, boardThickness, fitBoard, holesOn, type BoardKind } from '../../layout/boards';
import { railHoles } from '../../layout/breadboard';
import type { CircuitBoardDoc } from '../../layout/doc';
import { CLIP, COPPER, metalFor, metalStrips, type MetalPiece } from './boardMetal';
import { UNITS_PER_MM } from './scale';

const board = (kind: BoardKind, width: number, height: number, more: Partial<CircuitBoardDoc> = {}): CircuitBoardDoc => ({
  id: 'c1',
  label: 'X1',
  kind,
  ...fitBoard(kind, { x: 0, y: 0, width, height }),
  ...more,
});

/** Whether a piece's footprint covers a point of the board's face. */
function covers(piece: MetalPiece, x: number, y: number): boolean {
  if (piece.kind === 'box') return x >= piece.x[0] && x <= piece.x[1] && y >= piece.y[0] && y <= piece.y[1];
  const xs = piece.corners.map((c) => c.x);
  const ys = piece.corners.map((c) => c.y);
  return x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys);
}

describe('a circuit board’s metal', () => {
  it('is a breadboard’s clips: one under each five holes, one the length of each rail, every hole over its own', () => {
    for (const [width, height] of [
      [165.1, 54.6],
      [54.6, 165.1],
    ]) {
      const doc = board('breadboard', width, height);
      const shape = breadboardShape(doc);
      const strips = metalStrips(doc);
      expect(strips).toHaveLength(shape.columns * 2 + 4);
      // Each hole is over the clip of its own strip, and only that one: the clips are what joins the holes.
      const holes = holesOn(doc);
      const stripOf = new Map<string, number>();
      for (const hole of holes) {
        const bottom = strips.findIndex((strip) => strip.pieces.some((piece) => covers(piece, hole.at.x, hole.at.y)));
        expect(bottom).toBeGreaterThanOrEqual(0);
        const seen = stripOf.get(hole.strip);
        if (seen === undefined) stripOf.set(hole.strip, bottom);
        else expect(bottom).toBe(seen);
      }
      expect(new Set(stripOf.values()).size).toBe(stripOf.size);
      // A rail's clip runs the rail's whole length, past its first and last holes.
      const rail = strips.at(-1);
      const railed = holes.filter((hole) => hole.strip === 'bottom-');
      expect(railed).toHaveLength(railHoles(shape));
      const floor = rail?.pieces[0];
      expect(floor && railed.every((hole) => covers(floor, hole.at.x, hole.at.y))).toBe(true);
      expect(rail?.pieces).toHaveLength(3);
      // Inside the board: under its top, above its underside.
      for (const piece of strips.flatMap((strip) => strip.pieces)) {
        expect(piece.z[0]).toBeGreaterThan(0);
        expect(piece.z[1]).toBeLessThanOrEqual(boardThickness(doc) - CLIP.under.mm + 1e-9);
      }
    }
  });

  it('is a stripboard’s copper strips, broken where they’re cut', () => {
    const doc = board('stripboard', 12 * 2.54, 5 * 2.54);
    expect(metalStrips(doc)).toHaveLength(5);
    const cut = { ...doc, cuts: ['2:5', '4:9'] };
    const strips = metalStrips(cut);
    expect(strips).toHaveLength(7);
    // No copper under a cut hole; copper under every other.
    for (const hole of holesOn(cut)) {
      const under = strips.some((strip) => strip.pieces.some((piece) => covers(piece, hole.at.x, hole.at.y)));
      expect(under).toBe(!(cut.cuts.includes(hole.id)));
    }
    for (const piece of strips.flatMap((strip) => strip.pieces)) expect(piece.z).toEqual([0, COPPER.mm]);
  });

  it('has a board’s solder under it: a blob on each soldered hole, a bar across each bridge', () => {
    const plain = metalStrips(board('perfboard', 4 * 2.54, 3 * 2.54, { joints: [] }));
    const soldered = metalStrips(board('perfboard', 4 * 2.54, 3 * 2.54, { joints: ['1:1', '1:2', '3:4'], bridges: ['1:1|1:2'] }));
    expect(soldered.length - plain.length).toBe(4);
    const added = soldered.slice(plain.length).flatMap((strip) => strip.pieces);
    // Proud of the copper side, under the board.
    for (const piece of added) expect(piece.z[0]).toBeLessThan(0);
    // The bridge's bar covers both its holes.
    const bar = added.at(-1);
    expect(bar && covers(bar, 1.27, 1.27) && covers(bar, 3.81, 1.27)).toBe(true);
  });

  it('is a perfboard’s pads, one round each hole; and a PCB’s tracks', () => {
    expect(metalStrips(board('perfboard', 4 * 2.54, 3 * 2.54))).toHaveLength(12);
    const pcb = board('pcb', 30, 20, { tracks: [{ id: 't1', from: { part: 'p1', pin: 'a' }, to: { part: 'p2', pin: 'b' }, width: 0.5, points: [{ x: 5, y: 5 }, { x: 20, y: 5 }, { x: 20, y: 15 }] }] });
    const [track] = metalStrips(pcb);
    // A round at each of its three points, and a run between each two.
    expect(track.pieces).toHaveLength(5);
    expect(metalStrips(board('pcb', 30, 20))).toEqual([]);
  });

  it('comes as one geometry inside the slab, every face’s front outwards', () => {
    const doc = board('breadboard', 45.7, 54.6);
    const geometry = metalFor(doc);
    if (!geometry) throw new Error('no metal');
    geometry.computeBoundingBox();
    const box = geometry.boundingBox ?? new THREE.Box3();
    const [w, t, h] = [doc.width * UNITS_PER_MM, boardThickness(doc) * UNITS_PER_MM, doc.height * UNITS_PER_MM];
    expect(box.min.x).toBeGreaterThanOrEqual(-w / 2);
    expect(box.max.x).toBeLessThanOrEqual(w / 2);
    expect(box.min.y).toBeGreaterThanOrEqual(-t / 2);
    expect(box.max.y).toBeLessThanOrEqual(t / 2);
    expect(box.min.z).toBeGreaterThanOrEqual(-h / 2);
    expect(box.max.z).toBeLessThanOrEqual(h / 2);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const index = geometry.getIndex();
    if (!index) throw new Error('no index');
    const v = (i: number) => new THREE.Vector3().fromBufferAttribute(position, i);
    for (let k = 0; k < index.count; k += 3) {
      const [a, b, c] = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
      const front = new THREE.Vector3().crossVectors(v(b).sub(v(a)), v(c).sub(v(a)));
      expect(front.dot(new THREE.Vector3().fromBufferAttribute(normal, a))).toBeGreaterThan(0);
    }
  });
});
