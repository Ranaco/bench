/**
 * A car built on the board: a chassis, two TT motors with wheels at its back, a steering axle and a servo at its
 * front, a battery. What the board makes of it (make.ts), and that it drives (sim/car.ts, the engine's Vehicle).
 */
import { describe, expect, it } from 'vitest';
import { addWire, EMPTY_BOARD, type Board, type PartKind, type Rotation } from '../builder/board';
import { place, run } from '../builder/fixtures';
import { addCircuitBoard, layoutOf, moveCircuitBoards } from '../layout/doc';
import { BoardSim } from '../sim';
import { UNITS_PER_MM } from '../three/board/scale';
import { WHEEL_ID } from './masses';
import { carOf } from './make';

/** Puts a part at (x, y) mm, turned. */
function put(board: Board, kind: PartKind, x: number, y: number, rotation: Rotation = 0, props?: Record<string, string | number>) {
  const added = place(board, kind, x * UNITS_PER_MM, y * UNITS_PER_MM, props);
  const turned = { ...added.board, parts: added.board.parts.map((p) => (p.id === added.id ? { ...p, rotation } : p)) };
  return { board: turned, id: added.id };
}

/**
 * A 220 × 140 mm chassis facing right (+x): its axle at the front, the motors at its back, left (up the screen) and
 * right, both turned a quarter so their shafts point across the car, the right one mirror-mounted (turned the other
 * way, or flipped upside down) or not; a 4 × AA pack across both motors, so they run as soon as it's built.
 */
function car({ mirrored = false, flipped = false, servo = true, wired = true } = {}) {
  let board = addCircuitBoard(EMPTY_BOARD, 'chassis', { x: 0, y: 0, width: 220, height: 140 }).board;
  const axle = put(board, 'axle', 185, 70);
  board = axle.board;
  const left = put(board, 'motor', 45, 25, 90, { model: 'tt', wheel: WHEEL_ID });
  board = left.board;
  const right = put(board, 'motor', 45, 115, mirrored ? 270 : 90, { model: 'tt', wheel: WHEEL_ID, mount: flipped ? 'flipped' : 'upright' });
  board = right.board;
  const battery = put(board, 'battery', 110, 70, 0, { supply: '4aa' });
  board = battery.board;
  if (servo) board = put(board, 'servo', 150, 70).board;
  if (wired) {
    board = addWire(board, { part: battery.id, pin: 'plus' }, { part: left.id, pin: 'plus' });
    board = addWire(board, { part: battery.id, pin: 'plus' }, { part: right.id, pin: 'plus' });
    board = addWire(board, { part: battery.id, pin: 'minus' }, { part: left.id, pin: 'minus' });
    board = addWire(board, { part: battery.id, pin: 'minus' }, { part: right.id, pin: 'minus' });
  }
  return { board, axle: axle.id, left: left.id, right: right.id, battery: battery.id };
}

describe('A car on the board', () => {
  it('rides on its chassis: its axle’s two wheels at the front, each motor’s wheel out at its side at the back', () => {
    const { board, axle, left, right } = car();
    const plan = carOf(board);
    if (!plan) throw new Error('no car');
    expect(plan.problems).toEqual([]);
    expect(plan.axle).toBe(axle);
    expect(plan.frame.forward).toEqual({ x: 1, y: 0 });
    const wheels = new Map(plan.wheels.map((wheel) => [wheel.part + wheel.side, wheel]));
    // The axle 75 mm in front of the chassis's middle, its wheels 65 mm either side.
    expect(wheels.get(`${axle}left`)?.at.x).toBeCloseTo(0.075, 6);
    expect(wheels.get(`${axle}left`)?.at.y).toBeCloseTo(0.065, 6);
    // Each motor's wheel on the outer end of its shaft: the shaft 19.3 mm behind the motor's middle.
    const l = wheels.get(`${left}left`);
    const r = wheels.get(`${right}right`);
    expect(l?.at.x).toBeCloseTo(-0.065 - 0.0193, 6);
    expect(r?.at.x).toBeCloseTo(-0.065 - 0.0193, 6);
    // The motors' middles 45 mm out from the car's middle, their wheels 19.3 mm further.
    expect(l?.at.y).toBeCloseTo(0.045 + 0.0193, 6);
    expect(r?.at.y).toBeCloseTo(-0.045 - 0.0193, 6);
    // Both turned the same way: both drive it forwards.
    expect([l?.sign, r?.sign]).toEqual([1, 1]);
    expect(plan.wheelbase).toBeCloseTo(0.075 + 0.065 + 0.0193, 6);
  });

  it('knows a mirror-mounted motor drives it backwards, as a real one would', () => {
    const plan = carOf(car({ mirrored: true }).board);
    const signs = plan?.wheels.filter((wheel) => wheel.role === 'driven').map((wheel) => wheel.sign);
    expect(signs).toEqual([1, -1]);
  });

  it('mounts a flipped motor as a real car does: its wheel in line with the other’s, driving the car backwards', () => {
    const { board, left, right } = car({ flipped: true });
    const plan = carOf(board);
    if (!plan) throw new Error('no car');
    expect(plan.problems).toEqual([]);
    const wheels = new Map(plan.wheels.map((wheel) => [wheel.part, wheel]));
    // Both shafts 19.3 mm behind their motors' middles: one line across the car, where turning it 270° puts it 38.6
    // mm out of line.
    expect(wheels.get(right)?.at.x).toBeCloseTo(wheels.get(left)?.at.x ?? Infinity, 9);
    expect(wheels.get(right)?.at.y).toBeCloseTo(-0.045 - 0.0193, 6);
    expect([wheels.get(left)?.sign, wheels.get(right)?.sign]).toEqual([1, -1]);
    const turned = new Map(carOf(car({ mirrored: true }).board)?.wheels.map((wheel) => [wheel.part, wheel]));
    expect((turned.get(right)?.at.x ?? 0) - (turned.get(left)?.at.x ?? 0)).toBeCloseTo(0.0386, 6);
  });

  it('only turns on the spot with one motor flipped, until its wires or its program turn it back', () => {
    const sim = new BoardSim();
    sim.sync(car({ flipped: true }).board);
    run(sim, 1);
    const car0 = sim.getSnapshot().vehicle;
    expect(Math.abs(car0?.spin ?? 0)).toBeGreaterThan(1);
    expect(car0?.distance ?? 0).toBeLessThan(0.3);
  });

  it('says a motor faces across the car without saying it has no wheel', () => {
    let board = car({ servo: false, wired: false }).board;
    const right = board.parts.filter((part) => part.kind === 'motor')[1];
    board = { ...board, parts: board.parts.map((part) => (part.id === right.id ? { ...part, rotation: 0 } : part)) };
    const problems = carOf(board)?.problems.join(' ') ?? '';
    expect(problems).toMatch(/wheel faces across the car/);
    expect(problems).not.toMatch(/No motor on it has a wheel|Only one driven wheel/);
  });

  it('says what it lacks to drive', () => {
    let board = addCircuitBoard(EMPTY_BOARD, 'chassis', { x: 0, y: 0, width: 220, height: 140 }).board;
    board = put(board, 'motor', 45, 25, 90, { model: 'tt' }).board;
    const plan = carOf(board);
    expect(plan?.problems.join(' ')).toMatch(/no steering axle/);
    expect(plan?.problems.join(' ')).toMatch(/No motor on it has a wheel/);
    expect(carOf(EMPTY_BOARD)).toBeUndefined();
  });

  it('drives forwards on its battery, straight with its servo in the middle', () => {
    const sim = new BoardSim();
    sim.sync(car().board);
    // A second: not yet as far as the cone in the room, a metre and a bit ahead.
    run(sim, 1);
    const car0 = sim.getSnapshot().vehicle;
    if (!car0) throw new Error('no car');
    expect(car0.drives).toBe(true);
    expect(car0.speed).toBeGreaterThan(0.5);
    expect(car0.distance).toBeGreaterThan(0.5);
    expect(Math.abs(car0.pose.heading)).toBeLessThan(0.01);
    sim.resetCar();
    expect(sim.getSnapshot().vehicle?.distance).toBe(0);
  });

  it('only turns on the spot with one motor mirror-mounted: one wheel forwards, the other back', () => {
    const sim = new BoardSim();
    sim.sync(car({ mirrored: true }).board);
    run(sim, 1);
    const car0 = sim.getSnapshot().vehicle;
    expect(Math.abs(car0?.spin ?? 0)).toBeGreaterThan(1);
    expect(car0?.distance ?? 0).toBeLessThan(0.3);
  });

  it('takes everything riding on it along when its chassis is moved', () => {
    const { board, axle, left } = car();
    const chassis = layoutOf(board).boards[0].id;
    const moved = moveCircuitBoards(board, [chassis], 50, 30);
    const before = carOf(board);
    const after = carOf(moved);
    expect(after?.riders).toEqual(before?.riders);
    // As far as the chassis went: its corner snaps to the half-pitch grid.
    const [from, to] = [layoutOf(board).boards[0], layoutOf(moved).boards[0]];
    for (const id of [axle, left]) {
      const was = board.parts.find((part) => part.id === id);
      const now = moved.parts.find((part) => part.id === id);
      expect((now?.x ?? 0) - (was?.x ?? 0)).toBeCloseTo((to.x - from.x) * UNITS_PER_MM, 6);
      expect((now?.y ?? 0) - (was?.y ?? 0)).toBeCloseTo((to.y - from.y) * UNITS_PER_MM, 6);
    }
  });

  it('stands still with nothing wired', () => {
    const sim = new BoardSim();
    sim.sync(car({ wired: false }).board);
    run(sim, 1);
    expect(sim.getSnapshot().vehicle?.distance).toBeLessThan(1e-9);
  });
});
