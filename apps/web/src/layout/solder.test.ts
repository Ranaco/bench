import { describe, expect, it } from 'vitest';
import { addWire, connect, EMPTY_BOARD, type Board } from '../builder/board';
import { holePoint, partOf, place, run } from '../builder/fixtures';
import { parseBoard } from '../builder/save';
import { BoardSim } from '../sim';
import { UNITS_PER_MM } from '../three/board/scale';
import type { BoardKind } from './boards';
import { boardChecks } from './checks';
import { electricalNets } from './copper';
import { addCircuitBoard, layoutOf, rotateCircuitBoards } from './doc';
import { placeWhere } from './mount';
import { holesBetween, isSoldered, solderAll, solderLine, takenHoles, toggleBridge, toggleJoint, unsoldered } from './solder';

/**
 * The LED loop on a board 10 holes by 6: the resistor along row 2 (columns 3 and 7), the LED across rows 4 and 5 in
 * column 8, wired leg to leg (+ to the resistor, the resistor to the LED's long leg, its short leg to −). On a fresh
 * board, nothing soldered.
 */
function loop(kind: BoardKind = 'perfboard') {
  let board = addCircuitBoard(EMPTY_BOARD, kind, { x: 0, y: 0, width: 10 * 2.54, height: 6 * 2.54 }).board;
  const id = layoutOf(board).boards[0].id;
  const resistor = place(board, 'resistor', 0, 0, { ohms: 330 });
  board = placeWhere(resistor.board, resistor.id, holePoint(resistor.board, '2:5'), true);
  const led = place(board, 'led');
  const between = holePoint(led.board, '4:8');
  board = placeWhere(led.board, led.id, { x: between.x, y: between.y + 1.27 * UNITS_PER_MM }, true);
  const battery = place(board, 'battery', -200, 300);
  board = addWire(battery.board, { part: battery.id, pin: 'plus' }, { part: resistor.id, pin: 'a' });
  board = addWire(board, { part: resistor.id, pin: 'b' }, { part: led.id, pin: 'anode' });
  board = addWire(board, { part: led.id, pin: 'cathode' }, { part: battery.id, pin: 'minus' });
  return { board, id, resistor: resistor.id, led: led.id, battery: battery.id };
}

const ledAmps = (board: Board, led: string) => {
  const sim = new BoardSim();
  sim.sync(board);
  run(sim, 0.3);
  return partOf(sim, led).amps ?? 0;
};

describe('soldering', () => {
  it('leaves a part on a fresh perfboard loose, wires drawn to its legs and all, till its holes are soldered', () => {
    const { board, id, resistor, led, battery } = loop();
    expect(layoutOf(board).boards[0].joints).toEqual([]);
    expect(Math.abs(ledAmps(board, led))).toBeLessThan(1e-9);
    expect(boardChecks(board).map((check) => check.title)).toEqual(["R1 isn't soldered", "D1 isn't soldered"]);
    // One leg at a time: the resistor's two, and it's still dead (the LED's aren't); then the LED's.
    let soldered = toggleJoint(toggleJoint(board, id, '2:3'), id, '2:7');
    expect(Math.abs(ledAmps(soldered, led))).toBeLessThan(1e-9);
    expect(boardChecks(soldered).map((check) => check.title)).toEqual(["D1 isn't soldered"]);
    soldered = toggleJoint(soldered, id, '4:8');
    expect(boardChecks(soldered).map((check) => check.title)).toEqual(['D1 has a leg not soldered']);
    soldered = toggleJoint(soldered, id, '5:8');
    expect(boardChecks(soldered)).toEqual([]);
    expect(ledAmps(soldered, led)).toBeGreaterThan(0.02);
    // Its solder taken off a hole again: that leg's loose.
    const wicked = toggleJoint(soldered, id, '2:3');
    expect(Math.abs(ledAmps(wicked, led))).toBeLessThan(1e-9);
    const onPlus = (b: Board) => electricalNets(b)({ part: resistor, pin: 'a' }) === electricalNets(b)({ part: battery, pin: 'plus' });
    expect([onPlus(soldered), onPlus(wicked)]).toEqual([true, false]);
  });

  it('joins a stripboard’s legs to their strips only once they’re soldered', () => {
    const { board, resistor, led } = loop('stripboard');
    // Every leg's hole loose (the resistor's turned across the strips as it was put down, not to be bypassed).
    const holes = unsoldered(board).flatMap((one) => one.holes);
    expect(holes).toHaveLength(4);
    expect(holes.sort()).toEqual([...takenHoles(board, layoutOf(board).boards[0])].sort());
    // The resistor's lower leg and the LED's short one share row 5's strip: joined by it once both are soldered.
    const shared = (b: Board) => electricalNets(b)({ part: resistor, pin: 'b' }) === electricalNets(b)({ part: led, pin: 'cathode' });
    expect([shared(board), shared(solderAll(board))]).toEqual([false, true]);
  });

  it('takes a board from before the iron as soldered everywhere, and starts its list from what’s in it the first time', () => {
    const { board, id, led } = loop();
    const old: Board = { ...board, layout: { boards: layoutOf(board).boards.map(({ joints: _, ...doc }) => doc) } };
    expect(isSoldered(layoutOf(old).boards[0], '1:1')).toBe(true);
    expect(boardChecks(old)).toEqual([]);
    expect(ledAmps(old, led)).toBeGreaterThan(0.02);
    // The iron on one hole of it: every other hole with something in it stays soldered, that one isn't.
    const touched = toggleJoint(old, id, '2:3');
    expect([...(layoutOf(touched).boards[0].joints ?? [])].sort()).toEqual(['2:7', '4:8', '5:8']);
  });

  it('bridges two neighbouring pads with solder, soldering both, and takes the bridge off again', () => {
    // The LED's long leg in the pad next to the resistor's right leg (row 2, column 8), its short one under it; no
    // wire between the two.
    let { board } = loop();
    const { id, resistor, led } = loop();
    board = { ...board, wires: board.wires.filter((wire) => wire.a.part !== resistor || wire.a.pin !== 'b') };
    const right = holePoint(board, '2:8');
    board = { ...board, parts: board.parts.map((p) => (p.id === led ? { ...p, x: right.x, y: right.y + 1.27 * UNITS_PER_MM } : p)) };
    board = solderAll(board);
    const joined = (b: Board) => electricalNets(b)({ part: resistor, pin: 'b' }) === electricalNets(b)({ part: led, pin: 'anode' });
    expect(joined(board)).toBe(false);
    const bridged = toggleBridge(board, id, '2:7', '2:8');
    expect(layoutOf(bridged).boards[0].bridges).toEqual(['2:7|2:8']);
    expect(joined(bridged)).toBe(true);
    expect(ledAmps(bridged, led)).toBeGreaterThan(0.02);
    // Not neighbours: nothing.
    expect(toggleBridge(board, id, '2:7', '2:9')).toBe(board);
    // The same drag again takes it off; so does taking the solder off either of its holes.
    expect(joined(toggleBridge(bridged, id, '2:7', '2:8'))).toBe(false);
    expect(joined(toggleJoint(bridged, id, '2:8'))).toBe(false);
    // On a bare pad, a bridge solders both its holes.
    const bare = toggleBridge(loop().board, id, '6:1', '6:2');
    expect(layoutOf(bare).boards[0].joints).toEqual(expect.arrayContaining(['6:1', '6:2']));
  });

  it('runs a line of solder along holes: each soldered, each joined to the one before, gaps a quick drag skipped filled', () => {
    expect(holesBetween('2:3', '2:6')).toEqual(['2:4', '2:5', '2:6']);
    expect(holesBetween('4:4', '2:4')).toEqual(['3:4', '2:4']);
    expect(holesBetween('1:1', '3:3')).toEqual(['1:2', '1:3', '2:3', '3:3']);
    expect(holesBetween('5:5', '5:5')).toEqual([]);
    // From the resistor's right leg (2:7) along row 2 to column 8, and down column 8 to the LED's long leg (4:8),
    // with no wire between them: the line joins them.
    const { board: built, id, resistor, led } = loop();
    const board: Board = solderAll({ ...built, wires: built.wires.filter((wire) => wire.a.part !== resistor || wire.a.pin !== 'b') });
    const joined = (b: Board) => electricalNets(b)({ part: resistor, pin: 'b' }) === electricalNets(b)({ part: led, pin: 'anode' });
    expect(joined(board)).toBe(false);
    const line = ['2:7', ...holesBetween('2:7', '4:8')];
    const run = solderLine(board, id, line);
    expect(joined(run)).toBe(true);
    expect(layoutOf(run).boards[0].bridges).toEqual(['2:7|2:8', '2:8|3:8', '3:8|4:8']);
    expect(ledAmps(run, led)).toBeGreaterThan(0.02);
    // Run over again: nothing more.
    expect(layoutOf(solderLine(run, id, line)).boards[0]).toEqual(layoutOf(run).boards[0]);
  });

  it('keeps a board’s solder when it’s saved, an empty list as empty, and leaves out what isn’t solder', () => {
    const { board, id } = loop();
    expect(layoutOf(parseBoard(JSON.stringify(board)) ?? EMPTY_BOARD).boards[0].joints).toEqual([]);
    const soldered = toggleBridge(solderAll(board), id, '2:7', '2:8');
    const back = layoutOf(parseBoard(JSON.stringify(soldered)) ?? EMPTY_BOARD).boards[0];
    expect(back.joints).toEqual(layoutOf(soldered).boards[0].joints);
    expect(back.bridges).toEqual(['2:7|2:8']);
    // A hole that isn't the board's, a bridge between holes apart, a bridge's holes backwards: dropped.
    const doc = layoutOf(board).boards[0];
    const crafted = { ...board, layout: { boards: [{ ...doc, joints: ['2:3', '99:99', 7], bridges: ['2:3|2:5', '2:8|2:7', '2:3|2:4'] }] } };
    const read = layoutOf(parseBoard(JSON.stringify(crafted)) ?? EMPTY_BOARD).boards[0];
    expect(read.joints).toEqual(['2:3']);
    expect(read.bridges).toEqual(['2:3|2:4']);
  });

  it('turns a board’s solder with it, each joint and bridge at the hole it was on', () => {
    const { board, id, led } = loop();
    const soldered = toggleBridge(solderAll(board), id, '6:1', '6:2');
    const turned = rotateCircuitBoards(soldered, [id]);
    expect(layoutOf(turned).boards[0].joints).toHaveLength(6);
    expect(layoutOf(turned).boards[0].bridges).toHaveLength(1);
    expect([...takenHoles(turned, layoutOf(turned).boards[0])].every((hole) => isSoldered(layoutOf(turned).boards[0], hole))).toBe(true);
    expect(ledAmps(turned, led)).toBeGreaterThan(0.02);
  });

  it('takes a wire to a hole on a stripboard or perfboard as soldered once the hole is: then it carries current', () => {
    const { board: built, id, led, battery } = loop();
    // The battery's + wired into the resistor's left leg's hole instead of to the leg.
    let board: Board = { ...built, wires: built.wires.filter((wire) => wire.a.part !== battery || wire.a.pin !== 'plus') };
    board = connect(board, { pin: { part: battery, pin: 'plus' } }, { hole: { board: id, hole: '2:3', at: holePoint(board, '2:3') } }).board;
    const plus = (end: { part: string; pin: string }) => end.part === battery && end.pin === 'plus';
    const wire = board.wires.find((one) => plus(one.a) || plus(one.b))?.label ?? '?';
    expect(boardChecks(board)).toContainEqual(expect.objectContaining({ title: `${wire}'s end on PB1 isn't soldered` }));
    expect(ledAmps(solderAll(board), led)).toBeGreaterThan(0.02);
  });
});
