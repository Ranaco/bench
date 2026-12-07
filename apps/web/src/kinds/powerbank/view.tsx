import { USB_C } from '@bench/engine';
import { amps, volts, type KindView } from '../view';
import { PlugControls } from '../usb/controls';
import { PowerBankSymbol } from './symbol';

export const powerbankView: KindView = {
  Controls: PlugControls,
  // On or off: whether its port has switched VBUS on (its reading's `closed`). Off, why: nothing on CC, or CC pulled too
  // far down, under what 5.1 kΩ would hold it at (engine: parts/usb-c.ts, raBelow).
  state: (reading, _part, pin) => {
    if (reading.closed) return 'Giving 5 V: what it’s plugged into pulls its CC down through 5.1 kΩ, asking for power.';
    const asks = `a USB-C board asks by putting ${String(USB_C.rdOhms / 1000)} kΩ from CC to GND`;
    if (pin('cc') - pin('gnd') < USB_C.raBelow) {
      return `Off: its CC is pulled almost straight to GND, under ${String(USB_C.raBelow)} V. A USB-C port reads that as a cable’s own mark (about 1 kΩ), not a board asking for power: ${asks}.`;
    }
    return `Off: nothing pulls its CC down to ask for power (${asks}).`;
  },
  rows: (_part, reading, pin) => [
    ['Current out of VBUS', amps(reading.amps)],
    ['VBUS', volts(pin('vbus') - pin('gnd'))],
    ['CC', volts(pin('cc') - pin('gnd'))],
  ],
  Symbol: PowerBankSymbol,
  label: (part) => [part.label, '5 V'],
};
