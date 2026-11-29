/**
 * The AA packs in 3D: every cell inside the sizes Energizer's E91 datasheet prints, the cells head to tail in one chain
 * from the + terminal to the −, and both terminals at the same end.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { battery } from '../../kinds/battery/model';
import { boxOf } from '../core/model';
import { buildAaPack, cellPlaces, type AaPackModel } from './buildAaPack';
import { CELL, CELL_INSIDE, E91, E91_RANGES, PACK } from './e91';
import { AA_INFO, AA_PIECES } from './pieces';

const within = (value: number, [least, most]: readonly [number, number]) => value >= least - 1e-4 && value <= most + 1e-4;
const meshesOf = (model: AaPackModel, piece: string) => model.pickables.filter((mesh) => model.pieceOf(mesh) === piece);

/** The box round the corners of a piece's meshes that are within `reach` of an axis along z through (x, y). */
function boxRound(model: AaPackModel, piece: string, x: number, y: number, reach: number): THREE.Box3 {
  const box = new THREE.Box3();
  const at = new THREE.Vector3();
  model.root.updateWorldMatrix(true, true);
  for (const mesh of meshesOf(model, piece)) {
    const corners = mesh.geometry.getAttribute('position');
    for (let i = 0; i < corners.count; i++) {
      // In the builder's own frame: the model moves it so the + terminal's tip is the origin.
      at.fromBufferAttribute(corners, i);
      if (Math.hypot(at.x - x, at.y - y) <= reach) box.expandByPoint(at);
    }
  }
  return box;
}

describe.each([2, 4] as const)('a pack of %i AA cells', (count) => {
  const places = cellPlaces(count);

  it('has every cell inside the E91’s printed sizes: 13.70–14.50 across, 49.50–50.50 long with its nub', () => {
    const model = buildAaPack(count);
    expect(places).toHaveLength(count);
    for (const { x, y } of places) {
      const cell = boxRound(model, 'cells', x, y, E91.across.mm / 2 + 0.01);
      const size = cell.getSize(new THREE.Vector3());
      expect(within(size.x, E91_RANGES.across), `across ${String(size.x)}`).toBe(true);
      expect(within(size.y, E91_RANGES.across), `across ${String(size.y)}`).toBe(true);
      expect(within(size.z, E91_RANGES.long), `long ${String(size.z)}`).toBe(true);
      expect(size.z).toBeCloseTo(E91.long.mm, 4);
    }
    model.dispose();
  });

  it('gives each cell a nub on one end only: 5.5 mm across at most, 1 mm high at least', () => {
    const model = buildAaPack(count);
    for (const { x, y, plusNear } of places) {
      // What's of the cell within the nub's width of its axis, against the whole of it: the nub is what sticks out.
      const whole = boxRound(model, 'cells', x, y, E91.across.mm / 2 + 0.01);
      const body = boxRound(model, 'cells', x, y, E91.across.mm / 2 + 0.01);
      body.makeEmpty();
      const at = new THREE.Vector3();
      for (const mesh of meshesOf(model, 'cells')) {
        const corners = mesh.geometry.getAttribute('position');
        for (let i = 0; i < corners.count; i++) {
          at.fromBufferAttribute(corners, i);
          const off = Math.hypot(at.x - x, at.y - y);
          if (off > E91.nubAcross.mm / 2 + 0.01 && off <= E91.across.mm / 2 + 0.01) body.expandByPoint(at);
        }
      }
      const nubNear = body.min.z - whole.min.z;
      const nubFar = whole.max.z - body.max.z;
      expect(plusNear ? nubNear : nubFar, 'the nub').toBeGreaterThanOrEqual(1 - 1e-4);
      expect(plusNear ? nubFar : nubNear, 'the flat end').toBeCloseTo(0, 4);
    }
    expect(E91.nubAcross.mm).toBeLessThanOrEqual(5.5);
    model.dispose();
  });

  it('lays its cells head to tail, so the current goes through each in turn and both terminals are at one end', () => {
    for (const [i, cell] of places.entries()) {
      if (i > 0) expect(cell.plusNear, `cell ${String(i + 1)}`).toBe(!places[i - 1].plusNear);
      // Each cell is one step from the one before: beside it, or above it.
      if (i > 0) expect(Math.hypot(cell.x - places[i - 1].x, cell.y - places[i - 1].y)).toBeCloseTo(PACK.pitch.mm, 6);
    }
    expect(places[0].plusNear, 'the first cell’s nub is at the terminals’ end').toBe(true);
    expect(places[places.length - 1].plusNear, 'and the last cell’s flat end').toBe(false);
    // No two cells in one place.
    expect(new Set(places.map((cell) => `${String(cell.x)},${String(cell.y)}`)).size).toBe(count);
  });

  it('has its + terminal’s tip at the origin, the − one cell along x, both pointing out of the same end', () => {
    const model = buildAaPack(count);
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(battery.pins.map((pin) => pin.id).sort());
    expect(model.pins.map((pin) => [pin.id, ...pin.at, ...pin.direction])).toEqual([
      ['plus', 0, 0, 0, 0, 0, -1],
      ['minus', PACK.pitch.mm, 0, 0, 0, 0, -1],
    ]);
    // Nothing of the pack reaches past its terminals' tips, and each tip is the end of its own terminal.
    model.root.updateWorldMatrix(true, true);
    const all = boxOf(model);
    expect(all.min.z).toBeCloseTo(0, 4);
    for (const [piece, x] of [
      ['plusTerminal', 0],
      ['minusTerminal', PACK.pitch.mm],
    ] as const) {
      const terminal = new THREE.Box3();
      for (const mesh of meshesOf(model, piece)) terminal.expandByObject(mesh);
      expect(terminal.min.z, piece).toBeCloseTo(0, 4);
      expect(terminal.min.x, piece).toBeLessThan(x);
      expect(terminal.max.x, piece).toBeGreaterThan(x);
    }
    model.dispose();
  });

  it('has a cathode ring, an anode and a collector in every cell, inside its can, the collector in from the flat end', () => {
    const model = buildAaPack(count);
    const can = E91.across.mm / 2 - CELL.label.mm;
    // Near enough a cell's axis to be that cell's, and not its neighbour's.
    const reach = E91.across.mm / 2 + 0.01;
    for (const place of places) {
      const [cell, cathode, anode, collector] = ['cells', 'cathode', 'anode', 'collector'].map((piece) => boxRound(model, piece, place.x, place.y, reach));
      for (const [name, inside] of [['cathode', cathode], ['anode', anode], ['collector', collector]] as const) {
        expect(cell.containsBox(inside), name).toBe(true);
        // Inside the can's steel, not just the label.
        expect((inside.max.x - inside.min.x) / 2, name).toBeLessThanOrEqual(can - CELL_INSIDE.canWall.mm + 1e-4);
      }
      // The anode is inside the cathode's hole, with room for the separator.
      expect((anode.max.x - anode.min.x) / 2).toBeLessThan(CELL_INSIDE.cathodeHole.mm / 2);
      // The collector's head is just under the flat end's cover: the end away from the nub.
      const nubAt = place.plusNear ? cell.min.z : cell.max.z;
      const flatAt = place.plusNear ? cell.max.z : cell.min.z;
      const headAt = place.plusNear ? collector.max.z : collector.min.z;
      expect(Math.abs(headAt - flatAt)).toBeCloseTo(CELL_INSIDE.cover.mm, 4);
      expect(Math.abs(headAt - nubAt)).toBeGreaterThan(E91.long.mm - 1);
      // And it runs most of the way down the anode, without reaching the + end.
      expect(collector.max.z - collector.min.z).toBeCloseTo(CELL_INSIDE.collectorLong.mm - CELL_INSIDE.cover.mm, 4);
    }
    model.dispose();
  });

  it('explains every piece, says where its shape comes from, and has something to point at for each', () => {
    const model = buildAaPack(count);
    expect(model.pieces).toEqual(AA_PIECES);
    for (const piece of AA_PIECES) {
      expect(AA_INFO[piece].does.length, piece).toBeGreaterThan(20);
      expect(AA_INFO[piece].source.length, piece).toBeGreaterThan(20);
      expect(meshesOf(model, piece).length, piece).toBeGreaterThan(0);
    }
    // Few meshes, however many cells: what's drawn together is drawn in few goes.
    // The labels and the cans, the holder, the strips, the two terminals; then the cathodes, the anodes, the collectors.
    expect(model.pickables).toHaveLength(9);
    model.dispose();
  });
});

describe('the two packs', () => {
  it('are the same but for a second row of cells: twice as high, no wider or longer', () => {
    const [two, four] = [buildAaPack(2), buildAaPack(4)];
    const [small, big] = [boxOf(two).getSize(new THREE.Vector3()), boxOf(four).getSize(new THREE.Vector3())];
    expect(big.x).toBeCloseTo(small.x, 6);
    expect(big.z).toBeCloseTo(small.z, 6);
    expect(big.y - small.y).toBeCloseTo(PACK.pitch.mm, 6);
    two.dispose();
    four.dispose();
  });
});
