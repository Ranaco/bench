import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * FAULHABER 1516 … SR, from its datasheet's drawing of the 1516 T … SR ("DC-Micromotors, Precious Metal
 * Commutation, Series 1516 ... SR", edition 2026 Jul. 28; docs/3d-sizes.md). The drawing prints the outside. What
 * it leaves out (how thick the terminals are, the end cap's size across) is drawn, and marked so.
 */
export const OUTSIDE = {
  housing: printed(15, 'housing, across (ø15 0/−0.052)'),
  length: printed(15.8, 'housing rear face to front mounting face (±0.2)'),
  step: printed(13, 'front step, across'),
  stepThick: printed(0.75, 'front step, thick'),
  pilot: printed(6, 'pilot boss, across (ø6 0/−0.05)'),
  pilotHigh: printed(1, 'pilot boss, high'),
  bearing: printed(3.5, 'bearing boss, across'),
  bearingEnd: printed(2.1, 'bearing boss, its end from the mounting face (±0.3)'),
  shaft: printed(1.5, 'shaft, across (ø1.5 −0.004/−0.009)'),
  shaftEnd: printed(8.1, 'shaft end from the mounting face (±0.3)'),
  cap: printed(1, 'rear end cap, beyond the housing'),
  capAcross: scaled(13.4, 'rear end cap, across: a little inside the housing, as drawn'),
  terminalWide: printed(2, 'each terminal, wide'),
  terminalEnd: printed(4.2, 'each terminal’s end from the housing’s rear face (±0.5)'),
  terminalsApart: printed(10.6, 'between the two terminals'),
  terminalThick: drawn(0.3, 'each terminal, thick: not on the drawing'),
} as const satisfies Record<string, Size>;
