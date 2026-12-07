import type { PartKind } from './board';

/**
 * Kinds that never stand anything on the table in 3D, and have nothing to look at close up: their symbols are all
 * there is. Kept here, with the board, so that asking doesn't load three.js (three/board/registry.ts has the models).
 */
export const NO_MODEL_NEEDED: ReadonlySet<PartKind> = new Set(['ground', 'junction', 'hole']);

/** Whether a kind of part has a model: something to stand on the table, and to look at close up. */
export const hasModel = (kind: PartKind): boolean => !NO_MODEL_NEEDED.has(kind);
