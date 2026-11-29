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

/**
 * What's inside it. How it's laid out is FAULHABER's own account of its DC motors (faulhaber.com, "Brushed DC Motors
 * with innovative winding technology"): the rotor is ironless, "a self-supporting, skew-wound copper coil", and it
 * turns round a cylindrical permanent magnet that sits inside it and stays still. The series' name gives how the
 * current reaches the coil: precious metal commutation. No size of any of it is printed, so every one here is
 * drawn, to fit inside the printed housing.
 */
export const INSIDE = {
  wall: drawn(0.8, 'the housing’s wall, thick'),
  magnet: drawn(9.6, 'the magnet, across'),
  magnetLong: drawn(9.5, 'the magnet, long'),
  magnetBore: drawn(3, 'the hole through the magnet that the shaft runs in'),
  coil: drawn(12.4, 'the coil, across its outside'),
  coilWall: drawn(0.7, 'the coil’s wall, thick'),
  coilLong: drawn(10.5, 'the coil, long'),
  plate: drawn(0.6, 'the plate that joins the coil to the shaft, thick'),
  plateFrom: drawn(2.2, 'that plate, from the housing’s rear face'),
  commutator: drawn(2.4, 'the commutator, across'),
  commutatorLong: drawn(1.6, 'the commutator, long'),
  brush: drawn(0.25, 'each brush, thick'),
  brushWide: drawn(1.2, 'each brush, wide'),
  brushFrom: drawn(1.4, 'the brushes, from the housing’s rear face'),
  shaftFrom: drawn(0.6, 'the shaft’s inner end, from the housing’s rear face'),
} as const satisfies Record<string, Size>;
