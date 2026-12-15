/**
 * The time bar's controls on the board's clock: paused, nothing moves on (though an edit or a press is still worked
 * out); a rate makes time pass faster or slower than the clock's; a step moves it on by a frame, paused or not.
 */
import { describe, expect, it } from 'vitest';
import { ledLoop, pwmBoard } from '../builder/fixtures';
import { BoardSim, FRAME, RATES } from './sim';

describe('Pausing and speeding time up', () => {
  it('moves nothing on while paused, and carries on from the same moment when played', () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(330).board);
    for (let frame = 0; frame < 30; frame++) sim.step(1 / 60);
    const at = sim.circuit.time;
    sim.setPlaying(false);
    expect(sim.isPlaying()).toBe(false);
    for (let frame = 0; frame < 30; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBe(at);
    sim.setPlaying(true);
    for (let frame = 0; frame < 30; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBeCloseTo(at + 0.5, 9);
  });

  it('still works out an edit while paused, without letting time pass', () => {
    const { board } = ledLoop(330);
    const sim = new BoardSim();
    sim.setPlaying(false);
    sim.sync(board);
    expect(sim.circuit.time).toBe(0);
    expect(sim.getSnapshot().converged).toBe(true);
    expect(Object.keys(sim.getSnapshot().parts).length).toBeGreaterThan(0);
  });

  it('passes time at the rate asked for, the nearest it offers', () => {
    const sim = new BoardSim();
    sim.sync(ledLoop(330).board);
    sim.setRate(2);
    for (let frame = 0; frame < 30; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBeCloseTo(1, 9);
    sim.setRate(0.3);
    expect(sim.getRate()).toBe(0.25);
    expect(RATES).toContain(sim.getRate());
    for (let frame = 0; frame < 60; frame++) sim.step(1 / 60);
    expect(sim.circuit.time).toBeCloseTo(1.25, 9);
  });

  it('steps a frame at a time, paused, program and all', async () => {
    const { sim } = pwmBoard(10, 10);
    sim.setPlaying(false);
    await sim.stepFrame();
    expect(sim.circuit.time).toBeCloseTo(FRAME, 9);
    await sim.stepFrame();
    expect(sim.circuit.time).toBeCloseTo(2 * FRAME, 9);
    // The program ran through those frames: it set its pin up, and has been switching it.
    expect(sim.getSnapshot().program?.runs).toBe(true);
  });

  it('tells whoever is listening when it pauses, plays or changes rate', () => {
    const sim = new BoardSim();
    let told = 0;
    sim.subscribe(() => {
      told++;
    });
    sim.setPlaying(false);
    sim.setPlaying(false);
    sim.setRate(2);
    sim.setPlaying(true);
    expect(told).toBe(3);
  });
});
