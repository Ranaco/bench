/**
 * Lesson 9's board, with Bench's own parts: an ESP32-DevKitC powered from USB or from a battery on its 5V pin,
 * through its regulator, and what a TT gear motor's starting current does to it. The numbers it should land near are
 * worked out by hand from the same datasheets (see README, Lesson 9).
 */
import { describe, expect, it } from 'vitest';
import {
  ADAFRUIT_3777_TT,
  Battery,
  BROWNOUT_MESSAGE,
  Circuit,
  ENERGIZER_E91,
  Esp32,
  ESP32_CHIP,
  GROUND,
  Machine,
  Motor,
  MotorDriver,
  ProgramRunner,
  TICK,
  type DriverPins,
  type Node,
  type Part,
  type Program,
  type Readings,
  type Stamp,
} from '../../src/index';
import { digitalWrite, HIGH, LOW, millis, OUTPUT, pinMode, Serial } from '../../src/program/arduino';
import { expectConserved, Source } from '../fixtures';

const TT = ADAFRUIT_3777_TT;
/** Radians a second in one rpm. */
const RPM = (2 * Math.PI) / 60;
/** Four AA cells in a holder: fresh (Energizer E91), and worn (the alkaline handbook's fig. 10, about 40 h in). */
const FRESH = { volts: 4 * ENERGIZER_E91.volts, ohms: 4 * ENERGIZER_E91.ohms };
const WORN = { volts: 4 * 1.2, ohms: 4 * 0.5 };

/** The lowest `node` gets above `ref` after any solve, the sub-steps after a sudden change included. */
class Lowest implements Part {
  lowest = Infinity;
  constructor(
    readonly name: string,
    readonly node: Node,
    readonly ref: Node,
  ) {}
  stamp(s: Stamp): void {
    s.conductance(this.node, this.ref, 1e-12);
  }
  current(): number {
    return 0;
  }
  settle(r: Readings): void {
    this.lowest = Math.min(this.lowest, r.across(this.node, this.ref));
  }
}

/** Starts channel A forward at once, and says so: what a robot's program does first. */
const START_MOTOR: Program = {
  setup() {
    for (const pin of [5, 21, 19, 18]) pinMode(pin, OUTPUT);
    digitalWrite(5, HIGH); // STBY
    digitalWrite(21, HIGH); // AIN1
    digitalWrite(19, LOW); // AIN2
    digitalWrite(18, HIGH); // PWMA
    Serial.println(`start ${String(millis())}`);
  },
  loop() {
    // Nothing more: the motor runs.
  },
};

/**
 * A DevKitC on a pack into its 5V pin, unplugged from USB, running `program`. With `motorPack`, a TB6612FNG on the
 * board's 3V3 for its logic and that pack (or the board's own, 'shared') for the motor, and a TT motor on channel A.
 */
function rig(pack: { volts: number; ohms: number }, motorPack?: { volts: number; ohms: number } | 'shared', program: Program = START_MOTOR) {
  const c = new Circuit();
  const v5 = c.node('5V');
  const vdd = c.node('3V3');
  const gpio = { 5: c.node('GPIO5'), 21: c.node('GPIO21'), 19: c.node('GPIO19'), 18: c.node('GPIO18') };
  const battery = c.add(new Battery('B1', v5, GROUND, pack.volts, pack.ohms));
  const chip = c.add(new Esp32('U1', vdd, GROUND, gpio, { v5, usb: false }));
  let motor: Motor | undefined;
  if (motorPack !== undefined) {
    const vm = motorPack === 'shared' ? v5 : c.node('VM');
    if (motorPack !== 'shared') c.add(new Battery('B2', vm, GROUND, motorPack.volts, motorPack.ohms));
    const channel = (in1: Node, in2: Node, pwm: Node, name: string) => ({ in1, in2, pwm, out1: c.node(`${name}O1`), out2: c.node(`${name}O2`) });
    const pins: DriverPins = {
      vm,
      vcc: vdd,
      gnd: GROUND,
      stby: gpio[5],
      a: channel(gpio[21], gpio[19], gpio[18], 'A'),
      b: channel(c.node('BIN1'), c.node('BIN2'), c.node('PWMB'), 'B'),
    };
    c.add(new MotorDriver('U2', pins));
    motor = c.add(new Motor('M1', pins.a.out1, pins.a.out2, TT));
  }
  const machine = new Machine(c, chip, new ProgramRunner(program), {}, () => new ProgramRunner(program));
  const rail = c.add(new Lowest('3V3 low', vdd, GROUND));
  /** Runs `seconds` in 1/60 s frames. */
  const run = async (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) await machine.step(1 / 60);
  };
  return { c, v5, vdd, chip, battery, motor, machine, run, lowest: () => rail.lowest };
}

describe('The DevKitC on USB, as in Lessons 6 to 8', () => {
  it('makes 3.3 V from USB’s 5 V, through the cable and the board’s diode, and runs at once', async () => {
    const c = new Circuit();
    const v5 = c.node('5V');
    const vdd = c.node('3V3');
    const chip = c.add(new Esp32('U1', vdd, GROUND, {}, { v5 }));
    const machine = new Machine(c, chip, new ProgramRunner(START_MOTOR_FREE));
    await machine.step(TICK);
    expect(c.across(vdd, GROUND)).toBeGreaterThan(3.3 - 0.001);
    // 5 V, less the cable (0.43 Ω) and the BAT760 (about 0.3 V at the board's 73 mA): about 4.67 V.
    expect(c.across(v5, GROUND)).toBeCloseTo(4.67, 1);
    expect(chip.power).toBe('running');
    expect(machine.serial).toBe('free\n');
    expectConserved(c);
  });
});

/** Says it started, and touches no pins. */
const START_MOTOR_FREE: Program = {
  setup() {
    Serial.println('free');
  },
  loop() {
    // Nothing.
  },
};

describe('The DevKitC on a battery, through its regulator', () => {
  it('holds 3.3 V from four fresh AA cells, drawing about 73 mA from them', async () => {
    const { c, v5, vdd, chip, battery, run } = rig(FRESH);
    await run(0.1);
    expect(c.across(vdd, GROUND)).toBeGreaterThan(3.3 - 0.001);
    const amps = c.currentThrough(battery) ?? NaN;
    expect(Math.abs(amps)).toBeCloseTo(ESP32_CHIP.runningAmps + 0.005 * (c.across(v5, GROUND) / 4.8), 2);
    expect(chip.power).toBe('running');
    expectConserved(c);
  });

  it('still holds 3.3 V from worn cells: 4.65 V in, above the 4.4 V it needs', async () => {
    const { c, v5, vdd, run } = rig(WORN);
    await run(0.1);
    expect(c.across(v5, GROUND)).toBeCloseTo(4.65, 1);
    expect(c.across(vdd, GROUND)).toBeGreaterThan(3.3 - 0.001);
  });

  it('sits in reset with no power, prints nothing, then starts 0.3 s after a battery arrives', async () => {
    const { c, vdd, chip, battery, machine, run } = rig({ volts: 0, ohms: 0.9 }, undefined, START_MOTOR_FREE);
    await run(0.2);
    expect(chip.power).toBe('reset');
    expect(machine.serial).toBe('');
    battery.volts = FRESH.volts;
    c.changed();
    await run(0.25);
    expect(c.across(vdd, GROUND)).toBeGreaterThan(3.29);
    expect(chip.power).toBe('booting');
    expect(machine.serial).toBe('');
    await run(0.1);
    expect(chip.power).toBe('running');
    expect(machine.serial).toBe('free\n');
    expect(chip.brownouts).toBe(0);
  });
});

describe('A TT motor starting on the same battery', () => {
  it('on fresh cells: the pack sags to about 4.9 V, 3V3 holds, and the motor gets up to speed', async () => {
    const { c, motor, chip, run, lowest } = rig(FRESH, 'shared');
    await run(1);
    expect(chip.brownouts).toBe(0);
    expect(lowest()).toBeGreaterThan(3.25);
    expect((motor?.speed ?? 0) / RPM / (TT.gearRatio ?? 1)).toBeGreaterThan(200);
    expectConserved(c);
  });

  it('on worn cells: 3V3 falls to about 2.1 V, the chip browns out, restarts, and does it again', async () => {
    const { chip, machine, motor, run, lowest } = rig(WORN, 'shared');
    await run(1.5);
    expect(lowest()).toBeLessThan(ESP32_CHIP.brownoutVolts);
    expect(lowest()).toBeGreaterThan(2.06 * 0.95);
    expect(lowest()).toBeLessThan(2.06 * 1.05);
    expect(chip.brownouts).toBeGreaterThanOrEqual(3);
    // Each time: started, browned out, started again from setup(), with millis() back near the start.
    expect(machine.serial.startsWith(`start 1\n${BROWNOUT_MESSAGE}\nstart 1\n${BROWNOUT_MESSAGE}\n`)).toBe(true);
    // It never gets going: each start is cut off within a few milliseconds.
    expect(Math.abs(motor?.speed ?? 0) / RPM / (TT.gearRatio ?? 1)).toBeLessThan(50);
  });

  it('holds every pin an input while it’s in reset, so the driver lets go of the motor', async () => {
    const { chip, run } = rig(WORN, 'shared');
    for (let i = 0; i < 90 && chip.power === 'running'; i++) await run(1 / 60);
    expect(chip.power).not.toBe('running');
    for (const gpio of chip.pins.values()) expect(gpio.mode).toBe('input');
  });

  it('given its own pack, worn cells and all, the motor runs and the board never browns out', async () => {
    const { c, chip, motor, run, lowest } = rig(WORN, WORN);
    await run(1.5);
    expect(chip.brownouts).toBe(0);
    expect(lowest()).toBeGreaterThan(3.25);
    expect((motor?.speed ?? 0) / RPM / (TT.gearRatio ?? 1)).toBeGreaterThan(150);
    expectConserved(c);
  });
});

describe('The TT motor’s numbers, as Bench fits them to Adafruit’s bench test', () => {
  /** The motor alone on `volts`, turning freely for a second: its output shaft's rpm. */
  function freeRpm(volts: number) {
    const c = new Circuit();
    const plus = c.node('plus');
    c.add(new Source('V', plus, GROUND, volts));
    const motor = c.add(new Motor('M1', plus, GROUND, TT));
    c.step(1);
    return motor.speed / RPM / (TT.gearRatio ?? 1);
  }

  it('draws exactly the 1.2 A measured held still on 4.5 V', () => {
    const c = new Circuit();
    const plus = c.node('plus');
    c.add(new Source('V', plus, GROUND, 4.5));
    const motor = c.add(new Motor('M1', plus, GROUND, TT));
    motor.held = true;
    c.step(0.1);
    expect(motor.amps).toBeCloseTo(1.2, 3);
  });

  it('turns its output within 5% of the measured 120, 185 and 250 rpm on 3, 4.5 and 6 V', () => {
    for (const [volts, rpm] of [
      [3, 120],
      [4.5, 185],
      [6, 250],
    ] as const) {
      const got = freeRpm(volts);
      expect(Math.abs(got - rpm) / rpm, `${String(volts)} V: ${got.toFixed(0)} rpm`).toBeLessThan(0.05);
    }
  });

  it('settles in a few tens of milliseconds, as its estimated inertia says', () => {
    const tau = (TT.inertia * TT.ohms) / TT.torquePerAmp ** 2;
    expect(tau).toBeGreaterThan(0.02);
    expect(tau).toBeLessThan(0.05);
  });
});
