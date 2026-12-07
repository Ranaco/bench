import { USB_VBUS, UsbCPlugLead } from '@bench/engine';
import { defineKind } from '../kind';

/**
 * A USB-C plug lead: a USB-C plug on a short cable that ends in two bare wires, red (VBUS) and black (GND), to wire any
 * supply to. Plugged into a USB-C socket (its Inspector), whatever's on its wires is what the board gets, and its CC is
 * pulled up through 56 kΩ as a plain cable's is, so a board's 5.1 kΩ sees it (engine: parts/usb-c.ts). Nothing in it
 * makes 5 V: a 9 V battery on it gives a USB board 9 V. Its pins are the power bank's (kinds/usb/plug.ts): its
 * bare wires' ends on the left, its plug on the right, where its cable leaves.
 */
export const usbcplug = defineKind<UsbCPlugLead>({
  kind: 'usbcplug',
  name: 'USB-C plug lead',
  tile: 'USB-C plug',
  blurb: 'A USB-C plug on red and black wires: wire a supply to it, plug it in',
  group: 'power',
  aliases: ['usb', 'usb-c', 'type-c', 'typec', 'plug', 'cable', 'lead', 'pigtail', 'connector', 'battery to usb'],
  pins: [
    { id: 'vbus', x: -60, y: -20, name: 'VBUS (red)' },
    { id: 'gnd', x: -60, y: 20, name: 'GND (black)' },
    { id: 'cc', x: 60, y: 0, name: 'Plug' },
  ],
  box: { x: -40, y: -32, width: 60, height: 64 },
  defaults: {},
  // Wiring, with no code of its own: copper and the plug's pull-up.
  modules: [],
  create: (label, nodes) => new UsbCPlugLead(label, nodes.vbus, nodes.gnd, nodes.cc),
  // Over what USB allows on VBUS: a board made for 5 V is being given more.
  read: ({ c, part }) => ({ over: c.across(part.vbus, part.gnd) > USB_VBUS.max }),
});
