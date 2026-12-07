import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD } from '../builder/board';
import { ledLoop } from '../builder/fixtures';
import { parseBoard } from '../builder/save';
import { holesOn } from './boards';
import { addCircuitBoard, holeAt, layoutOf, moveCircuitBoards, removeCircuitBoards, toggleCut } from './doc';

const near = (a: number, b: number, within = 1e-9) => Math.abs(a - b) <= within;

describe('circuit boards on the Layout', () => {
  it('puts down the board drawn, with its own id and a label for its kind', () => {
    const one = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 10.2, y: 0, width: 90, height: 60 });
    const two = addCircuitBoard(one.board, 'stripboard', { x: 120, y: 0, width: 40, height: 30 });
    const three = addCircuitBoard(two.board, 'pcb', { x: 0, y: 80, width: 50, height: 50 });
    const four = addCircuitBoard(three.board, 'breadboard', { x: 0, y: 150, width: 50, height: 40 });
    const boards = layoutOf(four.board).boards;
    expect(boards.map((doc) => doc.label)).toEqual(['BB1', 'SB1', 'PCB1', 'BB2']);
    expect(new Set(boards.map((doc) => doc.id)).size).toBe(4);
    expect(near(boards[0].x, 10.16)).toBe(true); // its corner on the half-pitch grid
    expect(four.board.nextId).toBe(EMPTY_BOARD.nextId + 4);
  });

  it('leaves the diagram alone', () => {
    const loop = ledLoop(330);
    const added = addCircuitBoard(loop.board, 'perfboard', { x: 0, y: 0, width: 30, height: 30 }).board;
    expect(added.parts).toBe(loop.board.parts);
    expect(added.wires).toBe(loop.board.wires);
  });

  it('moves and takes away only the boards asked for', () => {
    const one = addCircuitBoard(EMPTY_BOARD, 'perfboard', { x: 0, y: 0, width: 30, height: 30 });
    const two = addCircuitBoard(one.board, 'perfboard', { x: 100, y: 0, width: 30, height: 30 });
    let board = moveCircuitBoards(two.board, [one.id], 12.7, -2.54);
    expect(layoutOf(board).boards.map((doc) => [doc.x, doc.y])).toEqual([
      [12.7, -2.54],
      [layoutOf(two.board).boards[1].x, 0],
    ]);
    board = removeCircuitBoards(board, [one.id]);
    expect(layoutOf(board).boards.map((doc) => doc.id)).toEqual([two.id]);
    expect(moveCircuitBoards(board, ['nope'], 1, 1)).toBe(board);
  });

  it('finds the hole under a point', () => {
    const { board } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 40, height: 100 });
    const doc = layoutOf(board).boards[0];
    const c12 = holesOn(doc).find((hole) => hole.id === 'c12');
    expect(c12 && holeAt(doc, { x: c12.at.x + 0.4, y: c12.at.y - 0.3 })?.id).toBe('c12');
    expect(holeAt(doc, { x: 500, y: 500 })).toBeUndefined();
  });

  it('cuts a stripboard’s strip at a hole, and joins it again, and keeps its cuts when saved', () => {
    const { board, id } = addCircuitBoard(EMPTY_BOARD, 'stripboard', { x: 0, y: 0, width: 50.8, height: 12.7 });
    const cut = toggleCut(board, id, '2:5');
    expect(layoutOf(cut).boards[0].cuts).toEqual(['2:5']);
    expect(layoutOf(parseBoard(JSON.stringify(cut)) ?? board).boards[0].cuts).toEqual(['2:5']);
    expect(layoutOf(toggleCut(cut, id, '2:5')).boards[0].cuts).toEqual([]);
    // Only a stripboard has strips to cut.
    const bread = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 80, height: 60 });
    expect(toggleCut(bread.board, bread.id, 'a1')).toBe(bread.board);
  });

  it('saves and loads, and keeps ids from ever repeating', () => {
    const { board, id } = addCircuitBoard(ledLoop(330).board, 'stripboard', { x: 3, y: 4, width: 40, height: 20 });
    const back = parseBoard(JSON.stringify({ ...board, nextId: 1 }));
    expect(back?.layout).toEqual(board.layout);
    expect(back?.nextId).toBeGreaterThan(Number(id.slice(1)));
  });

  it('loads an old board, and a bad Layout, without one', () => {
    const loop = ledLoop(330);
    expect(parseBoard(JSON.stringify(loop.board))?.layout).toBeUndefined();
    const bad = { ...loop.board, layout: { boards: [{ id: 'c9', label: 'BB1', kind: 'cardboard', x: 0, y: 0, width: 10, height: 10 }] } };
    expect(parseBoard(JSON.stringify(bad))?.layout).toBeUndefined();
  });
});
