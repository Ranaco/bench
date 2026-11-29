import type { PieceInfo } from '../core/model';

/**
 * The USB supply's pieces: the plug, the moulding behind it, the cable and its two power wires, then what's inside,
 * which shows through x-ray or taken apart.
 */
export const USB_PIECES = ['plug', 'overmould', 'cable', 'plusWire', 'minusWire', 'contacts', 'conductors'] as const;
export type UsbPiece = (typeof USB_PIECES)[number];

const SPEC = 'the Micro-USB Cables and Connectors Specification, revision 1.01';

export const USB_INFO: Readonly<Record<UsbPiece, PieceInfo>> = {
  plug: {
    name: 'Plug',
    does: 'The metal end that goes into a socket: a Micro-B, the kind an ESP32 board takes. Five contacts inside it; two of them are the 5 V supply and its ground. Here it isn’t plugged into anything: Bench wires the supply up by the two power wires at the cable’s other end.',
    source: `${SPEC}: the shell 6.85 mm wide and 1.8 mm high (figure 4-7), standing 5.4 mm clear of the moulding, the least it may (figure 4-8). Its finish is a stand-in. The contacts inside are drawn as a piece of their own: look through it with x-ray.`,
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
  contacts: {
    name: 'Contacts',
    does: 'Five thin metal fingers inside the plug, which touch five more in the socket. In order: 5 V, the two data lines, one that says what kind of device it is, and ground. Only the two outer ones, 5 V and ground, do anything for Bench.',
    source: `${SPEC} numbers them 1 VBUS, 2 D−, 3 D+, 4 ID and 5 GND. Their shape, size, spacing and where they sit in the shell aren’t taken from its drawings: drawn, gold-coloured, with contact 1 on the red wire’s side.`,
  },
  conductors: {
    name: 'Copper inside',
    does: 'The copper in the two power wires, from each bared end through the cable and the moulding to its contact in the plug: red to 5 V, black to ground. This thin copper is what makes the cable resist a little.',
    source: 'Bench’s USB cable has 28 AWG power wires: 0.32 mm of copper across, which is that gauge’s size (ASTM B258). Their path inside the moulding is drawn. A real cable has two data wires as well, which Bench’s supply leaves out.',
  },
};
