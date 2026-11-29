import { drawn, printed, type Size } from '../core/units';

/**
 * The slide switch in 3D: E-Switch's EG1218, from its drawing (P040040 rev C, 10/30/07; docs/3d-sizes.md). Nothing
 * reusable exists for it, so Bench builds it from the drawing's own numbers (general tolerance ±0.4 on one decimal,
 * ±0.25 on two).
 *
 * Three terminals in a row, the middle one common. The drawing shows the slider on terminal 1's side with common
 * joined to 1: slid towards a terminal, it joins common to that one.
 */
export const EG1218 = {
  long: printed(11.6, 'body, long'),
  wide: printed(4, 'body, wide'),
  high: printed(5.4, 'body, high'),
  slider: printed(2, 'slider, square'),
  sliderHigh: printed(2, 'slider, above the body'),
  travel: printed(2.5, 'travel'),
  pitch: printed(2.5, 'from one terminal to the next'),
  below: printed(4.7, 'terminals, below the body'),
  terminalWide: printed(0.6, 'each terminal, wide'),
  terminalThick: printed(0.5, 'each terminal, thick'),
} as const satisfies Record<string, Size>;

/** What the drawing doesn't dimension. */
export const SHAPE = {
  base: drawn(0.6, 'the base the terminals come through, thick'),
  slot: drawn(0.02, 'the slot the slider runs in, drawn as a dark strip on the top'),
  into: drawn(1, 'how far the slider and the terminals reach into the body'),
} as const satisfies Record<string, Size>;

/**
 * What's in the body. The drawing shows only a circuit: common joined to one side or the other. So this is an
 * illustration of how a slide switch does that: the slider reaches down inside and carries a strip of springy metal,
 * the bridge, which rests on the tops of two terminals at once, common and the side the slider is at. Every size is
 * drawn. The bridge is short enough to let go of one side before it reaches the other, as the drawing's "non
 * shorting" says.
 */
export const INSIDE = {
  bridge: drawn(3.1, 'the bridge, long: one terminal spacing and one terminal’s width'),
  bridgeWide: drawn(1.6, 'the bridge, wide'),
  bridgeThick: drawn(0.25, 'the bridge, thick'),
} as const satisfies Record<string, Size>;
