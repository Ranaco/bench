/**
 * The record of the board's time that lets it go back: saved moments (checkpoints, every CHECKPOINT_TICKS), and
 * everything your hand did between them, each at the tick it happened. Going back to a moment is putting back the
 * checkpoint before it and running on to it, doing again what your hand did on the way (sim.ts, seek()).
 *
 * After going back, time run on lives the same future again: what your hand did is done again at the same ticks. The
 * tape keeps that future, so you can go forward into it again, until something new happens: your hand does something
 * else, and everything after that moment is gone; what happens from there is new.
 */
import type { You } from './readings';

/** How often the board is saved, in ticks (ms): every tenth of a second. */
export const CHECKPOINT_TICKS = 100;

/** How far back the tape reaches, in ticks: a minute. */
export const KEEP_TICKS = 60_000;

/** One thing your hand did to the board: a button pressed or let go, a thumbstick pushed, where you stand. */
export type Input =
  | { readonly kind: 'press'; readonly id: string; readonly down: boolean }
  | { readonly kind: 'stick'; readonly id: string; readonly x: number; readonly y: number }
  | { readonly kind: 'you'; readonly you: You };

/** A saved moment, at a tick. */
export interface AtTick {
  readonly tick: number;
}

export class Tape<C extends AtTick> {
  private checkpoints: C[] = [];
  private inputs: { readonly tick: number; readonly input: Input }[] = [];
  /** How many of `inputs` have been done in the time as it's run now: the rest are the future's. */
  private done = 0;
  /** The furthest tick time has reached on this tape. */
  private reached = 0;
  /** Where this tape began: when it last started again (see clear). */
  private began = 0;

  /** The earliest tick time can go back to. */
  get start(): number {
    return this.checkpoints[0]?.tick ?? this.began;
  }

  /** The furthest tick time has reached: going forward is possible up to here. */
  get end(): number {
    return this.reached;
  }

  /** Where this tape began: when it was last started again, after a change to the board. */
  get beganAt(): number {
    return this.began;
  }

  /** How many moments are saved. */
  get size(): number {
    return this.checkpoints.length;
  }

  /** Time has reached `tick`. */
  reach(tick: number): void {
    this.reached = Math.max(this.reached, tick);
  }

  /** A moment saved: in place of one already saved at that tick, or added in order. What's over a minute old goes. */
  record(checkpoint: C): void {
    const at = this.checkpoints.findIndex((one) => one.tick >= checkpoint.tick);
    if (at === -1) this.checkpoints.push(checkpoint);
    else if (this.checkpoints[at]?.tick === checkpoint.tick) this.checkpoints[at] = checkpoint;
    else this.checkpoints.splice(at, 0, checkpoint);
    this.reach(checkpoint.tick);
    const oldest = this.reached - KEEP_TICKS;
    const keep = this.checkpoints.findIndex((one) => one.tick >= oldest);
    if (keep > 0) {
      this.checkpoints.splice(0, keep);
      // What your hand did before the earliest moment kept can't be done again: there's nowhere to start from.
      const first = this.start;
      const gone = this.inputs.findIndex((one) => one.tick >= first);
      const drop = gone === -1 ? this.inputs.length : gone;
      this.inputs.splice(0, drop);
      this.done = Math.max(0, this.done - drop);
    }
  }

  /** The latest moment saved, to share what hasn't changed with (sim.ts, save). */
  get latest(): C | undefined {
    return this.checkpoints.at(-1);
  }

  /** The moment saved at or before `tick`: where going back to `tick` starts. */
  nearest(tick: number): C | undefined {
    let found: C | undefined;
    for (const checkpoint of this.checkpoints) {
      if (checkpoint.tick > tick) break;
      found = checkpoint;
    }
    return found;
  }

  /** Time has gone back (or on) to `tick`: what your hand did from then on is the future again, to be done again. */
  rewound(tick: number): void {
    const next = this.inputs.findIndex((one) => one.tick >= tick);
    this.done = next === -1 ? this.inputs.length : next;
  }

  /** What your hand did at `tick` in the future being lived again: done now, so taken off what's still to come. */
  due(tick: number): Input[] {
    const due: Input[] = [];
    for (let next = this.inputs.at(this.done); next !== undefined && next.tick <= tick; next = this.inputs.at(this.done)) {
      if (next.tick === tick) due.push(next.input);
      this.done++;
    }
    return due;
  }

  /** The tick of the next thing your hand did in the future being lived again, if there's any of it left. */
  get nextInput(): number | undefined {
    return this.inputs[this.done]?.tick;
  }

  /** Whether there's a future after `tick`: time has been further, and gone back. */
  hasFuture(tick: number): boolean {
    return this.reached > tick || this.done < this.inputs.length;
  }

  /** Something your hand just did, at `tick`: anything that was to come after it is gone, since it's now different. */
  log(tick: number, input: Input): void {
    this.cutAfter(tick);
    this.inputs.push({ tick, input });
    this.done = this.inputs.length;
  }

  /** Everything after `tick` is gone (it's going to be different): saved moments, and what your hand was to do. */
  cutAfter(tick: number): void {
    this.checkpoints = this.checkpoints.filter((one) => one.tick <= tick);
    this.inputs = this.inputs.slice(0, this.done);
    this.reached = tick;
  }

  /** Starts again from `tick`: the board's changed, and nothing saved before can be put back into it. */
  clear(tick: number): void {
    this.checkpoints = [];
    this.inputs = [];
    this.done = 0;
    this.reached = tick;
    this.began = tick;
  }
}
