import { USB_VBUS, UsbCBreakout } from '@bench/engine';
import { defineKind } from '../kind';

/**
 * A USB-C breakout: a small board with a USB-C socket, its pins out to a row of six header pins 0.1 in apart, so it
 * goes into a breadboard, a perfboard, a stripboard or a PCB's holes. It has the 5.1 kΩ on CC1 and on CC2 already, so a
 * power bank plugged into it gives 5 V on its VBUS pin whichever way up the plug goes (engine: parts/usb-c.ts).
 * SparkFun's USB-C Breakout (BOB-15100), from its board file: its header's pins, pin 1 first, are CC2, D+, D−, CC1,
 * GND, VBUS (layout/footprints.ts has where). Its symbol has them in that order along its bottom, its socket's mouth
 * at the top, as the board lies with its header towards you.
 */
export const BREAKOUT_PINS = [
  { id: 'cc2', x: -60, name: 'CC2', used: true },
  { id: 'dplus', x: -40, name: 'D+', used: false },
  { id: 'dminus', x: -20, name: 'D−', used: false },
  { id: 'cc1', x: 0, name: 'CC1', used: true },
  { id: 'gnd', x: 20, name: 'GND', used: true },
  { id: 'vbus', x: 40, name: 'VBUS', used: true },
] as const;

/** Where its pins come out, below its box. */
export const BREAKOUT_PIN_Y = 60;

/** Its symbol's box: the pins out of the bottom, the socket's mouth at the top. */
export const BREAKOUT_BODY = { left: -76, right: 56, top: -46, bottom: 40 } as const;

export const usbcbreakout = defineKind<UsbCBreakout>({
  kind: 'usbcbreakout',
  name: 'USB-C breakout',
  tile: 'USB-C breakout',
  blurb: 'A USB-C socket on pins for any board, 5.1 kΩ on CC built in: plug in, get 5 V',
  group: 'power',
  aliases: ['usb', 'usb-c', 'type-c', 'typec', 'breakout', 'module', 'power in', 'charger', '5v', 'sparkfun'],
  pins: BREAKOUT_PINS.map((pin) => ({ id: pin.id, x: pin.x, y: BREAKOUT_PIN_Y, name: pin.used ? pin.name : `${pin.name} (USB data: not simulated)` })),
  box: {
    x: BREAKOUT_BODY.left,
    y: BREAKOUT_BODY.top,
    width: BREAKOUT_BODY.right - BREAKOUT_BODY.left,
    height: BREAKOUT_BODY.bottom - BREAKOUT_BODY.top,
  },
  defaults: {},
  // Wiring, with no code of its own: two resistors and copper.
  modules: [],
  create: (label, nodes) => new UsbCBreakout(label, nodes.vbus, nodes.gnd, nodes.cc1, nodes.cc2),
  // Given more on VBUS than USB allows (a 9 V battery on a plug lead, say): over.
  read: ({ c, part }) => ({ over: c.across(part.vbus, part.gnd) > USB_VBUS.max }),
});
