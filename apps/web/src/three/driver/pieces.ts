import type { PieceInfo } from '../core/model';

/**
 * The carrier's pieces: the board, what's on it, the two strips of pins under it, and last what's inside the chip,
 * which shows through x-ray or taken apart.
 */
export const CARRIER_PIECES = ['board', 'chip', 'capacitors', 'resistors', 'protection', 'powerHeader', 'controlHeader', 'die', 'wires'] as const;
export type CarrierPiece = (typeof CARRIER_PIECES)[number];

const DRAWING = 'Pololu’s dimension drawing of the TB6612FNG carrier (26 October 2018)';
const SCHEMATIC = 'Pololu’s schematic of the carrier';
const MEASURED = 'where and how big, measured off Pololu’s 3D model of the board';
const KICAD = 'KiCad’s PinHeader_1x08_P2.54mm_Vertical model, reused (CC-BY-SA 4.0; see Credits in Settings)';

export const CARRIER_INFO: Readonly<Record<CarrierPiece, PieceInfo>> = {
  board: {
    name: 'Board',
    does: 'Pololu’s little board the chip is soldered to: it joins the chip’s three motor-supply pins and its four grounds, and brings everything out to 16 pins 2.54 mm apart, to fit a breadboard.',
    source: `${DRAWING}: 15.2 × 20.3 mm, 1.02 mm thick, two rows 12.70 mm apart. Its green is Pololu’s model’s.`,
  },
  chip: {
    name: 'TB6612FNG',
    does: 'Toshiba’s driver: two H-bridges of four switches each, and the logic that sets them from your pins. The dot marks pin 1.',
    source: 'TB6612FNG datasheet, p.8 (SSOP24-P-300-0.65A): 7.8 × 5.6 × 1.2 mm, 24 leads 0.65 mm apart. Where it sits: measured off Pololu’s 3D model.',
  },
  capacitors: {
    name: 'Capacitors',
    does: 'They smooth the two supplies right by the chip: 10 µF (the big one) and 0.1 µF and 0.47 µF on the motor supply, 0.1 µF on the logic supply.',
    source: `${SCHEMATIC} gives their values; ${MEASURED}. Which small one is which isn’t marked: they look the same.`,
  },
  resistors: {
    name: 'Resistors',
    does: '100 kΩ on the protection transistor’s gate, and 1 Ω in series with the 10 µF capacitor.',
    source: `${SCHEMATIC} gives their values; ${MEASURED}.`,
  },
  protection: {
    name: 'Reverse protection',
    does: 'A transistor in the motor supply that only lets current through the right way round, so a battery wired backwards can’t harm the chip, and a 6.8 V zener that keeps its gate safe. Bench’s driver doesn’t model it.',
    source: `${SCHEMATIC}: the transistor between VMOT and VM, the zener on its gate; ${MEASURED}.`,
  },
  powerHeader: {
    name: 'Power pins',
    does: 'Down one side: GND, VCC, the two motors’ outputs (AO1, AO2, BO2, BO1), VMOT and GND again. The motors, their supply and the logic supply join here.',
    source: `${KICAD}, turned over as it’s soldered for a breadboard; pin names from ${SCHEMATIC}.`,
  },
  controlHeader: {
    name: 'Control pins',
    does: 'Down the other side: PWMA, AIN2, AIN1, STBY, BIN1, BIN2, PWMB and GND. Your ESP32’s pins join here.',
    source: `${KICAD}, turned over as it’s soldered for a breadboard; pin names from ${SCHEMATIC}.`,
  },
  die: {
    name: 'The silicon',
    does: 'The chip itself: a sliver of silicon a few millimetres across, with the eight power switches that drive two motors and the logic that works them built into its surface. The black body is only its case.',
    source: 'Inside, so not on the datasheet, which draws the package’s outside: an illustration of how such a package is built, on its metal pad. Its size isn’t published: drawn. Silicon’s colour is measured (physicallybased.info).',
  },
  wires: {
    name: 'Bond wires',
    does: 'A hair-thin wire from the silicon out to each of the 24 leads: the only way in or out of the chip for power, for your signals and for the motors’ current.',
    source: 'Inside, so not on the datasheet: an illustration. One straight wire to each lead, far thicker than the real ones so they can be seen; real ones arc up and over, and the pins that carry motor current may have more than one. Drawn gold-coloured.',
  },
};
