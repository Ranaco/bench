import { addWire, removeWire, type Board, type PartKind, type PinRef, type WireDoc } from '../../builder/board';

/**
 * A power bank's cable plugged into a USB-C socket: its three wires (VBUS, GND, CC) each to one of the socket's pins.
 * A USB-C plug goes in either way up. Put in one way its CC pin meets the socket's CC1; turned over, CC2. (Its VBUS and
 * GND pins touch both of the socket's: a bare socket's two of each are joined through the plug, engine parts/usb-c.ts;
 * a breakout's are joined on its own board, and brought out to one pin each.)
 */
export interface Plugged {
  /** The socket's id: a bare socket's, or a breakout's. */
  readonly socket: string;
  /** Put in the other way up: its CC on the socket's CC2. */
  readonly flipped: boolean;
}

const BANK_PINS = ['vbus', 'gnd', 'cc'] as const;

type Way = Readonly<Record<(typeof BANK_PINS)[number], string>>;

/** The kinds of part a power bank's cable plugs into, and which of their pins each of its pins meets, either way up. */
const SOCKETS: Partial<Record<PartKind, { readonly upright: Way; readonly flipped: Way }>> = {
  usbc: { upright: { vbus: 'vbus', gnd: 'gnd', cc: 'cc1' }, flipped: { vbus: 'vbus2', gnd: 'gnd2', cc: 'cc2' } },
  usbcbreakout: { upright: { vbus: 'vbus', gnd: 'gnd', cc: 'cc1' }, flipped: { vbus: 'vbus', gnd: 'gnd', cc: 'cc2' } },
};

/** Whether a kind of part has a USB-C socket a power bank's cable plugs into. */
export const takesPlug = (kind: PartKind) => SOCKETS[kind] !== undefined;

/** The kinds with a USB-C plug on a cable (VBUS, GND and CC pins, as the power bank's): what plugs into a socket. */
const PLUGS: readonly PartKind[] = ['powerbank', 'usbcplug'];

/** Whether a kind of part has a USB-C plug on a cable, to plug into a socket. */
export const hasPlug = (kind: PartKind) => PLUGS.includes(kind);

/** The wires from a power bank's pins to a USB-C socket's: what its cable is. */
function cableOf(board: Board, bank: string) {
  const sockets = new Set(board.parts.filter((p) => takesPlug(p.kind)).map((p) => p.id));
  return board.wires.flatMap((wire) => {
    const ends: [PinRef, PinRef][] = [
      [wire.a, wire.b],
      [wire.b, wire.a],
    ];
    const found = ends.find(([mine, theirs]) => mine.part === bank && sockets.has(theirs.part));
    return found ? [{ wire, mine: found[0], theirs: found[1] }] : [];
  });
}

/** The socket a power bank's plugged into, and which way up: none, if its cable isn't wired to one. */
export function pluggedInto(board: Board, bank: string): Plugged | undefined {
  const cable = cableOf(board, bank);
  const cc = cable.find((end) => end.mine.pin === 'cc');
  if (!cc) return undefined;
  return { socket: cc.theirs.part, flipped: cc.theirs.pin === 'cc2' };
}

/** The plugs in a socket: one or none, as a socket takes one (more only if wired so by hand: layout/checks.ts says). */
export const plugsIn = (board: Board, socket: string): string[] =>
  board.parts.filter((part) => hasPlug(part.kind) && pluggedInto(board, part.id)?.socket === socket).map((part) => part.id);

/** The plug in a socket other than `plug`, if any: while it's there, `plug` can't go in. */
export const pluggedBy = (board: Board, socket: string, plug: string): string | undefined => plugsIn(board, socket).find((id) => id !== plug);

/** Takes a power bank's plug out of whatever socket it's in. */
export function unplug(board: Board, bank: string): Board {
  return cableOf(board, bank).reduce((next, { wire }) => removeWire(next, wire.id), board);
}

/**
 * Plugs a power bank into a USB-C socket (or a breakout's), one way up or the other: out of any it was in first. A
 * socket takes one plug, so with another's in it, nothing changes: that one comes out first.
 */
export function plugIn(board: Board, bank: string, socket: string, flipped: boolean): Board {
  const kind = board.parts.find((p) => p.id === socket)?.kind;
  const pins = kind && SOCKETS[kind];
  if (!pins || pluggedBy(board, socket, bank) !== undefined) return board;
  const way = flipped ? pins.flipped : pins.upright;
  return BANK_PINS.reduce((next, pin) => addWire(next, { part: bank, pin }, { part: socket, pin: way[pin] }), unplug(board, bank));
}

/** Whether a wire is one of a power bank's cable's: from one of its pins to a USB-C socket's, its plug in the socket. */
export function isCable(board: Pick<Board, 'parts'>, wire: Pick<WireDoc, 'a' | 'b'>): boolean {
  const kindOf = (pin: PinRef) => board.parts.find((p) => p.id === pin.part)?.kind;
  const [a, b] = [kindOf(wire.a), kindOf(wire.b)];
  return a !== undefined && b !== undefined && ((hasPlug(a) && takesPlug(b)) || (hasPlug(b) && takesPlug(a)));
}
