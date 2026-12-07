/**
 * Keeps a live circuit in step with the board. Every pin has its own node for as long as its part is on the board,
 * and every drawn wire is a real jumper wire between two pins, so each wire carries its own current.
 *
 * Edits are applied as differences: parts that stay keep their state, so a burnt LED stays burnt when you add an
 * unrelated wire, and a hot resistor stays hot while you move things around.
 */
import { Contact, JUMPER, Wire, type Circuit, type Code, type Node, type Part } from '@bench/engine';
import type { Board, PlacedPart, WireDoc } from '../builder/board';
import { copperOf, isPin, looseWires, type CopperStrip } from '../layout/copper';
import type { KindModel } from '../kinds/kind';
import { KINDS } from '../kinds/models';

/** A part on the board, in the circuit. */
export interface LivePart {
  readonly doc: PlacedPart;
  readonly kind: KindModel;
  readonly nodes: Readonly<Record<string, Node>>;
  part: Part;
  /** The code it was built from. */
  code: Code;
  /** Its kind's record of what's happened to it over time; starts afresh when it's swapped for a new one. */
  memo: unknown;
}

/** Whether two versions of a wire join the same two pins, with the same length: the same wire to the circuit. */
const sameEnds = (a: WireDoc, b: WireDoc) =>
  a.a.part === b.a.part && a.a.pin === b.a.pin && a.b.part === b.b.part && a.b.pin === b.b.pin && a.metres === b.metres;

export interface LiveWire {
  readonly doc: WireDoc;
  readonly wire: Wire;
}

/** Which code a part on the board is built from. */
export type CodeFor = (doc: PlacedPart) => Code;

function sameProps(a: PlacedPart['props'], b: PlacedPart['props']): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A circuit board's strip in the circuit: its contacts, and the node of its metal (a breadboard's), if it has one. */
interface LiveStrip {
  readonly contacts: readonly Part[];
  /** Its own nodes: the strip's metal (a breadboard's), or the places in a PCB's copper where its tracks meet things. */
  readonly nodes: readonly Node[];
  /** The pieces of each PCB track in it, by track id. */
  readonly tracks: ReadonlyMap<string, readonly Part[]>;
}

export class LiveBoard {
  readonly parts = new Map<string, LivePart>();
  readonly wires = new Map<string, LiveWire>();
  /** The circuit boards' strips with more than one pin in them, by what they join (CopperStrip.key). */
  private readonly strips = new Map<string, LiveStrip>();
  /** Why a part couldn't be built, at the last sync. */
  buildError: string | undefined;

  constructor(
    private readonly circuit: Circuit,
    private codeFor: CodeFor,
  ) {}

  /**
   * Builds parts from different code from now on. Every part whose code changes is rebuilt from it, fresh (a hot LED
   * starts cool, a charged capacitor empty): the old one's state belonged to the old code. Returns the ids rebuilt.
   */
  recode(codeFor: CodeFor): string[] {
    this.codeFor = codeFor;
    // Whatever went wrong building parts before is judged afresh: fixed code may build now.
    this.buildError = undefined;
    const rebuilt: string[] = [];
    for (const live of this.parts.values()) {
      const code = codeFor(live.doc);
      if (live.kind.modules.every((m) => code[m] === live.code[m])) continue;
      this.swap(live, live.doc);
      rebuilt.push(live.doc.id);
    }
    // A part whose code couldn't build before isn't in the circuit: try it again, and the wires to it.
    if (this.board) this.addMissing(this.board);
    return rebuilt;
  }

  /** The board as last synced: what recode() tries again to build. */
  private board: Board | undefined;

  /** Brings the circuit in line with `board`, keeping every part that's still there. Returns the ids taken out. */
  sync(board: Board): { readonly goneWires: readonly string[] } {
    this.board = board;
    const keepParts = new Map(board.parts.map((p) => [p.id, p]));
    const keepWires = new Map(board.wires.map((w) => [w.id, w]));
    const goneWires: string[] = [];
    const copper = copperOf(board);
    // A wire to a leg loose in its hole (on a stripboard or perfboard, not yet soldered) is on the board but not in the
    // circuit: out, as if it were gone, but not reported gone.
    const loose = looseWires(board);

    // A strip that's changed (a lead in or out of it) goes first: before the pins it joined can go, and their nodes
    // be given to something else.
    const keepStrips = new Set(copper.map((strip) => strip.key));
    for (const [key, live] of this.strips) {
      if (keepStrips.has(key)) continue;
      for (const contact of live.contacts) this.circuit.remove(contact);
      for (const node of live.nodes) this.circuit.release(node);
      this.strips.delete(key);
    }

    // Out first, so freed nodes can be reused by whatever comes in. A wire whose ends have moved (switched over at a
    // part's ends, say) comes out too, to go back in between its new ones; it's still there, so it isn't gone.
    for (const [id, live] of this.wires) {
      const now = keepWires.get(id);
      if (now && sameEnds(now, live.doc) && !loose.has(id)) {
        if (now !== live.doc) this.wires.set(id, { ...live, doc: now });
        continue;
      }
      this.circuit.remove(live.wire);
      this.wires.delete(id);
      if (!now) goneWires.push(id);
    }
    for (const [id, live] of this.parts) {
      if (keepParts.has(id)) continue;
      this.circuit.remove(live.part);
      for (const node of Object.values(live.nodes)) this.circuit.release(node);
      this.parts.delete(id);
    }

    this.buildError = undefined;
    for (const doc of board.parts) {
      const live = this.parts.get(doc.id);
      if (!live) continue;
      if (!sameProps(live.doc.props, doc.props)) {
        // A different value is a different part from the kit: fresh and cool.
        this.swap(live, doc);
      } else if (live.doc !== doc) {
        this.parts.set(doc.id, { ...live, doc }); // moved or turned: nothing electrical changed
      }
    }
    this.addMissing(board, copper, loose);
    return { goneWires };
  }

  /** Builds every part, wire and circuit board strip on `board` that isn't in the circuit yet (but no loose wire). */
  private addMissing(board: Board, copper: readonly CopperStrip[] = copperOf(board), loose: ReadonlySet<string> = looseWires(board)): void {
    for (const doc of board.parts) if (!this.parts.has(doc.id)) this.add(doc);
    for (const doc of board.wires) {
      if (this.wires.has(doc.id) || loose.has(doc.id)) continue;
      const a = this.parts.get(doc.a.part)?.nodes[doc.a.pin];
      const b = this.parts.get(doc.b.part)?.nodes[doc.b.pin];
      if (a === undefined || b === undefined) continue;
      const wire = new Wire(doc.label, a, b, { ...JUMPER, lengthMetres: doc.metres });
      this.wires.set(doc.id, { doc, wire: this.circuit.add(wire) });
    }
    for (const strip of copper) if (!this.strips.has(strip.key)) this.addStrip(strip);
  }

  /** A strip into the circuit: each of its pins joined to its metal (or the next pin along it) by its contact. */
  private addStrip(strip: CopperStrip): void {
    const ends = strip.links.flatMap((link) => [link.a, link.b]);
    // Every pin it joins has to be in the circuit (a part whose code couldn't build isn't): else, not yet.
    if (ends.some((end) => isPin(end) && this.parts.get(end.part)?.nodes[end.pin] === undefined)) return;
    // Its own nodes: one for a breadboard strip's metal, one for each place in a PCB's copper.
    const own = new Map<string, Node>();
    const nodeOf = (end: (typeof ends)[number]): Node | undefined => {
      if (isPin(end)) return this.parts.get(end.part)?.nodes[end.pin];
      const name = typeof end === 'string' ? end : end.node;
      let node = own.get(name);
      if (node === undefined) {
        node = this.circuit.node(`${strip.name} ${name}`);
        own.set(name, node);
      }
      return node;
    };
    const contacts: Part[] = [];
    const tracks = new Map<string, Part[]>();
    strip.links.forEach((link, i) => {
      const a = nodeOf(link.a);
      const b = nodeOf(link.b);
      if (a === undefined || b === undefined) return;
      const contact = this.circuit.add(new Contact(`${strip.name} ${String(i + 1)}`, a, b, link.ohms));
      contacts.push(contact);
      if (link.track !== undefined) tracks.set(link.track, [...(tracks.get(link.track) ?? []), contact]);
    });
    this.strips.set(strip.key, { contacts, nodes: [...own.values()], tracks });
  }

  /** The pieces of a PCB track in the circuit, if it's in it (in an island with two legs or more soldered to it). */
  trackPieces(id: string): readonly Part[] {
    for (const live of this.strips.values()) {
      const pieces = live.tracks.get(id);
      if (pieces) return pieces;
    }
    return [];
  }

  /** Every PCB track in the circuit, by id, with its pieces. */
  allTrackPieces(): ReadonlyMap<string, readonly Part[]> {
    const all = new Map<string, readonly Part[]>();
    for (const live of this.strips.values()) for (const [id, pieces] of live.tracks) all.set(id, [...(all.get(id) ?? []), ...pieces]);
    return all;
  }

  /** Swaps a part for a fresh one of the same kind and value, built from the code it runs now. */
  rebuild(id: string): void {
    const live = this.parts.get(id);
    if (live) this.swap(live, live.doc);
  }

  /** Whether any wire reaches the part. */
  isWired(id: string): boolean {
    for (const live of this.wires.values()) if (live.doc.a.part === id || live.doc.b.part === id) return true;
    return false;
  }

  private create(doc: PlacedPart, nodes: Readonly<Record<string, Node>>): { part: Part; code: Code } | undefined {
    const code = this.codeFor(doc);
    try {
      return { part: KINDS[doc.kind].create(doc.label, nodes, doc.props, code), code };
    } catch (error) {
      this.buildError = `${doc.label}: building it failed: ${message(error)}`;
      return undefined;
    }
  }

  private add(doc: PlacedPart): void {
    const kind = KINDS[doc.kind];
    const nodes = Object.fromEntries(kind.pins.map((pin) => [pin.id, this.circuit.node(`${doc.label}.${pin.id}`)]));
    const made = this.create(doc, nodes);
    if (!made) {
      for (const node of Object.values(nodes)) this.circuit.release(node);
      return;
    }
    this.parts.set(doc.id, { doc, kind, nodes, part: this.circuit.add(made.part), code: made.code, memo: kind.memo?.() });
  }

  private swap(live: LivePart, doc: PlacedPart): void {
    const fresh = this.create(doc, live.nodes);
    if (!fresh) return;
    this.circuit.replace(live.part, fresh.part);
    // A fresh one from the kit: its record starts again too.
    this.parts.set(doc.id, { doc, kind: live.kind, nodes: live.nodes, part: fresh.part, code: fresh.code, memo: live.kind.memo?.() });
  }
}
