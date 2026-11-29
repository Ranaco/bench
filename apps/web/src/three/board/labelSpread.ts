/**
 * Keeping labels off each other (docs/3d.md §12). A label beside a pin wants to be level with its pin, and pins in a
 * row are closer together than a label is tall: a board whose program has set up four pins in a row would have four
 * labels in a heap. So labels down one side are moved along that side, as little as it takes; and labels under (or
 * over) a row that runs across the view, which would run into each other end to end, drop into further rows.
 *
 * Plain numbers in, plain numbers out: where things are on the page is the caller's business.
 */

/**
 * Where to put boxes along a line so that none is on the next, each as near as it can be to where it wants to be:
 * `wanted` is where each would start, and each takes up `size` of the line (its length and the gap after it). They
 * stay in the order they wanted. A run of boxes that would overlap is packed end to end, about where its boxes
 * wanted to be on average (so a heap spreads both ways from its middle, not all one way); a box nothing is near
 * stays where it wanted.
 */
export function spread(wanted: readonly number[], size: number): number[] {
  const order = wanted.map((_, index) => index).sort((a, b) => wanted[a] - wanted[b]);
  // Each run: how many boxes, where it starts, and the sum over its boxes of (where it wanted to be, less its place
  // in the run): the start that moves its boxes least, all told, is that sum over the count.
  const runs: { start: number; count: number; sum: number }[] = [];
  for (const index of order) {
    let run = { start: wanted[index], count: 1, sum: wanted[index] };
    for (let last = runs.at(-1); last && last.start + last.count * size > run.start; last = runs.at(-1)) {
      const count = last.count + run.count;
      const sum = last.sum + run.sum - run.count * last.count * size;
      run = { start: sum / count, count, sum };
      runs.pop();
    }
    runs.push(run);
  }
  const placed = new Array<number>(wanted.length);
  let next = 0;
  for (const run of runs) {
    for (let place = 0; place < run.count; place++) placed[order[next++]] = run.start + place * size;
  }
  return placed;
}

/**
 * Boxes along a line, already kept off each other (`spread`), kept off a stretch of the line that something else
 * has taken as well (`wall`: the part's callout, which is drawn over the labels). Only the boxes it's in the way of
 * (`behind`: those level with it the other way) have to keep off it. Taken in order along the line: a box that
 * would be on the wall starts where the wall ends, and each box after one that was moved is moved on by as much as
 * it takes to stay off the one before. So the boxes keep their order, and none is left under the wall.
 */
export function keepOff(placed: readonly number[], size: number, wall: { readonly from: number; readonly to: number } | undefined, behind: readonly boolean[]): number[] {
  if (!wall) return [...placed];
  const order = placed.map((_, index) => index).sort((a, b) => placed[a] - placed[b]);
  const out = [...placed];
  let free = -Infinity;
  for (const index of order) {
    let at = Math.max(placed[index], free);
    if (behind[index] && at < wall.to && wall.from < at + size) at = wall.to;
    out[index] = at;
    free = at + size;
  }
  return out;
}

/**
 * Which row each of some spans along a line goes in so that no two in a row are within `gap` of each other: row 0
 * where it can, the next row out where it can't. Taken in order along the line, each goes in the first row with
 * room after what's already there.
 */
export function stagger(spans: readonly { readonly from: number; readonly to: number }[], gap: number): number[] {
  const order = spans.map((_, index) => index).sort((a, b) => spans[a].from - spans[b].from);
  const ends: number[] = [];
  const rows = new Array<number>(spans.length);
  for (const index of order) {
    let row = ends.findIndex((end) => end + gap <= spans[index].from);
    if (row === -1) row = ends.length;
    ends[row] = spans[index].to;
    rows[index] = row;
  }
  return rows;
}
