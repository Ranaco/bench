import { USB_VBUS } from '@bench/engine';
import { amps, volts, type KindView } from '../view';
import { UsbCBreakoutSymbol } from './symbol';

/** What a USB-C socket's Inspector says when its VBUS is over what USB allows. */
export const vbusOverWarning = () =>
  `VBUS is over the ${String(USB_VBUS.max)} V most USB allows. This board passes VBUS straight on, to parts made for USB's 5 V: give it 5 V (a power bank, or a regulator after a bigger battery).`;

export const usbcbreakoutView: KindView = {
  overWarning: vbusOverWarning,
  // Each from its own GND pin: what a meter's black lead on GND reads, with or without a ground on the board.
  rows: (_part, reading, pin) => [
    ['VBUS', volts(pin('vbus') - pin('gnd'))],
    ['CC1', volts(pin('cc1') - pin('gnd'))],
    ['CC2', volts(pin('cc2') - pin('gnd'))],
    ['Down its two 5.1 kΩ to GND', amps(reading.amps)],
  ],
  Symbol: UsbCBreakoutSymbol,
  label: (part) => [part.label],
};
