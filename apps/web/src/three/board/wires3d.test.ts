/** Wires in 3D: jumpers lying on the table along a clean route (or their bends), hopping over each other, coloured by what they carry. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { addPart, addWire, EMPTY_BOARD, type Board, type PartKind } from '../../builder/board';
import { CATALOG } from '../../builder/catalog';
import { crossing, tableRoute } from '../../builder/tableRoute';
import { dotsAlong, HOP, LYING, roundedCurve, WIRE_COLOURS, wireColours, wirePoints } from './wires3d';

describe('a wire’s route along the table', () => {
  it('is clean and square by default: every run straight across or straight along', () => {
    const route = tableRoute({ at: { x: 0, y: 0 }, facing: { x: 1, y: 0 } }, { at: { x: 200, y: 80 }, facing: { x: -1, y: 0 } });
    expect(route[0]).toEqual({ x: 0, y: 0 });
    expect(route.at(-1)).toEqual({ x: 200, y: 80 });
    for (let i = 1; i < route.length; i++) expect(route[i].x === route[i - 1].x || route[i].y === route[i - 1].y, JSON.stringify(route)).toBe(true);
  });

  it('runs straight through the bends it’s given, diagonally if they say so, and straight across with none', () => {
    const a = { at: { x: 0, y: 0 }, facing: { x: 1, y: 0 } };
    const b = { at: { x: 200, y: 80 }, facing: { x: -1, y: 0 } };
    expect(tableRoute(a, b, [{ x: 60, y: 60 }])).toEqual([{ x: 0, y: 0 }, { x: 60, y: 60 }, { x: 200, y: 80 }]);
    expect(tableRoute(a, b, [])).toEqual([{ x: 0, y: 0 }, { x: 200, y: 80 }]);
  });

  it('finds where two runs cross, but not where they only meet at an end', () => {
    const at = crossing({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 4, y: -5 }, { x: 4, y: 5 });
    expect(at?.t).toBeCloseTo(0.4, 9);
    expect(crossing({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 9 })).toBeUndefined();
  });
});

describe('a wire in 3D', () => {
  it('comes down from its pin, lies on the table along its route, and goes into its hole at the other end', () => {
    const pin = new THREE.Vector3(0, 30, 0);
    const off = new THREE.Vector3(-6, 30, 0);
    const hole = new THREE.Vector3(100, 0, 40);
    const points = wirePoints([pin, off], [{ x: -6, y: 0 }, { x: -6, y: 40 }, { x: 100, y: 40 }], [hole]);
    expect(points[0]).toEqual(pin);
    expect(points.at(-1)).toEqual(hole);
    // Every point of the route itself lies on the table.
    for (const p of points.slice(2, -1)) expect(p.y).toBeCloseTo(LYING, 9);
    const curve = roundedCurve(points);
    expect(curve.getPoint(0).distanceTo(pin)).toBeLessThan(1e-6);
    expect(curve.getPoint(1).distanceTo(hole)).toBeLessThan(1e-6);
    for (let t = 0; t <= 1; t += 0.01) expect(curve.getPoint(t).y).toBeGreaterThanOrEqual(-1e-9);
  });

  it('hops over a wire it crosses, high enough to clear it, and lies flat again either side', () => {
    const points = wirePoints([], [{ x: 0, y: 0 }, { x: 100, y: 0 }], [], [[0.5]]);
    const top = Math.max(...points.map((p) => p.y));
    expect(top).toBeCloseTo(LYING + HOP.high, 9);
    expect(points.find((p) => p.y === top)?.x).toBeCloseTo(50, 9);
    expect(points[0].y).toBeCloseTo(LYING, 9);
    expect(points.at(-1)?.y).toBeCloseTo(LYING, 9);
  });

  it('carries current’s dots evenly along it, starting where the flow has got to, either way', () => {
    const curve = new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 0, 0));
    const xs = dotsAlong(curve, 100, 5, 18).map((p) => Math.round(p.x));
    expect(xs).toEqual([5, 23, 41, 59, 77, 95]);
    expect(dotsAlong(curve, 100, -13, 18)[0].x).toBeCloseTo(5, 6);
  });
});

describe('wire colours', () => {
  it('make ground black and a supply red, and give each signal one colour of its own', () => {
    let board: Board = EMPTY_BOARD;
    const add = (kind: PartKind, x: number) => {
      const made = addPart(board, kind, x, 0, CATALOG[kind].defaults);
      board = made.board;
      return made.id;
    };
    const battery = add('battery', 0);
    const ground = add('ground', 100);
    const led = add('led', 200);
    const resistor = add('resistor', 300);
    const knob = add('knob', 400);
    board = addWire(board, { part: battery, pin: 'minus' }, { part: ground, pin: 'pin' });
    board = addWire(board, { part: battery, pin: 'plus' }, { part: resistor, pin: 'a' });
    board = addWire(board, { part: resistor, pin: 'b' }, { part: led, pin: 'anode' });
    board = addWire(board, { part: led, pin: 'cathode' }, { part: knob, pin: 'wiper' });
    const colours = wireColours(board);
    const [toGround, toSupply, signal, other] = board.wires.map((w) => colours.get(w.id));
    expect(toGround).toBe(WIRE_COLOURS.ground);
    expect(toSupply).toBe(WIRE_COLOURS.supply);
    expect(WIRE_COLOURS.signals).toContain(signal);
    expect(WIRE_COLOURS.signals).toContain(other);
    expect(signal).not.toBe(other);
  });
});
