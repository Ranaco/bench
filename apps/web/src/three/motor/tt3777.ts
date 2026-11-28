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
