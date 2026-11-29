/** Where the row that says what's in focus goes, on boards of different widths. */
import { describe, expect, it } from 'vitest';
import { barPlace, ROW_TOP, type Taken } from './focusBarPlace';

// As the board lays them out. At the left the view switch, a row at a time: 2D|3D, the Look (the widest), and in 3D
// the two buttons under those, one over the other. At the right the zoom buttons, which in 3D have two more.
const VIEW: Taken = { from: 12, to: 116, top: 12, bottom: 40 };
const LOOK: Taken = { from: 12, to: 198, top: 48, bottom: 76 };
const TOOLS: Taken = { from: 12, to: 116, top: 84, bottom: 148 };
/** The words about how 3D works, the first time the board is in 3D: under all of the switch, and wider than it. */
const HINT: Taken = { from: 12, to: 312, top: 156, bottom: 278 };
const zoom = (width: number, tilted: boolean): Taken => ({ from: width - 12 - (tilted ? 181 : 117), to: width - 12, top: 12, bottom: 46 });
const controls = (width: number, tilted: boolean, hint = false): Taken[] => [VIEW, LOOK, ...(tilted ? [TOOLS] : []), ...(hint ? [HINT] : []), zoom(width, tilted)];

interface Row {
  readonly width: number;
  readonly height: number;
}
/** The row for a part with nothing of its own in it; with a knob's slider in it; and that with the knob taken apart. One line, 41 high. */
const PLAIN: Row = { width: 256, height: 41 };
const KNOB: Row = { width: 436, height: 41 };
const KNOB_APART: Row = { width: 448, height: 41 };
const UNDER_LOOK = LOOK.bottom + 8;

/** Whether the row, placed, is on one of them. */
function on(place: { top: number; shift: number }, row: Row, width: number, one: Taken, clear = 0): boolean {
  const left = (width - row.width) / 2 + place.shift;
  return left + row.width + clear > one.from && one.to + clear > left && place.top + row.height > one.top && one.bottom > place.top;
}

describe('the row that says what’s in focus', () => {
  it('sits in the middle of the top row where there’s room for it', () => {
    expect(barPlace(1150, PLAIN, controls(1150, true))).toEqual({ top: ROW_TOP, shift: 0 });
    expect(barPlace(1150, KNOB_APART, controls(1150, true, true))).toEqual({ top: ROW_TOP, shift: 0 });
    // A plain part's row clears both on a narrow board too.
    expect(barPlace(766, PLAIN, controls(766, false))).toEqual({ top: ROW_TOP, shift: 0 });
    expect(barPlace(702, PLAIN, controls(702, true))).toEqual({ top: ROW_TOP, shift: 0 });
  });

  it('on a narrow board goes just under the Look switch, beside the buttons under that, in the middle still', () => {
    // 766 and 702 wide are the board in an 800 px window and docked in a 1050 px one.
    for (const width of [766, 702]) {
      expect(barPlace(width, KNOB, controls(width, true)), String(width)).toEqual({ top: UNDER_LOOK, shift: 0 });
      expect(barPlace(width, KNOB, controls(width, false)), String(width)).toEqual({ top: UNDER_LOOK, shift: 0 });
    }
  });

  it('stays there while the words about 3D are up under the switch: it fits above them', () => {
    for (const width of [766, 702]) expect(barPlace(width, KNOB, controls(width, true, true)), String(width)).toEqual({ top: UNDER_LOOK, shift: 0 });
  });

  it('moves a little to one side sooner than a long way down', () => {
    // A pixel short of clearing the two buttons in the middle: a pixel to the right, not under them and the words.
    expect(barPlace(702, KNOB_APART, controls(702, true, true))).toEqual({ top: UNDER_LOOK, shift: 1 });
    // Narrower: further to the right, hard against the buttons, and still inside the board.
    const place = barPlace(606, KNOB, controls(606, true, true));
    expect(place.top).toBe(UNDER_LOOK);
    expect((606 - KNOB.width) / 2 + place.shift).toBe(TOOLS.to + 12);
    // And the same with the words gone: it doesn't jump when they go.
    expect(barPlace(606, KNOB, controls(606, true))).toEqual(place);
  });

  it('goes under everything in its way on a board too narrow for anything else', () => {
    expect(barPlace(560, KNOB, controls(560, true))).toEqual({ top: TOOLS.bottom + 8, shift: 0 });
    expect(barPlace(560, KNOB, controls(560, true, true))).toEqual({ top: HINT.bottom + 8, shift: 0 });
  });

  it('is never on any of it or off the board, at any width from a phone’s to a wide screen’s', () => {
    for (let width = 320; width <= 1600; width += 6) {
      for (const tilted of [false, true]) {
        for (const hint of [false, true]) {
          for (const row of [PLAIN, KNOB, KNOB_APART, { width: 152, height: 41 }, { width: 378, height: 41 }, { width: Math.min(436, width - 24), height: 86 }]) {
            if (row.width > width - 24) continue;
            const taken = controls(width, tilted, hint);
            const place = barPlace(width, row, taken);
            const said = `${String(width)} wide, row ${String(row.width)}, at ${String(place.top)} moved ${String(place.shift)}`;
            for (const one of taken) expect(on(place, row, width, one), said).toBe(false);
            const left = (width - row.width) / 2 + place.shift;
            expect(left, said).toBeGreaterThanOrEqual(12);
            expect(left + row.width, said).toBeLessThanOrEqual(width - 12);
            // In the top row it's in the middle, and it's there whenever nothing is in its way there.
            if (place.top === ROW_TOP) expect(place.shift, said).toBe(0);
            if (taken.every((one) => !on({ top: ROW_TOP - 8, shift: 0 }, { width: row.width, height: row.height + 16 }, width, one, 12))) expect(place, said).toEqual({ top: ROW_TOP, shift: 0 });
          }
        }
      }
    }
  });

  it('with nothing at the top but the zoom buttons (a phone), goes under those in the middle when it reaches them', () => {
    const phone = [zoom(356, false)];
    expect(barPlace(356, { width: 152, height: 41 }, phone)).toEqual({ top: 46 + 8, shift: 0 });
    // As wide as the board lets it be, where it has wrapped onto two lines: under them too.
    expect(barPlace(356, { width: 332, height: 86 }, phone)).toEqual({ top: 46 + 8, shift: 0 });
    // Nothing there at all: the top row.
    expect(barPlace(356, { width: 152, height: 41 }, [])).toEqual({ top: ROW_TOP, shift: 0 });
  });
});
