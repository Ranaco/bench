/**
 * What Claude's hand does for each command, worked out from the board before and after it (board points, drawing
 * units; hand.ts turns them into the page's pixels and moves the hand): where it goes, what it presses, carries or
 * draws, and the caption it shows meanwhile. Pure, so it's tested without a page.
 */
import { pinAt } from '../../builder/catalog';
import { CATALOG } from '../../builder/catalog';
import type { Board, PlacedPart } from '../../builder/board';
import type { Point } from '../../geometry';
import { cablePath, cablesOf } from '../../kinds/usb/cable';
import { holesOn } from '../../layout/boards';
import { layoutOf } from '../../layout/doc';
import { UNITS_PER_MM } from '../../three/board/scale';
import { findLanding, namedParts } from '../address';
import type { BoardCommand } from '../commands';

/** One beat of the hand: go somewhere, maybe carrying something, maybe drawing a line from where it pressed. */
export type Beat =
  | { readonly kind: 'go'; readonly to: Point; readonly carry?: string }
  /** Goes to something on the page (a tile in the Parts window), if it's there to be seen. */
  | { readonly kind: 'reach'; readonly selector: string }
  | { readonly kind: 'press' }
  | { readonly kind: 'release' }
  /** Drags from where it is to `to`, a glowing line behind it (a wire, a track's next piece), or a box (a board). */
  | { readonly kind: 'draw'; readonly to: Point; readonly box?: boolean }
  /** A quick touch where it is (a dab of solder, a click). */
  | { readonly kind: 'tap' };

export interface Choreo {
  readonly caption: string;
  readonly beats: readonly Beat[];
}

const mm = (p: Point): Point => ({ x: p.x * UNITS_PER_MM, y: p.y * UNITS_PER_MM });
const partIn = (board: Board, id: string) => board.parts.find((one) => one.id === id);
const at = (part: PlacedPart): Point => ({ x: part.x, y: part.y });

/** The new part a change made. */
function added(before: Board, after: Board): PlacedPart | undefined {
  return after.parts.find((part) => !before.parts.some((one) => one.id === part.id) && part.kind !== 'hole' && part.kind !== 'junction');
}

/** A part's settings, short: "330 Ω" for a resistor, its kind's name otherwise. */
function short(part: PlacedPart): string {
  const name = CATALOG[part.kind].tile ?? CATALOG[part.kind].name;
  const ohms = part.props.ohms;
  return typeof ohms === 'number' ? `${part.label} · ${String(ohms)} Ω` : `${part.label} · ${name}`;
}

/** Where a landing (`R1.a`, `BB1.e15`) is. */
function landingAt(board: Board, text: string): Point | undefined {
  try {
    const landing = findLanding(board, text);
    if ('hole' in landing) return landing.hole.at;
    if ('pin' in landing) {
      const part = partIn(board, landing.pin.part);
      return part && pinAt(part, landing.pin.pin);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** A part by label on a board. */
const labelled = (board: Board, label: string) => namedParts(board).find((one) => one.label.toLowerCase() === label.toLowerCase());

/** What the hand does for `command`, going from `before` to `after`. */
export function choreograph(command: BoardCommand, before: Board, after: Board): Choreo {
  switch (command.op) {
    case 'add': {
      const part = added(before, after);
      if (!part) return { caption: 'Adding a part', beats: [] };
      return {
        caption: `Adding ${CATALOG[part.kind].name.toLowerCase()} ${part.label}`,
        beats: [{ kind: 'reach', selector: `[data-kind="${part.kind}"]` }, { kind: 'press' }, { kind: 'go', to: at(part), carry: short(part) }, { kind: 'release' }],
      };
    }
    case 'move': {
      const was = labelled(before, command.what);
      const now = was && partIn(after, was.id);
      if (!was || !now) return { caption: `Moving ${command.what}`, beats: [] };
      return { caption: `Moving ${was.label}`, beats: [{ kind: 'go', to: at(was) }, { kind: 'press' }, { kind: 'go', to: at(now), carry: short(was) }, { kind: 'release' }] };
    }
    case 'turn':
    case 'set':
    case 'name':
    case 'flip':
    case 'unplug': {
      const part = labelled(before, command.what);
      const doc = layoutOf(before).boards.find((one) => one.label.toLowerCase() === command.what.toLowerCase());
      const where = part ? at(part) : doc ? mm({ x: doc.x + doc.width / 2, y: doc.y + doc.height / 2 }) : undefined;
      const verb = { turn: 'Turning', set: 'Setting', name: 'Naming', flip: part?.kind === 'motor' ? 'Flipping' : 'Sliding', unplug: 'Unplugging' }[command.op];
      return { caption: `${verb} ${command.what}`, beats: where ? [{ kind: 'go', to: where }, { kind: 'tap' }] : [] };
    }
    case 'delete': {
      const beats: Beat[] = [];
      for (const name of command.what) {
        const part = labelled(before, name);
        const doc = layoutOf(before).boards.find((one) => one.label.toLowerCase() === name.toLowerCase());
        const where = part ? at(part) : doc ? mm({ x: doc.x + doc.width / 2, y: doc.y + doc.height / 2 }) : undefined;
        if (where) beats.push({ kind: 'go', to: where }, { kind: 'tap' });
      }
      return { caption: `Taking away ${command.what.join(', ')}`, beats };
    }
    case 'wire': {
      const from = landingAt(before, command.from);
      const to = landingAt(before, command.to);
      if (!from || !to) return { caption: `Wiring ${command.from} to ${command.to}`, beats: [] };
      return { caption: `Wiring ${command.from.replace('.', ' ')} to ${command.to.replace('.', ' ')}`, beats: [{ kind: 'go', to: from }, { kind: 'press' }, { kind: 'draw', to }, { kind: 'release' }] };
    }
    case 'board': {
      const a = mm(command.at);
      const b = mm({ x: command.at.x + command.size.width, y: command.at.y + command.size.height });
      return {
        caption: `Drawing a ${command.kind}, ${String(command.size.width)} × ${String(command.size.height)} mm`,
        beats: [{ kind: 'reach', selector: `[data-board-kind="${command.kind.toLowerCase()}"]` }, { kind: 'tap' }, { kind: 'go', to: a }, { kind: 'press' }, { kind: 'draw', to: b, box: true }, { kind: 'release' }],
      };
    }
    case 'solder': {
      const doc = layoutOf(after).boards.find((one) => one.label.toLowerCase() === command.board.toLowerCase());
      const was = doc && layoutOf(before).boards.find((one) => one.id === doc.id);
      if (!doc) return { caption: `Soldering on ${command.board}`, beats: [] };
      const fresh = (doc.joints ?? []).filter((joint) => !(was?.joints ?? []).includes(joint));
      const holes = new Map(holesOn(doc).map((hole) => [hole.id, mm(hole.at)]));
      const spots = fresh.flatMap((joint) => {
        const hole = holes.get(joint);
        if (hole) return [hole];
        const [partId, pin] = joint.split('.');
        const part = partIn(after, partId);
        return part && pin ? [pinAt(part, pin)] : [];
      });
      const shown = spots.slice(0, 8);
      const more = spots.length - shown.length;
      return {
        caption: `Soldering ${String(spots.length)} joint${spots.length === 1 ? '' : 's'} on ${doc.label}${more > 0 ? ` (${String(more)} more after these)` : ''}`,
        beats: shown.flatMap((spot): Beat[] => [{ kind: 'go', to: spot }, { kind: 'tap' }]),
      };
    }
    case 'cut': {
      const doc = layoutOf(before).boards.find((one) => one.label.toLowerCase() === command.board.toLowerCase());
      const hole = doc && holesOn(doc).find((one) => one.id.toLowerCase() === command.hole.toLowerCase());
      return { caption: `Cutting ${command.board}'s strip at ${command.hole}`, beats: hole ? [{ kind: 'go', to: mm(hole.at) }, { kind: 'tap' }] : [] };
    }
    case 'track': {
      const doc = layoutOf(after).boards.find((one) => one.label.toLowerCase() === command.pcb.toLowerCase());
      const was = doc && layoutOf(before).boards.find((one) => one.id === doc.id);
      const track = doc?.tracks?.find((one) => !(was?.tracks ?? []).some((old) => old.id === one.id));
      if (!track) return { caption: `Drawing a track on ${command.pcb}`, beats: [] };
      const [first, ...rest] = track.points.map(mm);
      return { caption: `Drawing a track from ${command.from} to ${command.to}`, beats: [{ kind: 'go', to: first }, { kind: 'press' }, ...rest.map((to): Beat => ({ kind: 'draw', to })), { kind: 'release' }] };
    }
    case 'plug': {
      const owner = labelled(before, command.what);
      const cable = owner && cablesOf(after).find((one) => one.owner === owner.id);
      if (!owner || !cable?.to) return { caption: `Plugging ${command.what} into ${command.into}`, beats: [] };
      // From where its plug is now (lying by it, or in another socket), to just out of the mouth, then in.
      const lying = cablesOf(before).find((one) => one.owner === owner.id);
      const from = lying ? cablePath(lying).plug.at : cable.from.at;
      const mouth = cable.to.at;
      const outside = { x: mouth.x + cable.to.out.x * 30, y: mouth.y + cable.to.out.y * 30 };
      return {
        caption: `Plugging ${owner.label} into ${command.into}${command.flipped ? ', turned over' : ''}`,
        beats: [{ kind: 'go', to: from }, { kind: 'press' }, { kind: 'go', to: outside, carry: 'USB-C plug' }, { kind: 'go', to: mouth, carry: 'USB-C plug' }, { kind: 'release' }],
      };
    }
  }
}
