import type { AdcUnit } from '@bench/engine';

/**
 * The ESP32-DevKitC V4's pins on Bench's board: all 38, in the same order down each side as on the real board, from
 * Espressif's "ESP32-DevKitC V4 Dimensions" drawing and its pin layout (the user guide's J2 and J3). Down the left,
 * from 3V3 to 5V; down the right, from GND to CLK. Which pins can analogRead(), and on which converter, and which can
 * only read, are from the ESP32 datasheet v5.3 (its pin table; "GPIO pins 34-39 are input-only").
 *
 * Two kinds of pin are on the board but do nothing here: EN, which resets the chip when pulled low (Bench doesn't
 * model a reset by it), and the six pins wired to the module's flash memory (GPIO6 to 11), which the user guide says
 * aren't for other uses: the ESP32 reads its program through them.
 */
export interface Esp32Pin {
  readonly id: string;
  /** What Bench calls it: the GPIO number, with the board's own name for it where that's different (VP, TX). */
  readonly name: string;
  /** Its GPIO number, for a GPIO a program can use. */
  readonly gpio?: number;
  /** The converter analogRead() uses on it, if it has one. */
  readonly adc?: AdcUnit;
  /** Input only: no output driver, no pull-up or pull-down. */
  readonly inputOnly?: boolean;
  /** On the board, but nothing in Bench: why. */
  readonly unused?: string;
  readonly x: number;
  readonly y: number;
}

/** Each row of pins, pin 1 (at the board's antenna end) first: the left one, from 3V3, and the right, from GND. */
export const LEFT_ROW = ['v3', 'en', 'gpio36', 'gpio39', 'gpio34', 'gpio35', 'gpio32', 'gpio33', 'gpio25', 'gpio26', 'gpio27', 'gpio14', 'gpio12', 'gnd', 'gpio13', 'sd2', 'sd3', 'cmd', 'v5'] as const;
export const RIGHT_ROW = ['gnd2', 'gpio23', 'gpio22', 'gpio1', 'gpio3', 'gpio21', 'gnd3', 'gpio19', 'gpio18', 'gpio5', 'gpio17', 'gpio16', 'gpio4', 'gpio0', 'gpio2', 'gpio15', 'sd1', 'sd0', 'clk'] as const;

type PinId = (typeof LEFT_ROW)[number] | (typeof RIGHT_ROW)[number];
type Facts = Omit<Esp32Pin, 'id' | 'x' | 'y'>;

const EN = 'It resets the chip when pulled to GND: Bench doesn’t model that.';
const FLASH = 'It’s wired to the module’s flash memory, which holds the program: not for anything else.';
const gpio = (number: number, more: Partial<Facts> = {}, name = `GPIO${String(number)}`): Facts => ({ name, gpio: number, ...more });

const FACTS: Readonly<Record<PinId, Facts>> = {
  v3: { name: '3V3' },
  en: { name: 'EN', unused: EN },
  gpio36: gpio(36, { adc: 1, inputOnly: true }, 'GPIO36 VP'),
  gpio39: gpio(39, { adc: 1, inputOnly: true }, 'GPIO39 VN'),
  gpio34: gpio(34, { adc: 1, inputOnly: true }),
  gpio35: gpio(35, { adc: 1, inputOnly: true }),
  gpio32: gpio(32, { adc: 1 }),
  gpio33: gpio(33, { adc: 1 }),
  gpio25: gpio(25, { adc: 2 }),
  gpio26: gpio(26, { adc: 2 }),
  gpio27: gpio(27, { adc: 2 }),
  gpio14: gpio(14, { adc: 2 }),
  gpio12: gpio(12, { adc: 2 }),
  gnd: { name: 'GND' },
  gpio13: gpio(13, { adc: 2 }),
  sd2: { name: 'D2', unused: FLASH },
  sd3: { name: 'D3', unused: FLASH },
  cmd: { name: 'CMD', unused: FLASH },
  v5: { name: '5V' },
  gnd2: { name: 'GND' },
  gpio23: gpio(23),
  gpio22: gpio(22),
  gpio1: gpio(1, {}, 'GPIO1 TX'),
  gpio3: gpio(3, {}, 'GPIO3 RX'),
  gpio21: gpio(21),
  gnd3: { name: 'GND' },
  gpio19: gpio(19),
  gpio18: gpio(18),
  gpio5: gpio(5),
  gpio17: gpio(17),
  gpio16: gpio(16),
  gpio4: gpio(4, { adc: 2 }),
  gpio0: gpio(0, { adc: 2 }),
  gpio2: gpio(2, { adc: 2 }),
  gpio15: gpio(15, { adc: 2 }),
  sd1: { name: 'D1', unused: FLASH },
  sd0: { name: 'D0', unused: FLASH },
  clk: { name: 'CLK', unused: FLASH },
};

/** From one pin to the next down a row, in drawing units: one grid square. */
const PITCH = 20;
/** The first pin of each row, at the top: the 19 pins are centred on the board's middle. */
const FIRST = -9 * PITCH;

export const ESP32_PINS: readonly Esp32Pin[] = [
  ...LEFT_ROW.map((id, i) => ({ id, ...FACTS[id], x: -100, y: FIRST + i * PITCH })),
  ...RIGHT_ROW.map((id, i) => ({ id, ...FACTS[id], x: 100, y: FIRST + i * PITCH })),
];

/** The GPIOs alone. */
export const ESP32_GPIOS = ESP32_PINS.filter((p): p is Esp32Pin & { gpio: number } => p.gpio !== undefined);

/** Which converter each analog-capable GPIO is on, for analogRead(). */
export const ESP32_ADC: Readonly<Partial<Record<number, AdcUnit>>> = Object.fromEntries(
  ESP32_GPIOS.flatMap((p) => (p.adc ? [[p.gpio, p.adc]] : [])),
);

/** The body's half-width and half-height, inside the pins' leads. */
export const ESP32_BODY = { halfX: 80, halfY: 10 * PITCH - 10 };
