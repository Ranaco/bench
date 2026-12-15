/**
 * The Arduino functions your program calls: the same names and meanings as on a real board, in TypeScript. The one
 * difference is delay(): on a real board it simply stops your program; here your program has to let the simulator
 * carry on meanwhile, so it's `await delay(500)`, inside an `async` setup() or loop().
 *
 * These calls only work while Bench is running your program. They talk to whichever board is running it right now.
 */

import { addressOf, NO_ADDRESS } from './address';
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
  /** The chip's own Wi-Fi address, as "24:0A:C4:…". */
  mac(): string;
  /** Its Wi-Fi switched on or off. */
  wifi(on: boolean): void;
  /** ESP-NOW started or stopped. */
  espnow(on: boolean): void;
  /** A message sent to the chip at `to` (an address as mac() writes one), its bytes. */
  send(to: string, bytes: readonly number[]): void;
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
  /** The program's Wi-Fi and ESP-NOW, kept with the run, so programs sharing one thread (the tests') don't mix. */
  readonly radio: Radio;
  /** Running an ESP-NOW callback, in the Wi-Fi task, rather than setup() or loop(). */
  readonly inCallback?: boolean;
}

/** A program's Wi-Fi and ESP-NOW, as far as it has set them up. Bench's runner makes one for each run. */
export interface Radio {
  wifi: boolean;
  espnow: boolean;
  /** The peers it has added, by address ("24:0A:C4:…"), with each one's channel (0: whichever it's on). */
  readonly peers: Map<string, number>;
  /** Its callbacks. Kept as returning anything: typed to return nothing, as the C ones do, an async one still returns a promise, and Bench's runner looks. */
  received: ((...args: Parameters<RecvCallback>) => unknown) | undefined;
  sent: ((...args: Parameters<SendCallback>) => unknown) | undefined;
}

/** A program's radio before it does anything with it. */
export function freshRadio(): Radio {
  return { wifi: false, espnow: false, peers: new Map(), received: undefined, sent: undefined };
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
  if (s.inCallback) {
    throw new ProgramMistake(
      'delay() inside an ESP-NOW callback: callbacks run in the Wi-Fi task, and Espressif says not to do lengthy operations there. Keep what arrived in a variable, and act on it in loop().',
    );
  }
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

// Wi-Fi and ESP-NOW, as the Arduino core for the ESP32 has them in version 3.3 (ESP-IDF 5.5): WiFi from <WiFi.h>,
// the rest from ESP-IDF's <esp_now.h>, with the same names, numbers and return codes. Addresses are six bytes, as
// arrays: `const car = [0x24, 0x0a, 0xc4, 0x12, 0x34, 0x56];`.

/** WiFi.mode(): Wi-Fi off, or a station (as for ESP-NOW). Bench's ESP32 does these two. */
export const WIFI_OFF = 0;
export const WIFI_STA = 1;

/** Every ESP-NOW call that went as asked returns this. */
export const ESP_OK = 0;
/** ESP-NOW isn't started: esp_now_init() first. */
export const ESP_ERR_ESPNOW_NOT_INIT = 0x3065;
/** Something given to it is wrong: an address that isn't six bytes, a message too long. */
export const ESP_ERR_ESPNOW_ARG = 0x3066;
/** No room for another peer. */
export const ESP_ERR_ESPNOW_FULL = 0x3068;
/** Sent to a peer that was never added with esp_now_add_peer(). */
export const ESP_ERR_ESPNOW_NOT_FOUND = 0x3069;
/** Added a peer that's already there. */
export const ESP_ERR_ESPNOW_EXIST = 0x306b;
/** A peer on a channel other than the one this chip is on. */
export const ESP_ERR_ESPNOW_CHAN = 0x306d;

/** The most one message can carry, bytes. (ESP-NOW v2, in ESP-IDF 5.4 and up, can carry more, but only if both ends do: Bench keeps to v1's.) */
export const ESP_NOW_MAX_DATA_LEN = 250;
/** How many peers it can have at once. */
export const ESP_NOW_MAX_TOTAL_PEER_NUM = 20;
/** The send callback's status: the peer's radio said it got the message… */
export const ESP_NOW_SEND_SUCCESS = 0;
/** …or it never said so. */
export const ESP_NOW_SEND_FAIL = 1;

/** The channel a station that hasn't joined a network sits on: every ESP32 on Bench's air. */
const CHANNEL = 1;

/** A peer to add: its address, and the channel it's on (0: whichever this chip is on). */
export interface EspNowPeerInfo {
  readonly peer_addr: ArrayLike<number>;
  readonly channel?: number;
  readonly ifidx?: number;
  readonly encrypt?: boolean;
}

/** What came with a message: who sent it, to whom, and how strong it was when it arrived (rx_ctrl.rssi, dBm). */
export interface EspNowRecvInfo {
  readonly src_addr: Uint8Array;
  readonly des_addr: Uint8Array;
  readonly rx_ctrl: { readonly rssi: number; readonly channel: number };
}

/** What went with a message sent: to whom, from whom, and its bytes. */
export interface EspNowSendInfo {
  readonly des_addr: Uint8Array;
  readonly src_addr: Uint8Array;
  readonly data: Uint8Array;
  readonly data_len: number;
}

/** Runs for each message that arrives: in the Wi-Fi task, so it mustn't wait. */
export type RecvCallback = (info: EspNowRecvInfo, data: Uint8Array, len: number) => void;
/** Runs for each message sent, once it's known whether it got there. */
export type SendCallback = (info: EspNowSendInfo, status: number) => void;

/** The ESP32's Wi-Fi: a station, for ESP-NOW, or off. */
export const WiFi = {
  /** Wi-Fi on as a station (WIFI_STA), or off (WIFI_OFF): on, the radio listens, and the chip draws more. */
  mode(mode: number): boolean {
    const s = board('WiFi.mode()');
    if (mode !== WIFI_STA && mode !== WIFI_OFF) {
      throw new ProgramMistake(`WiFi.mode(${String(mode)}): Bench's ESP32 does WIFI_STA (for ESP-NOW) or WIFI_OFF.`);
    }
    const on = mode === WIFI_STA;
    // Bench's simplification: Wi-Fi off takes ESP-NOW with it, peers and all.
    if (!on && s.radio.espnow) stopEspNow(s);
    s.radio.wifi = on;
    s.host.wifi(on);
    return true;
  },
  /** This chip's address, as "24:0A:C4:12:34:56": all zeros until Wi-Fi is on. */
  macAddress(): string {
    const s = board('WiFi.macAddress()');
    return s.radio.wifi ? s.host.mac() : NO_ADDRESS;
  },
  /** Leaves the network it's on: Bench's never joins one, so there's nothing to leave. */
  disconnect(): boolean {
    board('WiFi.disconnect()');
    return true;
  },
};

function stopEspNow(s: Session): void {
  s.radio.espnow = false;
  s.radio.peers.clear();
  s.radio.received = undefined;
  s.radio.sent = undefined;
  s.host.espnow(false);
}

/** Starts ESP-NOW. Wi-Fi has to be on first. */
export function esp_now_init(): number {
  const s = board('esp_now_init()');
  if (!s.radio.wifi) {
    throw new ProgramMistake(
      'esp_now_init() before Wi-Fi is on: ESP-NOW sends over Wi-Fi, and Espressif says to start Wi-Fi first. Call WiFi.mode(WIFI_STA) before esp_now_init().',
    );
  }
  s.radio.espnow = true;
  s.host.espnow(true);
  return ESP_OK;
}

/** Stops ESP-NOW: its peers and callbacks go too. */
export function esp_now_deinit(): number {
  const s = board('esp_now_deinit()');
  if (s.radio.espnow) stopEspNow(s);
  return ESP_OK;
}

/** Adds a peer: a chip this one can send to. */
export function esp_now_add_peer(peer: EspNowPeerInfo): number {
  const s = board('esp_now_add_peer()');
  if (!s.radio.espnow) return ESP_ERR_ESPNOW_NOT_INIT;
  const address = addressOf(peer.peer_addr);
  const channel = peer.channel ?? 0;
  if (address === undefined || !Number.isInteger(channel) || channel < 0 || channel > 14) return ESP_ERR_ESPNOW_ARG;
  if (peer.encrypt === true) {
    throw new ProgramMistake("Bench doesn't model ESP-NOW's encryption: add the peer with encrypt: false.");
  }
  if (s.radio.peers.has(address)) return ESP_ERR_ESPNOW_EXIST;
  if (s.radio.peers.size >= ESP_NOW_MAX_TOTAL_PEER_NUM) return ESP_ERR_ESPNOW_FULL;
  s.radio.peers.set(address, channel);
  return ESP_OK;
}

/** Takes a peer away. */
export function esp_now_del_peer(peer_addr: ArrayLike<number>): number {
  const s = board('esp_now_del_peer()');
  if (!s.radio.espnow) return ESP_ERR_ESPNOW_NOT_INIT;
  const address = addressOf(peer_addr);
  if (address === undefined) return ESP_ERR_ESPNOW_ARG;
  return s.radio.peers.delete(address) ? ESP_OK : ESP_ERR_ESPNOW_NOT_FOUND;
}

/** Whether a peer has been added. */
export function esp_now_is_peer_exist(peer_addr: ArrayLike<number>): boolean {
  const s = board('esp_now_is_peer_exist()');
  const address = addressOf(peer_addr);
  return address !== undefined && s.radio.peers.has(address);
}

/**
 * Sends `len` bytes of `data` to the peer at `peer_addr`, or to every peer with `null`. ESP_OK only means it's on its
 * way: whether it got there comes later, to the send callback.
 */
export function esp_now_send(peer_addr: ArrayLike<number> | null, data: ArrayLike<number>, len: number): number {
  const s = board('esp_now_send()');
  if (!s.radio.espnow) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!Number.isInteger(len) || len < 1 || len > ESP_NOW_MAX_DATA_LEN || len > data.length) return ESP_ERR_ESPNOW_ARG;
  let to: string[];
  if (peer_addr === null) {
    to = [...s.radio.peers.keys()];
    if (to.length === 0) return ESP_ERR_ESPNOW_NOT_FOUND;
  } else {
    const address = addressOf(peer_addr);
    if (address === undefined) return ESP_ERR_ESPNOW_ARG;
    to = [address];
  }
  for (const address of to) {
    const channel = s.radio.peers.get(address);
    if (channel === undefined) return ESP_ERR_ESPNOW_NOT_FOUND;
    if (channel !== 0 && channel !== CHANNEL) return ESP_ERR_ESPNOW_CHAN;
  }
  // A uint8_t each, as C would make them.
  const bytes = Array.from({ length: len }, (_, i) => Math.trunc(data[i]) & 0xff);
  for (const address of to) s.host.send(address, bytes);
  return ESP_OK;
}

/** Sets what runs for each message that arrives. */
export function esp_now_register_recv_cb(callback: RecvCallback): number {
  const s = board('esp_now_register_recv_cb()');
  if (!s.radio.espnow) return ESP_ERR_ESPNOW_NOT_INIT;
  s.radio.received = callback;
  return ESP_OK;
}

export function esp_now_unregister_recv_cb(): number {
  const s = board('esp_now_unregister_recv_cb()');
  if (!s.radio.espnow) return ESP_ERR_ESPNOW_NOT_INIT;
  s.radio.received = undefined;
  return ESP_OK;
}

/** Sets what runs once each message sent has got there, or not. */
export function esp_now_register_send_cb(callback: SendCallback): number {
  const s = board('esp_now_register_send_cb()');
  if (!s.radio.espnow) return ESP_ERR_ESPNOW_NOT_INIT;
  s.radio.sent = callback;
  return ESP_OK;
}

export function esp_now_unregister_send_cb(): number {
  const s = board('esp_now_unregister_send_cb()');
  if (!s.radio.espnow) return ESP_ERR_ESPNOW_NOT_INIT;
  s.radio.sent = undefined;
  return ESP_OK;
}
