import type { PieceInfo } from '../core/model';

/** The power bank's pieces: its case, its USB-C port, and inside, its cell and its circuit board. */
export const POWER_BANK_PIECES = ['case', 'port', 'cells', 'circuit'] as const;
export type PowerBankPiece = (typeof POWER_BANK_PIECES)[number];

export const POWER_BANK_INFO: Readonly<Record<PowerBankPiece, PieceInfo>> = {
  case: {
    name: 'Case',
    does: 'The plastic box round its cell and its circuit board.',
    source: 'Drawn: a small 5,000 mAh power bank, 75 × 38 × 22 mm, by eye. No one maker’s.',
  },
  port: {
    name: 'USB-C port',
    does: 'Where its cable plugs in. It pulls the cable’s CC wire up to 5 V through 56 kΩ, and watches it: only once something at the far end pulls CC down (5.1 kΩ to ground, on a board that wants power) for a tenth of a second does it switch its 5 V onto VBUS. Pull CC lower than that, with about 1 kΩ (a cable’s own mark) or a wire straight to ground, and it stays off. Pull the plug, or take the 5.1 kΩ away, and VBUS goes off. Bench draws its cable as its three wires.',
    source: 'Its pull-up, 56 kΩ, is the one a port giving default USB power uses (Chromium’s notes on USB-C); the threshold, 1.6 V, and the tenth of a second, from TI’s TUSB320 datasheet and the USB Type-C specification’s tCCDebounce (as Zephyr quotes it). Its size is drawn, as the board’s socket is.',
  },
  cells: {
    name: 'Cell',
    does: 'A lithium-ion cell: what holds its charge. It gives about 3.7 V; the circuit board turns that into USB’s 5 V.',
    source: 'Drawn as an 18650 cell, 18 mm across and 65 mm long, as the name says. Bench’s power bank gives a steady 5 V: it doesn’t run its cell down.',
  },
  circuit: {
    name: 'Circuit board',
    does: 'Steps the cell’s 3.7 V up to 5 V, and runs the USB-C port: watches CC, and switches VBUS on and off.',
    source: 'Drawn: a stand-in, by eye.',
  },
};
