/**
 * The motor driver's pins on Bench's board: all 16 of Pololu's TB6612FNG carrier (item 713), in its own order, as the
 * board sits turned round so its control pins face left (towards the ESP32 that drives them). Down the left, its
 * control header from pin 8 up: GND, PWMB, BIN2, BIN1, STBY, AIN1, AIN2, PWMA. Down the right, its power header from
 * pin 8 up: GND, VMOT, BO1, BO2, AO2, AO1, VCC, GND (Pololu's schematic and dimension drawing). The chip's three VM pins
 * are joined on the board, as VMOT (through the board's reverse protection, which Bench leaves out), and its grounds
 * to all three GND pins.
 */
export interface DriverPin {
  readonly id: string;
  /** What the datasheet calls it. */
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

export const DRIVER_PINS: readonly DriverPin[] = [
  { id: 'gnd', name: 'GND', x: -100, y: -80 },
  { id: 'pwmb', name: 'PWMB', x: -100, y: -60 },
  { id: 'bin2', name: 'BIN2', x: -100, y: -40 },
  { id: 'bin1', name: 'BIN1', x: -100, y: -20 },
  { id: 'stby', name: 'STBY', x: -100, y: 0 },
  { id: 'ain1', name: 'AIN1', x: -100, y: 20 },
  { id: 'ain2', name: 'AIN2', x: -100, y: 40 },
  { id: 'pwma', name: 'PWMA', x: -100, y: 60 },
  { id: 'gnd2', name: 'GND', x: 100, y: -80 },
  { id: 'vm', name: 'VMOT', x: 100, y: -60 },
  { id: 'bo1', name: 'BO1', x: 100, y: -40 },
  { id: 'bo2', name: 'BO2', x: 100, y: -20 },
  { id: 'ao2', name: 'AO2', x: 100, y: 0 },
  { id: 'ao1', name: 'AO1', x: 100, y: 20 },
  { id: 'vcc', name: 'VCC', x: 100, y: 40 },
  { id: 'gnd3', name: 'GND', x: 100, y: 60 },
];

/** The body's half-width, and its top and bottom edges, inside the pins' leads: 8 pins a side, so a row's room lower down. */
export const DRIVER_BODY = { halfX: 80, top: -90, bottom: 70 };
