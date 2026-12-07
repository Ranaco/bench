/**
 * What a circuit board joins, electrically: every pin in its holes (a part's leg, a wire's end), and the copper or
 * spring metal between those that share a strip.
 *
 *   A breadboard: each lead goes into a spring clip, and the clips of a strip (a column's five, a whole rail) are one
 *     piece of metal. Each lead joins the strip through its clip's contact resistance: Global Specialties' QT
 *     breadboards (sheet for the QT-59S and its family) give "less than 0.5 milliohm" at first, less than 0.4 after
 *     use; BusBoard publishes none. Bench takes 0.5 mΩ, the most that allows. The strip itself is taken as nothing.
 *   A stripboard: the holes along a strip are joined by its copper, and the resistance between two leads is the
 *     copper's between them: 1 oz copper, 34.8 µm thick (Eurocircuits' and JLCPCB's figure for 1 oz/ft²), a strip
 *     2 mm wide (drawn: makers don't print it). Solder joins a lead to its hole (SOLDER_OHMS, between two in one).
 *   A perfboard: each hole is on its own pad, joined to no other; what's in one hole (a leg, and a wire's end soldered
 *     to its pad) is joined by the solder, as two leads in one stripboard hole are.
 *   On both, only once soldered (layout/solder.ts): a lead in a hole not yet soldered is loose, joined to nothing. A
 *   solder bridge joins two neighbouring pads (or strips) as one.
 *   A PCB: its copper as it lies (layout/islands.ts): tracks drawn anywhere on it, 1 oz copper as wide as they're
 *     drawn and as long as they run, and a pad round each leg. Copper that touches is joined, as on a real board,
 *     whatever was meant: a track's end on a pad or another track, a track run over a pad, two tracks across each
 *     other. How much current a track can carry is IPC-2221's: see trackLimit.
 */
import { holeUnderPoint } from './holes';
import { conductorOhms, COPPER } from '@bench/engine';
import { netsOf, type Board, type PinRef } from '../builder/board';
import { CATALOG, pinAt } from '../builder/catalog';
import { holesOn, type TableHole } from './boards';
import { layoutOf, trackLength, type CircuitBoardDoc, type Track } from './doc';
import { islandsOf, padsOf, PAD_DIAMETER, touchingOn } from './islands';
import { isSoldered, takesSolder } from './solder';
import { isCable } from '../kinds/usb/plug';

export { PAD_DIAMETER };

/** One lead's contact with a breadboard strip, Ω. */
export const BREADBOARD_CONTACT_OHMS = 0.5e-3;
/** A stripboard strip's copper: 1 oz, and its width (drawn). */
const STRIP_COPPER_M = 34.8e-6;
const STRIP_WIDTH_M = 2e-3;
/**
 * Two leads in one hole, joined by the solder between them, Ω: 63/37 tin-lead solder is 0.145 µΩ·m (ALPHA's Sn63Pb37
 * Plus sheet; Qualitek's Sn63, 14.5 µΩ·cm), through a joint Bench takes as 1 mm long and 1 mm² across (its estimate:
 * no sheet gives a joint's shape), so about 0.15 mΩ. Nothing next to a part, as a breadboard's contacts are nothing.
 * [ours: it was a millionth of an ohm, "nothing, but not zero for the solver". On the user's board (three circuits,
 * one an LED's leg and a resistor's soldered on a perfboard's pad, on two AA cells) that left the equations so
 * lopsided that the quick and plain ways of solving them parted by a tenth of a volt; at this, they agree. A board
 * built to show it alone didn't.]
 */
const SOLDER_RESISTIVITY = 0.145e-6;
const SOLDER_OHMS = (SOLDER_RESISTIVITY * 1e-3) / 1e-6;

/**
 * A strip's other end: the strip's own metal (a breadboard's), a place in it (a PCB's copper, where its tracks meet
 * something: layout/islands.ts), or a pin.
 */
export type CopperEnd = PinRef | 'strip' | { readonly node: string };

/** Whether a strip's end is a pin. */
export const isPin = (end: CopperEnd): end is PinRef => typeof end !== 'string' && 'part' in end;

export interface CopperLink {
  readonly a: CopperEnd;
  readonly b: CopperEnd;
  readonly ohms: number;
  /** The PCB track it's a piece of, if it is: a track's current is what runs through its pieces. */
  readonly track?: string;
}

/** An end of a strip's join, in a key. */
const endKey = (end: CopperEnd) => (typeof end === 'string' ? end : isPin(end) ? refKey(end) : `@${end.node}`);

/** A strip with more than one pin in it: what joins them. */
export interface CopperStrip {
  /** Its board and strip, its pins and its resistances, in one string: anything about it changes, so does this. */
  readonly key: string;
  /** In words: "BB1 column 12 (A–E)". */
  readonly name: string;
  readonly links: readonly CopperLink[];
}

/** A pin in a hole. */
export interface Occupant {
  readonly ref: PinRef;
  readonly hole: TableHole;
}

const refKey = (ref: PinRef) => `${ref.part}.${ref.pin}`;

/**
 * Every pin in a board's holes that's joined to its copper, by the strip its hole is on (a solder bridge's two strips
 * or pads are one: layout/boards.ts). One in a hole not yet soldered is loose (layout/solder.ts), and left out, unless
 * `loose` asks for those too.
 */
export function occupantsOf(board: Board, doc: CircuitBoardDoc, { loose = false } = {}): Map<string, Occupant[]> {
  const byStrip = new Map<string, Occupant[]>();
  const holes = new Map(holesOn(doc).map((hole) => [hole.id, hole]));
  for (const part of board.parts) {
    if (part.onBoard !== doc.id) continue;
    const found: Occupant[] = [];
    if (part.kind === 'hole') {
      const hole = holes.get(String(part.props.hole));
      if (hole) found.push({ ref: { part: part.id, pin: 'pin' }, hole });
    } else {
      for (const pin of CATALOG[part.kind].pins) {
        const at = pinAt(part, pin.id);
        const under = holeUnderPoint(doc, at);
        const hole = under && holes.get(under.id);
        if (hole) found.push({ ref: { part: part.id, pin: pin.id }, hole });
      }
    }
    for (const one of found) {
      if (!loose && !isSoldered(doc, one.hole.id)) continue;
      const list = byStrip.get(one.hole.strip) ?? [];
      list.push(one);
      byStrip.set(one.hole.strip, list);
    }
  }
  return byStrip;
}

/** The strip in words. */
function stripName(doc: CircuitBoardDoc, strip: string): string {
  return `${doc.label} ${strip}`;
}

/** What every circuit board joins: one entry a strip with more than one pin in it (or a PCB track, or a short). */
export function copperOf(board: Board): CopperStrip[] {
  const strips: CopperStrip[] = [];
  for (const doc of layoutOf(board).boards) {
    if (doc.kind === 'pcb') {
      strips.push(...pcbCopper(board, doc));
      continue;
    }
    // A perfboard's "strip" is a hole's own pad (layout/boards.ts holesOn): what's soldered on it is all one.
    for (const [strip, occupants] of occupantsOf(board, doc)) {
      if (occupants.length < 2) continue;
      const links: CopperLink[] =
        doc.kind === 'breadboard'
          ? occupants.map((one) => ({ a: one.ref, b: 'strip' as const, ohms: BREADBOARD_CONTACT_OHMS }))
          : chain(occupants);
      const key = `${doc.id}:${strip}|${links.map((link) => `${endKey(link.a)}-${endKey(link.b)}@${link.ohms.toPrecision(6)}`).join(',')}`;
      strips.push({ key, name: stripName(doc, strip), links });
    }
  }
  return strips;
}

/** A stripboard strip's pins, in order along it, each joined to the next by the copper between them. */
function chain(occupants: readonly Occupant[]): CopperLink[] {
  const along = [...occupants].sort((a, b) => a.hole.at.x - b.hole.at.x || a.hole.at.y - b.hole.at.y);
  const links: CopperLink[] = [];
  for (let i = 1; i < along.length; i++) {
    const metres = Math.hypot(along[i].hole.at.x - along[i - 1].hole.at.x, along[i].hole.at.y - along[i - 1].hole.at.y) / 1000;
    const ohms = metres > 0 ? conductorOhms(COPPER, metres, STRIP_WIDTH_M * STRIP_COPPER_M, 20) : SOLDER_OHMS;
    links.push({ a: along[i - 1].ref, b: along[i].ref, ohms });
  }
  return links;
}

/**
 * Which net each pin is on, wires and circuit boards both: the board's own nets (netsOf) joined wherever a board's
 * copper joins two pins.
 */
export function joinedByCopper(board: Board): (readonly [PinRef, PinRef])[] {
  const pairs: (readonly [PinRef, PinRef])[] = [];
  for (const strip of copperOf(board)) {
    const pins = strip.links.flatMap((link) => [link.a, link.b]).filter(isPin);
    for (let i = 1; i < pins.length; i++) pairs.push([pins[0], pins[i]]);
  }
  return pairs;
}

/**
 * The pins (`part.pin`) in holes not yet soldered, on boards that take solder: loose, joined to nothing, not even a
 * wire drawn straight to one.
 */
export function looseEnds(board: Board): Set<string> {
  const loose = new Set<string>();
  for (const doc of layoutOf(board).boards) {
    if (!takesSolder(doc) || doc.joints === undefined) continue;
    // On a PCB, each leg not soldered to its pad.
    if (doc.kind === 'pcb') {
      for (const pad of padsOf(board, doc)) if (!pad.soldered) loose.add(refKey(pad.ref));
      continue;
    }
    for (const occupants of occupantsOf(board, doc, { loose: true }).values()) {
      for (const one of occupants) if (!isSoldered(doc, one.hole.id)) loose.add(refKey(one.ref));
    }
  }
  return loose;
}

/**
 * The wires with an end on a loose pin: in the board, but not in the circuit until it's soldered. A power bank's cable
 * isn't one: its plug touches the socket's contacts, soldered to the board or not (kinds/usb/plug.ts).
 */
export function looseWires(board: Board): Set<string> {
  const loose = looseEnds(board);
  if (loose.size === 0) return new Set();
  return new Set(board.wires.filter((wire) => (loose.has(refKey(wire.a)) || loose.has(refKey(wire.b))) && !isCable(board, wire)).map((wire) => wire.id));
}

/** Which net each pin is on, joined by wires (but not those to a loose pin) and by circuit boards' copper both. */
export function electricalNets(board: Board): (ref: PinRef) => string {
  const loose = looseWires(board);
  const wired = loose.size === 0 ? board : { ...board, wires: board.wires.filter((wire) => !loose.has(wire.id)) };
  return netsOf(wired, joinedByCopper(board));
}

/** A track's resistance, Ω: its copper, 1 oz thick, as wide and long as it's drawn. */
export const trackOhms = (track: Pick<Track, 'points' | 'width'>) => conductorOhms(COPPER, trackLength(track) / 1000, (track.width / 1000) * STRIP_COPPER_M, 20);

/**
 * How much current a track can carry warming no more than 10 °C, A: IPC-2221's rule for an outer layer,
 * I = 0.048 × ΔT^0.44 × A^0.725 (A, its copper's cross-section, in square mils; 1 oz copper is 1.378 mil thick). A
 * safe estimate (the newer IPC-2152 allows more), as every calculator built on it says.
 */
export function trackLimit(width: number, rise = 10): number {
  const squareMils = (width / 0.0254) * 1.378;
  return 0.048 * rise ** 0.44 * squareMils ** 0.725;
}

/**
 * Where copper touches on a PCB that a track's drawing doesn't plainly mean: a track run over a pad (not ending on it),
 * or two tracks across each other (neither ending on the other). Copper that touches is joined all the same.
 */
export interface Touch {
  readonly track: string;
  /** The pad touched, or the other track. */
  readonly pad?: PinRef;
  readonly other?: string;
}

/** Every such touch on a PCB. */
export function touchesOf(board: Board, doc: CircuitBoardDoc): Touch[] {
  const touch = touchingOn(board, doc);
  return [
    ...touch.pads.filter((one) => !one.atEnd).map((one) => ({ track: one.track.id, pad: one.pad.ref })),
    ...touch.tracks.filter((one) => !one.atEnd).map((one) => ({ track: one.a.id, other: one.b.id })),
  ];
}

/**
 * A PCB's copper in the circuit: each island with two legs or more soldered to it, its tracks' pieces between the
 * places they meet things, and each leg to its pad.
 */
function pcbCopper(board: Board, doc: CircuitBoardDoc): CopperStrip[] {
  return islandsOf(board, doc)
    .filter((island) => island.pins.length >= 2)
    .map((island, i) => {
      const key = `${doc.id}:island|${island.links.map((link) => `${endKey(link.a)}-${endKey(link.b)}@${link.ohms.toPrecision(6)}`).join(',')}`;
      return { key, name: `${doc.label} copper ${String(i + 1)}`, links: island.links };
    });
}
