import { useEffect } from 'react';
import { useCode } from '../../code/context';
import { turnOf } from '../../kinds/knob/model';
import type { PlaceLabel, UsePlaceExtras } from '../board/focusExtras';
import { TINT_TO_PIN1, TINT_TO_PIN3, type KnobModel } from './buildKnob';
import { KnobCardExtra } from './KnobParts';
import { legsAt, ohms } from './legs';
import type { PieceId } from './pieces';

/**
 * A knob in focus, on the board: taken apart, the two pieces its wiper splits the track into are tinted, each with
 * its ohms, and the track's card says them too. As the knob is turned (by its shaft, as ever) one grows and the
 * other shrinks.
 *
 * The tints are colour, so they're only there while the board is looked at as it is: not for heat, not through
 * x-ray. And they go when the knob is let go of, which is what lets it be drawn with the other knobs again.
 */
export const useKnobPlace: UsePlaceExtras = ({ model, part, reading, opened, piece, hidden, lens, redraw }) => {
  const knob = model as KnobModel;
  const code = useCode();
  const coloured = lens === 'normal';
  useEffect(() => {
    knob.setTinted(coloured);
    redraw();
    return () => {
      knob.setTinted(false);
      redraw();
    };
  }, [knob, coloured, redraw]);

  // Its ohms by the code the knob on the board runs (your own, once its lesson is done), at once as it turns.
  const turn = turnOf(part.props);
  const legs = legsAt(turn, code?.codeFor(part).potentiometer);
  const labels: PlaceLabel[] = [];
  if (coloured && opened && !hidden.has('track')) {
    labels.push({ key: 'toPin1', anchor: 'toPin1', text: ohms(legs[0]), tint: TINT_TO_PIN1 });
    labels.push({ key: 'toPin3', anchor: 'toPin3', text: ohms(legs[1]), tint: TINT_TO_PIN3 });
  }
  const live = reading?.written && reading.knob ? { volts: reading.knob.volts, wiperAmps: reading.knob.wiperAmps } : undefined;
  return { labels, cardExtra: <KnobCardExtra selected={piece as PieceId | undefined} turn={turn} legs={legs} live={live} /> };
};
