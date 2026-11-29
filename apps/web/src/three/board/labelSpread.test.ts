/** Labels kept off each other: moved along a side, or dropped into further rows. */
import { describe, expect, it } from 'vitest';
import { keepOff, spread, stagger } from './labelSpread';

describe('labels down one side, kept off each other', () => {
  it('leaves alone what isn’t on anything else', () => {
    expect(spread([10, 40, 100], 16)).toEqual([10, 40, 100]);
    expect(spread([], 16)).toEqual([]);
    expect(spread([7], 16)).toEqual([7]);
  });

  it('packs a heap end to end, about where its labels wanted to be: both ways from its middle', () => {
    // Four pins 10 apart, labels 16 tall: 18 too little room between the first and the last.
    const placed = spread([100, 110, 120, 130], 16);
    expect(placed).toEqual([91, 107, 123, 139]);
    // All told they've moved no way at all: as far up as down.
    expect(placed.reduce((sum, at, index) => sum + at - [100, 110, 120, 130][index], 0)).toBeCloseTo(0, 9);
  });

  it('keeps every label at least its own size from the next, in the order they wanted, whatever order they came in', () => {
    const wanted = [130, 300, 100, 120, 110, 305, 500];
    const placed = spread(wanted, 16);
    const inOrder = wanted.map((_, index) => index).sort((a, b) => wanted[a] - wanted[b]);
    for (let n = 1; n < inOrder.length; n++) expect(placed[inOrder[n]] - placed[inOrder[n - 1]]).toBeGreaterThanOrEqual(16 - 1e-9);
    // The one by itself hasn't moved; the two near each other have moved apart by as little as it takes.
    expect(placed[6]).toBe(500);
    expect(placed[5] - placed[1]).toBeCloseTo(16, 9);
    expect((placed[1] + placed[5]) / 2).toBeCloseTo(302.5, 9);
  });

  it('takes a label a spreading heap reaches into the heap', () => {
    // Three in a heap want 100, 104, 108; spread, the last reaches 120, where a fourth wanted to be by itself.
    const placed = spread([100, 104, 108, 120], 16);
    for (let n = 1; n < placed.length; n++) expect(placed[n] - placed[n - 1]).toBeCloseTo(16, 9);
    expect(placed.reduce((sum, at) => sum + at, 0)).toBeCloseTo(100 + 104 + 108 + 120, 9);
  });
});

describe('labels down one side, kept off the callout', () => {
  it('leaves them alone when there’s no callout, or it isn’t in their way', () => {
    expect(keepOff([10, 30, 50], 16, undefined, [true, true, true])).toEqual([10, 30, 50]);
    expect(keepOff([10, 30, 50], 16, { from: 200, to: 300 }, [true, true, true])).toEqual([10, 30, 50]);
    // On it, but not level with it the other way: it isn't behind it.
    expect(keepOff([210, 230], 16, { from: 200, to: 300 }, [false, false])).toEqual([210, 230]);
  });

  it('starts a label that would be under it where it ends, and moves the ones after it on', () => {
    // The callout takes 200 to 300. A label at 170 is clear of it (it ends at 186); ones at 190 (its foot would be
    // under), 206 and 222 aren't, and one at 290 is in the way of where they go.
    const placed = keepOff([170, 190, 206, 222, 290], 16, { from: 200, to: 300 }, [true, true, true, true, true]);
    expect(placed).toEqual([170, 300, 316, 332, 348]);
  });

  it('keeps their order whatever order they came in, and moves a label clear of it only as far as the one before pushes it', () => {
    // Out of order, and the last one is clear of the callout but not of the label moved in front of it.
    const placed = keepOff([310, 150, 250], 16, { from: 200, to: 300 }, [true, true, true]);
    expect(placed[1]).toBe(150);
    expect(placed[2]).toBe(300);
    expect(placed[0]).toBe(316);
  });
});

describe('labels along a row, kept off each other', () => {
  it('puts each in the first row with room for it', () => {
    // Three that run into each other, and one well clear.
    const rows = stagger(
      [
        { from: 0, to: 100 },
        { from: 30, to: 130 },
        { from: 60, to: 160 },
        { from: 400, to: 500 },
      ],
      6,
    );
    expect(rows).toEqual([0, 1, 2, 0]);
  });

  it('comes back to the first row as soon as there’s room there', () => {
    const rows = stagger(
      [
        { from: 0, to: 100 },
        { from: 50, to: 150 },
        { from: 110, to: 210 },
        { from: 160, to: 260 },
      ],
      6,
    );
    expect(rows).toEqual([0, 1, 0, 1]);
  });

  it('takes them in order along the row, whatever order they came in, and counts the gap', () => {
    expect(stagger([{ from: 104, to: 200 }, { from: 0, to: 100 }], 6)).toEqual([1, 0]);
    expect(stagger([{ from: 106, to: 200 }, { from: 0, to: 100 }], 6)).toEqual([0, 0]);
  });
});
