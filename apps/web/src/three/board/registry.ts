import type { PartKind, PlacedPart } from '../../builder/board';
import { supplyFor } from '../../kinds/battery/model';
import { capacitorSpec } from '../../kinds/capacitor/model';
import { turnOf } from '../../kinds/knob/model';
import { isFlipped, motorModelFor } from '../../kinds/motor/model';
import { SERVO_PIVOT } from '../../kinds/servo/model';
import { DRAWN_SLOWER } from '../../kinds/motor/shaft';
import { ledGlow } from '../../flow';
import { buildAaPack } from '../battery/buildAaPack';
import { buildButton, type Button3d } from '../button/buildButton';
import { BUTTON_INFO } from '../button/pieces';
import { buildE522 } from '../battery/buildE522';
import { AA_INFO, E522_INFO } from '../battery/pieces';
import { buildCapacitor } from '../capacitor/buildCapacitor';
import { CAP_INFO } from '../capacitor/pieces';
import { buildDiode } from '../diode/buildDiode';
import { DIODE_INFO } from '../diode/pieces';
import { buildCarrier } from '../driver/buildCarrier';
import { CARRIER_INFO } from '../driver/pieces';
import { CARRIER_PINS } from '../driver/pololu713';
import { buildDevKitC } from '../esp32/buildDevKitC';
import { BOARD_PINS } from '../esp32/devkitc';
import { DK_INFO } from '../esp32/pieces';
import { buildKnob, type KnobModel } from '../knob/buildKnob';
import { PIECES as KNOB_INFO } from '../knob/pieces';
import { buildLed, type Led3d } from '../led/buildLed';
import { LED_INFO } from '../led/pieces';
import { buildFaulhaber, type FaulhaberModel } from '../motor/buildFaulhaber';
import { buildTt, type TtModel } from '../motor/buildTt';
import { FAULHABER_INFO, TT_INFO } from '../motor/pieces';
import { buildResistor } from '../resistor/buildResistor';
import { RESISTOR_INFO } from '../resistor/pieces';
import { AXLE_INFO, buildAxle, type Axle3d } from '../axle/buildAxle';
import { buildServo, type Servo3d } from '../servo/buildServo';
import { SERVO_INFO } from '../servo/pieces';
import { buildSwitch, type Switch3d } from '../switch/buildSwitch';
import { SWITCH_INFO } from '../switch/pieces';
import { buildTransistor } from '../transistor/buildTransistor';
import { buildUsb } from '../usb/buildUsb';
import { USB_INFO } from '../usb/pieces';
import { buildUsbC } from '../usbc/buildUsbC';
import { USBC_INFO } from '../usbc/pieces';
import { buildBreakout } from '../usbcbreakout/buildBreakout';
import { BREAKOUT_INFO } from '../usbcbreakout/pieces';
import { buildStick, type Stick3d } from '../joystick/buildStick';
import { STICK_INFO } from '../joystick/pieces';
import { buildLead } from '../usbcplug/buildLead';
import { LEAD_INFO } from '../usbcplug/pieces';
import { buildPowerBank } from '../powerbank/buildPowerBank';
import { POWER_BANK_INFO } from '../powerbank/pieces';
import buttonUrl from '../shells/kicad/button-6mm.glb?url';
import diodeUrl from '../shells/kicad/diode-do41.glb?url';
import ledUrl from '../shells/kicad/led-5mm.glb?url';
import headerUrl from '../shells/kicad/pinheader-1x08.glb?url';
import resistorUrl from '../shells/kicad/resistor-axial.glb?url';
import ttUrl from '../shells/adafruit/motor-tt.glb?url';
import { loadedShell, loadShell } from '../shells/load';
import { Q_INFO } from '../transistor/pieces';
import type { Kind3d } from './kind3d';
import { MM_PER_UNIT } from './scale';

/** An axial part's leads' span, bent to a board's holes (kind3d.ts modelProps), mm; undefined, as it comes. */
const spanOf = (props: PlacedPart['props']): number | undefined => ('span' in props ? Number(props.span) : undefined);

/** A quarter turn about the board's up, either way: what most models need to lie along their symbol. */
const QUARTER = Math.PI / 2;
const yaw = (angle: number) => ({ euler: [0, angle, 0] as const });

/** The same pin ids on the board and on the model. */
const same = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, id]));

/** Bench's ESP32 pins, as pins on the DevKitC's two headers: `front1` is the first pin of the front row. */
const DEVKITC_PINS = Object.fromEntries(Object.entries(BOARD_PINS).map(([id, { row, index }]) => [id, `${row}${String(index + 1)}`]));

/** What each model was last set to by `update`, so an update that changes nothing says so (and nothing is redrawn). */
const lastSet = new WeakMap<object, number>();
const changes = (model: object, value: number) => {
  if (lastSet.get(model) === value) return false;
  lastSet.set(model, value);
  return true;
};

/** What a battery is to look at: two worn packs of four cells look the same. */
function batteryShape(props: PlacedPart['props']): '9v' | '2aa' | '4aa' | 'usb' {
  const id = supplyFor(props.supply).id;
  return id === 'aa' ? '2aa' : id === '4aa' || id === '4aa-worn' ? '4aa' : id === 'usb' ? 'usb' : '9v';
}

/** Pieces that work the part: its shaft, turned (a knob) or held still (a motor: either kind's). */
const SHAFT: ReadonlySet<string> = new Set(['shaft', 'outputShaft']);

const knob: Kind3d<KnobModel> = {
  key: () => 'knob',
  // Closed up on the board, its inside can't be seen: the two tinted arcs over its track (a shape of their own for
  // every turn of the knob) aren't drawn, which lets resting knobs be drawn together.
  build: () => {
    const model = buildKnob();
    model.setTinted(false);
    return model;
  },
  stance: () => ({ euler: [0, 0, 0] }),
  pins: () => ({ a: 'pin1', wiper: 'pin2', b: 'pin3' }),
  info: KNOB_INFO,
  actuators: SHAFT,
  update(model, part) {
    const turn = turnOf(part.props);
    if (!changes(model, turn)) return false;
    model.setTurn(turn);
    return true;
  },
};

// The Faulhaber: lying on its side, + terminal at the top of the symbol, the shaft out to the left. The TT gear
// motor: lying along the symbol, the motor's end and its terminals at the top, its output shaft across. The
// Faulhaber's shaft turns as the 2D symbol's does, slowed down to be seen; the TT's output shaft at its true speed.
// A flipped TT is rolled half a turn about its length (the symbol's up, the model's z): its output shaft stays where
// it was, level, and faces the other way. Its own key, so flipping one stands it again.
const motor: Kind3d<FaulhaberModel | TtModel> = {
  key: (props) => `${motorModelFor(props).id}${isFlipped(props) ? ' flipped' : ''}`,
  preload: (props) => (motorModelFor(props).id === 'tt' ? loadShell(ttUrl) : Promise.resolve()),
  build: (props) => {
    if (motorModelFor(props).id === 'faulhaber-1516') return buildFaulhaber();
    const shell = loadedShell(ttUrl);
    return shell && buildTt(shell);
  },
  stance: (props) => (motorModelFor(props).id === 'tt' ? { euler: [0, 0, isFlipped(props) ? Math.PI : 0] } : yaw(-QUARTER)),
  pins: () => same('plus', 'minus'),
  info: { ...FAULHABER_INFO, ...TT_INFO },
  actuators: SHAFT,
  update(model, part, reading) {
    // The count is the motor's own turns. The Faulhaber's shaft is its own, far too fast to see, so it's drawn slowed
    // down; the TT's output shaft is after its gears, 48 times slower, and that is slow enough to draw as it is.
    const gears = motorModelFor(part.props).spec.gearRatio;
    const turns = (reading?.motor?.turns ?? 0) / (gears ?? DRAWN_SLOWER);
    const angle = (turns % 1) * 2 * Math.PI;
    if (!changes(model, angle)) return false;
    model.setShaft(-angle);
    return true;
  },
};

// Its two pairs of legs across the symbol: one pair towards its left pin, the other towards its right. The cap goes
// down while the button's held, as far as the datasheet says it travels.
const button: Kind3d<Button3d> = {
  key: () => 'tl1105',
  preload: () => loadShell(buttonUrl),
  build: () => {
    const shell = loadedShell(buttonUrl);
    return shell && buildButton(shell);
  },
  stance: () => yaw(QUARTER),
  pins: () => same('a', 'b'),
  info: BUTTON_INFO,
  actuators: new Set(['cap']),
  update(model, _part, reading) {
    const down = reading?.closed === true;
    if (!changes(model, down ? 1 : 0)) return false;
    model.setPressed(down);
    return true;
  },
};

// Its three terminals in a row down the symbol: side A at the top, common in the middle, side B at the bottom. The
// slider is at the end of its slot nearest the side it joins common to.
const slideSwitch: Kind3d<Switch3d> = {
  key: () => 'eg1218',
  build: buildSwitch,
  stance: () => yaw(-QUARTER),
  pins: () => same('common', 'a', 'b'),
  info: SWITCH_INFO,
  actuators: new Set(['slider']),
  update(model, part) {
    const side = part.props.side === 'b' ? 'b' : 'a';
    if (!changes(model, side === 'a' ? 0 : 1)) return false;
    model.setSide(side);
    return true;
  },
};

// Standing on its base along the symbol, its wires out to the left where the symbol's pins are, its output shaft
// over the symbol's pivot. Its arm points where the symbol's does; straight across (90°) while nothing drives it.
// A steering axle: facing the way its symbol does (+x), its left wheel up the board, its beam on what it's on and its
// wheels hanging below (a car's chassis stands as high as they reach: layout/boards.ts CHASSIS_DECK).
const axle: Kind3d<Axle3d> = {
  key: () => 'starter',
  build: buildAxle,
  stance: () => ({ euler: [0, 0, 0], at: [0, 0, 0], base: 0 }),
  pins: () => ({}),
  info: AXLE_INFO,
  update(model, _part, reading) {
    const left = reading?.axle?.left ?? 0;
    const right = reading?.axle?.right ?? 0;
    if (!changes(model, Math.round(left * 10) * 10000 + Math.round(right * 10))) return false;
    model.setSteer(left, right);
    return true;
  },
};

const servo: Kind3d<Servo3d> = {
  key: () => 'sg90',
  build: buildServo,
  stance: (_props, model) => ({ euler: [0, 0, 0], at: [model.axis[0] - SERVO_PIVOT.x * MM_PER_UNIT, 0, model.axis[1] - SERVO_PIVOT.y * MM_PER_UNIT] }),
  pins: () => same('gnd', 'vcc', 'signal'),
  info: SERVO_INFO,
  update(model, _part, reading) {
    const angle = reading?.servo?.angle ?? 90;
    if (!changes(model, Math.round(angle * 10) / 10)) return false;
    model.setAngle(angle);
    return true;
  },
};

/** How many steps of brightness an LED's light is drawn in: finer than an eye tells apart, so a fade looks smooth. */
const LIGHT_STEPS = 64;

// Standing up, its anode (model +x from the cathode) at the top of the symbol, as the symbol has it. Its light is as
// strong as the 2D board's: nothing until its model is written, nothing once it's burnt out.
const led: Kind3d<Led3d> = {
  key: () => 'wp7113id',
  preload: () => loadShell(ledUrl),
  build: () => {
    const shell = loadedShell(ledUrl);
    return shell && buildLed(shell);
  },
  stance: () => yaw(QUARTER),
  pins: () => same('anode', 'cathode'),
  info: LED_INFO,
  update(model, _part, reading) {
    const glow = reading?.written && !reading.burnt ? ledGlow(reading.glowAmps ?? reading.amps) : 0;
    const level = Math.round(glow * LIGHT_STEPS) / LIGHT_STEPS;
    if (!changes(model, level)) return false;
    model.setLight(level);
    return 'look';
  },
};

/**
 * The parts that have a model, and how each stands over its symbol (docs/3d.md). A kind left out, or settings a
 * kind can't build (`build` gives undefined), show a marker saying there's no model yet: the symbol is still there,
 * on the table. Ground and wire taps never get one.
 */
export const KIND3D: Partial<Readonly<Record<PartKind, Kind3d>>> = {
  knob,
  // Its + lead (model +x is + → −) down the symbol, + at the top.
  capacitor: {
    key: (props) => String(props.uf),
    build: (props) => buildCapacitor(capacitorSpec(props)),
    stance: () => yaw(-QUARTER),
    pins: () => same('plus', 'minus'),
    info: CAP_INFO,
  },
  // Emitter, base, collector along model +x: turned so the collector is at the top, as the symbol has it.
  transistor: {
    key: () => 'to92',
    build: buildTransistor,
    stance: () => yaw(QUARTER),
    pins: () => same('collector', 'base', 'emitter'),
    info: Q_INFO,
  },
  // The headers run down the symbol's sides, pin 1 at the top: the front row on the left, the back row on the right.
  esp32: {
    key: () => 'devkitc',
    build: buildDevKitC,
    stance: () => yaw(-QUARTER),
    pins: () => DEVKITC_PINS,
    info: DK_INFO,
    // The chip is under the module's can, which is what there is to see of it.
    spots: { regulator: ['regulator'], chip: ['chip', 'can'] },
  },
  motor,
  // Pololu's carrier, turned so its control pins face left, as the driver's symbol has them: its headers are KiCad's.
  driver: {
    key: () => 'pololu-713',
    preload: () => loadShell(headerUrl),
    build: () => {
      const header = loadedShell(headerUrl);
      return header && buildCarrier(header);
    },
    stance: () => yaw(Math.PI),
    pins: () => CARRIER_PINS,
    info: CARRIER_INFO,
  },
  // Lying along its symbol, its leads down where the zigzag ends. KiCad's outside, with bands for its value.
  resistor: {
    // Its value's bands, and (bent to fit a board's holes) how far apart its leads go in.
    key: (props) => `${String(props.ohms)}|${spanOf(props) === undefined ? '' : String(spanOf(props))}`,
    preload: () => loadShell(resistorUrl),
    build: (props) => {
      const shell = loadedShell(resistorUrl);
      return shell && buildResistor(shell, Number(props.ohms), spanOf(props));
    },
    stance: () => yaw(0),
    pins: () => same('a', 'b'),
    info: RESISTOR_INFO,
  },
  led,
  // Lying along its symbol, the band (its cathode) towards the bottom, where the symbol's bar is.
  diode: {
    key: (props) => `1n4007|${spanOf(props) === undefined ? '' : String(spanOf(props))}`,
    preload: () => loadShell(diodeUrl),
    build: (props) => {
      const shell = loadedShell(diodeUrl);
      return shell && buildDiode(shell, spanOf(props));
    },
    stance: () => yaw(QUARTER),
    pins: () => same('anode', 'cathode'),
    info: DIODE_INFO,
  },
  button,
  switch: slideSwitch,
  servo,
  axle,
  // Lying flat, its terminals towards the top of the symbol, + on the left: the 9 V battery tipped over onto its
  // back, the AA packs and the USB cable's end as they're built. A pack of worn cells looks like any other.
  battery: {
    key: (props) => batteryShape(props),
    build: (props) => {
      const shape = batteryShape(props);
      return shape === '9v' ? buildE522() : shape === '2aa' ? buildAaPack(2) : shape === '4aa' ? buildAaPack(4) : buildUsb();
    },
    stance: (props) => ({ euler: [batteryShape(props) === '9v' ? -QUARTER : 0, 0, 0] }),
    pins: () => same('plus', 'minus'),
    info: { ...E522_INFO, ...AA_INFO, ...USB_INFO },
  },
  // Lying on a PCB as its footprint has it: its row of pins across, its mouth towards the bottom of the board.
  usbc: {
    key: () => 'usb4125',
    build: buildUsbC,
    stance: () => yaw(0),
    pins: () => same('vbus', 'vbus2', 'cc1', 'cc2', 'gnd', 'gnd2'),
    info: USBC_INFO,
  },
  // Standing on its header, its row of pins along the symbol's bottom and the stick in the middle, as the symbol has
  // them; tilted to where it's pushed, pressed in while it's pressed.
  joystick: {
    key: () => 'adafruit-512',
    build: buildStick,
    stance: () => yaw(0),
    pins: () => same('vcc', 'xout', 'yout', 'sel', 'gnd'),
    info: STICK_INFO,
    actuators: new Set(['cap', 'dome']),
    update(model: Stick3d, _part, reading) {
      const stick = reading?.stick;
      const x = stick?.x ?? 0;
      const y = stick?.y ?? 0;
      const pressed = stick?.pressed ?? false;
      // One number for all three: a change in any is a change.
      if (!changes(model, Math.round(x * 1000) * 10_000 + Math.round(y * 1000) * 2 + (pressed ? 1 : 0))) return false;
      model.setStick(x, y, pressed);
      return true;
    },
  } satisfies Kind3d<Stick3d>,
  // Lying flat on its header, its row of pins along the symbol's bottom and its socket's mouth at the top, as the
  // symbol has them.
  usbcbreakout: {
    key: () => 'bob-15100',
    build: buildBreakout,
    stance: () => yaw(0),
    pins: () => same('cc2', 'dplus', 'dminus', 'cc1', 'gnd', 'vbus'),
    info: BREAKOUT_INFO,
  },
  // Lying flat, its wires' ends to the left where the symbol's are, red at the top; its cable out to the right.
  usbcplug: {
    key: () => 'usbc-lead',
    build: buildLead,
    stance: () => yaw(0),
    pins: () => same('vbus', 'gnd', 'cc'),
    info: LEAD_INFO,
  },
  // Lying flat, its port (and its cable's wires) towards the symbol's CC pin, on its right.
  powerbank: {
    key: () => 'powerbank',
    build: buildPowerBank,
    stance: () => yaw(0),
    pins: () => same('vbus', 'cc', 'gnd'),
    info: POWER_BANK_INFO,
  },
};

// Kinds that never stand anything on the table are listed with the board, where asking loads no three.js.
export { NO_MODEL_NEEDED } from '../../builder/modelled';
