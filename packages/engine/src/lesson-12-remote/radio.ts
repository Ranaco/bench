import { NotWrittenYet } from '../types';

const FILE = 'packages/engine/src/lesson-12-remote/radio.ts';

/** An ESP32's radio, as ESP-NOW uses it. */
export interface RadioSpec {
  /** What it is. */
  readonly model: string;
  /** What it sends at, dBm. */
  readonly txPower: number;
  /** The weakest signal it can still make out, dBm, at ESP-NOW's rate. */
  readonly sensitivity: number;
  /** The frequency it sends on, Hz. */
  readonly frequency: number;
  /** What each wall between the two takes off the signal, dB. */
  readonly wallLoss: number;
}

/**
 * An ESP32's radio, from its datasheet (v5.3): it sends at 19.5 dBm, and makes out a signal down to −98 dBm at
 * ESP-NOW's 1 Mbps. Channel 1 is 2.412 GHz. A wall's 6 dB is Bench's estimate (packages/engine/src/parts/radio.ts
 * says more).
 */
export const ESP32_RADIO: RadioSpec = {
  model: 'ESP32 (Espressif datasheet v5.3)',
  txPower: 19.5,
  sensitivity: -98,
  frequency: 2.412e9,
  wallLoss: 6,
};

/** The way between two antennas. */
export interface RadioPath {
  /** How far apart they are, along the floor, m. */
  readonly metres: number;
  /** Each antenna's height above the floor, m. */
  readonly heights: readonly [number, number];
  /** How many walls are between them. */
  readonly walls: number;
}

/**
 * Radio link: your twelfth part, the air between your remote and your car.
 *
 * An ESP32 sends a message as a radio wave, and another hears it only if
 * enough of it arrives. dBm measures power on a log scale: 0 dBm is a
 * milliwatt, every 10 dB is ten times more or less. The ESP32 sends at
 * this.spec.txPower (19.5 dBm, about 90 mW) and makes out anything down
 * to this.spec.sensitivity (−98 dBm, about a ten-thousandth of a millionth
 * of a milliwatt). Everything in between is what the way can lose.
 *
 * Your job is strength(path): the signal's strength where it's heard, in
 * dBm: this.spec.txPower minus everything lost on the way. The path has
 * metres (how far apart, along the floor), heights (each antenna's height
 * above the floor, m) and walls (how many walls are between).
 *
 * Your three jobs, in this order.
 *
 *   1. Free space. A wave spreads out as it goes, so the farther, the
 *      weaker. The loss, in dB, over the straight line between the two
 *      antennas:
 *        loss = 20 × log10(4π × distance ÷ wavelength)
 *      with wavelength = 299,792,458 ÷ this.spec.frequency (the speed of
 *      light over the frequency: about 12 cm) and distance the straight
 *      line: Math.hypot(metres, one height − the other). Return
 *      txPower − loss. Guess first: how far could two ESP32s hear each
 *      other with nothing else in the way? Work it out.
 *
 *   2. Near the floor. Your car's antenna is a few cm off the floor, and
 *      the floor reflects the wave: far enough away, the reflection
 *      arrives almost exactly out of step with the direct wave and cancels
 *      most of it. Past the crossover distance
 *        crossover = 4π × one height × the other ÷ wavelength
 *      the loss is instead
 *        loss = 40 × log10(metres) − 20 × log10(one height × the other)
 *      (it grows with the fourth power of the distance, not the second).
 *      At the crossover the two losses are the same, so the larger of the
 *      two is always the right one. This is the two-ray model.
 *
 *   3. Walls. Each wall between takes this.spec.wallLoss off as well.
 *
 * Check yourself
 *   pnpm test:watch   the radio tests go from "todo" to passing, job by job
 *   pnpm dev          then open Lesson 12
 */
export class RadioLink {
  constructor(
    readonly name: string,
    readonly spec: RadioSpec = ESP32_RADIO,
  ) {}

  /** Your job: the signal's strength where it's heard, dBm, along `path`. */
  strength(path: RadioPath): number {
    throw new NotWrittenYet(this.name, FILE);
  }
}
