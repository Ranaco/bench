/**
 * Tests for your regulator (packages/engine/src/lesson-9-power/regulator.ts). They wait as "todo" until regulate()
 * stops throwing NotWrittenYet; then each job's tests check it, in order: job 1's pass once you've written it, job 2's
 * once you've written that too, and so on.
 */
import { describe, expect, it } from 'vitest';
import { AMS1117_33, Battery, Circuit, GROUND, Resistor, TICK, type Code, type Node } from '../../src/index';
import { expectConserved, isWritten, SpyStamp } from '../fixtures';
import { implementations } from '../implementations';

const SHEET = AMS1117_33;
/** What the ESP32 chip draws at 3.3 V, as the board loads its regulator. */
const CHIP_OHMS = 3.3 / 0.068;

describe('The AMS1117-3.3’s datasheet, as Bench reads it', () => {
  it('holds 3.3 V, needs 1.1 V of room, and loses 7 mV from no load to 0.8 A', () => {
    expect(SHEET.volts).toBe(3.3);
    expect(SHEET.dropout).toBe(1.1);
    expect(SHEET.outputOhms * 0.8).toBeCloseTo(0.007, 9);
    expect(SHEET.quiescentAmps).toBe(0.005);
    expect(SHEET.maxInputVolts).toBe(15);
  });
});

/** The class under test: Bench's default, or yours. */
type RegulatorClass = Code['regulator'];

function suite(Regulator: RegulatorClass, label: string) {
  const written = isWritten(() => {
    new Regulator('U1', 1 as Node, 2 as Node, GROUND).stamp(new SpyStamp());
  });

  /** A supply of `volts` (through `ohms`) into its input, and the chip's draw on its output. */
  function rig(volts: number, ohms = 0.001) {
    const c = new Circuit();
    const input = c.node('5V');
    const output = c.node('3V3');
    const supply = c.add(new Battery('B1', input, GROUND, volts, ohms));
    c.add(new Resistor('CHIP', output, GROUND, CHIP_OHMS));
    const regulator = c.add(new Regulator('U1', input, output, GROUND));
    const at = (next: number) => {
      supply.volts = next;
      c.changed();
      const { converged } = c.step(TICK);
      expect(converged).toBe(true);
      return c.across(output, GROUND);
    };
    return { c, input, output, regulator, at };
  }

  if (!written) {
    it.todo(`Regulator: regulate(), job 1 first (${label})`);
    return;
  }

  /** regulate() itself, asked directly. */
  const regulate = (vin: number) => new Regulator('U1', 1 as Node, 2 as Node, GROUND).regulate(vin);

  describe(`Regulator, job 1: hold 3.3 V (${label})`, () => {
    it('asks for 3.3 V with 6 V coming in', () => {
      expect(regulate(6)).toBe(3.3);
    });

    it('puts out 3.3 V from four fresh AA cells, within the millivolt its load costs it', () => {
      const { c, at } = rig(6, 0.9);
      const out = at(6);
      expect(out).toBeGreaterThan(3.3 - 0.001);
      expect(out).toBeLessThanOrEqual(3.3 + 1e-4);
      expectConserved(c);
    });

    it('holds it however high its input, up to the 15 V it’s rated for', () => {
      const { at } = rig(15);
      for (const volts of [15, 9, 5]) expect(at(volts)).toBeCloseTo(3.3, 2);
    });

    it('passes on the current it’s asked for, and uses 5 mA of its own at 4.8 V', () => {
      const { c, output, regulator, at } = rig(4.8);
      at(4.8);
      const into = c.currentThrough(regulator) ?? NaN;
      const chip = c.across(output, GROUND) / CHIP_OHMS;
      expect(into - chip).toBeCloseTo(0.005, 4);
    });
  });

  describe(`Regulator, job 2: not enough room (${label})`, () => {
    it('asks for 1.1 V less than it gets, with 3 V coming in: 1.9 V', () => {
      expect(regulate(3)).toBeCloseTo(1.9, 9);
    });

    it('with 3 V in, can only give 1.1 V less: 1.9 V', () => {
      const { c, at } = rig(3);
      expect(at(3)).toBeCloseTo(1.9, 2);
      expectConserved(c);
    });

    it('follows its input down, 1.1 V below it, as a battery wears out', () => {
      const { at } = rig(4.2);
      for (const volts of [4.2, 4, 3.5, 3.2]) expect(at(volts)).toBeCloseTo(volts - 1.1, 2);
    });
  });

  describe(`Regulator, job 3: choose (${label})`, () => {
    it('asks for the lower of the two, and nothing below nothing', () => {
      expect(regulate(6)).toBe(3.3);
      expect(regulate(4.4)).toBeCloseTo(3.3, 9);
      expect(regulate(3)).toBeCloseTo(1.9, 9);
      expect(regulate(0.5)).toBe(0);
      expect(regulate(0)).toBe(0);
    });

    it('gives the lower of the two at every input, from nothing to 15 V', () => {
      const { at } = rig(0);
      for (const volts of [0, 0.5, 1.1, 2, 3, 4, 4.4, 4.5, 5, 6, 9, 15]) {
        expect(at(volts), `${String(volts)} V in`).toBeCloseTo(Math.max(0, Math.min(3.3, volts - 1.1)), 2);
      }
    });

    it('puts out nothing with nothing in, and never goes below nothing', () => {
      const { at } = rig(0);
      expect(at(0)).toBeCloseTo(0, 2);
      expect(at(0.5)).toBeGreaterThanOrEqual(0);
    });

    it('says what it’s doing: holding, short of room, or off', () => {
      const { c, regulator, at } = rig(6);
      const mode = () => regulator.mode({ time: c.time, dt: TICK, ambient: 25, voltage: (n) => c.voltage(n), across: (a, b) => c.across(a, b), branchCurrent: () => 0 });
      at(6);
      expect(mode()).toBe('holding');
      at(3.5);
      expect(mode()).toBe('dropout');
      at(0);
      expect(mode()).toBe('off');
    });
  });
}

describe.each(implementations('regulator'))('$label', ({ code, label }) => {
  suite(code, label);
});
