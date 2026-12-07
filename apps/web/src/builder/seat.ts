/**
 * What's open in Bench right now, for Claude's control channel (control/): which project or lesson, and its board's
 * session. The Workspace says so after every change it draws, once the circuit has the new board, so whoever waits for
 * it knows a change has landed and a project it opened is ready. Nothing listens in the public build; it's a few
 * lines of bookkeeping there.
 */
import type { BoardKind } from '../layout/boards';
import type { Session } from './session';

/** What's open: a project of yours (by its folder name), or a lesson. */
export type SeatScope = { readonly kind: 'project'; readonly slug: string } | { readonly kind: 'lesson'; readonly id: string; readonly title: string };

export interface Seat {
  readonly scope: SeatScope;
  readonly session: Session;
  /** The kinds of circuit board that may be drawn here: all of them in Build, a lesson's own (often none) in a lesson. */
  readonly boards: readonly BoardKind[];
}

let current: { readonly seat: Seat; readonly owner: object } | undefined;
const listeners = new Set<(seat: Seat | undefined) => void>();

/** The Workspace `owner` has drawn: this is what's open now. */
export function announce(owner: object, seat: Seat): void {
  current = { seat, owner };
  for (const listener of [...listeners]) listener(seat);
}

/** The Workspace `owner` has gone (another opened, or the menu): nothing's open, unless another has said so since. */
export function withdraw(owner: object): void {
  if (current?.owner !== owner) return;
  current = undefined;
  for (const listener of [...listeners]) listener(undefined);
}

/** What's open, if anything. */
export const seated = (): Seat | undefined => current?.seat;

/** Calls `listener` whenever what's open is drawn again (or goes). */
export function onSeat(listener: (seat: Seat | undefined) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The first seat `wanted` accepts (now, or when it's next drawn); rejects after `ms`. */
export function seatWhen(wanted: (seat: Seat) => boolean, ms: number): Promise<Seat> {
  const now = seated();
  if (now && wanted(now)) return Promise.resolve(now);
  return new Promise((resolve, reject) => {
    const stop = onSeat((seat) => {
      if (!seat || !wanted(seat)) return;
      clearTimeout(timer);
      stop();
      resolve(seat);
    });
    const timer = setTimeout(() => {
      stop();
      reject(new Error('Bench didn’t get there in time.'));
    }, ms);
  });
}
