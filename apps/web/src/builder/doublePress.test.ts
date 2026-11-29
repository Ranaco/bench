/** A double press: the same thing, twice, soon and close; and a third press starts again. */
import { describe, expect, it } from 'vitest';
import { DOUBLE_PRESS_MS, DOUBLE_PRESS_PX, doublePresses, isDoublePress } from './doublePress';

const press = (at: number, on = 'p1', x = 100, y = 100) => ({ at, x, y, on });

describe('a double press', () => {
  it('is two presses on the same part, soon after each other and close together', () => {
    expect(isDoublePress(press(0), press(200))).toBe(true);
    expect(isDoublePress(undefined, press(200))).toBe(false);
    expect(isDoublePress(press(0), press(DOUBLE_PRESS_MS))).toBe(false);
    expect(isDoublePress(press(0), press(200, 'p2'))).toBe(false);
    expect(isDoublePress(press(0), press(200, 'p1', 100 + DOUBLE_PRESS_PX, 100))).toBe(false);
    expect(isDoublePress(press(0), press(200, 'p1', 103, 104))).toBe(true);
    // A press that somehow comes before the one it follows isn't the second of anything.
    expect(isDoublePress(press(500), press(200))).toBe(false);
  });

  it('starts counting again after a double: three quick presses are a double and a single', () => {
    const twice = doublePresses();
    expect(twice(press(0))).toBe(false);
    expect(twice(press(150))).toBe(true);
    expect(twice(press(300))).toBe(false);
    expect(twice(press(450))).toBe(true);
  });

  it('is not made by a press on one part and then another, nor by two slow ones', () => {
    const twice = doublePresses();
    expect(twice(press(0, 'p1'))).toBe(false);
    expect(twice(press(100, 'p2'))).toBe(false);
    expect(twice(press(200, 'p2'))).toBe(true);
    expect(twice(press(1000, 'p2'))).toBe(false);
    expect(twice(press(2000, 'p2'))).toBe(false);
  });
});
