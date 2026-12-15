import { describe, expect, it } from 'vitest';
import { KEEP_TICKS, Tape, type Input } from './tape';

const at = (tick: number) => ({ tick });
const press: Input = { kind: 'press', id: 'p1', down: true };
const push: Input = { kind: 'stick', id: 'p2', x: 0, y: 1 };

describe('The tape of the board’s time', () => {
  it('keeps saved moments in order, one per tick, and finds the one to start from', () => {
    const tape = new Tape<{ tick: number; n?: number }>();
    tape.record(at(0));
    tape.record(at(200));
    tape.record(at(100));
    tape.record({ tick: 100, n: 2 });
    expect(tape.size).toBe(3);
    expect(tape.nearest(150)).toEqual({ tick: 100, n: 2 });
    expect(tape.nearest(99)?.tick).toBe(0);
    expect(tape.start).toBe(0);
    expect(tape.end).toBe(200);
  });

  it('forgets what’s over a minute old, and what your hand did before then', () => {
    const tape = new Tape();
    tape.log(50, press);
    for (let tick = 0; tick <= KEEP_TICKS + 1000; tick += 100) tape.record(at(tick));
    expect(tape.start).toBe(1000);
    tape.rewound(0);
    expect(tape.nextInput).toBeUndefined();
  });

  it('does again, at the same ticks, what your hand did after a moment gone back to', () => {
    const tape = new Tape();
    tape.record(at(0));
    tape.log(30, press);
    tape.log(70, push);
    tape.reach(150);
    tape.rewound(0);
    expect(tape.hasFuture(0)).toBe(true);
    expect(tape.nextInput).toBe(30);
    expect(tape.due(29)).toEqual([]);
    expect(tape.due(30)).toEqual([press]);
    expect(tape.nextInput).toBe(70);
    expect(tape.due(70)).toEqual([push]);
    expect(tape.nextInput).toBeUndefined();
  });

  it('loses the future after something new your hand does, and keeps what came before it', () => {
    const tape = new Tape();
    tape.record(at(0));
    tape.record(at(100));
    tape.record(at(200));
    tape.log(30, press);
    tape.log(150, push);
    tape.rewound(0);
    tape.due(30);
    // At tick 60, something different: the moments after it, and the push at 150, are gone.
    tape.log(60, { kind: 'you', you: { metres: 20, walls: 0 } });
    expect(tape.end).toBe(60);
    expect(tape.nearest(1000)?.tick).toBe(0);
    tape.rewound(0);
    expect(tape.due(30)).toEqual([press]);
    expect(tape.due(60)).toEqual([{ kind: 'you', you: { metres: 20, walls: 0 } }]);
    expect(tape.nextInput).toBeUndefined();
  });

  it('starts again after the board changes, from then', () => {
    const tape = new Tape();
    tape.record(at(0));
    tape.log(30, press);
    tape.clear(420);
    expect(tape.size).toBe(0);
    expect(tape.start).toBe(420);
    expect(tape.beganAt).toBe(420);
    expect(tape.end).toBe(420);
    expect(tape.hasFuture(420)).toBe(false);
  });
});
