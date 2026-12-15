import { Thumbstick } from '@bench/engine';
import { UNITS_PER_MM } from '../../three/board/scale';
import { ADAFRUIT512 } from '../../three/joystick/adafruit512';
import { defineKind } from '../kind';

/**
 * An analog thumbstick on Adafruit's breakout (product 512; engine: parts/thumbstick.ts): two 10 kΩ pots from Vcc to
 * GND, their wipers out to Xout and Yout, and a push switch from Sel to GND. Its five header pins, 0.1 in apart, in
 * the order the board prints them: Vcc, Xout, Yout, Sel, GND. Its symbol has them along its bottom, as the board lies
 * with its header towards you, and the stick's cap in the middle: drag the cap to push it, and it springs back.
 */
export const STICK_PINS = [
  { id: 'vcc', x: -40, name: 'Vcc' },
  { id: 'xout', x: -20, name: 'Xout' },
  { id: 'yout', x: 0, name: 'Yout' },
  { id: 'sel', x: 20, name: 'Sel' },
  { id: 'gnd', x: 40, name: 'GND' },
] as const;

/** Where its pins come out, below its box. */
export const STICK_PIN_Y = 60;

/** Its symbol's box: the board, square, its header along the bottom. */
export const STICK_BODY = { left: -60, right: 60, top: -76, bottom: 40 } as const;

/** Its cap, at rest: where you take hold of it, and how far it goes pushed all the way. */
export const STICK_CAP = { x: 0, y: -22, r: 20, travel: 18 } as const;

/** How far its cap moves across, mm, true size, pushed all the way: its stem tilting ADAFRUIT512.tilt from the dome's middle. */
export const STICK_TRAVEL_MM =
  (ADAFRUIT512.domeHigh.mm + ADAFRUIT512.stemHigh.mm) * Math.sin((ADAFRUIT512.tilt.mm * Math.PI) / 180);

/**
 * How far its cap moves across pushed all the way, in drawing units: on its symbol, or true size (its footprint on a
 * circuit board, or its model in 3D). A drag on the cap goes as far, so the cap stays under the pointer.
 */
export function capTravel(trueSize: boolean): number {
  return trueSize ? STICK_TRAVEL_MM * UNITS_PER_MM : STICK_CAP.travel;
}

export const joystick = defineKind<Thumbstick>({
  kind: 'joystick',
  name: 'Thumbstick',
  tile: 'Stick',
  blurb: 'Two knobs and a button under one stick: push it any way, press it in',
  group: 'controls',
  aliases: ['joystick', 'stick', 'analog stick', 'thumb stick', 'gamepad', 'controller', 'adafruit 512', 'remote'],
  pins: STICK_PINS.map((pin) => ({ id: pin.id, x: pin.x, y: STICK_PIN_Y, name: pin.name })),
  box: { x: STICK_BODY.left, y: STICK_BODY.top, width: STICK_BODY.right - STICK_BODY.left, height: STICK_BODY.bottom - STICK_BODY.top },
  defaults: {},
  // A knob's code for each of its two pots, a switch's for its button.
  modules: ['potentiometer', 'switch'],
  create: (label, nodes, _props, code) =>
    new Thumbstick(label, { vcc: nodes.vcc, xout: nodes.xout, yout: nodes.yout, sel: nodes.sel, gnd: nodes.gnd }, code.potentiometer, code.switch),
  read: ({ c, part, written, failed, watts }) => {
    const live = written && !failed;
    const { gnd } = part.pins;
    return {
      volts: live ? c.across(part.pins.vcc, gnd) : 0,
      over: watts > 2 * part.spec.pot.ratedWatts,
      closed: part.pressed,
      stick: {
        x: part.pushed.x,
        y: part.pushed.y,
        pressed: part.pressed,
        xVolts: live ? c.across(part.pins.xout, gnd) : 0,
        yVolts: live ? c.across(part.pins.yout, gnd) : 0,
      },
    };
  },
  press: (part, down) => {
    if (part.pressed === down) return false;
    part.pressed = down;
    return true;
  },
  tilt: (part, x, y) => part.push(x, y),
});
