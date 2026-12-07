import { ENERGIZER_522, ENERGIZER_E91, Led, sweep, USB_CABLE_OHMS, USB_VOLTS, WORN_AA, type IvPoint, type ModuleClasses } from '@bench/engine';

/** The parts box: what every lesson and Build mode pick from. */

export interface Supply {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  /** Its push with nothing connected, V. */
  readonly volts: number;
  /** Resistance inside it (and its cable), Ω. */
  readonly ohms: number;
}

/** A USB port's 5 V, through a 1 m cable: the engine's, the same the ESP32 board's USB socket gets. */
export { USB_CABLE_OHMS };

/** Cells in series: their pushes add, and so do their resistances. */
const cells = (count: number, cell: { readonly volts: number; readonly ohms: number }) => ({ volts: count * cell.volts, ohms: count * cell.ohms });

/** The last is what a battery with no (or an unknown) setting is. */
export const SUPPLIES: readonly Supply[] = [
  { id: 'aa', label: '3 V', detail: '2 × AA', ...cells(2, ENERGIZER_E91) },
  { id: '4aa', label: '6 V', detail: '4 × AA', ...cells(4, ENERGIZER_E91) },
  { id: '4aa-worn', label: '4.8 V', detail: '4 × AA, worn', ...cells(4, WORN_AA) },
  { id: 'usb', label: '5 V', detail: 'USB', volts: USB_VOLTS, ohms: USB_CABLE_OHMS },
  { id: '9v', label: '9 V', detail: '9 V battery', ...ENERGIZER_522 },
];

/**
 * The values in a beginner's resistor kit (the E6 series), after 0: a plain jumper wire instead of a resistor. And
 * 5.1 kΩ (E24), what a USB-C board puts from each CC pin to GND to ask for power (engine: parts/usb-c.ts).
 */
export const RESISTOR_STOPS: readonly number[] = [
  0,
  ...[10, 100, 1000, 10000].flatMap((decade) => [1, 1.5, 2.2, 3.3, 4.7, 6.8].map((m) => Math.round(m * decade))),
  100000,
  5100,
].sort((a, b) => a - b);

/** Points read off the Kingbright WP7113ID datasheet's "forward current vs. forward voltage" graph. */
export const DATASHEET_POINTS: readonly IvPoint[] = [
  [1.6, 0.3],
  [1.63, 0.6],
  [1.7, 2],
  [1.78, 4],
  [1.875, 8],
  [1.89, 10],
  [1.93, 12.4],
  [1.955, 15],
  [2.0, 20],
].map(([volts, milliamps]) => ({ volts, amps: milliamps / 1000 }));

/** The faintest current the LED datasheet's graph plots: below it, there's nothing on record to see. */
export const GLOW_AMPS = Math.min(...DATASHEET_POINTS.map((p) => p.amps));

/** Measures an LED's code across 0–3 V (Bench's default unless given another), or undefined while it isn't written. */
export function measureLed(led: ModuleClasses['led'] = Led): IvPoint[] | undefined {
  try {
    return sweep((a, b) => new led('D1', a, b), 0, 3, 150);
  } catch {
    return undefined; // A model with a bug shows its error elsewhere; the graph just leaves it out.
  }
}
