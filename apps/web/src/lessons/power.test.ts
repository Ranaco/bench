/**
 * Lesson 9, Power, played the way a learner would: the ESP32 off USB on a battery pack, the voltmeter on its 3V3, a
 * worn pack, then a TT motor through the driver, first on the same pack and then on its own, with Bench's regulator.
 */
import { arduino, BROWNOUT_MESSAGE, DEFAULTS, ProgramRunner, Regulator, type Program } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { addWire, EMPTY_BOARD, type Board } from '../builder/board';
import { place } from '../builder/fixtures';
import { METER_START, type MeterState } from '../builder/meter';
import { BoardSim } from '../sim';
import { POWER } from './lessons';
import { advance, currentStep } from './progress';

const stepOf = (done: ReadonlySet<string>) => currentStep(POWER, done)?.id;

/** Plays Lesson 9 against `board` for `seconds`, checking each frame as the page does. */
async function play(sim: BoardSim, board: Board, seconds: number, done: ReadonlySet<string> = new Set(), meter: MeterState = METER_START) {
  sim.sync(board);
  let progress = done;
  for (let t = 0; t < seconds; t += 1 / 60) {
    await sim.advance(1 / 60);
    progress = advance(POWER, progress, { board, snapshot: sim.getSnapshot(), meter });
  }
  return progress;
}

/** Starts the motor, forward, the moment it's on, and says so. */
const START: Program = {
  setup() {
    for (const pin of [5, 21, 19, 18]) arduino.pinMode(pin, arduino.OUTPUT);
    arduino.digitalWrite(5, arduino.HIGH); // STBY
    arduino.digitalWrite(21, arduino.HIGH); // AIN1
    arduino.digitalWrite(19, arduino.LOW); // AIN2
    arduino.digitalWrite(18, arduino.HIGH); // PWMA
    arduino.Serial.println('start');
  },
  loop() {
    // The motor runs.
  },
};

const IDLE: Program = {
  loop() {
    // Nothing.
  },
};

const running = (program: Program) => new BoardSim(() => new ProgramRunner(program));

/** The ESP32 unplugged from USB, on a pack of `supply` into its 5V and GND. */
function onPack(supply: string) {
  const chip = place(EMPTY_BOARD, 'esp32', 0, 0, { usb: 'unplugged' });
  const pack = place(chip.board, 'battery', -300, 0, { supply });
  let board = pack.board;
  board = addWire(board, { part: pack.id, pin: 'plus' }, { part: chip.id, pin: 'v5' });
  board = addWire(board, { part: pack.id, pin: 'minus' }, { part: chip.id, pin: 'gnd' });
  return { board, chip: chip.id, pack: pack.id };
}

/**
 * That board with a TT motor on a driver as in Lesson 8 (VCC on 3V3, GND on GND, STBY, AIN1, AIN2 and PWMA on GPIO5,
 * 21, 19 and 18), its VM on the board's own pack, or on a pack of its own (`motorPack`) whose − joins the board's GND.
 */
function withMotor(supply: string, motorPack?: string) {
  const base = onPack(supply);
  const motor = place(base.board, 'motor', 400, 0, { model: 'tt' });
  const driver = place(motor.board, 'driver', 200, 0);
  let board = driver.board;
  const wire = (a: string, aPin: string, b: string, bPin: string) => {
    board = addWire(board, { part: a, pin: aPin }, { part: b, pin: bPin });
  };
  wire(base.chip, 'v3', driver.id, 'vcc');
  wire(base.chip, 'gnd2', driver.id, 'gnd');
  wire(base.chip, 'gpio5', driver.id, 'stby');
  wire(base.chip, 'gpio21', driver.id, 'ain1');
  wire(base.chip, 'gpio19', driver.id, 'ain2');
  wire(base.chip, 'gpio18', driver.id, 'pwma');
  wire(motor.id, 'plus', driver.id, 'ao1');
  wire(motor.id, 'minus', driver.id, 'ao2');
  if (motorPack === undefined) {
    wire(base.pack, 'plus', driver.id, 'vm');
  } else {
    const own = place(board, 'battery', 400, 300, { supply: motorPack });
    board = own.board;
    wire(own.id, 'plus', driver.id, 'vm');
    wire(own.id, 'minus', driver.id, 'gnd2');
  }
  return { ...base, board, motor: motor.id, driver: driver.id };
}

/** The voltmeter, red on `red` and black on `black` (both the chip's pins). */
const leads = (chip: string, red: string, black: string): MeterState => ({
  mode: 'volts',
  leads: { red: { kind: 'pin', pin: { part: chip, pin: red } }, black: { kind: 'pin', pin: { part: chip, pin: black } } },
});

describe('Lesson 9: Power', () => {
  it('runs off USB on four AA cells, through its regulator', async () => {
    const { board, chip } = onPack('4aa');
    const sim = running(IDLE);
    const done = await play(sim, board, 0.3);
    expect(stepOf(done)).toBe('measure');
    const reading = sim.getSnapshot().parts[chip];
    expect(reading?.volts).toBeGreaterThan(3.29);
    expect(reading?.chip?.power.volts5).toBeGreaterThan(5.9);
  });

  it('doesn’t count a board still on USB', async () => {
    const chip = place(EMPTY_BOARD, 'esp32');
    const pack = place(chip.board, 'battery', -300, 0, { supply: '4aa' });
    let board = addWire(pack.board, { part: pack.id, pin: 'plus' }, { part: chip.id, pin: 'v5' });
    board = addWire(board, { part: pack.id, pin: 'minus' }, { part: chip.id, pin: 'gnd' });
    expect(stepOf(await play(running(IDLE), board, 0.3))).toBe('battery');
  });

  it('measures 3V3 with the voltmeter across 3V3 and GND, not anywhere else', async () => {
    const { board, chip } = onPack('4aa');
    const before = new Set(['battery']);
    expect(stepOf(await play(running(IDLE), board, 0.3, before, leads(chip, 'v5', 'gnd')))).toBe('measure');
    expect(stepOf(await play(running(IDLE), board, 0.3, before, leads(chip, 'v3', 'gnd2')))).toBe('worn');
  });

  it('still holds 3.3 V on a worn pack, and only a worn one ticks that step', async () => {
    const before = new Set(['battery', 'measure']);
    expect(stepOf(await play(running(IDLE), onPack('4aa').board, 0.3, before))).toBe('worn');
    const worn = onPack('4aa-worn');
    const sim = running(IDLE);
    expect(stepOf(await play(sim, worn.board, 0.3, before))).toBe('brownout');
    expect(sim.getSnapshot().parts[worn.chip]?.volts).toBeGreaterThan(3.29);
  });

  it('browns out when the motor starts on the same worn pack, again and again', async () => {
    const before = new Set(['battery', 'measure', 'worn']);
    const { board, chip } = withMotor('4aa-worn');
    const sim = running(START);
    const done = await play(sim, board, 1.5, before);
    expect(stepOf(done)).toBe('own-pack');
    const power = sim.getSnapshot().parts[chip]?.chip?.power;
    expect(power?.brownouts).toBeGreaterThanOrEqual(3);
    expect(sim.getSnapshot().programs[chip].serial).toContain(`start\n${BROWNOUT_MESSAGE}\nstart\n`);
  });

  it('doesn’t count a brownout from something else: only the motor sharing the board’s pack', async () => {
    const before = new Set(['battery', 'measure', 'worn']);
    const { board, chip, pack } = onPack('4aa-worn');
    const sim = running(IDLE);
    await play(sim, board, 0.3, before);
    // A 3.3 Ω resistor straight across the pack: about 0.9 A, and the pack sags to about 3 V.
    const load = place(board, 'resistor', -300, 300, { ohms: 3.3 });
    let loaded = addWire(load.board, { part: load.id, pin: 'a' }, { part: pack, pin: 'plus' });
    loaded = addWire(loaded, { part: load.id, pin: 'b' }, { part: pack, pin: 'minus' });
    expect(stepOf(await play(sim, loaded, 0.5, before))).toBe('brownout');
    expect(sim.getSnapshot().parts[chip]?.chip?.power.brownouts).toBeGreaterThan(0);
  });

  it('needs the regulator’s jobs 2 and 3: with job 1 alone it hands on the sagging pack, and nothing browns out', async () => {
    /** Job 1 only: always asks for 3.3 V, so Bench gives it whatever comes in, up to that. */
    class JobOne extends Regulator {
      override regulate(): number {
        return this.spec.volts;
      }
    }
    const before = new Set(['battery', 'measure', 'worn']);
    const { board, chip } = withMotor('4aa-worn');
    const sim = new BoardSim(() => new ProgramRunner(START), () => ({ ...DEFAULTS, regulator: JobOne }));
    expect(stepOf(await play(sim, board, 1.5, before))).toBe('brownout');
    expect(sim.getSnapshot().parts[chip]?.chip?.power.brownouts).toBe(0);
  });

  it('doesn’t brown out on a fresh pack, so that board can’t tick the brownout step', async () => {
    const before = new Set(['battery', 'measure', 'worn']);
    const { board, chip } = withMotor('4aa');
    const sim = running(START);
    expect(stepOf(await play(sim, board, 1.5, before))).toBe('brownout');
    expect(sim.getSnapshot().parts[chip]?.chip?.power.brownouts).toBe(0);
  });

  it('runs steadily once the motor has its own pack, worn cells and all', async () => {
    const before = new Set(['battery', 'measure', 'worn', 'brownout']);
    const { board, chip, motor } = withMotor('4aa-worn', '4aa-worn');
    const sim = running(START);
    const done = await play(sim, board, 3, before);
    expect(stepOf(done)).toBeUndefined();
    expect(sim.getSnapshot().parts[chip]?.chip?.power.brownouts).toBe(0);
    expect(Math.abs(sim.getSnapshot().parts[motor]?.motor?.averageRpm ?? 0) / 48).toBeGreaterThan(150);
  });

  it('waits for two calm seconds after a brownout before the last step ticks', async () => {
    // The driver's inputs tied straight to 3V3, so the motor runs whatever the chip does: it browns the board out once,
    // starting, then runs on.
    const before = new Set(['battery', 'measure', 'worn', 'brownout']);
    const { board: base, chip, driver } = withMotor('4aa-worn');
    let board: Board = { ...base, wires: base.wires.filter((w) => !['gpio5', 'gpio21', 'gpio18'].includes(w.a.pin) && !['gpio5', 'gpio21', 'gpio18'].includes(w.b.pin)) };
    for (const pin of ['stby', 'ain1', 'pwma']) board = addWire(board, { part: chip, pin: 'v3' }, { part: driver, pin });
    const sim = running(IDLE);
    const early = await play(sim, board, 1.8, before);
    expect(sim.getSnapshot().parts[chip]?.chip?.power.brownouts).toBe(1);
    expect(stepOf(early)).toBe('own-pack');
    expect(stepOf(await play(sim, board, 1, early))).toBeUndefined();
  });

  it('never ticks the last step while the motor still shares the worn pack', async () => {
    const before = new Set(['battery', 'measure', 'worn', 'brownout']);
    const { board } = withMotor('4aa-worn');
    expect(stepOf(await play(running(START), board, 4, before))).toBe('own-pack');
  });
});
