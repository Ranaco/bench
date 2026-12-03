/**
 * The Arduino functions your program calls: the same names and meanings as on a real board, in TypeScript. The one
 * difference is delay(): on a real board it simply stops your program; here your program has to let the simulator
 * carry on meanwhile, so it's `await delay(500)`, inside an `async` setup() or loop().
 *
 * These calls only work while Bench is running your program. They talk to whichever board is running it right now.
 */

import { arduinoMap, attachRange, pulseTicks, SERVO_MAX_MICROSECONDS, SERVO_MIN_MICROSECONDS, SERVO_TIMER_BITS, ticksToUs, toInt, writeToMicroseconds } from './esp32servo';

export const LOW = 0;
export const HIGH = 1;
export type PinLevel = typeof LOW | typeof HIGH;

export const INPUT = 'input';
export const OUTPUT = 'output';
export const INPUT_PULLUP = 'pullup';
export const INPUT_PULLDOWN = 'pulldown';
export type PinMode = typeof INPUT | typeof OUTPUT | typeof INPUT_PULLUP | typeof INPUT_PULLDOWN;

/** What a program talks to: one board, at one moment. Bench provides it; your program never sees it. */
export interface Host {
  /** Milliseconds since the board started. */
  millis(): number;
  pinMode(pin: number, mode: PinMode): void;
  digitalWrite(pin: number, level: PinLevel): void;
  digitalRead(pin: number): PinLevel;
  analogRead(pin: number): number;
  /** Sends a servo pulses of `microseconds` on `pin`, or stops (undefined): what a Servo's attach() and write() do. */
  servo(pin: number, microseconds: number | undefined): void;
  print(text: string): void;
}

/** Thrown for a mistake in how the program uses these functions, as opposed to a bug in Bench. */
export class ProgramMistake extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProgramMistake';
  }
}

/** The program's half of a delay: when it's to wake, and how it's woken. Bench's runner holds the other half. */
export interface Waiting {
  readonly until: number;
  readonly wake: () => void;
}

interface Session {
  readonly host: Host;
  /** Tells the runner the program is waiting, so it can let time pass. */
  readonly park: (waiting: Waiting) => void;
  /** A delay that's been asked for and not yet woken. */
  waiting: Waiting | undefined;
}

let session: Session | undefined;

/** Bench's runner: connects the program to a board while it runs, and disconnects it after. Not for your program. */
export function attach(next: Session | undefined): void {
  session = next;
}

/** The board, checking the call is allowed: while running, and not while a delay() is still waiting. */
function board(what: string): Session {
  if (!session) throw new ProgramMistake(`${what} only works inside setup() or loop(), while Bench runs your program.`);
  if (session.waiting) {
    throw new ProgramMistake(`${what} was called while a delay() was still waiting. Did you forget \`await\` in front of delay()?`);
  }
  return session;
}

export function millis(): number {
  return board('millis()').host.millis();
}

export function pinMode(pin: number, mode: PinMode): void {
  board('pinMode()').host.pinMode(pin, mode);
}

export function digitalWrite(pin: number, level: PinLevel): void {
  board('digitalWrite()').host.digitalWrite(pin, level);
}

export function digitalRead(pin: number): PinLevel {
  return board('digitalRead()').host.digitalRead(pin);
}

export function analogRead(pin: number): number {
  return board('analogRead()').host.analogRead(pin);
}

/** 2³²: a real delay() takes its milliseconds as an unsigned 32-bit number, so a negative one wraps round by this. */
const UINT32 = 2 ** 32;
const MS_PER_DAY = 86_400_000;

/**
 * A wait a real ESP32 couldn't do as asked. Its delay() is `void delay(uint32_t ms)` (arduino-esp32,
 * cores/esp32/esp32-hal-misc.c): a negative number wraps round to a huge one, and NaN or infinity has no whole number
 * of milliseconds at all. A fraction above -1 is cut to 0, as the conversion does, so float dust is fine.
 */
function impossibleWait(ms: number): string | undefined {
  if (!Number.isFinite(ms)) {
    return `delay(${String(ms)}): that isn't a number of milliseconds, so there's no telling how long a real ESP32 would wait. Check the sum you worked the wait out from.`;
  }
  if (ms > -1) return undefined;
  const wrapped = ((Math.trunc(ms) % UINT32) + UINT32) % UINT32;
  const days = (wrapped / MS_PER_DAY).toFixed(1);
  return `delay(${String(ms)}) asks to wait a negative time. A real ESP32's delay() only takes whole numbers from 0 up, so ${String(ms)} would become ${String(wrapped)} ms, about ${days} days: your program would stop here. Check the sum you worked the wait out from.`;
}

/** Waits `ms` milliseconds of the board's time, while the rest of the circuit carries on. Always `await` it. */
/**
 * Arduino's map(): `x` from one range to another, in whole numbers. As the ESP32's Arduino core has it (WMath.cpp):
 * its arguments are longs, so a fraction is cut off before anything else, and the division rounds towards zero.
 * Nothing is held to the new range: a value outside the first comes out outside the second (constrain() does that).
 */
export function map(x: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
  return arduinoMap(toInt(x), toInt(inMin), toInt(inMax), toInt(outMin), toInt(outMax));
}

/** Arduino's constrain(): `x` held between `low` and `high`, as its macro does, whole or not. */
export function constrain(x: number, low: number, high: number): number {
  return x < low ? low : x > high ? high : x;
}

export function delay(ms: number): Promise<void> {
  const s = board('delay()');
  // Thrown here, not from the promise: a delay() called without `await` would lose a rejection.
  const impossible = impossibleWait(ms);
  if (impossible !== undefined) throw new ProgramMistake(impossible);
  return new Promise<void>((resolve) => {
    const waiting: Waiting = {
      until: s.host.millis() + Math.max(0, ms),
      wake: () => {
        s.waiting = undefined;
        resolve();
      },
    };
    s.waiting = waiting;
    s.park(waiting);
  });
}

/**
 * A hobby servo on one pin, as the ESP32Servo library has it: `const steering = new Servo()` at the top, then
 * `steering.attach(5)` in setup() and `steering.write(90)` to turn it. The pin then sends one pulse every 20 ms, its
 * width the angle: write(0) to write(180) maps onto 544–2400 µs, or the range given to attach(pin, min, max). A
 * value of 500 or more is taken as microseconds. Like the library, each pulse is rounded to its timer's steps
 * (19.5 µs), so a write() and the read() after it can differ by a degree.
 */
export class Servo {
  private pin: number | undefined;
  private min = SERVO_MIN_MICROSECONDS;
  private max = SERVO_MAX_MICROSECONDS;
  private bits = SERVO_TIMER_BITS;
  /** The pulse it sends, in timer ticks; undefined until the first write(). */
  private ticks: number | undefined;

  /** Starts sending this pin's pulses (from the first write()). Returns its PWM channel, 1 up. */
  attach(pin: number, min = SERVO_MIN_MICROSECONDS, max = SERVO_MAX_MICROSECONDS): number {
    const [low, high] = attachRange(min, max);
    this.min = low;
    this.max = high;
    this.pin = toInt(pin);
    // Set up, but nothing sent until a write().
    board('Servo.attach()').host.servo(this.pin, undefined);
    attachedCount += 1;
    return attachedCount;
  }

  /** Turns it: 0 to 180 degrees, or a pulse width in µs from 500 up. */
  write(value: number): void {
    this.writeMicroseconds(writeToMicroseconds(value, this.min, this.max));
  }

  /** Sends pulses `us` microseconds wide (held between min and max). */
  writeMicroseconds(us: number): void {
    const session = board('Servo.writeMicroseconds()');
    if (this.pin === undefined) return; // As the library: nothing happens on a Servo that isn't attached.
    this.ticks = pulseTicks(us, this.min, this.max, this.bits);
    session.host.servo(this.pin, ticksToUs(this.ticks, this.bits));
  }

  /** The angle it was last sent, 0 to 180 (from the pulse, so a degree off what was written, at times). */
  read(): number {
    return arduinoMap(this.readMicroseconds(), this.min, this.max, 0, 180);
  }

  /** The pulse it sends, µs (whole); 0 when it isn't attached. */
  readMicroseconds(): number {
    return this.pin === undefined || this.ticks === undefined ? 0 : Math.trunc(ticksToUs(this.ticks, this.bits));
  }

  attached(): boolean {
    return this.pin !== undefined;
  }

  /** Its timer's bits, 10 to 20: more is finer pulses. Set before attach(). */
  setTimerWidth(bits: number): void {
    this.bits = Math.min(20, Math.max(10, toInt(bits)));
  }

  /** Stops its pulses, and lets the pin go. */
  detach(): void {
    if (this.pin === undefined) return;
    board('Servo.detach()').host.servo(this.pin, undefined);
    this.pin = undefined;
    this.ticks = undefined;
  }
}

/** How many Servos this run has attached: each gets the next channel. */
let attachedCount = 0;

/** The serial port: what your program prints, for the Serial Monitor. */
export const Serial = {
  /** Real boards need the speed set; Bench's serial port takes any. */
  begin(baud: number): void {
    board('Serial.begin()');
  },
  print(value: unknown): void {
    board('Serial.print()').host.print(String(value));
  },
  println(value: unknown = ''): void {
    board('Serial.println()').host.print(`${String(value)}\n`);
  },
};
