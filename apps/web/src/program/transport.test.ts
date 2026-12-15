/** Your program's worker, from the page's side: stopping it, and its watchdog. */
import type { Snapshot } from '@bench/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPLAY_MS_PER_TURN, WATCHDOG_MS, WorkerTransport } from './transport';

/** A worker that never answers: a program partway through, or stuck. */
class SilentWorker {
  static made: SilentWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  terminated = false;

  constructor() {
    SilentWorker.made.push(this);
  }

  postMessage(): void {
    // Never answers.
  }

  terminate(): void {
    this.terminated = true;
  }
}

const SNAPSHOT: Snapshot = { millis: 1, pins: {}, analog: {}, supplyVolts: 3.3 };
const PROGRAM = { text: 'export function loop() {}', file: 'U1.ts' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', SilentWorker);
  vi.stubGlobal('window', globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  SilentWorker.made = [];
});

describe('Your program in a worker', () => {
  it('ends a step still waiting on the worker as soon as it’s stopped, not at the watchdog', async () => {
    const transport = new WorkerTransport(PROGRAM);
    const step = transport.resume(SNAPSHOT);
    transport.stop();
    await expect(step).rejects.toThrow('Your program was stopped.');
    expect(SilentWorker.made[0]?.terminated).toBe(true);
    expect(transport.due(2)).toBe(false);
  });

  it('stops one that never answers at the watchdog, saying why', async () => {
    const transport = new WorkerTransport(PROGRAM);
    const step = transport.resume(SNAPSHOT);
    const caught = expect(step).rejects.toThrow(/without reaching a delay\(\)/);
    vi.advanceTimersByTime(WATCHDOG_MS);
    await caught;
    expect(SilentWorker.made[0]?.terminated).toBe(true);
  });

  it('runs a log through the program in one go, and gives a long one longer before calling it stuck', async () => {
    const transport = new WorkerTransport(PROGRAM);
    const turns = 100_000;
    const replay = transport.replay([{ snapshot: SNAPSHOT, hash: 1, count: turns, every: 1 }]);
    // Past the usual watchdog, still waiting: a long log takes longer.
    vi.advanceTimersByTime(WATCHDOG_MS + 1);
    const worker = SilentWorker.made[0];
    expect(worker.terminated).toBe(false);
    worker.onmessage?.({ data: { replayed: { state: { until: 5, stage: 'loop', lastLoop: 3, failed: false }, diverged: undefined }, state: { until: 5, stage: 'loop', lastLoop: 3, failed: false } } } as MessageEvent);
    await expect(replay).resolves.toEqual({ state: { until: 5, stage: 'loop', lastLoop: 3, failed: false }, diverged: undefined });
    // Where it got to is where it's due from.
    expect(transport.due(4)).toBe(false);
    expect(transport.due(5)).toBe(true);
    expect(WATCHDOG_MS + turns * REPLAY_MS_PER_TURN).toBeGreaterThan(WATCHDOG_MS + 1);
  });
});
