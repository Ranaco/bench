/**
 * Saving a simulation's state and putting it back into the same objects (src/rewind/state.ts), and doing that to whole
 * circuits: the LED, the capacitor and the motor, each in Bench's code and in yours. Run on after a restore, a circuit
 * must do exactly what it did the first time, to the last digit.
 */
import { describe, expect, it } from 'vitest';
import { Battery, capture, Circuit, DEFAULTS, enginePolicy, GROUND, Resistor, restore, TICK } from '../../src/index';
import { isWritten, Source } from '../fixtures';
import { implementations } from '../implementations';

describe('Saving state and putting it back', () => {
  it('puts each object back in place: the same object, its fields as they were, ones added since taken away', () => {
    class Heat {
      celsius = 25;
    }
    const heat = new Heat();
    const part: { temperature: number; heat: Heat; history: number[]; extra?: number } = { temperature: 25, heat, history: [1, 2] };
    const saved = capture([part]);
    part.temperature = 90;
    heat.celsius = 90;
    part.history.push(3);
    part.extra = 4;
    restore(saved);
    expect(part.heat).toBe(heat);
    expect(heat.celsius).toBe(25);
    expect(part.temperature).toBe(25);
    expect(part.history).toEqual([1, 2]);
    expect('extra' in part).toBe(false);
  });

  it('sets a field back to the object it held, and never writes to an object that hasn’t changed (a shared constant)', () => {
    const LOW = Object.seal({ a: false, b: false });
    const HIGH = { a: true, b: true };
    const driver = { inputs: LOW };
    const saved = capture([driver]);
    driver.inputs = HIGH;
    restore(saved);
    expect(driver.inputs).toBe(LOW);
    expect(HIGH).toEqual({ a: true, b: true });
  });

  it('keeps maps, sets, holes, typed arrays, functions and errors as they were', () => {
    const key = { id: 'p1' };
    const pulse = () => 1500;
    const failure = new Error('stopped');
    const sparse: number[] = [];
    sparse[3] = 7;
    const state = { map: new Map<object, number>([[key, 1]]), set: new Set([1, 2]), sparse, bytes: new Float64Array([1, 2]), pulse, failure };
    const saved = capture([state]);
    state.map.set(key, 5);
    state.map.set({ id: 'p2' }, 6);
    state.set.add(3);
    state.sparse[1] = 2;
    state.bytes[0] = 9;
    state.pulse = () => 0;
    state.failure = new Error('other');
    restore(saved);
    expect([...state.map]).toEqual([[key, 1]]);
    expect([...state.set]).toEqual([1, 2]);
    expect(1 in state.sparse).toBe(false);
    expect(state.sparse[3]).toBe(7);
    expect([...state.bytes]).toEqual([1, 2]);
    expect(state.pulse).toBe(pulse);
    expect(state.failure).toBe(failure);
  });

  it('leaves alone what the policy says to, and puts some fields back by reference only', () => {
    const solver = { learnt: 1 };
    const answer = { volts: [1] };
    const circuit = { time: 0, solver, last: answer };
    const saved = capture([circuit], (_owner, key) => (key === 'solver' ? 'as-is' : key === 'last' ? 'reference' : undefined));
    circuit.time = 1;
    solver.learnt = 2;
    answer.volts.push(2);
    circuit.last = { volts: [3] };
    restore(saved);
    expect(circuit.time).toBe(0);
    expect(solver.learnt).toBe(2);
    expect(circuit.last).toBe(answer);
    expect(answer.volts).toEqual([1, 2]);
  });

  it('shares what hasn’t changed with the save before', () => {
    const still = { a: 1 };
    const moving = { b: 1 };
    const first = capture([{ still, moving }]);
    moving.b = 2;
    const second = capture([{ still, moving }], undefined, first);
    // The root is a new object each time here; of the rest, only what changed is new.
    expect(second.fresh).toBe(2);
    expect(second.contents[second.objects.indexOf(still)]).toBe(first.contents[first.objects.indexOf(still)]);
  });
});

/** Runs `circuit` on `seconds`, a tick at a time, noting `look()` after each. */
function run(circuit: Circuit, seconds: number, look: () => readonly number[]): (readonly number[])[] {
  const seen: (readonly number[])[] = [];
  for (let t = 0; t < seconds - 1e-9; t += TICK) {
    circuit.step(TICK);
    seen.push(look());
  }
  return seen;
}

/** Runs on, saves, runs on, puts it back and runs on again: the second time must be the first. */
function expectSameAgain(circuit: Circuit, look: () => readonly number[]) {
  run(circuit, 0.2, look);
  circuit.forgetSolver();
  const saved = capture([circuit], enginePolicy);
  const first = run(circuit, 0.3, look);
  restore(saved);
  circuit.forgetSolver();
  const second = run(circuit, 0.3, look);
  expect(second).toEqual(first);
}

describe('Moving a circuit back in time', () => {
  for (const { label, code: Led } of implementations('led')) {
    const written = isWritten(() => {
      const c = new Circuit();
      c.add(new Led('D1', c.node('a'), GROUND));
      c.step(TICK);
    });
    it.runIf(written)(`an LED on a battery, heating up (${label})`, () => {
      const c = new Circuit();
      const top = c.node('top');
      const anode = c.node('anode');
      c.add(new Source('B1', top, GROUND, 9));
      c.add(new Resistor('R1', top, anode, 68));
      const led = c.add(new Led('D1', anode, GROUND));
      expectSameAgain(c, () => [c.time, c.voltage(anode), led.temperature]);
    });
  }

  for (const { label, code: Capacitor } of implementations('capacitor')) {
    const written = isWritten(() => {
      const c = new Circuit();
      c.add(new Capacitor('C1', c.node('a'), GROUND, 1e-3));
      c.step(TICK);
    });
    it.runIf(written)(`a capacitor charging (${label})`, () => {
      const c = new Circuit();
      const top = c.node('top');
      const plus = c.node('plus');
      c.add(new Source('B1', top, GROUND, 5));
      c.add(new Resistor('R1', top, plus, 1000));
      const cap = c.add(new Capacitor('C1', plus, GROUND, 1e-3));
      expectSameAgain(c, () => [c.voltage(plus), cap.held]);
    });
  }

  /** A servo on a battery, given pulses to turn its arm from one end to the other: what moves it. */
  function servoRig(Servo: typeof DEFAULTS.servo) {
    const c = new Circuit();
    const vplus = c.node('V+');
    c.add(new Battery('B1', vplus, GROUND, 5, 0.001));
    const servo = c.add(new Servo('SV1', vplus, GROUND, c.node('SIG')));
    servo.pulse = () => (c.time < 0.25 ? 1000 : 2000);
    return { c, servo };
  }

  for (const { label, code: Servo } of implementations('servo')) {
    const written = isWritten(() => {
      servoRig(Servo).c.step(TICK);
    });
    it.runIf(written)(`a servo turning its arm (${label})`, () => {
      const { c, servo } = servoRig(Servo);
      expectSameAgain(c, () => [servo.angle, c.currentThrough(servo) ?? Number.NaN]);
    });
  }

  for (const { label, code: Axle } of implementations('axle')) {
    const written = isWritten(() => {
      new Axle('A1').steer(90);
    });
    it.runIf(written)(`a steering axle following a servo (${label})`, () => {
      const { c, servo } = servoRig(DEFAULTS.servo);
      const axle = c.add(new Axle('A1'));
      axle.servo = () => servo.angle;
      expectSameAgain(c, () => [axle.left, axle.right]);
    });
  }

  for (const { label, code: Motor } of implementations('motor')) {
    const written = isWritten(() => {
      const c = new Circuit();
      c.add(new Motor('M1', c.node('a'), GROUND));
      c.step(TICK);
    });
    it.runIf(written)(`a motor spinning up (${label})`, () => {
      const c = new Circuit();
      const top = c.node('top');
      c.add(new Source('B1', top, GROUND, 6));
      const motor = c.add(new Motor('M1', top, GROUND));
      expectSameAgain(c, () => [motor.speed, motor.angle, c.currentThrough(motor) ?? Number.NaN]);
    });
  }
});
