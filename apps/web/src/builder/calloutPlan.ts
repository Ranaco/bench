/**
 * The callout: a small panel beside the one part that's selected in 3D, with what it's doing right now (docs/3d.md
 * §13). What it says is the Inspector's own rows for that kind of part, the first few, so the two can never
 * disagree; where it stands is worked out here, with no drawing code, so it can be tested.
 */
import type { PlacedPart } from './board';
import type { Point } from '../geometry';
import type { Dial, KindView, Row } from '../kinds/view';
import { VIEWS } from '../kinds/views';
import type { BoardSnapshot, PartReading } from '../sim';

/** The most rows a callout has: it's a glance, and the Inspector has the rest. */
export const CALLOUT_ROWS = 4;

/** A row that says what the part is rated for, or how it's made: the same whatever it's doing, so not for a glance. */
const isRating = (name: string) => /rated for|worst allowed/i.test(name);

/**
 * The rows a part's callout shows: the ones its kind names (by how each row's name begins), or else the first few
 * of its Inspector rows that aren't ratings.
 */
export function calloutRows(view: Pick<KindView, 'rows' | 'callout'>, part: PlacedPart, reading: PartReading, pin: (id: string) => number): readonly Row[] {
  const rows = view.rows?.(part, reading, pin) ?? [];
  const named = view.callout;
  if (named) return named.flatMap((start) => rows.filter(([name]) => name.startsWith(start)).slice(0, 1));
  return rows.filter(([name]) => !isRating(name)).slice(0, CALLOUT_ROWS);
}

/** What's wrong with the part, in a word, when something is: it comes before any number. */
export type Flag = 'Burnt out' | 'Over its rating' | 'Not written yet';

export function calloutFlag(reading: PartReading): Flag | undefined {
  if (!reading.written) return 'Not written yet';
  if (reading.burnt) return 'Burnt out';
  return reading.over ? 'Over its rating' : undefined;
}

/** Everything a part's callout says. */
export interface CalloutText {
  readonly rows: readonly Row[];
  readonly flag: Flag | undefined;
  /** For a part with something that turns: how far round it is. */
  readonly dial: Dial | undefined;
}

/**
 * What a part's callout says, from the circuit as it is: the same reading the Inspector takes, a meter's averages
 * while a program switches pins (sim/readout.ts). Undefined for a part with no reading yet (it was added this frame).
 */
export function calloutOf(part: PlacedPart, snapshot: BoardSnapshot, views: Readonly<Record<string, KindView>> = VIEWS): CalloutText | undefined {
  const live = snapshot.parts[part.id];
  if (!live) return undefined;
  const readout = snapshot.readout;
  const metered = readout?.parts[part.id];
  const reading = metered ? { ...live, ...metered } : live;
  const pins = readout ? { ...snapshot.pins, ...readout.pins } : snapshot.pins;
  const view = views[part.kind];
  return {
    rows: calloutRows(view, part, reading, (id) => pins[`${part.id}.${id}`] ?? 0),
    flag: calloutFlag(live),
    dial: view.dial?.(part, reading),
  };
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The panel's narrowest and widest, px; and how much room a dial takes: its own height, and the least width beside it. */
export const PANEL = { narrowest: 190, widest: 360, dialHigh: 66, withDial: 250 };

/**
 * How big the panel is for what it says, px, worked out from the words themselves, so that where it goes can be
 * decided before it's drawn (and the same way every time). Its width is set to this, so nothing can spill: the
 * figures are in a typeface whose letters are all one width, and a row's name gives way if the row is too long.
 */
export function panelSize(title: string, text: Pick<CalloutText, 'rows' | 'flag' | 'dial'>): Size {
  const { rows } = text;
  // Twelve-pixel type: a name's letters average 6.3 px, a figure's are 7.3 each, a title's bolder ones 6.9.
  const widest = Math.max(title.length * 6.9, ...rows.map(([name, value]) => Math.min(name.length, 26) * 6.3 + 14 + value.length * 7.3));
  const least = text.dial ? PANEL.withDial : PANEL.narrowest;
  return {
    width: Math.round(Math.min(PANEL.widest, Math.max(least, widest + 24))),
    height: 19 + 22 + (text.flag ? 20 : 0) + rows.length * 19 - (rows.length > 0 ? 3 : 0) + (text.dial ? PANEL.dialHigh : 0),
  };
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * What of the view the panel keeps off, px: the view's own controls in its corners, and the heat map's key while
 * that's shown.
 */
export function keepOff(view: Size, heat: boolean): readonly Box[] {
  return [
    { x: 0, y: 0, width: 210, height: 172 },
    { x: view.width - 196, y: 0, width: 196, height: 52 },
    { x: 0, y: view.height - 64, width: 214, height: 64 },
    ...(heat ? [{ x: view.width - 256, y: view.height - 344, width: 256, height: 344 }] : []),
  ];
}

/**
 * The narrowest view a callout is shown in, px. The panel is 200 to 250 wide: on a board narrower than this (a phone
 * held upright) there's nowhere beside a part for it that isn't on the part or on the board's buttons. The Inspector
 * says the same numbers, and on a phone it's the next thing down the page.
 */
export const NARROWEST_FOR_CALLOUT = 480;

/** How far past the view's edge a part can be and still have its callout, px: its model is bigger than a point. */
export const OFF_VIEW = 24;

/** Whether the point a callout is about is in the view, or near enough: out of it, there's no callout to draw. */
export function inView(anchor: Point, view: Size, margin: number = OFF_VIEW): boolean {
  return anchor.x >= -margin && anchor.y >= -margin && anchor.x <= view.width + margin && anchor.y <= view.height + margin;
}

export interface CalloutPlace {
  /** Which side of the part the panel is on. */
  readonly side: 'left' | 'right';
  /** Where the leader meets the panel: the panel's bottom corner on the part's side. */
  readonly corner: Point;
  /** The leader's bend: it runs level from here into the corner. */
  readonly elbow: Point;
}

/** How far the panel stands off the point it's about, px: across, and up. */
export const STAND_OFF = { across: 64, up: 58 };
/** The level run of the leader into the panel, px. */
const RUN = 18;
/** The least room left between the panel and the view's edge, px. */
const EDGE = 10;

/**
 * Where the panel goes for a part at `anchor` (pixels from the view's corner): up and to the right of it, or to the
 * left if there's no room on the right or the right is taken (`avoid`: the view's own controls). It's kept inside
 * the view, whatever that does to the leader: a part out of the view has no callout at all (`inView`).
 *
 * `under` is what it goes below sooner than be on (the row that says what's in focus, which is in the middle of the
 * top of the view, over where a part in focus has its panel on a short board): the panel comes down to just under
 * it, nearer the part.
 */
export function placeCallout(anchor: Point, panel: Size, view: Size, avoid: readonly Box[] = [], under: readonly Box[] = []): CalloutPlace {
  const at = (side: 'left' | 'right') => {
    const way = side === 'right' ? 1 : -1;
    // The corner the leader comes into, before the panel is kept inside the view.
    const wanted = { x: anchor.x + way * STAND_OFF.across, y: anchor.y - STAND_OFF.up };
    const left = side === 'right' ? wanted.x : wanted.x - panel.width;
    const keptLeft = Math.min(Math.max(left, EDGE), Math.max(EDGE, view.width - panel.width - EDGE));
    const lowest = Math.max(panel.height + EDGE, view.height - EDGE);
    let bottom = Math.min(Math.max(wanted.y, panel.height + EDGE), lowest);
    for (const other of under) {
      const onIt = keptLeft < other.x + other.width && other.x < keptLeft + panel.width && bottom - panel.height < other.y + other.height && other.y < bottom;
      if (onIt) bottom = Math.min(other.y + other.height + EDGE + panel.height, lowest);
    }
    const corner = { x: side === 'right' ? keptLeft : keptLeft + panel.width, y: bottom };
    const box = { x: keptLeft, y: bottom - panel.height, width: panel.width, height: panel.height };
    const moved = Math.abs(keptLeft - left) + Math.abs(bottom - wanted.y);
    const covered = avoid.some((other) => box.x < other.x + other.width && other.x < box.x + box.width && box.y < other.y + other.height && other.y < box.y + box.height);
    return { side, corner, elbow: { x: corner.x - way * RUN, y: corner.y }, moved, covered };
  };
  const [right, left] = [at('right'), at('left')];
  // The right, unless it had to be pushed in from the edge further than the left would be, or it's over something.
  const better = right.covered !== left.covered ? (right.covered ? left : right) : left.moved < right.moved ? left : right;
  return { side: better.side, corner: better.corner, elbow: better.elbow };
}
