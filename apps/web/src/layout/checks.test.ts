import { describe, expect, it } from 'vitest';
import { addWire, connect, EMPTY_BOARD, type Board, type PinRef } from '../builder/board';
import { holePoint, place } from '../builder/fixtures';
import { UNITS_PER_MM } from '../three/board/scale';
import { boardChecks } from './checks';
import { addCircuitBoard, layoutOf } from './doc';
import { placeWhere } from './mount';

function breadboard(): Board {
  return addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 }).board;
}

function intoHole(board: Board, pin: PinRef, hole: string): Board {
  return connect(board, { pin }, { hole: { board: layoutOf(board).boards[0].id, hole, at: holePoint(board, hole) } }).board;
}

describe('the checks on a circuit board', () => {
  it('find nothing on a board built right', () => {
    const added = place(breadboard(), 'resistor');
    const board = placeWhere(added.board, added.id, holePoint(added.board, 'c12'));
    expect(boardChecks(board)).toEqual([]);
  });

  it('find a part with all its legs in one strip: bypassed', () => {
    const added = place(breadboard(), 'led');
    const doc = layoutOf(added.board).boards[0];
    const c10 = holePoint(added.board, 'c10');
    // Stood up in column 10 by hand, its legs in C and D.
    const board = { ...added.board, parts: added.board.parts.map((p) => ({ ...p, onBoard: doc.id, x: c10.x, y: c10.y + 1.27 * UNITS_PER_MM })) };
    const [check] = boardChecks(board);
    expect(check.title).toBe('D1 is bypassed');
    expect(check.parts).toEqual([added.id]);
    expect(check.detail).toMatch(/Column 10, rows A–E/);
  });

  it('find a wire into a hole under a part’s body, and nothing for one beside it', () => {
    const stick = place(breadboard(), 'joystick');
    // Its header in row J, its 38 mm board over the rows above.
    const seated = placeWhere(stick.board, stick.id, holePoint(stick.board, 'j18'));
    expect(seated.parts.find((p) => p.id === stick.id)?.onBoard).toBeDefined();
    const resistor = place(seated, 'resistor', -300, 300);
    const clear = intoHole(resistor.board, { part: resistor.id, pin: 'a' }, 'j40');
    expect(boardChecks(clear)).toEqual([]);
    const under = intoHole(clear, { part: resistor.id, pin: 'b' }, 'e18');
    const [check] = boardChecks(under);
    expect(check.title).toBe('A wire goes into e18, under JS1');
    expect(check.parts[0]).toBe(stick.id);
  });

  it('find a battery whose ends meet through a strip: shorted', () => {
    const battery = place(breadboard(), 'battery', -300, 300);
    let board = intoHole(battery.board, { part: battery.id, pin: 'plus' }, 'a20');
    expect(boardChecks(board)).toEqual([]);
    board = intoHole(board, { part: battery.id, pin: 'minus' }, 'd20');
    expect(boardChecks(board).map((check) => check.title)).toEqual(['B1 is shorted']);
  });

  it('find a battery shorted by a wire from its + rail to its − rail, and say which wire', () => {
    const battery = place(breadboard(), 'battery', -300, 300);
    let board = intoHole(battery.board, { part: battery.id, pin: 'plus' }, 'top+1');
    board = intoHole(board, { part: battery.id, pin: 'minus' }, 'top-1');
    expect(boardChecks(board)).toEqual([]);
    // A wire from the + wire's end to the − wire's, as clicking one hole and then the other makes.
    const ends = board.parts.filter((p) => p.kind === 'hole');
    board = addWire(board, { part: ends[0].id, pin: 'pin' }, { part: ends[1].id, pin: 'pin' });
    const wire = board.wires.at(-1);
    const [check] = boardChecks(board);
    expect(check.title).toBe('B1 is shorted');
    expect(check.detail).toMatch(new RegExp(`^${wire?.label ?? '?'} joins its \\+ straight to its −`));
  });

  it('find two legs in one perfboard hole, and say to wire them instead', () => {
    let board = addCircuitBoard(EMPTY_BOARD, 'perfboard', { x: 0, y: 0, width: 25.4, height: 15.24 }).board;
    const resistor = place(board, 'resistor');
    board = placeWhere(resistor.board, resistor.id, holePoint(resistor.board, '2:5'), true);
    // An LED stood with its long leg in the resistor's left leg's hole (row 2, column 3), by hand.
    const led = place(board, 'led');
    const left = holePoint(led.board, '2:3');
    const doc = layoutOf(led.board).boards[0];
    board = { ...led.board, parts: led.board.parts.map((p) => (p.id === led.id ? { ...p, onBoard: doc.id, x: left.x, y: left.y + 1.27 * UNITS_PER_MM } : p)) };
    const [check] = boardChecks(board);
    expect(check.title).toBe('PB1 row 2, column 3 has two legs in it');
    expect(check.detail).toMatch(/wire the two legs together/);
  });

  it('say nothing without a circuit board', () => {
    expect(boardChecks(place(EMPTY_BOARD, 'battery').board)).toEqual([]);
  });
});
