/**
 * The dev server's side of Claude's control channel: which Bench tabs are open, which one a command goes to, and the
 * commands waiting for their answer. Plain code with no server in it, so it can be tested on its own (relay.test.ts):
 * control.ts joins it to the dev server.
 *
 * A command goes to one tab, the one you're looking at: the visible tab focused most recently (else the one heard
 * from last). Never to all of them: two tabs doing the same thing would do it twice.
 */

/** What a tab says about itself: its id (kept across reloads), whether it's on show, and when it last had focus. */
export interface TabState {
  readonly tab: string;
  readonly visible: boolean;
  readonly focusedAt: number;
}

/** What's sent to a tab: the command lines, how fast to show them. */
export interface Order {
  readonly id: string;
  readonly lines: readonly string[];
  readonly speed: string;
}

/** A tab's answer. */
export interface Answer {
  readonly id: string;
  readonly ok: boolean;
  readonly steps: readonly { readonly line: string; readonly ok: boolean; readonly says: string }[];
}

/** How the relay reaches a tab (a client of the dev server's socket). */
export interface TabLink {
  send(order: Order): void;
}

interface Tab {
  state: TabState;
  link: TabLink;
  heardAt: number;
}

interface Pending {
  readonly tab: string;
  readonly resolve: (answer: Answer) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

let nextId = 1;

export class Relay {
  private readonly tabs = new Map<string, Tab>();
  private readonly pending = new Map<string, Pending>();

  constructor(private readonly now: () => number = Date.now) {}

  /** A tab says hello, or how it is now. A tab that says hello again with a command of its out was reloaded mid-way. */
  hello(state: TabState, link: TabLink, fresh: boolean): void {
    const had = this.tabs.get(state.tab);
    this.tabs.set(state.tab, { state, link, heardAt: this.now() });
    if (fresh && had) this.failTab(state.tab, 'The Bench tab reloaded in the middle of that: `read` to see what landed.');
  }

  /** A tab's gone (its page closed, or its socket dropped). */
  gone(link: TabLink): void {
    for (const [id, tab] of this.tabs) {
      if (tab.link !== link) continue;
      this.tabs.delete(id);
      this.failTab(id, 'The Bench tab closed in the middle of that: `read` to see what landed.');
    }
  }

  /** The tabs open now, the one a command would go to first. */
  tabsNow(): TabState[] {
    return [...this.tabs.values()].sort((a, b) => rank(b) - rank(a)).map((tab) => tab.state);
  }

  /** Sends command lines to the tab you're looking at, and waits for its answer (or `timeoutMs`). */
  send(lines: readonly string[], speed: string, timeoutMs: number): Promise<Answer> {
    const tab = [...this.tabs.values()].sort((a, b) => rank(b) - rank(a)).at(0);
    const id = `c${String(nextId++)}`;
    if (!tab) return Promise.resolve({ id, ok: false, steps: [{ line: '', ok: false, says: 'No Bench tab is open: open Bench (http://localhost:5180) in a browser first.' }] });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ id, ok: false, steps: [{ line: '', ok: false, says: `Bench didn't answer in ${String(Math.round(timeoutMs / 1000))} s. Is its tab still open (and not asleep in the background)?` }] });
      }, timeoutMs);
      this.pending.set(id, { tab: tab.state.tab, resolve, timer });
      tab.link.send({ id, lines, speed });
    });
  }

  /** A tab's answer to a command. */
  answered(answer: Answer): void {
    const waiting = this.pending.get(answer.id);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    this.pending.delete(answer.id);
    waiting.resolve(answer);
  }

  private failTab(tab: string, says: string): void {
    for (const [id, waiting] of this.pending) {
      if (waiting.tab !== tab) continue;
      clearTimeout(waiting.timer);
      this.pending.delete(id);
      waiting.resolve({ id, ok: false, steps: [{ line: '', ok: false, says }] });
    }
  }
}

/** The tab you're looking at ranks first: on show, then focused most recently, then heard from most recently. */
const rank = (tab: Tab) => (tab.state.visible ? 1e15 : 0) + tab.state.focusedAt + tab.heardAt / 1e6;
