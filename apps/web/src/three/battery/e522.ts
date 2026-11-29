import { drawn, printed, type Size } from '../core/units';

/**
 * The 9 V battery: Energizer 522, from its datasheet ("Energizer 522 – Product Datasheet", Form No. 522GL1019,
 * "Industry Standard Dimensions"; docs/3d-sizes.md). Each printed size is the middle of its range. The sheet prints
 * no sizes for the snaps, so theirs are drawn.
 */
export const OUTSIDE = {
  width: printed(25.5, 'width (26.50 / 24.50)'),
  thick: printed(16.5, 'thickness (17.50 / 15.50)'),
  high: printed(47.5, 'height, base to top of terminals (48.50 / 46.50)'),
  caseMax: printed(46.4, 'height, base to top of case (46.40 maximum)'),
  apart: printed(12.7, 'terminals, centre to centre (12.95 / 12.45)'),
  corner: drawn(1.5, 'the case’s corners, rounded: not on the sheet'),
  top: drawn(1.2, 'the insulating top the snaps stand in, thick'),
  snapHigh: drawn(2.6, 'each snap, above the top'),
  stud: drawn(5.6, 'the + stud, across'),
  socket: drawn(8, 'the − snap, across'),
  socketWall: drawn(0.5, 'the − snap’s wall'),
} as const satisfies Record<string, Size>;

/** The case's height: the terminals stand the rest of the way. */
export const CASE_HIGH = OUTSIDE.high.mm - OUTSIDE.snapHigh.mm;

/**
 * What's inside it: six 1.5 V cells in series, which is what makes 9 V. Energizer's sheet doesn't show the 522's
 * inside. Most alkaline 9 V batteries hold six small round cells standing side by side (IEC calls the cell LR61, and
 * such a battery 6LR61); some makers stack six flat ones instead (Wikipedia, "Nine-volt battery"; lygte-info.dk's
 * and softsolder.com's teardowns). So this is an illustration of the commoner kind, and every size is drawn, to
 * fit inside the printed case.
 */
export const INSIDE = {
  cell: drawn(7.7, 'each cell, across'),
  cellHigh: drawn(39, 'each cell, high'),
  cellFrom: drawn(2.2, 'the cells’ feet, above the battery’s base'),
  strap: drawn(0.3, 'each strap between cells, thick'),
  strapWide: drawn(3, 'each strap, wide'),
} as const satisfies Record<string, Size>;
