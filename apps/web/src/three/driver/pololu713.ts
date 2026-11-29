import { drawn, printed, scaled, type Size } from '../core/units';

/**
 * Pololu's TB6612FNG Dual Motor Driver Carrier (item 713, board md08a): the board Bench's motor driver stands for in
 * 3D. Bench's driver is the TB6612FNG itself, joined up the way this board joins it (its VM pins together, its grounds
 * together), and Bench's figures for the chip come from Pololu's copy of its datasheet.
 *
 * Sources:
 * - Pololu's dimension drawing (tb6612fng-dual-motor-driver-carrier-dimensions.pdf, drawn 26 October 2018): the
 *   board, its holes, how thick it is and how tall its tallest part stands.
 * - Pololu's schematic (TB6612FNG Dual Motor Driver Carrier, ©2013): which header pin is which, and what's on it.
 * - The TB6612FNG datasheet (Toshiba, 2008-05-09), p.8: the chip's package, SSOP24-P-300-0.65A.
 * - Pololu's 3D model of the board (tb6612fng-dual-motor-driver-carrier.step, 2018-12-20): where each small part sits
 *   and how big it is, measured off it. The model itself isn't reused: no licence is given for it.
 * - KiCad's PinHeader_1x08_P2.54mm_Vertical (reused, shells/kicad/pinheader-1x08.glb): the two strips of pins.
 *
 * Built lying flat, as seen from above with pin 1 of both headers at the top: the power header (GND, VCC, AO1, AO2, BO2,
 * BO1, VMOT, GND) down the left at x = 0, the control header (PWMA, AIN2, AIN1, STBY, BIN1, BIN2, PWMB, GND) down the
 * right at x = 12.7, each pin 1 at z = 0 and each next pin 2.54 mm further in +z. The headers' plastic stands on the
 * table (y = 0), as on a breadboard, with the board on top of it and the pins going down into the breadboard.
 */
export const BOARD = {
  wide: printed(15.24, 'across: 0.600″ (printed 15.2 mm)'),
  long: printed(20.32, 'long: 0.800″ (printed 20.3 mm)'),
  thick: printed(1.02, 'the board, thick'),
  rows: printed(12.7, 'between the two rows of pins'),
  pitch: printed(2.54, 'from one pin to the next'),
  margin: printed(1.27, 'from the outermost pins to the board’s edges'),
  hole: printed(1.02, 'each hole, across'),
  tallest: printed(1.8, 'the tallest part, above the board'),
  pad: drawn(1.7, 'the tinned ring round each hole, across: not on the drawing'),
} as const satisfies Record<string, Size>;

/** The TB6612FNG's package, SSOP24-P-300-0.65A, from its datasheet's drawing (p.8). */
export const CHIP = {
  long: printed(7.8, 'body, long (±0.2)'),
  wide: printed(5.6, 'body, wide (±0.2)'),
  thick: printed(1.2, 'body, thick (±0.2)'),
  standoff: printed(0.1, 'body above the board (+0.1/−0.05)'),
  span: printed(7.6, 'from lead end to lead end, across (±0.3)'),
  pitch: printed(0.65, 'from one lead to the next'),
  lead: printed(0.22, 'each lead, wide (±0.1)'),
  leadThick: printed(0.15, 'each lead, thick'),
  foot: printed(0.45, 'each lead’s foot on the board (±0.2)'),
  dot: drawn(0.8, 'the dot by pin 1, across: drawn as a circle, its size not printed'),
} as const satisfies Record<string, Size>;

/**
 * What's inside the chip's black body: a small slab of silicon, the circuit itself, on a metal pad, with a fine wire
 * from it out to each lead. That is how a package like this is built; the datasheet draws only its outside, so
 * every size here is drawn, to fit inside the printed body.
 */
export const INSIDE = {
  pad: drawn(3.4, 'the metal pad the silicon sits on, across and along'),
  padThick: drawn(0.15, 'that pad, thick: the leads’ own thickness'),
  die: drawn(2.6, 'the silicon, across and along'),
  dieThick: drawn(0.25, 'the silicon, thick'),
  wire: drawn(0.05, 'each wire, thick: far finer in the real thing, drawn to be seen'),
} as const satisfies Record<string, Size>;

/** The plastic and pins of KiCad's header, as the reused model has them: here, to place the board on it. */
export const HEADER = {
  tall: printed(2.54, 'the plastic strip, tall (KiCad’s model)'),
} as const satisfies Record<string, Size>;

/** A small part on the board: its middle (x across, z along, in the board's frame above) and its size. */
export interface Placed {
  readonly x: Size;
  readonly z: Size;
  readonly across: Size;
  readonly along: Size;
  readonly tall: Size;
}

const off = (what: string, x: number, z: number, across: number, along: number, tall: number): Placed => ({
  x: scaled(x, `${what}: its middle, across`),
  z: scaled(z, `${what}: its middle, along`),
  across: scaled(across, `${what}: across`),
  along: scaled(along, `${what}: along`),
  tall: scaled(tall, `${what}: tall, above the board`),
});

/** The chip's middle on the board, measured off Pololu's 3D model: a little left of and below the board's middle. */
export const CHIP_AT = { x: scaled(6.1, 'the chip’s middle, across'), z: scaled(8.79, 'the chip’s middle, along') } as const;

/**
 * The parts round the chip, each where Pololu's 3D model has it, sized as it has them (their ends included). Which
 * small capacitor is which value, or which resistor, the schematic doesn't say by place: they're named by kind here.
 */
export const SMALL = {
  /** C1, 10 µF on the motor supply: the biggest part, and the tallest (1.8 mm, as the drawing prints). */
  bigCapacitor: off('the 10 µF capacitor', 3.74, 1.52, 3.4, 1.8, 1.8),
  capacitorTop1: off('a small capacitor by the big one', 8.39, 1.9, 0.9, 1.7, 0.9),
  capacitorTop2: off('the small capacitor at the end', 9.91, 2.16, 0.9, 1.7, 0.9),
  capacitorBottom: off('the small capacitor by the transistor', 8.26, 15.11, 1.7, 0.9, 0.9),
  resistorTop: off('the resistor by the big capacitor', 6.855, 1.905, 0.95, 1.75, 0.65),
  resistorBottom: off('the resistor by the transistor', 8.255, 16.635, 1.75, 0.95, 0.65),
  /** Q1: the transistor that blocks a motor supply wired the wrong way round (SOT-23, its three legs included). */
  transistor: off('the reverse-protection transistor', 3.405, 15.62, 2.55, 3.0, 1.2),
  /** The 6.8 V zener that keeps the transistor's gate safe (its two ends included). */
  zener: off('the zener diode', 5.965, 15.65, 1.35, 2.7, 1.1),
} as const;

/** What the board prints by each header pin, from pin 1: power header, then control header (schematic, and the drawing's underside). */
export const POWER_ROW = ['GND', 'VCC', 'AO1', 'AO2', 'BO2', 'BO1', 'VMOT', 'GND'] as const;
export const CONTROL_ROW = ['PWMA', 'AIN2', 'AIN1', 'STBY', 'BIN1', 'BIN2', 'PWMB', 'GND'] as const;

/** Bench's driver pins, by id, as pins on the board's two headers. */
export const CARRIER_PINS: Readonly<Record<string, string>> = {
  vcc: 'power2',
  stby: 'control4',
  ain1: 'control3',
  ain2: 'control2',
  pwma: 'control1',
  bin1: 'control5',
  bin2: 'control6',
  pwmb: 'control7',
  gnd: 'control8',
  vm: 'power7',
  ao1: 'power3',
  ao2: 'power4',
  bo1: 'power6',
  bo2: 'power5',
  gnd2: 'power8',
  gnd3: 'power1',
};
