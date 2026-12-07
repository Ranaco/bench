import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD } from './board';
import { pinAt } from './catalog';
import { ledLoop, partOf, place } from './fixtures';
import { hasTwoEnds, switchWires } from './ends';
import { BoardSim } from '../sim';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { addCircuitBoard, layoutOf } from '../layout/doc';
import { holeUnder, placeWhere } from '../layout/mount';

const amps = (board: Parameters<BoardSim['sync']>[0], led: string) => {
  const sim = new BoardSim();
  sim.sync(board);
  return partOf(sim, led).amps ?? 0;
};

describe('switching the wires at a part’s ends', () => {
  it('puts right an LED wired the wrong way round', () => {
    const loop = ledLoop(330);
    const right = amps(loop.board, loop.led);
    expect(right).toBeGreaterThan(0.02);
    // Wired backwards, it stays dark; switched, it lights as it did.
    const backwards = switchWires(loop.board, [loop.led]);
    expect(amps(backwards, loop.led)).toBeLessThan(1e-6);
    const fixed = switchWires(backwards, [loop.led]);
    expect(Math.abs(amps(fixed, loop.led) - right) / right).toBeLessThan(1e-6);
    expect(fixed.wires.map((w) => [w.a, w.b])).toEqual(loop.board.wires.map((w) => [w.a, w.b]));
  });

  it('is followed by a circuit already running: the wires come out and go back in between their new ends', () => {
    const loop = ledLoop(330);
    const sim = new BoardSim();
    const backwards = switchWires(loop.board, [loop.led]);
    sim.sync(backwards);
    expect(partOf(sim, loop.led).amps ?? 0).toBeLessThan(1e-6);
    sim.sync(switchWires(backwards, [loop.led]));
    expect(partOf(sim, loop.led).amps ?? 0).toBeGreaterThan(0.02);
  });

  it('only switches parts with two ends', () => {
    expect(hasTwoEnds('led')).toBe(true);
    expect(hasTwoEnds('battery')).toBe(true);
    expect(hasTwoEnds('esp32')).toBe(false);
    const chip = place(EMPTY_BOARD, 'esp32');
    expect(switchWires(chip.board, [chip.id])).toBe(chip.board);
  });

  it('turns a part on a breadboard end for end: each leg into the hole the other was in', () => {
    const { board: base } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 });
    const added = place(base, 'led');
    const board = placeWhere(added.board, added.id, { x: 80 * UNITS_PER_MM, y: 14.4 * UNITS_PER_MM });
    const doc = layoutOf(board).boards[0];
    const holeOf = (b: typeof board, pin: string) => {
      const part = b.parts.find((p) => p.id === added.id) ?? b.parts[0];
      const at = pinAt(part, pin);
      return holeUnder(doc, { x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT })?.id;
    };
    const [anode, cathode] = [holeOf(board, 'anode'), holeOf(board, 'cathode')];
    expect(anode).toBeDefined();
    const switched = switchWires(board, [added.id]);
    expect([holeOf(switched, 'anode'), holeOf(switched, 'cathode')]).toEqual([cathode, anode]);
  });
});
