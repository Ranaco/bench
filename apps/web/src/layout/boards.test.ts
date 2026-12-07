import { describe, expect, it } from 'vitest';
import { ACROSS, breadboardLength, PITCH } from './breadboard';
import { describe as say, fitBoard, holesOn, rectBetween, stripText } from './boards';

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe('a board drawn as a rectangle', () => {
  it('is a perfboard or stripboard of the rectangle, in whole holes', () => {
    const board = fitBoard('perfboard', { x: 0, y: 0, width: 51, height: 24 });
    expect(close(board.width, 20 * PITCH)).toBe(true);
    expect(close(board.height, 9 * PITCH)).toBe(true);
    expect(holesOn({ kind: 'perfboard', ...board })).toHaveLength(180);
  });

  it('is a PCB of the rectangle, to the nearest half millimetre', () => {
    expect(fitBoard('pcb', { x: 3, y: 4, width: 50.3, height: 20.8 })).toEqual({ x: 3, y: 4, width: 50.5, height: 21 });
    expect(holesOn({ kind: 'pcb', ...fitBoard('pcb', { x: 0, y: 0, width: 50, height: 20 }) })).toEqual([]);
  });

  it('is a breadboard as long as the rectangle and as wide as a breadboard is', () => {
    const lying = fitBoard('breadboard', { x: 0, y: 0, width: 100, height: 60 });
    expect(close(lying.width, breadboardLength(37))).toBe(true);
    expect(lying.height).toBe(ACROSS.rails);
    // Drawn taller than wide, it stands up.
    const standing = fitBoard('breadboard', { x: 0, y: 0, width: 30, height: 100 });
    expect(standing.width).toBe(ACROSS.bare);
    expect(close(standing.height, breadboardLength(37))).toBe(true);
  });

  it('keeps every hole on the board, however it stands', () => {
    for (const kind of ['breadboard', 'perfboard', 'stripboard'] as const) {
      for (const drawn of [
        { x: 10, y: -5, width: 90, height: 55 },
        { x: -40, y: 20, width: 40, height: 120 },
      ]) {
        const board = { kind, ...fitBoard(kind, drawn) };
        for (const hole of holesOn(board)) {
          expect(hole.at.x).toBeGreaterThan(board.x);
          expect(hole.at.x).toBeLessThan(board.x + board.width);
          expect(hole.at.y).toBeGreaterThan(board.y);
          expect(hole.at.y).toBeLessThan(board.y + board.height);
        }
      }
    }
  });

  it('joins a stripboard’s holes along its long side, and a perfboard’s not at all', () => {
    const strip = { kind: 'stripboard' as const, ...fitBoard('stripboard', { x: 0, y: 0, width: 50.8, height: 12.7 }) };
    const holes = holesOn(strip);
    expect(holes.filter((hole) => hole.strip === holes[0].strip)).toHaveLength(20);
    expect(stripText(strip, holes[0])).toBe('Row 1: 20 holes joined by their copper strip');
    const perf = { ...strip, kind: 'perfboard' as const };
    const perfHoles = holesOn(perf);
    expect(new Set(perfHoles.map((hole) => hole.strip)).size).toBe(perfHoles.length);
  });

  it('breaks a stripboard’s strip in two where it’s cut, the cut hole joined to neither side', () => {
    const fitted = fitBoard('stripboard', { x: 0, y: 0, width: 50.8, height: 12.7 });
    const strip = { kind: 'stripboard' as const, ...fitted, cuts: ['1:8'] };
    const holes = holesOn(strip);
    const stripOf = (id: string) => holes.find((hole) => hole.id === id)?.strip;
    expect(stripOf('1:1')).toBe(stripOf('1:7'));
    expect(stripOf('1:9')).toBe(stripOf('1:20'));
    expect(stripOf('1:7')).not.toBe(stripOf('1:9'));
    expect(holes.filter((hole) => hole.strip === stripOf('1:8'))).toHaveLength(1);
    // The other rows are whole.
    expect(stripOf('2:1')).toBe(stripOf('2:20'));
    const cut = holes.find((hole) => hole.id === '1:8');
    const after = holes.find((hole) => hole.id === '1:9');
    expect(cut && stripText(strip, cut)).toMatch(/^Cut:/);
    expect(after && stripText(strip, after)).toBe('Row 1, piece 2: 12 holes joined by their copper strip');
  });

  it('draws the same whichever corner the drag starts from', () => {
    expect(rectBetween({ x: 30, y: 5 }, { x: 10, y: 25 })).toEqual({ x: 10, y: 5, width: 20, height: 20 });
  });

  it('says what it is', () => {
    expect(say({ kind: 'breadboard', ...fitBoard('breadboard', { x: 0, y: 0, width: 165.1, height: 54.6 }) })).toBe('Breadboard, 63 columns with power rails, 165.1 × 54.6 mm');
    expect(say({ kind: 'stripboard', ...fitBoard('stripboard', { x: 0, y: 0, width: 25.4, height: 12.7 }) })).toBe('Stripboard, 10 × 5 holes, 25.4 × 12.7 mm');
  });
});
