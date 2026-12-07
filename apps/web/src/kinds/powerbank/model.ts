import { USB_C, UsbCSource } from '@bench/engine';
import { defineKind } from '../kind';

/** Below this, a power bank counts as giving nothing (as a battery does: battery/model.ts). */
const IDLE_AMPS = 1e-6;

/**
 * A USB-C power bank (or charger), with its cable: VBUS, GND and CC at the cable's end, plugged into a USB-C socket in
 * one go (its Inspector). It gives 5 V on VBUS only once whatever it's plugged into pulls its CC down through 5.1 kΩ,
 * as every USB-C port does (engine: parts/usb-c.ts, with the figures and where they're from).
 */
export const powerbank = defineKind<UsbCSource>({
  kind: 'powerbank',
  name: 'USB-C power bank',
  tile: 'Power bank',
  blurb: 'A battery with a USB-C cable: 5 V once the board asks for it',
  group: 'power',
  aliases: ['usb', 'usb-c', 'type-c', 'charger', 'power bank', 'battery', 'supply', '5v', 'cable'],
  // All three at its port, where its cable's wires are (its cable is drawn from there to the socket it's plugged into).
  pins: [
    { id: 'vbus', x: 100, y: -20, name: 'VBUS' },
    { id: 'cc', x: 100, y: 0, name: 'CC' },
    { id: 'gnd', x: 100, y: 20, name: 'GND' },
  ],
  // As long as its model is (three/powerbank), so that stands over it.
  box: { x: -80, y: -44, width: 160, height: 88 },
  defaults: {},
  modules: [],
  create: (label, nodes) => new UsbCSource(label, nodes.vbus, nodes.gnd, nodes.cc),
  supplies: ({ amps, failed }) => !failed && Math.abs(amps ?? 0) >= IDLE_AMPS,
  // Its port's VBUS switch: closed once it's seen a board ask for power, open till then.
  read: ({ part }) => ({ closed: part.attached }),
  // What it pushes is its 5 V times the current out along VBUS (while that's on) and out along CC (through its pull-up,
  // always). The board gets less: the rest is lost in the cable and in the pull-up, as heat (as a battery's is in its
  // own resistance).
  heat: ({ part }, { watts, amps, volts }) => {
    const ccAmps = (part.volts - (volts(part.cc) - volts(part.gnd))) / USB_C.rpOhms;
    const pushed = (part.attached ? part.volts * amps : 0) + part.volts * ccAmps;
    return { watts: watts + pushed, supplied: pushed };
  },
});
