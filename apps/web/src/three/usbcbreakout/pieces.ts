import type { PieceInfo } from '../core/model';

/** The breakout's pieces: its board, its socket (the tongue and contacts inside it), its two resistors, its header. */
export const BREAKOUT_PIECES = ['board', 'socket', 'tongue', 'contacts', 'resistors', 'header', 'pins'] as const;
export type BreakoutPiece = (typeof BREAKOUT_PIECES)[number];

const FILE = 'SparkFun’s board file for its USB-C Breakout (BOB-15100, USB-C-Breakout.brd)';

export const BREAKOUT_INFO: Readonly<Record<BreakoutPiece, PieceInfo>> = {
  board: {
    name: 'Board',
    does: 'A small circuit board that joins the socket’s contacts to the row of pins: both VBUS contacts to the VBUS pin, both GND contacts to the GND pin, CC1 and CC2 each to its own pin. Its two big holes are for screws.',
    source: `${FILE}: 21.59 × 12.7 mm, its holes 3.3 mm across. How thick it is isn’t given: drawn 1.6. Red, as SparkFun’s boards are: a stand-in colour.`,
  },
  socket: {
    name: 'USB-C socket',
    does: 'Where the cable plugs in, either way up. Its mouth reaches a little past the board’s edge, so a plug goes all the way in.',
    source: `${FILE}: 8.64 mm across, its mouth 1.3 mm past the edge. 3.3 mm high: the product page’s 4.9 mm overall, less the board’s (drawn) 1.6. Its finish is a stand-in.`,
  },
  tongue: {
    name: 'Tongue',
    does: 'The plastic blade in the middle of the mouth. A plug fits round it either way up, and touches the contacts on both its faces.',
    source: 'Drawn: its size isn’t in the board file.',
  },
  contacts: {
    name: 'Contacts',
    does: 'Metal strips on both faces of the tongue: VBUS, GND, CC and USB data on each. A plug’s one CC wire meets CC1 one way up and CC2 the other, and this board has 5.1 kΩ on both, so it works either way.',
    source: 'Drawn, gold-coloured: where they lie on the tongue, and their size, aren’t in the board file.',
  },
  resistors: {
    name: '5.1 kΩ resistors',
    does: 'One from CC1 to GND, one from CC2 to GND (R4 and R1). They’re what tells a charger a board wants power: a USB-C charger gives no 5 V until it sees one on its CC wire.',
    source: `${FILE}: both 5.1k, both 0603 (1.6 × 0.8 mm), 16.5 mm apart. How high they stand is drawn.`,
  },
  header: {
    name: 'Header',
    does: 'The plastic strip holding the six pins in a row, 2.54 mm apart, so they go into a breadboard’s holes. SparkFun sells the board without it: you solder a strip on.',
    source: 'Its pins’ places are in the board file; the strip’s size is drawn, as a common one.',
  },
  pins: {
    name: 'Pins',
    does: 'Six pins, from pin 1: CC2, D+, D−, CC1, GND, VBUS. VBUS gives 5 V once a charger’s plugged in; GND is its return. CC1 and CC2 read about 0.42 V on whichever the plug’s CC meets. D+ and D− are USB data: Bench doesn’t simulate them.',
    source: `${FILE}: their order and the holes they’re in. 0.64 mm square, 0.025 in, as a breadboard takes (BusBoard’s sheets); how long they are is drawn.`,
  },
};
