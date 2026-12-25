/**
 * What you're working on: the ESP32 whose program the Code window shows and whose printing the Serial Monitor shows,
 * and the part whose source the Code window shows. It's what you last asked for (Edit program, Edit source, a
 * window's own tabs), and it stays until you ask for something else.
 *
 * What's picked on the board doesn't change it. Picking is how you work the circuit, and you do it all the time
 * while your code runs: a thumbstick to push, a switch to flip, the other ESP32 to read its pins in the Inspector,
 * nothing at all so the arrow keys reach the stick. If the windows followed the selection, each of those would take
 * the program you're writing, and what it prints, out from under you.
 *
 * Kept with the board's session, so the Code window and the Serial Monitor always agree, and a board just opened
 * starts fresh (part ids repeat from one board to the next).
 */
import type { Board, PlacedPart } from './board';
import { CATALOG } from './catalog';
import type { Selection } from './selection';

export interface Working {
  /** The ESP32 being worked on, by its part id: its program is open, and the Serial Monitor shows what it prints. */
  readonly chip: string | undefined;
  /** The part whose source is open, by its part id. */
  readonly part: string | undefined;
}

export const NOT_WORKING: Working = { chip: undefined, part: undefined };

/** What a part is taken up for: its program (an ESP32's), or its source. */
export type Work = 'program' | 'source';

/** Whether a part runs a program of yours: an ESP32. */
export const runsProgram = (part: PlacedPart) => part.kind === 'esp32';

/** Whether a part has source to read: everything but wiring. */
export const hasSource = (part: PlacedPart) => CATALOG[part.kind].modules.length > 0;

/** The board's ESP32s, in the order they were put on it: what a window's tabs list. */
export const chipsOn = (board: Board): PlacedPart[] => board.parts.filter(runsProgram);

/** The part picked alone, with no wire or circuit board picked beside it. */
export function pickedAlone(selection: Selection): string | undefined {
  return selection.parts.length === 1 && selection.wires.length === 0 && selection.boards.length === 0 ? selection.parts[0] : undefined;
}

/**
 * `id` taken up for its program or for its source, the other left as it was: going to another chip's program leaves
 * the source that was open, open. A part that hasn't got what's asked for (a resistor's program, a wire's source)
 * changes nothing. The same object when nothing changes.
 */
export function takeUp(working: Working, board: Board, id: string, as: Work): Working {
  const part = board.parts.find((p) => p.id === id);
  if (!part) return working;
  if (as === 'program') return runsProgram(part) && working.chip !== id ? { ...working, chip: id } : working;
  return hasSource(part) && working.part !== id ? { ...working, part: id } : working;
}

/**
 * What's being worked on, as the parts on the board now. The chip is the one asked for, or the board's first ESP32
 * until one has been (a page just opened, or the one asked for deleted): a board with an ESP32 always has a program
 * to show. A part deleted is left out, and is back if undo brings it back.
 */
export function onBoard(working: Working, board: Board): { readonly chip: PlacedPart | undefined; readonly part: PlacedPart | undefined } {
  const chip = board.parts.find((p) => p.id === working.chip);
  const part = board.parts.find((p) => p.id === working.part);
  return { chip: chip && runsProgram(chip) ? chip : chipsOn(board).at(0), part: part && hasSource(part) ? part : undefined };
}

/**
 * The part picked alone on the board whose source isn't the one open: what the Code window offers to show instead,
 * since it doesn't go there by itself. Undefined for wiring (it has no code), and for the part already open.
 */
export function offered(board: Board, selection: Selection, open: PlacedPart | undefined): PlacedPart | undefined {
  const picked = board.parts.find((p) => p.id === pickedAlone(selection));
  return picked && hasSource(picked) && picked.id !== open?.id ? picked : undefined;
}
