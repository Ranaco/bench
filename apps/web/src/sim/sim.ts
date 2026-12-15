/**
 * The board, simulated: the live circuit kept in step with the board, time moving on (with the ESP32's program, if
 * there is one), what happens over time recorded, and a fresh reading of everything for whoever's drawing it.
 */
import { electricalNets } from '../layout/copper';
import { capture, Circuit, DEFAULTS, enginePolicy, restore, TICK, type Air, type Esp32Model, type Part, type Policy, type Saved, type ServoModel } from '@bench/engine';
import { type Board } from '../builder/board';
import { ESP32_GPIOS } from '../kinds/esp32/board';
import { flowSpeed } from '../flow';
import { PLAIN, type ReadContext } from '../kinds/kind';
import { LiveBoard, type CodeFor, type LivePart, type LiveWire } from './live';
import { Programs, type ProgramFor, type ProgramHost, type ProgramsSaved } from './programs';
import type { BoardSnapshot, MeterReadout, PartReading, ServoSignal, Trace, WireReading, You } from './readings';
import { makeAir, radioUnwritten, reachOf, YOU_AT_FIRST, YOU_LIMITS } from './air';
import { boardHeat, type BoardHeat } from './heat';
import { meterReadout, READOUT_SECONDS } from './readout';
import { CarLink, START } from './car';
import { CHECKPOINT_TICKS, Tape, type Input } from './tape';
import type { CarPlan } from '../car/make';

const EMPTY: BoardSnapshot = {
  time: 0,
  parts: {},
  wires: {},
  tracks: {},
  pins: {},
  grounded: false,
  converged: true,
  unsettled: [],
  notWritten: [],
  error: undefined,
  unpowered: 0,
  pace: 1,
  programs: {},
  program: undefined,
  readout: undefined,
  heat: undefined,
  vehicle: undefined,
  air: { you: YOU_AT_FIRST, failed: undefined, unwritten: false, reach: undefined },
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** How the board's objects are saved for a rewind: the engine's way, and the car's plan, which is the board's, kept. */
const boardPolicy: Policy = (owner, key) => (owner instanceof CarLink && key === 'planned' ? 'as-is' : enginePolicy(owner, key));

/** Everything on the board at one moment, as save() took it: give it to restore() to go back there. */
export interface Checkpoint {
  /** The circuit's time then, s, and in ticks. */
  readonly time: number;
  readonly tick: number;
  readonly saved: Saved;
  /** The memos that go back their own way (KindModel.rewind), and what each kept. */
  readonly memos: readonly { readonly memo: unknown; readonly restore: (memo: unknown, saved: unknown, time: number) => void; readonly saved: unknown }[];
  readonly programs: ProgramsSaved;
  /** What the board's own records held then: kept by reference, since each is made afresh, never changed. */
  readonly records: {
    readonly quietSince: number | undefined;
    readonly readoutAt: number;
    readonly readout: MeterReadout | undefined;
    readonly heat: BoardHeat | undefined;
    readonly averages: Map<Part, number>;
    readonly snapshot: BoardSnapshot;
    readonly stepError: string | undefined;
    readonly you: You;
  };
}

/** The time bar's view of the board's time (BoardSim.getTimeline), s of circuit time. */
export interface Timeline {
  /** The earliest it can go back to, and the furthest it's been. */
  readonly start: number;
  readonly end: number;
  /** Where it is: the moment shown while the playhead is dragged, else now. */
  readonly now: number;
  readonly playing: boolean;
  readonly rate: number;
  /** Going back to a moment (programs being brought back), or a moment shown while the playhead's dragged. */
  readonly seeking: boolean;
  readonly previewing: boolean;
  /** Why the last move back couldn't bring everything back as it was. */
  readonly note: string | undefined;
}

/** What a rewind can only go back within: the circuit's parts, and the programs running (see BoardSim.cut). */
interface Makeup {
  readonly topology: number;
  readonly programs: number;
  readonly car: string;
}

/** The most circuit time a slow program can leave owing, in ticks: past this, the board just runs behind real time. */
const MAX_BACKLOG = 250;
/** How much asked-for time the pace is worked out over, s. */
const PACE_SECONDS = 0.5;
/** The slowest the board can be asked to run, of full speed: slow motion, never a standstill. */
const SLOWEST = 0.02;

/** How fast you can ask time to pass, against the clock's: from a quarter of real time to four times it. */
export const RATES = [0.25, 0.5, 1, 2, 4] as const;
/** One frame of the time bar's step, s of circuit time: 20 ticks, a whole number of them, so it lands on a tick. */
export const FRAME = 0.02;

/** How often, at most, a board that's catching up tells its listeners where it's got to, ms: about once a frame. */
const SHOWN_EVERY_MS = 12;

/**
 * Lets the page do whatever else is waiting (draw a frame that's due, take a click), then carries straight on: not
 * a wait for the next frame, which would hold a board back that was only waiting on its program.
 */
function letThePageIn(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}

export class BoardSim {
  readonly circuit = new Circuit();
  private readonly live: LiveBoard;
  private readonly programs: Programs;
  /** Ticks of time owed to a board with a program on it, worked off by drain(). */
  private owed = 0;
  /** Time asked for that's less than a tick: carried on to the next ask, so time moves in whole ticks. */
  private fraction = 0;
  private draining: Promise<void> | undefined;
  /**
   * The longest the circuit is moved on for at a stretch before the page gets a turn, ms. On a board too big to work
   * out as fast as it happens, the circuit's time then passes slower than the clock's (see `pace`) and the page
   * stays as quick as ever, rather than each frame taking longer and longer. Infinity (as it starts, and for tests):
   * every step moves on all the time it's asked to, however long that takes.
   *
   * With no program on the board, a frame moves the circuit on for this long and lets go of the rest of the time it
   * was asked for. With one, time is owed (up to MAX_BACKLOG) and worked off in stretches of this much work on the
   * circuit, the page let in between them: time spent waiting on the program isn't time the page was kept waiting,
   * so it isn't counted.
   */
  frameBudget = Infinity;
  /** Time asked for and time moved on since the pace was last worked out, s, and the pace then. */
  private asked = 0;
  private moved = 0;
  private pace = 1;
  /** How fast the circuit's time passes against the clock's while a part is looked at close up (see `setSpeed`). */
  private speed = 1;
  /** Whether time is passing at all: the time bar's play and pause. */
  private playing = true;
  /** How fast you've asked time to pass (one of RATES): the time bar's. Focus's slow motion slows it further. */
  private rate = 1;
  /** How far each wire's flow dots have travelled, by wire id. */
  private readonly flows = new Map<string, number>();
  /** Each part's average current over the last frame's ticks: what the flow dots show. */
  private averages = new Map<Part, number>();
  /** When the last readout was taken, circuit time (see readout.ts). */
  private readoutAt = 0;
  /** The last readout's averages, while a program was switching pins in its time. */
  private readout: MeterReadout | undefined;
  /** Where the board's power turned into heat over the last readout. */
  private heat: BoardHeat | undefined;
  /** When the batteries last stopped supplying current, circuit time; undefined while one is. */
  private quietSince: number | undefined = 0;
  private readonly listeners = new Set<() => void>();
  private snapshot: BoardSnapshot = EMPTY;
  private stepError: string | undefined;
  /** The board as last synced: whose wires say which chip pin each servo's signal is on. */
  private board: Board | undefined;
  /** What reaches each servo's signal pin, by part id (see linkServos). */
  private readonly servoSignals = new Map<string, () => ServoSignal>();
  /** The car on the board, if there's a chassis on it: driven as the circuit moves on (sim/car.ts). */
  private readonly car: CarLink;
  /** Where you are, with the remote: how far from the car's start, and the walls between. Not saved. */
  private you: You = YOU_AT_FIRST;
  /** The air between the chips (sim/air.ts). */
  private readonly air: Air;
  /** The record of time that lets it go back (tape.ts): moments saved, and what your hand did between them. */
  private readonly tape = new Tape<Checkpoint>();
  /** The tick the board was last saved at (or put back to): saved once a tick, however often it's passed. */
  private savedAt = -1;
  /** What the board is made of, as the tape began with it: when that changes, the tape starts again (see cut()). */
  private made: Makeup | undefined;
  /** Going back to a moment (see seek()): where to, and the run there under way. Nothing else moves meanwhile. */
  private seeking: { target: number; running: Promise<void> } | undefined;
  /** What was asked of the board while it was going back: done once it's there. */
  private readonly waiting: (() => void)[] = [];
  /** What your hand did while a tick was under way, done at the start of the next one (see input()). */
  private hand: Input[] = [];
  /** The moment shown while the time bar's playhead is dragged: the board as saved then (see preview()). */
  private previewing: BoardSnapshot | undefined;
  /** Why the last move back couldn't bring everything back as it was, for the time bar. */
  private note: string | undefined;
  /** The time bar's view, made afresh whenever anything's said to have changed. */
  private timeline: Timeline = { start: 0, end: 0, now: 0, playing: true, rate: 1, seeking: false, previewing: false, note: undefined };

  /**
   * `programs` runs the ESP32's program; without it, an ESP32 sits on the board doing nothing. `code` says which code
   * each part is built from: Bench's defaults, unless told otherwise.
   */
  constructor(programs?: ProgramHost, code: CodeFor = () => DEFAULTS, programFor?: ProgramFor) {
    this.live = new LiveBoard(this.circuit, code);
    this.programs = new Programs(this.circuit, programs, programFor);
    this.car = new CarLink(this.circuit);
    this.air = makeAir({
      idOf: (machine) => this.programs.idOf(machine),
      part: (id) => this.live.parts.get(id)?.doc,
      code: (id) => this.live.parts.get(id)?.code,
      car: () => {
        const plan = this.car.plan;
        const pose = this.car.pose;
        return plan && pose ? { plan, pose, start: START } : undefined;
      },
      you: () => this.you,
    });
    this.programs.setAir(this.air);
  }

  /** Where you stand with the remote: how far from where the car starts (m), and how many walls between. */
  setYou(you: You): void {
    const metres = Math.min(YOU_LIMITS.furthest, Math.max(YOU_LIMITS.nearest, Number.isFinite(you.metres) ? you.metres : YOU_AT_FIRST.metres));
    const walls = Math.min(YOU_LIMITS.walls, Math.max(0, Math.round(Number.isFinite(you.walls) ? you.walls : 0)));
    if (metres === this.you.metres && walls === this.you.walls) return;
    this.input({ kind: 'you', you: { metres, walls } });
  }

  /** Everything that joins parts outside the circuit, done again whenever parts are rebuilt: servos' pulses, the car. */
  private link(): void {
    this.linkServos();
    this.car.link(this.board, this.live.parts);
  }

  /** The car the board makes, as last built: undefined with no chassis on it. */
  get carPlan(): CarPlan | undefined {
    return this.car.plan;
  }

  /**
   * Puts the car back where it started, standing still, and starts the program on each ESP32 riding on it again from
   * the top: a route is tried again from its start. Not an edit to the board: where it drives isn't saved.
   */
  resetCar(): void {
    if (this.wait(() => {
      this.resetCar();
    }))
      return;
    // Not something time can go back across: the tape starts again from here.
    this.cut();
    this.car.reset();
    const riders = new Set(this.car.plan?.riders ?? []);
    const chips = [...this.live.parts.values()].filter((live) => live.doc.kind === 'esp32' && riders.has(live.doc.id));
    for (const chip of chips) this.programs.restart(chip.doc.id);
    if (chips.length > 0) {
      this.programs.sync(this.chips());
      this.link();
    }
    this.step(0);
  }

  /** Each chip's program from now on: a chip whose program has changed starts it again, from the top. */
  setPrograms(programFor: ProgramFor): void {
    if (this.wait(() => {
      this.setPrograms(programFor);
    }))
      return;
    this.programs.setPrograms(programFor);
    this.programs.sync(this.chips());
    this.link();
    this.checkMakeup();
    this.step(0);
  }

  /** Brings the circuit in line with `board`, keeping every part that's still there. */
  sync(board: Board): void {
    if (this.wait(() => {
      this.sync(board);
    }))
      return;
    this.board = board;
    this.previewing = undefined;
    const { goneWires } = this.live.sync(board);
    for (const id of goneWires) this.flows.delete(id);
    this.programs.sync(this.chips());
    this.link();
    this.checkMakeup();
    this.step(0);
  }

  /**
   * Gives each servo the pulses its signal pin gets: from the chip pin its signal is wired to, read afresh every step
   * from that chip's program, but only while the servo's GND is the chip's (pulses are measured from it) and the chip
   * is running. Done again whenever parts or programs are rebuilt, since a rebuilt servo is a new one.
   */
  private linkServos(): void {
    this.servoSignals.clear();
    const board = this.board;
    if (!board) return;
    const net = electricalNets(board);
    const pins = new Map<string, { readonly chip: string; readonly label: string; readonly gpio: number }>();
    const grounds = new Map<string, Set<string>>();
    for (const doc of board.parts) {
      if (doc.kind !== 'esp32') continue;
      for (const pin of ESP32_GPIOS) pins.set(net({ part: doc.id, pin: pin.id }), { chip: doc.id, label: doc.label, gpio: pin.gpio });
      grounds.set(doc.id, new Set(['gnd', 'gnd2', 'gnd3'].map((pin) => net({ part: doc.id, pin }))));
    }
    for (const [id, live] of this.live.parts) {
      if (live.doc.kind !== 'servo') continue;
      const servo = live.part as ServoModel;
      const source = pins.get(net({ part: id, pin: 'signal' }));
      const grounded = source !== undefined && grounds.get(source.chip)?.has(net({ part: id, pin: 'gnd' })) === true;
      const from = source && `${source.label} GPIO${String(source.gpio)}`;
      const pulse = () => {
        if (!source || !grounded) return undefined;
        const machine = this.programs.machine(source.chip);
        return machine?.chip.power === 'running' ? machine.pulse(source.gpio) : undefined;
      };
      servo.pulse = pulse;
      this.servoSignals.set(id, (): ServoSignal => {
        if (from === undefined) return { kind: 'unwired' };
        if (!grounded) return { kind: 'ground', from };
        const microseconds = pulse();
        return microseconds === undefined ? { kind: 'quiet', from } : { kind: 'pulses', from, microseconds };
      });
    }
  }

  /** What reaches servo `id`'s signal pin right now. */
  servoSignal(id: string): ServoSignal {
    return this.servoSignals.get(id)?.() ?? { kind: 'unwired' };
  }

  /** The board's ESP32s, by part id: each runs its own program. */
  private chips(): Map<string, Esp32Model> {
    const chips = new Map<string, Esp32Model>();
    for (const [id, live] of this.live.parts) if (live.doc.kind === 'esp32') chips.set(id, live.part as Esp32Model);
    return chips;
  }

  /**
   * Builds parts from different code from now on: each part whose code changed is rebuilt, fresh, and any ESP32
   * rebuilt starts its program again.
   */
  setCode(code: CodeFor): void {
    if (this.wait(() => {
      this.setCode(code);
    }))
      return;
    this.live.recode(code);
    this.programs.sync(this.chips());
    this.link();
    this.checkMakeup();
    this.step(0);
  }

  /** Starts chip `id`'s program again from the top: after its program has changed, say. */
  restartProgram(id: string): void {
    if (this.wait(() => {
      this.restartProgram(id);
    }))
      return;
    this.programs.restart(id);
    this.programs.sync(this.chips());
    this.link();
    this.checkMakeup();
    this.step(0);
  }

  /**
   * Advances `dt` seconds of circuit time, program and all, resolving once it's caught up: whatever the rate, and
   * paused or not (it's how a step of the time bar moves on). With no program on the board this moves the circuit
   * straight on; with one, time moves a tick at a time, waiting for the program wherever it's due.
   */
  advance(dt: number): Promise<void> {
    if (this.seeking) return this.seeking.running;
    if (!this.programs.active || dt <= 0) {
      this.move(dt);
      return Promise.resolve();
    }
    const ticks = this.ticksOf(dt);
    this.asked += ticks * TICK;
    this.owed = Math.min(this.owed + ticks, MAX_BACKLOG);
    return this.drained();
  }

  /** The drain under way, or a new one: resolves once the ticks owed are worked off. */
  private drained(): Promise<void> {
    this.draining ??= this.drain().finally(() => {
      this.draining = undefined;
    });
    return this.draining;
  }

  /** `dt` seconds of circuit time in whole ticks; what's left over, less than a tick, is carried to the next. */
  private ticksOf(dt: number): number {
    const total = this.fraction + Math.max(0, dt);
    const ticks = Math.floor(total / TICK + 1e-9);
    this.fraction = Math.max(0, total - ticks * TICK);
    return ticks;
  }

  /**
   * How many ticks time can move on before something has to happen between two of them: the board saved (every
   * CHECKPOINT_TICKS), or something your hand did being done again. Always at least one.
   */
  private ticksToNext(): number {
    const tick = this.circuit.tick;
    const save = CHECKPOINT_TICKS - (tick % CHECKPOINT_TICKS);
    const hand = this.tape.nextInput;
    return Math.max(1, Math.min(save, hand === undefined || hand <= tick ? Infinity : hand - tick));
  }

  /**
   * What happens between two ticks, the same whether time is passing for the first time or being lived again: the
   * board saved, if it's time; what your hand did at this tick before, done again; what it's just done, done now.
   */
  private between(): void {
    const tick = this.circuit.tick;
    this.tape.reach(tick);
    if (tick % CHECKPOINT_TICKS === 0 && this.savedAt !== tick) this.checkpoint();
    for (const input of this.tape.due(tick)) this.perform(input);
    for (const input of this.hand.splice(0)) this.done(input);
    // A program did something different from before in time lived again: what was saved after now can't come.
    if (this.programs.takeDiverged()) this.tape.cutAfter(tick);
  }

  /** Saves the board onto the tape, sharing what hasn't changed with the moment saved before. */
  private checkpoint(): void {
    this.checkMakeup();
    const tick = this.circuit.tick;
    // What the board reads at this very moment, kept with it: what the time bar shows when it's dragged back here.
    this.snapshot = this.read();
    this.tape.record(this.save(this.tape.nearest(tick - 1)));
    this.savedAt = tick;
  }

  private async drain(): Promise<void> {
    let moved = 0;
    let shown = performance.now();
    while (this.owed > 0 && this.programs.active) {
      const until = this.circuit.worked + this.frameBudget;
      try {
        // Ticks at a time, for a stretch (always one: time has to pass), stopping wherever something happens between.
        do {
          this.between();
          const ticks = Math.min(this.owed, this.frameBudget === Infinity ? this.ticksToNext() : 1);
          this.owed -= ticks;
          await this.programs.step(ticks * TICK);
          moved += ticks * TICK;
        } while (this.owed > 0 && this.circuit.worked < until);
        this.between();
        this.stepError = undefined;
      } catch (error) {
        this.stepError = message(error);
      }
      // Caught up, or a frame's worth of clock since the listeners last heard: tell them. Then, with time still
      // owed, the page gets its turn before the next stretch.
      if (this.owed === 0 || performance.now() - shown >= SHOWN_EVERY_MS) {
        this.afterStep(moved);
        moved = 0;
        shown = performance.now();
      }
      if (this.owed > 0) await letThePageIn();
    }
    if (moved > 0) this.afterStep(moved);
  }

  /**
   * Something your hand does to the board: done now, at this tick, and written on the tape, so it's done again if
   * time goes back past it; while a tick is under way (a program's turn), at the start of the next one. While the
   * board's going back to a moment, once it's there.
   */
  private input(input: Input): void {
    if (this.wait(() => {
      this.input(input);
    }))
      return;
    if (this.draining) this.hand.push(input);
    else this.done(input);
  }

  /** Something your hand does, done: on the tape, if it changed anything (anything that was to come after is gone). */
  private done(input: Input): void {
    this.previewing = undefined;
    if (!this.perform(input)) return;
    this.tape.log(this.circuit.tick, input);
    this.notify();
  }

  /** Does what your hand did, and works the board out as it stands then. Whether it changed anything. */
  private perform(input: Input): boolean {
    switch (input.kind) {
      case 'press': {
        const live = this.live.parts.get(input.id);
        if (!live?.kind.press?.(live.part, input.down)) return false;
        this.circuit.changed(); // sudden: a coil on the board is followed through it in small steps
        break;
      }
      case 'stick': {
        const live = this.live.parts.get(input.id);
        if (!live?.kind.tilt?.(live.part, input.x, input.y)) return false;
        this.circuit.changed();
        break;
      }
      case 'you':
        this.you = input.you;
        break;
    }
    this.move(0);
    return true;
  }

  /** While the board's going back to a moment, `run` waits till it's there. Whether it's waiting. */
  private wait(run: () => void): boolean {
    if (!this.seeking) return false;
    this.waiting.push(run);
    return true;
  }

  /** What the board's made of now, as far as going back in time goes. */
  private makeup(): Makeup {
    return { topology: this.circuit.topology, programs: this.programs.version, car: this.car.makeup };
  }

  /** Starts the tape again if the board's parts or programs have changed: nothing saved before fits it now. */
  private checkMakeup(): void {
    const now = this.makeup();
    if (this.made?.topology === now.topology && this.made.programs === now.programs && this.made.car === now.car) return;
    this.made = now;
    this.cut();
  }

  /** Starts the tape again from now: time can't go back past here. */
  private cut(): void {
    this.tape.clear(this.circuit.tick);
    this.savedAt = -1;
    this.hand = [];
    this.note = undefined;
  }

  /**
   * Goes back to `time` (or forward, as far as time has been): the moment saved before it is put back, each
   * program brought back to where it was then, and time run on from there to `time`, doing again what your hand did
   * on the way. Resolves once it's there. Asked again while it's going, it goes on to the latest time asked.
   */
  seek(time: number): Promise<void> {
    const tick = Math.round(Math.min(Math.max(time / TICK, this.tape.start), this.tape.end));
    this.previewing = undefined;
    if (this.seeking) {
      this.seeking.target = tick;
      this.notify();
      return this.seeking.running;
    }
    const seeking = { target: tick, running: Promise.resolve() };
    this.seeking = seeking;
    this.previewing = undefined;
    this.notify();
    seeking.running = this.goTo(seeking).finally(() => {
      this.seeking = undefined;
      for (const run of this.waiting.splice(0)) run();
      this.notify();
    });
    return seeking.running;
  }

  private async goTo(seeking: { target: number }): Promise<void> {
    this.owed = 0;
    await this.draining;
    for (;;) {
      const target = seeking.target;
      const checkpoint = this.tape.nearest(target);
      if (!checkpoint) return;
      const diverged = await this.restore(checkpoint);
      if (diverged.length > 0) {
        // Not the same program run again (it does something different each time): started fresh from here instead.
        const labels = diverged.map((id) => this.live.parts.get(id)?.doc.label ?? id);
        for (const id of diverged) this.programs.restart(id);
        this.programs.sync(this.chips());
        this.link();
        this.checkMakeup();
        this.note = `${labels.join(' and ')}’s program doesn’t do the same thing each time it runs (Math.random, Date?), so it couldn’t be brought back: it started again from the top here.`;
        return;
      }
      this.tape.rewound(checkpoint.tick);
      await this.runTicks(target - checkpoint.tick);
      if (seeking.target === target) return;
    }
  }

  /** Runs time on `ticks` ticks, all of them, whatever the frame budget: to a moment being gone to. */
  private async runTicks(ticks: number): Promise<void> {
    if (ticks <= 0) {
      this.between();
      return;
    }
    if (this.programs.active) {
      this.owed += ticks;
      await this.drained();
      return;
    }
    let moved = 0;
    for (let left = ticks; left > 0; ) {
      this.between();
      const step = Math.min(left, this.ticksToNext());
      this.circuit.step(step * TICK);
      left -= step;
      moved += step * TICK;
    }
    this.between();
    this.afterStep(moved);
  }

  /**
   * Shows the board as it was at `time` (the moment saved nearest before it), without moving anything: what the time
   * bar's playhead shows as it's dragged. Undefined: back to now.
   */
  preview(time: number | undefined): void {
    this.previewing = time === undefined ? undefined : this.tape.nearest(Math.round(time / TICK))?.records.snapshot;
    this.notify();
  }

  /** Whether the board shown isn't now's (a moment shown while dragging), or is on its way to another. */
  readonly isBusy = (): boolean => this.seeking !== undefined || this.previewing !== undefined;

  /** The time bar's view of the board's time. */
  readonly getTimeline = (): Timeline => this.timeline;

  /**
   * Holds a push button down, or lets it go. Not an edit to the board: a
   * button springs back up, so it isn't saved or undone.
   */
  press(id: string, down: boolean): void {
    this.input({ kind: 'press', id, down });
  }

  /**
   * Pushes a thumbstick to (x, y), each −1 to 1; (0, 0) lets it go. Not an edit to the board either: a stick springs
   * back to the middle.
   */
  stick(id: string, x: number, y: number): void {
    this.input({ kind: 'stick', id, x, y });
  }

  /**
   * Everything on the board as it is now, to come back to with restore(): the circuit and every part in it, the car,
   * the air, each chip (its pins, what it's printed, its radio) and where its program is, and the board's own records.
   * The circuit's solver starts afresh from here, as it will after a restore, so time run on from here goes the same
   * way both times, to the last digit. Take it between steps, not while the board is catching up on a program.
   * Given the checkpoint before (`previous`), what hasn't changed since is shared with it, not kept again.
   */
  save(previous?: Checkpoint): Checkpoint {
    this.circuit.forgetSolver();
    const whole: object[] = [];
    const memos: Checkpoint['memos'][number][] = [];
    for (const live of this.live.parts.values()) {
      const memo = live.memo;
      if (typeof memo !== 'object' || memo === null) continue;
      const rewind = live.kind.rewind;
      if (rewind) {
        memos.push({
          memo,
          restore: (back, saved, time) => {
            rewind.restore(back, saved, time);
          },
          saved: rewind.save(memo),
        });
      }
      else whole.push(memo);
    }
    return {
      time: this.circuit.time,
      tick: this.circuit.tick,
      saved: capture([this.circuit, ...this.programs.rewindRoots, this.car, this.air, this.flows, ...whole], boardPolicy, previous?.saved),
      memos,
      programs: this.programs.save(),
      records: {
        quietSince: this.quietSince,
        readoutAt: this.readoutAt,
        readout: this.readout,
        heat: this.heat,
        averages: this.averages,
        snapshot: this.snapshot,
        stepError: this.stepError,
        you: this.you,
      },
    };
  }

  /**
   * Puts the board back as `checkpoint` had it, in the same objects: time goes back to then. Each chip's program is
   * started afresh and given its turns up to then again, so it's back where it was. Resolves with the chips whose
   * program did something different that second time (it isn't the same program run), once everything's back.
   * Only for the board as it was saved: the same parts and wires (a rewind starts again after any change to them).
   */
  async restore(checkpoint: Checkpoint): Promise<string[]> {
    this.owed = 0;
    await this.draining;
    this.fraction = 0;
    this.hand = [];
    restore(checkpoint.saved);
    for (const { memo, restore: back, saved } of checkpoint.memos) back(memo, saved, checkpoint.time);
    this.circuit.forgetSolver();
    const { records } = checkpoint;
    this.quietSince = records.quietSince;
    this.readoutAt = records.readoutAt;
    this.readout = records.readout;
    this.heat = records.heat;
    this.averages = records.averages;
    this.stepError = records.stepError;
    this.you = records.you;
    this.savedAt = checkpoint.tick;
    const diverged = await this.programs.restore(checkpoint.programs);
    this.snapshot = records.snapshot;
    this.notify();
    return diverged;
  }

  /** Swaps a burnt part for a fresh one of the same kind and value. */
  replace(id: string): void {
    if (this.wait(() => {
      this.replace(id);
    }))
      return;
    this.live.rebuild(id);
    this.programs.sync(this.chips());
    this.link();
    this.checkMakeup();
    this.step(0);
  }

  /**
   * Slow motion: how fast the circuit's time passes against the clock's, 1 as it happens, less to slow the whole
   * board down (while a part is looked at close up). Everything on it slows together, because all of it runs on the
   * circuit's time: currents' dots, a motor's shaft, a program's delays, what's printed to Serial. Nothing is worked
   * out differently, so every reading is what it was; and `pace` still says how well the board keeps up with what
   * it's asked for, which is now less.
   */
  setSpeed(speed: number): void {
    this.speed = Math.min(1, Math.max(SLOWEST, speed));
  }

  /** How fast the circuit's time passes against the clock's now: 1 unless it's in slow motion. */
  getSpeed(): number {
    return this.speed;
  }

  /** Whether time is passing: false while it's paused. */
  readonly isPlaying = (): boolean => this.playing;

  /** How fast you've asked time to pass, against the clock's (one of RATES). */
  readonly getRate = (): number => this.rate;

  /** Stops time, or lets it pass again. Paused, nothing moves on, but the board still answers an edit or a press. */
  setPlaying(playing: boolean): void {
    if (playing === this.playing) return;
    this.playing = playing;
    this.notify();
  }

  /** How fast time passes from now on, against the clock's: the nearest of RATES. */
  setRate(rate: number): void {
    const nearest = RATES.reduce((best, one) => (Math.abs(Math.log(one / rate)) < Math.abs(Math.log(best / rate)) ? one : best), 1);
    if (nearest === this.rate) return;
    this.rate = nearest;
    this.notify();
  }

  /** Moves time on by one FRAME, paused or not: a frame at a time, to watch something happen. */
  stepFrame(): Promise<void> {
    if (this.seeking) return this.seeking.running;
    this.previewing = undefined;
    return this.advance(FRAME);
  }

  /**
   * A frame of the clock's time, `seconds` long: the circuit moves on by that much at full speed, by less in slow
   * motion (`setSpeed`) or at a slower rate (`setRate`), more at a faster one, and not at all while paused; every
   * listener is told. With a program on the board, time that moves goes through advance(), so the program keeps up;
   * a step that doesn't move time (an edit, a button pressed) re-solves right away, without running it, paused or not.
   */
  step(seconds: number): void {
    if (this.seeking || (seconds > 0 && !this.playing)) return;
    this.move(seconds > 0 ? seconds * this.speed * this.rate : seconds);
  }

  /** Moves the circuit on by `dt` of its own time (0: just re-solves), then tells the listeners. */
  private move(dt: number): void {
    if (this.programs.active && dt > 0) {
      void this.advance(dt);
      return;
    }
    let moved = 0;
    try {
      if (dt <= 0) this.circuit.step(0);
      else {
        let ticks = this.ticksOf(dt);
        // Less than a tick asked for: carried on to the next ask, nothing moved yet.
        if (ticks === 0) return;
        this.asked += ticks * TICK;
        // Ticks at a time, stopping wherever something happens between (always one: time has to pass); with a frame
        // budget, a tick at a time for as long as it allows. What's left of the time asked for is let go: the circuit
        // runs slow, it doesn't fall behind and then race to catch up.
        const until = this.frameBudget === Infinity ? Infinity : performance.now() + this.frameBudget;
        do {
          this.between();
          const step = Math.min(ticks, this.frameBudget === Infinity ? this.ticksToNext() : 1);
          this.circuit.step(step * TICK);
          ticks -= step;
          moved += step * TICK;
        } while (ticks > 0 && performance.now() < until);
        this.between();
      }
      this.stepError = undefined;
    } catch (error) {
      this.stepError = message(error);
    }
    this.afterStep(moved);
  }

  /** After the circuit's moved on: the flow dots, the records over time, and a fresh snapshot for every listener. */
  private afterStep(dt: number): void {
    this.moved += dt;
    if (this.asked >= PACE_SECONDS) {
      this.pace = Math.min(1, this.moved / this.asked);
      this.asked = 0;
      this.moved = 0;
    }
    this.averages = this.circuit.averageCurrents();
    for (const [id, live] of this.live.wires) {
      const amps = this.stepError ? 0 : (this.averages.get(live.wire) ?? this.wireAmps(live));
      this.flows.set(id, (this.flows.get(id) ?? 0) + flowSpeed(amps) * dt);
    }
    this.track();
    this.takeReadout();
    this.snapshot = this.read();
    this.notify();
  }

  /**
   * Every READOUT_SECONDS of circuit time, everything's averages since the last: the chips' pins always, and the
   * parts', wires' and pins' too while a program is switching, as a multimeter would show them.
   */
  private takeReadout(): void {
    const c = this.circuit;
    if (c.time - this.readoutAt < READOUT_SECONDS - 1e-9) return;
    const seconds = c.time - this.readoutAt;
    this.readoutAt = c.time;
    const switching = this.programs.takeReadout();
    const taken = c.takeReadout();
    const failed = this.stepError !== undefined;
    this.readout = switching && !failed ? meterReadout(taken, this.live.parts, this.live.wires) : undefined;
    // Where the power went in that time: always, since a part's heat is an average whether anything switches or not.
    const written = this.writtenParts();
    this.heat = failed ? undefined : boardHeat(taken, seconds, this.live.parts, this.live.wires, (live) => this.context(live, written, failed));
  }

  private notify(): void {
    this.timeline = {
      start: this.tape.start * TICK,
      end: Math.max(this.tape.end, this.circuit.tick) * TICK,
      // While going to a moment, where it's going: a step back from there is a step back from that.
      now: this.seeking ? this.seeking.target * TICK : (this.previewing ?? this.snapshot).time,
      playing: this.playing,
      rate: this.rate,
      seeking: this.seeking !== undefined,
      previewing: this.previewing !== undefined,
      note: this.note,
    };
    for (const listener of this.listeners) listener();
  }

  /** For React's useSyncExternalStore. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** What the board reads: now, or while the time bar's playhead is dragged, the moment shown. */
  readonly getSnapshot = (): BoardSnapshot => this.previewing ?? this.snapshot;

  /** A capacitor's voltage over the last TRACE_SECONDS of circuit time, or undefined for anything else. */
  trace(id: string): Trace | undefined {
    const live = this.live.parts.get(id);
    return live?.kind.trace?.(live.memo, undefined);
  }

  /** An ESP32 pin's voltage over the last PIN_TRACE_SECONDS of circuit time, by part id and pin id. */
  pinTrace(id: string, pinId: string): Trace | undefined {
    const live = this.live.parts.get(id);
    return live?.kind.trace?.(live.memo, pinId);
  }

  /** Keeps every part's record of what happens over time, in circuit time. */
  private track(): void {
    const failed = this.stepError !== undefined;
    const written = this.writtenParts();
    for (const live of this.live.parts.values()) {
      live.kind.track?.({ ...this.context(live, written, failed), memo: live.memo });
    }
  }

  /** The labels of parts whose code's stamp() is written, so they're in the circuit. */
  private writtenParts(): (label: string) => boolean {
    const unwritten = new Set(this.circuit.notWritten.filter((m) => m.method === 'stamp').map((m) => m.part));
    return (label) => !unwritten.has(label);
  }

  private context(live: LivePart, written: (label: string) => boolean, failed: boolean) {
    return { c: this.circuit, part: live.part, doc: live.doc, nodes: live.nodes, memo: live.memo, written: written(live.doc.label), failed };
  }

  private wireAmps(live: LiveWire): number {
    return this.stepError ? 0 : (this.circuit.currentThrough(live.wire) ?? 0);
  }

  private read(): BoardSnapshot {
    const c = this.circuit;
    const failed = this.stepError !== undefined;
    const programUnwritten = this.programs.unwritten();
    // The circuit lists your pin's stamp(); the program adds its read() and current(), which the circuit never calls
    // (the chip's own current is its supply's) but the program waits for.
    const listed = new Set(c.notWritten.map((m) => `${m.part}.${m.method}`));
    const notWritten = [...c.notWritten, ...programUnwritten.filter((m) => !listed.has(`${m.part}.${m.method}`))];
    // The radio link isn't in the circuit: it's listed on the first ESP32, whose card is where you write it.
    const chip = [...this.live.parts.values()].filter((live) => live.doc.kind === 'esp32').sort((a, b) => a.doc.label.localeCompare(b.doc.label, undefined, { numeric: true })).at(0);
    const radio = chip && radioUnwritten(chip.code.radio);
    if (chip && radio) notWritten.push({ part: chip.doc.label, method: 'strength', file: radio.file });
    const reach = chip && !radio ? reachOf(chip.code.radio) : undefined;
    const written = this.writtenParts();

    const pins: Record<string, number> = {};
    const parts: Record<string, PartReading> = {};
    let grounded = false;
    let supplying = false;
    for (const [id, live] of this.live.parts) {
      for (const [pin, node] of Object.entries(live.nodes)) pins[`${id}.${pin}`] = failed ? 0 : c.voltage(node);
      const ctx = this.readContext(live, written, failed);
      parts[id] = { ...PLAIN, amps: ctx.amps, volts: ctx.volts, watts: ctx.watts, written: ctx.written, ...live.kind.read?.(ctx) };
      if (live.kind.grounds && this.live.isWired(id)) grounded = true;
      if (live.kind.supplies?.(ctx)) supplying = true;
    }
    if (supplying) this.quietSince = undefined;
    else this.quietSince ??= c.time;

    const programs = this.programs.readings();
    const wires: Record<string, WireReading> = {};
    for (const [id, live] of this.live.wires) wires[id] = { amps: this.wireAmps(live), flow: this.flows.get(id) ?? 0 };
    const tracks: Record<string, number> = {};
    for (const [id, pieces] of this.live.allTrackPieces()) {
      tracks[id] = this.stepError ? 0 : Math.max(0, ...pieces.map((piece) => Math.abs(c.currentThrough(piece) ?? 0)));
    }

    return {
      time: c.time,
      parts,
      wires,
      tracks,
      pins,
      grounded,
      converged: c.lastStep.converged,
      unsettled: c.lastStep.unsettled,
      notWritten,
      error: this.stepError ?? this.live.buildError,
      unpowered: this.quietSince === undefined ? 0 : c.time - this.quietSince,
      pace: this.pace,
      programs,
      // The first chip's, for anything that only needs one.
      program: Object.values(programs).at(0),
      readout: this.readout,
      heat: this.heat,
      vehicle: this.car.reading(),
      air: { you: this.you, failed: this.air.failed, unwritten: this.air.unwritten !== undefined, reach },
    };
  }

  private readContext(live: LivePart, written: (label: string) => boolean, failed: boolean): ReadContext<Part, unknown> {
    const c = this.circuit;
    const nodes = Object.values(live.nodes);
    const first = nodes.at(0);
    const second = nodes.at(1);
    return {
      ...this.context(live, written, failed),
      amps: failed ? 0 : c.currentThrough(live.part),
      watts: failed ? 0 : c.powerOf(live.part),
      volts: failed || first === undefined || second === undefined ? 0 : c.across(first, second),
      seen: this.circuit.seenCurrent(live.part),
      program: live.doc.kind === 'esp32' ? this.programs.on(live.doc.id) : undefined,
      servoSignal: live.doc.kind === 'servo' ? this.servoSignal(live.doc.id) : undefined,
    };
  }
}

// When a part model or the engine changes, start the page fresh: the live circuit holds parts built from the old code.
if (import.meta.hot) {
  import.meta.hot.accept(() => {
    window.location.reload();
  });
}
