/**
 * A servo on a board: an ESP32's program sends it pulses through a Servo, and its arm goes where they say, but only
 * when its signal is on that chip's pin, its GND is the chip's, and the chip is running.
 */
import { arduino, ProgramRunner, pulseForWrite, TOWERPRO_SG90, type Program } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { addWire, EMPTY_BOARD, type Board } from '../../builder/board';
import { place } from '../../builder/fixtures';
import { BoardSim } from '../../sim';

/** Where a write(angle) sends the arm: the library's pulse for that angle, read by the servo along its own travel. */
function landsAt(angle: number): number {
  const [low, high] = TOWERPRO_SG90.endPulses;
  const share = (pulseForWrite(angle) - low) / (high - low);
  return Math.min(TOWERPRO_SG90.travelDegrees, Math.max(0, share * TOWERPRO_SG90.travelDegrees));
}

/** Attaches a Servo to GPIO5 and turns it to `angle`. */
const turnTo = (angle: number): Program => {
  const steering = new arduino.Servo();
  return {
    setup() {
      steering.attach(5);
      steering.write(angle);
    },
    loop() {
      // It holds.
    },
  };
};

/** An ESP32 on USB, a servo, and a 4 × AA pack for the servo: wired as asked. */
function servoBoard({ signal = true, grounds = true }: { signal?: boolean; grounds?: boolean } = {}) {
  const chip = place(EMPTY_BOARD, 'esp32', 0, 0);
  const servo = place(chip.board, 'servo', 300, 0);
  const pack = place(servo.board, 'battery', 300, 200, { supply: '4aa' });
  let board: Board = pack.board;
  const wire = (a: string, aPin: string, b: string, bPin: string) => {
    board = addWire(board, { part: a, pin: aPin }, { part: b, pin: bPin });
  };
  wire(pack.id, 'plus', servo.id, 'vcc');
  wire(pack.id, 'minus', servo.id, 'gnd');
  if (grounds) wire(pack.id, 'minus', chip.id, 'gnd2');
  if (signal) wire(chip.id, 'gpio5', servo.id, 'signal');
  return { board, chip: chip.id, servo: servo.id };
}

async function run(program: Program, board: Board, seconds: number) {
  const sim = new BoardSim(() => new ProgramRunner(program));
  sim.sync(board);
  for (let t = 0; t < seconds; t += 1 / 60) await sim.advance(1 / 60);
  return sim;
}

describe('A servo on a board', () => {
  it('turns to where the program’s Servo says, and holds there', async () => {
    const { board, servo, chip } = servoBoard();
    const sim = await run(turnTo(150), board, 1);
    const reading = sim.getSnapshot().parts[servo]?.servo;
    expect(reading?.angle).toBeCloseTo(landsAt(150), 6);
    expect(reading?.moving).toBe(false);
    expect(reading?.signal).toMatchObject({ kind: 'pulses', from: 'U1 GPIO5' });
    // The chip's pin says so too: sending pulses, LOW between them.
    const pin = sim.getSnapshot().parts[chip]?.chip?.pins.gpio5;
    expect(pin?.servo).toBeCloseTo(pulseForWrite(150), 6);
    expect(pin?.mode).toBe('output');
    expect(pin?.high).toBe(false);
  });

  it('doesn’t move with its GND apart from the chip’s, and says so', async () => {
    const { board, servo } = servoBoard({ grounds: false });
    const sim = await run(turnTo(150), board, 0.5);
    const reading = sim.getSnapshot().parts[servo]?.servo;
    expect(reading?.angle).toBe(TOWERPRO_SG90.travelDegrees / 2);
    expect(reading?.signal).toEqual({ kind: 'ground', from: 'U1 GPIO5' });
  });

  it('doesn’t move with its signal unwired, or on a pin the program sends nothing on', async () => {
    const unwired = servoBoard({ signal: false });
    const quiet = await run(turnTo(150), unwired.board, 0.3);
    expect(quiet.getSnapshot().parts[unwired.servo]?.servo?.signal).toEqual({ kind: 'unwired' });
    const wired = servoBoard();
    const idle: Program = {
      loop() {
        // Nothing attached.
      },
    };
    const sim = await run(idle, wired.board, 0.3);
    const reading = sim.getSnapshot().parts[wired.servo]?.servo;
    expect(reading?.signal).toEqual({ kind: 'quiet', from: 'U1 GPIO5' });
    expect(reading?.angle).toBe(TOWERPRO_SG90.travelDegrees / 2);
  });

  it('stops getting pulses when the program writes the pin plainly instead', async () => {
    const { board, servo } = servoBoard();
    const steering = new arduino.Servo();
    const program: Program = {
      async setup() {
        steering.attach(5);
        steering.write(30);
        await arduino.delay(200);
        arduino.digitalWrite(5, arduino.LOW);
      },
      loop() {
        // Nothing more.
      },
    };
    const sim = await run(program, board, 0.5);
    expect(sim.getSnapshot().parts[servo]?.servo?.signal).toEqual({ kind: 'quiet', from: 'U1 GPIO5' });
  });

  it('warns on a supply past what it’s made for', async () => {
    const { board, servo } = servoBoard();
    const nine = { ...board, parts: board.parts.map((p) => (p.kind === 'battery' ? { ...p, props: { supply: '9v' } } : p)) };
    const sim = await run(turnTo(90), nine, 0.2);
    expect(sim.getSnapshot().parts[servo]?.over).toBe(true);
  });
});
