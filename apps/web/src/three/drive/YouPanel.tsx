/**
 * You, with the remote: how far you've walked from the car and how many walls are between, and what's getting through
 * as you do. Shown in the Drive window while an ESP32 isn't riding the car (sim/air.ts puts any such chip in your hand).
 */
import type { CSSProperties } from 'react';
import type { BoardSim } from '../../sim';
import { REACH_WALLS, YOU_LIMITS } from '../../sim/air';
import type { BoardSnapshot, ProgramReading } from '../../sim/readings';

/** The slider's steps: log-spaced, so 1 m and 2 m are as far apart as 100 m and 200 m. */
const STEPS = 200;
const LOG_NEAREST = Math.log(YOU_LIMITS.nearest);
const LOG_SPAN = Math.log(YOU_LIMITS.furthest) - LOG_NEAREST;
const metresAt = (step: number) => Math.exp(LOG_NEAREST + (LOG_SPAN * step) / STEPS);
const stepAt = (metres: number) => Math.round(((Math.log(metres) - LOG_NEAREST) / LOG_SPAN) * STEPS);
/** A distance as you'd say it: to the 10 cm close up, to the metre further off. */
const metresText = (metres: number) => (metres < 10 ? `${metres.toFixed(1)} m` : `${metres.toFixed(0)} m`);

export function YouPanel({ sim, snapshot, remotes }: { readonly sim: BoardSim; readonly snapshot: BoardSnapshot; readonly remotes: readonly ProgramReading[] }) {
  const { you, failed, unwritten, reach } = snapshot.air;
  const second = {
    sent: remotes.reduce((sum, one) => sum + one.radio.lastSecond.sent, 0),
    delivered: remotes.reduce((sum, one) => sum + one.radio.lastSecond.delivered, 0),
  };
  const anything = remotes.some((one) => one.radio.wifi);
  return (
    <div className="drive-you">
      <label className="drive-you-row">
        <span>You, with the remote</span>
        <output>{metresText(you.metres)} away</output>
        <input
          type="range"
          min={0}
          max={STEPS}
          value={stepAt(you.metres)}
          style={{ '--fill': `${String((stepAt(you.metres) / STEPS) * 100)}%` } as CSSProperties}
          aria-label="How far away you are"
          onChange={(event) => {
            sim.setYou({ ...you, metres: metresAt(Number(event.target.value)) });
          }}
        />
      </label>
      <div className="drive-you-row">
        <span>Walls between</span>
        <output>{String(you.walls)}</output>
        <span className="drive-you-walls">
          {[0, 1, 2, 3, 4].map((walls) => (
            <button
              key={walls}
              type="button"
              className="ghost"
              aria-pressed={you.walls === walls}
              onClick={() => {
                sim.setYou({ ...you, walls });
              }}
            >
              {String(walls)}
            </button>
          ))}
        </span>
      </div>
      {reach && (
        <p className="drive-you-reach">
          {`Your radio link reaches about ${metresText(reach.open)}, ${metresText(reach.walls)} through ${String(REACH_WALLS)} walls`}
        </p>
      )}
      <p className="drive-you-says">
        {failed ??
          (unwritten
            ? 'Your radio link isn’t written yet: nothing gets through.'
            : !anything
              ? 'The remote’s Wi-Fi is off: it isn’t sending.'
              : second.sent === 0
                ? 'The remote isn’t sending.'
                : `Got through in the last second: ${String(second.delivered)} of ${String(second.sent)}`)}
      </p>
    </div>
  );
}
