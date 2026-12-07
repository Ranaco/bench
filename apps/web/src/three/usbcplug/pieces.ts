import type { PieceInfo } from '../core/model';

/** The plug lead's end: its sleeve, its red and black wires, their tinned ends, and the copper inside them. */
export const LEAD_PIECES = ['sleeve', 'red', 'black', 'ends', 'cores'] as const;
export type LeadPiece = (typeof LEAD_PIECES)[number];

const DRAWN = 'Drawn, about a common USB-C pigtail’s: no one maker’s. Its colours are stand-ins.';

export const LEAD_INFO: Readonly<Record<LeadPiece, PieceInfo>> = {
  sleeve: {
    name: 'Sleeve',
    does: 'Heat-shrink tube over where the cable splits into its two wires. The cable goes on to the USB-C plug; inside the plug, CC is pulled up to VBUS through 56 kΩ, so a USB-C board sees a supply there.',
    source: DRAWN,
  },
  red: {
    name: 'Red wire (VBUS)',
    does: 'Goes to the plug’s VBUS. Wire it to your supply’s +. Nothing in the lead turns what you give it into 5 V: a 9 V battery gives the board 9 V.',
    source: DRAWN,
  },
  black: {
    name: 'Black wire (GND)',
    does: 'Goes to the plug’s GND. Wire it to your supply’s −.',
    source: DRAWN,
  },
  ends: {
    name: 'Tinned ends',
    does: 'The bare copper at each wire’s end, coated in solder so it doesn’t fray: what goes into a screw terminal, a breadboard or a battery clip.',
    source: DRAWN,
  },
  cores: {
    name: 'Copper',
    does: 'The copper inside each wire, under its insulation: what carries the current.',
    source: DRAWN,
  },
};
