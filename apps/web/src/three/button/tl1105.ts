import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * The push button in 3D: E-Switch's TL1105, a 6 mm tact switch, from its series datasheet (2.28.2018; docs/3d-sizes.md).
 * Its body, cover and cap are KiCad's model of a 6 mm tact switch 4.3 mm tall (SW_PUSH_6mm_H4.3mm), reused: a test
 * checks them against the sizes printed here. The TL1105 comes with taller caps too; this is the plain one, "(None) =
 * 4.3 mm". Its legs are Bench's own: KiCad's bow out to 7.17 mm across, above the board, and the datasheet prints
 * 7.90 ± 0.3, below it.
 *
 * It has four legs, and two contacts: the two legs 6.5 mm apart at each end are one piece of metal inside. Pressing
 * the cap joins one pair to the other.
 */
export const TL1105 = {
  body: printed(6, 'body, square'),
  bodyHigh: printed(3.6, 'body, above the board'),
  cap: printed(3.5, 'cap, across'),
  capTop: printed(4.3, 'the cap’s top, above the board (the plain one)'),
  legsBelow: printed(3.5, 'legs, below the board'),
  legWide: printed(0.7, 'each leg, wide'),
  legThick: printed(0.3, 'each leg, thick'),
  across: printed(6.5, 'from one leg of a pair to the other, at their feet (6.50 ± 0.2)'),
  bow: printed(7.9, 'across a pair of legs where they bow out widest (7.90 ± 0.3)'),
  bowBelow: scaled(1.8, 'how far below the board the legs are widest: the drawing’s “1.80 TYP.” beside the bow, read as that'),
  apart: printed(4.5, 'from one pair of legs to the other (the board layout)'),
  travel: printed(0.25, 'how far the cap goes down (0.25 +0.20/−0.10)'),
} as const satisfies Record<string, Size>;

/** What the drawing doesn't dimension of a leg. */
export const LEG = {
  up: drawn(1, 'how far up the body’s side a leg shows'),
  straight: drawn(2.6, 'how far below the board a leg is straight again, after its bow'),
} as const satisfies Record<string, Size>;

/**
 * What's in the body. The datasheet says only "dome contact technology" and, in its schematic, that the two legs of
 * a pair are joined; it draws nothing inside. So this is an illustration of how a switch like this works: each pair's
 * legs are one strip of metal through the body, a springy dome's rim rests on one strip, and the other strip has a
 * tongue out to a pad under the dome's middle. Pressing the cap pushes the middle of the dome down onto that pad.
 * Every size is drawn, to fit inside the body, and which pair is which is drawn too.
 */
export const INSIDE = {
  strip: drawn(0.3, 'each strip through the body, thick: the legs’ own thickness'),
  dome: drawn(3.6, 'the dome, across'),
  domeHigh: drawn(0.35, 'the dome’s middle, above its rim'),
  rest: drawn(1.6, 'the tab the dome’s rim rests on, long'),
  restWide: drawn(0.65, 'that tab, wide'),
  tongue: drawn(0.6, 'the tongue out to the middle contact, wide'),
  tongueUnder: drawn(0.2, 'how far the tongue passes under the dome’s rim, so they never touch'),
  pad: drawn(0.9, 'the middle contact, across'),
  stem: drawn(1.8, 'the cap’s stem, across'),
  stemClear: drawn(0.05, 'the gap between the stem and the dome, at rest'),
} as const satisfies Record<string, Size>;
