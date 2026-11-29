/**
 * A board too big to work out as fast as it happens runs in slow motion: each frame gives the circuit only so long,
 * and the page stays quick. Here the "too big" is a frame budget of nothing at all.
 */
import { TICK } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { ledLoop, pwmBoard } from '../builder/fixtures';
import type { BoardSnapshot } from './readings';
import { BoardSim } from './sim';

/** One of the loop's wires: they all carry the same current. */
function firstWire(snapshot: BoardSnapshot) {
  const wire = Object.values(snapshot.wires).at(0);
  if (!wire) throw new Error('the board has no wires');
  return wire;
}

describe('The time a frame gives the circuit', () => {
  it('is all it needs unless a budget is set: time passes exactly as asked', () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(330).board);
    for (let frame = 0; frame < 60; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBeCloseTo(1, 9);
    expect(sim.getSnapshot().pace).toBe(1);
  });

  it('with a budget, moves the circuit on for as long as that allows, and always by a tick', () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(330).board);
    sim.frameBudget = 0;
    for (let frame = 0; frame < 60; frame++) sim.step(1 / 60);
    // No time to spare, so a tick a frame: 60 ms of the second asked for, and it says so.
    expect(sim.circuit.time).toBeCloseTo(60 * TICK, 9);
    expect(sim.getSnapshot().pace).toBeCloseTo(0.06, 2);
    // The circuit is the same one, only slower: the LED is lit.
    expect(sim.getSnapshot().converged).toBe(true);

    // Given all the time it wants again, it keeps up, and the pace comes back.
    sim.frameBudget = Infinity;
    for (let frame = 0; frame < 60; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBeCloseTo(60 * TICK + 1, 9);
    expect(sim.getSnapshot().pace).toBe(1);
  });

  it('with plenty of budget, keeps up', () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(330).board);
    sim.frameBudget = 10_000;
    for (let frame = 0; frame < 60; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBeCloseTo(1, 9);
    expect(sim.getSnapshot().pace).toBe(1);
  });

  it('in slow motion moves on by a share of each frame, and is keeping up all the same', () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(330).board);
    sim.setSpeed(0.25);
    for (let frame = 0; frame < 60; frame++) sim.step(1 / 60);
    // A second of the clock's time is a quarter of a second of the circuit's.
    expect(sim.circuit.time).toBeCloseTo(0.25, 9);
    // It was asked for less, and did all of it: this isn't a board that can't keep up.
    expect(sim.getSnapshot().pace).toBe(1);
    // The circuit is the same one: the LED is lit as brightly, and its current's dots have gone a quarter as far.
    const slow = sim.getSnapshot();
    const full = new BoardSim();
    full.sync(ledLoop(330).board);
    for (let frame = 0; frame < 60; frame++) full.step(1 / 60);
    expect(firstWire(slow).amps).toBeCloseTo(firstWire(full.getSnapshot()).amps, 9);
    expect(firstWire(slow).flow).toBeCloseTo(firstWire(full.getSnapshot()).flow / 4, 6);

    // Back at full speed, time passes as asked again.
    sim.setSpeed(1);
    for (let frame = 0; frame < 60; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBeCloseTo(1.25, 9);
  });

  it('in slow motion still answers an edit at once: a step that moves no time is solved as ever', () => {
    const sim = new BoardSim();
    sim.setSpeed(0.25);
    sim.sync(ledLoop(330).board);
    sim.step(0);
    expect(sim.circuit.time).toBe(0);
    expect(sim.getSnapshot().converged).toBe(true);
    expect(Math.abs(firstWire(sim.getSnapshot()).amps)).toBeGreaterThan(1e-3);
  });

  it('never stops altogether, and never runs faster than the clock', () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(330).board);
    sim.setSpeed(0);
    sim.step(1);
    expect(sim.circuit.time).toBeGreaterThan(0);
    expect(sim.circuit.time).toBeLessThan(0.05);
    const was = sim.circuit.time;
    sim.setSpeed(3);
    sim.step(0.5);
    expect(sim.circuit.time - was).toBeCloseTo(0.5, 9);
  });

  it('in slow motion stretches a program’s delays with everything else', async () => {
    // Its pin switches every 2 ms of the circuit's time: in 40 ms of the clock's at a quarter speed, 10 ms of that.
    const { sim } = pwmBoard(2, 2);
    sim.setSpeed(0.25);
    sim.step(0.04);
    await sim.advance(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await sim.advance(0);
    expect(sim.circuit.time).toBeCloseTo(0.01, 6);
    expect(sim.getSnapshot().program?.failure).toBeUndefined();
  });

  it('holds a program’s board to the same budget, a frame’s worth at a time, without losing any of the time owed', async () => {
    const { sim } = pwmBoard(2, 2);
    sim.frameBudget = 0;
    // A step with a program on the board hands the time on and returns at once; the board catches up over the
    // frames that follow, a tick at each (here, with no page to draw, as fast as they come).
    await sim.advance(0.05);
    expect(sim.circuit.time).toBeCloseTo(0.05, 9);
    // The program ran through it all: its pin has switched every 2 ms.
    const program = sim.getSnapshot().program;
    expect(program?.failure).toBeUndefined();
    expect(sim.getSnapshot().converged).toBe(true);
  });
});
