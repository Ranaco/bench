import type { PieceInfo } from '../core/model';

/** The USB supply's pieces: the plug, the moulding behind it, the cable, and its two power wires. */
export const USB_PIECES = ['plug', 'overmould', 'cable', 'plusWire', 'minusWire'] as const;
export type UsbPiece = (typeof USB_PIECES)[number];

const SPEC = 'the Micro-USB Cables and Connectors Specification, revision 1.01';

export const USB_INFO: Readonly<Record<UsbPiece, PieceInfo>> = {
  plug: {
    name: 'Plug',
    does: 'The metal end that goes into a socket: a Micro-B, the kind an ESP32 board takes. Five contacts inside it; two of them are the 5 V supply and its ground. Here it isn’t plugged into anything: Bench wires the supply up by the two power wires at the cable’s other end.',
    source: `${SPEC}: the shell 6.85 mm wide and 1.8 mm high (figure 4-7), standing 5.4 mm clear of the moulding, the least it may (figure 4-8). Its finish is a stand-in. The contacts inside aren’t drawn.`,
  },
  overmould: {
    name: 'Moulding',
    does: 'The plastic moulded round the back of the plug and the end of the cable: what you hold to push it in.',
    source: `${SPEC}, figure 4-5: 10.6 mm wide and 8.5 mm thick at most, and drawn at exactly that. How long it is isn’t taken from the specification: drawn.`,
  },
  cable: {
    name: 'Cable',
    does: 'A metre of it, in Bench: its two power wires are thin, so the cable itself resists a little, and the 5 V sags a little under a load.',
    source: 'Drawn: only its first centimetre, and its thickness by eye. Bench’s USB supply is a 1 m cable with 28 AWG power wires (its Spec sheet works out their resistance).',
  },
  plusWire: {
    name: 'Power wire +',
    does: 'The red wire: 5 V from the port. Current leaves the supply here.',
    source: 'Red for the supply is the USB 2.0 specification’s (table 6-1). Bared out of a cut cable so it can be wired: drawn.',
  },
  minusWire: {
    name: 'Power wire −',
    does: 'The black wire: ground, the current’s way back to the port.',
    source: 'Black for ground is the USB 2.0 specification’s (table 6-1). Drawn like the red one.',
  },
};
