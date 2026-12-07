/**
 * Finding what a command names, as the board names it: a part by its label (or your name for it), a pin after a dot
 * (`USB1.vbus`, `D1.anode`, by id or by the name the Inspector gives it), a circuit board by its label and a hole of it
 * (`BB1.e15`), a wire by its label, a PCB's track by number (`PCB1.T2`). What isn't there is said in plain words, with
 * what is.
 */
import { isPoint, type Board, type Landing, type PartKind, type PinRef, type PlacedPart, type WireDoc } from '../builder/board';
import { CATALOG } from '../builder/catalog';
import { KINDS } from '../kinds/models';
import { BOARD_KINDS, type BoardKind } from '../layout/boards';
import { layoutOf, type CircuitBoardDoc, type Track } from '../layout/doc';
import { holeById, holeLanding } from '../layout/holes';

/** A command that can't be done as asked: what to say. */
export class Refusal extends Error {}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A name split at its first `sep`: `R1.a` is R1 and a; `R1` is R1 and nothing. */
export function splitOnce(text: string, sep: string): [string, string | undefined] {
  const at = text.indexOf(sep);
  return at < 0 ? [text, undefined] : [text.slice(0, at), text.slice(at + sep.length)];
}
const listed = (names: readonly string[], none: string) => (names.length === 0 ? none : names.join(', '));

/** The parts on the board you'd name (not wire taps or wires' ends in holes). */
export const namedParts = (board: Board) => board.parts.filter((part) => !isPoint(part.kind));

export function findPart(board: Board, name: string): PlacedPart {
  const part = namedParts(board).find((one) => same(one.label, name)) ?? namedParts(board).find((one) => one.name !== undefined && same(one.name, name));
  if (!part) throw new Refusal(`There's no ${name}. Parts here: ${listed(namedParts(board).map((one) => one.label), 'none yet')}.`);
  return part;
}

export function findBoard(board: Board, name: string): CircuitBoardDoc {
  const docs = layoutOf(board).boards;
  const doc = docs.find((one) => same(one.label, name));
  if (!doc) throw new Refusal(`There's no circuit board ${name}. Boards here: ${listed(docs.map((one) => one.label), 'none yet')}.`);
  return doc;
}

/** A part's pin by its id (`vbus`) or the start of its name (`VBUS`, `Anode`). */
export function pinOf(part: PlacedPart, name: string): string {
  const pins = CATALOG[part.kind].pins;
  const pin =
    pins.find((one) => same(one.id, name)) ??
    pins.find((one) => same(one.name, name)) ??
    pins.find((one) => same(one.name.split(/[\s(]/)[0], name));
  if (!pin) throw new Refusal(`${part.label} has no pin ${name}. Its pins: ${pins.map((one) => one.id).join(', ')}.`);
  return pin.id;
}

/** `R1.a`: a part's pin. */
export function findPin(board: Board, text: string): PinRef {
  const [partName, pinName] = splitOnce(text, '.');
  if (pinName === undefined || pinName === '') {
    const part = findPart(board, partName);
    throw new Refusal(`Which pin of ${part.label}? Its pins: ${CATALOG[part.kind].pins.map((one) => one.id).join(', ')} (as ${part.label}.${CATALOG[part.kind].pins[0]?.id ?? 'a'}).`);
  }
  const part = findPart(board, partName);
  return { part: part.id, pin: pinOf(part, pinName) };
}

/** Whether a name is a circuit board's label on this board. */
const isBoardName = (board: Board, name: string) => layoutOf(board).boards.some((doc) => same(doc.label, name));

/** Where a wire's end goes: a part's pin (`R1.a`) or a circuit board's hole (`BB1.e15`). */
export function findLanding(board: Board, text: string): Landing {
  const [first, second] = splitOnce(text, '.');
  if (second !== undefined && isBoardName(board, first)) {
    const doc = findBoard(board, first);
    const landing = holeLanding(board, doc.id, second);
    if (!landing) throw new Refusal(`${doc.label} has no hole ${second}.`);
    return { hole: landing };
  }
  return { pin: findPin(board, text) };
}

/** A hole of a circuit board, by its name on that board. */
export function findHole(doc: CircuitBoardDoc, name: string): string {
  const hole = holeById(doc, name);
  if (!hole) throw new Refusal(`${doc.label} has no hole ${name}.`);
  return hole.id;
}

export function findWire(board: Board, name: string): WireDoc | undefined {
  return board.wires.find((wire) => same(wire.label, name));
}

/** `PCB1.T2`: the second track drawn on PCB1. */
export function findTrack(board: Board, name: string): Track | undefined {
  const [boardName, number] = splitOnce(name, '.');
  const match = /^t(\d+)$/i.exec(number ?? '');
  if (!match || !isBoardName(board, boardName)) return undefined;
  const doc = findBoard(board, boardName);
  const track = doc.tracks?.[Number(match[1]) - 1];
  if (!track) throw new Refusal(`${doc.label} has ${String(doc.tracks?.length ?? 0)} tracks: there's no T${match[1]}.`);
  return track;
}

/** A track's name: its board's label and its number there. */
export function trackName(doc: CircuitBoardDoc, track: Track): string {
  return `${doc.label}.T${String((doc.tracks ?? []).indexOf(track) + 1)}`;
}

/** Every way a kind can be named: its id (`usbcbreakout`), and its name or tile with dashes (`usb-c-breakout`). */
const KIND_NAMES: ReadonlyMap<string, PartKind> = new Map(
  (Object.keys(KINDS) as PartKind[])
    .filter((kind) => KINDS[kind].group !== undefined)
    .flatMap((kind) => {
      const def = KINDS[kind];
      const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      return [kind.toLowerCase(), slug(def.name), ...(def.tile ? [slug(def.tile)] : [])].map((name) => [name, kind] as const);
    }),
);

export function kindOf(name: string): PartKind {
  const kind = KIND_NAMES.get(name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  if (!kind) throw new Refusal(`There's no part called ${name}. Kinds: ${[...new Set(KIND_NAMES.values())].join(', ')}.`);
  return kind;
}

export function boardKindOf(name: string): BoardKind {
  const kind = BOARD_KINDS.find((one) => same(one.kind, name) || same(one.name, name));
  if (!kind) throw new Refusal(`There's no circuit board called ${name}. Kinds: ${BOARD_KINDS.map((one) => one.kind).join(', ')}.`);
  return kind.kind;
}
