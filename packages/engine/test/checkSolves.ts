import * as fs from 'node:fs';
import { afterEach, beforeEach, expect } from 'vitest';
import { GMIN, watchSolves } from '../src/circuit';
import { solveInPlace } from '../src/linear';

/**
 * Checks the quick solver (src/sparse.ts) against the plain elimination (src/linear.ts) as the tests run: the same
 * equations, solved both ways, have to give the same answer. A setup file for the engine's tests and the app's, so
 * every circuit either suite builds is a test of the solver too.
 *
 * Two things are asked of every answer checked:
 *
 * 1. Its numbers have to agree with the plain solver's to a part in a million: every node's voltage, every voltage
 *    source's current, and, for every pair of nodes with a conductance between them (the two ends of a part), the
 *    voltage across and the current through.
 * 2. It has to fit the equations as well as the plain solver's does.
 *
 * There's one allowance in 1. A part of a circuit with no path to ground (a board with no ground on it; a pin nothing
 * is wired to) is held only by the solver's own leak, GMIN, from each node: a millionth of a millionth of a siemens,
 * beside wires of hundreds. Its voltage against ground is then no property of the circuit: it's whatever balances
 * those leaks, down in the last bits of the matrix, and each solver rounds its own way. (Bench shows a pin's volts
 * only on a board with a ground; an island of that board not joined to the ground shows a number that never meant
 * anything.) So where the two differ, the plain solver is asked again with the leak doubled at half the nodes, a
 * different half each time. A number that moves is one the leak decides, and the quick answer may be about as far
 * from the plain one as it moves; a number that stays put gets no allowance at all. Over both suites the two differ
 * by a twentieth of that movement as a rule, and by twice it at most.
 */

/** Two answers agree when each number is this close: a millionth of itself, or a billionth of a volt, amp or ohm. */
const RELATIVE = 1e-6;
const ABSOLUTE = 1e-9;
/** A part "conducts" from this many siemens: a megohm or less. Below it, what crosses is down among the leaks. */
const CONDUCTS = 1e-6;
/** How many ways the leak is doubled at half the nodes… */
const WAYS = 4;
/** …and how many times further than that moves a number the quick answer may be from the plain one. */
const LEAK_SLACK = 3;
/** How many times worse than the plain answer the quick one may fit the equations (or this well, whatever the plain one does). */
const FIT_SLACK = 10;
const FITS = 1e-12;
/** Every solve of a test is checked up to this many; after that, one in SPARSE_CHECK. (Solving twice is slow.) */
const ALL_CHECKED = 300;
const SPARSE_CHECK = 25;

const problems: string[] = [];
let solves = 0;

const near = (mine: number, theirs: number, slack = 0) => Math.abs(mine - theirs) <= ABSOLUTE + RELATIVE * Math.abs(theirs) + slack;

function plain(matrix: Float64Array, b: Float64Array, n: number): Float64Array | undefined {
  try {
    return solveInPlace(matrix.slice(), b.slice(), n);
  } catch {
    return undefined;
  }
}

/** Heads or tails for number i, the `way`th time: the same every run. */
function heads(i: number, way: number): boolean {
  let mixed = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(way + 1, 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  return ((mixed ^ (mixed >>> 13)) & 1) === 1;
}

/** The plain answers with the leak doubled at half the nodes (a node's row has a number on the diagonal; a voltage source's has none). */
function withMoreLeak(matrix: Float64Array, b: Float64Array, n: number): Float64Array[] {
  const answers: Float64Array[] = [];
  for (let way = 0; way < WAYS; way++) {
    const leakier = matrix.slice();
    for (let i = 0; i < n; i++) if (leakier[i * n + i] !== 0 && heads(i, way)) leakier[i * n + i] += GMIN;
    const answer = plain(leakier, b, n);
    if (answer) answers.push(answer);
  }
  return answers;
}

/** A number of an answer that's compared, and what to call it. */
interface Compared {
  readonly what: string;
  read(x: ArrayLike<number>): number;
}

/**
 * What's compared in an answer: each number of it (a node's voltage, or the current of a voltage source, whose row
 * has nothing on its diagonal), and for each pair of nodes with a conductance between them, the voltage across and
 * the current through. (Where the conductance is a junction's, taken as a straight line, that current is the
 * line's share of it: still a number both answers have to agree on.)
 */
function compared(a: Float64Array, n: number): Compared[] {
  const list: Compared[] = [];
  for (let i = 0; i < n; i++) {
    const source = a[i * n + i] === 0;
    list.push({ what: source ? `the current of the voltage source at ${String(i)}` : `the voltage at ${String(i)}`, read: (x) => x[i] });
    if (source) continue;
    for (let j = 0; j < i; j++) {
      const siemens = Math.max(Math.abs(a[i * n + j]), Math.abs(a[j * n + i]));
      if (siemens < CONDUCTS || a[j * n + j] === 0) continue;
      list.push({ what: `the voltage across the ${String(siemens)} S from ${String(i)} to ${String(j)}`, read: (x) => x[i] - x[j] });
      list.push({ what: `the current through the ${String(siemens)} S from ${String(i)} to ${String(j)}`, read: (x) => siemens * (x[i] - x[j]) });
    }
  }
  return list;
}

/** `a · x − b`, at its worst against the size of what's being added up in that row: how well x fits the equations. */
function worstMiss(a: Float64Array, x: ArrayLike<number>, b: ArrayLike<number>, n: number): number {
  let worst = 0;
  for (let row = 0; row < n; row++) {
    let sum = -b[row];
    let scale = Math.abs(b[row]);
    for (let col = 0; col < n; col++) {
      const term = a[row * n + col] * x[col];
      sum += term;
      scale += Math.abs(term);
    }
    if (scale > 0) worst = Math.max(worst, Math.abs(sum) / scale);
  }
  return worst;
}

/** 2: the fit. */
function fitsWorse(a: Float64Array, b: Float64Array, n: number, quick: ArrayLike<number>, slow: ArrayLike<number>): string | undefined {
  const [mine, theirs] = [worstMiss(a, quick, b, n), worstMiss(a, slow, b, n)];
  return mine <= Math.max(FITS, FIT_SLACK * theirs) ? undefined : `it misses the equations by ${String(mine)} of what they add up, the plain answer by ${String(theirs)}`;
}

/** 1: the numbers, with the allowance for what the leak decides. `quick` is the quick solver's number for each of `list`. */
function numbersDiffer(a: Float64Array, b: Float64Array, n: number, quick: readonly number[], slow: ArrayLike<number>, list: readonly Compared[]): string | undefined {
  if (list.every((one, i) => near(quick[i], one.read(slow)))) return undefined;
  const leakier = withMoreLeak(a, b, n);
  for (const [i, one] of list.entries()) {
    const [mine, theirs] = [quick[i], one.read(slow)];
    const moves = Math.max(0, ...leakier.map((other) => Math.abs(one.read(other) - theirs)));
    if (!near(mine, theirs, LEAK_SLACK * moves)) return `${one.what}: quick ${String(mine)}, plain ${String(theirs)}, which the leak moves by only ${String(moves)}`;
  }
  return undefined;
}

/** True for the solves that are checked: all of a test's first few hundred, then a sample. */
function checked(): boolean {
  solves += 1;
  return solves <= ALL_CHECKED || solves % SPARSE_CHECK === 0;
}

/** With BENCH_SOLVES set to a file's path, every answer found wrong is written to it, one to a line, to be looked into. */
function keep(n: number, a: Float64Array, b: Float64Array, x: ArrayLike<number>, wrong: string): void {
  const file = process.env.BENCH_SOLVES;
  if (file) fs.appendFileSync(file, `${JSON.stringify({ n, wrong, a: Array.from(a), b: Array.from(b), x: Array.from(x) })}\n`);
}

beforeEach(() => {
  problems.length = 0;
  solves = 0;
  watchSolves({
    solved(n, matrix, b, x) {
      if (!checked()) return;
      const a = matrix();
      const slow = plain(a, b, n);
      const list = compared(a, n);
      const wrong = slow
        ? (numbersDiffer(
            a,
            b,
            n,
            list.map((one) => one.read(x)),
            slow,
            list,
          ) ?? fitsWorse(a, b, n, x, slow))
        : 'the plain solver finds no single answer';
      if (!wrong) return;
      problems.push(`a solve of ${String(n)} equations: ${wrong}`);
      keep(n, a, b, x, wrong);
    },
    measured(n, matrix, at, to, ohms) {
      if (!checked()) return;
      const a = matrix();
      const push = new Float64Array(n);
      if (at >= 0) push[at] += 1;
      if (to >= 0) push[to] -= 1;
      // The resistance is a difference between two numbers of the answer to that push; the quick solver gives it alone.
      const between: Compared = { what: `the resistance from ${String(at)} to ${String(to)}`, read: (x) => (at >= 0 ? x[at] : 0) - (to >= 0 ? x[to] : 0) };
      const slow = plain(a, push, n);
      const wrong = slow ? numbersDiffer(a, push, n, [ohms], slow, [between]) : 'the plain solver finds no single answer';
      if (wrong) problems.push(`in ${String(n)} equations: ${wrong}`);
    },
  });
});

afterEach(() => {
  watchSolves(undefined);
  expect(problems.slice(0, 5), 'the quick solver and the plain one disagree').toEqual([]);
});
