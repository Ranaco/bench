import { describe, expect, it } from 'vitest';
import { pinAt } from './catalog';
import { EMPTY_BOARD } from './board';
import { placePart, placePartInto, removeAll, turnAll } from './edits';
import { holeUnderPoint } from '../layout/holes';
import { addCircuitBoard, layoutOf } from '../layout/doc';
import { UNITS_PER_MM } from '../three/board/scale';

/** A full-size breadboard, its top-left corner at (0, 0) mm. */
const breadboard = () => addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 });

/** The hole a part's pin is in, on the first circuit board. */
function holeOf(board: ReturnType<typeof breadboard>['board'], id: string, pin: string) {
  const part = board.parts.find((p) => p.id === id);
  if (!part) throw new Error(`no ${id}`);
  return holeUnderPoint(layoutOf(board).boards[0], pinAt(part, pin))?.id;
}

describe('putting a part into a board by one of its legs', () => {
  it('puts that leg in the hole named, the others where the part puts them', () => {
    const { board, id } = breadboard();
    const breakout = placePartInto(board, 'usbcbreakout', { board: id, hole: 'a27', pin: 'vbus' }, 0, {});
    if (!breakout) throw new Error('not placed');
    expect(breakout.board.parts.find((p) => p.id === breakout.id)?.onBoard).toBe(id);
    // VBUS in a27, and the row of six running down the columns to CC2 in a32.
    expect(['vbus', 'gnd', 'cc1', 'dminus', 'dplus', 'cc2'].map((pin) => holeOf(breakout.board, breakout.id, pin))).toEqual(['a27', 'a28', 'a29', 'a30', 'a31', 'a32']);
  });

  it('turns it first: an LED turned a quarter has its legs across two columns', () => {
    const { board, id } = breadboard();
    const led = placePartInto(board, 'led', { board: id, hole: 'c23', pin: 'anode' }, 90, {});
    if (!led) throw new Error('not placed');
    expect([holeOf(led.board, led.id, 'anode'), holeOf(led.board, led.id, 'cathode')]).toEqual(['c23', 'c24']);
  });

  it('is refused for a hole or a pin there isn’t', () => {
    const { board, id } = breadboard();
    expect(placePartInto(board, 'led', { board: id, hole: 'z99' }, 0, {})).toBeUndefined();
    expect(placePartInto(board, 'led', { board: id, hole: 'c23', pin: 'gate' }, 0, {})).toBeUndefined();
  });
});

describe('the combined edits', () => {
  it('put a part from the parts box over a board into its holes, as the session does', () => {
    const { board, id } = breadboard();
    const placed = placePart(board, 'resistor', { x: 60 * UNITS_PER_MM, y: 20 * UNITS_PER_MM }, { ohms: 330 });
    expect(placed.board.parts.find((p) => p.id === placed.id)?.onBoard).toBe(id);
  });

  it('take away what’s picked, and turn a part that isn’t on a board', () => {
    const { board, id } = breadboard();
    const placed = placePart(board, 'led', { x: -200, y: -200 }, {});
    const turned = turnAll(placed.board, [placed.id], []);
    expect(turned.parts.find((p) => p.id === placed.id)?.rotation).toBe(90);
    const gone = removeAll(turned, { parts: [placed.id], wires: [], boards: [id] });
    expect(gone.parts).toEqual([]);
    expect(layoutOf(gone).boards).toEqual([]);
  });
});
