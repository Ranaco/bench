import { USB_VBUS, UsbCReceptacle } from '@bench/engine';
import { defineKind } from '../kind';

/**
 * A USB-C socket, power only (GCT's USB4125, six pins: KiCad's footprint for it, layout/footprints.ts): its two VBUS
 * pins, its two GND pins, and CC1 and CC2. Soldered to a PCB, a USB-C power bank's cable plugs into it. The bank gives
 * 5 V only once the board pulls CC down through 5.1 kΩ (engine: parts/usb-c.ts). Its pins are in the order they are on
 * the socket (layout/footprints.ts USBC_PADS): the same either way from the middle, as a plug goes in either way up.
 */
export const USBC_PINS = [
  { id: 'gnd', x: -60, y: -60, name: 'GND', pad: 'A12' },
  { id: 'vbus', x: -60, y: -40, name: 'VBUS', pad: 'A9' },
  { id: 'cc2', x: -60, y: -20, name: 'CC2', pad: 'B5' },
  { id: 'cc1', x: -60, y: 0, name: 'CC1', pad: 'A5' },
  { id: 'vbus2', x: -60, y: 20, name: 'VBUS', pad: 'B9' },
  { id: 'gnd2', x: -60, y: 40, name: 'GND', pad: 'B12' },
] as const;

/** Its symbol's box: the pins come in from the left, each on the board's grid (so its middle is a little below theirs). */
export const USBC_BODY = { left: -40, right: 40, top: -76, bottom: 56 } as const;

export const usbc = defineKind<UsbCReceptacle>({
  kind: 'usbc',
  name: 'USB-C socket',
  tile: 'USB-C socket',
  blurb: 'Takes a USB-C cable’s power: 5 V once CC is pulled down',
  group: 'power',
  aliases: ['usb', 'usb-c', 'type-c', 'typec', 'socket', 'port', 'connector', 'receptacle', 'charger', 'power in'],
  pins: USBC_PINS.map((pin) => ({ id: pin.id, x: pin.x, y: pin.y, name: `${pin.name} (${pin.pad})` })),
  box: { x: USBC_BODY.left, y: USBC_BODY.top, width: USBC_BODY.right - USBC_BODY.left, height: USBC_BODY.bottom - USBC_BODY.top },
  defaults: {},
  // Wiring, with no code of its own: a socket's pins and the plug's joins between them.
  modules: [],
  create: (label, nodes) => new UsbCReceptacle(label, nodes.vbus, nodes.vbus2, nodes.gnd, nodes.gnd2, nodes.cc1, nodes.cc2),
  // Given more on VBUS than USB allows: over.
  read: ({ c, part }) => ({ over: c.across(part.vbus, part.gnd) > USB_VBUS.max }),
});
