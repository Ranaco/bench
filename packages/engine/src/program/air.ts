import type { RadioModel } from '../models/contracts';
import type { RadioPath } from '../parts/radio';
import { NotWrittenYet } from '../types';
import { BROADCAST } from './address';
import type { Machine } from './machine';

/** Where a chip's antenna is: across the floor, m, and its height above it, m. */
export interface Antenna {
  readonly x: number;
  readonly y: number;
  readonly height: number;
}

/** Where the chips are, for the air: Bench's board, or a test, says. */
export interface Places {
  /** Where `chip`'s antenna is now. */
  antenna(chip: Machine): Antenna;
  /** How many walls are between two chips. */
  walls(a: Machine, b: Machine): number;
}

/**
 * How much a message's strength wanders from one to the next, dB: the standard deviation of log-normal shadowing
 * (the spread of measured strengths about a path-loss model). Bench's estimate, not from a source: indoor
 * measurements spread by several dB.
 */
export const FADING_DB = 4;

/** The nearest Bench works the link out at, m: closer, the two antennas are in each other's near field. */
export const NEAREST = 0.2;

/** What the air made of one message: for the readouts and the tests. */
export interface Hearing {
  readonly from: string;
  readonly to: string;
  /** Its strength where it arrived, dBm, whole, as rx_ctrl.rssi has it: the link's, give or take its fading. */
  readonly rssi: number;
  readonly heard: boolean;
}

/**
 * The air between a board's ESP32s: after every chip has had its turn in a tick, each message sent goes to the chip
 * it's for (or every chip, sent to FF:FF:FF:FF:FF:FF) that's listening, if it arrives strong enough to make out. Its
 * strength is the radio link's (yours from Lesson 12, or Bench's) along the way between them, give or take a fading
 * drawn for each message from a seeded sequence: the same run twice is the same. The sender learns at its next turn
 * whether its peer said it got it: a message sent to one chip is acknowledged if it arrived (Bench takes the
 * acknowledgement back as heard whenever the message was); one sent to all always counts as sent (Bench's
 * assumption). Bench sends each message once: a real ESP32 tries a message to one chip again a few times
 * (Espressif says it does, not how many).
 */
export class Air {
  /** The last message's hearing between each pair, "from>to": for the readouts. */
  readonly heard = new Map<string, Hearing>();
  /** The link wasn't written yet the last time it was asked: nothing gets through until it is. */
  unwritten: NotWrittenYet | undefined;
  /**
   * The link failed the last time it was asked: its strength() threw, or gave something other than a number. Nothing
   * gets through until it's fixed; the circuit carries on, and Bench shows this beside the chips.
   */
  failed: string | undefined;
  private state: number;

  constructor(
    /** The radio link to ask, for a message from `from`: the sender's code, asked for each time, as it can change. */
    private readonly link: (from: Machine) => RadioModel,
    public places: Places,
    seed = 0x5eed,
  ) {
    this.state = seed >>> 0;
  }

  /** Carries every message the chips sent this tick. In the chips' own order, so it's the same every run. */
  deliver(chips: readonly Machine[]): void {
    for (const sender of chips) {
      for (const { to, bytes } of sender.takeOutbox()) {
        const toAll = to === BROADCAST;
        let got = false;
        for (const receiver of chips) {
          if (receiver === sender || !receiver.listening || (!toAll && receiver.mac !== to)) continue;
          const arrived = this.arrival(sender, receiver);
          if (!arrived) continue;
          const { rssi, heard } = arrived;
          this.heard.set(`${sender.mac}>${receiver.mac}`, { from: sender.mac, to: receiver.mac, rssi, heard });
          if (!heard) continue;
          receiver.receive({ kind: 'received', from: sender.mac, bytes, rssi });
          got = true;
        }
        sender.receive({ kind: 'sent', to, bytes, ok: toAll || got });
      }
    }
  }

  /** The way between two chips, as the link takes it. */
  path(a: Machine, b: Machine): RadioPath {
    const from = this.places.antenna(a);
    const to = this.places.antenna(b);
    return {
      metres: Math.max(NEAREST, Math.hypot(to.x - from.x, to.y - from.y)),
      heights: [from.height, to.height],
      walls: this.places.walls(a, b),
    };
  }

  /**
   * One message's strength where it arrives, dBm, whole, and whether the receiver makes it out (at its sensitivity or
   * stronger); undefined while the link isn't written, or failed.
   */
  private arrival(from: Machine, to: Machine): { readonly rssi: number; readonly heard: boolean } | undefined {
    let strength: unknown;
    let sensitivity: number;
    try {
      strength = this.link(from).strength(this.path(from, to));
      sensitivity = this.link(to).spec.sensitivity;
      this.unwritten = undefined;
    } catch (error) {
      if (error instanceof NotWrittenYet) {
        this.unwritten = error;
        this.failed = undefined;
      } else this.failed = `Your radio link's strength() failed: ${error instanceof Error ? error.message : String(error)}`;
      return undefined;
    }
    // −Infinity is a fair answer (nothing arrives); anything else that isn't a number isn't.
    if (typeof strength !== 'number' || Number.isNaN(strength) || strength === Infinity) {
      this.failed = `Your radio link's strength() gave ${typeof strength === 'number' ? String(strength) : `a ${typeof strength}`}, not a number of dBm.`;
      return undefined;
    }
    this.failed = undefined;
    if (strength === -Infinity) return undefined;
    const rssi = Math.round(strength + FADING_DB * this.normal());
    return { rssi, heard: rssi >= sensitivity };
  }

  /** A draw from the standard normal distribution (Box–Muller), from the seeded sequence. */
  private normal(): number {
    const u = 1 - this.uniform();
    const v = this.uniform();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** The next number from 0 up to 1 (mulberry32). */
  private uniform(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
