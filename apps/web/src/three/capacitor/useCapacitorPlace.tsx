import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '../../builder/tilt';
import { capacitorSpec } from '../../kinds/capacitor/model';
import type { PlaceLabel, UsePlaceExtras } from '../board/focusExtras';
import type { CapacitorModel } from './buildCapacitor';
import { CapacitorCharge } from './CapacitorParts';
import { LAYER_LABELS } from './layers';
import type { CapPiece } from './pieces';

/** How long unrolling (or rolling back up) takes, ms. */
const UNROLL_MS = 900;
/** …and rolling back up because it's being put together, which waits for it. */
const ROLL_AWAY_MS = 420;

/**
 * A capacitor in focus, on the board: taken apart, its roll can be unrolled where it stands, its two foils and the
 * paper between them drawn out beside it (to the right, as it's seen then) and named; the card for any of them says
 * what charge it's holding now.
 *
 * Put back together, it rolls back up first (the can waits for the foil, which it would otherwise close through);
 * and it's rolled up again when it's let go of.
 */
export const useCapacitorPlace: UsePlaceExtras = ({ model, part, reading, apart, piece, hidden, redraw, reshape, hold, across }) => {
  const cap = model as CapacitorModel;
  const [asked, setAsked] = useState(false);
  // Only out of its can is there anywhere for the foil to go.
  const rolledOut = asked && apart;
  if (asked && !apart) setAsked(false);
  const [unrolled, setUnrolled] = useState(false);
  const amount = useRef(0);
  const towards = useRef(0);

  useEffect(() => {
    const from = amount.current;
    const to = rolledOut ? 1 : 0;
    if (from === to) return;
    // Pulled out across the view as it is when the pulling starts, so the foils are seen from the front and not end
    // on; from then on they stay where they are, as the capacitor does.
    if (from === 0) towards.current = across();
    const set = (value: number, settled: boolean) => {
      amount.current = value;
      cap.setUnroll(value, towards.current);
      setUnrolled(value > 0.6);
      // Rolled away because it's being put together, the view isn't fitted to it yet: it is once it's together.
      reshape(value > 0, settled && apart);
      hold(value > 0);
      redraw();
    };
    if (reducedMotion()) {
      set(to, true);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const ms = apart ? UNROLL_MS : ROLL_AWAY_MS;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / ms);
      set(t === 1 ? to : from + (to - from) * (1 - (1 - t) ** 3), t === 1);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [cap, rolledOut, apart, redraw, reshape, hold, across]);
  // Let go of, it's rolled up again: it's drawn with the other capacitors of its size from then on. The same when
  // its model is built again while it's in focus (another size picked): the new one starts rolled up, and no longer
  // reaches past its own outside.
  useEffect(
    () => () => {
      cap.setUnroll(0);
      hold(false);
      reshape(false, false);
      redraw();
    },
    [cap, hold, reshape, redraw],
  );

  const labels: PlaceLabel[] = [];
  if (unrolled) {
    for (const [id, text] of LAYER_LABELS) if (!hidden.has(id)) labels.push({ key: id, anchor: `${id}End`, text });
  }
  const held = reading?.written && reading.capacitor ? reading.capacitor.held : undefined;
  return {
    tools: apart && (
      <button
        type="button"
        className={rolledOut ? 'chip on' : 'chip'}
        aria-pressed={rolledOut}
        onClick={() => {
          setAsked(!rolledOut);
        }}
      >
        {rolledOut ? 'Roll it back up' : 'Unroll the foil'}
      </button>
    ),
    labels,
    cardExtra: <CapacitorCharge selected={piece as CapPiece | undefined} held={held} farads={capacitorSpec(part.props).farads} />,
  };
};
