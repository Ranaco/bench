import { describe, expect, it } from 'vitest';
import { addWire, EMPTY_BOARD, type Board, type PinRef } from '../builder/board';
import { pinAt } from '../builder/catalog';
import { ledLoop, partOf, place } from '../builder/fixtures';
import { BoardSim } from '../sim';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { copperOf, electricalNets, touchesOf, trackLimit, trackOhms } from './copper';
import { boardChecks } from './checks';
import { addCircuitBoard, addTrack, layoutOf, pasteCircuitBoards, removeTracks, rotateCircuitBoards, trackPath } from './doc';
import { parseBoard } from '../builder/save';
import { resizeCircuitBoard } from './resize';
import { placeWhere } from './mount';
import { solderAll, toggleJoint } from './solder';

const mm = (at: { x: number; y: number }) => ({ x: at.x * MM_PER_UNIT, y: at.y * MM_PER_UNIT });
const over = (x: number, y: number) => ({ x: x * UNITS_PER_MM, y: y * UNITS_PER_MM });

/** A 60 × 40 mm PCB with its corner at (0, 0), and a part put on it at (x, y) mm. */
function onPcb(kind: 'resistor' | 'led', x: number, y: number, board?: Board, rotation: 0 | 90 = 0) {
  const base = board ?? addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 60, height: 40 }).board;
  const added = place(base, kind);
  const turned = { ...added.board, parts: added.board.parts.map((p) => (p.id === added.id ? { ...p, rotation } : p)) };
  // Its legs soldered to their pads.
  return { board: solderAll(placeWhere(turned, added.id, over(x, y))), id: added.id };
}

const pinMm = (board: Board, ref: PinRef) => mm(pinAt(board.parts.find((p) => p.id === ref.part) ?? board.parts[0], ref.pin));

/** A track drawn from one pad to another, as the board draws it. */
function track(board: Board, from: PinRef, to: PinRef, width = 0.5): Board {
  const pcb = layoutOf(board).boards.find((doc) => doc.kind === 'pcb');
  return addTrack(board, pcb?.id ?? '', { from, to, points: trackPath(pinMm(board, from), pinMm(board, to)), width }).board;
}

describe('a PCB', () => {
  it('takes a part anywhere on it, its pads on the 0.05 in grid', () => {
    const { board, id } = onPcb('resistor', 20.3, 10.1);
    const part = board.parts.find((p) => p.id === id);
    expect(part?.onBoard).toBe(layoutOf(board).boards[0].id);
    const a = pinMm(board, { part: id, pin: 'a' });
    expect(Math.abs(a.x / 1.27 - Math.round(a.x / 1.27))).toBeLessThan(1e-6);
    expect(Math.abs(a.y / 1.27 - Math.round(a.y / 1.27))).toBeLessThan(1e-6);
  });

  it('runs a track straight, then at 45°', () => {
    expect(trackPath({ x: 0, y: 0 }, { x: 10, y: 4 })).toEqual([
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 10, y: 4 },
    ]);
    expect(trackPath({ x: 0, y: 0 }, { x: 0, y: 7 })).toHaveLength(2);
  });

  it('gives a track its copper’s resistance, and IPC-2221’s current for its width', () => {
    // 10 mm of 0.5 mm, 1 oz: ρL/A = 1.72e-8 × 0.01 / (0.5e-3 × 34.8e-6) ≈ 9.9 mΩ.
    expect(trackOhms({ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], width: 0.5 })).toBeCloseTo(0.00991, 4);
    // IPC-2221, outer layer, 10 °C: 1 A needs about 0.30 mm of 1 oz copper (Digi-Key's calculator agrees).
    expect(trackLimit(0.3)).toBeGreaterThan(0.95);
    expect(trackLimit(0.3)).toBeLessThan(1.1);
    expect(trackLimit(1)).toBeGreaterThan(trackLimit(0.5));
  });

  it('joins two pads with a track, and lights an LED as wires would', () => {
    const first = onPcb('resistor', 15, 10);
    const resistor = first.id;
    const led = onPcb('led', 35, 10, first.board);
    let board = led.board;
    const battery = place(board, 'battery', -300, 300);
    board = battery.board;
    const ground = place(board, 'ground', -300, 500);
    board = ground.board;
    board = track(board, { part: resistor, pin: 'b' }, { part: led.id, pin: 'anode' });
    board = addWire(board, { part: battery.id, pin: 'plus' }, { part: resistor, pin: 'a' });
    board = addWire(board, { part: led.id, pin: 'cathode' }, { part: battery.id, pin: 'minus' });
    board = addWire(board, { part: battery.id, pin: 'minus' }, { part: ground.id, pin: 'pin' });
    expect(electricalNets(board)({ part: resistor, pin: 'b' })).toBe(electricalNets(board)({ part: led.id, pin: 'anode' }));
    expect(copperOf(board)).toHaveLength(1);
    const sim = new BoardSim();
    sim.sync(board);
    const drawn = ledLoop(330);
    const reference = new BoardSim();
    reference.sync(drawn.board);
    const got = partOf(sim, led.id).amps ?? 0;
    const want = partOf(reference, drawn.led).amps ?? 1;
    expect(Math.abs(got - want) / want).toBeLessThan(1e-3);
  });

  it('joins copper that touches: a track over another pad is a short, and says so', () => {
    const first = onPcb('resistor', 10, 20);
    const left = first.id;
    const right = onPcb('resistor', 40, 20, first.board);
    // Turned, its pads lie across the track's way.
    const middle = onPcb('led', 25, 20, right.board, 90);
    let board = middle.board;
    // From the left resistor straight to the right one, right over the LED's pads.
    board = track(board, { part: left, pin: 'b' }, { part: right.id, pin: 'a' });
    const doc = layoutOf(board).boards[0];
    expect(touchesOf(board, doc).some((touch) => touch.pad?.part === middle.id)).toBe(true);
    expect(electricalNets(board)({ part: left, pin: 'b' })).toBe(electricalNets(board)({ part: middle.id, pin: 'anode' }));
    expect(boardChecks(board).some((check) => check.title.startsWith('A track runs over D1'))).toBe(true);
  });

  it('takes a track away', () => {
    const { board, id } = onPcb('resistor', 15, 10);
    const led = onPcb('led', 35, 10, board);
    const drawn = track(led.board, { part: id, pin: 'b' }, { part: led.id, pin: 'anode' });
    const trackId = layoutOf(drawn).boards[0].tracks?.[0].id ?? '';
    expect(layoutOf(removeTracks(drawn, [trackId])).boards[0].tracks).toEqual([]);
  });
});

/**
 * Copper drawn as on a real board: tracks anywhere, before any part's there, and what touches them joined; each leg
 * joined to its pad once soldered (layout/islands.ts, layout/solder.ts).
 */
describe('a PCB’s copper as it lies', () => {
  /** A bare 60 × 40 mm PCB with one track on it, from (10, 10) mm to (30, 10), on the pad grid, and nothing else. */
  function bare() {
    const added = addCircuitBoard(EMPTY_BOARD, 'pcb', { x: 0, y: 0, width: 60, height: 40 });
    const drawn = addTrack(added.board, added.id, { points: trackPath({ x: 10.16, y: 10.16 }, { x: 30.48, y: 10.16 }), width: 0.5 });
    return { board: drawn.board, pcb: added.id, track: drawn.id };
  }

  /**
   * The resistor with its right leg on the track's left end, the LED with its long leg on its right end (put there
   * after the track), the battery wired to the resistor's other leg and the LED's short one.
   */
  function onTrack(board: Board) {
    const resistor = place(board, 'resistor', 0, 0, { ohms: 330 });
    // Its legs ±5.08 mm about its middle: the right one at (10.16, 10.16).
    let next = placeWhere(resistor.board, resistor.id, over(10.16 - 5.08, 10.16));
    const led = place(next, 'led');
    // Its long leg 1.27 mm above its middle: at (30.48, 10.16).
    next = placeWhere(led.board, led.id, over(30.48, 10.16 + 1.27));
    const battery = place(next, 'battery', -300, 300);
    next = addWire(battery.board, { part: battery.id, pin: 'plus' }, { part: resistor.id, pin: 'a' });
    next = addWire(next, { part: led.id, pin: 'cathode' }, { part: battery.id, pin: 'minus' });
    return { board: next, resistor: resistor.id, led: led.id, battery: battery.id };
  }

  const ledAmps = (board: Board, led: string) => {
    const sim = new BoardSim();
    sim.sync(board);
    return { amps: partOf(sim, led).amps ?? 0, tracks: sim.getSnapshot().tracks };
  };

  it('keeps a track drawn on a bare board, with no pad at either end, saved, loaded and copied', () => {
    const { board, track: id } = bare();
    const back = layoutOf(parseBoard(JSON.stringify(board)) ?? EMPTY_BOARD).boards[0];
    expect(back.tracks).toEqual(layoutOf(board).boards[0].tracks);
    const pasted = pasteCircuitBoards(board, [layoutOf(board).boards[0]], new Map(), 70, 0);
    const copy = layoutOf(pasted.board).boards[1];
    expect(copy.tracks).toHaveLength(1);
    expect(copy.tracks?.[0].id).not.toBe(id);
    expect(copy.tracks?.[0].points[0].x).toBeCloseTo(80.16, 6);
  });

  it('joins the legs put on a track’s ends afterwards, once they’re soldered, and lights the LED as wires would', () => {
    const { board: copper } = bare();
    const { board, led, resistor } = onTrack(copper);
    // Not soldered: loose, and said so.
    expect(Math.abs(ledAmps(board, led).amps)).toBeLessThan(1e-9);
    expect(boardChecks(board).map((check) => check.title)).toEqual(["R1 isn't soldered", "D1 isn't soldered"]);
    const soldered = solderAll(board);
    expect(boardChecks(soldered)).toEqual([]);
    expect(electricalNets(soldered)({ part: resistor, pin: 'b' })).toBe(electricalNets(soldered)({ part: led, pin: 'anode' }));
    const drawn = ledLoop(330);
    const reference = new BoardSim();
    reference.sync(drawn.board);
    const want = partOf(reference, drawn.led).amps ?? 1;
    const got = ledAmps(soldered, led);
    expect(Math.abs(got.amps - want) / want).toBeLessThan(1e-3);
    // The track carries it.
    const trackId = layoutOf(soldered).boards[0].tracks?.[0].id ?? '';
    expect(got.tracks[trackId]).toBeCloseTo(got.amps, 6);
  });

  it('carries current along a branching track’s pieces, none along a stub off it that goes nowhere', () => {
    const { board: copper, pcb } = bare();
    // A stub from the middle of the track, down 10 mm, its end on nothing.
    const stub = addTrack(copper, pcb, { points: [{ x: 20.32, y: 10.16 }, { x: 20.32, y: 20.32 }], width: 0.5 });
    const { board, led } = onTrack(stub.board);
    const got = ledAmps(solderAll(board), led);
    expect(got.amps).toBeGreaterThan(0.02);
    // The stub joins the track (one end on it), but nothing flows along it; its other end, on nothing, is said.
    expect(boardChecks(solderAll(board)).map((check) => check.title)).toEqual(["A track's end on PCB1 touches nothing"]);
    expect(got.tracks[stub.id] ?? 0).toBeLessThan(1e-9);
  });

  it('keeps a PCB’s solder on its legs as it’s turned, resized, saved and copied', () => {
    const { board: copper } = bare();
    const { board: built, led, resistor } = onTrack(copper);
    const board = solderAll(built);
    const doc = layoutOf(board).boards[0];
    const lit = (b: Board) => ledAmps(b, led).amps > 0.02;
    expect(lit(board)).toBe(true);
    expect(lit(rotateCircuitBoards(board, [doc.id]))).toBe(true);
    expect(lit(resizeCircuitBoard(board, doc.id, { x: doc.x - 10, y: doc.y, width: doc.width + 10, height: doc.height }))).toBe(true);
    expect(lit(parseBoard(JSON.stringify(board)) ?? EMPTY_BOARD)).toBe(true);
    const pasted = pasteCircuitBoards(board, [doc], new Map([[resistor, 'p90']]), 70, 0);
    expect(layoutOf(pasted.board).boards[1].joints).toEqual([`p90.a`, `p90.b`]);
  });

  it('takes a PCB from before as soldered everywhere, and the iron’s first touch takes the solder off just that leg', () => {
    const { board: copper } = bare();
    const { board: built, led, resistor } = onTrack(copper);
    const old: Board = { ...built, layout: { boards: layoutOf(built).boards.map(({ joints: _, ...doc }) => doc) } };
    expect(ledAmps(old, led).amps).toBeGreaterThan(0.02);
    const touched = toggleJoint(old, layoutOf(old).boards[0].id, `${resistor}.a`);
    expect([...(layoutOf(touched).boards[0].joints ?? [])].sort()).toEqual([`${led}.anode`, `${led}.cathode`, `${resistor}.b`].sort());
    expect(Math.abs(ledAmps(touched, led).amps)).toBeLessThan(1e-9);
  });
});
