/**
 * The radio link between two ESP32s: how strong one's signal is where the other hears it. Not a part in the circuit:
 * Bench's air (program/air.ts) asks it for every message an ESP32 sends, and the message gets through if what's left
 * is enough for the receiver to make out.
 */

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
 * An ESP32's radio. From the ESP32 Series Datasheet v5.3, tables 5-4 and 5-6: it sends 802.11b at 19.5 dBm (typical;
 * 18.5 to 20.5), and makes out a 1 Mbps signal down to −98 dBm; ESP-NOW sends at 1 Mbps unless told otherwise
 * (ESP-IDF's ESP-NOW guide). It sends on Wi-Fi channel 1, 2.412 GHz, where a station that hasn't joined a network
 * sits. A wall's loss is Bench's estimate, about an inside brick wall's at 2.4 GHz: plasterboard takes off a few dB,
 * concrete ten or more. No antenna gain: the DevKitC's printed antenna is taken as 0 dBi, an estimate too.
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

/** The speed of light, m/s. */
const LIGHT = 299_792_458;

/**
 * Bench's radio link. The signal spreads out as it goes (free space, the Friis equation); near the floor, its
 * reflection off the floor cancels it, so past a crossover distance it falls off with the fourth power of the
 * distance instead of the second (the two-ray model: Rappaport, Wireless Communications, 2nd ed., §4.6); and each wall
 * takes off its loss.
 */
export class RadioLink {
  constructor(
    readonly name: string,
    readonly spec: RadioSpec = ESP32_RADIO,
  ) {}

  /** The signal's strength where it's heard, dBm. */
  strength(path: RadioPath): number {
    const { metres, heights, walls } = path;
    const [high, low] = heights;
    const wavelength = LIGHT / this.spec.frequency;
    // Free space: the straight line between the two antennas, heights and all.
    const direct = Math.hypot(metres, high - low);
    const free = 20 * Math.log10((4 * Math.PI * direct) / wavelength);
    // Near the floor: past the crossover, the floor's reflection takes over. The two meet at the crossover.
    const crossover = (4 * Math.PI * high * low) / wavelength;
    const ground = metres > crossover ? 40 * Math.log10(metres) - 20 * Math.log10(high * low) : -Infinity;
    return this.spec.txPower - Math.max(free, ground) - walls * this.spec.wallLoss;
  }
}
