/** The thumbstick: Adafruit's breakout, two pots from Vcc to GND and a push switch from Sel to GND (parts/thumbstick.ts). */
import { describe, expect, it } from 'vitest';
import { ADAFRUIT_512, Circuit, DEFAULTS, Resistor, Thumbstick } from '../../src/index';
import { Source } from '../fixtures';

/** A stick on 3.3 V, Sel pulled up through 45 kΩ (an ESP32's pull-up, as INPUT_PULLUP gives it). */
function stick() {
  const c = new Circuit();
  const vcc = c.node('3V3');
  const pins = { vcc, xout: c.node('Xout'), yout: c.node('Yout'), sel: c.node('Sel'), gnd: c.ground };
  c.add(new Source('V1', vcc, c.ground, 3.3));
  c.add(new Resistor('Rpull', vcc, pins.sel, 45e3));
  const j = c.add(new Thumbstick('J1', pins, DEFAULTS.potentiometer, DEFAULTS.switch));
  const read = () => {
    c.step(0.001);
    return { x: c.voltage(pins.xout), y: c.voltage(pins.yout), sel: c.voltage(pins.sel) };
  };
  return { c, j, read };
}

describe('Thumbstick (Adafruit 512)', () => {
  it('rests a little off the middle of each track: a program needs a dead zone', () => {
    const { read } = stick();
    const { x, y } = read();
    expect(x).not.toBeCloseTo(1.65, 2);
    expect(y).not.toBeCloseTo(1.65, 2);
    expect(Math.abs(x - 1.65)).toBeLessThan(0.1);
    expect(Math.abs(y - 1.65)).toBeLessThan(0.1);
    // Where its estimate puts it: 49 % and 51.5 % of the way to Vcc, give or take the track's residual ends.
    expect(x / 3.3).toBeCloseTo(ADAFRUIT_512.rest.x, 1);
    expect(y / 3.3).toBeCloseTo(ADAFRUIT_512.rest.y, 1);
  });

  it('takes Xout up to Vcc pushed right, down to GND pushed left; Yout the same, away and towards', () => {
    const { j, read } = stick();
    j.push(1, 0);
    expect(read().x).toBeGreaterThan(3.2);
    j.push(-1, 0);
    expect(read().x).toBeLessThan(0.1);
    j.push(0, 1);
    expect(read().y).toBeGreaterThan(3.2);
    j.push(0, -1);
    expect(read().y).toBeLessThan(0.1);
    j.push(0, 0);
    const back = read();
    expect(back.x / 3.3).toBeCloseTo(ADAFRUIT_512.rest.x, 1);
  });

  it('can’t be pushed past its round: diagonally, each axis goes about 71 % of the way', () => {
    const { j } = stick();
    j.push(1, 1);
    expect(j.pushed.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(j.pushed.y).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('pulls Sel to GND while pressed, and lets it go after', () => {
    const { j, read } = stick();
    expect(read().sel).toBeCloseTo(3.3, 2);
    j.pressed = true;
    expect(read().sel).toBeLessThan(0.01);
    j.pressed = false;
    expect(read().sel).toBeCloseTo(3.3, 2);
  });

  it('draws what its two 10 kΩ tracks take from Vcc: about 0.66 mA on 3.3 V', () => {
    const { c, j, read } = stick();
    read();
    expect(c.currentThrough(j)).toBeCloseTo(2 * (3.3 / 10_000), 5);
  });
});
