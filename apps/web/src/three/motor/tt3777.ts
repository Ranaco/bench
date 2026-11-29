import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * The TT gear motor in 3D: Adafruit's product 3777, from its page and the drawing on it (docs/3d-sizes.md). The
 * outside is Adafruit's own model of it (Adafruit CAD Parts, "3777 TT Motor"), reused: the maker's own shape, so
 * there's no better one to check it against. A test compares it with the three sizes the drawing prints.
 *
 * It lies on its narrow side, as it's fitted to a robot's chassis: its output shaft level, across it.
 */
export const TT3777 = {
  long: printed(70, 'long, overall (the drawing: 70.00)'),
  high: printed(22.44, 'high (the drawing: 22.44)'),
  acrossShaft: printed(36.6, 'across the output shaft, end to end (the drawing: 8.70 + 18.60 + 9.30)'),
  thick: printed(18.6, 'the gearbox, thick (the drawing: 18.60)'),
} as const satisfies Record<string, Size>;

/** Adafruit's model, measured: a little longer than its drawing prints. */
export const MODEL = {
  long: scaled(70.6, 'long, overall'),
  terminalsApart: scaled(10, 'from one terminal’s middle to the other’s'),
} as const satisfies Record<string, Size>;

/** Which terminal is which isn't marked on a TT motor: Bench calls the upper one +. */
export const TERMINAL = {
  wide: drawn(2, 'each terminal, wide: where a wire is soldered to it'),
} as const satisfies Record<string, Size>;

/**
 * The gears. Adafruit's page prints one thing about them: "Gear Ratio: 1:48". How many gears there are, how big they
 * are and how many teeth each has isn't published, so this train is drawn: three steps, of 3, 4 and 4, which multiply
 * to the printed 48. The motor's small gear turns a crown gear, whose teeth stand up from its face so that it can be
 * turned from the side (the motor lies along the gearbox, and the output shaft goes across it); two more pairs of
 * gears slow it further. So every gear here turns at the right speed for a 1:48 gearbox, though none is a real TT
 * gear's size.
 */
export const TEETH = { motor: 8, crown: 24, small: 10, big: 40 } as const;

export const GEARS = {
  module: drawn(0.45, 'the spur gears’ module: a 40-tooth gear is 18 mm across its pitch circle'),
  crownModule: drawn(0.5, 'the crown gear’s and the motor gear’s module'),
  thick: drawn(1.5, 'each big gear, thick'),
  crownDisc: drawn(0.8, 'the crown gear’s disc, thick'),
  crownTooth: drawn(1, 'the crown gear’s teeth, standing up from its face'),
  motorGearLong: drawn(3, 'the motor’s gear, long'),
  pin: drawn(1.5, 'the two pins the middle gears turn on, across'),
  pinLong: drawn(14, 'those pins, long'),
} as const satisfies Record<string, Size>;

/**
 * What's in the motor's can. Nothing on Adafruit's page says, so this is an illustration of how a small brushed motor
 * like it is built: two curved magnets fixed inside the can, and between them a rotor of three wound poles on the
 * shaft, with a commutator at the back end, under the end cap. Every size is drawn, to fit inside Adafruit's can.
 */
export const MOTOR_INSIDE = {
  rotor: drawn(11.2, 'the rotor, across'),
  hub: drawn(4, 'the rotor’s middle, across'),
  clear: drawn(0.9, 'the rotor and magnets, in from each end of the can'),
  magnetOuter: drawn(18, 'the magnets, across their outsides'),
  magnetThick: drawn(1.8, 'each magnet, thick'),
  commutator: drawn(3.8, 'the commutator, across'),
  commutatorLong: drawn(2.4, 'the commutator, long'),
} as const satisfies Record<string, Size>;
