import { Circuit, TICK } from '../circuit';
import type { Esp32Model } from '../models/contracts';
import type { ChipPower } from '../parts/esp32';
import { NotWrittenYet, type Node, type Unwritten } from '../types';
import { adcReading, type AdcUnit } from './adc';
import { addressFor, BROADCAST } from './address';
import type { Delivery, Snapshot, Writes } from './runner';

/** Where the program runs: Bench's own thread, or a worker. Either way: is it due, and run it against a snapshot. */
export interface ProgramTransport {
  due(millis: number): boolean;
  resume(snapshot: Snapshot): Promise<Writes>;
}

/** One pin over a stretch of ticks, as a meter would show it. */
export interface PinAverage {
  /** Average volts against the chip's GND. */
  readonly volts: number;
  /** Average amps out of the pin, by your pin's current(). */
  readonly amps: number;
  /** The share of the ticks it spent driving HIGH, 0 to 1. */
  readonly highShare: number;
  /** How many times it went between driving HIGH and not. */
  readonly switches: number;
}

/** Every pin over the ticks since the last ask, and the chip's supply over the same ticks. */
export interface Averages {
  readonly seconds: number;
  /** By GPIO number. */
  readonly pins: ReadonlyMap<number, PinAverage>;
  /** Average amps out of the 3V3 supply. */
  readonly supplyAmps: number;
}

/** What the ESP32's brownout handler prints before it resets the chip (ESP-IDF, as Arduino runs it). */
export const BROWNOUT_MESSAGE = 'Brownout detector was triggered';

/** What a chip's radio has done since the program last started: for the readouts. */
export interface RadioLog {
  /** Messages it sent, and how many of those its peers said they got. */
  sent: number;
  delivered: number;
  /** Messages it heard. */
  heard: number;
  /** The last one it heard: who from, how strong (dBm), and when (s, the circuit's time). */
  last: { readonly from: string; readonly rssi: number; readonly at: number } | undefined;
  /** How each message it sent in the last second went, oldest first: when it was told (s), and whether it got there. */
  recent: { readonly at: number; readonly ok: boolean }[];
}

/** How far back RadioLog.recent goes, s. */
export const RADIO_RECENT = 1;

/** A pin the program read while it could have read either way. */
export interface FloatingRead {
  readonly millis: number;
  readonly pin: number;
}

/**
 * A circuit with a microcontroller in it, running a program. Time moves in the circuit's 1 ms ticks: each tick the
 * circuit is solved first, then, if the program is due, it runs against what the pins read at that moment, and what
 * it writes (a pin set HIGH, a pull-up switched on) takes effect from the next tick. A solve that doesn't move time
 * on (an edit, a button pressed) never runs it, and neither does one that didn't settle.
 *
 * The program runs only while the chip does. Its supply sagging resets the chip: every pin an input again, and
 * whatever the program was in the middle of is gone. Once the chip has started up again, so has the program, from
 * setup(), with millis() back near 0; what it printed before stays in the Serial Monitor.
 */
export class Machine {
  /** Everything the program has printed. */
  serial = '';
  /** Each read of a pin that could have gone either way. */
  readonly floating: FloatingRead[] = [];
  /** The pins the program has read with analogRead(). */
  readonly analogPins = new Set<number>();
  /** ADC2 pins the program read with analogRead() while Wi-Fi had them (each read gave 0). */
  readonly blockedPins = new Set<number>();
  /** The pins on ADC2, which Wi-Fi takes while it's on. */
  private readonly adc2: readonly number[];
  /** The chip's own Wi-Fi address: from its part's id (see addressFor), so it keeps it, as a real one does. */
  readonly mac: string;
  /** Wi-Fi on, and ESP-NOW started: as the program last said, from the tick after. */
  wifi = false;
  espnow = false;
  /** What its radio has done since the program last started. */
  radioLog: RadioLog = { sent: 0, delivered: 0, heard: 0, last: undefined, recent: [] };
  /** Messages sent this tick, for the air to carry once every chip has had its turn. */
  private outbox: { readonly to: string; readonly bytes: readonly number[] }[] = [];
  /** What's arrived over the air for the program's next turn. */
  private inbox: Delivery[] = [];
  /** What stopped the program, once something has: a mistake, a crash. It doesn't run again, until the chip resets. */
  failure: unknown;
  private pending = 0;
  /** When this run of the program started, s: millis() counts from here. */
  private startedAt: number;
  /** The chip's power and brownouts as last seen, to notice a change. */
  private seenPower: ChipPower | undefined;
  private seenBrownouts: number;
  /** Set by a reset: the program starts again once the chip runs. */
  private resetPending = false;
  /** Whether this run has been given a turn yet. */
  private started = false;
  /** Which run of the program this is: anything a run left unfinished is dropped once the next begins. */
  private run = 0;
  /**
   * The program's last pinMode() and digitalWrite() calls, waiting for the next tick's solve. Made as it begins, not
   * as the program writes them, so between ticks every pin still is what the circuit was last solved with: a pin
   * just set HIGH, with the voltage from while it was LOW, would seem to push 194 mA.
   */
  private queued: Pick<Writes, 'modes' | 'levels' | 'servos'> = { modes: [], levels: [], servos: [] };
  /**
   * The pins sending servo pulses, and each pulse's width in µs, by GPIO number. A pulse of 1 or 2 ms can't show in
   * a circuit solved once a millisecond, so the pin itself stays LOW between them as far as the circuit goes, and a
   * servo reads the width from here (see pulse()).
   */
  private readonly pulses = new Map<number, number>();
  /** Each pin's sums over the ticks since takeAverages() last ran, by GPIO number, and how many ticks. */
  private readonly sums = new Map<number, { volts: number; amps: number; high: number; switches: number }>();
  private sampled = 0;
  private supplySum = 0;
  /** Whether each pin was driving HIGH last tick, to count its switches. */
  private readonly wasHigh = new Map<number, boolean>();

  constructor(
    readonly circuit: Circuit,
    readonly chip: Esp32Model,
    private program: ProgramTransport,
    /** Which converter each pin that analogRead() can read is on. */
    readonly adc: Readonly<Partial<Record<number, AdcUnit>>> = {},
    /** A fresh run of the same program, for after a reset: without one, it carries on where it was. */
    private readonly restart?: () => ProgramTransport,
  ) {
    // A program starts as one uploaded to a real board does, from a reset: every pin an input again, and Wi-Fi off,
    // whatever a program before it left on.
    this.mac = addressFor(chip.name);
    this.adc2 = Object.entries(adc).flatMap(([pin, unit]) => (unit === 2 ? [Number(pin)] : []));
    this.resetPins();
    this.resetRadio();
    this.startedAt = circuit.time;
    this.seenPower = chip.power;
    this.seenBrownouts = chip.brownouts;
  }

  /** The width of the servo pulses `gpio` is sending, µs; undefined while it sends none. */
  pulse(gpio: number): number | undefined {
    return this.pulses.get(gpio);
  }

  /** The pins sending servo pulses right now, by GPIO number, with each pulse's width in µs. */
  get servoPins(): ReadonlyMap<number, number> {
    return this.pulses;
  }

  /** Every pin an input again, as a reset leaves them, and no servo pulses. */
  private resetPins(): void {
    this.pulses.clear();
    let changed = false;
    for (const gpio of this.chip.pins.values()) {
      if (gpio.mode !== 'input' || gpio.high) changed = true;
      gpio.mode = 'input';
      gpio.high = false;
    }
    if (changed) this.circuit.changed();
  }

  /**
   * Follows the chip's power since the last tick. A brownout prints its message and resets: the pins, what the
   * program had written for the next tick, and anything it was still doing. Once the chip runs again, so does the
   * program, from the top.
   */
  private followPower(): void {
    const power = this.chip.power;
    const brownedOut = this.chip.brownouts > this.seenBrownouts;
    const wentDown = this.seenPower === 'running' && power !== 'running';
    this.seenPower = power;
    this.seenBrownouts = this.chip.brownouts;
    if (brownedOut) this.print(`${this.serial === '' || this.serial.endsWith('\n') ? '' : '\n'}${BROWNOUT_MESSAGE}\n`);
    if (brownedOut || wentDown || (power !== 'running' && !this.resetPending)) {
      this.resetPending = true;
      this.queued = { modes: [], levels: [], servos: [] };
      this.run++;
      this.resetPins();
      this.resetRadio();
    }
    if (power !== 'running' || !this.resetPending) return;
    this.resetPending = false;
    if (this.started && this.restart) this.program = this.restart();
    this.started = false;
    this.failure = undefined;
    this.radioLog = { sent: 0, delivered: 0, heard: 0, last: undefined, recent: [] };
    // This tick is the new run's first, as a fresh start's is: setup() sees millis() at 1, as it does then.
    this.startedAt = this.circuit.time - TICK;
  }

  private print(text: string): void {
    // The last 20,000 characters: enough to scroll back through, without growing forever.
    this.serial = (this.serial + text).slice(-20000);
  }

  /**
   * The jobs on your pin still to write: until all three are, the program doesn't run. The circuit only ever calls
   * stamp(); read() and current() are tried here, so the your-turn card can name them.
   */
  unwritten(): Unwritten[] {
    const missing: Unwritten[] = this.circuit.notWritten.filter((m) => m.part === this.chip.name);
    const gpio = this.chip.pins.values().next().value;
    if (!gpio) return missing;
    const atRest = { time: 0, dt: TICK, ambient: 25, voltage: () => 0, across: () => 0, branchCurrent: () => 0 };
    for (const [method, run] of [
      ['read', () => gpio.read(0, 0)],
      ['current', () => gpio.current(atRest)],
    ] as const) {
      try {
        run();
      } catch (error) {
        if (!(error instanceof NotWrittenYet)) throw error;
        missing.push({ part: this.chip.name, method, file: error.file });
      }
    }
    return missing;
  }

  /** Advances `dt` seconds of circuit time, a tick at a time, running the program wherever it's due. */
  async step(dt: number): Promise<void> {
    this.pending += Math.max(dt, 0);
    const due = Math.floor(this.pending / TICK + 1e-9);
    this.pending = Math.max(0, this.pending - due * TICK);
    for (let i = 0; i < due; i++) {
      this.beforeTick();
      const { converged } = this.circuit.step(TICK);
      await this.afterTick(converged);
      // On its own, with no air to carry them: nothing it sends gets anywhere.
      this.sendNowhere();
    }
  }

  /** Just before a tick's solve: the pins as the program last set them. */
  beforeTick(): void {
    this.setPins();
  }

  /** Just after a tick's solve: the pins sampled, and the program run if it's due, against what they read now. */
  async afterTick(converged: boolean): Promise<void> {
    if (!converged || this.unwritten().length > 0) return;
    this.followPower();
    if (this.failure !== undefined) return;
    this.sample();
    if (this.chip.power !== 'running') return;
    const millis = Math.round((this.circuit.time - this.startedAt) * 1000);
    // Something over the air wakes it, for its callbacks, even mid-delay().
    if (!this.program.due(millis) && this.inbox.length === 0) return;
    const run = this.run;
    this.started = true;
    const inbox = this.inbox;
    this.inbox = [];
    try {
      const writes = await this.program.resume({ ...this.snapshot(millis), inbox });
      if (run === this.run) this.apply(millis, writes);
    } catch (error) {
      if (run === this.run) this.failure = error;
    }
  }

  /** What every pin reads right now, by your pin's read(), and what analogRead() would give. */
  snapshot(millis: number): Snapshot {
    const pins: Record<number, Snapshot['pins'][number]> = {};
    const analog: Record<number, number> = {};
    const gpios = [...this.chip.pins];
    // Every pin's resistance to the chip's GND, from one elimination.
    const ohmsOf = this.circuit.resistancesBetween(gpios.map(([, gpio]) => [gpio.pin, this.chip.gnd] as const));
    for (const [i, [number, gpio]] of gpios.entries()) {
      const volts = this.circuit.across(gpio.pin, this.chip.gnd);
      const ohms = ohmsOf[i] ?? Infinity;
      pins[number] = { level: gpio.read(volts, ohms), volts, inputOnly: this.chip.inputOnly.has(number) };
      const unit = this.adc[number];
      if (unit !== undefined) analog[number] = adcReading(volts, unit);
    }
    return { millis, pins, analog, supplyVolts: this.chip.spec.supplyVolts, mac: this.mac, wifi: this.wifi, adc2: this.adc2 };
  }

  /** Listening for ESP-NOW messages: running, with Wi-Fi on and ESP-NOW started. */
  get listening(): boolean {
    return this.chip.power === 'running' && this.wifi && this.espnow && this.failure === undefined;
  }

  /** The messages sent since the air last took them; none are left. */
  takeOutbox(): readonly { readonly to: string; readonly bytes: readonly number[] }[] {
    const out = this.outbox;
    this.outbox = [];
    return out;
  }

  /**
   * What it sent this tick, with no air to carry it: a message to one chip never arrives, so its send callback hears
   * it failed; one to all counts as sent, as Bench always takes those (see Air).
   */
  sendNowhere(): void {
    for (const { to, bytes } of this.takeOutbox()) this.receive({ kind: 'sent', to, bytes, ok: to === BROADCAST });
  }

  /** Something from the air, for the program's next turn: a message, or how one it sent went. */
  receive(delivery: Delivery): void {
    if (delivery.kind === 'received') {
      this.radioLog.heard++;
      this.radioLog.last = { from: delivery.from, rssi: delivery.rssi, at: this.circuit.time };
    } else {
      if (delivery.ok) this.radioLog.delivered++;
      const now = this.circuit.time;
      const recent = this.radioLog.recent;
      recent.push({ at: now, ok: delivery.ok });
      while (recent.length > 0 && now - recent[0].at > RADIO_RECENT) recent.shift();
    }
    this.inbox.push(delivery);
  }

  /** Wi-Fi off, ESP-NOW stopped, nothing on its way in or out: as a reset leaves it. */
  private resetRadio(): void {
    this.setWifi(false);
    this.espnow = false;
    this.outbox = [];
    this.inbox = [];
  }

  /** Wi-Fi on or off: on, the chip's radio listens, and it draws more. */
  private setWifi(on: boolean): void {
    this.wifi = on;
    if (this.chip.radioOn === on) return;
    this.chip.radioOn = on;
    this.circuit.changed();
  }

  /**
   * Every pin's average over the ticks since this was last called, and starts again; undefined with no ticks since.
   * A pin a program switches every few milliseconds is HIGH at one moment and LOW the next: its average, like the
   * reading on a multimeter, is what can be read.
   */
  takeAverages(): Averages | undefined {
    const ticks = this.sampled;
    if (ticks === 0) return undefined;
    const pins = new Map<number, PinAverage>();
    for (const [number, sum] of this.sums) {
      pins.set(number, { volts: sum.volts / ticks, amps: sum.amps / ticks, highShare: sum.high / ticks, switches: sum.switches });
    }
    const averages = { seconds: ticks * TICK, pins, supplyAmps: this.supplySum / ticks };
    this.sums.clear();
    this.sampled = 0;
    this.supplySum = 0;
    return averages;
  }

  /** Adds the tick just solved to every pin's running sums. */
  private sample(): void {
    const c = this.circuit;
    const readings = { time: c.time, dt: TICK, ambient: c.ambient, voltage: (node: Node) => c.voltage(node), across: (a: Node, b: Node) => c.across(a, b), branchCurrent: () => 0 };
    for (const [number, gpio] of this.chip.pins) {
      const high = gpio.mode === 'output' && gpio.high;
      const sum = this.sums.get(number) ?? { volts: 0, amps: 0, high: 0, switches: 0 };
      sum.volts += c.across(gpio.pin, this.chip.gnd);
      sum.amps += gpio.current(readings);
      if (high) sum.high++;
      if (this.wasHigh.has(number) && this.wasHigh.get(number) !== high) sum.switches++;
      this.wasHigh.set(number, high);
      this.sums.set(number, sum);
    }
    this.supplySum += c.currentThrough(this.chip) ?? 0;
    this.sampled++;
  }

  /**
   * Sets the pins as the program last asked, just before a solve. A pinMode() or digitalWrite() on a pin sending
   * servo pulses stops them, unless a Servo wrote to it again since: in one tick, the Servo has the last word.
   */
  private setPins(): void {
    const { modes, levels, servos } = this.queued;
    this.queued = { modes: [], levels: [], servos: [] };
    let changed = false;
    const servoed = new Set(servos.map(([pin]) => pin));
    for (const [pin] of [...modes, ...levels]) if (!servoed.has(pin)) this.pulses.delete(pin);
    for (const [pin, mode] of modes) {
      const gpio = this.chip.pins.get(pin);
      if (!gpio) continue;
      if (gpio.mode !== mode) changed = true;
      gpio.mode = mode;
    }
    for (const [pin, high] of levels) {
      const gpio = this.chip.pins.get(pin);
      if (!gpio) continue;
      if (gpio.high !== high) changed = true;
      gpio.high = high;
    }
    for (const [pin, microseconds] of servos) {
      const gpio = this.chip.pins.get(pin);
      if (!gpio) continue;
      if (microseconds === null) {
        this.pulses.delete(pin);
        continue;
      }
      // Sending pulses, the pin is an output, LOW between them.
      if (gpio.mode !== 'output' || gpio.high) changed = true;
      gpio.mode = 'output';
      gpio.high = false;
      this.pulses.set(pin, microseconds);
    }
    // A pin switching is sudden: anything fast on the board (a coil) is followed through it in small steps.
    if (changed) this.circuit.changed();
  }

  private apply(millis: number, writes: Writes): void {
    this.queued = {
      modes: [...this.queued.modes, ...writes.modes],
      levels: [...this.queued.levels, ...writes.levels],
      servos: [...this.queued.servos, ...writes.servos],
    };
    this.print(writes.printed);
    for (const pin of writes.floating) this.floating.push({ millis, pin });
    for (const pin of writes.analog) this.analogPins.add(pin);
    for (const pin of writes.blocked) this.blockedPins.add(pin);
    const { radio } = writes;
    if (radio.wifi !== undefined) this.setWifi(radio.wifi);
    if (radio.espnow !== undefined) this.espnow = radio.espnow;
    if (!this.wifi) this.espnow = false;
    this.outbox.push(...radio.sent);
    this.radioLog.sent += radio.sent.length;
  }
}
