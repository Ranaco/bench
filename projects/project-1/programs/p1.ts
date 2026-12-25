/**
 * This ESP32's program. Bench runs setup() once when the board starts, then loop() over and over, as an Arduino does.
 * Everything comes from 'bench/arduino': pinMode, digitalWrite, digitalRead, analogRead, millis, delay, Serial.
 * A function that waits with `await delay(ms)` is `async`.
 */
import { INPUT, digitalWrite, HIGH, LOW, OUTPUT, pinMode, analogRead, delay } from 'bench/arduino';

const REAR = { ain1: 21, ain2: 4, pwma: 19 };

const FRONT = { bin1: 32, bin2: 2, pwmb: 5 };

type Direction = 'right' | 'left' | 'straight';

type Movement = 'forward' | 'backward' | 'stop';

const DRIVE_KNOB = 33;
const STEER_KNOB = 34;

const STEPS = 10;

export function setup(): void {

  // A section
  pinMode(REAR.ain1, OUTPUT);
  pinMode(REAR.ain2, OUTPUT);
  pinMode(REAR.pwma, OUTPUT);
  digitalWrite(REAR.pwma, HIGH);

  // B section
  pinMode(FRONT.bin1, OUTPUT);
  pinMode(FRONT.bin2, OUTPUT);
  pinMode(FRONT.pwmb, OUTPUT);
  digitalWrite(FRONT.pwmb, HIGH);

  // Power up
  pinMode(18, OUTPUT);
  digitalWrite(18, HIGH);

  // Controls
  pinMode(33, INPUT) 
  pinMode(34, INPUT) 
}

/** A knob from -1 (one end) to +1 (the other). Its middle tenth counts as 0, so centred really is still. */
function knob(pin: number): number {
  const value = (analogRead(pin) - 2047.5) / 2047.5;
  return Math.abs(value) < 0.1 ? 0 : value;
}

export async function loop(): Promise<void> {
  const steer = knob(STEER_KNOB);
  const drive = knob(DRIVE_KNOB);

  // Which way: your own functions.
  direction(steer < 0 ? 'left' : steer > 0 ? 'right' : 'straight');
  move(drive < 0 ? 'backward' : drive > 0 ? 'forward' : 'stop');

  // How much: each motor's PWM pin is HIGH for its share of the 10 steps.
  const frontOn = Math.round(Math.abs(steer) * STEPS);
  const rearOn = Math.round(Math.abs(drive) * STEPS);
  for (let step = 0; step < STEPS; step++) {
    digitalWrite(FRONT.pwmb, step < frontOn ? HIGH : LOW);
    digitalWrite(REAR.pwma, step < rearOn ? HIGH : LOW);
    await delay(1);
  }
}

const direction = (direction: Direction) => {
  switch (direction) {
    case 'right':
      digitalWrite(FRONT.bin1, HIGH);
      digitalWrite(FRONT.bin2, LOW);
      break;
    case 'left':
      digitalWrite(FRONT.bin1, LOW);
      digitalWrite(FRONT.bin2, HIGH);
      break;
    case 'straight':
      digitalWrite(FRONT.bin1, HIGH);
      digitalWrite(FRONT.bin2, HIGH);
      break;
  }
}

const move = (movement: Movement) => {
  switch (movement) {
    case 'forward':
      digitalWrite(REAR.ain1, HIGH);
      digitalWrite(REAR.ain2, LOW);
      break;
    case 'backward':
      digitalWrite(REAR.ain1, LOW);
      digitalWrite(REAR.ain2, HIGH);
      break;
    case 'stop':
      digitalWrite(REAR.ain1, HIGH);
      digitalWrite(REAR.ain2, HIGH);
      break;
  }
}
