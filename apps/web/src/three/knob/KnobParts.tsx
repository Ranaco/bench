import { KNOB_10K } from '@bench/engine';
import type { CSSProperties } from 'react';
import { formatSI } from '../../format';
import { TINT_TO_PIN1, TINT_TO_PIN3 } from './buildKnob';
import { settle } from './knob3d';
import { ohms, tinted, type KnobLive } from './legs';
import type { PieceId } from './pieces';

/**
 * What a knob shows of itself close up, in its own view and in Focus alike: what its card adds for the piece that's
 * picked, and a slider for anyone who'd rather not drag its shaft.
 */

/** Under what the picked piece does: its two legs, whether the wiper is on a silver end, what a pin carries now. */
export function KnobCardExtra(props: { readonly selected: PieceId | undefined; readonly turn: number; readonly legs: readonly [number, number]; readonly live: KnobLive | undefined }) {
  const { selected, turn, legs, live } = props;
  const onEnd = turn <= KNOB_10K.deadZone ? 'end1' : turn >= 1 - KNOB_10K.deadZone ? 'end3' : undefined;
  return (
    <>
      {(selected === 'track' || selected === 'shaft' || selected === 'wiper') && (
        <p className="viewer-live">
          <span style={tinted(TINT_TO_PIN1)}>Pin 1 to the wiper {ohms(legs[0])}</span>
          <span style={tinted(TINT_TO_PIN3)}>Wiper to pin 3 {ohms(legs[1])}</span>
        </p>
      )}
      {(selected === 'end1' || selected === 'end3') && (
        <p className="viewer-live">
          {onEnd === selected ? 'The wiper is on it now: turning here changes nothing.' : 'Turn the shaft all the way to this end to put the wiper on it.'}
        </p>
      )}
      {live && (selected === 'pin1' || selected === 'pin2' || selected === 'pin3') && (
        <p className="viewer-live">
          {selected === 'pin2'
            ? `${formatSI(Math.abs(live.wiperAmps), 'A')} through the wiper right now.`
            : selected === 'pin1'
              ? `${formatSI(live.volts[0], 'V')} from here to the wiper right now.`
              : `${formatSI(live.volts[1], 'V')} from the wiper to here right now.`}
        </p>
      )}
    </>
  );
}

/** The slider along the bottom that turns it. */
export function KnobTurnControl({ turn, onTurn }: { readonly turn: number; readonly onTurn: (turn: number) => void }) {
  return (
    <label className="viewer-control">
      <span>Turn</span>
      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={Math.round(turn * 1000)}
        // How far along its track is filled in: every slider here draws its own track, and says how much of it.
        style={{ '--fill': `${String(turn * 100)}%` } as CSSProperties}
        aria-valuetext={`${String(Math.round(turn * KNOB_10K.turnDegrees))} degrees of ${String(KNOB_10K.turnDegrees)}`}
        onChange={(event) => {
          onTurn(settle(Number(event.target.value) / 1000));
        }}
      />
    </label>
  );
}
