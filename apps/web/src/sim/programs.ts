/**
 * The programs running on the board's ESP32s, one per chip: starting one when a chip arrives, stopping it when the
 * chip goes, and the Inspector's multimeter-style readout of each chip's pins.
 */
import { Machine, Machines, RecordedProgram, type Air, type Averages, type Circuit, type Esp32Model, type ModuleSource, type Replayable, type Unwritten } from '@bench/engine';
import { ESP32_ADC } from '../kinds/esp32/board';
import type { ChipProgram } from '../kinds/kind';
import type { ChipPin, ChipReadout, ProgramReading, RadioReading, ReadoutPin } from './readings';

/**
 * How Bench runs a chip's program: given the chip, its part's id and its program's code, where the program runs (a
 * worker, or for tests, right here).
 */
export type ProgramHost = (chip: Esp32Model, id: string, program: ModuleSource) => Replayable;

/** Each chip's program, as code, by the chip's part id. */
export type ProgramFor = (id: string) => ModuleSource;

/** Each chip's program's place, as save() took it: by the chip's part id, its run and how many turns into it. */
export type ProgramsSaved = ReadonlyMap<string, { readonly transport: RecordedProgram; readonly position: number }>;

/** What a chip runs when nothing says otherwise: a program that does nothing. */
const NOTHING: ProgramFor = (id) => ({ text: 'export function loop(): void {}', file: `${id}.ts` });

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One chip's program, running. */
interface Running {
  readonly id: string;
  readonly chip: Esp32Model;
  machine: Machine;
  /** Where the program runs now, written down turn by turn (so a rewind can bring it back): a reset swaps in a fresh run. */
  transport: RecordedProgram;
  /** The program's code it was started with. */
  readonly text: string;
  /**
   * Its last readout (see readout.ts): the program's pin averages since the one before, and what the Inspector shows
   * for it (made at the first read after).
   */
  last: { readonly averages: Averages; shown: ChipReadout | undefined } | undefined;
}

export class Programs {
  /** By the chip's part id. */
  private readonly running = new Map<string, Running>();
  /** Counts each program started or stopped: a rewind starts again whenever this moves on (see BoardSim). */
  private changes = 0;
  private readonly machines: Machines;

  constructor(
    private readonly circuit: Circuit,
    private readonly host: ProgramHost | undefined,
    private programFor: ProgramFor = NOTHING,
  ) {
    this.machines = new Machines(circuit);
  }

  /** Each chip's program from now on: a chip whose program has changed starts it again (at the next sync). */
  setPrograms(programFor: ProgramFor): void {
    this.programFor = programFor;
    for (const [id, run] of this.running) if (programFor(id).text !== run.text) this.stop(id);
  }

  /** Whether any program is on the board, so time has to move a tick at a time to keep up with them. */
  get active(): boolean {
    return this.running.size > 0;
  }

  /** Runs a program on each chip (by part id), starting new ones and stopping those whose chip has gone or changed. */
  sync(chips: ReadonlyMap<string, Esp32Model>): void {
    for (const [id, run] of this.running) {
      if (chips.get(id) === run.chip) continue;
      this.stop(id);
    }
    const host = this.host;
    if (!host) return;
    for (const [id, chip] of chips) {
      if (this.running.has(id)) continue;
      const program = this.programFor(id);
      const start = () => host(chip, id, program);
      const transport = new RecordedProgram(start);
      // After a reset (a brownout), the same program from the top: a fresh run, its variables new again.
      const restart = () => {
        run.transport.stop();
        run.transport = new RecordedProgram(start);
        return run.transport;
      };
      const run: Running = { id, chip, machine: new Machine(this.circuit, chip, transport, ESP32_ADC, restart), transport, text: program.text, last: undefined };
      this.machines.add(run.machine);
      this.running.set(id, run);
      this.changes++;
    }
  }

  /** The machine running chip `id`'s program, if it has one running. */
  machine(id: string): Machine | undefined {
    return this.running.get(id)?.machine;
  }

  /** Stops one chip's program, so it starts afresh (with its program as it is now) at the next sync. */
  restart(id: string): void {
    this.stop(id);
  }

  private stop(id: string): void {
    const run = this.running.get(id);
    if (!run) return;
    run.transport.stop();
    this.machines.delete(run.machine);
    this.running.delete(id);
    this.changes++;
  }

  /** Counts each program started or stopped. */
  get version(): number {
    return this.changes;
  }

  /**
   * Whether a program did something different from what it did before, in time lived again after a rewind (its log
   * says so, recorded.ts): it isn't the same future, so the one saved can't be gone forward into. Asking clears it.
   */
  takeDiverged(): boolean {
    let diverged = false;
    for (const run of this.running.values()) {
      if (run.transport.log.diverged) diverged = true;
      run.transport.log.diverged = false;
    }
    return diverged;
  }

  /** What a rewind saves of the programs besides their machines (see save()): the machines themselves, to walk. */
  get rewindRoots(): readonly object[] {
    return [this.machines];
  }

  /** Where each chip's program is: which run, and how many turns into it. */
  save(): ProgramsSaved {
    const saved = new Map<string, { readonly transport: RecordedProgram; readonly position: number }>();
    for (const [id, run] of this.running) saved.set(id, { transport: run.transport, position: run.transport.log.position });
    return saved;
  }

  /**
   * Puts each chip's program back where `saved` had it: its run started afresh, and that many of its turns given to
   * it again. Resolves with the chips whose program didn't do the same thing again.
   */
  async restore(saved: ProgramsSaved): Promise<string[]> {
    const diverged: string[] = [];
    // One after another: programs on this thread (the tests') share one set of Arduino functions.
    for (const [id, { transport, position }] of saved) {
      const run = this.running.get(id);
      if (!run) continue;
      run.transport = transport;
      if ((await transport.rebuild(position)) !== undefined) diverged.push(id);
    }
    return diverged;
  }

  /** The air the chips' messages go through. */
  setAir(air: Air): void {
    this.machines.air = air;
  }

  /** The part id of the chip `machine` runs on. */
  idOf(machine: Machine): string | undefined {
    for (const [id, run] of this.running) if (run.machine === machine) return id;
    return undefined;
  }

  /** Moves the circuit on `dt` seconds a tick at a time, running every program wherever it's due. */
  async step(dt: number): Promise<void> {
    await this.machines.step(dt);
  }

  /**
   * Each program's pin averages since the last readout (taken every READOUT_SECONDS, see readout.ts). True when a
   * program switched a pin back and forth in that time: too fast to read, so the Inspector shows averages.
   */
  takeReadout(): boolean {
    let switching = false;
    for (const run of this.running.values()) {
      const averages = run.machine.takeAverages();
      run.last = averages && { averages, shown: undefined };
      if (averages && [...averages.pins.values()].some((pin) => pin.switches >= 2)) switching = true;
    }
    return switching;
  }

  /** Your pin's jobs the programs are still waiting for, once each. */
  unwritten(): readonly Unwritten[] {
    const seen = new Map<string, Unwritten>();
    for (const run of this.running.values()) {
      for (const missing of run.machine.unwritten()) seen.set(`${missing.part}.${missing.method}`, missing);
    }
    return [...seen.values()];
  }

  /** What the program running on chip `id` adds to reading it, or undefined if none is. */
  on(id: string): ChipProgram | undefined {
    const run = this.running.get(id);
    if (!run) return undefined;
    // Copies: what the board reads is kept as it was then (a moment the time bar shows again), not the machine's own.
    return {
      analogPins: new Set(run.machine.analogPins),
      servoPins: new Map(run.machine.servoPins),
      readout: (pins, supplyAmps) => readout(run, pins, supplyAmps),
      radio: radioOf(run.machine),
    };
  }

  /** Each program as the board shows it, by its chip's part id. */
  readings(): Record<string, ProgramReading> {
    const all: Record<string, ProgramReading> = {};
    for (const [id, { machine }] of this.running) {
      all[id] = {
        chip: id,
        radio: radioOf(machine),
        serial: machine.serial,
        failure: machine.failure === undefined ? undefined : message(machine.failure),
        floating: [...machine.floating],
        runs: machine.unwritten().length === 0,
        analogPins: new Set(machine.analogPins),
      };
    }
    return all;
  }
}

/** What a chip's radio is doing, as its program has it. */
function radioOf(machine: Machine): RadioReading {
  const log = machine.radioLog;
  return {
    wifi: machine.wifi,
    espnow: machine.espnow,
    mac: machine.mac,
    sent: log.sent,
    delivered: log.delivered,
    heard: log.heard,
    last: log.last,
    lastSecond: { sent: log.recent.length, delivered: log.recent.filter((one) => one.ok).length },
    blocked: [...machine.blockedPins],
  };
}

/**
 * A chip's pins as the Inspector shows them: as they are now, but a pin that went both ways since the last readout is
 * shown by its averages instead, as a multimeter would show it; one that switched once is simply in its new state.
 */
function readout(run: Running, pins: Readonly<Record<string, ChipPin>>, supplyAmps: number): ChipReadout | undefined {
  const last = run.last;
  if (!last) return undefined;
  if (last.shown) return last.shown;
  const shown: Record<string, ReadoutPin> = {};
  for (const [id, pin] of Object.entries(pins)) {
    const average = last.averages.pins.get(pin.gpio);
    const highShare = average?.highShare ?? (pin.mode === 'output' && pin.high ? 1 : 0);
    const switches = average?.switches ?? 0;
    shown[id] =
      average && switches >= 2
        ? { ...pin, volts: average.volts, amps: pin.amps === undefined ? undefined : average.amps, highShare, switches }
        : { ...pin, highShare, switches };
  }
  const switching = Object.values(shown).some((pin) => pin.switches >= 2);
  last.shown = { pins: shown, supplyAmps: switching ? last.averages.supplyAmps : supplyAmps };
  return last.shown;
}
