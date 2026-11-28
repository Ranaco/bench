/**
 * A board too big to work out as fast as it happens runs in slow motion: each frame gives the circuit only so long,
 * and the page stays quick. Here the "too big" is a frame budget of nothing at all.
 */
import { TICK } from '@bench/engine';
import { describe, expect, it } from 'vitest';
import { ledLoop, pwmBoard } from '../builder/fixtures';
import { BoardSim } from './sim';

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
