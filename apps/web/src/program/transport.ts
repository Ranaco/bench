import { FRESH, isDue, ProgramMistake, type Logged, type ModuleSource, type Replayable, type Replayed, type RunnerState, type Snapshot, type Writes } from '@bench/engine';
import type { FromWorker, ToWorker } from './worker';

/**
 * How long, in real time, the program may take to reach its next delay() or finish a loop() before Bench calls it
 * stuck. Ours: a loop with no delay() in it takes microseconds; a few seconds without an answer is a loop that never
 * ends. A real ESP32 has a watchdog that resets a program stuck like that, too.
 */
export const WATCHDOG_MS = 3000;

/**
 * The longest each turn of a replay (a rewind bringing a program back: see recorded.ts) may take on top of that, ms:
 * a turn takes microseconds, so this is far more than one ever needs.
 */
export const REPLAY_MS_PER_TURN = 0.05;

/** Runs one chip's program in a worker of its own, one snapshot at a time, and stops it if it gets stuck. */
export class WorkerTransport implements Replayable {
  private worker: Worker | undefined = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

  /** `program` is the program's code, as text. */
  constructor(program: ModuleSource) {
    this.worker?.postMessage({ load: program } satisfies ToWorker);
  }
  private state: RunnerState = FRESH;
  /** Ends the request in flight, if there is one: for stop(). */
  private abandon: (() => void) | undefined;

  due(millis: number): boolean {
    return this.worker !== undefined && isDue(this.state, millis);
  }

  resume(snapshot: Snapshot): Promise<Writes> {
    return this.ask(snapshot, WATCHDOG_MS, (reply) => ('writes' in reply ? reply.writes : undefined));
  }

  /** Runs a log of turns through the program, in its worker, in one go: what a rewind does to bring it back. */
  replay(log: readonly Logged[]): Promise<Replayed> {
    const turns = log.reduce((sum, entry) => sum + entry.count, 0);
    return this.ask({ replay: log }, WATCHDOG_MS + turns * REPLAY_MS_PER_TURN, (reply) => ('replayed' in reply ? reply.replayed : undefined));
  }

  /**
   * Sends the worker `message` and waits for its answer (`read` takes what's wanted from it), for at most `limit` ms
   * of real time: past that the program is stuck, and stopped, as a real ESP32's watchdog would.
   */
  private ask<T>(message: ToWorker, limit: number, read: (reply: FromWorker) => T | undefined): Promise<T> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new ProgramMistake('Your program was stopped.'));
    return new Promise<T>((resolve, reject) => {
      this.abandon = () => {
        window.clearTimeout(watchdog);
        worker.onmessage = null;
        reject(new ProgramMistake('Your program was stopped.'));
      };
      const watchdog = window.setTimeout(() => {
        worker.onmessage = null;
        // Its own reason, below, not stop()'s "was stopped".
        this.abandon = undefined;
        this.stop();
        reject(
          new ProgramMistake(
            `Your program ran for ${String(WATCHDOG_MS / 1000)} seconds without reaching a delay() or the end of loop(): a loop that never ends? Bench stopped it, as a real ESP32's watchdog would.`,
          ),
        );
      }, limit);
      worker.onmessage = (event: MessageEvent<FromWorker>) => {
        window.clearTimeout(watchdog);
        worker.onmessage = null;
        this.abandon = undefined;
        this.state = event.data.state;
        if ('error' in event.data) {
          const { name, message: text } = event.data.error;
          reject(name === 'ProgramMistake' ? new ProgramMistake(text) : new Error(text));
          return;
        }
        const answer = read(event.data);
        if (answer === undefined) reject(new Error('The program’s worker answered something else.'));
        else resolve(answer);
      };
      worker.postMessage(message);
    });
  }

  /** Stops the program for good: its worker is gone, and a request still waiting on it ends now, not at the watchdog. */
  stop(): void {
    const abandon = this.abandon;
    this.abandon = undefined;
    this.worker?.terminate();
    this.worker = undefined;
    abandon?.();
  }
}
