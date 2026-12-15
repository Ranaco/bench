import { attach, freshRadio, HIGH, LOW, ProgramMistake, type Host, type PinLevel, type PinMode, type Radio, type Waiting } from './arduino';
import { bytesOf } from './address';
import { replayInto, type Logged, type Replayed } from './recorded';
import type { Level } from '../lesson-6-microcontroller/gpio';

/**
 * GPIO6 to 11: wired to the module's flash memory on an ESP32-WROOM-32, the ESP32 reading its program through them.
 * Espressif's ESP32-DevKitC V4 user guide: "not recommended for other uses".
 */
const FLASH_PINS = { from: 6, to: 11 };

/** A program: setup() once, then loop() over and over. Either may be async, to `await delay()`. */
export interface Program {
  setup?(): void | Promise<void>;
  loop(): void | Promise<void>;
}

/** What the program can see at one moment: plain data, so it can cross to a worker and back. */
export interface Snapshot {
  /** Milliseconds since the board started. */
  readonly millis: number;
  /** Each pin by number: what it reads, its voltage against the chip's ground, and whether it can only read. */
  readonly pins: Readonly<Partial<Record<number, { readonly level: Level; readonly volts: number; readonly inputOnly?: boolean }>>>;
  /** Each pin's analogRead() value, for the pins that have one. */
  readonly analog: Readonly<Partial<Record<number, number>>>;
  /** The supply, V: a pin that could read either way reads whichever side of half of it it's on. */
  readonly supplyVolts: number;
  /** The chip's own Wi-Fi address. */
  readonly mac?: string;
  /** What's come over the air since the program's last turn: messages, and how the ones it sent went. */
  readonly inbox?: readonly Delivery[];
  /** Wi-Fi on, as the program last left it. */
  readonly wifi?: boolean;
  /** The pins on ADC2: Wi-Fi's while it's on, so analogRead() can't read them. */
  readonly adc2?: readonly number[];
}

/** A message that arrived (with its strength, dBm), or word of one this chip sent: whether its peer said it got it. */
export type Delivery =
  | { readonly kind: 'received'; readonly from: string; readonly bytes: readonly number[]; readonly rssi: number }
  | { readonly kind: 'sent'; readonly to: string; readonly bytes: readonly number[]; readonly ok: boolean };

/** What the program did with its radio in one go: Wi-Fi or ESP-NOW switched on or off (the last word), and sends. */
export interface RadioWrites {
  readonly wifi: boolean | undefined;
  readonly espnow: boolean | undefined;
  readonly sent: readonly { readonly to: string; readonly bytes: readonly number[] }[];
}

/** What the program did in one go: plain data again. */
export interface Writes {
  /** pinMode() calls, in order. */
  readonly modes: (readonly [pin: number, mode: PinMode])[];
  /** digitalWrite() calls, in order. */
  readonly levels: (readonly [pin: number, high: boolean])[];
  /** What it printed. */
  readonly printed: string;
  /** Pins it read while they could have read either way. */
  readonly floating: number[];
  /** Pins it read with analogRead(). */
  readonly analog: number[];
  /** Servo pulses it set, in order: a pin, and each pulse's width in µs (null: it stopped sending them). */
  readonly servos: (readonly [pin: number, microseconds: number | null])[];
  /** Its radio. */
  readonly radio: RadioWrites;
  /** ADC2 pins it read with analogRead() while Wi-Fi had them: each read gave 0. */
  readonly blocked: number[];
  /**
   * What of the snapshot the program looked at in this turn: the pins it touched (wrote or set up: only whether they
   * can drive matters), the ones it read with digitalRead() and analogRead(), and whether it looked at the supply,
   * its address or Wi-Fi. All a rewind needs to give it again to run it the same way (see recorded.ts).
   */
  readonly seen: Seen;
}

/** What of a snapshot a program looked at in one turn (see Writes.seen). */
export interface Seen {
  readonly pins: number[];
  readonly levels: number[];
  readonly analog: number[];
  readonly supply: boolean;
  readonly mac: boolean;
  readonly wifi: boolean;
}

/** A Host that reads from a snapshot and writes down what the program does. */
class SnapshotHost implements Host {
  readonly writes: {
    modes: [number, PinMode][];
    levels: [number, boolean][];
    printed: string;
    floating: number[];
    analog: number[];
    servos: [number, number | null][];
    radio: { wifi: boolean | undefined; espnow: boolean | undefined; sent: { to: string; bytes: readonly number[] }[] };
    blocked: number[];
    seen: { pins: number[]; levels: number[]; analog: number[]; supply: boolean; mac: boolean; wifi: boolean };
  } = {
    modes: [],
    levels: [],
    printed: '',
    floating: [],
    analog: [],
    servos: [],
    radio: { wifi: undefined, espnow: undefined, sent: [] },
    blocked: [],
    seen: { pins: [], levels: [], analog: [], supply: false, mac: false, wifi: false },
  };

  constructor(private readonly snapshot: Snapshot) {}

  private pin(pin: number) {
    if (!this.writes.seen.pins.includes(pin)) this.writes.seen.pins.push(pin);
    const found = this.snapshot.pins[pin];
    if (Number.isInteger(pin) && pin >= FLASH_PINS.from && pin <= FLASH_PINS.to) {
      throw new ProgramMistake(`GPIO${String(pin)} is wired to the flash memory that holds your program, so it can’t be used for anything else.`);
    }
    if (!Number.isInteger(pin) || !found) throw new ProgramMistake(`GPIO${String(pin)} isn’t one of this board’s pins.`);
    return found;
  }

  millis(): number {
    return this.snapshot.millis;
  }

  pinMode(pin: number, mode: PinMode): void {
    if (this.pin(pin).inputOnly && mode !== 'input') {
      throw new ProgramMistake(
        `GPIO${String(pin)} can only be an INPUT: the datasheet says GPIO34 to 39 have no output driver and no pull-up or pull-down.`,
      );
    }
    this.writes.modes.push([pin, mode]);
  }

  digitalWrite(pin: number, level: PinLevel): void {
    if (this.pin(pin).inputOnly) throw new ProgramMistake(`GPIO${String(pin)} can only read: it has no output driver.`);
    this.writes.levels.push([pin, level === HIGH]);
  }

  digitalRead(pin: number): PinLevel {
    const { level, volts } = this.pin(pin);
    if (!this.writes.seen.levels.includes(pin)) this.writes.seen.levels.push(pin);
    if (level === 'high') return HIGH;
    if (level === 'low') return LOW;
    // Could read either way: Bench picks the nearer side, and says so; a real chip could give either.
    this.writes.floating.push(pin);
    this.writes.seen.supply = true;
    return volts >= this.snapshot.supplyVolts / 2 ? HIGH : LOW;
  }

  analogRead(pin: number): number {
    this.pin(pin);
    // ADC2 is Wi-Fi's while it's on (Espressif's ADC docs). Arduino's analogRead() ignores the error and gives 0.
    // Wi-Fi as the program has it now: switched on earlier in this same turn counts.
    this.writes.seen.wifi = true;
    if (!this.writes.seen.analog.includes(pin)) this.writes.seen.analog.push(pin);
    const wifi = this.writes.radio.wifi ?? this.snapshot.wifi ?? false;
    if (wifi && this.snapshot.adc2?.includes(pin)) {
      this.writes.blocked.push(pin);
      return 0;
    }
    const value = this.snapshot.analog[pin];
    if (value === undefined) throw new ProgramMistake(`GPIO${String(pin)} can’t be read with analogRead() on this board.`);
    this.writes.analog.push(pin);
    return value;
  }

  servo(pin: number, microseconds: number | undefined): void {
    if (this.pin(pin).inputOnly) {
      throw new ProgramMistake(`GPIO${String(pin)} can only read: it has no output driver to send a servo its pulses.`);
    }
    this.writes.servos.push([pin, microseconds ?? null]);
  }

  print(text: string): void {
    this.writes.printed += text;
  }

  mac(): string {
    this.writes.seen.mac = true;
    return this.snapshot.mac ?? DEFAULT_ADDRESS;
  }

  wifi(on: boolean): void {
    this.writes.radio.wifi = on;
  }

  espnow(on: boolean): void {
    this.writes.radio.espnow = on;
  }

  send(to: string, bytes: readonly number[]): void {
    this.writes.radio.sent.push({ to, bytes });
  }
}

/** A chip's address when nothing gives it one: a lone chip's, as in the tests. */
const DEFAULT_ADDRESS = '24:0A:C4:00:00:01';

// Every place Bench runs (a page, a worker, Node for the tests) has setTimeout; the engine's types just don't say so.
declare function setTimeout(run: () => void, ms: number): unknown;

/** Where a program is, as plain data: enough to tell whether it's due without asking it. */
export interface RunnerState {
  /** When the delay() it's waiting in ends, ms; undefined when it isn't waiting. */
  readonly until: number | undefined;
  readonly stage: 'setup' | 'loop';
  /** The millisecond the last loop() started (or setup() finished), -1 before either. */
  readonly lastLoop: number;
  readonly failed: boolean;
}

/** The program before it's run: setup() first (if it has none, the first loop() is due straight away anyway). */
export const FRESH: RunnerState = { until: undefined, stage: 'setup', lastLoop: -1, failed: false };

/** Whether a program in `state` has anything to do at `millis`: waking from a delay, or starting setup() or a loop(). */
export function isDue(state: RunnerState, millis: number): boolean {
  if (state.failed) return false;
  if (state.until !== undefined) return millis >= state.until;
  return !(state.stage === 'loop' && state.lastLoop === millis);
}

/** A macrotask: by the time it runs, every awaited continuation the program queued has run too. */
const afterMicrotasks = () =>
  new Promise<'stalled'>((resolve) => {
    setTimeout(() => {
      resolve('stalled');
    }, 0);
  });

/** Anything thrown, as an Error. */
const asError = (thrown: unknown) => (thrown instanceof Error ? thrown : new Error(String(thrown)));

/**
 * Runs a program on a board's clock, a step at a time. resume() carries it on from where it was, with what the board
 * reads right now, until it waits in a delay() or finishes setup() or a loop(): loop() runs at most once per
 * millisecond, where a real chip would go round it far faster. The same runner works on Bench's own thread or in a
 * worker: it only takes snapshots and gives back writes.
 */
export class ProgramRunner {
  private readonly session: { host: Host; park: (waiting: Waiting) => void; waiting: Waiting | undefined; readonly radio: Radio };
  private stage: 'setup' | 'loop';
  /** The setup() or loop() call that hasn't finished yet. */
  private running = false;
  private lastLoop = -1;
  /** The millisecond being run, for anything that finishes inside it. */
  private clock = 0;
  private failure: Error | undefined;
  private settle: ((outcome: 'parked' | 'returned') => void) | undefined;

  constructor(private readonly program: Program) {
    this.stage = program.setup ? 'setup' : 'loop';
    this.session = {
      host: new SnapshotHost({ millis: 0, pins: {}, analog: {}, supplyVolts: 0 }),
      park: () => this.settle?.('parked'),
      waiting: undefined,
      radio: freshRadio(),
    };
  }

  /** Whether the program has anything to do at `millis`: waking from a delay, or starting setup() or a loop(). */
  due(millis: number): boolean {
    return !this.running || this.session.waiting ? isDue(this.state(), millis) : false;
  }

  /** Where the program is, as plain data: what a worker sends back, so Bench knows when it's next due. */
  state(): RunnerState {
    return { until: this.session.waiting?.until, stage: this.stage, lastLoop: this.lastLoop, failed: this.failure !== undefined };
  }

  /**
   * Runs a log of turns through this program, from where it is (a fresh one: from the top), throwing away what it
   * does: how a rewind brings a program back to a turn it was at before (see recorded.ts).
   */
  replay(log: readonly Logged[]): Promise<Replayed> {
    return replayInto(this, log, () => this.state());
  }

  /** The program's mistake or crash, once it's had one: it doesn't run again. */
  get failed(): Error | undefined {
    return this.failure;
  }

  /**
   * Carries the program on, against `snapshot`, until it waits in a delay(); resolves with what it did. A loop() that
   * started in an earlier millisecond goes straight on into the next, as a real chip does; one that started this
   * millisecond, or setup(), waits for the next millisecond. What the program writes reaches the circuit from the next
   * millisecond, so that's when its first loop() can see what setup() did.
   */
  async resume(snapshot: Snapshot): Promise<Writes> {
    const host = new SnapshotHost(snapshot);
    const millis = snapshot.millis;
    // What came over the air goes to its callbacks first, whatever the program itself is doing: they run in the Wi-Fi
    // task, beside it.
    if (snapshot.inbox && snapshot.inbox.length > 0 && this.failure === undefined) this.callBack(host, snapshot.inbox);
    if (!this.due(millis)) return host.writes;
    this.clock = millis;
    this.session.host = host;
    attach(this.session);
    try {
      let outcome = await this.carryOn(() => {
        const waiting = this.session.waiting;
        if (waiting) waiting.wake();
        else this.start(millis);
      });
      // A delay(0) doesn't wait, as on a real chip, where it's over in microseconds. Bench's clock only moves in
      // whole milliseconds, though, so a second one in the same millisecond waits for the next: a loop of them reads
      // the pins once a millisecond, instead of never letting time pass.
      let wokeAtOnce = false;
      for (;;) {
        const waiting = this.session.waiting;
        if (outcome === 'returned' && this.due(millis)) {
          outcome = await this.carryOn(() => {
            this.start(millis);
          });
        } else if (outcome === 'parked' && waiting && waiting.until <= millis && !wokeAtOnce) {
          wokeAtOnce = true;
          outcome = await this.carryOn(() => {
            waiting.wake();
          });
        } else break;
      }
      return host.writes;
    } finally {
      this.settle = undefined;
      attach(undefined);
    }
  }

  /**
   * Runs the program's ESP-NOW callbacks for what's arrived, in a session of their own: the program itself may be
   * waiting in a delay(), and a callback can't (it would hold up the Wi-Fi task). One that returns a promise, an async
   * one, is a mistake for the same reason.
   */
  private callBack(host: SnapshotHost, inbox: readonly Delivery[]): void {
    const radio = this.session.radio;
    const own = bytesOf(host.mac());
    attach({
      host,
      park: () => undefined,
      waiting: undefined,
      radio,
      inCallback: true,
    });
    try {
      for (const delivery of inbox) {
        if (!radio.espnow) return;
        const data = Uint8Array.from(delivery.bytes);
        if (delivery.kind === 'received') {
          const callback = radio.received;
          if (callback) this.callOne('receive', () => callback({ src_addr: bytesOf(delivery.from), des_addr: own, rx_ctrl: { rssi: delivery.rssi, channel: 1 } }, data, data.length));
        } else {
          const callback = radio.sent;
          if (callback) this.callOne('send', () => callback({ des_addr: bytesOf(delivery.to), src_addr: own, data, data_len: data.length }, delivery.ok ? 0 : 1));
        }
      }
    } finally {
      attach(undefined);
    }
  }

  private callOne(which: 'receive' | 'send', call: () => unknown): void {
    let result: unknown;
    try {
      result = call();
    } catch (error) {
      this.failure = asError(error);
      throw this.failure;
    }
    if (result instanceof Promise) {
      // Its rejection, if it has one, is this mistake's to report.
      result.catch(() => undefined);
      this.failure = new ProgramMistake(
        `Your ESP-NOW ${which} callback is async: callbacks run in the Wi-Fi task, which can't wait for them. Make it a plain function that keeps what it needs in a variable, and act on that in loop().`,
      );
      throw this.failure;
    }
  }

  /** Sets the program going with `go`, then waits until it parks in a delay() or returns. */
  private async carryOn(go: () => void): Promise<'parked' | 'returned'> {
    const outcome = new Promise<'parked' | 'returned'>((resolve) => {
      this.settle = resolve;
    });
    go();
    const result = await Promise.race([outcome, afterMicrotasks()]);
    if (result === 'stalled' && this.failure === undefined) {
      this.failure = new ProgramMistake(
        'Your program is waiting on something other than delay(), which never comes. Only `await delay()` lets time pass.',
      );
    }
    if (this.failure !== undefined) throw this.failure;
    return result === 'stalled' ? 'parked' : result;
  }

  private start(millis: number): void {
    const stage = this.stage;
    if (stage === 'loop') this.lastLoop = millis;
    this.running = true;
    let call: void | Promise<void>;
    try {
      call = stage === 'setup' ? this.program.setup?.() : this.program.loop();
    } catch (error) {
      this.running = false;
      this.failure = asError(error);
      this.settle?.('returned');
      return;
    }
    void Promise.resolve(call).then(
      () => {
        this.running = false;
        if (this.session.waiting) {
          this.failure = new ProgramMistake(
            `${stage}() finished while a delay() was still waiting: did you forget \`await\` in front of delay()?`,
          );
        }
        if (stage === 'setup') {
          // loop() starts the millisecond after, so what setup() set up (a pull-up, an output) is in the circuit first.
          this.stage = 'loop';
          this.lastLoop = this.clock;
        }
        this.settle?.('returned');
      },
      (error: unknown) => {
        this.running = false;
        this.failure = asError(error);
        this.settle?.('returned');
      },
    );
  }
}
