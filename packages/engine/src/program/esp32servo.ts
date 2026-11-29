/**
 * The sums the ESP32Servo library (madhephaestus/ESP32Servo 3.2.1, src/ESP32Servo.h and .cpp) does to turn a write()
 * into a pulse, so Bench's Servo sends the same pulse a real board would, rounding and all:
 *
 *   - attach(pin) means attach(pin, 544, 2400): DEFAULT_uS_LOW and DEFAULT_uS_HIGH. A min below 500 or a max above
 *     2500 (MIN_PULSE_WIDTH, MAX_PULSE_WIDTH) is moved to it.
 *   - write(value): under 500 it's an angle, held to 0–180 and mapped onto min–max with Arduino's integer map();
 *     500 and up it's microseconds.
 *   - The pulse is counted in ticks of a 50 Hz (REFRESH_CPS) period split 2^10 ways (DEFAULT_TIMER_WIDTH), cut to a
 *     whole tick, and held between min and max in ticks: write(90) is 75 ticks, 1464.8 µs, not 1472.
 *
 * Kept out of 'bench/arduino', so a program sees only the Servo class.
 */

export const SERVO_MIN_MICROSECONDS = 544;
export const SERVO_MAX_MICROSECONDS = 2400;
/** The narrowest and widest pulse attach() allows, µs. */
const MIN_PULSE_WIDTH = 500;
const MAX_PULSE_WIDTH = 2500;
/** The period the library's tick sums are written for, µs, and its default rate, Hz. */
const REFRESH_USEC = 20000;
const REFRESH_CPS = 50;
export const SERVO_TIMER_BITS = 10;

/** Arduino's map(), as the ESP32 core has it (cores/esp32/WMath.cpp): whole numbers, the division cut towards 0. */
export function arduinoMap(x: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
  const run = inMax - inMin;
  if (run === 0) return -1;
  return Math.trunc(((x - inMin) * (outMax - outMin)) / run) + outMin;
}

/** A C int from a number: the fraction cut off, as passing a double to an int parameter does. */
export const toInt = (value: number) => Math.trunc(value);

/** The pulse range attach(pin, min, max) settles on, µs. */
export function attachRange(min = SERVO_MIN_MICROSECONDS, max = SERVO_MAX_MICROSECONDS): readonly [number, number] {
  return [Math.max(toInt(min), MIN_PULSE_WIDTH), Math.min(toInt(max), MAX_PULSE_WIDTH)];
}

/** usToTicks(): microseconds to whole ticks of the timer. */
export function usToTicks(us: number, bits = SERVO_TIMER_BITS): number {
  return Math.trunc((us / (REFRESH_USEC / 2 ** bits)) * (REFRESH_CPS / 50));
}

/** ticksToUs(): ticks back to microseconds (exactly: the pulse a servo sees). */
export function ticksToUs(ticks: number, bits = SERVO_TIMER_BITS): number {
  return (ticks * (REFRESH_USEC / 2 ** bits)) / (REFRESH_CPS / 50);
}

/** What write(value) asks for, µs, before ticks: an angle under 500, microseconds from 500 up. */
export function writeToMicroseconds(value: number, min: number, max: number): number {
  let v = toInt(value);
  if (v < MIN_PULSE_WIDTH) {
    v = Math.min(180, Math.max(0, v));
    v = arduinoMap(v, 0, 180, min, max);
  }
  return v;
}

/** writeTicks(): the ticks a pulse of `us` comes to, held between min's and max's. */
export function pulseTicks(us: number, min: number, max: number, bits = SERVO_TIMER_BITS): number {
  return Math.min(usToTicks(max, bits), Math.max(usToTicks(min, bits), usToTicks(toInt(us), bits)));
}

/** The pulse a servo gets from write(value) on a Servo attached with `min` and `max`, µs. */
export function pulseForWrite(value: number, min = SERVO_MIN_MICROSECONDS, max = SERVO_MAX_MICROSECONDS, bits = SERVO_TIMER_BITS): number {
  const [low, high] = attachRange(min, max);
  return ticksToUs(pulseTicks(writeToMicroseconds(value, low, high), low, high, bits), bits);
}
