/**
 * Moving time back: Lesson 12's board (the car, and the remote sending it the stick by ESP-NOW, each chip running its
 * own program) is saved, run on, put back, and run on again. The second time must be the first, to the last digit:
 * the car's every position, what each chip printed, what each program did.
 */
import { addressFor, DEFAULTS, ProgramRunner, sizeOf } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { bytesOf, car, labelOf, remote, remoteBoard } from '../lessons/remoteFixture';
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
