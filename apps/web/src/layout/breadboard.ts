/**
 * A solderless breadboard, laid out as BusBoard Prototype Systems' are, from their datasheets:
 *
 *   BB830 (BPS-DOC-(BB830) Rev 7): 6.50 × 2.20 in (165.1 × 54.6 mm). A 630-point IC area (63 columns, rows A–J) and
 *     four 50-point power rails, each in ten groups of five; its drawing of the copper inside shows each rail running
 *     the board's whole length. 165.1 mm is exactly 62 hole spacings plus 3.81 mm at each end.
 *   BB400 (BPS-DAT-(BB400) Rev 7): its measured drawing gives the grid: holes 0.100 in (2.54 mm) apart, rows A to E
 *     0.400 in across, 0.300 in (7.62 mm) from E to F across the channel, the two rails of a side 0.100 in apart.
 *   BB170 (BPS-MAR-(BB170)-001 Rev 4.00): 1.8 × 1.4 in (45.7 × 35.6 mm), rows A–J and no rails.
 *
 * All of them: phosphor bronze clips, nickel plated, rated 36 V and 2 A ("multiple contacts should not be used at
 * maximum current due to heating", BB170's sheet), for 21–26 AWG wire (0.4–0.7 mm) and 0.025 in square header pins.
 *
 * Drawn on the Layout, a breadboard is as long as the rectangle drawn, in whole columns; across, a breadboard is
 * always the same: as narrow as BB170 without rails, or as wide as BB830 with them. Laid out as BusBoard draws the
 * BB830: rows A–E along the top, F–J along the bottom, column 1 at the right, a + rail outside the − rail at the top
 * and inside it at the bottom. Two things the sheets don't give are Bench's estimates: where a side's rails are (as on
 * BB400's drawing, 0.265 and 0.365 in out from row A), and which columns a rail's groups line up with (centred, on
 * the same 0.1 in grid).
 */

/** Hole spacing, mm: 0.1 in. */
export const PITCH = 2.54;
/** From row E to row F, across the channel, mm: 0.300 in. */
const CHANNEL = 7.62;
/** From a breadboard's end to the middle of its outermost column, mm: BB830's, (165.1 − 62 × 2.54) / 2. */
export const END = 3.81;
/** A side's two rails, out from its outer row (A or J), mm: Bench's estimate from BB400's drawing. */
const RAIL_INNER = 0.265 * 25.4;
const RAIL_OUTER = 0.365 * 25.4;
/** How wide a breadboard is across, mm: BB830's with rails, BB170's without. */
export const ACROSS = { rails: 54.6, bare: 35.6 } as const;
/** The fewest columns a breadboard is drawn with. */
const FEWEST_COLUMNS = 5;

/** Its rated voltage and current, from every one of the datasheets. */
export const BREADBOARD_RATING = { volts: 36, amps: 2 } as const;
export const BREADBOARD_SOURCE = 'BusBoard BB830, BB400 and BB170 datasheets';

/** A breadboard's make-up: how many columns, and whether it has power rails. */
export interface BreadboardShape {
  readonly columns: number;
  readonly rails: boolean;
}

/** Its long side for so many columns, mm. */
export const breadboardLength = (columns: number) => (columns - 1) * PITCH + 2 * END;
export const breadboardAcross = (shape: BreadboardShape) => (shape.rails ? ACROSS.rails : ACROSS.bare);

/**
 * The breadboard that fits a rectangle drawn `long` by `short` mm: as many columns as its long side holds, and rails
 * if its short side is nearer the wide board's than the narrow one's.
 */
export function shapeFor(long: number, short: number): BreadboardShape {
  const columns = Math.max(FEWEST_COLUMNS, Math.round((long - 2 * END) / PITCH) + 1);
  return { columns, rails: short >= (ACROSS.rails + ACROSS.bare) / 2 };
}

const TOP_ROWS = ['a', 'b', 'c', 'd', 'e'] as const;
const BOTTOM_ROWS = ['f', 'g', 'h', 'i', 'j'] as const;
export const ROWS = [...TOP_ROWS, ...BOTTOM_ROWS] as const;
export type Row = (typeof ROWS)[number];

/** Which rail: at the top or bottom, + or −. */
export type Rail = 'top+' | 'top-' | 'bottom+' | 'bottom-';
export const RAILS: readonly Rail[] = ['top+', 'top-', 'bottom+', 'bottom-'];
const RAIL_NAMES: Readonly<Record<Rail, string>> = { 'top+': 'top + rail', 'top-': 'top − rail', 'bottom+': 'bottom + rail', 'bottom-': 'bottom − rail' };

/** One hole: where it is on the board (mm from its top-left, lying long side across), and what joins it. */
export interface Hole {
  /** "a12" for row A, column 12; "top+7" for the 7th hole of the top + rail, counted from the right. */
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Every hole with the same strip is joined to it inside the board: a column's five, a whole rail. */
  readonly strip: string;
  /** In words, for the user: "row A, column 12", "top + rail". */
  readonly name: string;
}

/** How far along column `column` is, mm: column 1 at the right, as BusBoard prints it. */
export const columnX = (shape: BreadboardShape, column: number) => breadboardLength(shape.columns) - END - (column - 1) * PITCH;

/** How far down a row is, mm: the channel between E and F on the board's centre line. */
export function rowY(shape: BreadboardShape, row: Row): number {
  const middle = breadboardAcross(shape) / 2;
  const top = TOP_ROWS.indexOf(row as (typeof TOP_ROWS)[number]);
  if (top >= 0) return middle - CHANNEL / 2 - (TOP_ROWS.length - 1 - top) * PITCH;
  return middle + CHANNEL / 2 + BOTTOM_ROWS.indexOf(row as (typeof BOTTOM_ROWS)[number]) * PITCH;
}

/** How far down a rail is, mm. */
export function railY(shape: BreadboardShape, rail: Rail): number {
  const a = rowY(shape, 'a');
  const j = rowY(shape, 'j');
  switch (rail) {
    case 'top+':
      return a - RAIL_OUTER;
    case 'top-':
      return a - RAIL_INNER;
    case 'bottom+':
      return j + RAIL_INNER;
    case 'bottom-':
      return j + RAIL_OUTER;
  }
}

/** How many columns a rail's group of five holes takes, with the empty column after it. */
export const RAIL_GROUP = 6;

/** How many holes each rail has: as many groups of five, a column apart, as the columns hold. */
export const railHoles = (shape: BreadboardShape) => (shape.rails ? Math.floor((shape.columns + 1) / RAIL_GROUP) * 5 : 0);

/**
 * The columns a rail's holes line up with: groups of five with a column left empty between, centred. (So a board
 * keeps its rail holes where they are only when it grows or shrinks by whole groups: resize.ts.)
 */
export function railColumns(shape: BreadboardShape): number[] {
  const groups = railHoles(shape) / 5;
  const span = groups * RAIL_GROUP - 1;
  const first = Math.floor((shape.columns - span) / 2) + 1;
  const columns: number[] = [];
  for (let group = 0; group < groups; group++) for (let n = 0; n < 5; n++) columns.push(first + group * RAIL_GROUP + n);
  return columns;
}

/** Every hole on a breadboard of this shape. */
export function breadboardHoles(shape: BreadboardShape): Hole[] {
  const holes: Hole[] = [];
  for (let column = 1; column <= shape.columns; column++) {
    const x = columnX(shape, column);
    for (const row of ROWS) {
      const top = (TOP_ROWS as readonly string[]).includes(row);
      holes.push({ id: `${row}${String(column)}`, x, y: rowY(shape, row), strip: `${top ? 'top' : 'bottom'}${String(column)}`, name: `row ${row.toUpperCase()}, column ${String(column)}` });
    }
  }
  const rails = railColumns(shape);
  for (const rail of shape.rails ? RAILS : []) {
    rails.forEach((column, index) => {
      holes.push({ id: `${rail}${String(index + 1)}`, x: columnX(shape, column), y: railY(shape, rail), strip: rail, name: RAIL_NAMES[rail] });
    });
  }
  return holes;
}

/** In words, what joins a breadboard hole: "Column 12, rows A–E: five holes joined inside". */
export function breadboardStripText(shape: BreadboardShape, hole: Hole): string {
  if (hole.strip.startsWith('top') && !hole.strip.includes('+') && !hole.strip.includes('-')) return `Column ${hole.strip.slice(3)}, rows A–E: five holes joined inside`;
  if (hole.strip.startsWith('bottom') && !hole.strip.includes('+') && !hole.strip.includes('-')) return `Column ${hole.strip.slice(6)}, rows F–J: five holes joined inside`;
  return `The ${RAIL_NAMES[hole.strip as Rail]}: ${String(railHoles(shape))} holes joined the whole length`;
}
