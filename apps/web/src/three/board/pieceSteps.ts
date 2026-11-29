import { heatStep } from '../../heat/palette';
import type { PartHeat } from '../../sim/heat';
import type { Kind3d } from './kind3d';

/** Which step of the heat scale (heat/palette.ts) each piece of a part's model is drawn at. */
export interface PieceSteps {
  /** A word for all of it: a model is dressed again only when this changes. */
  readonly key: string;
  /** A piece's step: 0 is cold. */
  of(piece: string | undefined): number;
}

/**
 * Looked at for heat, the step each piece of a part's model is at: all of it at the step for the heat the part is
 * giving off (cold, if nothing is known of it); or, where its kind says which pieces its heat is made in and the
 * reading says how it's shared between them, each of those at its own spot's step and the rest of the model cold.
 * The same on the board and close up (Focus), so a part is the same colours in both.
 */
export function pieceSteps(heat: PartHeat | undefined, spots: Kind3d['spots']): PieceSteps {
  if (heat?.spots && spots) {
    const steps = new Map<string, number>();
    for (const [spot, pieces] of Object.entries(spots)) for (const piece of pieces) steps.set(piece, heatStep(heat.spots[spot] ?? 0));
    return { key: [...steps.values()].join(' '), of: (piece) => steps.get(piece ?? '') ?? 0 };
  }
  const whole = heat ? heatStep(heat.watts) : 0;
  return { key: String(whole), of: () => whole };
}
