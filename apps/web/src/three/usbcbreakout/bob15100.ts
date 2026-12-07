import { drawn, printed, type Size } from '../core/units';

/**
 * SparkFun's USB-C Breakout, BOB-15100: the board Bench's USB-C breakout is. From its board file (SparkFun's
 * USB-C-Breakout repository on GitHub, Hardware/USB-C-Breakout.brd, v10): its outline, its six header pins and their
 * order, where its socket and its two 5.1 kΩ resistors sit, and its two mounting holes. Its product page gives it as
 * 22.1 × 14 × 4.9 mm overall: 14 is the board's 12.7 and the 1.3 mm its socket's mouth reaches past the board's edge;
 * 4.9 is its height, socket and board. Neither gives the board's thickness, the socket's own height, or a header's
 * size: those are drawn. SparkFun sells it with no header: Bench's has a strip of pins soldered in, to go into a board.
 *
 * Built as its footprint lies (layout/footprints.ts), about the middle of its row of pins: the row along x, pin 1 (CC2)
 * at −x, the socket's mouth towards −z, y up. The header's plastic stands on the table (y = 0), as on a breadboard,
 * the board on it and the pins down into the breadboard.
 */
export const BOB15100 = {
  long: printed(21.59, 'the board, along its row of pins (its outline in the board file)'),
  wide: printed(12.7, 'the board, from the header’s edge to the socket’s'),
  pitch: printed(2.54, 'from one header pin to the next'),
  headerIn: printed(1.27, 'the row of pins, in from the board’s edge'),
  pad: printed(1.88, 'the copper ring round each pin’s hole, across (1.8796 in the board file)'),
  hole: printed(1.016, 'each pin’s hole, across'),
  mountHole: printed(3.302, 'its two mounting holes, across'),
  mountIn: printed(2.54, 'each mounting hole’s middle, in from the socket’s edge and from its end'),
  socketWide: printed(8.64, 'the socket, across: its outline in the board file (±4.32)'),
  socketLong: printed(7.82, 'the socket, back to front: its outline, 0.125 behind its pads to 7.695 in front of them'),
  socketOut: printed(1.345, 'how far the socket’s mouth reaches past the board’s edge (7.695 in front of its pads, 6.35 from the edge)'),
  resistorLong: printed(1.6, 'each resistor, long: an 0603, 0.06 in (the board file’s package for both)'),
  resistorWide: printed(0.8, 'each resistor, wide: an 0603, 0.03 in'),
  resistorsApart: printed(16.51, 'from one resistor to the other, along the board (R1 and R4)'),
  resistorsIn: printed(3.81, 'the resistors, in from the row of pins towards the socket'),
  overall: printed(4.9, 'the board and its socket, high (the product page)'),
  thick: drawn(1.6, 'the board, thick: not in the board file or on the page'),
  resistorHigh: drawn(0.45, 'each resistor, high'),
  wall: drawn(0.25, 'the socket’s steel, thick'),
  tongueWide: drawn(6.6, 'the tongue inside its mouth, wide'),
  tongueThick: drawn(0.7, 'the tongue, thick'),
  tongueShort: drawn(1.2, 'how far the tongue stops short of the mouth'),
  contactWide: drawn(0.25, 'each contact on the tongue, wide'),
  contactThick: drawn(0.05, 'each contact on the tongue, thick'),
  contactsApart: drawn(0.5, 'from one contact on the tongue to the next: twelve on each face'),
  headerTall: drawn(2.5, 'the header’s plastic, tall'),
  pin: printed(0.64, 'each header pin, square: 0.025 in, what a breadboard takes (BusBoard’s sheets)'),
  below: drawn(6, 'how far each pin reaches below the plastic'),
  above: drawn(1.2, 'how far each pin stands above the board'),
} as const satisfies Record<string, Size>;

/** The socket's height, its board's (drawn) taken from the page's overall. */
export const SOCKET_HIGH = BOB15100.overall.mm - BOB15100.thick.mm;

/** What the board prints by each header pin, pin 1 first (the board file's pins and labels). */
export const BOB_ROW = ['CC2', 'D+', 'D−', 'CC1', 'GND', 'VBUS'] as const;

/** Bench's breakout pins, by id, in the header's order. */
export const BOB_PINS = ['cc2', 'dplus', 'dminus', 'cc1', 'gnd', 'vbus'] as const;
