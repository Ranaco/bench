import { drawn, printed, type Size } from '../core/units';

/**
 * An AA cell: Energizer E91, from its datasheet ("Energizer E91 – Product Datasheet", Form No. E91NA0426;
 * docs/3d-sizes.md). Its diameter and height are the middle of the ranges printed; its + nub is drawn at the most it
 * may be across and the least it must stand, the only two sizes the sheet gives for it.
 */
export const E91 = {
  across: printed(14.1, 'diameter (14.50 / 13.70)'),
  long: printed(50, 'height, with the positive nub (50.50 / 49.50)'),
  nubAcross: printed(5.5, 'positive nub, across (5.50 at most): drawn at its most'),
  nubHigh: printed(1, 'positive nub, above the shoulder (1.00 at least): drawn at its least'),
} as const satisfies Record<string, Size>;

/** The least and most the datasheet allows. */
export const E91_RANGES = {
  across: [13.7, 14.5],
  long: [49.5, 50.5],
} as const satisfies Record<string, readonly [number, number]>;

/** What the sheet doesn't print of a cell: how far its label stops short of each end, and how much thinner the can is under it. */
export const CELL = {
  bare: drawn(0.4, 'the can showing past the label at each end'),
  label: drawn(0.1, 'the label, thick'),
} as const satisfies Record<string, Size>;

/**
 * The pack the cells are in. Bench's battery packs are "2 × AA" and "4 × AA" and name no holder, so this one is drawn:
 * a plain open tray, no maker's. The two holders in Adafruit's library (770 and 830) are closed boxes with a switch,
 * and wider than the battery's symbol has room for (tools/models/sources.json, `rejected`).
 */
export const PACK = {
  pitch: drawn(15, 'from one cell’s middle to the next, across and up'),
  wall: drawn(1.5, 'the holder’s floor and end walls, thick'),
  spring: drawn(1.5, 'room for the spring at each cell’s flat end'),
  springAcross: drawn(7, 'each spring, across'),
  strip: drawn(0.4, 'the metal strips, thick'),
  stripWide: drawn(6, 'the metal strips, wide'),
  tabLong: drawn(4, 'each terminal, out past the end wall'),
  tabWide: drawn(3, 'each terminal, wide'),
} as const satisfies Record<string, Size>;

/**
 * What's in a cell. Energizer's own cutaway of an alkaline cell ("Alkaline Cylindrical Cross Section",
 * data.energizer.com/pdfs/alkaline_xsection.pdf) labels its can, cathode, separator, anode, current collector, seal
 * and its two covers; its alkaline handbook (alkaline_appman.pdf) says what they're made of. Neither prints a size
 * for any of them, and the cutaway calls itself "a general representation", so every size here is drawn, to fit
 * inside the printed cell.
 */
export const CELL_INSIDE = {
  canWall: drawn(0.3, 'the can’s steel, thick'),
  cathodeHole: drawn(8.8, 'the cathode’s ring, across its hole'),
  anode: drawn(8.2, 'the anode, across: the gap round it is where the separator is'),
  fromShoulder: drawn(2, 'where the cathode and anode start, in from the shoulder at the + end'),
  fromFlat: drawn(4.5, 'where they stop, in from the flat end: room for the seal'),
  collector: drawn(1.4, 'the current collector, across'),
  collectorLong: drawn(32, 'the current collector, long, in from the flat end'),
  collectorHead: drawn(4, 'its head, under the flat end’s cover, across'),
  collectorHeadThick: drawn(0.7, 'that head, thick'),
  cover: drawn(0.3, 'the flat end’s cover, thick: the head is under it'),
} as const satisfies Record<string, Size>;
