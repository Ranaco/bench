/**
 * How big real parts stand on the tilted board (docs/3d.md §2). The board is a schematic, drawn in its own units;
 * the models are real sizes in millimetres. One scale joins them: this many millimetres to a drawing unit.
 *
 * 0.45 is the smallest scale at which every part can lie the natural way inside its symbol's box, give or take one
 * grid square: the TT gear motor sets it (70 mm long, in a box 120 units long: 70 ÷ (120 + 2 × 20) = 0.44). The
 * ESP32 board alone would allow 0.28 (55.3 mm in 200 units). Sizes: docs/3d-sizes.md.
 */
export const MM_PER_UNIT = 0.45;
/** Drawing units to a millimetre: what a model built in millimetres is scaled by to stand on the board. */
export const UNITS_PER_MM = 1 / MM_PER_UNIT;
