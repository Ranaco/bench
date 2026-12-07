/** How many steps back undo can go. */
const DEPTH = 200;

/** What undo and redo have to work with: the values before, the value now, and the values undone. */
export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  /** What the last change was, so a run of the same change (a slider drag) undoes in one step. */
  readonly lastKey: string | undefined;
}

/**
 * Undo and redo over plain values, kept outside React: every change is a new value, so going back is just showing an
 * older one. A change is made at once, on the latest value, and says whether it changed anything: two changes in a
 * row (two parts put down by Claude in one go) both land, and whoever made one can read what it made straight after.
 */
export class HistoryStore<T> {
  private state: History<T>;
  private readonly listeners = new Set<() => void>();

  constructor(initial: T) {
    this.state = { past: [], present: initial, future: [], lastKey: undefined };
  }

  get present(): T {
    return this.state.present;
  }

  get canUndo(): boolean {
    return this.state.past.length > 0;
  }

  get canRedo(): boolean {
    return this.state.future.length > 0;
  }

  /** For React: the whole history, a new object each time it changes. */
  readonly snapshot = (): History<T> => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Makes a change to the value as it is now. Changes with the same `key` in a row merge into one undo step; leave it
   * out for a change that always stands alone. False if it changed nothing.
   */
  readonly commit = (change: (current: T) => T, key?: string): boolean => {
    const h = this.state;
    const next = change(h.present);
    if (Object.is(next, h.present)) return false;
    this.set(key !== undefined && key === h.lastKey ? { ...h, present: next, future: [] } : { past: [...h.past, h.present].slice(-DEPTH), present: next, future: [], lastKey: key });
    return true;
  };

  readonly undo = (): boolean => {
    const h = this.state;
    const previous = h.past.at(-1);
    if (previous === undefined) return false;
    this.set({ past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future], lastKey: undefined });
    return true;
  };

  readonly redo = (): boolean => {
    const h = this.state;
    if (h.future.length === 0) return false;
    const [next, ...rest] = h.future;
    this.set({ past: [...h.past, h.present], present: next, future: rest, lastKey: undefined });
    return true;
  };

  private set(next: History<T>): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}
