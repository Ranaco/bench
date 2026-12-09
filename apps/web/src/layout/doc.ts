/**
 * The Layout: what's physically where, at true size, in millimetres on a table. The diagram (the board's parts and
 * wires) says what connects to what; the Layout is what's been built: the circuit boards, and (next) the parts on
 * them. It lives in the board document, so it's undone, saved and shared with it, and an old board simply has none.
 *
 * A circuit board is drawn as a rectangle: pick the kind, drag on the table, and it fills what was drawn (boards.ts
 * fits it to the kind: whole holes, whole columns).
 */
import { cleanRaised, offBoard, removeItems, type Board, type PinRef, type PlacedPart, type Rotation } from '../builder/board';
import { rotate, snap } from '../builder/catalog';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import type { Point } from '../geometry';
import { BOARD_KINDS, fitBoard, holesOn, kindInfo, neighbours, type BoardKind, type Placed, type Rect, type TableHole } from './boards';
import { PITCH } from './breadboard';

/** A circuit board on the table. */
export interface CircuitBoardDoc extends Placed {
  /** "c12": from the board's own counter, so it never repeats a part's or a wire's. */
  readonly id: string;
  /** What it's called on the table: BB1, PB1, SB1, PCB1. */
  readonly label: string;
  /** A PCB's copper tracks. */
  readonly tracks?: readonly Track[];
}

/**
 * A copper track on a PCB, drawn anywhere on it, with a part's pad at its ends or not (yet): what it joins is whatever
 * copper it touches (layout/islands.ts). One drawn before the copper model was (from a pad to a pad) still says which.
 */
export interface Track {
  /** "t14": from the board's own counter. */
  readonly id: string;
  readonly from?: PinRef;
  readonly to?: PinRef;
  /** Where it runs, mm on the table, from its start to its end (its bends between). */
  readonly points: readonly Point[];
  /** How wide its copper is, mm. */
  readonly width: number;
}

/** The track widths on offer, mm: a fab's narrowest safe one up to a power track. */
export const TRACK_WIDTHS = [0.25, 0.5, 1, 2] as const;

/** The board whose tracks these are, with this track added. */
export function addTrack(board: Board, id: string, track: Omit<Track, 'id'>): { board: Board; id: string } {
  const layout = layoutOf(board);
  const trackId = `t${String(board.nextId)}`;
  if (!layout.boards.some((doc) => doc.id === id && doc.kind === 'pcb')) return { board, id: trackId };
  const boards = layout.boards.map((doc) => (doc.id === id ? { ...doc, tracks: [...(doc.tracks ?? []), { ...track, id: trackId }] } : doc));
  return { board: { ...board, layout: { ...layout, boards }, nextId: board.nextId + 1 }, id: trackId };
}

/** Takes tracks off their PCBs. */
export function removeTracks(board: Board, ids: readonly string[]): Board {
  const layout = layoutOf(board);
  if (!layout.boards.some((doc) => doc.tracks?.some((track) => ids.includes(track.id)))) return board;
  const boards = layout.boards.map((doc) => (doc.tracks?.some((track) => ids.includes(track.id)) ? { ...doc, tracks: doc.tracks.filter((track) => !ids.includes(track.id)) } : doc));
  return { ...board, layout: { ...layout, boards } };
}

/**
 * The way a track runs from `a` to `b` (mm): straight along the board's grid, then at 45° (the usual way PCB tracks
 * run: no sharp corners, no long diagonals).
 */
export function trackPath(a: Point, b: Point): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const straight = Math.abs(Math.abs(dx) - Math.abs(dy));
  if (straight < 1e-6 || Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) return [a, b];
  const bend = Math.abs(dx) > Math.abs(dy) ? { x: a.x + Math.sign(dx) * straight, y: a.y } : { x: a.x, y: a.y + Math.sign(dy) * straight };
  return [a, bend, b];
}

/** A track's length, mm. */
export const trackLength = (track: Pick<Track, 'points'>) => track.points.slice(1).reduce((sum, at, i) => sum + Math.hypot(at.x - track.points[i].x, at.y - track.points[i].y), 0);

export interface LayoutDoc {
  readonly boards: readonly CircuitBoardDoc[];
}

export const EMPTY_LAYOUT: LayoutDoc = { boards: [] };

/** A board's Layout: none yet, if it's never had one. */
export const layoutOf = (board: Board): LayoutDoc => board.layout ?? EMPTY_LAYOUT;

/** Where a board's corner may go: on the half-pitch grid, so boards side by side have their holes in line. */
export const snapMm = (mm: number) => Math.round(mm / (PITCH / 2)) * (PITCH / 2);

/** Whether a table point is on a board. */
export const isOver = (doc: Rect, at: Point) => at.x >= doc.x && at.x <= doc.x + doc.width && at.y >= doc.y && at.y <= doc.y + doc.height;

/**
 * How near a hole's middle a press must be to be on the hole (a wire starts there), mm: about its copper pad. Further
 * out, between holes, it's on the board itself (which it picks, and drags), as a part's body is beside its pins.
 */
export const HOLE_REACH = 0.9;

/** The hole at a table point (within `reach` of its middle: by default half the spacing), if there's one there. */
export function holeAt(doc: CircuitBoardDoc, at: Point, reach = PITCH / 2): TableHole | undefined {
  if (!isOver(doc, at)) return undefined;
  let best: TableHole | undefined;
  let bestDistance = reach;
  for (const hole of holesOn(doc)) {
    const distance = Math.hypot(hole.at.x - at.x, hole.at.y - at.y);
    if (distance < bestDistance) {
      best = hole;
      bestDistance = distance;
    }
  }
  return best;
}

function freeLabel(layout: LayoutDoc, kind: BoardKind): string {
  const { prefix } = kindInfo(kind);
  const taken = new Set(layout.boards.map((one) => one.label));
  for (let n = 1; ; n++) {
    const label = `${prefix}${String(n)}`;
    if (!taken.has(label)) return label;
  }
}

/** The smallest drag that draws a board, mm a side: less, and it was a click. */
export const SMALLEST_DRAWN = 2;

/** Puts a board of this kind on the table, filling the rectangle drawn (fitted to the kind), its corner on the grid. */
export function addCircuitBoard(board: Board, kind: BoardKind, drawn: Rect): { board: Board; id: string } {
  const layout = layoutOf(board);
  const id = `c${String(board.nextId)}`;
  const fitted = fitBoard(kind, { ...drawn, x: snapMm(drawn.x), y: snapMm(drawn.y) });
  // A stripboard's strips run along its long side, and stay running that way however it's resized.
  const strips = kind === 'stripboard' ? { strips: fitted.width >= fitted.height ? ('rows' as const) : ('columns' as const) } : {};
  // A stripboard, perfboard or PCB comes with nothing soldered: what's put in its holes, or on its pads, is loose until
  // it is (solder.ts).
  const joints = kind === 'stripboard' || kind === 'perfboard' || kind === 'pcb' ? { joints: [] } : {};
  const doc: CircuitBoardDoc = { id, label: freeLabel(layout, kind), kind, ...fitted, ...strips, ...joints };
  return { board: { ...board, layout: { ...layout, boards: [...layout.boards, doc] }, nextId: board.nextId + 1 }, id };
}

/** How far past a car's chassis's edge a part's middle can be and still ride on it, mm (as car/make.ts has it). */
const RIDES_WITHIN = 20;

/**
 * Moves circuit boards by (dx, dy) mm, each corner landing on the half-pitch grid, and the parts on them with them. A
 * car's chassis takes what rides on it too: the boards whose middles are over it, and the loose parts whose middles
 * are (or just past its edge, a motor's wheel out over the side), as car/make.ts counts them.
 */
export function moveCircuitBoards(board: Board, chosen: readonly string[], dx: number, dy: number): Board {
  const layout = layoutOf(board);
  if ((dx === 0 && dy === 0) || !layout.boards.some((doc) => chosen.includes(doc.id))) return board;
  const chassis = layout.boards.filter((doc) => doc.kind === 'chassis' && chosen.includes(doc.id));
  const middle = (doc: Rect) => ({ x: doc.x + doc.width / 2, y: doc.y + doc.height / 2 });
  const riding = layout.boards.filter((doc) => doc.kind !== 'chassis' && chassis.some((one) => isOver(one, middle(doc)))).map((doc) => doc.id);
  const ids = [...new Set([...chosen, ...riding])];
  const loose = new Map<string, string>();
  for (const part of board.parts) {
    if (part.onBoard !== undefined) continue;
    const at = { x: part.x * MM_PER_UNIT, y: part.y * MM_PER_UNIT };
    const under = chassis.find((one) => isOver({ x: one.x - RIDES_WITHIN, y: one.y - RIDES_WITHIN, width: one.width + 2 * RIDES_WITHIN, height: one.height + 2 * RIDES_WITHIN }, at));
    if (under) loose.set(part.id, under.id);
  }
  const moved = new Map<string, Point>();
  const boards = layout.boards.map((doc) => {
    if (!ids.includes(doc.id)) return doc;
    const next = { ...doc, x: snapMm(doc.x + dx), y: snapMm(doc.y + dy) };
    const by = { x: next.x - doc.x, y: next.y - doc.y };
    moved.set(doc.id, { x: by.x * UNITS_PER_MM, y: by.y * UNITS_PER_MM });
    // A PCB's tracks are its copper: they go with it.
    return doc.tracks ? { ...next, tracks: doc.tracks.map((track) => ({ ...track, points: track.points.map((at) => ({ x: at.x + by.x, y: at.y + by.y })) })) } : next;
  });
  const parts = board.parts.map((part) => {
    const carrier = part.onBoard ?? loose.get(part.id);
    const by = carrier === undefined ? undefined : moved.get(carrier);
    return by ? { ...part, x: part.x + by.x, y: part.y + by.y } : part;
  });
  return { ...board, parts, layout: { ...layout, boards } };
}

/**
 * Turns circuit boards a quarter clockwise, each about its middle, as R turns a part: the parts on them turn with them
 * (each in the same holes), their tracks and cuts too, and a wire's end in a hole stays in that hole.
 */
export function rotateCircuitBoards(board: Board, ids: readonly string[]): Board {
  const layout = layoutOf(board);
  if (!layout.boards.some((doc) => ids.includes(doc.id))) return board;
  /** Where each turned board's points go, mm: turned about its middle, then by however far its corner snapped. */
  const turns = new Map<string, { readonly to: (at: Point) => Point; readonly doc: CircuitBoardDoc }>();
  const boards = layout.boards.map((doc) => {
    if (!ids.includes(doc.id)) return doc;
    const middle = { x: doc.x + doc.width / 2, y: doc.y + doc.height / 2 };
    const fitted = fitBoard(doc.kind, { x: middle.x - doc.height / 2, y: middle.y - doc.width / 2, width: doc.height, height: doc.width });
    const shift = { x: snapMm(fitted.x) - fitted.x, y: snapMm(fitted.y) - fitted.y };
    const to = (at: Point): Point => {
      const turned = rotate({ x: at.x - middle.x, y: at.y - middle.y }, 90);
      return { x: middle.x + turned.x + shift.x, y: middle.y + turned.y + shift.y };
    };
    // A stripboard's strips turn with it.
    const strips = doc.strips === undefined ? {} : { strips: doc.strips === 'rows' ? ('columns' as const) : ('rows' as const) };
    const placed: CircuitBoardDoc = { ...doc, ...fitted, ...strips, x: fitted.x + shift.x, y: fitted.y + shift.y };
    // Each cut, joint and bridge goes to the hole its old one turns onto.
    const tracks = doc.tracks?.map((track) => ({ ...track, points: track.points.map(to) }));
    const next: CircuitBoardDoc = { ...placed, ...holesMoved(doc, placed, to), ...(tracks ? { tracks } : {}) };
    turns.set(doc.id, { to, doc: next });
    return next;
  });
  const parts = board.parts.map((part): PlacedPart => {
    const turn = part.onBoard === undefined ? undefined : turns.get(part.onBoard);
    if (!turn) return part;
    const at = turn.to({ x: part.x / UNITS_PER_MM, y: part.y / UNITS_PER_MM });
    const moved = { ...part, x: at.x * UNITS_PER_MM, y: at.y * UNITS_PER_MM };
    if (part.kind !== 'hole') return { ...moved, rotation: ((part.rotation + 90) % 360) as Rotation };
    // A wire's end in a hole: the hole's name may change as the board turns (a stripboard's rows are counted from its
    // corner), so it's the hole now under it.
    const hole = holeAt(turn.doc, at, PITCH / 4);
    return hole ? { ...moved, props: { ...part.props, hole: hole.id } } : moved;
  });
  return { ...board, parts, layout: { ...layout, boards } };
}

/**
 * A board's cuts, joints and bridges once it's become `placed` (turned, resized), each at the hole of `placed` under
 * where its old hole went (`to`: where a point of the board goes, mm); one whose hole is gone is dropped. What the
 * board didn't keep, it still doesn't (a board from before the iron keeps no joints: every hole soldered). Each of the
 * three is given, undefined if there's none, so spread over the board it replaces what was there. A PCB's joints are
 * its parts' legs, not holes: they stay as they are, the parts on it moving with it.
 */
export function holesMoved(
  doc: Placed,
  placed: CircuitBoardDoc,
  to: (at: Point) => Point = (at) => at,
): { cuts: readonly string[] | undefined; joints: readonly string[] | undefined; bridges: readonly string[] | undefined } {
  const before = new Map(holesOn(doc).map((hole) => [hole.id, hole]));
  const now = (id: string) => {
    const hole = before.get(id);
    return hole && holeAt(placed, to(hole.at), PITCH / 4)?.id;
  };
  if (doc.kind === 'pcb') return { cuts: undefined, joints: doc.joints, bridges: undefined };
  const moved = (ids: readonly string[] | undefined) => ids?.flatMap((id) => now(id) ?? []);
  const bridges = doc.bridges?.flatMap((bridge) => {
    const [a, b] = bridge.split('|').map(now);
    return a !== undefined && b !== undefined ? [a < b ? `${a}|${b}` : `${b}|${a}`] : [];
  });
  return { cuts: moved(doc.cuts), joints: moved(doc.joints), bridges: bridges && bridges.length > 0 ? bridges : undefined };
}

/**
 * Copies of circuit boards, put down `dx`, `dy` mm from them (on the half-pitch grid, as a board always is): new ids
 * and labels, each copy's tracks to the copies of their parts (`renamed`: new part id by old), and those copied parts
 * on the copy. The parts themselves are copied (and moved by the same) with the rest of what's pasted.
 */
export function pasteCircuitBoards(board: Board, docs: readonly CircuitBoardDoc[], renamed: ReadonlyMap<string, string>, dx: number, dy: number): { board: Board; ids: string[] } {
  if (docs.length === 0) return { board, ids: [] };
  let layout = layoutOf(board);
  let nextId = board.nextId;
  const boardIds = new Map<string, string>();
  for (const doc of docs) {
    const id = `c${String(nextId++)}`;
    boardIds.set(doc.id, id);
    const refOf = (ref: PinRef): PinRef | undefined => {
      const part = renamed.get(ref.part);
      return part === undefined ? undefined : { ...ref, part };
    };
    // Its copper comes with it, whatever's copied of the parts on it (a track's just copper): a track's old pads, only
    // those copied too.
    const tracks = doc.tracks?.map((track): Track => {
      const [from, to] = [track.from && refOf(track.from), track.to && refOf(track.to)];
      return { id: `t${String(nextId++)}`, ...(from && to ? { from, to } : {}), points: track.points.map((at) => ({ x: at.x + dx, y: at.y + dy })), width: track.width };
    });
    // A PCB's joints are its parts' legs (part.pin): the copied parts' legs.
    const joints =
      doc.kind === 'pcb' && doc.joints
        ? doc.joints.flatMap((key) => {
            const [part, pin] = key.split('.');
            const now = renamed.get(part);
            return now === undefined ? [] : [`${now}.${pin}`];
          })
        : doc.joints;
    const copy: CircuitBoardDoc = { ...doc, id, label: freeLabel(layout, doc.kind), x: doc.x + dx, y: doc.y + dy, ...(tracks ? { tracks } : {}), ...(joints ? { joints } : {}) };
    layout = { ...layout, boards: [...layout.boards, copy] };
  }
  const copied = new Set(renamed.values());
  const parts = board.parts.map((part) => {
    const on = part.onBoard === undefined || !copied.has(part.id) ? undefined : boardIds.get(part.onBoard);
    return on === undefined ? part : { ...part, onBoard: on };
  });
  return { board: { ...board, parts, layout, nextId }, ids: [...boardIds.values()] };
}

/** Turns a circuit board some quarter turns clockwise (as many as `turns`, any number), with what's on it. */
export function turnCircuitBoard(board: Board, id: string, turns: number): Board {
  let next = board;
  for (let n = 0; n < (((turns % 4) + 4) % 4); n++) next = rotateCircuitBoards(next, [id]);
  return next;
}

/** Raises circuit boards by `mm` (lowers them, if negative), none below the table nor above the most a part may be. */
export function raiseCircuitBoards(board: Board, ids: readonly string[], mm: number): Board {
  const layout = layoutOf(board);
  if (mm === 0 || !layout.boards.some((doc) => ids.includes(doc.id))) return board;
  const boards = layout.boards.map((doc) => {
    if (!ids.includes(doc.id)) return doc;
    const raised = cleanRaised((doc.raised ?? 0) + mm);
    // Back on the table, it has no height to keep.
    return { ...doc, raised: raised === 0 ? undefined : raised };
  });
  return { ...board, layout: { ...layout, boards } };
}

/** Cuts a stripboard's strip at a hole (drills its copper away), or joins it again if it's cut there. */
export function toggleCut(board: Board, id: string, hole: string): Board {
  const layout = layoutOf(board);
  const doc = layout.boards.find((one) => one.id === id);
  if (doc?.kind !== 'stripboard') return board;
  const cuts = doc.cuts ?? [];
  const next = cuts.includes(hole) ? cuts.filter((one) => one !== hole) : [...cuts, hole];
  return { ...board, layout: { ...layout, boards: layout.boards.map((one) => (one.id === id ? { ...one, cuts: next } : one)) } };
}

/**
 * Takes circuit boards off the table. The parts on them stay where they were, off any board, on the grid; the wires
 * that ended in their holes go.
 */
export function removeCircuitBoards(board: Board, ids: readonly string[]): Board {
  const layout = layoutOf(board);
  if (!layout.boards.some((doc) => ids.includes(doc.id))) return board;
  const holes = board.parts.filter((part) => part.kind === 'hole' && part.onBoard !== undefined && ids.includes(part.onBoard)).map((part) => part.id);
  const unwired = removeItems(board, holes, []);
  const parts = unwired.parts.map((part): PlacedPart => {
    if (part.onBoard === undefined || !ids.includes(part.onBoard)) return part;
    return { ...offBoard(part), x: snap(part.x), y: snap(part.y) };
  });
  return { ...unwired, parts, layout: { ...layout, boards: layout.boards.filter((doc) => !ids.includes(doc.id)) } };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const KINDS: readonly string[] = BOARD_KINDS.map((info) => info.kind);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Reads a saved Layout back: what can't be read is left out, never guessed at. A board is fitted to its kind again. */
export function readLayout(value: unknown): LayoutDoc | undefined {
  if (!isObject(value) || !Array.isArray(value.boards)) return undefined;
  const boards: CircuitBoardDoc[] = [];
  for (const raw of value.boards) {
    if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.label !== 'string') continue;
    if (typeof raw.kind !== 'string' || !KINDS.includes(raw.kind)) continue;
    if (!finite(raw.x) || !finite(raw.y) || !finite(raw.width) || !finite(raw.height) || raw.width <= 0 || raw.height <= 0) continue;
    if (boards.some((doc) => doc.id === raw.id)) continue;
    const kind = raw.kind as BoardKind;
    const cuts = kind === 'stripboard' && Array.isArray(raw.cuts) ? raw.cuts.filter((one): one is string => typeof one === 'string') : [];
    const tracks = kind === 'pcb' && Array.isArray(raw.tracks) ? raw.tracks.map(readTrack).filter((one): one is Track => one !== undefined) : [];
    const strips: Placed['strips'] = kind === 'stripboard' && (raw.strips === 'rows' || raw.strips === 'columns') ? raw.strips : undefined;
    const raised = finite(raw.raised) ? cleanRaised(raw.raised) : 0;
    const fitted: Placed = { kind, ...fitBoard(kind, { x: raw.x, y: raw.y, width: raw.width, height: raw.height }), ...(strips ? { strips } : {}) };
    // Its solder: joints at its own holes (kept even if there are none: a board soldered nowhere yet, not one from
    // before the iron, which keeps no list and is soldered everywhere), bridges only between two neighbours of them.
    const solders = kind === 'stripboard' || kind === 'perfboard';
    const holes = solders ? new Set(holesOn(fitted).map((hole) => hole.id)) : new Set<string>();
    // A PCB's are its parts' legs ("p12.a"): those whose parts are gone are left in, and simply join nothing.
    const leg = (one: unknown): one is string => typeof one === 'string' && /^[^.|]+\.[^.|]+$/.test(one);
    const joints = Array.isArray(raw.joints)
      ? solders
        ? [...new Set(raw.joints.filter((one): one is string => typeof one === 'string' && holes.has(one)))]
        : kind === 'pcb'
          ? [...new Set(raw.joints.filter(leg))]
          : undefined
      : undefined;
    const bridges =
      solders && Array.isArray(raw.bridges)
        ? [
            ...new Set(
              raw.bridges.filter((one): one is string => {
                const ends = typeof one === 'string' ? one.split('|') : [];
                if (ends.length !== 2) return false;
                const [a, b] = ends;
                return holes.has(a) && holes.has(b) && a < b && neighbours(a, b);
              }),
            ),
          ]
        : [];
    boards.push({
      id: raw.id,
      label: raw.label,
      ...fitted,
      ...(cuts.length > 0 ? { cuts } : {}),
      ...(tracks.length > 0 ? { tracks } : {}),
      ...(joints ? { joints } : {}),
      ...(bridges.length > 0 ? { bridges } : {}),
      ...(raised > 0 ? { raised } : {}),
    });
  }
  return { boards };
}

const readRef = (value: unknown): PinRef | undefined =>
  isObject(value) && typeof value.part === 'string' && typeof value.pin === 'string' ? { part: value.part, pin: value.pin } : undefined;

/** A saved track, or undefined if it can't be read. (A track to a part that's gone is dropped where it's used.) */
function readTrack(value: unknown): Track | undefined {
  if (!isObject(value) || typeof value.id !== 'string' || !finite(value.width) || value.width <= 0 || !Array.isArray(value.points)) return undefined;
  const from = readRef(value.from);
  const to = readRef(value.to);
  const points = value.points.filter((p): p is Point => isObject(p) && finite(p.x) && finite(p.y)).map((p) => ({ x: p.x, y: p.y }));
  if (points.length < 2) return undefined;
  return { id: value.id, ...(from && to ? { from, to } : {}), points, width: value.width };
}
