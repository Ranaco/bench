/**
 * Lesson 12, The remote, played the way a learner would: their Lesson 11 car, and a remote off the car (an ESP32 on a
 * 4 × AA pack through a slide switch, with a thumbstick), each running its own program. The remote reads the stick,
 * the radio link is written, the car says its address, the remote sends the stick by ESP-NOW and the car drives from
 * it, then you walk away until messages drop, and the car's failsafe stops it once it hears nothing.
 */
import { addressFor, DEFAULTS, ProgramRunner, type Program } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import type { Board } from '../builder/board';
import { METER_START } from '../builder/meter';
import { BoardSim } from '../sim';
import type { ProgramReading } from '../sim/readings';
import { RadioLink as StubRadio } from '../../../../packages/engine/src/lesson-12-remote/radio';
import { carBoard } from './carFixture';
import { bytesOf, car, labelOf, remote, remoteBoard } from './remoteFixture';
import { THE_REMOTE } from './lessons';
import { advance, currentStep } from './progress';

const stepOf = (done: ReadonlySet<string>) => currentStep(THE_REMOTE, done)?.id;
const allBut = (last: string) => new Set(THE_REMOTE.steps.map((step) => step.id).filter((id) => id !== last));
const before = (step: string) => new Set(THE_REMOTE.steps.slice(0, THE_REMOTE.steps.findIndex((one) => one.id === step)).map((one) => one.id));

/** A program that does nothing: a chip that's on, and no more. */
const IDLE: Program = { setup: () => undefined, loop: () => undefined };

/** Chip `id`'s program as the board shows it: there, or the test fails here. */
function programOf(sim: BoardSim, id: string): ProgramReading {
  const program = Object.values(sim.getSnapshot().programs).find((one) => one.chip === id);
  if (!program) throw new Error(`No program on ${id}.`);
  return program;
}

interface Moment {
  readonly sim: BoardSim;
  readonly t: number;
}

/**
 * Plays Lesson 12 for `seconds`, the car's chip running `onCar` and the remote's `onRemote`, checking each frame as the
 * page does; Put it back first. `each` is your hand: pushing the stick, walking away.
 */
async function play(
  setup: { board: Board; ids: Record<string, string> },
  programs: { onCar: Program; onRemote: Program },
  seconds: number,
  done: ReadonlySet<string> = new Set(),
  { code = DEFAULTS, each }: { code?: typeof DEFAULTS; each?: (moment: Moment) => void } = {},
) {
  const sim = new BoardSim((_chip, id) => new ProgramRunner(id === setup.ids.car ? programs.onCar : programs.onRemote), () => code);
  sim.sync(setup.board);
  sim.resetCar();
  let progress = done;
  for (let t = 0; t < seconds; t += 1 / 60) {
    each?.({ sim, t });
    await sim.advance(1 / 60);
    progress = advance(THE_REMOTE, progress, { board: setup.board, snapshot: sim.getSnapshot(), meter: METER_START });
  }
  return { progress, sim };
}

// Each plays two chips for seconds of board time: more than Vitest's 5 s when the machine is busy.
describe('Lesson 12: the remote', { timeout: 15_000 }, () => {
  it('builds the remote off the car, on its own pack, the stick powered from its 3V3', async () => {
    const setup = remoteBoard();
    const { progress, sim } = await play(setup, { onCar: IDLE, onRemote: IDLE }, 0.5);
    expect(stepOf(progress)).toBe('stick');
    const stick = sim.getSnapshot().parts[setup.ids.stick]?.stick;
    // At rest, a little off the middle (1.65 V): the stick's estimate.
    expect(stick?.xVolts).toBeGreaterThan(1.55);
    expect(stick?.xVolts).toBeLessThan(1.65);
  });

  it('does not count a remote on the car', async () => {
    const setup = carBoard();
    const { progress } = await play({ board: setup.board, ids: { car: setup.ids.chip } }, { onCar: IDLE, onRemote: IDLE }, 0.3);
    expect(stepOf(progress)).toBe('build');
  });

  it('reads the stick, off the middle at rest', async () => {
    const setup = remoteBoard();
    const { progress, sim } = await play(setup, { onCar: IDLE, onRemote: remote(undefined) }, 0.5);
    // Bench's own radio link is written: the radio step passes at once.
    expect(stepOf(progress)).toBe('address');
    const said = programOf(sim, setup.ids.remote).serial.trim().split('\n').at(-1)?.split(' ') ?? [];
    const [x, y, pressed] = said;
    expect(Math.abs(Number(x) - 2048)).toBeGreaterThan(20);
    expect(Math.abs(Number(y) - 2048)).toBeLessThan(400);
    expect(pressed).toBe('false');
  });

  it('waits on your radio link: the Your turn card has it, then Bench’s reaches about 194 m', async () => {
    const setup = remoteBoard();
    const stub = await play(setup, { onCar: IDLE, onRemote: IDLE }, 0.3, before('radio'), { code: { ...DEFAULTS, radio: StubRadio } });
    expect(stepOf(stub.progress)).toBe('radio');
    expect(stub.sim.getSnapshot().notWritten).toContainEqual(expect.objectContaining({ part: labelOf(setup.board, setup.ids.car), method: 'strength' }));

    const written = await play(setup, { onCar: IDLE, onRemote: IDLE }, 0.3, before('radio'));
    expect(stepOf(written.progress)).toBe('address');
    const reach = written.sim.getSnapshot().air.reach;
    expect(reach?.open).toBeCloseTo(194, -1);
    expect(reach?.walls).toBeCloseTo(97, -1);
  });

  it('does not pass free space alone: it reaches kilometres', async () => {
    class FreeSpace extends StubRadio {
      override strength({ metres, heights }: Parameters<StubRadio['strength']>[0]): number {
        const wavelength = 299_792_458 / this.spec.frequency;
        return this.spec.txPower - 20 * Math.log10((4 * Math.PI * Math.hypot(metres, heights[0] - heights[1])) / wavelength);
      }
    }
    const setup = remoteBoard();
    const { progress, sim } = await play(setup, { onCar: IDLE, onRemote: IDLE }, 0.3, before('radio'), { code: { ...DEFAULTS, radio: FreeSpace } });
    expect(stepOf(progress)).toBe('radio');
    expect(sim.getSnapshot().air.reach?.open).toBeGreaterThan(5000);
  });

  it('says the car’s address once its Wi-Fi is on', async () => {
    const setup = remoteBoard();
    const { progress, sim } = await play(setup, { onCar: car(), onRemote: IDLE }, 0.5, before('address'));
    expect(stepOf(progress)).toBe('send');
    const onCar = programOf(sim, setup.ids.car);
    expect(onCar.serial).toContain(addressFor(labelOf(setup.board, setup.ids.car)));
  });

  it('sends the stick 20 times a second, and the car hears it', async () => {
    const setup = remoteBoard();
    const address = bytesOf(addressFor(labelOf(setup.board, setup.ids.car)));
    const { progress, sim } = await play(setup, { onCar: car({ drive: true }), onRemote: remote(address) }, 1.5, before('send'));
    expect(stepOf(progress)).toBe('drive');
    expect(programOf(sim, setup.ids.remote).radio.lastSecond.delivered).toBeGreaterThanOrEqual(18);
    // 1.4 m apart (your hand 1 m up, the car's antenna 5 cm), in free space: 19.5 dBm − 43 dB, give or take its fading.
    const rssi = programOf(sim, setup.ids.car).radio.last?.rssi ?? 0;
    expect(rssi).toBeGreaterThan(-23.4 - 4 * 4);
    expect(rssi).toBeLessThan(-23.4 + 4 * 4);
  });

  it('drives from the stick, and reverses when it’s pulled back', async () => {
    const setup = remoteBoard();
    const address = bytesOf(addressFor(labelOf(setup.board, setup.ids.car)));
    const pull = ({ sim, t }: Moment) => {
      sim.stick(setup.ids.stick, 0, t < 0.5 ? 0 : -1);
    };
    const { progress, sim } = await play(setup, { onCar: car({ drive: true }), onRemote: remote(address) }, 1.5, before('drive'), { each: pull });
    expect(stepOf(progress)).toBe('walk');
    // Backwards from where it started: its wheels went the way the stick said.
    expect(sim.getSnapshot().vehicle?.pose.x).toBeLessThan(0.45);
  });

  it('drops some messages near where the link reaches, and none close by', async () => {
    const setup = remoteBoard();
    const address = bytesOf(addressFor(labelOf(setup.board, setup.ids.car)));
    const programs = { onCar: car({ drive: true }), onRemote: remote(address) };
    const close = await play(setup, programs, 1.5, before('walk'));
    expect(stepOf(close.progress)).toBe('walk');
    const far = await play(setup, { onCar: car({ drive: true }), onRemote: remote(address) }, 1.5, before('walk'), {
      each: ({ sim }) => {
        sim.setYou({ metres: 194, walls: 0 });
      },
    });
    expect(stepOf(far.progress)).toBe('failsafe');
    const { lastSecond } = programOf(far.sim, setup.ids.remote).radio;
    expect(lastSecond.delivered).toBeGreaterThan(0);
    expect(lastSecond.delivered).toBeLessThan(lastSecond.sent);
  });

  /** Hold the stick forwards once the remote's first message (the stick at rest) is out, and walk out of reach at 0.6 s. */
  const holdAndWalk = (stick: string) => ({ sim, t }: Moment) => {
    if (t >= 0.2) sim.stick(stick, 0, 1);
    if (t >= 0.6) sim.setYou({ metres: 400, walls: 0 });
  };

  it('carries on into the wall without a failsafe', async () => {
    const setup = remoteBoard();
    const address = bytesOf(addressFor(labelOf(setup.board, setup.ids.car)));
    // On past where it runs into the cone, pushing at it: still, for moments, but its motors driving.
    const { progress, sim } = await play(setup, { onCar: car({ drive: true }), onRemote: remote(address) }, 4, allBut('failsafe'), {
      each: holdAndWalk(setup.ids.stick),
    });
    expect(progress.has('failsafe')).toBe(false);
    expect(sim.getSnapshot().vehicle?.hits).toBeGreaterThan(0);
  });

  it('stops 300 ms after it last heard the remote, with its failsafe', async () => {
    const setup = remoteBoard();
    const address = bytesOf(addressFor(labelOf(setup.board, setup.ids.car)));
    const { progress, sim } = await play(setup, { onCar: car({ drive: true, failsafe: true }), onRemote: remote(address) }, 1.6, allBut('failsafe'), {
      each: holdAndWalk(setup.ids.stick),
    });
    expect(progress.has('failsafe')).toBe(true);
    const vehicle = sim.getSnapshot().vehicle;
    expect(vehicle?.touching).toBe(false);
    // It drove before it lost the remote.
    expect(vehicle?.distance).toBeGreaterThan(0.1);
    expect(Math.abs(sim.getSnapshot().vehicle?.speed ?? 1)).toBeLessThan(0.02);
  });
});
