/** Wires in 3D: jumpers lying on the table along a clean route (or their bends), hopping over each other, coloured by what they carry. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { addPart, addWire, EMPTY_BOARD, type Board, type PartKind } from '../../builder/board';
import { CATALOG } from '../../builder/catalog';
import { crossing, tableRoute } from '../../builder/tableRoute';
import { dotsAlong, HOP, LaidRuns, LANE, LYING, onFloor, roundedCurve, TUBE_SIDES, tubePoints, tubeThrough, WIRE_COLOURS, WIRE_RADIUS, wireColours, WireLayout, wirePoints } from './wires3d';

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

  it('stays up on a raised board, both its ends being there, where its route strays past the board’s edge', () => {
    // A board 50 wide (x from 0 to 50), its top 30 up; past x = 50, the table.
    const ground = {
      top: (x: number) => (x <= 50 ? 30 : 0),
      edges: (from: { x: number }, to: { x: number }) => ((from.x - 50) * (to.x - 50) < 0 ? [(50 - from.x) / (to.x - from.x)] : []),
    };
    const a = new THREE.Vector3(40, 30, 0);
    const b = new THREE.Vector3(40, 30, 20);
    const route = [
      { x: 40, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 40, y: 20 },
    ];
    // Lying on what's there, it would hang down to the table past the edge; held at the board's top, it doesn't.
    expect(Math.min(...wirePoints([a], route, [b], [], ground).map((p) => p.y))).toBeCloseTo(LYING, 9);
    const held = wirePoints([a], route, [b], [], onFloor(ground, 30));
    expect(Math.min(...held.map((p) => p.y))).toBeGreaterThanOrEqual(30);
    for (const p of held.slice(1, -1)) expect(p.y).toBeCloseTo(30 + LYING, 9);
    // On the table (a floor of 0), it's laid on just what's there, as ever.
    expect(onFloor(ground, 0)).toBe(ground);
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

describe('a wire’s tube', () => {
  const route = [new THREE.Vector3(0, LYING, 0), new THREE.Vector3(300, LYING, 0), new THREE.Vector3(300, LYING, 200), new THREE.Vector3(40, LYING, 200)];

  it('has a ring only where the wire turns: a long straight run costs no more than a short one', () => {
    const points = tubePoints(roundedCurve(route));
    // Its two ends, and the two ends and five points between of each of its two rounded corners.
    expect(points).toHaveLength(2 + 2 * 7);
    expect(points[0].distanceTo(route[0])).toBeLessThan(1e-9);
    expect(points.at(-1)?.distanceTo(route[3])).toBeLessThan(1e-9);
    const longer = tubePoints(roundedCurve([route[0], new THREE.Vector3(3000, LYING, 0), new THREE.Vector3(3000, LYING, 200), new THREE.Vector3(40, LYING, 200)]));
    expect(longer).toHaveLength(points.length);
    // No two the same: a ring on top of another would have no way to face.
    for (let i = 1; i < points.length; i++) expect(points[i].distanceTo(points[i - 1])).toBeGreaterThan(1e-6);
  });

  it('is the wire’s thickness all the way along, its sides lined up from ring to ring, facing outwards', () => {
    const points = tubePoints(roundedCurve(route));
    const tube = tubeThrough(points, WIRE_RADIUS);
    expect(tube.positions).toHaveLength(points.length * TUBE_SIDES * 3);
    expect(tube.indices).toHaveLength((points.length - 1) * TUBE_SIDES * 6);
    const corner = (i: number) => new THREE.Vector3(tube.positions[3 * i], tube.positions[3 * i + 1], tube.positions[3 * i + 2]);
    const outward = (i: number) => new THREE.Vector3(tube.normals[3 * i], tube.normals[3 * i + 1], tube.normals[3 * i + 2]);
    for (let ring = 0; ring < points.length; ring++) {
      for (let side = 0; side < TUBE_SIDES; side++) {
        const i = ring * TUBE_SIDES + side;
        // (To four places: the tube's numbers are kept at the precision a graphics card works in.)
        expect(corner(i).distanceTo(points[ring])).toBeCloseTo(WIRE_RADIUS, 4);
        expect(outward(i).length()).toBeCloseTo(1, 4);
        expect(corner(i).sub(points[ring]).normalize().dot(outward(i))).toBeCloseTo(1, 4);
        // The same side of the next ring is straight along from this one, not round the tube from it: no twist.
        if (ring + 1 < points.length) expect(outward(i).dot(outward(i + TUBE_SIDES))).toBeGreaterThan(0.9);
      }
    }
    // Every triangle faces out of the tube: the way its corners go round is the way its ring's own points out.
    for (let t = 0; t < tube.indices.length; t += 3) {
      const [a, b, c] = [corner(tube.indices[t]), corner(tube.indices[t + 1]), corner(tube.indices[t + 2])];
      const facing = b.clone().sub(a).cross(c.clone().sub(a));
      expect(facing.dot(outward(tube.indices[t]))).toBeGreaterThan(0);
    }
  });

  it('is drawn with a fraction of the triangles a finely sliced one takes', () => {
    const curve = roundedCurve(route);
    const tube = tubeThrough(tubePoints(curve), WIRE_RADIUS);
    // As it used to be made: a slice every 2.5 units, ten sides.
    const sliced = new THREE.TubeGeometry(curve, Math.round(curve.getLength() / 2.5), WIRE_RADIUS, 10, false);
    expect(tube.indices.length).toBeLessThan((sliced.index?.count ?? 0) / 20);
  });
});

describe('the runs laid so far, sorted into squares', () => {
  it('give exactly the crossings that checking a new run against every one of them would, in the order they were laid', () => {
    let state = 12;
    const roll = () => {
      state = (Math.imul(state, 1664525) + 1013904223) | 0;
      return (state >>> 0) / 2 ** 32;
    };
    const point = () => ({ x: Math.round(roll() * 3000 - 1500), y: Math.round(roll() * 2000 - 1000) });
    // Mostly square to the grid, as wires run, with a few slanting ones (a wire bent by hand).
    const run = () => {
      const from = point();
      const kind = roll();
      const to = kind < 0.45 ? { x: from.x + Math.round(roll() * 900 - 450), y: from.y } : kind < 0.9 ? { x: from.x, y: from.y + Math.round(roll() * 900 - 450) } : point();
      return [from, to] as const;
    };
    const laid = new LaidRuns();
    const all: (readonly [{ x: number; y: number }, { x: number; y: number }])[] = [];
    let crossings = 0;
    for (let i = 0; i < 600; i++) {
      const [from, to] = run();
      const every = all.flatMap(([p, q]) => crossing(from, to, p, q)?.t ?? []);
      expect(laid.crossings(from, to), `run ${String(i)}`).toEqual(every);
      crossings += every.length;
      laid.add(from, to);
      all.push([from, to]);
    }
    expect(crossings).toBeGreaterThan(1000);
  });
});

describe('a wire laid where another already lies', () => {
  interface P {
    readonly x: number;
    readonly y: number;
  }
  const lay = (laid: LaidRuns, route: readonly P[]) => {
    for (let i = 1; i < route.length; i++) laid.add(route[i - 1], route[i]);
  };
  const runsOf = (route: readonly P[]) => route.slice(1).map((to, i) => [route[i], to] as const);
  const crossingsOf = (laid: LaidRuns, route: readonly P[]) => runsOf(route).reduce((sum, [from, to]) => sum + laid.crossings(from, to).length, 0);
  /** Out of a pin a little way, down, and across to another pin. */
  const route: readonly P[] = [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 100 },
    { x: 200, y: 100 },
  ];

  it('is left as it is when nothing lies there: the very same route comes back', () => {
    const laid = new LaidRuns();
    lay(laid, route);
    // Crossing a wire isn't lying on it, nor is running beside it a grid step away.
    const across = [
      { x: -40, y: 40 },
      { x: 60, y: 40 },
    ];
    const beside = [
      { x: 28, y: 0 },
      { x: 28, y: 100 },
    ];
    expect(laid.beside(across)).toBe(across);
    expect(laid.beside(beside)).toBe(beside);
    expect(new LaidRuns().beside(route)).toBe(route);
  });

  it('goes one wire’s width to the side of a wire that took the same route, its two ends where they were', () => {
    const laid = new LaidRuns();
    lay(laid, route);
    const second = laid.beside(route);
    expect(second).not.toBe(route);
    expect(second[0]).toEqual(route[0]);
    expect(second.at(-1)).toEqual(route.at(-1));
    for (const [from, to] of runsOf(second)) expect(laid.lainOn(from, to)).toBe(false);
    // Its long run down is beside the first wire's, not on it, and just a wire's width off.
    const down = runsOf(second).find(([from, to]) => Math.abs(from.x - to.x) < 1e-9 && Math.abs(to.y - from.y) > 50);
    expect(Math.abs((down?.[0].x ?? 0) - 8)).toBeCloseTo(LANE, 6);
    expect(LANE).toBeGreaterThan(2 * WIRE_RADIUS);
    // And it hops over nothing to get there.
    expect(crossingsOf(laid, second)).toBe(0);
  });

  it('gives three wires out of one pin a place each', () => {
    const laid = new LaidRuns();
    lay(laid, route);
    const second = laid.beside(route);
    lay(laid, second);
    const third = laid.beside(route);
    for (const [from, to] of runsOf(third)) expect(laid.lainOn(from, to)).toBe(false);
    const downAt = (wire: readonly P[]) => runsOf(wire).find(([from, to]) => Math.abs(from.x - to.x) < 1e-9 && Math.abs(to.y - from.y) > 50)?.[0].x;
    expect(new Set([downAt(route), downAt(second), downAt(third)].map((x) => Math.round((x ?? 0) * 1000))).size).toBe(3);
  });

  it('takes the side that keeps it from crossing the wires already there', () => {
    // Two wires from neighbouring pins on the left to neighbouring pins on the right, turning down the same gap.
    const upper = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ];
    const lower = upper.map((point) => ({ x: point.x, y: point.y + 20 }));
    const first = new LaidRuns();
    lay(first, upper);
    const under = first.beside(lower);
    // The lower one turns down sooner, inside the upper one's corner: later, and it would cross it twice.
    expect(under[1].x).toBeCloseTo(100 - LANE, 6);
    expect(crossingsOf(first, under)).toBe(0);
    // The other way up, it turns later.
    const other = new LaidRuns();
    lay(other, lower);
    const over = other.beside(upper);
    expect(over[1].x).toBeCloseTo(100 + LANE, 6);
    expect(crossingsOf(other, over)).toBe(0);
  });

  it('bows a straight wire out beside one that joins the same two pins', () => {
    const straight = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
    ];
    const laid = new LaidRuns();
    lay(laid, straight);
    const second = laid.beside(straight);
    expect(second).toHaveLength(4);
    expect(second[0]).toEqual(straight[0]);
    expect(second[3]).toEqual(straight[1]);
    expect(Math.abs(second[1].y)).toBeCloseTo(LANE, 6);
    expect(second[2].y).toBeCloseTo(second[1].y, 9);
  });

  it('finds a wire lying just the other side of the line between two squares of the table', () => {
    const laid = new LaidRuns();
    lay(laid, [
      { x: 119.5, y: 0 },
      { x: 119.5, y: 100 },
    ]);
    expect(laid.lainOn({ x: 121, y: 10 }, { x: 121, y: 90 })).toBe(true);
    expect(laid.lainOn({ x: 121, y: 110 }, { x: 121, y: 190 })).toBe(false);
  });

  it('is left on top when every place beside is taken', () => {
    const laid = new LaidRuns();
    const straight = [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
    ];
    for (let lane = -4; lane <= 4; lane++) lay(laid, straight.map((point) => ({ x: point.x, y: point.y + lane * LANE })));
    expect(laid.beside(straight)).toBe(straight);
  });

  it('leaves a short run alone rather than turn it round', () => {
    // A 3-unit step between two long runs that would both move towards each other.
    const laid = new LaidRuns();
    const stepped = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 3 },
      { x: 200, y: 3 },
    ];
    lay(laid, stepped);
    const second = laid.beside(stepped);
    for (const [from, to] of runsOf(second)) expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeGreaterThan(0);
    expect(second[0]).toEqual(stepped[0]);
    expect(second.at(-1)).toEqual(stepped.at(-1));
  });
});

describe('a board’s wires, laid out time after time', () => {
  interface P {
    readonly x: number;
    readonly y: number;
  }
  interface Wire {
    readonly id: string;
    route: readonly P[];
    bent: boolean;
  }
  let state = 7;
  const roll = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 2 ** 32;
  };
  const pick = (n: number) => Math.floor(roll() * n);
  // Pins on a coarse grid in a small patch of table, so wires often take the same way.
  const pin = (): P => ({ x: pick(9) * 40, y: pick(7) * 40 });
  /** Out of a pin a little way, across, down and in: as a clean square route goes. */
  const routeOf = (): P[] => {
    const [a, b] = [pin(), pin()];
    const mid = pick(9) * 40;
    return [a, { x: a.x + 8, y: a.y }, { x: mid, y: a.y }, { x: mid, y: b.y }, { x: b.x - 8, y: b.y }, b].filter((point, i, all) => i === 0 || point.x !== all[i - 1].x || point.y !== all[i - 1].y);
  };
  const layOut = (layout: WireLayout, wires: readonly Wire[], moving: boolean) => {
    const pass = layout.begin(
      wires.map((wire) => wire.id),
      moving,
    );
    return new Map(wires.map((wire) => [wire.id, pass.lay(wire.id, wire.route, wire.bent)]));
  };

  it('always come out as laying every wire afresh would, whatever changed since the last layout', () => {
    let wires: Wire[] = Array.from({ length: 36 }, (_, i) => ({ id: `w${String(i)}`, route: routeOf(), bent: false }));
    const layout = new WireLayout();
    let next = wires.length;
    let kept = 0;
    let movedOver = 0;
    for (let step = 0; step < 160; step++) {
      const kind = roll();
      if (kind < 0.6) {
        // A part moved: a few wires take new routes. Now and then, one is bent by hand, or straightened again.
        for (let n = 1 + pick(3); n > 0; n--) {
          const wire = wires[pick(wires.length)];
          wire.route = routeOf();
          wire.bent = roll() < 0.1;
        }
      } else if (kind < 0.7) {
        wires = [...wires, { id: `w${String(next++)}`, route: routeOf(), bent: false }];
      } else if (kind < 0.8 && wires.length > 20) {
        wires = wires.filter((_, i) => i !== pick(wires.length));
      } else if (kind < 0.85) {
        // The same wires in another order: which makes way for which changes.
        const [i, j] = [pick(wires.length), pick(wires.length)];
        [wires[i], wires[j]] = [wires[j], wires[i]];
      }
      // Sometimes it's a drag: a few rough layouts with one wire's route changing each frame, before things rest.
      if (roll() < 0.3) {
        for (let frame = 1 + pick(4); frame > 0; frame--) {
          wires[pick(wires.length)].route = routeOf();
          layOut(layout, wires, true);
        }
      }
      const got = layOut(layout, wires, false);
      kept += layout.tally.kept;
      const fresh = layOut(new WireLayout(), wires, false);
      for (const wire of wires) {
        expect(got.get(wire.id), `step ${String(step)}, ${wire.id}`).toEqual(fresh.get(wire.id));
        if (got.get(wire.id)?.lying !== wire.route) movedOver += 1;
      }
    }
    // It isn’t trivially so: wires do get moved over, and wires do keep their places from one layout to the next.
    expect(movedOver).toBeGreaterThan(500);
    expect(kept).toBeGreaterThan(1000);
  });

  it('keep a wire where it lay when nothing near it has changed, and look again when something has', () => {
    const trunk = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 200 },
    ];
    const far = [
      { x: 2000, y: 0 },
      { x: 2000, y: 200 },
    ];
    const wires: Wire[] = [
      { id: 'a', route: trunk, bent: false },
      { id: 'b', route: [...trunk], bent: false },
      { id: 'c', route: far, bent: false },
    ];
    const layout = new WireLayout();
    const first = layOut(layout, wires, false);
    expect(layout.tally).toEqual({ placed: 3, kept: 0 });
    expect(first.get('b')?.lying).not.toBe(wires[1].route);
    // Nothing changed: nothing is looked for again, and the same places come back.
    const again = layOut(layout, wires, false);
    expect(layout.tally).toEqual({ placed: 0, kept: 3 });
    expect(again.get('b')?.lying).toBe(first.get('b')?.lying);
    // The far wire moves: the two that share a way out of their pin aren't looked at.
    wires[2].route = far.map((point) => ({ x: point.x + 40, y: point.y }));
    layOut(layout, wires, false);
    expect(layout.tally).toEqual({ placed: 1, kept: 2 });
    // The first of the two goes elsewhere: the second has its own route to itself again.
    wires[0].route = [
      { x: 0, y: 400 },
      { x: 200, y: 400 },
    ];
    const alone = layOut(layout, wires, false);
    expect(layout.tally).toEqual({ placed: 2, kept: 1 });
    expect(alone.get('b')?.lying).toBe(wires[1].route);
  });

  it('while something is on the move, find room only for the wires that move, then place every wire once it rests', () => {
    const trunk = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 200 },
    ];
    const wires: Wire[] = [
      { id: 'a', route: trunk, bent: false },
      { id: 'b', route: [...trunk], bent: false },
    ];
    const layout = new WireLayout();
    const first = layOut(layout, wires, false);
    // The first wire is dragged away: the second keeps the place it had beside it, for now.
    wires[0].route = [
      { x: 0, y: 400 },
      { x: 200, y: 400 },
    ];
    const dragging = layOut(layout, wires, true);
    expect(layout.tally).toEqual({ placed: 1, kept: 1 });
    expect(dragging.get('b')?.lying).toBe(first.get('b')?.lying);
    // At rest, with nothing changed since the last frame of the drag: every wire is placed afresh all the same.
    const rested = layOut(layout, wires, false);
    expect(layout.tally).toEqual({ placed: 2, kept: 0 });
    expect(rested.get('b')?.lying).toBe(wires[1].route);
  });

  it('leave a wire bent by hand where it was put, even on top of another', () => {
    const straight = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ];
    const wires: Wire[] = [
      { id: 'a', route: straight, bent: false },
      { id: 'b', route: [...straight], bent: true },
    ];
    const got = layOut(new WireLayout(), wires, false);
    expect(got.get('b')?.lying).toBe(wires[1].route);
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

describe('a wire’s two sizes', () => {
  it('are its sleeve, as printed for 22 AWG hook-up wire, and the copper in it, from the engine’s own jumper', async () => {
    const { CORE_MM, CORE_RADIUS, WIRE_MM, WIRE_RADIUS } = await import('./wires3d');
    const { UNITS_PER_MM } = await import('./scale');
    // 0.058 inch outside, printed (docs/3d-sizes.md).
    expect(WIRE_MM).toBeCloseTo(0.058 * 25.4, 2);
    // 22 AWG by ASTM B258: 0.127 mm × 92^(14/39). Through x-ray this is all of a wire that's drawn.
    expect(CORE_MM).toBeCloseTo(0.127 * 92 ** ((36 - 22) / 39), 9);
    expect(CORE_MM).toBeCloseTo(0.644, 3);
    expect(CORE_RADIUS).toBeCloseTo((CORE_MM / 2) * UNITS_PER_MM, 12);
    expect(WIRE_RADIUS).toBeCloseTo((WIRE_MM / 2) * UNITS_PER_MM, 12);
    // The copper is well inside its sleeve: under half as thick.
    expect(CORE_MM / WIRE_MM).toBeLessThan(0.5);
  });
});
