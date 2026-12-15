/**
 * What Claude can tell Bench to do, one command a line (parse.ts reads them). Things are named as the board names
 * them: parts by label (R1, USB1), a part's pin after a dot (R1.a, USB1.vbus), a circuit board by label (BB1, PCB1)
 * and its hole after a space or a dot (BB1 e15), a wire by label (W2), a PCB's track by its board and number
 * (PCB1.T2). Distances are millimetres on the table, as the parts are at true size.
 */
import type { Point } from '../geometry';

/** A part's settings as given: `ohms=330`, `supply=9v`. Numbers stay numbers. */
export type Settings = Readonly<Record<string, string | number>>;

/** Into a circuit board: which board, which hole, and (to put a particular leg in it) which pin. */
export interface Into {
  readonly board: string;
  readonly hole: string;
  readonly pin?: string;
}

/** Commands that change the board: each is one undo step (apply.ts). */
export type BoardCommand =
  | { readonly op: 'add'; readonly kind: string; readonly settings: Settings; readonly at?: Point; readonly into?: Into; readonly turn?: number }
  | { readonly op: 'move'; readonly what: string; readonly to?: Point; readonly into?: Into }
  | { readonly op: 'turn'; readonly what: string; readonly to?: number }
  | { readonly op: 'delete'; readonly what: readonly string[] }
  | { readonly op: 'set'; readonly what: string; readonly settings: Settings }
  | { readonly op: 'name'; readonly what: string; readonly name: string }
  | { readonly op: 'flip'; readonly what: string }
  | { readonly op: 'wire'; readonly from: string; readonly to: string }
  | { readonly op: 'board'; readonly kind: string; readonly at: Point; readonly size: { readonly width: number; readonly height: number } }
  | { readonly op: 'solder'; readonly board: string; readonly what: 'all' | readonly string[] }
  | { readonly op: 'cut'; readonly board: string; readonly hole: string }
  | { readonly op: 'track'; readonly pcb: string; readonly from: string; readonly to: string; readonly via: readonly Point[]; readonly width?: number }
  | { readonly op: 'plug'; readonly what: string; readonly into: string; readonly flipped: boolean }
  | { readonly op: 'unplug'; readonly what: string };

/** Commands about the board as it's open: undo, reading it, the view. */
export type SessionCommand =
  | { readonly op: 'undo' }
  | { readonly op: 'redo' }
  | { readonly op: 'read'; readonly what?: string }
  | { readonly op: 'checks' }
  | { readonly op: 'select'; readonly what: readonly string[] }
  | { readonly op: 'show'; readonly what?: string }
  | { readonly op: 'say'; readonly text: string }
  | { readonly op: 'wait'; readonly ms: number }
  /** The car on the chassis back where it started, standing still (the Drive window's Put it back). */
  | { readonly op: 'putback' }
  /** Where you stand with the remote (the Drive window's You): metres from where the car starts, and walls between. */
  | { readonly op: 'walk'; readonly metres: number; readonly walls: number }
  /** A thumbstick pushed to (x, y), each −1 to 1: as a hand holds it, not an edit. */
  | { readonly op: 'push'; readonly what: string; readonly x: number; readonly y: number }
  /** A push button or a thumbstick pressed and held, or let go (a stick let go springs back to the middle too). */
  | { readonly op: 'press'; readonly what: string; readonly down: boolean }
  /** The time bar: time stopped, or passing again (at a rate, if one's given: ¼ to 4 times the clock's). */
  | { readonly op: 'pause' }
  | { readonly op: 'play'; readonly rate?: number }
  /** Time moved on (or back, negative) a number of frames (20 ms each), and left paused there. */
  | { readonly op: 'step'; readonly frames: number }
  /** Time moved back (or forward, as far as it's been) by `seconds`, and left paused there: the time bar's tape. */
  | { readonly op: 'rewind'; readonly seconds: number };

/** Commands about the app: its projects and lessons, and where it is. */
export type AppCommand =
  | { readonly op: 'projects' }
  | { readonly op: 'open'; readonly name: string }
  | { readonly op: 'new'; readonly name: string }
  | { readonly op: 'lessons' }
  | { readonly op: 'lesson'; readonly which: string }
  | { readonly op: 'home' }
  | { readonly op: 'where' }
  | { readonly op: 'help' };

export type Command = BoardCommand | SessionCommand | AppCommand;

const BOARD_OPS: ReadonlySet<string> = new Set(['add', 'move', 'turn', 'delete', 'set', 'name', 'flip', 'wire', 'board', 'solder', 'cut', 'track', 'plug', 'unplug']);
const APP_OPS: ReadonlySet<string> = new Set(['projects', 'open', 'new', 'lessons', 'lesson', 'home', 'where', 'help']);

export const changesBoard = (command: Command): command is BoardCommand => BOARD_OPS.has(command.op);
export const aboutApp = (command: Command): command is AppCommand => APP_OPS.has(command.op);

/** What each command looks like, for `help` and for a command that couldn't be read. */
export const GRAMMAR: readonly string[] = [
  'projects · open <name> · new <name> · lessons · lesson <number or id> · home · where',
  'add <kind> [setting=value…] [at X,Y | into BB1 e15 [pin anode]] [turn 90]',
  'move R1 to X,Y | move R1 into BB1 e15 [pin a] · turn R1 [to 90] · delete R1 W2 PCB1.T1 · set R1 ohms=470 · name R1 "Limiter" · flip SW1 | flip M2 (a TT motor, upside down)',
  'wire R1.a to BB1 e15 (pins: R1.a, USB1.vbus; holes: BB1 e15)',
  'board breadboard|perfboard|stripboard|pcb|chassis at X,Y size WxH (mm)',
  'solder PB1 all | solder PB1 e15 e16 | solder PCB1 USB1 · cut SB1 c12',
  'track PCB1 USB1.vbus to R1.a [via X,Y …] [width 0.5]',
  'plug BANK1 into USB1 [flipped] · unplug BANK1',
  'read [R1] · checks · select R1 W2 · show [R1] · undo · redo · say "…" · wait 500ms · put back (the car, to its start)',
  'push JS1 0.5,-1 (a thumbstick: x right, y away, each −1 to 1) · press S1 | press JS1 (held) · let go S1 | let go JS1',
  'walk 150m [2 walls] (you, with the remote, that far from the car: 0.5 to 400 m, 0 to 4 walls)',
  'pause · play [at 0.5x] (time: ¼× to 4×) · step [5] | step back [5] (frames of 20 ms, then paused) · rewind 5s · forward 2s (as far as it’s been)',
];
