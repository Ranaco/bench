/**
 * A command that changes the board, done: the board before, the board after, what to say about it and what it touched
 * (to light up). Pure: the same functions the board's own buttons and drags use (builder/edits.ts and the rest), so
 * what Claude does is exactly what a person could have done, and one undo takes it back.
 */
import { connect, namePart, setProp, turnPartTo, type Board, type PartKind, type PlacedPart } from '../builder/board';
import { CATALOG, pinAt, rotate, snap } from '../builder/catalog';
import { placePart, placePartInto, removeAll, turnAll } from '../builder/edits';
import { freeSpot } from '../builder/route';
import type { Point } from '../geometry';
import { isFlipped, motorModelFor } from '../kinds/motor/model';
import { hasPlug, pluggedBy, plugIn, takesPlug, unplug } from '../kinds/usb/plug';
import type { Props } from '../kinds/kind';
import type { BoardKind } from '../layout/boards';
import { addCircuitBoard, addTrack, isOver, layoutOf, toggleCut, trackPath, type CircuitBoardDoc } from '../layout/doc';
import { footprintOfPart } from '../layout/footprints';
import { holeLanding, holeUnderPoint } from '../layout/holes';
import { padKey } from '../layout/islands';
import { placeWhere, settleParts } from '../layout/mount';
import { isSoldered, solderAll, takesSolder, toggleJoint } from '../layout/solder';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { boardKindOf, findBoard, findHole, findLanding, findPart, findPin, findTrack, findWire, kindOf, namedParts, pinOf, Refusal } from './address';
import type { BoardCommand, Settings } from './commands';
import { whereIs } from './read';

/** What the board allows here: a lesson's parts, and the kinds of circuit board it has (often none). */
export interface ApplyContext {
  readonly parts: readonly PartKind[];
  readonly boards: readonly BoardKind[];
}

export type Applied =
  | {
      readonly board: Board;
      /** What happened, in a sentence. */
      readonly says: string;
      /** Ids of what it made or changed: parts, wires, circuit boards, tracks. */
      readonly touched: readonly string[];
    }
  | { readonly error: string };

const toUnits = (p: Point): Point => ({ x: p.x * UNITS_PER_MM, y: p.y * UNITS_PER_MM });
const toMm = (p: Point): Point => ({ x: p.x * MM_PER_UNIT, y: p.y * MM_PER_UNIT });

/** Settings as a part keeps them: only the ones its kind has, numbers as numbers. */
function settingsFor(kind: PartKind, settings: Settings, keep: Props = CATALOG[kind].defaults): Props {
  const known = Object.keys({ ...CATALOG[kind].defaults, ...keep });
  for (const key of Object.keys(settings)) {
    if (!known.includes(key)) throw new Refusal(`A ${CATALOG[kind].name} has no setting ${key}. Its settings: ${known.join(', ') || 'none'}.`);
  }
  return { ...keep, ...settings };
}

/** The ids new on `after` that weren't on `before`: what a change made. */
function made(before: Board, after: Board): string[] {
  const had = new Set([...before.parts.map((p) => p.id), ...before.wires.map((w) => w.id), ...layoutOf(before).boards.flatMap((d) => [d.id, ...(d.tracks ?? []).map((t) => t.id)])]);
  const now = [...after.parts.map((p) => p.id), ...after.wires.map((w) => w.id), ...layoutOf(after).boards.flatMap((d) => [d.id, ...(d.tracks ?? []).map((t) => t.id)])];
  return now.filter((id) => !had.has(id));
}

/** A part put somewhere, its middle where its `pin` leg (or its middle) goes into the hole named. */
function moveInto(board: Board, part: PlacedPart, into: { readonly board: string; readonly hole: string; readonly pin?: string }): Board {
  const doc = findBoard(board, into.board);
  const landing = holeLanding(board, doc.id, findHole(doc, into.hole));
  if (!landing) throw new Refusal(`${doc.label} has no hole ${into.hole}.`);
  const footprint = footprintOfPart(part);
  if (!footprint) throw new Refusal(`${part.label} doesn't go into a board: wire it to one instead.`);
  let centre = landing.at;
  if (into.pin !== undefined) {
    const leg = footprint.pins[pinOf(part, into.pin)] as Point | undefined;
    if (!leg) throw new Refusal(`${part.label} has no leg ${into.pin}.`);
    const offset = rotate({ x: leg.x * UNITS_PER_MM, y: leg.y * UNITS_PER_MM }, part.rotation);
    centre = { x: landing.at.x - offset.x, y: landing.at.y - offset.y };
  }
  const moved = { ...board, parts: board.parts.map((one) => (one.id === part.id ? { ...one, x: centre.x, y: centre.y } : one)) };
  return placeWhere(moved, part.id, centre);
}

/** The holes (or, on a PCB, the pads) a part's legs are in on one board: what soldering it means. */
function jointsOf(board: Board, doc: CircuitBoardDoc, part: PlacedPart): string[] {
  if (part.onBoard !== doc.id) throw new Refusal(`${part.label} isn't on ${doc.label}.`);
  return CATALOG[part.kind].pins.flatMap((pin) => {
    if (doc.kind === 'pcb') return [padKey({ part: part.id, pin: pin.id })];
    const hole = holeUnderPoint(doc, pinAt(part, pin.id));
    return hole ? [hole.id] : [];
  });
}

/** Where a track starts or ends: a pin's pad (`R1.a`), or a point on the board (`40,20`, mm). */
function trackEnd(board: Board, text: string, doc: CircuitBoardDoc): Point {
  const asPoint = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(text);
  if (asPoint) return { x: Number(asPoint[1]), y: Number(asPoint[2]) };
  const ref = findPin(board, text);
  const part = board.parts.find((one) => one.id === ref.part);
  if (!part) throw new Refusal(`There's no ${text}.`);
  // Copper joins only a pad on the board: a part off it is drawn as its symbol, and a track to that symbol's pin would
  // end on nothing.
  if (part.onBoard !== doc.id) {
    throw new Refusal(`${part.label} isn't on ${doc.label}, so a track can't reach its pins: it's ${whereIs(board, part)}. Put it on ${doc.label} first (move ${part.label} to X,Y with every pad over the board), then draw the track.`);
  }
  return toMm(pinAt(part, ref.pin));
}

/**
 * Refuses a part put over a PCB that didn't go onto it (some of its pads would be off the board's edge): it would be
 * left lying on the table, as a symbol, looking as if it were on the board.
 */
function mustLandOnPcb(board: Board, part: PlacedPart | undefined, at: Point | undefined): void {
  if (!part || !at || !footprintOfPart(part)) return;
  const pcb = [...layoutOf(board).boards].reverse().find((doc) => doc.kind === 'pcb' && isOver(doc, at));
  if (!pcb || part.onBoard === pcb.id) return;
  throw new Refusal(
    `${CATALOG[part.kind].name} doesn't fit on ${pcb.label} at (${String(at.x)}, ${String(at.y)}): every one of its pads has to be over the board, and some would be off its edge. Put it further onto ${pcb.label} (its pads, not its body, need the board under them).`,
  );
}

/** Does one command to the board. Errors say what's wrong in plain words, and change nothing. */
export function apply(board: Board, command: BoardCommand, ctx: ApplyContext): Applied {
  try {
    const result = run(board, command, ctx);
    if (result.board === board) return { error: result.unchanged ?? 'That changed nothing.' };
    return { board: result.board, says: result.says, touched: result.touched ?? made(board, result.board) };
  } catch (error) {
    if (error instanceof Refusal) return { error: error.message };
    throw error;
  }
}

interface Ran {
  readonly board: Board;
  readonly says: string;
  readonly touched?: readonly string[];
  /** Why nothing changed, when nothing did. */
  readonly unchanged?: string;
}

function run(board: Board, command: BoardCommand, ctx: ApplyContext): Ran {
  switch (command.op) {
    case 'add': {
      const kind = kindOf(command.kind);
      if (!ctx.parts.includes(kind)) throw new Refusal(`A ${CATALOG[kind].name} isn't among the parts here. Parts here: ${ctx.parts.join(', ')}.`);
      const props = settingsFor(kind, command.settings);
      const turn = (command.turn ?? 0) as 0 | 90 | 180 | 270;
      let placed: { board: Board; id: string } | undefined;
      if (command.into) {
        const doc = findBoard(board, command.into.board);
        placed = placePartInto(board, kind, { board: doc.id, hole: findHole(doc, command.into.hole), pin: command.into.pin }, turn, props);
        if (!placed) throw new Refusal(`A ${CATALOG[kind].name} doesn't go into ${doc.label}${command.into.pin === undefined ? '' : ` by a pin called ${command.into.pin}`}.`);
      } else {
        const at = command.at ? toUnits(command.at) : freeSpot(board, kind, { x: 0, y: 0 });
        const put = placePart(board, kind, at, props);
        placed = turn === 0 ? put : { board: settleParts(turnPartTo(put.board, put.id, turn), [put.id]), id: put.id };
      }
      const part = placed.board.parts.find((one) => one.id === placed.id);
      mustLandOnPcb(placed.board, part, command.at);
      return { board: placed.board, says: part ? `Added ${part.label} (${CATALOG[kind].name}), ${whereIs(placed.board, part)}.` : 'Added it.', touched: [placed.id] };
    }
    case 'move': {
      const part = findPart(board, command.what);
      const next = command.into ? moveInto(board, part, command.into) : command.to ? placeAt(board, part, toUnits(command.to)) : board;
      const moved = next.parts.find((one) => one.id === part.id);
      mustLandOnPcb(next, moved, command.to);
      return { board: next, says: moved ? `Moved ${part.label}: ${whereIs(next, moved)}.` : 'Moved it.', touched: [part.id], unchanged: `${part.label} is there already.` };
    }
    case 'turn': {
      const doc = layoutOf(board).boards.find((one) => one.label.toLowerCase() === command.what.toLowerCase());
      if (doc) return { board: turnAll(board, [], [doc.id]), says: `Turned ${doc.label} a quarter.`, touched: [doc.id] };
      const part = findPart(board, command.what);
      const next = command.to === undefined ? turnAll(board, [part.id], []) : settleParts(turnPartTo(board, part.id, command.to as 0 | 90 | 180 | 270), [part.id]);
      const turned = next.parts.find((one) => one.id === part.id);
      return { board: next, says: `Turned ${part.label} to ${String(turned?.rotation ?? 0)}°.`, touched: [part.id], unchanged: `${part.label} faces that way already.` };
    }
    case 'delete': {
      const picked: { parts: string[]; wires: string[]; boards: string[] } = { parts: [], wires: [], boards: [] };
      const names: string[] = [];
      for (const name of command.what) {
        const track = findTrack(board, name);
        const wire = findWire(board, name);
        const doc = layoutOf(board).boards.find((one) => one.label.toLowerCase() === name.toLowerCase());
        if (track) picked.boards.push(track.id);
        else if (wire) picked.wires.push(wire.id);
        else if (doc) picked.boards.push(doc.id);
        else picked.parts.push(findPart(board, name).id);
        names.push(name);
      }
      return { board: removeAll(board, picked), says: `Took away ${names.join(', ')}.`, touched: [] };
    }
    case 'set': {
      const part = findPart(board, command.what);
      const props = settingsFor(part.kind, command.settings, part.props);
      let next = board;
      for (const [key, value] of Object.entries(props)) if (part.props[key] !== value) next = setProp(next, part.id, key, value);
      const text = Object.entries(command.settings).map(([key, value]) => `${key} ${String(value)}`).join(', ');
      return { board: next, says: `Set ${part.label}: ${text}.`, touched: [part.id], unchanged: `${part.label} is set that way already.` };
    }
    case 'name': {
      const part = findPart(board, command.what);
      return { board: namePart(board, part.id, command.name), says: `Named ${part.label} “${command.name}”.`, touched: [part.id], unchanged: `${part.label} has that name already.` };
    }
    case 'flip': {
      const part = findPart(board, command.what);
      // A TT motor: upside down, or back upright.
      if (part.kind === 'motor' && motorModelFor(part.props).id === 'tt') {
        const mount = isFlipped(part.props) ? 'upright' : 'flipped';
        return { board: setProp(board, part.id, 'mount', mount), says: mount === 'flipped' ? `Flipped ${part.label} upside down.` : `Turned ${part.label} back upright.`, touched: [part.id] };
      }
      if (part.kind === 'motor') throw new Refusal(`${part.label} is a ${motorModelFor(part.props).label}: only a TT gear motor is flipped, for a car.`);
      if (part.kind !== 'switch') throw new Refusal(`${part.label} isn't a switch or a TT motor.`);
      const side = part.props.side === 'b' ? 'a' : 'b';
      return { board: setProp(board, part.id, 'side', side), says: `Slid ${part.label} to side ${side.toUpperCase()}.`, touched: [part.id] };
    }
    case 'wire': {
      const from = findLanding(board, command.from);
      const to = findLanding(board, command.to);
      const next = connect(board, from, to).board;
      return { board: next, says: `Wired ${command.from} to ${command.to}.`, unchanged: `${command.from} and ${command.to} can't be wired: they may be the same place.` };
    }
    case 'board': {
      const kind = boardKindOf(command.kind);
      if (ctx.boards.length === 0) throw new Refusal('Circuit boards aren’t part of this lesson.');
      if (!ctx.boards.includes(kind)) throw new Refusal(`A ${kind} isn’t part of this lesson: it has ${ctx.boards.join(', ')}.`);
      const added = addCircuitBoard(board, kind, { x: command.at.x, y: command.at.y, width: command.size.width, height: command.size.height });
      const doc = layoutOf(added.board).boards.find((one) => one.id === added.id);
      return { board: added.board, says: doc ? `Drew ${doc.label}, a ${kind} ${doc.width.toFixed(1)} × ${doc.height.toFixed(1)} mm, its corner at (${doc.x.toFixed(1)}, ${doc.y.toFixed(1)}).` : 'Drew it.', touched: [added.id] };
    }
    case 'solder': {
      const doc = findBoard(board, command.board);
      if (!takesSolder(doc)) throw new Refusal(`${doc.label} is a ${doc.kind}: it takes no solder.`);
      if (command.what === 'all') return { board: solderAll(board, [doc.id]), says: `Soldered everything on ${doc.label}.`, touched: [doc.id], unchanged: `Everything on ${doc.label} is soldered already.` };
      // Each name a part (all its legs) or a hole.
      const joints = command.what.flatMap((name) => {
        const part = namedParts(board).find((one) => one.label.toLowerCase() === name.toLowerCase());
        return part ? jointsOf(board, doc, part) : [findHole(doc, name)];
      });
      let next = board;
      let fresh = 0;
      for (const joint of joints) {
        if (isSoldered(layoutOf(next).boards.find((one) => one.id === doc.id) ?? doc, joint)) continue;
        next = toggleJoint(next, doc.id, joint);
        fresh += 1;
      }
      // What it soldered just now: a joint soldered already is left as it is, and not counted.
      return { board: next, says: `Soldered ${String(fresh)} joint${fresh === 1 ? '' : 's'} on ${doc.label}.`, touched: [doc.id], unchanged: 'Those are soldered already.' };
    }
    case 'cut': {
      const doc = findBoard(board, command.board);
      if (doc.kind !== 'stripboard') throw new Refusal(`${doc.label} is a ${doc.kind}: only a stripboard's strips are cut.`);
      return { board: toggleCut(board, doc.id, findHole(doc, command.hole)), says: `Cut ${doc.label}'s strip at ${command.hole}.`, touched: [doc.id] };
    }
    case 'track': {
      const doc = findBoard(board, command.pcb);
      if (doc.kind !== 'pcb') throw new Refusal(`${doc.label} is a ${doc.kind}: tracks are drawn on a PCB.`);
      const stops = [trackEnd(board, command.from, doc), ...command.via, trackEnd(board, command.to, doc)];
      const points: Point[] = [stops[0]];
      for (let i = 1; i < stops.length; i++) points.push(...trackPath(stops[i - 1], stops[i]).slice(1));
      const added = addTrack(board, doc.id, { points, width: command.width ?? 0.5 });
      return { board: added.board, says: `Drew a ${String(command.width ?? 0.5)} mm track on ${doc.label} from ${command.from} to ${command.to}.`, touched: [added.id] };
    }
    case 'plug': {
      const owner = findPart(board, command.what);
      const socket = findPart(board, command.into);
      if (!hasPlug(owner.kind)) throw new Refusal(`${owner.label} has no USB-C plug.`);
      if (!takesPlug(socket.kind)) throw new Refusal(`${socket.label} has no USB-C socket.`);
      const other = board.parts.find((p) => p.id === pluggedBy(board, socket.id, owner.id));
      if (other) throw new Refusal(`${socket.label} has ${other.label} in it already, and a socket takes one plug. Unplug ${other.label} first.`);
      return {
        board: plugIn(board, owner.id, socket.id, command.flipped),
        says: `Plugged ${owner.label} into ${socket.label}${command.flipped ? ', turned over (its CC on CC2)' : ' (its CC on CC1)'}.`,
        touched: [owner.id, socket.id],
        unchanged: `${owner.label} is plugged into ${socket.label} that way already.`,
      };
    }
    case 'unplug': {
      const owner = findPart(board, command.what);
      return { board: unplug(board, owner.id), says: `Unplugged ${owner.label}.`, touched: [owner.id], unchanged: `${owner.label} isn't plugged in.` };
    }
  }
}

/** A part put with its middle at a board point: into a board's holes if it's over one, else on the grid. */
function placeAt(board: Board, part: PlacedPart, at: Point): Board {
  const moved = { ...board, parts: board.parts.map((one) => (one.id === part.id ? { ...one, x: snap(at.x), y: snap(at.y), onBoard: undefined, span: undefined } : one)) };
  return footprintOfPart(part) ? placeWhere(moved, part.id, at) : moved;
}
