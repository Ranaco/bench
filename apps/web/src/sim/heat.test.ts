/**
 * Where the board's power turns into heat: every watt the supplies put in is accounted for once things are steady,
 * each kind's own number is checked against the physics it stands for, and nothing is ever colder than nothing.
 */
import { ADAFRUIT_3777_TT, ENERGIZER_522, FAULHABER_1516_009SR, Led, NotWrittenYet, USB_VOLTS } from '@bench/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_BOARD, addWire, type Board, type PartKind } from '../builder/board';
import { ledLoop, place, pwmBoard, run } from '../builder/fixtures';
import { capacitorSpec } from '../kinds/capacitor/model';
import { RPM } from '../kinds/motor/model';
import { HEAT_FROM, HEAT_TO, heatLevel, type BoardHeat } from './heat';
import { BoardSim } from './sim';

/** A board from a list of parts and wires between them ("0.plus" is the first part's plus pin). */
function build(parts: readonly (readonly [PartKind, Record<string, string | number>?])[], wires: readonly (readonly [string, string])[]) {
  let board: Board = EMPTY_BOARD;
  const ids: string[] = [];
  for (const [kind, props] of parts) {
    const made = props ? place(board, kind, 0, 0, props) : place(board, kind);
    board = made.board;
    ids.push(made.id);
  }
  const ref = (text: string) => {
    const [i, pin] = text.split('.');
    return { part: ids[Number(i)], pin };
  };
  for (const [a, b] of wires) board = addWire(board, ref(a), ref(b));
  return { board, ids };
}

function heatOf(sim: BoardSim): BoardHeat {
  const heat = sim.getSnapshot().heat;
  if (!heat) throw new Error('no heat yet');
  return heat;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

describe('The scale heat is drawn on', () => {
  it('runs from a milliwatt to ten watts, evenly by the number of zeros', () => {
    expect(heatLevel(0)).toBe(0);
    expect(heatLevel(HEAT_FROM)).toBe(0);
    expect(heatLevel(0.01)).toBeCloseTo(0.25, 9);
    expect(heatLevel(0.1)).toBeCloseTo(0.5, 9);
    expect(heatLevel(1)).toBeCloseTo(0.75, 9);
    expect(heatLevel(HEAT_TO)).toBe(1);
    expect(heatLevel(500)).toBe(1);
    expect(heatLevel(-1)).toBe(0);
    expect(heatLevel(Number.NaN)).toBe(0);
  });
});

describe('A steady board’s heat', () => {
  it('is nothing until the first readout, then every part’s and wire’s', () => {
    const { board, battery, resistor, led } = ledLoop(330);
    const sim = new BoardSim();
    sim.sync(board);
    expect(sim.getSnapshot().heat).toBeUndefined();
    run(sim, 1);
    const heat = heatOf(sim);
    expect(Object.keys(heat.parts).sort()).toEqual(board.parts.map((part) => part.id).sort());
    expect(Object.keys(heat.wires).sort()).toEqual(board.wires.map((wire) => wire.id).sort());
    expect(heat.seconds).toBeCloseTo(0.25, 6);
    // A resistor's is its current squared times its ohms; an LED's, its volts times its amps: both just what they take.
    const reading = sim.getSnapshot().parts;
    const amps = reading[resistor]?.amps ?? 0;
    expect(heat.parts[resistor].watts).toBeCloseTo(amps * amps * 330, 9);
    expect(heat.parts[led].watts).toBeCloseTo((reading[led]?.volts ?? 0) * amps, 9);
    // The battery's is what's lost inside it: the current squared times its own resistance. Not what it gives.
    expect(heat.parts[battery].watts).toBeCloseTo(amps * amps * ENERGIZER_522.ohms, 9);
    expect(reading[battery]?.watts).toBeLessThan(0);
    expect(heat.hottest).toBe(resistor);
  });

  it('adds up to what the supplies put in: batteries, a motor running, a capacitor charged, wires', () => {
    const { board } = build(
      [['battery'], ['resistor', { ohms: 330 }], ['led'], ['capacitor'], ['motor'], ['ground']],
      [
        ['0.plus', '1.a'],
        ['1.b', '2.anode'],
        ['2.cathode', '0.minus'],
        ['0.plus', '3.plus'],
        ['3.minus', '0.minus'],
        ['0.plus', '4.plus'],
        ['4.minus', '0.minus'],
        ['0.minus', '5.pin'],
      ],
    );
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 5);
    const heat = heatOf(sim);
    expect(heat.supplied).toBeGreaterThan(0.3);
    expect(heat.total).toBeCloseTo(heat.supplied, 6);
    expect(sum(Object.values(heat.parts).map((part) => part.watts)) + sum(Object.values(heat.wires))).toBeCloseTo(heat.total, 12);
    // What the cells push is their volts times the current out of them.
    expect(heat.supplied).toBeCloseTo(ENERGIZER_522.volts * (sim.getSnapshot().parts[board.parts[0].id]?.amps ?? 0), 6);
  });

  it('gives a running motor its winding’s loss and its friction, which is all it takes once it’s up to speed', () => {
    const { board, ids } = build([['battery'], ['motor']], [['0.plus', '1.plus'], ['1.minus', '0.minus']]);
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 4);
    const motor = sim.getSnapshot().parts[ids[1]];
    const amps = motor?.amps ?? 0;
    const speed = (motor?.motor?.rpm ?? 0) * RPM;
    const spec = FAULHABER_1516_009SR;
    expect(speed).toBeGreaterThan(100);
    expect(heatOf(sim).parts[ids[1]].watts).toBeCloseTo(amps * amps * spec.ohms + spec.frictionTorque * speed, 5);
    expect(heatOf(sim).parts[ids[1]].watts).toBeCloseTo(motor?.watts ?? 0, 5);
  });

  it('gives a charged capacitor its leak and nothing more: its volts squared over what its leak resists', () => {
    const { board, ids } = build([['battery'], ['capacitor']], [['0.plus', '1.plus'], ['1.minus', '0.minus']]);
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 3);
    const held = sim.getSnapshot().parts[ids[1]]?.capacitor?.held ?? 0;
    const spec = capacitorSpec(board.parts[1].props);
    expect(held).toBeGreaterThan(9);
    expect(heatOf(sim).parts[ids[1]].watts).toBeCloseTo((held * held) / (spec.ratedVolts / spec.leakAmps), 9);
    expect(heatOf(sim).parts[ids[1]].watts).toBeLessThan(0.002);
  });

  it('counts an ESP32’s USB cable as a supply, and shares the board’s heat between its regulator and the rest', () => {
    // A ground symbol on its GND, so its pins' volts are measured from there.
    const { board, ids } = build(
      [['esp32'], ['resistor', { ohms: 330 }], ['ground']],
      [
        ['0.v3', '1.a'],
        ['1.b', '0.gnd'],
        ['0.gnd', '2.pin'],
      ],
    );
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 2);
    const heat = heatOf(sim);
    const chip = heat.parts[ids[0]];
    // On USB the board gives the circuit more than it takes: its watts are negative, its heat is not.
    expect(sim.getSnapshot().parts[ids[0]]?.watts).toBeLessThan(0);
    expect(chip.watts).toBeGreaterThan(0.2);
    expect(heat.total).toBeCloseTo(heat.supplied, 6);
    expect(heat.supplied).toBeGreaterThan(USB_VOLTS * 0.05);
    // Its regulator drops the 5 V it's fed to 3.3 V at the current the 3V3 side draws: 10 mA into the resistor, and the chip's own.
    const spots = chip.spots ?? {};
    expect(Object.keys(spots).sort()).toEqual(['chip', 'regulator']);
    expect(spots.regulator + spots.chip).toBeCloseTo(chip.watts, 9);
    const reading = sim.getSnapshot().parts[ids[0]]?.chip;
    const pins = sim.getSnapshot().pins;
    const drop = (pins[`${ids[0]}.v5`] ?? 0) - (pins[`${ids[0]}.v3`] ?? 0);
    expect(drop).toBeGreaterThan(1);
    expect(drop).toBeLessThan(2);
    expect(reading?.supplyAmps).toBeGreaterThan(0.05);
    expect(spots.regulator).toBeCloseTo(drop * (reading?.supplyAmps ?? 0), 6);
    expect(spots.regulator).toBeGreaterThan(0.05);
  });

  it('with an ESP32 fed by a battery at its 5V pin, takes all the board’s watts as its heat', () => {
    const { board, ids } = build(
      [['esp32', { usb: 'unplugged' }], ['battery', { supply: '4aa' }]],
      [
        ['1.plus', '0.v5'],
        ['1.minus', '0.gnd'],
      ],
    );
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 2);
    const heat = heatOf(sim);
    expect(heat.parts[ids[0]].watts).toBeCloseTo(sim.getSnapshot().parts[ids[0]]?.watts ?? 0, 9);
    expect(heat.parts[ids[0]].watts).toBeGreaterThan(0.2);
    expect(heat.total).toBeCloseTo(heat.supplied, 6);
  });

  it('through a driver, a gear motor and their wires, still adds up', () => {
    const { board } = build(
      [['esp32'], ['driver'], ['motor', { model: 'tt' }], ['battery', { supply: '4aa' }]],
      [
        ['0.v3', '1.vcc'],
        ['0.gnd', '1.gnd'],
        ['3.plus', '1.vm'],
        ['3.minus', '1.gnd'],
        ['1.ao1', '2.plus'],
        ['1.ao2', '2.minus'],
        ['0.v3', '1.stby'],
        ['0.v3', '1.ain1'],
        ['0.gnd', '1.ain2'],
        ['0.v3', '1.pwma'],
      ],
    );
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 4);
    const heat = heatOf(sim);
    expect(heat.total).toBeCloseTo(heat.supplied, 5);
    // The gear motor is where most of it goes: its winding and its gears' friction.
    const motor = sim.getSnapshot().parts[board.parts[2].id];
    const speed = (motor?.motor?.rpm ?? 0) * RPM;
    const amps = motor?.amps ?? 0;
    expect(heat.parts[board.parts[2].id].watts).toBeCloseTo(amps * amps * ADAFRUIT_3777_TT.ohms + ADAFRUIT_3777_TT.frictionTorque * speed, 5);
    expect(heat.hottest).toBe(board.parts[2].id);
  });
});

describe('While things are changing', () => {
  it('never has a part colder than nothing, and never more heat than was put in', () => {
    // A capacitor charging through a resistor beside a motor spinning up: both are taking power that isn't heat yet.
    const { board, ids } = build(
      [['battery'], ['resistor', { ohms: 100 }], ['capacitor'], ['motor'], ['ground']],
      [
        ['0.plus', '1.a'],
        ['1.b', '2.plus'],
        ['2.minus', '0.minus'],
        ['0.plus', '3.plus'],
        ['3.minus', '0.minus'],
        ['0.minus', '4.pin'],
      ],
    );
    const sim = new BoardSim();
    sim.sync(board);
    let windows = 0;
    let before: BoardHeat | undefined;
    let mostCapacitor = 0;
    let held = 0;
    for (let frame = 0; frame < 240; frame++) {
      sim.step(1 / 60);
      const heat = sim.getSnapshot().heat;
      if (!heat || heat === before) continue;
      before = heat;
      windows += 1;
      for (const [id, part] of Object.entries(heat.parts)) expect(part.watts, `${id}, readout ${String(windows)}`).toBeGreaterThanOrEqual(0);
      for (const watts of Object.values(heat.wires)) expect(watts).toBeGreaterThanOrEqual(0);
      expect(heat.total).toBeLessThanOrEqual(heat.supplied + 1e-9);
      mostCapacitor = Math.max(mostCapacitor, heat.parts[ids[2]].watts);
      held = Math.max(held, heat.supplied - heat.total);
    }
    expect(windows).toBeGreaterThan(10);
    // The capacitor took half a watt at first, and none of it was heat: its leak is under a milliwatt throughout.
    expect(mostCapacitor).toBeLessThan(0.001);
    // …and early on, a good part of what the battery gave was being held, not lost.
    expect(held).toBeGreaterThan(0.05);
  });

  it('gives a switched part its average: an LED on half the time has half the heat', async () => {
    const steady = pwmBoard(1000, 0);
    const half = pwmBoard(2, 2);
    for (const { sim } of [steady, half]) {
      for (let frame = 0; frame < 90; frame++) await sim.advance(1 / 60);
    }
    const on = heatOf(steady.sim);
    const switched = heatOf(half.sim);
    expect(on.parts[steady.resistor].watts).toBeGreaterThan(0.005);
    expect(switched.parts[half.resistor].watts / on.parts[steady.resistor].watts).toBeCloseTo(0.5, 1);
    expect(switched.parts[half.led].watts / on.parts[steady.led].watts).toBeCloseTo(0.5, 1);
    // The board's own heat is what its cable brings in, less what it passes on. The cable's share is read once a
    // frame, not tick by tick, so with a pin switching the two agree closely, not exactly.
    expect(Math.abs(switched.total - switched.supplied)).toBeLessThan(0.05 * switched.supplied);
    for (const part of Object.values(switched.parts)) expect(part.watts).toBeGreaterThanOrEqual(0);
  });
});

describe('A part whose code isn’t written', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has no heat given for it: nothing’s known of what it would do', () => {
    vi.spyOn(Led.prototype, 'current').mockImplementation(function (this: Led) {
      throw new NotWrittenYet(this.name, 'led.ts');
    });
    const { board, led, resistor } = ledLoop(330);
    const sim = new BoardSim();
    sim.sync(board);
    run(sim, 1);
    const heat = heatOf(sim);
    expect(heat.parts[led]).toBeUndefined();
    expect(heat.parts[resistor]).toBeDefined();
  });
});
