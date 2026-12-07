import { vbusOverWarning } from '../usbcbreakout/view';
import { amps, volts, type KindView } from '../view';
import { UsbCSymbol } from './symbol';

export const usbcView: KindView = {
  overWarning: vbusOverWarning,
  // Each from its own GND pin: what a meter's black lead on GND reads, with or without a ground on the board.
  rows: (_part, reading, pin) => [
    ['VBUS', volts(pin('vbus') - pin('gnd'))],
    ['CC1', volts(pin('cc1') - pin('gnd'))],
    ['CC2', volts(pin('cc2') - pin('gnd'))],
    ['From one VBUS pin to the other', amps(Math.abs(reading.amps ?? 0))],
  ],
  Symbol: UsbCSymbol,
  label: (part) => [part.label],
};
