import type { ChipPin } from '../../sim';

/**
 * What an ESP32 board says of its pins close up, in its own view and in focus on the board alike: which of them your
 * program has set up, and what each is doing.
 */

/**
 * The name of a pin's label point beside it: level with the board's top, just off its edge. The point named for the
 * pin itself is under its tip, which is under the table once the board stands on one.
 */
export const besidePin = (id: string) => `${id}Beside`;

/** What the ESP32 selected on the board is doing, once your pin model is written. */
export interface DevKitCLive {
  /** By Bench's pin id ("gpio2"). */
  readonly pins: Readonly<Record<string, ChipPin>>;
  readonly supplyAmps: number;
}

/** A pin's state in a few words, for its label: driving, reading, or nothing worth saying (undefined). */
export function pinState(pin: ChipPin): string | undefined {
  if (pin.mode === 'output') return pin.high ? 'driving HIGH' : 'driving LOW';
  if (pin.floating && pin.mode === 'input') return undefined;
  if (pin.level === 'high') return 'HIGH';
  if (pin.level === 'low') return 'LOW';
  return pin.level === 'unknown' ? '?' : undefined;
}

/** A pin with something to say: its id on Bench's board, its GPIO number, and what it's doing. */
export interface ActivePin {
  readonly id: string;
  readonly gpio: number;
  readonly state: string;
}

/** The pins with something to say, of those the model has somewhere to hang a label for. */
export function activePins(live: DevKitCLive | undefined, labelled: (id: string) => boolean): ActivePin[] {
  const active: ActivePin[] = [];
  for (const [id, pin] of Object.entries(live?.pins ?? {})) {
    const state = pinState(pin);
    if (state && labelled(id)) active.push({ id, gpio: pin.gpio, state });
  }
  return active;
}

/** What a card says of the chip, its can or its module: the pins your program has set up, right now. */
export function pinsNow(active: readonly ActivePin[]): string {
  return active.length > 0 ? `Right now: ${active.map((pin) => `GPIO${String(pin.gpio)} ${pin.state}`).join(', ')}.` : 'Right now: no pin set up by your program yet.';
}
