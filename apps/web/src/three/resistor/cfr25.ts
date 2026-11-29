import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * A ¼ W carbon film resistor in 3D: Yageo's CFR-25, from its "Carbon Film Resistors, General Purpose, CFR Series"
 * specification (27 September 2023, V.2; docs/3d-sizes.md). The outside is KiCad's model of the same size of resistor
 * (R_Axial_DIN0207, 6.3 × 2.5 mm), reused: a test checks it against the ranges printed here.
 *
 * Built along x: pin 1 at the origin, pin 2 a hole spacing to its right, the body lying on the board between them.
 */
export const CFR25 = {
  bodyLong: printed(6.3, 'body, long (L: 6.3 ± 0.5)'),
  bodyAcross: printed(2.4, 'body, across (D: 2.4 ± 0.2)'),
  lead: printed(0.55, 'each lead, across (d: 0.55 ± 0.05)'),
  leadLong: printed(28, 'each lead, long, as the resistor comes (H: 28 ± 2)'),
} as const satisfies Record<string, Size>;

/** The least and most the datasheet allows, for what the reused outside has to fit. */
export const CFR25_RANGES = {
  bodyLong: [5.8, 6.8],
  bodyAcross: [2.2, 2.6],
  lead: [0.5, 0.6],
} as const satisfies Record<string, readonly [number, number]>;

/**
 * How it's fitted, which no datasheet prints: KiCad's model has its leads bent down four 2.54 mm steps apart and cut
 * 3 mm below the board.
 */
export const FITTED = {
  pitch: drawn(10.16, 'between the two holes its leads go down: KiCad’s, four steps of 2.54'),
  below: drawn(3, 'each lead, below the board: KiCad’s, cut short'),
} as const satisfies Record<string, Size>;

/**
 * KiCad's body, measured off its model: two full-width ends with a slightly narrower waist between them, lying with
 * its axis half its width above the board.
 */
export const BODY = {
  axis: scaled(1.25, 'the body’s axis, above the board'),
  end: scaled(1.25, 'each end, radius'),
  waist: scaled(1.125, 'the waist, radius'),
  leftEnd: scaled(2.555, 'where the left end’s full width starts, from pin 1'),
  waistStart: scaled(3.505, 'where the waist starts'),
  waistEnd: scaled(6.655, 'where the waist ends'),
  rightEnd: scaled(7.605, 'where the right end’s full width stops'),
  lead: scaled(0.6, 'each lead, across'),
} as const satisfies Record<string, Size>;

/**
 * The colour bands. The code is IEC 60062's; where the bands go and how wide they are is on no datasheet. Drawn as
 * resistors are painted: the first band on one end, the next two on the waist, and the last, how close the value is,
 * set apart on the other end.
 */
export const BANDS = {
  wide: drawn(0.6, 'each band, wide'),
  proud: drawn(0.02, 'how far the paint stands off the body: thick enough to draw'),
  first: drawn(3.03, 'first band, its middle from pin 1'),
  second: drawn(4.13, 'second band'),
  third: drawn(5.23, 'third band'),
  last: drawn(7.13, 'last band, set apart'),
} as const satisfies Record<string, Size>;

/**
 * What the lacquer covers, as a carbon film resistor's sheet describes it (pieces.ts): a ceramic rod, a film of carbon
 * on it with a groove cut round and round, and a metal cap on each end that a lead is welded to. No sheet prints a
 * size for any of it, so every size is drawn, to fit inside KiCad's body.
 */
export const INSIDE = {
  rod: drawn(1.6, 'the ceramic rod, across'),
  film: drawn(0.04, 'the carbon film, thick: far thinner in the real thing, drawn to be seen'),
  groove: drawn(0.2, 'the groove cut through the film, wide'),
  cap: drawn(2.1, 'each end cap, across'),
  capLong: drawn(0.9, 'each end cap, long'),
  capEnd: drawn(0.15, 'each end cap’s closed end, thick'),
  capFrom: drawn(2.3, 'where the left cap starts, from pin 1: the right one mirrors it'),
} as const satisfies Record<string, Size>;

/**
 * How many times the groove goes round. On a real resistor that depends on its value: a tighter spiral makes a longer,
 * narrower path, and so a higher resistance (eepower.com's resistor guide, "Carbon film resistor"; read from search
 * results, 2026-11-28). Here every value
 * is drawn with the same number: a drawing of the idea, not of any one value.
 */
export const GROOVE_TURNS = 6;
