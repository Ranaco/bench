import { drawn, type Size } from '../core/units';

/**
 * A USB-C power bank in 3D: no one maker's, so every size is drawn, a small one's by eye. It lies flat, its length
 * along x, its USB-C port in its +x end. The cable isn't a piece of it: Bench draws a power bank's cable as its three
 * wires (VBUS, GND, CC), from its port to the socket they're plugged into.
 */
export const POWER_BANK = {
  long: drawn(75, 'the case, long: a small 5,000 mAh power bank’s, by eye'),
  wide: drawn(38, 'the case, wide'),
  thick: drawn(22, 'the case, thick'),
  corner: drawn(8, 'the case’s corners, rounded'),
  portWide: drawn(8.94, 'its port, wide: as the USB-C socket on a board is'),
  portHigh: drawn(3.2, 'its port, high: as the USB-C socket on a board is'),
  pinsApart: drawn(2, 'from one of its cable’s wires to the next, where they leave the port'),
  cellAcross: drawn(18, 'its cell, across: an 18650 lithium-ion cell is 18 mm, as its name says'),
  cellLong: drawn(65, 'its cell, long: an 18650 is 65 mm, as its name says'),
  circuitLong: drawn(5, 'its circuit board, long'),
} as const satisfies Record<string, Size>;
