import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD, rotateParts, type Board } from '../builder/board';
import { pinAt } from '../builder/catalog';
import { place } from '../builder/fixtures';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { holesOn } from './boards';
import { addCircuitBoard, layoutOf, moveCircuitBoards, removeCircuitBoards } from './doc';
import { footprintOf } from './footprints';
import { holeUnder, legsOutOfHoles, moveOnto, placeWhere, settleParts } from './mount';
import { boardChecks } from './checks';
import { parseBoard } from '../builder/save';

/** A board with a full-size breadboard lying with its top-left corner at (0, 0) mm. */
function withBreadboard(): { board: Board; id: string } {
  return addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 });
}

/** Where a board point is, in mm. */
const mm = (at: { x: number; y: number }) => ({ x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });

/** The hole a pin of a part is in, on the one circuit board. */
function holeOf(board: Board, partId: string, pin: string): string | undefined {
  const part = board.parts.find((one) => one.id === partId);
  const doc = layoutOf(board).boards[0];
  return part && holeUnder(doc, mm(pinAt(part, pin)))?.id;
}

const over = (x: number, y: number) => ({ x: x * UNITS_PER_MM, y: y * UNITS_PER_MM });

describe('a part put down on a circuit board', () => {
  it('goes in with every leg in a hole, near where it was put', () => {
    const { board } = withBreadboard();
    const added = place(board, 'resistor');
    const put = placeWhere(added.board, added.id, over(60.3, 14.4));
    const part = put.parts.find((one) => one.id === added.id);
    expect(part?.onBoard).toBe(layoutOf(put).boards[0].id);
    expect(holeOf(put, added.id, 'a')).toMatch(/^[a-e]\d+$/);
    expect(holeOf(put, added.id, 'b')).toMatch(/^[a-e]\d+$/);
    // A resistor's legs are four holes apart: two different columns' strips.
    const doc = layoutOf(put).boards[0];
    const strips = ['a', 'b'].map((pin) => holeUnder(doc, mm(pinAt(part ?? added.board.parts[0], pin)))?.strip);
    expect(strips[0]).not.toBe(strips[1]);
  });

  it('straddles the channel with a chip, a leg row each side', () => {
    const { board } = withBreadboard();
    const added = place(board, 'driver');
    // The carrier's rows are 12.7 mm apart: rows D and G.
    const put = placeWhere(added.board, added.id, over(80, 27.3), true);
    expect(put.parts[0].onBoard).toBeDefined();
    expect(holeOf(put, added.id, 'vcc')).toMatch(/^[dg]\d+$/);
    expect(holeOf(put, added.id, 'pwma')).toMatch(/^[dg]\d+$/);
    expect(holeOf(put, added.id, 'vcc')?.[0]).not.toBe(holeOf(put, added.id, 'pwma')?.[0]);
  });

  it('stays off the board, a symbol on the grid, put down away from it; just past its edge, it goes in', () => {
    const { board } = withBreadboard();
    const added = place(board, 'resistor');
    // Well off the board's end.
    expect(placeWhere(added.board, added.id, over(-12, 20)).parts[0].onBoard).toBeUndefined();
    // Half off it, its middle 3 mm past the end (aimed at the holes by the edge): into the nearest that take it.
    expect(placeWhere(added.board, added.id, over(-3, 20), true).parts[0].onBoard).toBe(layoutOf(board).boards[0].id);
  });

  it('put down with its middle on the board but a leg off its end, goes into the nearest holes that take it', () => {
    const { board } = withBreadboard();
    const added = place(board, 'resistor');
    // Its middle just inside the end: lying along the row, its left leg would be 4 mm off the board.
    const put = placeWhere(added.board, added.id, over(1, 14.4), true);
    expect(put.parts[0].onBoard).toBe(layoutOf(put).boards[0].id);
    expect(holeOf(put, added.id, 'a')).toBeDefined();
    expect(holeOf(put, added.id, 'b')).toBeDefined();
  });

  it('new, won’t go into a hole that has something in it already; moved there by hand, it does, and says so', () => {
    const { board } = withBreadboard();
    const first = place(board, 'resistor');
    let next = placeWhere(first.board, first.id, over(60.3, 14.4), true);
    const second = place(next, 'resistor');
    const fresh = placeWhere(second.board, second.id, over(60.3, 14.4), true);
    const holes = (b: Board, id: string) => ['a', 'b'].map((pin) => holeOf(b, id, pin));
    expect(holes(fresh, second.id).every((hole) => hole !== undefined)).toBe(true);
    expect(holes(fresh, second.id).some((hole) => holes(fresh, first.id).includes(hole))).toBe(false);
    // Dragged onto the first one's holes: it goes there, as it's put, and the checks say a hole has two things in it.
    next = placeWhere(fresh, second.id, { x: fresh.parts.find((p) => p.id === first.id)?.x ?? 0, y: fresh.parts.find((p) => p.id === first.id)?.y ?? 0 });
    expect(holes(next, second.id)).toEqual(holes(next, first.id));
    expect(boardChecks(next).some((check) => check.title.endsWith('has two things in it'))).toBe(true);
  });

  it('put down on a rail, goes a little further to where it joins something, rather than lie along the rail', () => {
    const { board } = withBreadboard();
    const doc = layoutOf(board).boards[0];
    const rail = holesOn(doc).find((hole) => hole.strip === 'top+');
    const added = place(board, 'resistor');
    const put = placeWhere(added.board, added.id, over(rail?.at.x ?? 60, rail?.at.y ?? 5), true);
    const strips = ['a', 'b'].map((pin) => {
      const part = put.parts.find((one) => one.id === added.id) ?? put.parts[0];
      return holeUnder(doc, mm(pinAt(part, pin)))?.strip;
    });
    expect(strips.every((strip) => strip !== undefined)).toBe(true);
    expect(strips[0]).not.toBe(strips[1]);
  });

  it('keeps the way it was turned, when it’s turned or moved on the board: it’s not turned back to fit', () => {
    const { board } = withBreadboard();
    const added = place(board, 'resistor');
    // Along row C, columns apart.
    const lying = placeWhere(added.board, added.id, over(60.3, 14.4), true);
    const id = added.id;
    // Turned upright with R: across rows A–E in one column. It does nothing there (both legs in one strip of five),
    // but that's where it was put: it stays upright, in the board, rather than being turned back.
    const turned = settleParts(rotateParts(lying, [id]), [id]);
    const part = turned.parts.find((one) => one.id === id);
    expect(part?.rotation).toBe(((lying.parts.find((one) => one.id === id)?.rotation ?? 0) + 90) % 360);
    expect(part?.onBoard).toBeDefined();
    // Moved a little: still upright.
    const moved = moveOnto(turned, [id], { x: 0, y: 0 }, over(2.54, 0));
    expect(moved.parts.find((one) => one.id === id)?.rotation).toBe(part?.rotation);
  });

  it('dragged from a rail to a row, bends its legs to go into both, and settles as it is', () => {
    const { board } = withBreadboard();
    const doc = layoutOf(board).boards[0];
    // Column 40's hole in row A, and the outer (+) rail's hole in line with it: 9.27 mm apart, not a whole number of holes.
    const a40 = holesOn(doc).find((hole) => hole.id === 'a40');
    const rail = a40 && holesOn(doc).find((hole) => hole.strip === 'top+' && Math.abs(hole.at.x - a40.at.x) < 0.01);
    if (!a40 || !rail) throw new Error('no such holes');
    const added = place(board, 'resistor');
    // Upright, between them: dragged there.
    const upright = { ...added.board, parts: added.board.parts.map((p) => (p.id === added.id ? { ...p, rotation: 90 as const } : p)) };
    const put = moveOnto(upright, [added.id], { x: 0, y: 0 }, over((a40.at.x + rail.at.x) / 2, (a40.at.y + rail.at.y) / 2));
    const part = put.parts.find((one) => one.id === added.id) ?? put.parts[0];
    expect(['a', 'b'].map((pin) => holeOf(put, added.id, pin)).sort()).toEqual([a40.id, rail.id].sort());
    expect(part.span).toBeCloseTo(a40.at.y - rail.at.y, 6);
    // Turned or nudged, it isn't bent again: it settles as it is.
    expect(settleParts(put, [added.id])).toBe(put);
    // Saved and read back, it's still bent.
    expect(parseBoard(JSON.stringify(put))?.parts.find((one) => one.id === added.id)?.span).toBeCloseTo(part.span ?? 0, 6);
    // Dragged on to a row, its legs as they come: four holes apart.
    const along = moveOnto(put, [added.id], { x: 0, y: 0 }, over(0, 20));
    expect(along.parts.find((one) => one.id === added.id)?.span).toBeUndefined();
    // Dragged off the board, it's as it comes too.
    const off = moveOnto(put, [added.id], { x: 0, y: 0 }, over(-200, 0));
    expect(off.parts.find((one) => one.id === added.id)?.span).toBeUndefined();
  });

  it('only goes into a board if it has legs that do: a battery is wired to one', () => {
    const { board } = withBreadboard();
    const added = place(board, 'battery');
    expect(placeWhere(added.board, added.id, over(60, 20))).toBe(added.board);
    expect(footprintOf('battery', {})).toBeUndefined();
  });

  it('comes off the board when dragged off it, and goes back on when dragged on', () => {
    const { board } = withBreadboard();
    const added = place(board, 'led');
    const on = placeWhere(added.board, added.id, over(40, 15));
    const part = on.parts[0];
    const off = moveOnto(on, [added.id], { x: 400, y: 400 }, { x: 400, y: 400 });
    expect(off.parts[0].onBoard).toBeUndefined();
    expect(off.parts[0].x % 20).toBe(0); // back on the grid
    const back = moveOnto(off, [added.id], { x: -400, y: -400 }, { x: part.x - off.parts[0].x, y: part.y - off.parts[0].y });
    expect(back.parts[0].onBoard).toBe(part.onBoard);
  });

  it('turned, stays on the board, a hole at a time; a leg that comes down off a hole is out, and the checks say so', () => {
    const { board } = withBreadboard();
    const added = place(board, 'resistor');
    // Upright, from row C: its other leg would be over the channel.
    const on = placeWhere(added.board, added.id, over(60.3, 14.4), true);
    const turned = settleParts({ ...on, parts: on.parts.map((p) => ({ ...p, rotation: 90 as const })) }, [added.id]);
    const part = turned.parts.find((one) => one.id === added.id) ?? turned.parts[0];
    expect(part.onBoard).toBeDefined();
    expect(part.rotation).toBe(90);
    const out = legsOutOfHoles(turned, part);
    const inHoles = ['a', 'b'].filter((pin) => holeOf(turned, added.id, pin) !== undefined);
    expect(out.length + inHoles.length).toBe(2);
    if (out.length > 0) expect(boardChecks(turned).some((check) => check.title.includes('in a hole'))).toBe(true);
  });

  it('moves with its board, and stays where it was when the board goes', () => {
    const { board, id } = withBreadboard();
    const added = place(board, 'led');
    const on = placeWhere(added.board, added.id, over(40, 15));
    const before = on.parts[0];
    const moved = moveCircuitBoards(on, [id], 25.4, 0);
    const after = moved.parts[0];
    expect(after.x - before.x).toBeCloseTo(25.4 * UNITS_PER_MM, 6);
    expect(holeOf(moved, added.id, 'anode')).toBe(holeOf(on, added.id, 'anode'));
    const gone = removeCircuitBoards(moved, [id]);
    expect(gone.parts[0].onBoard).toBeUndefined();
  });

  it('has its pins where its legs are, so a wire to it ends in the hole', () => {
    const { board } = withBreadboard();
    const added = place(board, 'capacitor');
    const on = placeWhere(added.board, added.id, over(50, 40));
    const doc = layoutOf(on).boards[0];
    const plus = holeUnder(doc, mm(pinAt(on.parts[0], 'plus')));
    expect(plus && holesOn(doc).some((hole) => hole.id === plus.id)).toBe(true);
  });
});
