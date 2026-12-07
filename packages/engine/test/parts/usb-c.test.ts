import { describe, expect, it } from 'vitest';
import { Circuit, GROUND, Resistor, Supply, USB_C, USB_CABLE_OHMS, USB_VOLTS, UsbCBreakout, UsbCPlugLead, UsbCReceptacle, UsbCSource } from '../../src/index';
import { expectConserved } from '../fixtures';

/**
 * A USB-C power bank plugged into a board: its VBUS, GND and CC through the cable to the board's socket, a 100 Ω load
 * across the socket's VBUS and GND, and (or not) a pull-down from the socket's CC1 to GND.
 */
function plugged(pullDown: number | undefined) {
  const c = new Circuit();
  const [vbus, cc] = [c.node('vbus'), c.node('cc')];
  const [socketVbus, socketVbus2, socketGnd2, cc1, cc2] = [c.node('J1 VBUS'), c.node('J1 VBUS B'), c.node('J1 GND B'), c.node('J1 CC1'), c.node('J1 CC2')];
  const source = c.add(new UsbCSource('PB1', vbus, GROUND, cc));
  c.add(new UsbCReceptacle('J1', socketVbus, socketVbus2, GROUND, socketGnd2, cc1, cc2));
  // The cable: VBUS, GND (the ground itself) and CC to the socket's CC1, as a plug put in one way up.
  c.add(new Resistor('cable VBUS', vbus, socketVbus, 1e-3));
  c.add(new Resistor('cable CC', cc, cc1, 1e-3));
  const load = c.add(new Resistor('load', socketVbus2, GROUND, 100));
  const rd = pullDown === undefined ? undefined : c.add(new Resistor('Rd', cc1, GROUND, pullDown));
  return { c, source, load, rd, socketVbus2, cc1, cc2 };
}

const run = (c: Circuit, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.01) c.step(0.01);
};

describe('a USB-C power bank', () => {
  it('gives no power until something on its CC pulls it down: a socket with nothing on CC gets nothing', () => {
    const { c, socketVbus2, cc1, source } = plugged(undefined);
    run(c, 1);
    expect(source.attached).toBe(false);
    expect(c.voltage(socketVbus2)).toBeLessThan(0.01);
    // Its CC pulled up to 5 V through Rp, with nothing to pull it down.
    expect(c.voltage(cc1)).toBeGreaterThan(USB_C.attachBelow);
    expectConserved(c);
  });

  it('turns its 5 V on once 5.1 kΩ on CC has held for the debounce time, and the board gets it', () => {
    const { c, socketVbus2, cc1, source, load } = plugged(5.1e3);
    c.step(0);
    // Rd under Rp: 5 V × 5.1 / (56 + 5.1), well under the attach threshold.
    expect(c.voltage(cc1)).toBeCloseTo((USB_VOLTS * 5.1) / (56 + 5.1), 2);
    run(c, USB_C.debounceSeconds / 2);
    expect(source.attached).toBe(false);
    run(c, USB_C.debounceSeconds);
    expect(source.attached).toBe(true);
    // 5 V through the cable's copper into 100 Ω (the socket's own joins are nothing).
    const want = (USB_VOLTS * 100) / (100 + USB_CABLE_OHMS);
    expect(c.voltage(socketVbus2)).toBeCloseTo(want, 2);
    expect(c.currentThrough(load)).toBeCloseTo(want / 100, 4);
    expect(c.currentThrough(source)).toBeCloseTo(want / 100, 3);
    expectConserved(c);
  });

  it('turns its 5 V off again when CC is let go', () => {
    const { c, socketVbus2, source, rd } = plugged(5.1e3);
    run(c, 0.5);
    expect(source.attached).toBe(true);
    if (rd) c.remove(rd);
    run(c, 0.05);
    expect(source.attached).toBe(false);
    expect(c.voltage(socketVbus2)).toBeLessThan(0.01);
  });

  it('gives nothing to CC tied straight to GND, or to a cable’s Ra (about 1 kΩ): only Rd asks for power', () => {
    for (const [ohms, what] of [
      [1e-3, 'a wire straight to GND'],
      [1e3, 'Ra'],
    ] as const) {
      const { c, socketVbus2, cc1, source } = plugged(ohms);
      run(c, 1);
      expect(c.voltage(cc1), what).toBeLessThan(USB_C.raBelow);
      expect(source.attached, what).toBe(false);
      expect(c.voltage(socketVbus2), what).toBeLessThan(0.01);
      expectConserved(c);
    }
  });

  it('gives a breakout 5 V either way up the plug goes in: it has 5.1 kΩ on both CC pins', () => {
    for (const flipped of [false, true]) {
      const c = new Circuit();
      const [vbus, cc, boardVbus, cc1, cc2] = [c.node('vbus'), c.node('cc'), c.node('BOB VBUS'), c.node('BOB CC1'), c.node('BOB CC2')];
      const source = c.add(new UsbCSource('PB1', vbus, GROUND, cc));
      const breakout = c.add(new UsbCBreakout('USB1', boardVbus, GROUND, cc1, cc2));
      c.add(new Resistor('cable VBUS', vbus, boardVbus, 1e-3));
      c.add(new Resistor('cable CC', cc, flipped ? cc2 : cc1, 1e-3));
      const load = c.add(new Resistor('load', boardVbus, GROUND, 100));
      run(c, 0.3);
      expect(source.attached, flipped ? 'turned over' : 'upright').toBe(true);
      expect(c.currentThrough(load)).toBeCloseTo((USB_VOLTS * 100) / (100 + USB_CABLE_OHMS) / 100, 4);
      // The plug's CC reaches one pull-down; the other CC pin is pulled to GND with nothing on it.
      expect(c.voltage(flipped ? cc2 : cc1)).toBeCloseTo((USB_VOLTS * 5.1) / (56 + 5.1), 2);
      expect(c.voltage(flipped ? cc1 : cc2)).toBeCloseTo(0, 6);
      expect(c.currentThrough(breakout)).toBeCloseTo(USB_VOLTS / (USB_C.rpOhms + USB_C.rdOhms), 6);
      expectConserved(c);
    }
  });

  it('passes a battery wired to a plug lead straight to a breakout, its CC pulled up through 56 kΩ', () => {
    for (const volts of [4.8, 9]) {
      const c = new Circuit();
      const [plus, cc, boardVbus, cc1, cc2] = [c.node('lead +'), c.node('lead CC'), c.node('BOB VBUS'), c.node('BOB CC1'), c.node('BOB CC2')];
      c.add(new Supply('B1', plus, GROUND, volts));
      const lead = c.add(new UsbCPlugLead('P1', plus, GROUND, cc));
      c.add(new UsbCBreakout('USB1', boardVbus, GROUND, cc1, cc2));
      c.add(new Resistor('cable VBUS', plus, boardVbus, 1e-3));
      c.add(new Resistor('cable CC', cc, cc1, 1e-3));
      const load = c.add(new Resistor('load', boardVbus, GROUND, 100));
      c.step(0);
      // No switch: the battery's volts on VBUS at once, whatever they are.
      expect(c.voltage(boardVbus)).toBeCloseTo(volts, 3);
      expect(c.currentThrough(load)).toBeCloseTo(volts / 100, 4);
      // CC: the battery's volts across 56 kΩ and the breakout's 5.1 kΩ.
      expect(c.voltage(cc1)).toBeCloseTo((volts * 5.1) / (56 + 5.1), 3);
      expect(c.currentThrough(lead)).toBeCloseTo(volts / (USB_C.rpOhms + USB_C.rdOhms), 7);
      expectConserved(c);
    }
  });

  it('takes nothing from a supply of the board’s own on VBUS while it’s off: its switch is open', () => {
    const { c, socketVbus2, source } = plugged(undefined);
    // A 9 V battery straight across the board's VBUS and GND.
    const battery = c.add(new Supply('B1', socketVbus2, GROUND, 9));
    run(c, 0.5);
    expect(source.attached).toBe(false);
    expect(Math.abs(c.currentThrough(source) ?? 1)).toBeLessThan(1e-7);
    // All the battery gives goes into the 100 Ω load.
    expect(Math.abs(c.currentThrough(battery) ?? 0)).toBeCloseTo(9 / 100, 6);
    expectConserved(c);
  });
});
