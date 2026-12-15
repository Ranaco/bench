import { useSyncExternalStore } from 'react';
import { RATES, type BoardSim } from '../sim/sim';
import { clockText } from './clockText';
import { Segmented } from './Segmented';

/** Each rate as the bar shows it. */
const RATE_LABELS: Readonly<Record<(typeof RATES)[number], string>> = { 0.25: '¼×', 0.5: '½×', 1: '1×', 2: '2×', 4: '4×' };

/**
 * The board's clock, in the header, as a video player's: play and pause (K), a frame on (.), and how fast time
 * passes. Everything on the board runs on this one clock: the circuit, the car, the air and every program.
 */
export function TimeBar({ sim }: { readonly sim: BoardSim }) {
  const playing = useSyncExternalStore(sim.subscribe, sim.isPlaying);
  const rate = useSyncExternalStore(sim.subscribe, sim.getRate);
  const time = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().time);
  return (
    <div className="time-bar" role="group" aria-label="Time">
      <button
        type="button"
        className="ghost time-button"
        aria-label={playing ? 'Pause' : 'Play'}
        aria-keyshortcuts="K"
        title={playing ? 'Pause time (K)' : 'Play (K)'}
        onClick={() => {
          sim.setPlaying(!playing);
        }}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button
        type="button"
        className="ghost time-button"
        aria-label="A frame on"
        aria-keyshortcuts="."
        title="A frame on, 20 ms (.)"
        onClick={() => {
          sim.setPlaying(false);
          void sim.stepFrame();
        }}
      >
        <StepIcon />
      </button>
      <span className="time-now" aria-label="Time on the board">
        {clockText(time)}
      </span>
      <Segmented
        label="How fast time passes"
        options={RATES.map((one) => ({ value: String(one), label: RATE_LABELS[one] }))}
        value={String(rate)}
        onChange={(value) => {
          sim.setRate(Number(value));
        }}
      />
    </div>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M4.5 2.8v10.4L13 8z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="3.5" y="2.8" width="3" height="10.4" rx="0.8" fill="currentColor" />
      <rect x="9.5" y="2.8" width="3" height="10.4" rx="0.8" fill="currentColor" />
    </svg>
  );
}

function StepIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 2.8v10.4L10 8z" fill="currentColor" />
      <rect x="11" y="2.8" width="2.4" height="10.4" rx="0.8" fill="currentColor" />
    </svg>
  );
}
