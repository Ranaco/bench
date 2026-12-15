/**
 * Checks: the classic mistakes building on a circuit board, spotted as they're made, said in plain words, each with
 * the parts it's about (clicked, they're picked). From the mistakes beginners make most on breadboards (Booth et al.,
 * CHI 2016; the Makeability Lab's and Adafruit's guides): a part with its legs in one strip does nothing; two legs in
 * one strip are joined; a battery whose ends meet through a strip is shorted; a leg not soldered is loose. And one of
 * Bench's own: a wire's end alone in a perfboard's hole touches nothing (what a breadboard has taught you to do, there,
 * does nothing).
 */
import { holeUnderPoint } from './holes';
import { netsOf, type Board, type PinRef, type PlacedPart, type Rotation } from '../builder/board';
import { CATALOG, pinAt, rotate } from '../builder/catalog';
import { footprintOfPart, type Footprint } from './footprints';
import { MM_PER_UNIT } from '../three/board/scale';
import { PITCH } from './breadboard';
import { holesOn, stripText } from './boards';
import { electricalNets, occupantsOf, touchesOf } from './copper';
import { layoutOf } from './doc';
import { holeUnder, legsOutOfHoles } from './mount';
import { danglingEnds, padsOf } from './islands';
import { isSoldered, takesSolder } from './solder';
import { plugsIn, takesPlug } from '../kinds/usb/plug';

export interface BoardCheck {
  /** Stable, for a list. */
  readonly id: string;
  /** The parts it's about. */
  readonly parts: readonly string[];
  readonly title: string;
  /** What's wrong, and what to do, in a sentence or two. */
  readonly detail: string;
}

const pinName = (kind: Board['parts'][number]['kind'], pin: string) => CATALOG[kind].pins.find((one) => one.id === pin)?.name ?? pin;

/** Every check that finds something on the board. */
/** How far inside a part's body a hole has to be to count as under it, mm. */
const UNDER_BY = 1;

/** Whether the hole a wire's end is in (`end`, its hole part) is well under `part`'s body. */
function underBody(footprint: Footprint, part: PlacedPart, end: PlacedPart): boolean {
  const offset = { x: (end.x - part.x) * MM_PER_UNIT, y: (end.y - part.y) * MM_PER_UNIT };
  // Back into the part's own frame, as its footprint lies unturned.
  const at = rotate(offset, ((360 - part.rotation) % 360) as Rotation);
  const body = footprint.body;
  const middle = body.at ?? { x: 0, y: 0 };
  const dx = at.x - middle.x;
  const dy = at.y - middle.y;
  if (body.type === 'circle') return Math.hypot(dx, dy) <= body.diameter / 2 - UNDER_BY;
  return Math.abs(dx) <= body.width / 2 - UNDER_BY && Math.abs(dy) <= body.height / 2 - UNDER_BY;
}

export function boardChecks(board: Board): BoardCheck[] {
  const checks: BoardCheck[] = [];

  // A USB-C socket with two plugs in it: one plugs in from its Inspector only into a free socket, but cables wired so
  // by hand (or a board saved before) can have two. A socket takes one.
  for (const socket of board.parts) {
    if (!takesPlug(socket.kind)) continue;
    const plugs = plugsIn(board, socket.id);
    if (plugs.length < 2) continue;
    const labels = plugs.map((id) => board.parts.find((one) => one.id === id)?.label ?? id);
    checks.push({
      id: `plugs:${socket.id}`,
      parts: [socket.id, ...plugs],
      title: `${socket.label} has ${plugs.length === 2 ? 'two' : String(plugs.length)} plugs in it`,
      detail: `A socket takes one plug (${labels.join(' and ')} are ${plugs.length === 2 ? 'both' : 'all'} in it). Click one and Unplug it in its Inspector.`,
    });
  }

  const boards = new Map(layoutOf(board).boards.map((doc) => [doc.id, doc]));
  if (boards.size === 0) return checks;

  // A part on a board with a leg that isn't in a hole (over the channel, or off the edge): that leg is joined to nothing.
  for (const part of board.parts) {
    const out = legsOutOfHoles(board, part);
    if (out.length === 0) continue;
    const names = out.map((pin) => pinName(part.kind, pin));
    checks.push({
      id: `out:${part.id}`,
      parts: [part.id],
      title: `${part.label}'s ${names.join(' and ')} ${out.length === 1 ? "isn't" : "aren't"} in a hole`,
      detail: `It's over the board's channel or past its edge, so it isn't joined to anything. Move ${part.label} a hole along (the arrow keys), or turn it.`,
    });
  }

  // Two things in one hole (a leg and a wire's end, or two legs): a hole takes one.
  for (const doc of boards.values()) {
    if (doc.kind === 'pcb') continue;
    const inHole = new Map<string, string[]>();
    for (const part of board.parts) {
      if (part.onBoard !== doc.id) continue;
      const ids = part.kind === 'hole' ? [String(part.props.hole)] : CATALOG[part.kind].pins.flatMap((pin) => {
        const at = pinAt(part, pin.id);
        const hole = holeUnderPoint(doc, at);
        return hole ? [hole.id] : [];
      });
      for (const id of ids) inHole.set(id, [...(inHole.get(id) ?? []), part.id]);
    }
    const names = new Map(holesOn(doc).map((one) => [one.id, one.name]));
    for (const [hole, parts] of inHole) {
      if (parts.length < 2) continue;
      const labels = parts.map((id) => board.parts.find((one) => one.id === id)).filter((one) => one !== undefined && one.kind !== 'hole').map((one) => one?.label);
      if (doc.kind === 'perfboard') {
        // On a perfboard, a wire's end in a leg's hole is soldered to the leg's pad: that's how a wire joins it. Two
        // legs in one hole are joined too, by the solder, but a hole is made for one lead.
        if (labels.length < 2) continue;
        checks.push({
          id: `crowded:${doc.id}:${hole}`,
          parts: parts.filter((id) => board.parts.find((one) => one.id === id)?.kind !== 'hole'),
          title: `${doc.label} ${names.get(hole) ?? hole} has two legs in it`,
          detail: `A hole is made for one lead (${labels.join(' and ')} are both in it). Put one in a hole of its own and wire the two legs together.`,
        });
        continue;
      }
      checks.push({
        id: `crowded:${doc.id}:${hole}`,
        parts: parts.filter((id) => board.parts.find((one) => one.id === id)?.kind !== 'hole'),
        title: `${doc.label} ${hole.toUpperCase()} has two things in it`,
        detail: `A hole takes one leg or one wire's end${labels.length > 0 ? ` (${labels.join(', ')} ${labels.length === 1 ? 'is' : 'are'} in it)` : ''}. Move one to another hole in the same strip: they're joined anyway.`,
      });
    }
  }

  // A wire's end in a breadboard's hole under a part's body: the part is in the way, and a wire only goes in from the
  // top. Only well inside the body counts, so a hole beside an LED's rim, or a resistor's, is still free, and one of the
  // part's own legs isn't covered by it. (On perfboard and stripboard a wire can be soldered on underneath.)
  for (const doc of boards.values()) {
    if (doc.kind !== 'breadboard') continue;
    const ends = board.parts.filter((one) => one.kind === 'hole' && one.onBoard === doc.id);
    if (ends.length === 0) continue;
    for (const part of board.parts) {
      if (part.kind === 'hole' || part.onBoard !== doc.id) continue;
      const footprint = footprintOfPart(part);
      if (!footprint) continue;
      const legs = CATALOG[part.kind].pins.map((pin) => pinAt(part, pin.id));
      const onLeg = (end: PlacedPart) => legs.some((leg) => Math.hypot(leg.x - end.x, leg.y - end.y) * MM_PER_UNIT < PITCH / 2);
      const covered = ends.filter((end) => underBody(footprint, part, end) && !onLeg(end));
      if (covered.length === 0) continue;
      const holes = covered.map((end) => String(end.props.hole));
      checks.push({
        id: `covered:${part.id}`,
        parts: [part.id, ...covered.map((end) => end.id)],
        title: `${holes.length === 1 ? 'A wire goes' : 'Wires go'} into ${holes.join(', ')}, under ${part.label}`,
        detail: `${part.label} covers ${holes.length === 1 ? 'that hole' : 'those holes'}: on a real board the wire can’t go in. Move the wire’s end to a hole in the same strip that’s clear of ${part.label}, or move ${part.label}.`,
      });
    }
  }

  // A part's legs, two or more in one strip.
  for (const part of board.parts) {
    const doc = part.onBoard === undefined ? undefined : boards.get(part.onBoard);
    if (!doc || part.kind === 'hole') continue;
    const pins = CATALOG[part.kind].pins;
    if (pins.length < 2) continue;
    const byStrip = new Map<string, { pins: string[]; hole: NonNullable<ReturnType<typeof holeUnder>> }>();
    for (const pin of pins) {
      const at = pinAt(part, pin.id);
      const hole = holeUnderPoint(doc, at);
      if (!hole) continue;
      const entry = byStrip.get(hole.strip) ?? { pins: [], hole };
      entry.pins.push(pin.id);
      byStrip.set(hole.strip, entry);
    }
    for (const [strip, { pins: shared, hole }] of byStrip) {
      if (shared.length < 2) continue;
      const where = stripText(doc, hole).split(':')[0];
      if (shared.length === pins.length) {
        checks.push({
          id: `bypassed:${part.id}`,
          parts: [part.id],
          title: `${part.label} is bypassed`,
          detail: `All its legs are in one strip (${where}), so they're joined: current goes round it, not through it. Move a leg to another strip, or turn it.`,
        });
      } else {
        const names = shared.map((pin) => pinName(part.kind, pin));
        checks.push({
          id: `joined:${part.id}:${strip}`,
          parts: [part.id],
          title: `${part.label}'s ${names.join(' and ')} are joined`,
          detail: `They're in one strip (${where}). Move one into another, unless they're meant to be joined.`,
        });
      }
    }
  }

  // On a stripboard or perfboard, a leg or a wire's end through a hole not yet soldered: loose, joined to nothing.
  for (const doc of boards.values()) {
    if (!takesSolder(doc)) continue;
    const holes = new Map(holesOn(doc).map((hole) => [hole.id, hole]));
    const loose = new Map<string, string[]>();
    if (doc.kind === 'pcb') {
      // A PCB's legs, each to its own pad.
      for (const pad of padsOf(board, doc)) if (!pad.soldered) loose.set(pad.ref.part, [...(loose.get(pad.ref.part) ?? []), pad.ref.pin]);
    } else {
      for (const occupants of occupantsOf(board, doc, { loose: true }).values()) {
        for (const one of occupants) if (!isSoldered(doc, one.hole.id)) loose.set(one.ref.part, [...(loose.get(one.ref.part) ?? []), one.hole.id]);
      }
    }
    for (const [id, at] of loose) {
      const part = board.parts.find((one) => one.id === id);
      if (!part) continue;
      const how = 'Pick up the soldering iron (J) and click';
      if (part.kind === 'hole') {
        const wire = board.wires.find((one) => one.a.part === id || one.b.part === id);
        checks.push({
          id: `unsoldered:${id}`,
          parts: [],
          title: `${wire?.label ?? 'A wire'}'s end on ${doc.label} isn't soldered`,
          detail: `It's through a hole (${holes.get(at[0])?.name ?? at[0]}) but loose, so it's joined to nothing yet. ${how} it.`,
        });
        continue;
      }
      const legs = CATALOG[part.kind].pins.length;
      checks.push({
        id: `unsoldered:${id}`,
        parts: [id],
        title: at.length >= legs ? `${part.label} isn't soldered` : `${part.label} has ${at.length === 1 ? 'a leg' : `${String(at.length)} legs`} not soldered`,
        detail:
          doc.kind === 'pcb'
            ? `${at.length === 1 ? 'Its leg is' : 'Its legs are'} on ${doc.label}'s pads but not soldered to them, so ${at.length === 1 ? 'it joins' : 'they join'} nothing yet, not the copper nor a wire drawn to ${at.length === 1 ? 'it' : 'them'}. ${how} each one's pad.`
            : `${at.length === 1 ? 'Its leg is' : 'Its legs are'} through ${doc.label}'s holes but loose, so ${at.length === 1 ? 'it' : 'they'} join nothing yet, not even a wire drawn to ${at.length === 1 ? 'it' : 'them'}. ${how} each one's hole.`,
      });
    }
  }

  // A wire's end alone in a perfboard's hole: every hole is on its own there, so it touches nothing (on a breadboard
  // the same end would be joined to its column). In a leg's hole, it's soldered to the leg's pad: joined. (One not yet
  // soldered is said to be just above.)
  for (const doc of boards.values()) {
    if (doc.kind !== 'perfboard') continue;
    const holes = new Map(holesOn(doc).map((hole) => [hole.id, hole]));
    const pads = occupantsOf(board, doc);
    for (const end of board.parts) {
      if (end.onBoard !== doc.id || end.kind !== 'hole') continue;
      const hole = String(end.props.hole);
      if (!isSoldered(doc, hole) || (pads.get(holes.get(hole)?.strip ?? hole)?.length ?? 0) > 1) continue;
      const wire = board.wires.find((one) => one.a.part === end.id || one.b.part === end.id);
      checks.push({
        id: `alone:${end.id}`,
        parts: [],
        title: `${wire?.label ?? 'A wire'}'s end on ${doc.label} joins nothing`,
        detail: `On a perfboard every hole is on its own, so a wire's end alone in one (${holes.get(hole)?.name ?? hole}) touches nothing else. Put it in the hole of the leg it's for, or click the leg itself.`,
      });
    }
  }

  // A PCB's copper touching where it shouldn't: a track over another part's pad, two tracks across each other.
  for (const doc of boards.values()) {
    if (doc.kind !== 'pcb') continue;
    for (const touch of touchesOf(board, doc)) {
      if (touch.pad) {
        const part = board.parts.find((one) => one.id === touch.pad?.part);
        if (!part) continue;
        checks.push({
          id: `touch:${touch.track}:${touch.pad.part}.${touch.pad.pin}`,
          parts: [part.id],
          title: `A track runs over ${part.label}'s ${pinName(part.kind, touch.pad.pin)}`,
          detail: `Copper that touches is joined: that pad's now part of the track's connection (a short, unless it's meant). Draw the track round it.`,
        });
      } else {
        checks.push({
          id: `cross:${touch.track}:${touch.other ?? ''}`,
          parts: [],
          title: `Two tracks cross on ${doc.label}`,
          detail: 'Where tracks cross they’re joined, on one side of a board. Draw one round the other.',
        });
      }
    }
  }

  // A PCB track's end on nothing: short of a pad, and on no other track. Its copper joins nothing there.
  for (const doc of boards.values()) {
    if (doc.kind !== 'pcb') continue;
    const count = danglingEnds(doc.tracks ?? [], padsOf(board, doc)).length;
    if (count === 0) continue;
    checks.push({
      id: `dangling:${doc.id}`,
      parts: [],
      title: count === 1 ? `A track's end on ${doc.label} touches nothing` : `${String(count)} track ends on ${doc.label} touch nothing`,
      detail: `A track joins only what its copper touches, so an end that stops short of a pad joins nothing (each is ringed in red). Draw on from it to the pad: start a track on the end and finish it on the leg. Still drawing? That's fine: a part put there joins it.`,
    });
  }

  // A battery shorted: its ends joined with nothing in between, through a board's copper or by wires.
  const withCopper = electricalNets(board);
  const wiresOnly = netsOf(board);
  for (const part of board.parts) {
    if (part.kind !== 'battery') continue;
    const plus: PinRef = { part: part.id, pin: 'plus' };
    const minus: PinRef = { part: part.id, pin: 'minus' };
    if (withCopper(plus) !== withCopper(minus)) continue;
    const short = 'a short circuit, which drains it fast and heats the wires';
    if (wiresOnly(plus) !== wiresOnly(minus)) {
      checks.push({
        id: `shorted:${part.id}`,
        parts: [part.id],
        title: `${part.label} is shorted`,
        detail: `Its + and − meet through a circuit board’s strip: ${short}. Move one of its wires to another strip.`,
      });
      continue;
    }
    // By wires: the ones that, taken away, would leave its + and − apart; of those, the ones that join its own wires
    // together rather than are them (a wire from + to − rail, not the battery's wires into the rails), if any.
    const apart = board.wires.filter((wire) => {
      if (wiresOnly(wire.a) !== wiresOnly(plus)) return false;
      const without = electricalNets({ ...board, wires: board.wires.filter((one) => one.id !== wire.id) });
      return without(plus) !== without(minus);
    });
    const between = apart.filter((wire) => wire.a.part !== part.id && wire.b.part !== part.id);
    const which = (between.length > 0 ? between : apart).map((wire) => wire.label);
    checks.push({
      id: `shorted:${part.id}`,
      parts: [part.id],
      title: `${part.label} is shorted`,
      detail:
        which.length > 0
          ? `${which.join(' and ')} ${which.length === 1 ? 'joins' : 'join'} its + straight to its −, with nothing in between: ${short}. Take ${which.length === 1 ? 'it' : 'one of them'} away.`
          : `Its + and − are joined by wires with nothing in between: ${short}. Take one of them away.`,
    });
  }
  return checks;
}
