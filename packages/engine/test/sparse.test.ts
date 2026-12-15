import { describe, expect, it } from 'vitest';
import { Circuit, Ground, GROUND, Resistor, SingularMatrix, Switch, TACT_SWITCH, type Node, type Part, type Readings, type Stamp } from '../src/index';
import { solveInPlace } from '../src/linear';
import { SparseSolver } from '../src/sparse';
import { Source } from './fixtures';

/** A conductance to ground of any size, even less than nothing: for making equations that have no answer. */
class Leak implements Part {
  constructor(
    readonly name: string,
    readonly pin: Node,
    public siemens: number,
  ) {}

  stamp(s: Stamp): void {
    s.conductance(this.pin, GROUND, this.siemens);
  }

  current(r: Readings): number {
    return r.voltage(this.pin) * this.siemens;
  }
}

/** A matrix as rows of numbers, given to the solver place by place (zeros left out). */
function give(solver: SparseSolver, rows: readonly (readonly number[])[]): void {
  solver.start(rows.length);
  rows.forEach((row, r) => {
    row.forEach((value, c) => {
      if (value !== 0) solver.add(r, c, value);
    });
  });
}

function solveSparse(solver: SparseSolver, rows: readonly (readonly number[])[], b: readonly number[]): number[] | undefined {
  give(solver, rows);
  const eliminated = solver.eliminate();
  return eliminated ? Array.from(eliminated.solve(Float64Array.from(b))) : undefined;
}

const solvePlain = (rows: readonly (readonly number[])[], b: readonly number[]) => Array.from(solveInPlace(Float64Array.from(rows.flat()), Float64Array.from(b), rows.length));

/** The same numbers every run. */
function dice(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 2 ** 32;
  };
}

/** A circuit's kind of matrix: resistors between random nodes (and to ground), and a few voltage sources. */
function circuitLike(nodes: number, sources: number, roll: () => number): { rows: number[][]; b: number[] } {
  const n = nodes + sources;
  const rows = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const b = new Array<number>(n).fill(0);
  const between = (i: number, j: number, g: number) => {
    rows[i][i] += g;
    rows[j][j] += g;
    rows[i][j] -= g;
    rows[j][i] -= g;
  };
  // A chain, so every node is joined to the rest, then a few links across it.
  for (let i = 1; i < nodes; i++) between(i - 1, i, 10 ** (4 * roll() - 3));
  for (let i = 0; i < nodes / 3; i++) {
    const [from, to] = [Math.floor(roll() * nodes), Math.floor(roll() * nodes)];
    if (from !== to) between(from, to, 10 ** (4 * roll() - 3));
  }
  for (let i = 0; i < nodes; i += 4) rows[i][i] += 10 ** (2 * roll() - 3);
  for (let k = 0; k < sources; k++) {
    // Each on a node of its own: two on one node would have no single answer.
    const node = 8 * k + Math.floor(roll() * 8);
    rows[node][nodes + k] += 1;
    rows[nodes + k][node] += 1;
    b[nodes + k] = 10 * roll();
  }
  for (let i = 0; i < nodes; i += 3) b[i] += roll() - 0.5;
  return { rows, b };
}

function expectClose(actual: readonly number[], wanted: readonly number[]): void {
  expect(actual).toHaveLength(wanted.length);
  wanted.forEach((value, i) => {
    expect(Math.abs(actual[i] - value), `x[${String(i)}]: ${String(actual[i])} for ${String(value)}`).toBeLessThanOrEqual(1e-9 + 1e-9 * Math.abs(value));
  });
}

describe('The quick solver', () => {
  it('solves a small system', () => {
    // 2x + y = 5, x + 3y = 10  →  x = 1, y = 3
    expectClose(
      solveSparse(
        new SparseSolver(),
        [
          [2, 1],
          [1, 3],
        ],
        [5, 10],
      ) ?? [],
      [1, 3],
    );
  });

  it('pivots past a zero on the diagonal', () => {
    // 0x + y = 2, x + y = 5  →  x = 3, y = 2
    expectClose(
      solveSparse(
        new SparseSolver(),
        [
          [0, 1],
          [1, 1],
        ],
        [2, 5],
      ) ?? [],
      [3, 2],
    );
  });

  it('leaves a system with no single answer to the plain solver', () => {
    const solver = new SparseSolver();
    expect(
      solveSparse(
        solver,
        [
          [1, 2],
          [2, 4],
        ],
        [1, 2],
      ),
    ).toBeUndefined();
    expect(solver.tally).toEqual({ chosen: 0, reused: 0, plain: 1 });
    // A whole column of nothing, too.
    expect(
      solveSparse(
        new SparseSolver(),
        [
          [1, 0],
          [1, 0],
        ],
        [1, 2],
      ),
    ).toBeUndefined();
  });

  it('solves no equations at all', () => {
    expect(solveSparse(new SparseSolver(), [], [])).toEqual([]);
  });

  it('agrees with the plain solver on matrices shaped like circuits, of every size', () => {
    const roll = dice(7);
    for (let nodes = 1; nodes <= 60; nodes++) {
      const { rows, b } = circuitLike(nodes, Math.floor(nodes / 8), roll);
      expectClose(solveSparse(new SparseSolver(), rows, b) ?? [], solvePlain(rows, b));
    }
  });

  it('gives the matrix back in full, for the plain solver', () => {
    const solver = new SparseSolver();
    solver.start(2);
    solver.add(0, 0, 1);
    solver.add(1, 0, 3);
    solver.add(0, 0, 1);
    solver.add(1, 1, 4);
    expect(Array.from(solver.dense())).toEqual([2, 0, 3, 4]);
  });

  it('chooses its order once, and runs it again on new numbers', () => {
    const roll = dice(11);
    const solver = new SparseSolver();
    const { rows, b } = circuitLike(40, 4, roll);
    for (let round = 0; round < 20; round++) {
      // The same places, every number a little different.
      const now = rows.map((row) => row.map((value) => value * (1 + 0.2 * roll())));
      expectClose(solveSparse(solver, now, b) ?? [], solvePlain(now, b));
    }
    expect(solver.tally).toEqual({ chosen: 1, reused: 19, plain: 0 });
  });

  it('chooses again when a number it divides by has shrunk to nothing', () => {
    const solver = new SparseSolver();
    const first = [
      [5, 1, 0],
      [1, 4, 1],
      [0, 1, 3],
    ];
    expectClose(solveSparse(solver, first, [1, 2, 3]) ?? [], solvePlain(first, [1, 2, 3]));
    // The same places, but every diagonal number is now far smaller than its neighbours.
    const second = [
      [1e-9, 1, 0],
      [1, 1e-9, 1],
      [0, 1, 3],
    ];
    expectClose(solveSparse(solver, second, [1, 2, 3]) ?? [], solvePlain(second, [1, 2, 3]));
    expect(solver.tally.chosen).toBe(2);
    // Both orders are kept: going back to the first numbers doesn't choose a third time.
    expectClose(solveSparse(solver, first, [1, 2, 3]) ?? [], solvePlain(first, [1, 2, 3]));
    expectClose(solveSparse(solver, second, [1, 2, 3]) ?? [], solvePlain(second, [1, 2, 3]));
    expect(solver.tally.chosen).toBe(2);
  });

  it('takes the same board set out in different places, as a pin driven high or low is', () => {
    const solver = new SparseSolver();
    // Three nodes in a row; the "pin" (node 1) tied to node 0, then to node 2 instead.
    const high = [
      [3, -2, 0],
      [-2, 2.5, 0],
      [0, 0, 1],
    ];
    const low = [
      [1, 0, 0],
      [0, 2.5, -2],
      [0, -2, 3],
    ];
    for (let round = 0; round < 6; round++) {
      const rows = round % 2 === 0 ? high : low;
      expectClose(solveSparse(solver, rows, [1, 0, 2]) ?? [], solvePlain(rows, [1, 0, 2]));
    }
    // An order for the first layout, another once the second adds places; after that both layouts run it.
    expect(solver.tally).toEqual({ chosen: 2, reused: 4, plain: 0 });
    expect(solver.entries).toBe(7);
  });

  it('starts again when the number of equations changes, or it’s told to forget', () => {
    const solver = new SparseSolver();
    const two = [
      [2, 1],
      [1, 3],
    ];
    const three = [
      [2, 1, 0],
      [1, 3, 1],
      [0, 1, 4],
    ];
    expectClose(solveSparse(solver, two, [5, 10]) ?? [], [1, 3]);
    expectClose(solveSparse(solver, three, [1, 2, 3]) ?? [], solvePlain(three, [1, 2, 3]));
    expectClose(solveSparse(solver, two, [5, 10]) ?? [], [1, 3]);
    expect(solver.tally.chosen).toBe(3);
    solver.forget();
    expect(solver.entries).toBe(0);
    expectClose(solveSparse(solver, two, [5, 10]) ?? [], [1, 3]);
    expect(solver.tally.chosen).toBe(4);
  });

  it('leaves a matrix that’s nearly all numbers to the plain solver, and stops trying', () => {
    const roll = dice(3);
    const solver = new SparseSolver();
    const rows = Array.from({ length: 30 }, (_, r) => Array.from({ length: 30 }, (_, c) => (r === c ? 40 : 0) + roll()));
    expect(solveSparse(solver, rows, new Array<number>(30).fill(1))).toBeUndefined();
    expect(solveSparse(solver, rows, new Array<number>(30).fill(1))).toBeUndefined();
    expect(solver.tally).toEqual({ chosen: 0, reused: 0, plain: 2 });
  });

  it('reads the difference between two answers without working them all out', () => {
    const roll = dice(23);
    const { rows } = circuitLike(50, 5, roll);
    const solver = new SparseSolver();
    give(solver, rows);
    const eliminated = solver.eliminate();
    if (!eliminated) throw new Error('not eliminated');
    const n = rows.length;
    for (let round = 0; round < 40; round++) {
      // Now and then from ground (−1), which has no row.
      const a = round % 7 === 0 ? -1 : Math.floor(roll() * n);
      const b = Math.floor(roll() * n);
      if (a === b) continue;
      const push = new Array<number>(n).fill(0);
      if (a >= 0) push[a] += 1;
      push[b] -= 1;
      const x = solvePlain(rows, push);
      expectClose([eliminated.between(a, b)], [(a >= 0 ? x[a] : 0) - x[b]]);
    }
    // And it leaves nothing behind: a full solve afterwards is still right.
    const b = Array.from({ length: n }, () => roll());
    expectClose(Array.from(eliminated.solve(Float64Array.from(b))), solvePlain(rows, b));
  });

  it('fills in little on a circuit: its work grows with the wiring, not with the square of the board', () => {
    const roll = dice(5);
    const { rows } = circuitLike(400, 20, roll);
    const solver = new SparseSolver();
    give(solver, rows);
    const eliminated = solver.eliminate();
    if (!eliminated) throw new Error('not eliminated');
    const entries = rows.flat().filter((value) => value !== 0).length;
    expect(solver.entries).toBe(entries);
    // The plain elimination holds 420 × 420 = 176,400 numbers and changes 420³ / 3 ≈ 25 million of them. (These
    // links join nodes at random, which fills in far more than a real board's, where parts join their neighbours.)
    expect(entries).toBe(1506);
    expect(eliminated.slots).toBeLessThan(5000);
    expect(eliminated.steps).toBeLessThan(30000);
  });
});

describe('A circuit', () => {
  /** A supply across two resistors in a row, with a switch across the second. */
  function divider() {
    const c = new Circuit();
    const [top, mid] = [c.node('top'), c.node('mid')];
    c.add(new Source('V1', top, GROUND, 9));
    c.add(new Resistor('R1', top, mid, 1000));
    c.add(new Resistor('R2', mid, GROUND, 2000));
    const button = c.add(new Switch('S1', mid, GROUND, false, TACT_SWITCH));
    return { c, top, mid, button };
  }

  it('is solved by the quick solver, which chooses its order once for a board', () => {
    const { c, mid, button } = divider();
    c.step(0.05);
    // A whisker under 6 V: the open switch still leaks.
    expect(c.voltage(mid)).toBeCloseTo(6, 3);
    button.closed = true;
    c.changed();
    c.step(0.05);
    expect(c.voltage(mid)).toBeLessThan(0.01);
    const report = c.solverReport();
    expect(report).toMatchObject({ equations: 3, chosen: 1, plain: 0 });
    expect(report.reused).toBeGreaterThanOrEqual(99);
    // Three nodes' own places, the two between top and mid, and the supply's two.
    expect(report.entries).toBe(6);
    expect(report.eliminated).toBeGreaterThanOrEqual(report.entries);
  });

  it('starts its solver again when a part is added or taken away', () => {
    const { c, mid, button } = divider();
    c.step(0.01);
    c.remove(button);
    c.step(0.01);
    c.add(new Resistor('R3', mid, GROUND, 2000));
    c.step(0.01);
    expect(c.voltage(mid)).toBeCloseTo(4.5, 6);
    expect(c.solverReport().chosen).toBe(3);
  });

  it('keeps what it has learnt when a part is swapped for another in the same place', () => {
    const { c, mid, button } = divider();
    c.step(0.01);
    expect(c.solverReport().chosen).toBe(1);
    // A knob turned, a burnt LED replaced: the same places in the equations, with new numbers.
    let last: Part = button;
    for (let turn = 0; turn < 10; turn++) {
      const next = new Switch('S1', mid, GROUND, turn % 2 === 0, TACT_SWITCH);
      c.replace(last, next);
      last = next;
      c.step(0.01);
    }
    // The last one is open again: the divider's 6 V, less the open switch's leak.
    expect(c.voltage(mid)).toBeCloseTo(6, 3);
    expect(c.solverReport()).toMatchObject({ chosen: 1, plain: 0 });
  });

  /** Each of these has no single answer: which of two parts across the same nodes carries the current? */
  const twoAcrossOne: Record<string, (c: Circuit, top: ReturnType<Circuit['node']>) => Part[]> = {
    'two supplies that disagree': (c, top) => [new Source('V1', top, GROUND, 9), new Source('V2', top, GROUND, 5)],
    'two supplies that agree': (c, top) => [new Source('V1', top, GROUND, 9), new Source('V2', top, GROUND, 9)],
    'two grounds on one node': (c, top) => [new Ground('G1', top), new Ground('G2', top)],
    'a supply shorted by a ground at each end': (c, top) => {
      const low = c.node('low');
      return [new Source('V1', top, low, 9), new Ground('G1', top), new Ground('G2', low)];
    },
  };

  it.each(Object.keys(twoAcrossOne))('still refuses %s, as the plain solver does', (name) => {
    const c = new Circuit();
    const top = c.node('top');
    for (const part of twoAcrossOne[name](c, top)) c.add(part);
    c.add(new Resistor('R1', top, GROUND, 1000));
    expect(() => c.step(0)).toThrow(SingularMatrix);
    // The quick solver found nothing to divide by, and left it to the plain one to say so.
    expect(c.solverReport()).toMatchObject({ chosen: 0, plain: 1 });
  });

  it('gives resistances as the last good solve left them, after a step that had no answer', () => {
    const { c, top, mid } = divider();
    c.step(0.01);
    const before = c.resistanceBetween(mid, GROUND);
    const second = c.add(new Source('V2', top, GROUND, 5));
    expect(() => c.step(0.01)).toThrow(SingularMatrix);
    // The solver has since been given other equations, and forgotten the board: the old solve is eliminated again
    // for a pair not asked for before. (With the supply a short, top is at ground: from there to mid is the same.)
    expect(c.resistanceBetween(top, mid) / before).toBeCloseTo(1, 9);
    expect(c.resistanceBetween(mid, GROUND)).toBe(before);
    c.remove(second);
    c.step(0.01);
    expect(c.voltage(mid)).toBeCloseTo(6, 3);
  });

  it('works its last good solve out again, when the same board has since had numbers with no answer', () => {
    const { c, top, mid } = divider();
    const alone = c.node('alone');
    c.add(new Leak('X1', alone, 1e-3));
    const odd = c.add(new Leak('X2', alone, 0));
    c.step(0.01);
    const before = c.resistanceBetween(mid, GROUND);
    // Exactly what the node's equation adds up, taken away again: nothing is left to say what its voltage is.
    odd.siemens = -(1e-12 + 1e-3);
    expect(() => c.step(0.01)).toThrow(SingularMatrix);
    // The solver ran its order on those numbers, and spoilt what it held of the last good solve: asked for a
    // resistance it hasn't worked out yet, that solve's equations are eliminated once more, in a solver of their own,
    // so the circuit's solver is left as it was (a rewind relies on that: rewind/state.ts).
    const { chosen, reused } = c.solverReport();
    expect(c.resistanceBetween(top, mid) / before).toBeCloseTo(1, 9);
    expect(c.solverReport().chosen + c.solverReport().reused).toBe(chosen + reused);
    // One it has is simply given again.
    expect(c.resistanceBetween(mid, GROUND)).toBe(before);
    expect(c.solverReport().chosen + c.solverReport().reused).toBe(chosen + reused);
    odd.siemens = 0;
    c.step(0.01);
    expect(c.voltage(mid)).toBeCloseTo(6, 3);
  });

  it('gives resistances from the solve it already made, each worked out once', () => {
    const { c, top, mid } = divider();
    c.step(0.01);
    // From mid: 1 kΩ up to the supply (a short, switched off) beside 2 kΩ down, and the open switch.
    const wanted = 1 / (1 / 1000 + 1 / 2000 + 1 / TACT_SWITCH.openOhms);
    expect(c.resistanceBetween(mid, GROUND) / wanted).toBeCloseTo(1, 8);
    expect(c.resistancesBetween([
      [mid, GROUND],
      [GROUND, mid],
      [top, GROUND],
      [mid, mid],
    ]).map((ohms) => ohms / wanted)).toEqual([expect.closeTo(1, 8), expect.closeTo(1, 8), expect.closeTo(0, 8), 0]);
    const before = c.solverReport();
    c.resistanceBetween(mid, GROUND);
    expect(c.solverReport()).toEqual(before);
  });
});
