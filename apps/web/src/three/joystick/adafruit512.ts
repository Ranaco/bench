import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * Adafruit's thumbstick breakout, product 512: the board Bench's thumbstick is. From its board file (Adafruit's
 * 2-axis-joystick-breakout-board-with-mounting-holes repository on GitHub, joystick.brd): its outline, its four
 * mounting holes, its header's five pins and their order, and where the stick and its two pots' pins sit. Adafruit
 * publish no drawing of the stick itself: its dome, its cap and its pots' housings are drawn, their sizes scaled off
 * the product photo in the same repository (assets/image.jpg) against the board's 38.1 mm, and so rough.
 *
 * Built as its footprint lies (layout/footprints.ts), about the middle of its row of pins: the row along x, Vcc at −x,
 * the board reaching away towards −z (as the board lies with its header towards you, the way it prints its labels),
 * y up. Adafruit sell it with no header: Bench's has a strip of pins soldered in, to go into a board, and stands on it.
 */
export const ADAFRUIT512 = {
  side: printed(38.1, 'the board, square (its outline in the board file)'),
  chamfer: printed(3.81, 'each corner, cut off at 45°'),
  mountHole: printed(3.2, 'its four mounting holes, across'),
  mountIn: printed(3.81, 'each mounting hole’s middle, in from both edges'),
  headerIn: printed(2.54, 'the row of pins, in from the board’s edge'),
  pitch: printed(2.54, 'from one header pin to the next'),
  hole: printed(1.016, 'each header pin’s hole, across'),
  pad: printed(1.88, 'the copper ring round each header pin’s hole, across'),
  potPins: printed(10.16, 'each pot’s row of pins, out from the stick’s middle: X’s to the left, Y’s towards the header'),
  potPitch: printed(2.54, 'from one of a pot’s pins to the next'),
  frame: printed(15.24, 'the stick’s metal frame, across: between its mounting legs (±7.62 in the board file)'),
  frameDeep: printed(13.335, 'the frame, front to back: between its mounting legs (±6.67)'),
  dome: scaled(26, 'the black dome over the gimbal, across'),
  domeHigh: scaled(10, 'the dome, high above the frame'),
  cap: scaled(20, 'the grey cap you push, across'),
  capHigh: scaled(6, 'the cap, thick'),
  stem: scaled(6, 'the stem from the dome up to the cap, across'),
  stemHigh: scaled(5, 'the stem, from the dome’s top to the cap'),
  frameHigh: drawn(10, 'the frame and the pots’ housings, high above the board'),
  potWide: drawn(10, 'each pot’s housing, along its row of pins'),
  potDeep: drawn(4, 'each pot’s housing, thick'),
  tilt: drawn(25, 'how far the stick tilts each way, degrees: Bench’s estimate, half ADAFRUIT_512’s'),
  thick: drawn(1.6, 'the board, thick: not in the board file'),
  headerTall: drawn(2.5, 'the header’s plastic, tall'),
  pin: printed(0.64, 'each header pin, square: 0.025 in, what a breadboard takes (BusBoard’s sheets)'),
  below: drawn(6, 'how far each pin reaches below the plastic'),
  above: drawn(1.2, 'how far each pin stands above the board'),
} as const satisfies Record<string, Size>;

/** What the board prints by each header pin, from the edge it's nearest: Vcc first. */
export const STICK_ROW = ['Vcc', 'Xout', 'Yout', 'Sel', 'GND'] as const;

/** Bench's thumbstick pins, by id, in the header's order. */
export const STICK_PIN_IDS = ['vcc', 'xout', 'yout', 'sel', 'gnd'] as const;

/** The stick's middle, out from the row of pins towards the far edge, mm: the board's middle. */
export const STICK_OUT = ADAFRUIT512.side.mm / 2 - ADAFRUIT512.headerIn.mm;
