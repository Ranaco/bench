import { describe, expect, it } from 'vitest';
import { addWire, connect, EMPTY_BOARD } from '../builder/board';
import { place } from '../builder/fixtures';
import { liveTarget, measure, type MeterState } from '../builder/meter';
import { BoardSim } from '../sim';
import { UNITS_PER_MM } from '../three/board/scale';
import { holesOn } from './boards';
import { addCircuitBoard, layoutOf, removeCircuitBoards } from './doc';

/** A breadboard with a 9 V battery's + wired into hole A10, its − grounded. */
function batteryOnBoard() {
  const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 });
  const battery = place(base, 'battery', -300, 0);
  const ground = place(battery.board, 'ground', -300, 200);
  const doc = layoutOf(ground.board).boards[0];
  const a10 = holesOn(doc).find((hole) => hole.id === 'a10') ?? holesOn(doc)[0];
  let board = connect(ground.board, { hole: { board: id, hole: a10.id, at: { x: a10.at.x * UNITS_PER_MM, y: a10.at.y * UNITS_PER_MM } } }, { pin: { part: battery.id, pin: 'plus' } }).board;
  board = addWire(board, { part: battery.id, pin: 'minus' }, { part: ground.id, pin: 'pin' });
  return { board, id, battery: battery.id };
}

const read = (board: ReturnType<typeof batteryOnBoard>['board'], meter: MeterState) => {
  const sim = new BoardSim();
  sim.sync(board);
  return measure(meter, board, sim.getSnapshot());
};

describe('a voltmeter lead pushed into a breadboard hole', () => {
  it('reads the voltage of everything its strip joins, from an empty hole in that strip', () => {
    const { board, id, battery } = batteryOnBoard();
    // E10 is empty, but in the same five as A10, where the battery's + is.
    const reading = read(board, { mode: 'volts', leads: { red: { kind: 'hole', board: id, hole: 'e10' }, black: { kind: 'pin', pin: { part: battery, pin: 'minus' } } } });
    expect(typeof reading).toBe('object');
    if (typeof reading === 'object') {
      expect(reading.value).toBeGreaterThan(9);
      expect(reading.what).toContain('row E, column 10');
    }
  });

  it('says so when its strip has nothing in it, rather than reading anything', () => {
    const { board, id, battery } = batteryOnBoard();
    // F10: across the channel, a different five, with nothing in them.
    const reading = read(board, { mode: 'volts', leads: { red: { kind: 'hole', board: id, hole: 'f10' }, black: { kind: 'pin', pin: { part: battery, pin: 'minus' } } } });
    expect(reading).toMatch(/nothing is plugged into that strip/);
  });

  it('comes off once its board is gone', () => {
    const { board, id } = batteryOnBoard();
    const target = { kind: 'hole', board: id, hole: 'e10' } as const;
    expect(liveTarget(board, target)).toBe(target);
    expect(liveTarget(removeCircuitBoards(board, [id]), target)).toBeUndefined();
  });
});
