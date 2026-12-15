/** How every kind of part looks and reads, by its kind (see view.ts). */
import type { PartKind } from '../builder/board';
import { batteryView } from './battery/view';
import { buttonView } from './button/view';
import { capacitorView } from './capacitor/view';
import { diodeView } from './diode/view';
import { driverView } from './driver/view';
import { esp32View } from './esp32/view';
import { knobView } from './knob/view';
import { joystickView } from './joystick/view';
import { ledView } from './led/view';
import { motorView } from './motor/view';
import { powerbankView } from './powerbank/view';
import { resistorView } from './resistor/view';
import { servoView } from './servo/view';
import { axleView } from './axle/view';
import { switchView } from './switch/view';
import { transistorView } from './transistor/view';
import { usbcView } from './usbc/view';
import { usbcbreakoutView } from './usbcbreakout/view';
import { usbcplugView } from './usbcplug/view';
import { GroundSymbol, HoleSymbol, JunctionSymbol } from './simple-symbols';
import { amps, type KindView } from './view';

/** Wiring: its symbol says it all. */
const WIRING = { label: () => [] };

export const VIEWS: Readonly<Record<PartKind, KindView>> = {
  battery: batteryView,
  resistor: resistorView,
  led: ledView,
  switch: switchView,
  button: buttonView,
  knob: knobView,
  joystick: joystickView,
  capacitor: capacitorView,
  transistor: transistorView,
  diode: diodeView,
  motor: motorView,
  driver: driverView,
  esp32: esp32View,
  servo: servoView,
  axle: axleView,
  usbc: usbcView,
  usbcbreakout: usbcbreakoutView,
  usbcplug: usbcplugView,
  powerbank: powerbankView,
  ground: { ...WIRING, Symbol: GroundSymbol, rows: (_part, reading) => [['Current into ground', amps(reading.amps)]] },
  junction: { ...WIRING, Symbol: JunctionSymbol },
  hole: { ...WIRING, Symbol: HoleSymbol },
};
