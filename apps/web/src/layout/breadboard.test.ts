import { describe, expect, it } from 'vitest';
import { ACROSS, breadboardHoles, breadboardLength, breadboardStripText, PITCH, railColumns, railHoles, rowY, shapeFor } from './breadboard';

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe('a breadboard, as BusBoard lays one out', () => {
  it('drawn the size of a BB830, is one: 63 columns, four rails of 50, 830 holes', () => {
    const shape = shapeFor(165.1, 54.6);
    expect(shape).toEqual({ columns: 63, rails: true });
    expect(close(breadboardLength(63), 165.1)).toBe(true);
    expect(railHoles(shape)).toBe(50);
    expect(breadboardHoles(shape)).toHaveLength(830);
  });

  it('narrow, with 17 columns, has a BB170’s 170 holes and no rails', () => {
    // Its ends are a BB830's, so 17 columns take 48.3 mm where a BB170 takes 45.7: its ends are narrower.
    const shape = shapeFor(48.26, 35.6);
    expect(shape).toEqual({ columns: 17, rails: false });
    expect(breadboardHoles(shape)).toHaveLength(170);
  });

  it('takes as many columns as its length holds, and rails only if drawn wide enough', () => {
    expect(shapeFor(100, 60).columns).toBe(37);
    expect(shapeFor(100, 46).rails).toBe(true);
    expect(shapeFor(100, 44).rails).toBe(false);
    expect(shapeFor(3, 3).columns).toBe(5); // never fewer than a handful
  });

  it('puts holes 2.54 mm apart, and 7.62 mm across the channel', () => {
    const shape = shapeFor(84, 54.6);
    expect(close(rowY(shape, 'b') - rowY(shape, 'a'), PITCH)).toBe(true);
    expect(close(rowY(shape, 'f') - rowY(shape, 'e'), 7.62)).toBe(true);
    const holes = breadboardHoles(shape);
    const a1 = holes.find((hole) => hole.id === 'a1');
    const a2 = holes.find((hole) => hole.id === 'a2');
    expect(close((a1?.x ?? 0) - (a2?.x ?? 0), PITCH)).toBe(true); // column 1 at the right
  });

  it('keeps every hole on the board, with room round the edge', () => {
    for (const shape of [shapeFor(165.1, 54.6), shapeFor(45.7, 35.6), shapeFor(30, 50)]) {
      const long = breadboardLength(shape.columns);
      const across = shape.rails ? ACROSS.rails : ACROSS.bare;
      for (const hole of breadboardHoles(shape)) {
        expect(hole.x).toBeGreaterThan(1);
        expect(hole.x).toBeLessThan(long - 1);
        expect(hole.y).toBeGreaterThan(1);
        expect(hole.y).toBeLessThan(across - 1);
      }
    }
  });

  it('joins a column’s five holes on each side of the channel, and a rail the whole length', () => {
    const shape = shapeFor(165.1, 54.6);
    const holes = breadboardHoles(shape);
    const stripOf = (id: string) => holes.find((hole) => hole.id === id)?.strip;
    expect(holes.filter((hole) => hole.strip === stripOf('c12')).map((hole) => hole.id)).toEqual(['a12', 'b12', 'c12', 'd12', 'e12']);
    expect(holes.filter((hole) => hole.strip === stripOf('h12'))).toHaveLength(5);
    expect(holes.filter((hole) => hole.strip === 'top+')).toHaveLength(50);
    expect(railColumns(shape).slice(0, 7)).toEqual([3, 4, 5, 6, 7, 9, 10]);
    const c12 = holes.find((hole) => hole.id === 'c12');
    const rail = holes.find((hole) => hole.id === 'top-2');
    expect(c12 && breadboardStripText(shape, c12)).toMatch(/^Column 12, rows A–E/);
    expect(rail && breadboardStripText(shape, rail)).toMatch(/top − rail: 50 holes/);
  });
});
