import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * The diode in 3D: Vishay's 1N4007 in its DO-41 (DO-204AL) case, from its datasheet (document 88503, 29-Apr-2020;
 * docs/3d-sizes.md). The outside is KiCad's model of a DO-41 diode (D_DO-41_SOD81), reused: a test checks it against
 * the ranges printed here. KiCad draws the body at the most the datasheet allows.
 *
 * Built along x: pin 1, the cathode, at the origin (the band is at its end of the body), the anode a hole spacing along.
 */
export const DO41 = {
  bodyLong: printed(5.2, 'body, long (5.2 at most, 4.1 at least)'),
  bodyAcross: printed(2.7, 'body, across (2.7 at most, 2.0 at least)'),
  lead: printed(0.86, 'each lead, across (0.86 at most, 0.71 at least)'),
  leadLong: printed(25.4, 'each lead, long, as the diode comes (25.4 at least)'),
} as const satisfies Record<string, Size>;

/** The least and most the datasheet allows, for what the reused outside has to fit. */
export const DO41_RANGES = {
  bodyLong: [4.1, 5.2],
  bodyAcross: [2.0, 2.7],
  lead: [0.71, 0.86],
} as const satisfies Record<string, readonly [number, number]>;

/** How it's fitted, and the band, which the datasheet doesn't dimension: KiCad's. */
export const FITTED = {
  pitch: drawn(10.16, 'between the two holes its leads go down: KiCad’s, four steps of 2.54'),
  below: drawn(2.5, 'each lead, below the board: KiCad’s, cut short'),
  band: drawn(1.3, 'the band, wide: KiCad’s'),
  bandProud: drawn(0.01, 'how far the band stands off the body, so that it’s drawn in front of it: KiCad’s'),
} as const satisfies Record<string, Size>;

/** KiCad's model, measured. */
export const KICAD = {
  lead: scaled(0.8, 'each lead, across'),
} as const satisfies Record<string, Size>;

/**
 * What the body is moulded round: one small square of silicon, the junction itself, held between the ends of the two
 * leads, each end spread into a flat head to meet it. Vishay's sheet draws only the outside, so this is an
 * illustration of how such a diode is put together, and every size is drawn, to fit inside the printed body.
 */
export const INSIDE = {
  die: drawn(1.2, 'the silicon, across each way'),
  dieThick: drawn(0.3, 'the silicon, thick: its two layers together'),
  head: drawn(1.8, 'each lead’s head, across'),
  headThick: drawn(0.3, 'each lead’s head, thick'),
} as const satisfies Record<string, Size>;
