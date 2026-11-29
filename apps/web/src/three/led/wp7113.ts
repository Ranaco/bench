import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * Kingbright's WP7113ID in 3D: a 5 mm ("T-1 3/4") red LED, from the package drawing in its datasheet (spec DSAF0012,
 * V.14A, 8 January 2026; docs/3d-sizes.md). The outside is KiCad's model of a 5 mm LED (LED_D5.0mm), reused: a test
 * checks it against the ranges printed here.
 *
 * Built standing up: pin 1, the cathode, at the origin, the anode one lead spacing along +x, the dome pointing up.
 * The drawing's end view has the flat on the rim on the same side as the lead it marks "Cathode", as KiCad's has.
 */
export const WP7113 = {
  lens: printed(5, 'lens, across (ø5 ± 0.25)'),
  rim: printed(5.9, 'rim round the base, across (ø5.9 ± 0.25)'),
  rimThick: printed(1, 'rim, thick (1 ± 0.25)'),
  tall: printed(8.6, 'tip of the dome to the back of the rim (8.6 ± 0.25)'),
  spacing: printed(2.54, 'from one lead to the other, where they leave the lens (2.54 ± 0.25)'),
  lead: printed(0.5, 'each lead, square (0.5 +0.25/−0.1)'),
  leadLong: printed(27, 'the longer lead, from the rim (27 at least)'),
  cathodeShorter: printed(1.5, 'how much shorter the cathode’s lead is (1.5 ± 1)'),
} as const satisfies Record<string, Size>;

/** The least and most the datasheet allows, for what the reused outside has to fit. */
export const WP7113_RANGES = {
  lens: [4.75, 5.25],
  rim: [5.65, 6.15],
  rimThick: [0.75, 1.25],
  tall: [8.35, 8.85],
  spacing: [2.29, 2.79],
  lead: [0.4, 0.75],
} as const satisfies Record<string, readonly [number, number]>;

/**
 * How it's fitted, which the datasheet doesn't print: KiCad's model stands the rim 3 mm off the board, on leads cut
 * to the same length 2.5 mm below it.
 */
export const FITTED = {
  standoff: drawn(3, 'the back of the rim, above the board: KiCad’s'),
  below: drawn(2.5, 'each lead, below the board: KiCad’s, cut short'),
} as const satisfies Record<string, Size>;

/** KiCad's model, measured: what the datasheet's ranges are checked against, and where the light is drawn. */
export const KICAD = {
  lens: scaled(4.9, 'lens, across'),
  rim: scaled(5.8, 'rim, across'),
  lead: scaled(0.4, 'each lead, square'),
} as const satisfies Record<string, Size>;

/**
 * The light, which is no part of the LED: the lens drawn once more, this many times its size, adding its colour to
 * whatever's behind it. Drawn: bigger only so that it's in front of the lens.
 */
export const LIGHT_BIGGER = 1.04;

/** The colour it lights up: the one the 2D board lights its symbol with (`--led` in styles.css). */
export const LED_LIGHT = '#ff3b30';

/**
 * What's sealed in the lens. The two leads carry on up inside it as the "lead frame": one widens into the anvil, with
 * a small cup in its top that the chip sits in, and the other, the post, stops beside it, with a hair-thin wire from
 * the top of the chip across to it. The anvil is usually the cathode's lead, which is how it's drawn (Wikipedia,
 * "Light-emitting diode", its drawing of a 5 mm LED's parts: anvil, post, reflective cavity, semiconductor die, wire
 * bond; read from search results, 2026-11-28), though some LEDs are made the other way round and Kingbright doesn't
 * say for this one: its drawing shows only the outside. So every size here is drawn, to fit inside the lens.
 */
export const INSIDE = {
  frame: drawn(0.4, 'the lead frame, thick: the leads’ own thickness'),
  stemTop: drawn(5.4, 'where the anvil starts to widen, above the board'),
  headUnder: drawn(6.2, 'the underside of the anvil’s head at its inner end, above the board'),
  anvilTop: drawn(7, 'the anvil’s top, above the board'),
  anvilFrom: drawn(-0.35, 'the anvil’s head, its outer edge, from pin 1'),
  anvilTo: drawn(2, 'the anvil’s head, its inner edge, from pin 1'),
  postFrom: drawn(2.2, 'the post’s head, its inner edge, from pin 1'),
  postTop: drawn(6.8, 'the post’s top, above the board'),
  cup: drawn(1.4, 'the cup, across its rim'),
  cupWall: drawn(0.1, 'the cup’s rim, thick'),
  cupFloor: drawn(0.6, 'the cup’s floor, across'),
  cupHigh: drawn(0.45, 'the cup’s wall, high'),
  die: drawn(0.3, 'the chip, across each way'),
  dieHigh: drawn(0.2, 'the chip, high'),
  wire: drawn(0.05, 'the bond wire, thick: finer in the real thing, drawn to be seen'),
  wireOver: drawn(0.6, 'how high the wire arcs above the chip’s top'),
} as const satisfies Record<string, Size>;
