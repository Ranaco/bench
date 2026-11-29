/**
 * The program's Servo, against the ESP32Servo library it copies (3.2.1): the pulse each write() comes to, rounding
 * and all, what read() gives back, and how the board's Machine carries the pulses to a pin and stops them.
 */
import { describe, expect, it } from 'vitest';
import { Battery, Circuit, Esp32, GROUND, Machine, ProgramRunner, pulseForWrite, type Program } from '../../src/index';
import { delay, digitalWrite, LOW, Servo } from '../../src/program/arduino';

/** An ESP32 on USB with GPIO 2, 5 and 34 (input only), running `program`. */
function board(program: Program) {
  const c = new Circuit();
  const vdd = c.node('3V3');
  const gnd = c.node('GND');
  const pins = { 2: c.node('GPIO2'), 5: c.node('GPIO5'), 34: c.node('GPIO34') };
  const chip = c.add(new Esp32('U1', vdd, gnd, pins, { v5: c.node('5V') }, undefined, [], new Set([34])));
  const machine = new Machine(c, chip, new ProgramRunner(program));
  const run = async (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) await machine.step(1 / 60);
  };
  return { c, chip, machine, run };
}

describe('Servo, as ESP32Servo does it', () => {
  it('sends the pulses the library would: 544–2400 µs for 0–180°, in whole 19.53 µs ticks', () => {
    // Worked by hand from ESP32Servo.cpp: write(90) is map(90, 0, 180, 544, 2400) = 1472 µs, 75 ticks, 1464.8 µs.
    expect(pulseForWrite(90)).toBeCloseTo(1464.84375, 6);
    expect(pulseForWrite(0)).toBeCloseTo(527.34375, 6); // 27 ticks: below 544, as the clamp is in ticks
    expect(pulseForWrite(180)).toBeCloseTo(2382.8125, 6);
    expect(pulseForWrite(1500)).toBeCloseTo(1484.375, 6); // 500 and up is microseconds
  });

  it('holds angles to 0–180, takes 500 up as microseconds held to its range, and narrows a range past 500–2500', () => {
    expect(pulseForWrite(-20)).toBe(pulseForWrite(0));
    expect(pulseForWrite(300)).toBe(pulseForWrite(180)); // 181 to 499 is 180
    expect(pulseForWrite(510)).toBe(pulseForWrite(0)); // below 544: held to min
    expect(pulseForWrite(2500)).toBe(pulseForWrite(180)); // above 2400: held to max
    expect(pulseForWrite(90, 400, 2600)).toBe(pulseForWrite(90, 500, 2500));
    expect(pulseForWrite(90.9)).toBe(pulseForWrite(90)); // an int parameter: the fraction is cut
  });

  it('reads back the angle from the pulse it sends, a degree off at times, and 0 µs when not attached', async () => {
    const servo = new Servo();
    const seen: number[] = [];
    const { run } = board({
      setup() {
        seen.push(servo.readMicroseconds(), servo.attached() ? 1 : 0);
        servo.attach(5);
        servo.write(90);
        seen.push(servo.read(), servo.readMicroseconds(), servo.attached() ? 1 : 0);
        servo.write(0);
        seen.push(servo.read());
      },
      loop() {
        // Nothing.
      },
    });
    await run(0.05);
    expect(seen).toEqual([0, 0, 89, 1464, 1, -1]);
  });

  it('finer ticks with a wider timer, set before attach()', async () => {
    const servo = new Servo();
    let pulse = 0;
    const { run } = board({
      setup() {
        servo.setTimerWidth(16);
        servo.attach(5, 1000, 2000);
        servo.write(90);
        pulse = servo.readMicroseconds();
      },
      loop() {
        // Nothing.
      },
    });
    await run(0.05);
    expect(pulse).toBe(1499);
  });
});

describe('Servo pulses on the board', () => {
  it('reach the pin from the next tick: an output, LOW between pulses', async () => {
    const servo = new Servo();
    const { chip, machine, run } = board({
      setup() {
        servo.attach(5);
        servo.write(120);
      },
      loop() {
        // It holds.
      },
    });
    await run(0.05);
    expect(machine.pulse(5)).toBeCloseTo(pulseForWrite(120), 9);
    expect(chip.pins.get(5)?.mode).toBe('output');
    expect(chip.pins.get(5)?.high).toBe(false);
    expect(machine.pulse(2)).toBeUndefined();
  });

  it('send nothing between attach() and the first write(), and stop on detach()', async () => {
    const servo = new Servo();
    const { machine, run } = board({
      async setup() {
        servo.attach(5);
        await delay(100);
        servo.write(60);
        await delay(100);
        servo.detach();
      },
      loop() {
        // Nothing.
      },
    });
    await run(0.05);
    expect(machine.pulse(5)).toBeUndefined();
    await run(0.1);
    expect(machine.pulse(5)).toBeCloseTo(pulseForWrite(60), 9);
    await run(0.15);
    expect(machine.pulse(5)).toBeUndefined();
  });

  it('stop when the program writes the pin plainly, in a later tick', async () => {
    const servo = new Servo();
    const { machine, run } = board({
      async setup() {
        servo.attach(5);
        servo.write(60);
        await delay(100);
        digitalWrite(5, LOW);
      },
      loop() {
        // Nothing.
      },
    });
    await run(0.05);
    expect(machine.pulse(5)).toBeDefined();
    await run(0.1);
    expect(machine.pulse(5)).toBeUndefined();
  });

  it('stop when the chip resets, and start again with the program once it’s back', async () => {
    const c = new Circuit();
    const v5 = c.node('5V');
    const pack = c.add(new Battery('B1', v5, GROUND, 6, 0.9));
    const chip = c.add(new Esp32('U1', c.node('3V3'), GROUND, { 5: c.node('GPIO5') }, { v5, usb: false }));
    const program = (): Program => {
      const servo = new Servo();
      return {
        setup() {
          servo.attach(5);
          servo.write(45);
        },
        loop() {
          // It holds.
        },
      };
    };
    const machine = new Machine(c, chip, new ProgramRunner(program()), {}, () => new ProgramRunner(program()));
    const run = async (seconds: number) => {
      for (let t = 0; t < seconds - 1e-9; t += 1 / 60) await machine.step(1 / 60);
    };
    await run(0.1);
    expect(machine.pulse(5)).toBeCloseTo(pulseForWrite(45), 9);
    pack.volts = 0;
    c.changed();
    await run(0.1);
    expect(chip.power).not.toBe('running');
    expect(machine.pulse(5)).toBeUndefined();
    pack.volts = 6;
    c.changed();
    await run(0.6);
    expect(chip.power).toBe('running');
    expect(machine.pulse(5)).toBeCloseTo(pulseForWrite(45), 9);
  });

  it('can’t come from an input-only pin: the program is told why', async () => {
    const servo = new Servo();
    const { machine, run } = board({
      setup() {
        servo.attach(34);
      },
      loop() {
        // Nothing.
      },
    });
    await run(0.05);
    expect(String(machine.failure)).toContain('GPIO34 can only read');
    expect(machine.pulse(34)).toBeUndefined();
  });
});
