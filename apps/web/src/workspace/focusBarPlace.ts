/**
 * Where the row that says what's in focus goes at the top of the board (docs/3d.md §12). It belongs in the middle of
 * the top, between the view switch at the left and the zoom buttons at the right; but how wide it is depends on the
 * part (a knob has a slider in it, a capacitor a second button), and how much room there is on how wide the board's
 * window happens to be, which is not how wide the browser is. So it's worked out from what's measured: the row goes
 * in the middle of the top if it's clear of everything already there, and if it isn't, as little further down and
 * as little to one side as clears what it would be on.
 */

/** Something already at the top of the board, in pixels from the board's corner: one row of the view switch, the zoom buttons. */
export interface Taken {
  readonly from: number;
  readonly to: number;
  readonly top: number;
  readonly bottom: number;
}

/** Where the row goes: how far down the board, and how far to the right of the middle of it (to the left, below zero). */
export interface BarPlace {
  readonly top: number;
  readonly shift: number;
}

/** How far from the top of the board the row sits when it's in the top row, and how far it keeps from anything else. */
export const ROW_TOP = 12;
const CLEAR = 12;
const UNDER = 8;
/** Measured sizes are fractions of a pixel out (a board 701.6 wide, a row a whole number): this much on something doesn't count. */
const SLACK = 0.5;

/**
 * Where the row goes: `width` is the board's, `row` the row's own size, and `taken` what's at the top already.
 *
 * In the top row it's in the middle or it isn't there. Further down it may be a little to one side, to go beside
 * something it would otherwise have to go under: of the places it fits, it takes the one that's least far down and
 * least far from the middle, counted together. So on a narrow board it goes just under the zoom buttons and the
 * widest row of the view switch, beside the shorter rows below that; and not all the way down under the words at the
 * bottom of the switch, which it fits above.
 */
export function barPlace(width: number, row: { readonly width: number; readonly height: number }, taken: readonly Taken[]): BarPlace {
  const middle = (width - row.width) / 2;
  const lowest = Math.max(ROW_TOP, ...taken.map((one) => one.bottom + UNDER));
  let best: BarPlace | undefined;
  for (const top of new Set([ROW_TOP, ...taken.map((one) => one.bottom + UNDER)])) {
    // What the row would be level with there, and where between that it fits.
    const level = taken.filter((one) => top < one.bottom + UNDER - SLACK && top + row.height + UNDER > one.top + SLACK);
    const fits = (left: number) =>
      left >= CLEAR - SLACK && left + row.width <= width - CLEAR + SLACK && level.every((one) => left + row.width + CLEAR <= one.from + SLACK || one.to + CLEAR <= left + SLACK);
    // The nearest it fits to the middle is the middle, or hard against one of them or one of the board's sides.
    const stops = top === ROW_TOP ? [middle] : [middle, CLEAR, width - CLEAR - row.width, ...level.flatMap((one) => [one.to + CLEAR, one.from - CLEAR - row.width])];
    for (const left of stops) {
      if (!fits(left)) continue;
      const place = { top, shift: left - middle };
      if (!best || place.top + Math.abs(place.shift) < best.top + Math.abs(best.shift)) best = place;
    }
  }
  // Wider than the board (it never is: it wraps): under everything, in the middle.
  return best ?? { top: lowest, shift: 0 };
}
