import { TOWERPRO_SG90 } from '@bench/engine';
import type { ServoSignal } from '../../sim';
import { amps, volts, type KindView } from '../view';
import { SERVO_SHEET } from './sheet';
import { LiveServoArm, ServoIcon, ServoSymbol } from './symbol';

const degrees = (angle: number) => `${String(Math.round(angle))}°`;

/** What reaches its signal pin, in words. */
function signalText(signal: ServoSignal): string {
  switch (signal.kind) {
    case 'pulses':
      return `${(signal.microseconds / 1000).toFixed(2)} ms pulses, from ${signal.from}`;
    case 'quiet':
      return `from ${signal.from}, but no pulses: attach a Servo to that pin in the program`;
    case 'ground':
      return `from ${signal.from}, but its GND isn’t that board’s: join the grounds`;
    case 'unwired':
      return 'not wired to an ESP32 pin';
  }
}

export const servoView: KindView = {
  rows: (_part, reading) => {
    const servo = reading.servo;
    if (!servo) return [];
    const doing =
      servo.target === undefined ? 'not driven: it stays where it is' : servo.moving ? `turning to ${degrees(servo.target)}` : 'holding';
    return [
      ['Arm', `${degrees(servo.angle)} · ${doing}`],
      ['Signal', signalText(servo.signal)],
      ['V+ to GND', volts(servo.supplyVolts)],
      ['Drawing', amps(reading.amps)],
      ['Rated for', `${String(TOWERPRO_SG90.ratedVolts)} V · ${String(TOWERPRO_SG90.travelDegrees)}° of travel`],
    ];
  },
  state: (reading) =>
    reading.servo?.starved
      ? `Too little supply to turn: under the ${String(TOWERPRO_SG90.minVolts)} V Bench gives it to work at all.`
      : undefined,
  overWarning: () =>
    `Its supply is past the ${String(TOWERPRO_SG90.maxVolts)} V it’s made for. Bench doesn’t model the damage, so it only warns: give it 4 × AA, or 5 V.`,
  sheet: () => SERVO_SHEET,
  Symbol: ServoSymbol,
  Icon: ServoIcon,
  label: (part) => [part.label, TOWERPRO_SG90.model],
  Actuator: LiveServoArm,
};
