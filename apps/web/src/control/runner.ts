/**
 * Runs Claude's command lines in Bench as it's open, one after another, as a person would: each change shown being
 * made (the hand, hand/), then landed as one undo step, then waited for until the board has it. A line that can't be
 * done stops the rest, and says why. Readings wait for the circuit to have run a moment with the latest change.
 */
import { seated, seatWhen, type Seat } from '../builder/seat';
import type { Board } from '../builder/board';
import type { Selection } from '../builder/selection';
import { layoutOf } from '../layout/doc';
import { findBoard, findPart, findTrack, findWire, Refusal } from './address';
import { apply, type Applied } from './apply';
import { runAppCommand } from './app';
import { aboutApp, changesBoard, type BoardCommand, type Command } from './commands';
import { parseAll } from './parse';
import { readBoard } from './read';
import { clockText } from '../components/clockText';
import { FRAME } from '../sim/sim';

export type Speed = 'instant' | 'fast' | 'normal' | 'slow';

/** One line done (or not): what it was, and what came of it. */
export interface Step {
  readonly line: string;
  readonly ok: boolean;
  readonly says: string;
}

/** What shows a change being made, before it lands, and what it made after (control/hand). */
export interface Hand {
  /** Shows `command` being done on the board as it is (`before`), to end where `planned` has it. */
  perform(command: BoardCommand, seat: Seat, before: Board, planned: Board, signal: AbortSignal): Promise<void>;
  /** Lights up what a change made, once it's on the board. */
  landed(ids: readonly string[], seat: Seat): void;
  /** A line of what's going on, or of what Claude wants to say. */
  say(text: string | undefined): void;
}

const NO_HAND: Hand = {
  perform: () => Promise.resolve(),
  landed: () => undefined,
  say: () => undefined,
};

/** How long the circuit runs after a change before it's read: the power bank waits a tenth of a second for CC. */
const SETTLE_MS = 300;
/** How long a change may take to be drawn before Claude's told something's wrong. */
const LANDING_MS = 5000;

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Stopped());
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Stopped());
    });
  });

/** Runs the circuit `seconds` on, in steps of a frame: for a tab in the background, whose circuit isn't stepping. */
function runFor(sim: Seat['session']['sim'], seconds: number): void {
  const start = sim.getSnapshot().time;
  for (let i = 0; i < Math.ceil(seconds * 60) * 4 && sim.getSnapshot().time < start + seconds - 1e-6; i++) sim.step(1 / 60);
}

/** Stopped by you (Stop, or Esc): nothing more is done. */
export class Stopped extends Error {
  constructor() {
    super('Stopped by you.');
  }
}

function needSeat(): Seat {
  const seat = seated();
  if (!seat) throw new Refusal("Nothing's open: open a project (open <name>, or new <name>) or a lesson (lesson <number>) first.");
  return seat;
}

/** What a change made or touched, as something to pick: its parts, wires and circuit boards (tracks with their board's). */
function selectionOf(board: Board, ids: readonly string[]): Selection {
  const docs = layoutOf(board).boards;
  return {
    parts: ids.filter((id) => board.parts.some((p) => p.id === id && p.kind !== 'hole' && p.kind !== 'junction')),
    wires: ids.filter((id) => board.wires.some((w) => w.id === id)),
    boards: ids.filter((id) => docs.some((doc) => doc.id === id || (doc.tracks ?? []).some((t) => t.id === id))),
  };
}

/** Names (R1, W2, BB1, PCB1.T2) as ids. */
function idsNamed(board: Board, names: readonly string[]): string[] {
  return names.map((name) => {
    const track = findTrack(board, name);
    if (track) return track.id;
    const wire = findWire(board, name);
    if (wire) return wire.id;
    const doc = layoutOf(board).boards.find((one) => one.label.toLowerCase() === name.toLowerCase());
    if (doc) return doc.id;
    return findPart(board, name).id;
  });
}

export class Runner {
  private lastChange = 0;
  private hand: Hand = NO_HAND;

  setHand(hand: Hand): void {
    this.hand = hand;
  }

  /** Runs a script's lines; stops at the first that can't be done (or when `signal` is aborted). */
  async run(lines: readonly string[], speed: Speed, signal: AbortSignal): Promise<{ readonly ok: boolean; readonly steps: Step[] }> {
    const { commands, error } = parseAll(lines);
    const steps: Step[] = [];
    if (error) return { ok: false, steps: [{ line: lines.find((line) => parseAll([line]).error !== undefined) ?? '', ok: false, says: error }] };
    try {
      for (const { line, command } of commands) {
        try {
          const says = await this.one(command, speed, signal);
          steps.push({ line, ok: true, says });
        } catch (failure) {
          if (failure instanceof Stopped) throw failure;
          const says = failure instanceof Refusal ? failure.message : failure instanceof Error ? `Something went wrong: ${failure.message}` : String(failure);
          steps.push({ line, ok: false, says });
          return { ok: false, steps };
        }
      }
      return { ok: true, steps };
    } catch (failure) {
      if (failure instanceof Stopped) {
        steps.push({ line: '', ok: false, says: failure.message });
        return { ok: false, steps };
      }
      throw failure;
    } finally {
      this.hand.say(undefined);
    }
  }

  private async one(command: Command, speed: Speed, signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw new Stopped();
    if (aboutApp(command)) return runAppCommand(command);
    if (changesBoard(command)) return this.change(command, speed, signal);
    const seat = needSeat();
    const { history } = seat.session;
    switch (command.op) {
      case 'undo':
      case 'redo': {
        const done = command.op === 'undo' ? history.undo() : history.redo();
        if (!done) throw new Refusal(`There's nothing to ${command.op}.`);
        this.lastChange = performance.now();
        await this.landing(history.present);
        return command.op === 'undo' ? 'Undone.' : 'Redone.';
      }
      case 'read':
      case 'checks': {
        // The circuit runs a moment with the latest change before it's read (a power bank waits for CC). In a tab in
        // the background it isn't running (it steps with the screen's frames, and a hidden tab has none): it's run
        // here instead, and the answer says so.
        const now = needSeat();
        let note = '';
        if (!now.session.sim.isPlaying()) {
          note = `(Time is paused, at ${clockText(now.session.sim.getSnapshot().time)}: nothing on the board moves till it plays.)
`;
        } else if (document.visibilityState === 'visible') {
          const since = performance.now() - this.lastChange;
          if (since < SETTLE_MS) await sleep(SETTLE_MS - since, signal);
        } else {
          runFor(now.session.sim, SETTLE_MS / 1000);
          note = `(Bench's tab is in the background, where its circuit doesn't run: I ran it ${String(SETTLE_MS)} ms to read this.)\n`;
        }
        const text = readBoard(now.session.history.present, now.session.sim.getSnapshot(), command.op === 'read' ? command.what : undefined);
        return note + (command.op === 'checks' ? (text.split('\n').find((l) => l.startsWith('Checks:')) ?? 'Checks: nothing to fix.') : text);
      }
      case 'select': {
        const board = history.present;
        seat.session.select(selectionOf(board, idsNamed(board, command.what)));
        return command.what.length === 0 ? 'Picked nothing.' : `Picked ${command.what.join(', ')}.`;
      }
      case 'show': {
        const canvas = seat.session.canvas.current;
        if (!canvas) throw new Refusal('The board window isn’t open.');
        if (command.what === undefined) canvas.fit();
        else {
          const board = history.present;
          const doc = layoutOf(board).boards.find((one) => one.label.toLowerCase() === command.what?.toLowerCase());
          canvas.show(doc ? [doc.id] : [findPart(board, command.what).id]);
        }
        if (speed !== 'instant') await sleep(600, signal);
        return command.what === undefined ? 'Showing everything.' : `Showing ${command.what}.`;
      }
      case 'say':
        this.hand.say(command.text);
        if (speed !== 'instant') await sleep(Math.min(4000, 900 + command.text.length * 45), signal);
        return command.text;
      case 'wait':
        await sleep(command.ms, signal);
        return seat.session.sim.isPlaying() ? `Waited ${String(command.ms)} ms.` : `Waited ${String(command.ms)} ms, but time is paused: nothing on the board moved.`;
      case 'pause':
        seat.session.sim.setPlaying(false);
        return `Paused time at ${clockText(seat.session.sim.getSnapshot().time)}.`;
      case 'play': {
        const sim = seat.session.sim;
        if (command.rate !== undefined) sim.setRate(command.rate);
        sim.setPlaying(true);
        return `Time is passing${sim.getRate() === 1 ? '' : ` at ${String(sim.getRate())}× the clock’s`}.`;
      }
      case 'step': {
        const sim = seat.session.sim;
        sim.setPlaying(false);
        const frames = Math.abs(command.frames);
        if (command.frames < 0) await sim.seek(sim.getTimeline().now - frames * FRAME);
        else for (let i = 0; i < frames; i++) await sim.stepFrame();
        return `Moved ${command.frames < 0 ? 'back' : 'on'} ${String(frames)} frame${frames === 1 ? '' : 's'} (${String(Math.round(frames * FRAME * 1000))} ms), to ${clockText(sim.getSnapshot().time)}; time is paused there.`;
      }
      case 'rewind': {
        const sim = seat.session.sim;
        sim.setPlaying(false);
        const { start, end, now } = sim.getTimeline();
        await sim.seek(now - command.seconds);
        const at = sim.getTimeline();
        const limit = at.now <= start + 1e-6 && command.seconds > 0 ? ' (as far back as it goes: a minute, or the last change to the board)' : at.now >= end - 1e-6 && command.seconds < 0 ? ' (as far as it’s been)' : '';
        return `Time is at ${clockText(at.now)}${limit}, paused.${at.note ? ` ${at.note}` : ''}`;
      }
      case 'walk': {
        const sim = seat.session.sim;
        if (!sim.carPlan) throw new Refusal('There’s no car on the board to walk away from: it needs a chassis.');
        sim.setYou({ metres: command.metres, walls: command.walls });
        const you = sim.getSnapshot().air.you;
        return `You’re ${String(you.metres)} m from where the car starts, ${String(you.walls)} wall${you.walls === 1 ? '' : 's'} between.`;
      }
      case 'push': {
        const part = findPart(history.present, command.what);
        if (part.kind !== 'joystick') throw new Refusal(`${part.label} isn’t a thumbstick: only a stick is pushed.`);
        seat.session.stick(part.id, command.x, command.y);
        return command.x === 0 && command.y === 0 ? `Let ${part.label} back to the middle.` : `Pushed ${part.label} to ${String(command.x)}, ${String(command.y)}.`;
      }
      case 'press': {
        const part = findPart(history.present, command.what);
        if (part.kind !== 'button' && part.kind !== 'joystick') throw new Refusal(`${part.label} isn’t a push button or a thumbstick: nothing on it is pressed.`);
        seat.session.setHold(part.id, command.down);
        if (!command.down && part.kind === 'joystick') seat.session.stick(part.id, 0, 0);
        return command.down ? `Pressed ${part.label}, and holding it.` : `Let go of ${part.label}.`;
      }
      case 'putback': {
        const sim = seat.session.sim;
        if (!sim.carPlan) throw new Refusal('There’s no car on the board: it needs a chassis.');
        sim.resetCar();
        return 'Put the car back where it started.';
      }
    }
  }

  /** A change to the board: planned, shown being made, landed as one undo step, and waited for till it's drawn. */
  private async change(command: BoardCommand, speed: Speed, signal: AbortSignal): Promise<string> {
    const seat = needSeat();
    const ctx = { parts: seat.session.parts, boards: seat.boards };
    const base = seat.session.history.present;
    // Checked before anything's shown: a command that can't be done is said at once, and nothing moves.
    if (command.op !== 'board') findBoardsNamed(base, command);
    let planned: Applied = apply(base, command, ctx);
    if ('error' in planned) throw new Refusal(planned.error);
    if (speed !== 'instant') await this.hand.perform(command, seat, base, planned.board, signal);
    if (signal.aborted) throw new Stopped();
    // Landed only on the board it was planned on: if you changed it meanwhile, it's planned again on yours.
    let landed = seat.session.history.commit((board) => (board === base ? (planned as { board: Board }).board : board));
    if (!landed) {
      const now = seat.session.history.present;
      planned = apply(now, command, ctx);
      if ('error' in planned) throw new Refusal(`The board changed while I was doing that: ${planned.error}`);
      const again = planned;
      landed = seat.session.history.commit((board) => (board === now ? again.board : board));
      if (!landed) throw new Refusal('The board kept changing under me: try again.');
    }
    this.lastChange = performance.now();
    await this.landing(planned.board);
    const after = needSeat();
    after.session.select(selectionOf(planned.board, planned.touched));
    // A circuit board just drawn is brought up close: what's put on it next is seen being put there.
    if (command.op === 'board' && speed !== 'instant') {
      after.session.canvas.current?.show(planned.touched);
      await sleep(700, signal);
    }
    this.hand.landed(planned.touched, after);
    return planned.says;
  }

  /** Waits until the board on show is `board` (or a later one): the change has been drawn, and the circuit has it. */
  private async landing(board: Board): Promise<void> {
    await seatWhen((seat) => seat.session.board === board || seat.session.history.present !== board, LANDING_MS).catch(() => {
      throw new Refusal('The change didn’t show on the board in time.');
    });
  }
}

/** Throws a plain Refusal for a circuit board a command names that isn't there (before anything's shown). */
function findBoardsNamed(board: Board, command: BoardCommand): void {
  if (command.op === 'solder' || command.op === 'cut') findBoard(board, command.board);
  if (command.op === 'track') findBoard(board, command.pcb);
}
