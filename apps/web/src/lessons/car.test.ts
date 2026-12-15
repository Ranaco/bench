/**
 * Lesson 11, The car, played the way a learner would: a car built on a chassis (an ESP32 off USB on a 4 × AA pack, a
 * driver, two TT motors with wheels, the right one flipped upside down, a servo and a steering axle), then programs that
 * turn its wheels, drive it straight (once the right motor is flipped in code and the servo trimmed), into the wall,
 * and round the cone and back.
 */
import { arduino, DEFAULTS, ProgramRunner, SteeringAxle, type Program, type Steered } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import type { Board } from '../builder/board';
import { METER_START } from '../builder/meter';
import { BoardSim } from '../sim';
import { SteeringAxle as StubAxle } from '../../../../packages/engine/src/lesson-11-car/axle';
import { carBoard, DRIVER_PINS, motors } from './carFixture';
import { THE_CAR } from './lessons';
import { advance, currentStep } from './progress';

const stepOf = (done: ReadonlySet<string>) => currentStep(THE_CAR, done)?.id;

const { OUTPUT } = arduino;

/** A program: the servo on GPIO13 over the SG90's own range, the driver's pins outputs (its STBY is on 3V3), then `each`. */
function program(each: (steering: arduino.Servo) => Promise<void> | void): Program {
  const steering = new arduino.Servo();
  return {
    setup() {
      steering.attach(13, 1000, 2000);
      for (const pin of DRIVER_PINS) arduino.pinMode(pin, OUTPUT);
    },
    loop: () => each(steering),
  };
}

const IDLE = program(() => undefined);
/** write(92): the library's nearest pulse to the middle, 1504 µs, puts the arm at 90.7° (write(90) gives 87°). */
const TRIM = 92;
const STEER = program((s) => {
  s.write(120);
});
const BOTH_FORWARDS = program((s) => {
  s.write(TRIM);
  motors(1, 1, false);
});
const STRAIGHT = program((s) => {
  s.write(TRIM);
  motors(1, 1, true);
});
/**
 * Out along the room until its back axle is about level with the cone (1.15 m), hard left round it (a half circle on
 * full lock, its middle near the cone), then straight back to the line it started from.
 */
const ROUTE = program(async (s) => {
  s.write(TRIM);
  motors(1, 1, true);
  await arduino.delay(1550);
  s.write(180);
  await arduino.delay(1400);
  s.write(TRIM);
  await arduino.delay(1400);
  motors(0, 0, true);
  await arduino.delay(100000);
});

/** Plays Lesson 11 for `seconds` with `run` on the chip, checking each frame as the page does; Put it back first. */
async function play(board: Board, run: Program, seconds: number, done: ReadonlySet<string> = new Set(), code = DEFAULTS) {
  const sim = new BoardSim(() => new ProgramRunner(run), () => code);
  sim.sync(board);
  sim.resetCar();
  let progress = done;
  for (let t = 0; t < seconds; t += 1 / 60) {
    await sim.advance(1 / 60);
    progress = advance(THE_CAR, progress, { board, snapshot: sim.getSnapshot(), meter: METER_START });
  }
  return { progress, sim };
}

/** A steering axle with only job 1 written: both wheels turned the same. */
class JobOne extends SteeringAxle {
  override steer(servoAngle: number): Steered {
    const angle = servoAngle - this.spec.straight;
    return { left: angle, right: angle };
  }
}

describe('Lesson 11, The car', () => {
  it('is built once the car stands on its wheels on its chassis, its ESP32 off USB and running on the pack', async () => {
    expect(stepOf(new Set())).toBe('build');
    expect(stepOf((await play(carBoard({ usb: 'plugged' }).board, IDLE, 0.5)).progress)).toBe('build');
    expect(stepOf((await play(carBoard().board, IDLE, 0.5)).progress)).toBe('steer');
  });

  it('turns its wheels with the inner one turning more: not with only job 1, whose wheels turn the same', async () => {
    const { board } = carBoard();
    const built = new Set(['build']);
    expect(stepOf((await play(board, STEER, 1, built, { ...DEFAULTS, axle: JobOne })).progress)).toBe('steer');
    const { progress, sim } = await play(board, STEER, 1, built);
    expect(stepOf(progress)).toBe('straight');
    const axle = Object.values(sim.getSnapshot().parts).find((reading) => reading?.axle)?.axle;
    expect(axle?.left).toBeGreaterThan(axle?.right ?? Infinity);
  });

  it('drives a metre straight once the right motor is flipped in code and the servo trimmed: goes round in circles before', async () => {
    const { board } = carBoard();
    const steered = new Set(['build', 'steer']);
    const spun = await play(board, BOTH_FORWARDS, 3, steered);
    expect(stepOf(spun.progress)).toBe('straight');
    // One wheel forwards and the other back: it goes round and round, its front tyres dragged sideways as it does.
    expect(Math.abs(spun.sim.getSnapshot().vehicle?.spin ?? 0)).toBeGreaterThan(0.3);
    const { progress, sim } = await play(board, STRAIGHT, 1.6, steered);
    expect(stepOf(progress)).toBe('wall');
    expect(sim.getSnapshot().vehicle?.distance).toBeGreaterThan(1);
  });

  it('spins its back wheels against the far wall, its motors drawing far less than their stall current', async () => {
    const { board, ids } = carBoard();
    const { progress, sim } = await play(board, STRAIGHT, 5, new Set(['build', 'steer', 'straight']));
    expect(stepOf(progress)).toBe('cone');
    const amps = Math.abs(sim.getSnapshot().parts[ids.left]?.amps ?? 0);
    expect(amps).toBeGreaterThan(0.2);
    expect(amps).toBeLessThan(0.5);
  });

  it('keeps its ESP32 running into the wall with Wi-Fi on, as Lesson 12 has it: the radio’s extra draw doesn’t brown it out', async () => {
    const { board, ids } = carBoard();
    const listening: Program = {
      async setup() {
        await STRAIGHT.setup?.();
        arduino.WiFi.mode(arduino.WIFI_STA);
      },
      loop: () => STRAIGHT.loop(),
    };
    const { sim } = await play(board, listening, 5, new Set(['build', 'steer', 'straight']));
    const chip = sim.getSnapshot().parts[ids.chip]?.chip;
    expect(chip?.power.state).toBe('running');
    expect(chip?.power.brownouts).toBe(0);
    // Its radio on: drawing the listening current, not the running one.
    expect(chip?.supplyAmps).toBeGreaterThan(0.09);
  });

  it('builds and drives with steer() still to write: the axle isn’t on the car yet, so its wheels point straight', async () => {
    const { board, ids } = carBoard();
    const { progress, sim } = await play(board, STRAIGHT, 1.6, new Set(), { ...DEFAULTS, axle: StubAxle });
    expect(stepOf(progress)).toBe('steer');
    const snapshot = sim.getSnapshot();
    expect(snapshot.notWritten.map((missing) => missing.part)).toContain(board.parts.find((part) => part.id === ids.axle)?.label);
    expect(snapshot.vehicle?.distance).toBeGreaterThan(1);
    expect(Math.abs(snapshot.vehicle?.pose.heading ?? 1)).toBeLessThan(0.05);
  });

  it('runs the route again from its start when the car is put back', async () => {
    const { board } = carBoard();
    const { sim } = await play(board, ROUTE, 6, new Set(['build', 'steer', 'straight', 'wall']));
    sim.resetCar();
    for (let t = 0; t < 6; t += 1 / 60) await sim.advance(1 / 60);
    const vehicle = sim.getSnapshot().vehicle;
    expect(vehicle?.course.round).toBeGreaterThan(Math.PI);
    expect(vehicle?.pose.x).toBeLessThan(0.7);
  });

  it('goes round the cone and back across its start line, on a program of timed moves', async () => {
    const { board } = carBoard();
    const { progress, sim } = await play(board, ROUTE, 6, new Set(['build', 'steer', 'straight', 'wall']));
    const vehicle = sim.getSnapshot().vehicle;
    expect(vehicle?.course.round).toBeGreaterThan(Math.PI);
    expect(vehicle?.hits).toBe(0);
    expect(currentStep(THE_CAR, progress)).toBeUndefined();
  });
});
