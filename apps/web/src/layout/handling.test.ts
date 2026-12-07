import { describe, expect, it } from 'vitest';
import { connect, EMPTY_BOARD, type Board, type PinRef } from '../builder/board';
import { pinAt } from '../builder/catalog';
import { place } from '../builder/fixtures';
import { all, prune } from '../builder/selection';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { holesOn } from './boards';
import { electricalNets } from './copper';
import { addCircuitBoard, addTrack, HOLE_REACH, holeAt, layoutOf, moveCircuitBoards, pasteCircuitBoards, raiseCircuitBoards, readLayout, rotateCircuitBoards, toggleCut, trackPath, turnCircuitBoard } from './doc';
import { boardThickness, boardTop } from './boards';
import { holeUnder, placeWhere } from './mount';
import { solderAll } from './solder';

/** A circuit board handled as a part is: turned, moved and copied, with everything on it. */

const mm = (at: { x: number; y: number }) => ({ x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });
const over = (x: number, y: number) => ({ x: x * UNITS_PER_MM, y: y * UNITS_PER_MM });

/** Puts a part on the board at (x, y) mm, into the holes there. */
function onIt(board: Board, kind: 'resistor' | 'led', x: number, y: number) {
  const added = place(board, kind);
  return { board: placeWhere(added.board, added.id, over(x, y), true), id: added.id };
}

/** Whether every leg of a part is in a hole of the board it's on. */
function seated(board: Board, id: string, pins: readonly string[]): boolean {
  const part = board.parts.find((one) => one.id === id);
  const doc = layoutOf(board).boards.find((one) => one.id === part?.onBoard);
  return part !== undefined && doc !== undefined && pins.every((pin) => holeUnder(doc, mm(pinAt(part, pin))) !== undefined);
}

/** Which of these pins share a net, as pairs: what the circuit is, whatever the board's turned to. */
function joins(board: Board, refs: readonly PinRef[]): boolean[] {
  const net = electricalNets(board);
  return refs.flatMap((a, i) => refs.slice(i + 1).map((b) => net(a) === net(b)));
}

describe('a circuit board turned', () => {
  it('takes its parts round with it, each still in holes, joined as before', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 });
    const resistor = onIt(base, 'resistor', 60.3, 14.4);
    const led = onIt(resistor.board, 'led', 80, 14.4);
    let board = led.board;
    // A wire's end in a hole, to a battery off the board.
    const battery = place(board, 'battery', -300, 0);
    board = battery.board;
    const doc = layoutOf(board).boards[0];
    const hole = holesOn(doc).find((one) => one.id === 'a20') ?? holesOn(doc)[0];
    board = connect(board, { hole: { board: id, hole: hole.id, at: over(hole.at.x, hole.at.y) } }, { pin: { part: battery.id, pin: 'plus' } }).board;
    const refs: PinRef[] = [
      { part: resistor.id, pin: 'a' },
      { part: resistor.id, pin: 'b' },
      { part: led.id, pin: 'anode' },
      { part: led.id, pin: 'cathode' },
      { part: battery.id, pin: 'plus' },
    ];
    const before = joins(board, refs);

    const turned = rotateCircuitBoards(board, [id]);
    const now = layoutOf(turned).boards[0];
    expect([now.width, now.height]).toEqual([doc.height, doc.width]);
    expect(seated(turned, resistor.id, ['a', 'b'])).toBe(true);
    expect(seated(turned, led.id, ['anode', 'cathode'])).toBe(true);
    expect(joins(turned, refs)).toEqual(before);
    // Four quarters: back where it began.
    const round = [1, 2, 3].reduce((b) => rotateCircuitBoards(b, [id]), turned);
    expect(layoutOf(round).boards[0]).toMatchObject({ x: doc.x, y: doc.y, width: doc.width, height: doc.height });
    expect(joins(round, refs)).toEqual(before);
  });

  it('keeps a stripboard’s cuts where they were on its copper', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'stripboard', { x: 0, y: 0, width: 50.8, height: 25.4 });
    // Two resistors standing across the strips (seated so: along one, it would be bypassed).
    const left = onIt(base, 'resistor', 12.7, 12.7);
    const right = onIt(left.board, 'resistor', 38.1, 12.7);
    // Cut the strip their a legs are in, between them.
    const doc = layoutOf(right.board).boards[0];
    const leg = mm(pinAt(right.board.parts.find((p) => p.id === left.id) ?? right.board.parts[0], 'a'));
    const between = holeAt(doc, { x: 25.4 + 1.27, y: leg.y }, HOLE_REACH);
    expect(between).toBeDefined();
    const board = solderAll(toggleCut(right.board, id, between?.id ?? ''));
    const refs: PinRef[] = [
      { part: left.id, pin: 'a' },
      { part: left.id, pin: 'b' },
      { part: right.id, pin: 'a' },
      { part: right.id, pin: 'b' },
    ];
    const before = joins(board, refs);
    // Each resistor's own legs apart; the a legs cut apart; the b legs joined by their strip.
    expect(before).toEqual([false, false, false, false, true, false]);
    const turned = rotateCircuitBoards(board, [id]);
    expect(layoutOf(turned).boards[0].cuts).toHaveLength(1);
    expect(joins(turned, refs)).toEqual(before);
  });

  it('turns a PCB’s tracks with its pads', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 60, height: 40 });
    const a = onIt(base, 'resistor', 15, 10);
    const b = onIt(a.board, 'led', 35, 10);
    const pin = (board: Board, ref: PinRef) => mm(pinAt(board.parts.find((p) => p.id === ref.part) ?? board.parts[0], ref.pin));
    const from = { part: a.id, pin: 'b' };
    const to = { part: b.id, pin: 'anode' };
    const board = addTrack(b.board, id, { from, to, points: trackPath(pin(b.board, from), pin(b.board, to)), width: 0.5 }).board;
    const turned = rotateCircuitBoards(board, [id]);
    const track = layoutOf(turned).boards[0].tracks?.[0];
    expect(track?.points[0].x).toBeCloseTo(pin(turned, from).x, 6);
    expect(track?.points[0].y).toBeCloseTo(pin(turned, from).y, 6);
    expect(track?.points.at(-1)?.x).toBeCloseTo(pin(turned, to).x, 6);
    expect(track?.points.at(-1)?.y).toBeCloseTo(pin(turned, to).y, 6);
  });
});

describe('a circuit board moved or copied', () => {
  it('moves a PCB’s tracks with it', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 60, height: 40 });
    const board = addTrack(base, id, { from: { part: 'p1', pin: 'a' }, to: { part: 'p2', pin: 'b' }, points: [{ x: 5, y: 5 }, { x: 20, y: 5 }], width: 1 }).board;
    const moved = moveCircuitBoards(board, [id], 2.54, 1.27);
    expect(layoutOf(moved).boards[0].tracks?.[0].points[0]).toEqual({ x: 5 + 2.54, y: 5 + 1.27 });
  });

  it('copies a board with new names, its tracks to the copies of their parts', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 60, height: 40 });
    const board = addTrack(base, id, { from: { part: 'p1', pin: 'a' }, to: { part: 'p2', pin: 'b' }, points: [{ x: 5, y: 5 }, { x: 20, y: 5 }], width: 1 }).board;
    const doc = layoutOf(board).boards[0];
    const renamed = new Map([
      ['p1', 'p11'],
      ['p2', 'p12'],
    ]);
    const pasted = pasteCircuitBoards(board, [doc], renamed, 10.16, 0);
    const copy = layoutOf(pasted.board).boards[1];
    expect(pasted.ids).toEqual([copy.id]);
    expect(copy.id).not.toBe(doc.id);
    expect(copy.label).toBe('PCB2');
    expect(copy.x).toBeCloseTo(10.16, 6);
    expect(copy.tracks?.[0].from?.part).toBe('p11');
    expect(copy.tracks?.[0].to?.part).toBe('p12');
    expect(copy.tracks?.[0].id).not.toBe(doc.tracks?.[0].id);
  });
});

describe('pressing a circuit board', () => {
  it('is on a hole near its middle, and on the board itself between holes', () => {
    const { board } = addCircuitBoard(EMPTY_BOARD, 'perfboard', { x: 0, y: 0, width: 25.4, height: 25.4 });
    const doc = layoutOf(board).boards[0];
    expect(holeAt(doc, { x: 1.27 + 0.5, y: 1.27 }, HOLE_REACH)).toBeDefined();
    // Half-way between two holes: the board.
    expect(holeAt(doc, { x: 2.54, y: 2.54 }, HOLE_REACH)).toBeUndefined();
    // A wire's end let go between two holes still lands in the nearer.
    expect(holeAt(doc, { x: 2.4, y: 1.27 }, HOLE_REACH)).toBeUndefined();
    expect(holeAt(doc, { x: 2.4, y: 1.27 })?.id).toBe('1:1');
  });

  it('is selected as a part is, and let go of once it’s gone', () => {
    const { board, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 80, height: 54.6 });
    expect(all(board).boards).toEqual([id]);
    const picked = { parts: [], wires: [], boards: [id, 'c99'] };
    expect(prune(board, picked).boards).toEqual([id]);
  });
});

describe('a circuit board raised and turned, as a part is in 3D', () => {
  it('is held up off the table, its top as high as that and its thickness, and comes back down', () => {
    const { board, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 80, height: 54.6 });
    const up = raiseCircuitBoards(board, [id], 12.4);
    const doc = layoutOf(up).boards[0];
    expect(doc.raised).toBe(12);
    expect(boardTop(doc)).toBeCloseTo(12 + boardThickness(doc), 9);
    // Saved and read back, it's still up.
    expect(readLayout(JSON.parse(JSON.stringify(up.layout)))?.boards[0].raised).toBe(12);
    // Not below the table.
    expect(layoutOf(raiseCircuitBoards(up, [id], -50)).boards[0].raised).toBeUndefined();
  });

  it('turns by its ring a quarter at a time: four quarters, or none, bring it back', () => {
    const { board, id } = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 120, height: 54.6 });
    const doc = layoutOf(board).boards[0];
    const once = layoutOf(turnCircuitBoard(board, id, 1)).boards[0];
    expect([once.width, once.height]).toEqual([doc.height, doc.width]);
    expect(layoutOf(turnCircuitBoard(board, id, 4)).boards[0]).toMatchObject({ x: doc.x, y: doc.y, width: doc.width, height: doc.height });
    expect(layoutOf(turnCircuitBoard(board, id, -1)).boards[0]).toMatchObject(layoutOf(turnCircuitBoard(board, id, 3)).boards[0]);
  });
});
