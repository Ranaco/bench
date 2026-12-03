/**
 * Lesson 10, Steering, played the way a learner would: a servo on an ESP32's 5V pin and GPIO18, centred, swung end to
 * end, steered by the knob on GPIO34, then held between two limits; with Bench's servo, and with one whose aim() has
 * only job 1 written.
 */
import { arduino, DEFAULTS, ProgramRunner, ServoMotor, type Program } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { addWire, EMPTY_BOARD, type Board } from '../builder/board';
import { place } from '../builder/fixtures';
import { METER_START } from '../builder/meter';
import { BoardSim } from '../sim';
import { STEERING } from './lessons';
import { advance, currentStep } from './progress';

const stepOf = (done: ReadonlySet<string>) => currentStep(STEERING, done)?.id;

/** Plays Lesson 10 against `board` for `seconds`, checking each frame as the page does. */
async function play(sim: BoardSim, board: Board, seconds: number, done: ReadonlySet<string> = new Set()) {
  sim.sync(board);
  let progress = done;
  for (let t = 0; t < seconds; t += 1 / 60) {
    await sim.advance(1 / 60);
    progress = advance(STEERING, progress, { board, snapshot: sim.getSnapshot(), meter: METER_START });
  }
  return progress;
}

/** An ESP32 on USB with a servo on its 5V, GND and GPIO18 (unless `signal` is false), and a knob turned to `turn`. */
function servoBoard({ turn = 0.5, knob = true, signal = true }: { turn?: number; knob?: boolean; signal?: boolean } = {}) {
  const chip = place(EMPTY_BOARD, 'esp32', 0, 0);
  const servo = place(chip.board, 'servo', 300, 0);
  let board: Board = servo.board;
  const wire = (a: string, aPin: string, b: string, bPin: string) => {
    board = addWire(board, { part: a, pin: aPin }, { part: b, pin: bPin });
  };
  wire(chip.id, 'v5', servo.id, 'vcc');
  wire(chip.id, 'gnd2', servo.id, 'gnd');
  if (signal) wire(chip.id, 'gpio18', servo.id, 'signal');
  if (knob) {
    const k = place(board, 'knob', -300, 0, { turn });
    board = k.board;
    wire(k.id, 'a', chip.id, 'gnd');
    wire(k.id, 'b', chip.id, 'v3');
    wire(k.id, 'wiper', chip.id, 'gpio34');
  }
  return { board, servo: servo.id };
}

/** A program with one Servo on GPIO18, attached over `range` (the library's own unless given), doing `each` in loop(). */
function program(range: readonly [number, number] | undefined, each: (steering: arduino.Servo) => Promise<void> | void, first?: (steering: arduino.Servo) => void): Program {
  const steering = new arduino.Servo();
  return {
    setup() {
      if (range) steering.attach(18, range[0], range[1]);
      else steering.attach(18);
      first?.(steering);
    },
    loop: () => each(steering),
  };
}

const OWN_RANGE = [1000, 2000] as const;
const HOLD = () => undefined;
const centre = (range?: readonly [number, number]) => program(range, HOLD, (s) => {
  s.write(90);
});
const SWEEP = program(OWN_RANGE, async (s) => {
  s.write(0);
  await arduino.delay(1000);
  s.write(180);
  await arduino.delay(1000);
});
const steerBy = (limits?: readonly [number, number]) =>
  program(OWN_RANGE, async (s) => {
    const angle = arduino.map(arduino.analogRead(34), 0, 4095, 0, 180);
    s.write(limits ? arduino.constrain(angle, limits[0], limits[1]) : angle);
    await arduino.delay(20);
  });
const mappedInto = (low: number, high: number) =>
  program(OWN_RANGE, async (s) => {
    s.write(arduino.map(arduino.analogRead(34), 0, 4095, low, high));
    await arduino.delay(20);
  });

const running = (p: Program) => new BoardSim(() => new ProgramRunner(p));

describe('Lesson 10, Steering', () => {
  it('ticks “wire” once the servo gets pulses, and not “middle” on the library’s own range: write(90) is about 84°', async () => {
    const { board, servo } = servoBoard({ knob: false });
    const sim = running(centre());
    expect(stepOf(await play(sim, board, 1))).toBe('middle');
    expect(sim.getSnapshot().parts[servo]?.servo?.angle).toBeCloseTo(83.67, 1);
  });

  it('a servo with its signal unwired doesn’t tick “wire”', async () => {
    const { board } = servoBoard({ knob: false, signal: false });
    expect(stepOf(await play(running(centre(OWN_RANGE)), board, 1))).toBe('wire');
  });

  it('ticks “middle” with attach(18, 1000, 2000): write(90) is about 87°', async () => {
    const { board, servo } = servoBoard({ knob: false });
    const sim = running(centre(OWN_RANGE));
    expect(stepOf(await play(sim, board, 1))).toBe('turn');
    expect(sim.getSnapshot().parts[servo]?.servo?.angle).toBeCloseTo(87.19, 1);
  });

  it('ticks “turn” while it swings end to end, and not while it only holds in the middle', async () => {
    const before = new Set(['wire', 'middle']);
    const { board } = servoBoard({ knob: false });
    expect(stepOf(await play(running(centre(OWN_RANGE)), board, 2.5, before))).toBe('turn');
    expect(stepOf(await play(running(SWEEP), board, 2.5, before))).toBe('knob');
  });

  it('needs job 2 for “turn”: with job 1 alone the arm jumps there, and is never seen turning', async () => {
    /** Job 1 only: straight to where the pulse says. */
    class JobOne extends ServoMotor {
      override aim(microseconds: number): number {
        const [low, high] = this.spec.endPulses;
        return ((microseconds - low) / (high - low)) * this.spec.travelDegrees;
      }
    }
    const { board } = servoBoard({ knob: false });
    const steps = (p: Program) => new BoardSim(() => new ProgramRunner(p), () => ({ ...DEFAULTS, servo: JobOne }));
    expect(stepOf(await play(steps(centre(OWN_RANGE)), board, 1))).toBe('turn');
    expect(stepOf(await play(steps(SWEEP), board, 2.5, new Set(['wire', 'middle'])))).toBe('turn');
  });

  it('ticks “knob” when the arm follows the knob, and not for a program that only holds it in the middle', async () => {
    const before = new Set(['wire', 'middle', 'turn']);
    const turned = servoBoard({ turn: 0.25 });
    expect(stepOf(await play(running(centre(OWN_RANGE)), turned.board, 1, before))).toBe('knob');
    const sim = running(steerBy());
    expect(stepOf(await play(sim, turned.board, 1, before))).toBe('limits');
    // The knob a quarter of the way round reads about 850 of 4095: about 37°.
    expect(sim.getSnapshot().parts[turned.servo]?.servo?.angle).toBeGreaterThan(30);
    expect(sim.getSnapshot().parts[turned.servo]?.servo?.angle).toBeLessThan(40);
  });

  it('with the knob in the middle, “knob” waits: the arm has to be steered somewhere', async () => {
    const before = new Set(['wire', 'middle', 'turn']);
    const { board } = servoBoard({ turn: 0.5 });
    expect(stepOf(await play(running(steerBy()), board, 1, before))).toBe('knob');
  });

  it('ticks “limits” with constrain() or with map() into the limits, at either end, and not without a limit', async () => {
    const before = new Set(['wire', 'middle', 'turn', 'knob']);
    for (const turn of [0, 1]) {
      const { board, servo } = servoBoard({ turn });
      expect(stepOf(await play(running(steerBy()), board, 1, before)), `no limit, knob at ${String(turn)}`).toBe('limits');
      const limited = running(steerBy([60, 120]));
      expect(stepOf(await play(limited, board, 1, before)), `constrain(), knob at ${String(turn)}`).toBeUndefined();
      const angle = limited.getSnapshot().parts[servo]?.servo?.angle ?? Number.NaN;
      expect(Math.abs(angle - (turn === 0 ? 60 : 120))).toBeLessThan(4);
      expect(stepOf(await play(running(mappedInto(60, 120)), board, 1, before)), `map() into the limits, knob at ${String(turn)}`).toBeUndefined();
    }
  });

  it('plays through from an empty start: each program in turn, on one board', async () => {
    const { board } = servoBoard({ turn: 0.25 });
    let done: ReadonlySet<string> = new Set();
    done = await play(running(centre()), board, 1, done);
    done = await play(running(centre(OWN_RANGE)), board, 1, done);
    done = await play(running(SWEEP), board, 2.5, done);
    done = await play(running(steerBy()), board, 1, done);
    expect(stepOf(done)).toBe('limits');
    const { board: atEnd } = servoBoard({ turn: 1 });
    done = await play(running(steerBy([60, 120])), atEnd, 1, done);
    expect(stepOf(done)).toBeUndefined();
  });
});
