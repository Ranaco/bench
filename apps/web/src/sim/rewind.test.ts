/**
 * Moving time back: Lesson 12's board (the car, and the remote sending it the stick by ESP-NOW, each chip running its
 * own program) is saved, run on, put back, and run on again. The second time must be the first, to the last digit:
 * the car's every position, what each chip printed, what each program did.
 */
import { addressFor, DEFAULTS, ProgramRunner, sizeOf } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { bytesOf, car, labelOf, remote, remoteBoard } from '../lessons/remoteFixture';
import { ledLoop, place } from '../builder/fixtures';
import { BoardSim, type Checkpoint } from './sim';

/** The board, its programs fresh from the top each time one's started (as code loaded afresh is). */
function lesson12() {
  const setup = remoteBoard();
  const address = bytesOf(addressFor(labelOf(setup.board, setup.ids.car)));
  const sim = new BoardSim(
    (_chip, id) => new ProgramRunner(id === setup.ids.car ? car({ drive: true, failsafe: true }) : remote(address)),
    () => DEFAULTS,
  );
  sim.sync(setup.board);
  sim.resetCar();
  return { sim, ids: setup.ids };
}

/** What can be seen of the board at one moment: where the car is, and what each chip has printed and sent. */
function look(sim: BoardSim) {
  const snapshot = sim.getSnapshot();
  const pose = snapshot.vehicle?.pose;
  return {
    time: snapshot.time,
    pose: pose && [pose.x, pose.y, pose.heading],
    speed: snapshot.vehicle?.speed,
    programs: Object.values(snapshot.programs).map((program) => ({ serial: program.serial, radio: { ...program.radio, lastSecond: undefined } })),
  };
}

/** Runs `seconds` in frames of `frame`, looking at the board after each. */
async function run(sim: BoardSim, seconds: number, frame: number) {
  const seen = [];
  for (let i = 0; i < Math.round(seconds / frame); i++) {
    await sim.advance(frame);
    seen.push(look(sim));
  }
  return seen;
}

// Each plays two chips for seconds of board time: more than Vitest's 5 s when the machine is busy.
describe('Moving time back', { timeout: 15_000 }, () => {
  it('puts Lesson 12 back as it was, programs and all, and runs on from there exactly as before', async () => {
    const { sim, ids } = lesson12();
    // The car takes the remote's first message as the stick at rest; then your hand pushes it away, and it drives.
    await run(sim, 0.5, 1 / 60);
    sim.stick(ids.stick, 0, 1);
    await run(sim, 0.3, 1 / 60);

    const started = performance.now();
    const checkpoint: Checkpoint = sim.save();
    const savedIn = performance.now() - started;
    const first = await run(sim, 0.8, 1 / 60);
    expect(first.at(-1)?.speed).toBeGreaterThan(0.1);

    const restoring = performance.now();
    const diverged = await sim.restore(checkpoint);
    const restoredIn = performance.now() - restoring;
    expect(diverged).toEqual([]);
    expect(sim.circuit.time).toBe(checkpoint.time);
    const second = await run(sim, 0.8, 1 / 60);
    expect(second).toEqual(first);

    console.info(
      `checkpoint ≈ ${String(Math.round(sizeOf(checkpoint.saved) / 1024))} KB, saved in ${savedIn.toFixed(1)} ms, restored (programs replayed) in ${restoredIn.toFixed(1)} ms`,
    );
  });

  it('comes out the same whatever frames the time is run in', async () => {
    const { sim, ids } = lesson12();
    await run(sim, 0.5, 1 / 60);
    sim.stick(ids.stick, 0, 1);
    await run(sim, 0.3, 1 / 60);
    const checkpoint = sim.save();
    const first = (await run(sim, 0.8, 1 / 60)).at(-1);
    expect(first?.speed).toBeGreaterThan(0.1);
    await sim.restore(checkpoint);
    const second = (await run(sim, 0.8, 1 / 25)).at(-1);
    expect(second?.pose).toEqual(first?.pose);
    expect(second?.programs).toEqual(first?.programs);
  });
});

/** Frames of whole ticks, as the time bar's own: time lands on the same ticks however it's got to. */
const FRAME_S = 0.02;

describe('Going back with the time bar', { timeout: 15_000 }, () => {
  it('goes back to a moment and lives the same time again, what your hand did and all', async () => {
    const { sim, ids } = lesson12();
    await run(sim, 0.5, FRAME_S);
    sim.stick(ids.stick, 0, 1);
    await run(sim, 0.34, FRAME_S);
    const from = sim.circuit.time;
    // Your hand moves the stick partway through: the tape has it, at its tick.
    const first = await run(sim, 0.3, FRAME_S);
    sim.stick(ids.stick, 0.6, 1);
    first.push(...(await run(sim, 0.3, FRAME_S)));
    expect(sim.getTimeline().end).toBeCloseTo(sim.circuit.time, 9);

    await sim.seek(from);
    expect(sim.circuit.time).toBe(from);
    // No hand this time: the tape does what it did, when it did.
    const second = await run(sim, 0.6, FRAME_S);
    expect(second).toEqual(first);
  });

  it('takes a new future once your hand does something different, and the old one is gone', async () => {
    const { sim, ids } = lesson12();
    await run(sim, 0.5, FRAME_S);
    sim.stick(ids.stick, 0, 1);
    await run(sim, 0.7, FRAME_S);
    const went = sim.getSnapshot().vehicle?.pose.x ?? 0;
    const end = sim.getTimeline().end;
    await sim.seek(0.7);
    // Gone back, the future it had is still there to go forward into…
    expect(sim.getTimeline().end).toBeCloseTo(end, 9);
    // …until your hand does something else: let go of the stick, and it's gone.
    sim.stick(ids.stick, 0, 0);
    expect(sim.getTimeline().end).toBeCloseTo(sim.circuit.time, 9);
    await run(sim, 0.5, FRAME_S);
    // A future of its own: the car stopped short of where it went the first time.
    expect(sim.getSnapshot().vehicle?.speed ?? 1).toBeLessThan(0.05);
    expect(sim.getSnapshot().vehicle?.pose.x ?? Infinity).toBeLessThan(went - 0.1);
  });

  it('starts again after the board changes: nothing saved before fits it', async () => {
    const { sim } = lesson12();
    const setup = remoteBoard();
    await run(sim, 0.5, FRAME_S);
    expect(sim.getTimeline().start).toBe(0);
    sim.sync(place(setup.board, 'resistor', 400, 400).board);
    expect(sim.getTimeline().start).toBeCloseTo(sim.circuit.time, 9);
  });

  it('shows a moment while the playhead is dragged, without moving anything', async () => {
    const { sim } = lesson12();
    await run(sim, 0.75, FRAME_S);
    const now = sim.circuit.time;
    sim.setPlaying(false);
    sim.preview(0.35);
    expect(sim.isBusy()).toBe(true);
    expect(sim.getSnapshot().time).toBeCloseTo(0.3, 9);
    expect(sim.getTimeline().now).toBeCloseTo(0.3, 9);
    expect(sim.circuit.time).toBe(now);
    sim.preview(undefined);
    expect(sim.isBusy()).toBe(false);
    expect(sim.getSnapshot().time).toBe(now);
  });

  it('lets go of a moment shown once time’s asked to go anywhere, even while it’s on its way somewhere else', async () => {
    const { sim } = lesson12();
    await run(sim, 0.6, FRAME_S);
    const first = sim.seek(0.2);
    sim.preview(0.4);
    const second = sim.seek(0.4);
    expect(sim.isBusy()).toBe(true);
    await Promise.all([first, second]);
    expect(sim.isBusy()).toBe(false);
    expect(sim.circuit.time).toBeCloseTo(0.4, 9);
    // A step back while it's on its way is a step back from where it's going.
    const going = sim.seek(0.3);
    expect(sim.getTimeline().now).toBeCloseTo(0.3, 9);
    await going;
  });

  it('starts again when the car’s wheels change, though no part in the circuit has', async () => {
    const { sim } = lesson12();
    const setup = remoteBoard();
    await run(sim, 0.4, FRAME_S);
    expect(sim.getTimeline().start).toBe(0);
    // A wheeled motor taken off the chassis: the same parts, a different car.
    const motor = setup.board.parts.find((part) => part.kind === 'motor');
    sim.sync({ ...setup.board, parts: setup.board.parts.map((part) => (part === motor ? { ...part, x: part.x + 2000 } : part)) });
    expect(sim.getTimeline().start).toBeCloseTo(sim.circuit.time, 9);
  });

  it('goes back on a board with no program on it, and lives the same time again', async () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(68).board);
    await run(sim, 0.5, FRAME_S);
    await run(sim, 0.4, FRAME_S);
    // A 68 Ω resistor: the LED heats up, the state that has to come back. (How bright it looks is an eye's average,
    // kept only to be shown, and not taken back: it's left out.)
    const state = () => JSON.stringify(sim.getSnapshot().parts, (key, value: unknown) => (key === 'glowAmps' ? undefined : value));
    const first = state();
    await sim.seek(0.5);
    expect(sim.circuit.time).toBeCloseTo(0.5, 9);
    await run(sim, 0.4, FRAME_S);
    expect(state()).toBe(first);
  });
});
