import { drawn, printed, type Size } from '../core/units';

/**
 * Bench's USB supply in 3D: the end of a USB cable, with its two power wires bared to wire up. The plug is a Micro-B,
 * from the "Universal Serial Bus Micro-USB Cables and Connectors Specification", revision 1.01 (docs/3d-sizes.md): it
 * prints the plug's metal shell, the least its tip must stand clear of the moulding behind it, and the most that
 * moulding may be. Each is drawn at exactly that limit.
 *
 * Adafruit's model of a Micro-B cable (CAD Parts 592) is one solid 10.8 mm wide where the specification allows 10.6 at
 * most, so it isn't reused (tools/models/sources.json, `rejected`).
 *
 * It lies flat: its length along z, the plug's tip towards +z, the two wires out of the cable's cut end towards −z.
 */
export const MICRO_B = {
  shellWide: printed(6.85, 'the plug’s metal shell, wide (figure 4-7)'),
  shellHigh: printed(1.8, 'the plug’s metal shell, high (figure 4-7)'),
  tip: printed(5.4, 'the shell, clear of the moulding behind it (figure 4-8: 5.4 at least; drawn at its least)'),
  mouldWide: printed(10.6, 'the moulding, wide (figure 4-5: 10.6 at most; drawn at its most)'),
  mouldHigh: printed(8.5, 'the moulding, thick (figure 4-5: 8.5 at most; drawn at its most)'),
} as const satisfies Record<string, Size>;

/** What the specification doesn't dimension, or Bench doesn't take from it: all drawn. */
export const CABLE = {
  mouldLong: drawn(18, 'the moulding, long'),
  across: drawn(3.6, 'the cable, across'),
  long: drawn(10, 'how much of the cable is drawn: Bench’s is a metre'),
  wire: drawn(1, 'each power wire, across its insulation: Bench’s are 28 AWG'),
  wireLong: drawn(7, 'each power wire, bared out of the cable’s cut end'),
  wiresApart: drawn(2.4, 'from one power wire to the other'),
} as const satisfies Record<string, Size>;

/** The two power wires' colours: the USB 2.0 specification's, table 6-1 (VBUS red, ground black). Paint, by eye. */
export const WIRE_PAINT = { plus: '#c8372d', minus: '#2b2b2e' } as const;

/**
 * What's inside. A Micro-B plug has five contacts, numbered 1 to 5: VBUS (the 5 V), D−, D+, ID and ground (the
 * Micro-USB specification's contact numbering). Bench's cable uses only the two power ones, so those are the two
 * that have a wire: a copper conductor from each bared end, through the cable and the moulding, to its contact.
 * The specification's drawings of the contacts aren't taken here: where they sit, their size and their spacing are
 * drawn, to fit inside the printed shell, and so is which side contact 1 is on (the red wire's).
 */
export const INSIDE = {
  contacts: 5,
  contactPitch: drawn(0.6, 'from one contact to the next: drawn, so that the outer two line up with the wires'),
  contactWide: drawn(0.35, 'each contact, wide'),
  contactThick: drawn(0.15, 'each contact, thick'),
  contactBack: drawn(3, 'how far each contact runs back into the moulding'),
  contactShort: drawn(0.6, 'how far each contact stops short of the plug’s tip'),
  contactBelow: drawn(0.3, 'the contacts, below the middle of the shell’s height'),
  conductorGauge: 28,
} as const;
