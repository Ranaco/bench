import { useEffect, useState } from 'react';
import type { PlaceLabel, UsePlaceExtras } from '../board/focusExtras';
import type { TransistorModel } from './buildTransistor';
import { CASE_PIECES, LAYER_LABELS, LAYER_PIECES, chipNow } from './now';
import { Q_PIECES, type QPiece } from './pieces';

/**
 * A transistor in focus, on the board: its chip's three layers can be sketched beside it where it stands (to the
 * right of it, as it's seen then), named, and are listed with its pieces while they're shown; the card for the chip
 * or a layer says what's flowing now.
 *
 * The sketch goes when it's let go of: it's no part of the transistor as it stands on a board.
 */
export const useTransistorPlace: UsePlaceExtras = ({ model, reading, piece, onPiece, hidden, redraw, reshape, across }) => {
  const q = model as TransistorModel;
  const [layers, setLayers] = useState(false);
  useEffect(() => {
    // Stood beside the body as it's seen when it's asked for, its front to the camera: not wherever its own x points.
    q.setLayers(layers, layers ? across() : 0);
    reshape(layers, true);
    redraw();
  }, [q, layers, redraw, reshape, across]);
  // Let go of (or its model built again), the sketch is gone, and it no longer reaches past its own outside.
  useEffect(
    () => () => {
      q.setLayers(false);
      reshape(false, false);
      redraw();
    },
    [q, reshape, redraw],
  );

  const labels: PlaceLabel[] = [];
  if (layers) {
    for (const [id, text] of LAYER_LABELS) if (!hidden.has(id)) labels.push({ key: id, anchor: id, text });
  }
  const transistor = reading?.written ? reading.transistor : undefined;
  const now = chipNow(transistor && { baseAmps: transistor.baseAmps, collectorAmps: transistor.collectorAmps, state: transistor.state }, piece as QPiece | undefined);
  return {
    tools: (
      <button
        type="button"
        className={layers ? 'chip on' : 'chip'}
        aria-pressed={layers}
        onClick={() => {
          // A layer that's picked isn't there to be picked once the sketch is gone.
          if (layers && piece !== undefined && LAYER_PIECES.includes(piece as QPiece)) onPiece(undefined);
          setLayers(!layers);
        }}
      >
        {layers ? 'Hide the chip’s layers' : 'Show the chip’s layers'}
      </button>
    ),
    labels,
    pieces: layers ? Q_PIECES : CASE_PIECES,
    cardExtra: now && <p className="viewer-live">{now}</p>,
  };
};
