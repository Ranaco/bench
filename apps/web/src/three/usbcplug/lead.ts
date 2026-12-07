import { drawn, type Size } from '../core/units';

/**
 * A USB-C plug lead's bare end in 3D: the sleeve where the cable splits into its two wires, the red (VBUS) and black
 * (GND) wires, and their tinned ends. No one maker's: every size is drawn, about a common pigtail's. Its cable and
 * plug are drawn with the cable (BoardScene, kinds/usb/cable.ts).
 *
 * Built lying on the table along x: the wires' ends towards −x, the cable out of the sleeve at +x; red at −z.
 */
export const LEAD = {
  sleeveLong: drawn(10, 'the heat-shrink sleeve over the split, long'),
  sleeveAcross: drawn(6, 'the sleeve, across'),
  wireAcross: drawn(1.6, 'each wire, insulation and all, across'),
  wireLong: drawn(20, 'each wire, out of the sleeve'),
  wiresApart: drawn(6, 'the two wires’ ends, apart'),
  bare: drawn(5, 'each wire’s tinned end, long'),
  core: drawn(0.8, 'each wire’s copper, across'),
} as const satisfies Record<string, Size>;
