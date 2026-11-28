/**
 * Solving a circuit's equations without the zeros. A circuit's matrix has a row and a column for every node, but a
 * node only touches the few it's wired to: of a thousand columns, a row has four or five that aren't zero. The plain
 * elimination in linear.ts works through all of them, and its work grows with the cube of the board's size; this one
 * keeps only what's there, so its work grows with the wiring.
 *
 * It's the same elimination, done in an order chosen to keep the zeros zero: at each step the row with the fewest
 * numbers left in it, and of those a number big enough to divide by safely (dividing by something tiny loses the
 * answer to rounding) whose column the fewest other rows share, so the fewest rows need changing.
 *
 * "Big enough" is against the rest of its own row, not its column. A circuit's rows are in different units: a
 * node's adds up currents, in siemens times volts, and a voltage source's says one voltage is another plus so many
 * volts, in plain ones. A wire's hundreds of siemens would make every source's 1 look too small to use; within its
 * own row it's as big as anything. And a source's row is the best there is to divide by: it comes first (it's the
 * shortest), and using it only says "this node is that one, plus 5 V", which costs no rounding at all. A grounded
 * node comes out at exactly 0.
 *
 * Choosing that order is most of the work, and a circuit keeps its shape from one solve to the next: the numbers
 * change, where they sit doesn't. So the order is worked out once, as a list of exactly which numbers to combine
 * (an `Elimination`), and every later solve only runs the list. A solve whose numbers no longer suit the order (a
 * pivot has shrunk against its row) chooses again.
 *
 * Nothing here knows about circuits: it's told a matrix as a list of (row, column, number), in any order, the same
 * place any number of times.
 */

/** How big a number must be, against the biggest in its row, to be chosen as the one divided by… */
const CHOOSE_SHARE = 0.1;
/** …and how big it must still be for an order chosen earlier to be used again. */
const REUSE_SHARE = 1e-3;
/** An elimination that would take more steps than this isn't kept as a list: the matrix is too full to gain by it. */
const MOST_STEPS = 4_000_000;
/** How many ways of setting out the same board are remembered (a pin driven high stamps other places than one driven low). */
const MOST_LAYOUTS = 32;
/** How many orders are kept for a board, for one whose numbers swing between a few states. */
const MOST_ORDERS = 4;

/**
 * An elimination worked out once and run again on new numbers: the order to go in, where every number sits, and
 * which numbers each step combines.
 */
export class Elimination {
  /**
   * A number for each place in the matrix, then one for each place the elimination fills in. Put the matrix in
   * (`run` then eliminates it where it lies); what's left is its factors, which `solve` and `between` read.
   */
  readonly values: Float64Array;
  /** Goes up each time `run` does: an answer wanted from an earlier run has to run it again. */
  runs = 0;
  private readonly rowAt: Int32Array;
  private readonly columnAt: Int32Array;
  private readonly pushed: Float64Array;
  private readonly pulled: Float64Array;
  /** The steps `between` has still to run, soonest first (a heap), and which are in it. */
  private readonly waiting: Int32Array;
  private readonly isWaiting: Uint8Array;
  private waitingCount = 0;

  constructor(
    /** How many equations. */
    readonly n: number,
    /** How many numbers it holds: the matrix's own places, and those it fills in. */
    readonly slots: number,
    /** Step k eliminates column `columns[k]` using row `rows[k]`… */
    private readonly rows: Int32Array,
    private readonly columns: Int32Array,
    /** …dividing by the number in this slot. */
    private readonly pivotSlot: Int32Array,
    /** The rest of step k's row, from `upperStart[k]` to `upperStart[k + 1]`: each number's column and slot. */
    private readonly upperStart: Int32Array,
    private readonly upperColumn: Int32Array,
    private readonly upperSlot: Int32Array,
    /** The rows step k takes a multiple of its row away from, likewise: each one's row, and the slot of its multiple. */
    private readonly lowerStart: Int32Array,
    private readonly lowerRow: Int32Array,
    private readonly lowerSlot: Int32Array,
    /** For each of those rows in turn, the slots the step changes: one for each number in the rest of step k's row. */
    private readonly targetStart: Int32Array,
    private readonly target: Int32Array,
  ) {
    this.values = new Float64Array(slots);
    this.rowAt = new Int32Array(n);
    this.columnAt = new Int32Array(n);
    for (let k = 0; k < n; k++) {
      this.rowAt[rows[k]] = k;
      this.columnAt[columns[k]] = k;
    }
    this.pushed = new Float64Array(n);
    this.pulled = new Float64Array(n);
    this.waiting = new Int32Array(n);
    this.isWaiting = new Uint8Array(n);
  }

  /** How many steps a run takes: one for each number changed. */
  get steps(): number {
    return this.target.length;
  }

  /**
   * Eliminates the matrix now in `values`. False when its numbers don't suit this order any more: a pivot is zero,
   * or has shrunk against the rest of its row. The values are then no use, and another order is needed.
   */
  run(): boolean {
    const { n, values: v, pivotSlot, upperStart, upperSlot, lowerStart, lowerSlot, targetStart, target } = this;
    this.runs += 1;
    for (let k = 0; k < n; k++) {
      const pivot = v[pivotSlot[k]];
      const size = Math.abs(pivot);
      const upFrom = upperStart[k];
      const width = upperStart[k + 1] - upFrom;
      let biggest = size;
      // Written so a NaN takes over `biggest`, and fails the test below.
      for (let i = 0; i < width; i++) {
        const other = Math.abs(v[upperSlot[upFrom + i]]);
        if (!(other <= biggest)) biggest = other;
      }
      if (!(size >= REUSE_SHARE * biggest) || size === 0 || size === Infinity) return false;
      const lowFrom = lowerStart[k];
      const lowTo = lowerStart[k + 1];
      let at = targetStart[k];
      for (let t = lowFrom; t < lowTo; t++, at += width) {
        const multiple = v[lowerSlot[t]] / pivot;
        v[lowerSlot[t]] = multiple;
        if (multiple === 0) continue;
        for (let i = 0; i < width; i++) v[target[at + i]] -= multiple * v[upperSlot[upFrom + i]];
      }
    }
    return true;
  }

  /** The x with `matrix · x = b`, from the last run. `b` is used up. */
  solve(b: Float64Array): Float64Array {
    const { n, values: v, rows, columns, pivotSlot, upperStart, upperColumn, upperSlot, lowerStart, lowerRow, lowerSlot } = this;
    for (let k = 0; k < n; k++) {
      const from = b[rows[k]];
      if (from === 0) continue;
      for (let t = lowerStart[k]; t < lowerStart[k + 1]; t++) b[lowerRow[t]] -= v[lowerSlot[t]] * from;
    }
    const x = new Float64Array(n);
    for (let k = n - 1; k >= 0; k--) {
      let sum = b[rows[k]];
      for (let u = upperStart[k]; u < upperStart[k + 1]; u++) sum -= v[upperSlot[u]] * x[upperColumn[u]];
      x[columns[k]] = sum / v[pivotSlot[k]];
    }
    return x;
  }

  /**
   * x[a] − x[b], where `matrix · x` is 1 at a, −1 at b and 0 everywhere else: how far apart a push in at a and out
   * at b moves the two (in a circuit, the resistance between them). Either can be −1, for the ground that has no
   * row. It doesn't work x out: only the steps that a or b reach are run, from both ends of the elimination at
   * once, so it costs the same on a board of any size.
   */
  between(a: number, b: number): number {
    const { values: v, rows, columns, pivotSlot, upperStart, upperColumn, upperSlot, lowerStart, lowerRow, lowerSlot } = this;
    const { pushed, pulled, rowAt, columnAt } = this;
    if (a >= 0) {
      pushed[a] += 1;
      pulled[a] += 1;
      this.wait(rowAt[a]);
      this.wait(columnAt[a]);
    }
    if (b >= 0) {
      pushed[b] -= 1;
      pulled[b] -= 1;
      this.wait(rowAt[b]);
      this.wait(columnAt[b]);
    }
    let total = 0;
    while (this.waitingCount > 0) {
      const k = this.soonest();
      // The push, carried down the rows as a solve would: each row it reaches is a step still to run…
      const push = pushed[rows[k]];
      pushed[rows[k]] = 0;
      if (push !== 0) {
        for (let t = lowerStart[k]; t < lowerStart[k + 1]; t++) {
          pushed[lowerRow[t]] -= v[lowerSlot[t]] * push;
          this.wait(rowAt[lowerRow[t]]);
        }
      }
      // …and what's read off, carried along the columns to meet it.
      const pull = pulled[columns[k]];
      pulled[columns[k]] = 0;
      if (pull === 0) continue;
      const share = pull / v[pivotSlot[k]];
      for (let u = upperStart[k]; u < upperStart[k + 1]; u++) {
        pulled[upperColumn[u]] -= v[upperSlot[u]] * share;
        this.wait(columnAt[upperColumn[u]]);
      }
      total += share * push;
    }
    return total;
  }

  /** Adds step k to those `between` has still to run. */
  private wait(k: number): void {
    if (this.isWaiting[k] === 1) return;
    this.isWaiting[k] = 1;
    const heap = this.waiting;
    let i = this.waitingCount++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent] <= k) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = k;
  }

  /** Takes the soonest of the steps still to run. */
  private soonest(): number {
    const heap = this.waiting;
    const top = heap[0];
    const last = heap[--this.waitingCount];
    const count = this.waitingCount;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= count) break;
      if (child + 1 < count && heap[child + 1] < heap[child]) child += 1;
      if (heap[child] >= last) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
    this.isWaiting[top] = 0;
    return top;
  }
}

/**
 * Chooses an order for a matrix and works out its elimination. `placeRow` and `placeColumn` say where each of the
 * matrix's places is, `numbers` what's in each now (a place can hold zero). Undefined when a row has nothing left
 * to divide by (the equations have no single answer, as far as this can tell); 'full' when the elimination would
 * take too many steps to be worth listing.
 */
function eliminationFor(n: number, placeRow: readonly number[], placeColumn: readonly number[], numbers: Float64Array): Elimination | 'full' | undefined {
  // Each row as (column → slot), and which rows each column still has a number in.
  const lines: Map<number, number>[] = Array.from({ length: n }, () => new Map<number, number>());
  const inColumn: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  const v: number[] = Array.from(numbers);
  for (let slot = 0; slot < placeRow.length; slot++) {
    lines[placeRow[slot]].set(placeColumn[slot], slot);
    inColumn[placeColumn[slot]].add(placeRow[slot]);
  }
  const done = new Uint8Array(n);
  const rows = new Int32Array(n);
  const columns = new Int32Array(n);
  const pivotSlot = new Int32Array(n);
  const upperStart = new Int32Array(n + 1);
  const lowerStart = new Int32Array(n + 1);
  const targetStart = new Int32Array(n + 1);
  const upperColumn: number[] = [];
  const upperSlot: number[] = [];
  const lowerRow: number[] = [];
  const lowerSlot: number[] = [];
  const target: number[] = [];
  // Worth it while it's well under the plain elimination's n³ / 3 steps (each of which is quicker than one of these).
  const most = Math.min(MOST_STEPS, (n * n * n) / 6);

  for (let k = 0; k < n; k++) {
    // The row with the fewest numbers left in it.
    let row = -1;
    let fewest = Infinity;
    for (let r = 0; r < n; r++) {
      if (done[r] === 1) continue;
      const count = lines[r].size;
      if (count < fewest) {
        fewest = count;
        row = r;
        if (count <= 1) break;
      }
    }
    let biggest = 0;
    for (const slot of lines[row].values()) {
      const size = Math.abs(v[slot]);
      if (!(size <= biggest)) biggest = size;
    }
    if (biggest === 0 || !Number.isFinite(biggest)) return undefined;
    // In it, of the numbers big enough, the one whose column has the fewest rows. Of two alike, the one on the
    // diagonal (a node's own number in its own equation: it only grows as parts are added), then the bigger.
    let column = -1;
    let columnSize = 0;
    let columnRows = Infinity;
    for (const [c, slot] of lines[row]) {
      const size = Math.abs(v[slot]);
      if (size < CHOOSE_SHARE * biggest) continue;
      const count = inColumn[c].size;
      const better = count < columnRows || (count === columnRows && (c === row || (column !== row && size > columnSize)));
      if (better) [column, columnSize, columnRows] = [c, size, count];
    }

    const line = lines[row];
    rows[k] = row;
    columns[k] = column;
    pivotSlot[k] = line.get(column) ?? 0;
    done[row] = 1;
    // The row comes out of the matrix: the rest of it is this step's part of the answer.
    const from = upperColumn.length;
    for (const [c, slot] of line) {
      inColumn[c].delete(row);
      if (c === column) continue;
      upperColumn.push(c);
      upperSlot.push(slot);
    }
    const to = upperColumn.length;
    // Every other row with a number in this column loses it, by taking away a multiple of that row: a place it
    // had nothing in is filled in.
    const pivot = v[pivotSlot[k]];
    for (const r of inColumn[column]) {
      const other = lines[r];
      const slot = other.get(column) ?? 0;
      other.delete(column);
      lowerRow.push(r);
      lowerSlot.push(slot);
      const multiple = v[slot] / pivot;
      for (let i = from; i < to; i++) {
        const c = upperColumn[i];
        let into = other.get(c);
        if (into === undefined) {
          into = v.length;
          v.push(0);
          other.set(c, into);
          inColumn[c].add(r);
        }
        target.push(into);
        v[into] -= multiple * v[upperSlot[i]];
      }
    }
    inColumn[column].clear();
    if (target.length > most) return 'full';
    upperStart[k + 1] = upperColumn.length;
    lowerStart[k + 1] = lowerRow.length;
    targetStart[k + 1] = target.length;
  }
  return new Elimination(
    n,
    v.length,
    rows,
    columns,
    pivotSlot,
    upperStart,
    Int32Array.from(upperColumn),
    Int32Array.from(upperSlot),
    lowerStart,
    Int32Array.from(lowerRow),
    Int32Array.from(lowerSlot),
    targetStart,
    Int32Array.from(target),
  );
}

/** One way a board's numbers are set out: the places given, in the order they were given, and the slot each lands in. */
interface Layout {
  readonly count: number;
  readonly keys: Float64Array;
  readonly mark: number;
  readonly slots: Int32Array;
}

/** A quick fingerprint of a list of places, to tell two layouts apart without comparing them place by place. */
function markOf(keys: Float64Array, count: number): number {
  let mark = count;
  for (let i = 0; i < count; i++) mark = (Math.imul(mark, 31) + keys[i]) | 0;
  return mark;
}

function sameKeys(a: Float64Array, b: Float64Array, count: number): boolean {
  for (let i = 0; i < count; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** How a solver has been getting on, for tests and timings. */
export interface SolverTally {
  /** Times an order was chosen afresh… */
  chosen: number;
  /** …an earlier one was run again… */
  reused: number;
  /** …and the matrix was left to the plain elimination: no single answer found, or too full. */
  plain: number;
}

/**
 * Solves one circuit's equations over and over, as its numbers change. For each solve: `start`, an `add` for every
 * number in the matrix, then `eliminate` (or `dense`, for the plain elimination).
 */
export class SparseSolver {
  readonly tally: SolverTally = { chosen: 0, reused: 0, plain: 0 };
  private n = 0;
  private count = 0;
  private keys = new Float64Array(64);
  private numbers = new Float64Array(64);
  /** Every place any solve has put a number in, and its slot: a board's layouts share them, so they share its orders. */
  private readonly places = new Map<number, number>();
  private placeRow: number[] = [];
  private placeColumn: number[] = [];
  /** Latest first. */
  private layouts: Layout[] = [];
  private orders: Elimination[] = [];
  private full = false;

  /** Begins a matrix of n equations. */
  start(n: number): void {
    if (n !== this.n) {
      this.forget();
      this.n = n;
    }
    this.count = 0;
  }

  /** Adds `value` at (row, column). */
  add(row: number, column: number, value: number): void {
    if (this.count === this.keys.length) {
      const keys = new Float64Array(this.count * 2);
      const numbers = new Float64Array(this.count * 2);
      keys.set(this.keys);
      numbers.set(this.numbers);
      this.keys = keys;
      this.numbers = numbers;
    }
    this.keys[this.count] = row * this.n + column;
    this.numbers[this.count] = value;
    this.count += 1;
  }

  /** Forgets what it's learnt of the board: its parts have changed. */
  forget(): void {
    this.places.clear();
    this.placeRow = [];
    this.placeColumn = [];
    this.layouts = [];
    this.orders = [];
    this.full = false;
  }

  /** The matrix just given, in full: n × n, row by row. */
  dense(): Float64Array {
    const { n, keys, numbers } = this;
    const matrix = new Float64Array(n * n);
    for (let i = 0; i < this.count; i++) matrix[keys[i]] += numbers[i];
    return matrix;
  }

  /** How many places the matrix just given has numbers in. */
  get entries(): number {
    return this.places.size;
  }

  /**
   * The matrix just given, eliminated: ready to `solve`. Undefined when it can't be done this way (no single answer
   * found, or the matrix is too full to gain by it): the plain elimination then decides.
   */
  eliminate(): Elimination | undefined {
    const layout = this.layout();
    if (this.full) {
      this.tally.plain += 1;
      return undefined;
    }
    for (let i = 0; i < this.orders.length; i++) {
      const order = this.orders[i];
      this.pour(layout, order.values);
      if (!order.run()) continue;
      if (i > 0) {
        this.orders.splice(i, 1);
        this.orders.unshift(order);
      }
      this.tally.reused += 1;
      return order;
    }
    const made = eliminationFor(this.n, this.placeRow, this.placeColumn, this.pour(layout, new Float64Array(this.placeRow.length)));
    this.full = made === 'full';
    if (made === undefined || made === 'full') {
      this.tally.plain += 1;
      return undefined;
    }
    this.pour(layout, made.values);
    if (!made.run()) {
      this.tally.plain += 1;
      return undefined;
    }
    this.orders.unshift(made);
    if (this.orders.length > MOST_ORDERS) this.orders.pop();
    this.tally.chosen += 1;
    return made;
  }

  /** Puts the matrix just given into `values`, by its layout. */
  private pour(layout: Layout, values: Float64Array): Float64Array {
    const { numbers } = this;
    const { slots, count } = layout;
    values.fill(0);
    for (let i = 0; i < count; i++) values[slots[i]] += numbers[i];
    return values;
  }

  /** The layout of the matrix just given: one met before, or a new one, which can add places to the board. */
  private layout(): Layout {
    const { keys, count, layouts } = this;
    const latest = layouts.at(0);
    if (latest?.count === count && sameKeys(latest.keys, keys, count)) return latest;
    const mark = markOf(keys, count);
    for (let i = 1; i < layouts.length; i++) {
      const layout = layouts[i];
      if (layout.mark !== mark || layout.count !== count || !sameKeys(layout.keys, keys, count)) continue;
      layouts.splice(i, 1);
      layouts.unshift(layout);
      return layout;
    }
    const slots = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      const key = keys[i];
      let slot = this.places.get(key);
      if (slot === undefined) {
        slot = this.placeRow.length;
        this.places.set(key, slot);
        this.placeRow.push(Math.floor(key / this.n));
        this.placeColumn.push(key % this.n);
        // A place no order knows of: they're all out of date.
        this.orders = [];
        this.full = false;
      }
      slots[i] = slot;
    }
    const made = { count, keys: keys.slice(0, count), mark, slots };
    layouts.unshift(made);
    if (layouts.length > MOST_LAYOUTS) layouts.pop();
    return made;
  }
}
