import type { TransistorState } from '../../sim';
import { formatSI } from '../../format';
import { Q_PIECES, type QPiece } from './pieces';

/**
 * What a transistor says of itself close up, in its own view and in focus on the board alike: which of its pieces
 * are its chip's layers (sketched beside it, and listed, only when asked for), and what it's doing right now.
 */

/** What the transistor selected on the board is doing, once your model is written. */
export interface TransistorLive {
  readonly baseAmps: number;
  /** Undefined while its current() isn't written. */
  readonly collectorAmps: number | undefined;
  readonly state: TransistorState | undefined;
}

export const LAYER_PIECES: readonly QPiece[] = ['emitterLayer', 'baseLayer', 'collectorLayer'];
export const CASE_PIECES = Q_PIECES.filter((id) => !LAYER_PIECES.includes(id));

/** What each layer is called, on its label. */
export const LAYER_LABELS = [
  ['emitterLayer', 'emitter (N)'],
  ['baseLayer', 'base (P), thin'],
  ['collectorLayer', 'collector (N)'],
] as const;

export const STATE: Readonly<Record<TransistorState, string>> = {
  off: 'off',
  amplifying: 'amplifying',
  on: 'switched fully on',
};

/** What's flowing through it now, in words; undefined while it isn't known. */
export function flowingNow(live: TransistorLive | undefined): string | undefined {
  const collector = live?.collectorAmps;
  if (!live || collector === undefined) return undefined;
  return `${formatSI(live.baseAmps, 'A', { digits: 3 })} into the base lets ${formatSI(collector, 'A', { digits: 3 })} through, collector to emitter`;
}

/** The line a card gets for the chip and its layers: what's flowing, and what state that puts it in. */
export function chipNow(live: TransistorLive | undefined, selected: QPiece | undefined): string | undefined {
  const flowing = flowingNow(live);
  if (!flowing || !live || !(selected === 'chip' || (selected !== undefined && LAYER_PIECES.includes(selected)))) return undefined;
  return `Right now: ${flowing}${live.state ? `. It’s ${STATE[live.state]}.` : '.'}`;
}
