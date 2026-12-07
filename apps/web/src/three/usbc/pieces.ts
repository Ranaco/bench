import type { PieceInfo } from '../core/model';

/** The USB-C socket's pieces: its steel shell, the tongue in its mouth and its contacts, its six pins and its tabs. */
export const USBC_PIECES = ['shell', 'tongue', 'contacts', 'leads', 'tabs'] as const;
export type UsbCPiece = (typeof USBC_PIECES)[number];

const FOOTPRINT = 'KiCad’s footprint for GCT’s USB4125 (USB_C_Receptacle_GCT_USB4125-xx-x_6P_TopMnt_Horizontal)';

export const USBC_INFO: Readonly<Record<UsbCPiece, PieceInfo>> = {
  shell: {
    name: 'Shell',
    does: 'The steel case a USB-C plug slides into, from the front. It holds the plug and shields it; it isn’t one of the pins.',
    source: `${FOOTPRINT}: 8.94 mm across and 6.8 deep, its middle 3.08 mm in front of the pads. How tall it is isn’t in the footprint, and KiCad has no 3D model of this socket: drawn 3.2. Its finish is a stand-in.`,
  },
  tongue: {
    name: 'Tongue',
    does: 'The plastic blade in the middle of the mouth. A plug fits round it either way up, and touches the contacts on both its faces.',
    source: 'Drawn: its size isn’t in the footprint.',
  },
  contacts: {
    name: 'Contacts',
    does: 'Metal strips on both faces of the tongue, each joined to one of the pins: GND, VBUS and CC on one face, the same three on the other. A plug’s one CC wire meets the CC contact on whichever face it’s turned to: CC1 one way up, CC2 the other. That’s why a board puts 5.1 kΩ on both.',
    source: 'Drawn, gold-coloured: where they lie on the tongue, and their size, aren’t in the footprint.',
  },
  leads: {
    name: 'Pins',
    does: 'Six pins out of the back, each soldered flat onto its pad on the board’s surface, not through a hole: GND, VBUS, CC2, CC1, VBUS, GND, the same either way from the middle. The two VBUS pins are joined through a plug once it’s in, and so are the two GND pins.',
    source: `${FOOTPRINT}: the pads’ places (1.0 to 1.23 mm apart) and sizes (0.7 to 0.8 mm wide). How wide and thick the pins themselves are is drawn.`,
  },
  tabs: {
    name: 'Tabs',
    does: 'Four legs of the shell that go through slots in the board and are soldered there: they hold the socket down against a plug being pushed in and pulled out. They carry no current.',
    source: `${FOOTPRINT}: oval slots 0.6 × 1.2 mm, 8.64 mm apart across, at the back and 3.8 mm further forward.`,
  },
};
