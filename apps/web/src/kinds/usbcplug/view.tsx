import { USB_VBUS } from '@bench/engine';
import { PlugControls } from '../usb/controls';
import { volts, type KindView } from '../view';
import { UsbCPlugSymbol } from './symbol';

export const usbcplugView: KindView = {
  Controls: PlugControls,
  // What it puts on a board's VBUS is whatever's wired to it: said against what USB allows.
  overWarning: () =>
    `Over the ${String(USB_VBUS.max)} V most USB allows: what's wired to it reaches the board as it is. A board made for USB's 5 V needs 5 V; from a bigger battery that takes a regulator, which is what a power bank has inside.`,
  rows: (_part, _reading, pin) => [
    ['VBUS, red to black', volts(pin('vbus') - pin('gnd'))],
    ['CC', volts(pin('cc') - pin('gnd'))],
  ],
  Symbol: UsbCPlugSymbol,
  label: (part) => [part.label],
};
