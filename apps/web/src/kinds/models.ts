/** Every kind of part a board can hold, by its kind. */
import type { PartKind } from '../builder/board';
import { battery } from './battery/model';
import { button } from './button/model';
import { capacitor } from './capacitor/model';
import { diode } from './diode/model';
import { driver } from './driver/model';
import { esp32 } from './esp32/model';
import { ground } from './ground/model';
import { junction } from './junction/model';
import { hole } from './hole/model';
import type { KindModel } from './kind';
import { knob } from './knob/model';
import { joystick } from './joystick/model';
import { led } from './led/model';
import { motor } from './motor/model';
import { powerbank } from './powerbank/model';
import { resistor } from './resistor/model';
import { servo } from './servo/model';
import { axle } from './axle/model';
import { slideSwitch } from './switch/model';
import { transistor } from './transistor/model';
import { usbc } from './usbc/model';
import { usbcbreakout } from './usbcbreakout/model';
import { usbcplug } from './usbcplug/model';

export const KINDS: Readonly<Record<PartKind, KindModel>> = {
  battery,
  resistor,
  led,
  switch: slideSwitch,
  button,
  knob,
  joystick,
  capacitor,
  transistor,
  diode,
  motor,
  driver,
  esp32,
  servo,
  axle,
  usbc,
  usbcbreakout,
  usbcplug,
  powerbank,
  ground,
  junction,
  hole,
};
