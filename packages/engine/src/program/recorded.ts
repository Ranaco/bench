/**
 * A program's run, written down so it can be run again: how a rewind gets a program back to where it was. A program's
 * state (its variables, where it's waiting) lives inside it, and can't be saved; but all it ever sees are snapshots,
 * and the same program given the same snapshots does the same things. So each turn's snapshot is kept, cut down to
 * what the program looked at (see Writes.seen), with a fingerprint of what it did; a fresh copy given them again, in
 * order, ends up exactly where the first one was.
 *
 * A program with nothing new to read from turn to turn (a loop that only writes, or reads a stick held still) gives
 * the same cut-down snapshot turn after turn, the same time apart: those are kept as one entry with a count, so a
 * minute of a busy loop is a handful of them.
 */
import type { RunnerState, Snapshot, Writes } from './runner';

/** Turns of a run, kept: from `snapshot` (its millis the first's), `count` of them `every` ms apart, alike. */
export interface Logged {
  readonly snapshot: Snapshot;
  /** The fingerprint of what the program did in each (hashWrites). */
  readonly hash: number;
  readonly count: number;
  /** How many ms apart they are; 0 for one on its own. */
  readonly every: number;
}

/** The `i`th turn `entry` holds. */
export function turnOf(entry: Logged, i: number): Snapshot {
  return i === 0 ? entry.snapshot : { ...entry.snapshot, millis: entry.snapshot.millis + i * entry.every };
}

/** How running a program again went: where it ended up, and the first turn that didn't do what it did before. */
export interface Replayed {
  readonly state: RunnerState;
  /** The turn, counting from 0, where it first did something different: it isn't the same program run. */
  readonly diverged: number | undefined;
}

/** Where a program runs (see machine.ts), that can also run a log of turns through a fresh copy of it, quickly. */
export interface Replayable {
  due(millis: number): boolean;
  resume(snapshot: Snapshot): Promise<Writes>;
  replay?(log: readonly Logged[]): Promise<Replayed>;
  stop?(): void;
}

/** A fingerprint of what a program did in one turn: FNV-1a over all of it. Two turns that did the same have the same. */
export function hashWrites(writes: Writes): number {
  const text = JSON.stringify(writes);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * `snapshot` cut down to what a program looked at (`writes.seen`): all it needs to do the same again. A pin it only
 * wrote to or set up is kept as whether it can drive; one it read, with its level (and its volts, if it could have
 * read either way, which is decided by them).
 */
export function cutDown(snapshot: Snapshot, writes: Pick<Writes, 'seen' | 'floating'>): Snapshot {
  const { seen } = writes;
  const pins: Record<number, Snapshot['pins'][number]> = {};
  for (const pin of seen.pins) {
    const found = snapshot.pins[pin];
    if (!found) continue;
    const read = seen.levels.includes(pin);
    pins[pin] = {
      level: read ? found.level : 'low',
      volts: read && writes.floating.includes(pin) ? found.volts : 0,
      ...(found.inputOnly === undefined ? {} : { inputOnly: found.inputOnly }),
    };
  }
  const analog: Record<number, number> = {};
  for (const pin of seen.analog) {
    const value = snapshot.analog[pin];
    if (value !== undefined) analog[pin] = value;
  }
  return {
    millis: snapshot.millis,
    pins,
    analog,
    supplyVolts: seen.supply ? snapshot.supplyVolts : 0,
    ...(seen.mac && snapshot.mac !== undefined ? { mac: snapshot.mac } : {}),
    ...(seen.wifi && snapshot.wifi !== undefined ? { wifi: snapshot.wifi } : {}),
    ...(seen.wifi && snapshot.adc2 !== undefined ? { adc2: snapshot.adc2 } : {}),
    ...(snapshot.inbox && snapshot.inbox.length > 0 ? { inbox: snapshot.inbox } : {}),
  };
}

/** Everything about a cut-down snapshot but its millis, as text: two turns alike but for when have the same. */
function likeness(snapshot: Snapshot, hash: number): string {
  return `${String(hash)} ${JSON.stringify({ ...snapshot, millis: 0 })}`;
}

/**
 * One run of a program, turn by turn, with a place in it: where time is now. Time run on from there adds turns; if
 * the run had been further before (time was moved back), each new turn is checked against the one already there, and
 * the first that's different ends what was there.
 */
export class RunLog {
  private readonly entries: Logged[] = [];
  /** Each entry's likeness (see likeness()), for comparing. */
  private readonly likes: string[] = [];
  /** Turns in the log, and how many of them come before the place time is at. */
  private total = 0;
  private at = 0;
  /** Set when a turn after a move back did something different: what came after it is gone. */
  diverged = false;

  /** How many turns come before now. */
  get position(): number {
    return this.at;
  }

  /** How many turns are kept. */
  get length(): number {
    return this.total;
  }

  /** How many entries hold them: what the log costs to keep. */
  get entryCount(): number {
    return this.entries.length;
  }

  /** Moves the place time is at back (or on) to after `position` turns. */
  seek(position: number): void {
    this.at = Math.min(Math.max(0, position), this.total);
  }

  /** The turns before `position`, as kept: what a fresh copy of the program is given to get back there. */
  upTo(position: number): Logged[] {
    const out: Logged[] = [];
    let left = position;
    for (const entry of this.entries) {
      if (left <= 0) break;
      out.push(entry.count <= left ? entry : { ...entry, count: left, every: left > 1 ? entry.every : 0 });
      left -= entry.count;
    }
    return out;
  }

  /** A turn just taken, at the place time is at. */
  add(snapshot: Snapshot, hash: number): void {
    const like = likeness(snapshot, hash);
    if (this.at < this.total) {
      const found = this.find(this.at);
      if (found && this.likes[found.index] === like && turnOf(found.entry, found.offset).millis === snapshot.millis) {
        this.at++;
        return;
      }
      this.truncate(this.at);
      this.diverged = true;
    }
    const last = this.entries.at(-1);
    const gap = last ? snapshot.millis - last.snapshot.millis : 0;
    const steady = last !== undefined && (last.count === 1 ? gap > 0 : turnOf(last, last.count).millis === snapshot.millis);
    if (last && steady && this.likes.at(-1) === like) {
      this.entries[this.entries.length - 1] = { ...last, count: last.count + 1, every: last.count === 1 ? gap : last.every };
    } else {
      this.entries.push({ snapshot, hash, count: 1, every: 0 });
      this.likes.push(like);
    }
    this.total++;
    this.at++;
  }

  /** The entry holding turn `position`, and how far into it that turn is. */
  private find(position: number): { readonly entry: Logged; readonly index: number; readonly offset: number } | undefined {
    let left = position;
    for (const [index, entry] of this.entries.entries()) {
      if (left < entry.count) return { entry, index, offset: left };
      left -= entry.count;
    }
    return undefined;
  }

  /** Keeps only the turns before `position`. */
  private truncate(position: number): void {
    const found = this.find(position);
    if (!found) return;
    this.entries.length = found.index + (found.offset > 0 ? 1 : 0);
    this.likes.length = this.entries.length;
    if (found.offset > 0) this.entries[found.index] = { ...found.entry, count: found.offset, every: found.offset > 1 ? found.entry.every : 0 };
    this.total = position;
    this.at = Math.min(this.at, position);
  }
}

/**
 * Runs a log of turns through `program` (a fresh copy, from the top), throwing away what it does, and says where it
 * ended up and whether it did the same things as before. What a program's transport does when it has no quicker way.
 */
export async function replayInto(program: Replayable, log: readonly Logged[], state: () => RunnerState): Promise<Replayed> {
  let turn = 0;
  for (const entry of log) {
    for (let i = 0; i < entry.count; i++, turn++) {
      const writes = await program.resume(turnOf(entry, i));
      if (hashWrites(writes) !== entry.hash) return { state: state(), diverged: turn };
    }
  }
  return { state: state(), diverged: undefined };
}

/**
 * A program's transport (where it runs) that writes each turn down (RunLog), and can start the program again and
 * bring it back to any turn in its log: what the Machine runs it through, so a rewind can put it back.
 */
export class RecordedProgram implements Replayable {
  readonly log = new RunLog();
  private inner: Replayable;

  /** `start` makes a fresh copy of the program, from the top: once now, and again whenever it's rebuilt. */
  constructor(private readonly start: () => Replayable) {
    this.inner = start();
  }

  due(millis: number): boolean {
    return this.inner.due(millis);
  }

  async resume(snapshot: Snapshot): Promise<Writes> {
    const writes = await this.inner.resume(snapshot);
    this.log.add(cutDown(snapshot, writes), hashWrites(writes));
    return writes;
  }

  stop(): void {
    this.inner.stop?.();
  }

  /**
   * Starts the program afresh and runs its first `position` turns through it again, so it's back where it was then;
   * time carries on from there. Says where it first did something different, if it did.
   */
  async rebuild(position: number): Promise<number | undefined> {
    this.inner.stop?.();
    const fresh = this.start();
    this.inner = fresh;
    const log = this.log.upTo(position);
    this.log.seek(position);
    if (log.length === 0) return undefined;
    if (fresh.replay) return (await fresh.replay(log)).diverged;
    throw new Error('A program to rewind needs somewhere it can be run again (a transport with replay()).');
  }
}
