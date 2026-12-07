import { describe, expect, it } from 'vitest';
import { addWire, connect, EMPTY_BOARD, type Board, type PinRef } from '../builder/board';
import { pinAt } from '../builder/catalog';
import { holePoint, ledLoop, partOf, place, run } from '../builder/fixtures';
import { BoardSim } from '../sim';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { boardChecks } from './checks';
import { BREADBOARD_CONTACT_OHMS, copperOf, electricalNets } from './copper';
import { addCircuitBoard, layoutOf, toggleCut } from './doc';
import { holeUnder, placeWhere } from './mount';
import { solderAll } from './solder';

/** A hole's place on the board, in board units. */
/** A wire from a pin into a hole of the board's one breadboard. */
function intoHole(board: Board, pin: PinRef, hole: string): Board {
  const doc = layoutOf(board).boards[0];
  return connect(board, { pin }, { hole: { board: doc.id, hole, at: holePoint(board, hole) } }).board;
}

/**
 * The LED loop, built on a full-size breadboard: the resistor from column 14 to 10 in row C, the LED from column 10
 * (its anode) to 11, the battery off the board, wired into column 14 and column 11 (row A), its minus grounded.
 */
function onBreadboard(ohms = 330, ledAt = { x: 0, y: 0 }) {
  let board = addCircuitBoard(EMPTY_BOARD, 'breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 }).board;
  const resistor = place(board, 'resistor', 0, 0, { ohms });
  board = placeWhere(resistor.board, resistor.id, holePoint(resistor.board, 'c12'));
  const led = place(board, 'led');
  // Turned a quarter: its anode to the right (column 10), its cathode to the left (column 11).
  board = { ...led.board, parts: led.board.parts.map((p) => (p.id === led.id ? { ...p, rotation: 90 as const } : p)) };
  const between = holePoint(board, 'e10');
  board = placeWhere(board, led.id, { x: between.x - 1.27 * UNITS_PER_MM + ledAt.x, y: between.y + ledAt.y });
  const battery = place(board, 'battery', -200, 300);
  board = battery.board;
  const ground = place(board, 'ground', -200, 500);
  board = ground.board;
  board = intoHole(board, { part: battery.id, pin: 'plus' }, 'a14');
  board = intoHole(board, { part: battery.id, pin: 'minus' }, 'a11');
  board = addWire(board, { part: battery.id, pin: 'minus' }, { part: ground.id, pin: 'pin' });
  return { board, resistor: resistor.id, led: led.id, battery: battery.id };
}

describe('a circuit built on a breadboard', () => {
  it('turns an LED put down upright, so its legs aren’t both in one column of five', () => {
    const { board, led } = onBreadboard();
    const part = board.parts.find((p) => p.id === led);
    const fresh = place(board, 'led');
    const seated = placeWhere(fresh.board, fresh.id, holePoint(fresh.board, 'c30'), true).parts.find((p) => p.id === fresh.id);
    expect(part?.rotation).toBe(90);
    expect(seated?.onBoard).toBeDefined();
    expect(seated?.rotation).toBe(90);
  });

  it('has its parts in the holes it was built in', () => {
    const { board, resistor, led } = onBreadboard();
    expect(board.parts.find((p) => p.id === resistor)?.onBoard).toBeDefined();
    expect(board.parts.find((p) => p.id === led)?.onBoard).toBeDefined();
  });

  it('joins the pins that share a strip, and only those', () => {
    const { board, resistor, led, battery } = onBreadboard();
    const net = electricalNets(board);
    expect(net({ part: resistor, pin: 'a' })).toBe(net({ part: battery, pin: 'plus' }));
    expect(net({ part: resistor, pin: 'b' })).toBe(net({ part: led, pin: 'anode' }));
    expect(net({ part: led, pin: 'cathode' })).toBe(net({ part: battery, pin: 'minus' }));
    expect(net({ part: resistor, pin: 'a' })).not.toBe(net({ part: resistor, pin: 'b' }));
    // Three strips with two pins in each.
    expect(copperOf(board)).toHaveLength(3);
  });

  it('lights the LED as the same loop drawn with wires does, less only the contacts’ fraction of a milliohm', () => {
    const drawn = ledLoop(330);
    const reference = new BoardSim();
    reference.sync(drawn.board);
    const built = onBreadboard();
    const sim = new BoardSim();
    sim.sync(built.board);
    const want = partOf(reference, drawn.led).amps ?? Number.NaN;
    const got = partOf(sim, built.led).amps ?? Number.NaN;
    expect(got).toBeGreaterThan(0.02);
    // The breadboard's loop has two jumpers to the battery where the drawn one has three, and four clip contacts
    // (BREADBOARD_CONTACT_OHMS each): within a hundredth of a percent.
    expect(Math.abs(got - want) / want).toBeLessThan(1e-3);
    expect(BREADBOARD_CONTACT_OHMS).toBe(0.5e-3);
  });

  it('carries nothing through an LED both of whose legs are in one strip: it’s bypassed', () => {
    const built = onBreadboard();
    let board = built.board;
    // Stood up in column 10, its anode in C and its cathode in D: both in the same five (seating would turn it out
    // of that; put there by hand).
    const c10 = holePoint(board, 'c10');
    const doc = layoutOf(board).boards[0];
    board = {
      ...board,
      parts: board.parts.map((p) => (p.id === built.led ? { ...p, rotation: 0 as const, onBoard: doc.id, x: c10.x, y: c10.y + 1.27 * UNITS_PER_MM } : p)),
    };
    const sim = new BoardSim();
    sim.sync(board);
    expect(Math.abs(partOf(sim, built.led).amps ?? 1)).toBeLessThan(1e-6);
  });
});

/**
 * The LED loop on a stripboard 12 holes by 5, the way it's built in a vero layout: the resistor lying along row 2
 * (columns 3 to 7), the LED standing across rows 2 and 3 in column 9, the battery wired into row 2 and row 3.
 */
function onStripboard() {
  let board = addCircuitBoard(EMPTY_BOARD, 'stripboard', { x: 0, y: 0, width: 12 * 2.54, height: 5 * 2.54 }).board;
  const id = layoutOf(board).boards[0].id;
  const resistor = place(board, 'resistor', 0, 0, { ohms: 330 });
  board = placeWhere(resistor.board, resistor.id, holePoint(resistor.board, '2:5'));
  const led = place(board, 'led');
  const between = holePoint(led.board, '2:9');
  board = placeWhere(led.board, led.id, { x: between.x, y: between.y + 1.27 * UNITS_PER_MM }, true);
  const battery = place(board, 'battery', -200, 300);
  board = battery.board;
  const ground = place(board, 'ground', -200, 500);
  board = ground.board;
  board = intoHole(board, { part: battery.id, pin: 'plus' }, '2:1');
  board = intoHole(board, { part: battery.id, pin: 'minus' }, '3:11');
  board = addWire(board, { part: battery.id, pin: 'minus' }, { part: ground.id, pin: 'pin' });
  // Everything in its holes soldered.
  board = solderAll(board);
  return { board, id, resistor: resistor.id, led: led.id };
}

describe('a circuit built on a stripboard', () => {
  it('lights the LED once the strip is cut between the resistor’s legs, as the loop drawn with wires does', () => {
    const built = onStripboard();
    const cut = toggleCut(built.board, built.id, '2:5');
    expect(boardChecks(cut)).toEqual([]);
    const drawn = ledLoop(330);
    const reference = new BoardSim();
    reference.sync(drawn.board);
    const sim = new BoardSim();
    sim.sync(cut);
    const want = partOf(reference, drawn.led).amps ?? Number.NaN;
    expect(Math.abs((partOf(sim, built.led).amps ?? Number.NaN) - want) / want).toBeLessThan(1e-3);
  });

  it('bypasses the resistor while its strip isn’t cut, and the LED takes the whole battery', () => {
    const built = onStripboard();
    expect(boardChecks(built.board).map((check) => check.title)).toEqual(['R1 is bypassed']);
    const sim = new BoardSim();
    sim.sync(built.board);
    run(sim, 0.5);
    expect(partOf(sim, built.led).burnt).toBe(true);
  });

  it('seats a resistor dropped on a cut along its strip, a leg either side of the cut', () => {
    const { board: base, id } = addCircuitBoard(EMPTY_BOARD, 'stripboard', { x: 0, y: 0, width: 12 * 2.54, height: 5 * 2.54 });
    const cut = toggleCut(base, id, '2:5');
    const resistor = place(cut, 'resistor', 0, 0, { ohms: 330 });
    const seated = placeWhere(resistor.board, resistor.id, holePoint(resistor.board, '2:5'), true);
    const part = seated.parts.find((p) => p.id === resistor.id);
    const doc = layoutOf(seated).boards[0];
    const legs = ['a', 'b'].map((pin) => (part ? holeUnder(doc, { x: pinAt(part, pin).x * MM_PER_UNIT, y: pinAt(part, pin).y * MM_PER_UNIT })?.id : undefined));
    expect(legs).toEqual(['2:3', '2:7']);
  });
});

/** The resistor and LED on a perfboard 10 holes by 6: the resistor along row 2, the LED across rows 4 and 5. */
function onPerfboard() {
  let board = addCircuitBoard(EMPTY_BOARD, 'perfboard', { x: 0, y: 0, width: 10 * 2.54, height: 6 * 2.54 }).board;
  const resistor = place(board, 'resistor', 0, 0, { ohms: 330 });
  board = placeWhere(resistor.board, resistor.id, holePoint(resistor.board, '2:5'), true);
  const led = place(board, 'led');
  const between = holePoint(led.board, '4:8');
  board = placeWhere(led.board, led.id, { x: between.x, y: between.y + 1.27 * UNITS_PER_MM }, true);
  const battery = place(board, 'battery', -200, 300);
  return { board: battery.board, resistor: resistor.id, led: led.id, battery: battery.id };
}

describe('a circuit built on a perfboard', () => {
  it('lights the LED wired leg to leg, as the loop drawn with wires does', () => {
    const { board: built, resistor, led, battery } = onPerfboard();
    let board = addWire(built, { part: battery, pin: 'plus' }, { part: resistor, pin: 'a' });
    board = addWire(board, { part: resistor, pin: 'b' }, { part: led, pin: 'anode' });
    board = addWire(board, { part: led, pin: 'cathode' }, { part: battery, pin: 'minus' });
    board = solderAll(board);
    expect(boardChecks(board)).toEqual([]);
    const drawn = ledLoop(330);
    const reference = new BoardSim();
    reference.sync(drawn.board);
    const sim = new BoardSim();
    sim.sync(board);
    const want = partOf(reference, drawn.led).amps ?? Number.NaN;
    expect(Math.abs((partOf(sim, led).amps ?? Number.NaN) - want) / want).toBeLessThan(1e-3);
  });

  it('joins a wire’s end to the leg in its hole, soldered to the leg’s pad', () => {
    const { board: built, resistor, led, battery } = onPerfboard();
    const id = layoutOf(built).boards[0].id;
    const end = (hole: string) => ({ hole: { board: id, hole, at: holePoint(built, hole) } });
    // Into the legs' own holes: the resistor's (row 2, columns 3 and 7), the LED's (column 8, rows 4 and 5).
    let board = connect(built, { pin: { part: battery, pin: 'plus' } }, end('2:3')).board;
    board = connect(board, end('2:7'), end('4:8')).board;
    board = solderAll(connect(board, { pin: { part: battery, pin: 'minus' } }, end('5:8')).board);
    expect(boardChecks(board)).toEqual([]);
    const net = electricalNets(board);
    expect(net({ part: battery, pin: 'plus' })).toBe(net({ part: resistor, pin: 'a' }));
    expect(net({ part: resistor, pin: 'b' })).toBe(net({ part: led, pin: 'anode' }));
    const sim = new BoardSim();
    sim.sync(board);
    expect(partOf(sim, led).amps ?? 0).toBeGreaterThan(0.02);
  });

  it('lights an LED soldered on one pad with the resistor’s leg', () => {
    // As the user built it: the LED stood in column 3, its short leg in the resistor's left leg's hole (row 2), its
    // long one under it; the battery's + in the LED's long leg's hole, its − in the resistor's right leg's.
    const { board: perf, led, battery } = onPerfboard();
    // On two AA cells (3 V), as the user's: the LED just over its knee, where the equations are touchiest.
    const built: Board = { ...perf, parts: perf.parts.map((p) => (p.id === battery ? { ...p, props: { ...p.props, supply: 'aa' } } : p)) };
    const doc = layoutOf(built).boards[0];
    const left = holePoint(built, '2:3');
    let board: Board = { ...built, parts: built.parts.map((p) => (p.id === led ? { ...p, rotation: 180 as const, x: left.x, y: left.y + 1.27 * UNITS_PER_MM } : p)) };
    const end = (hole: string) => ({ hole: { board: doc.id, hole, at: holePoint(board, hole) } });
    board = connect(board, { pin: { part: battery, pin: 'plus' } }, end('3:3')).board;
    board = solderAll(connect(board, { pin: { part: battery, pin: 'minus' } }, end('2:7')).board);
    expect(boardChecks(board).map((check) => check.title)).toEqual(['PB1 row 2, column 3 has two legs in it']);
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 0.5);
    expect(partOf(sim, led).amps ?? 0).toBeGreaterThan(0.003);
  });

  it('joins nothing wired hole to hole, as a breadboard would, and says which wires', () => {
    const { board: built, led, battery } = onPerfboard();
    const id = layoutOf(built).boards[0].id;
    const end = (hole: string) => ({ hole: { board: id, hole, at: holePoint(built, hole) } });
    // Into the holes beside the legs: the battery's + by the resistor's left leg, a link from beside its right leg to
    // beside the LED's long one, the battery's − by the LED's short one.
    let board = connect(built, { pin: { part: battery, pin: 'plus' } }, end('1:3')).board;
    board = connect(board, end('3:7'), end('3:8')).board;
    board = solderAll(connect(board, { pin: { part: battery, pin: 'minus' } }, end('6:8')).board);
    // Every end in a hole, the link's two included.
    expect(boardChecks(board).map((check) => check.title)).toEqual(['W1', 'W2', 'W2', 'W3'].map((wire) => `${wire}'s end on PB1 joins nothing`));
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 0.3);
    expect(partOf(sim, led).amps ?? 1).toBeLessThan(1e-6);
  });
});
