/**
 * A USB-C cable as it's drawn: one cable from a power bank's port (or a plug lead's end) to the socket it's plugged
 * into, its plug in the socket's mouth. Electrically it's three wires, VBUS, GND and CC, each from one of the plug's
 * pins to one of the socket's (plug.ts): those are in the circuit, and aren't drawn as wires.
 *
 * Its plug, from above, is drawn as a USB-C plug's overmold: its size, and the cable's thickness, are drawn, about a
 * common cable's (Bench found no printed figure to take them from).
 */
import type { Board, PlacedPart } from '../../builder/board';
import { pinAt, rotate } from '../../builder/catalog';
import type { Point } from '../../geometry';
import { footprintOf } from '../../layout/footprints';
import { UNITS_PER_MM } from '../../three/board/scale';
import { BOB15100 } from '../../three/usbcbreakout/bob15100';
import { BREAKOUT_BODY } from '../usbcbreakout/model';
import { USBC_BODY } from '../usbc/model';
import { hasPlug, isCable, pluggedInto } from './plug';

/** A USB-C plug's overmold and its cable, mm: all drawn. Its metal shell goes into the socket; this stays outside. */
export const PLUG = { wide: 12, thick: 6.5, long: 18, cable: 3.5 } as const;

/** Where a cable leaves something or goes into it, on the board (drawing units), and which way is out of it. */
export interface CableEnd {
  readonly at: Point;
  readonly out: Point;
}

/** A cable drawn: from its plug's owner to the socket it's in (or, out of any, its plug lying beside its owner). */
export interface CableShown {
  readonly owner: string;
  readonly socket?: string;
  readonly from: CableEnd;
  /** The socket's mouth, its plug in it; undefined while it isn't plugged in. */
  readonly to?: CableEnd;
}

const mm = (x: number, y: number): Point => ({ x: x * UNITS_PER_MM, y: y * UNITS_PER_MM });

/** A socket's mouth, its part unturned: on its symbol, or on a circuit board where its footprint has it. */
function mouthOf(part: PlacedPart): CableEnd | undefined {
  const onBoard = part.onBoard !== undefined;
  switch (part.kind) {
    case 'usbcbreakout':
      return onBoard
        ? { at: mm(0, BOB15100.headerIn.mm - BOB15100.wide.mm - BOB15100.socketOut.mm), out: { x: 0, y: -1 } }
        : { at: { x: (BREAKOUT_BODY.left + BREAKOUT_BODY.right) / 2, y: BREAKOUT_BODY.top }, out: { x: 0, y: -1 } };
    case 'usbc': {
      const body = footprintOf('usbc', {})?.body;
      const front = body?.type === 'rect' ? (body.at?.x ?? 0) + body.width / 2 : 0;
      return onBoard ? { at: mm(front, 0), out: { x: 1, y: 0 } } : { at: { x: USBC_BODY.right, y: (USBC_BODY.top + USBC_BODY.bottom) / 2 }, out: { x: 1, y: 0 } };
    }
    default:
      return undefined;
  }
}

/** A point of a part, unturned, where it is on the board. */
const placed = (part: PlacedPart, end: CableEnd): CableEnd => {
  const at = rotate(end.at, part.rotation);
  return { at: { x: part.x + at.x, y: part.y + at.y }, out: rotate(end.out, part.rotation) };
};

/** Every cable to draw: one for each plug, plugged in or not. */
export function cablesOf(board: Pick<Board, 'parts' | 'wires'>): CableShown[] {
  const byId = new Map(board.parts.map((part) => [part.id, part]));
  return board.parts.flatMap((owner) => {
    if (!hasPlug(owner.kind)) return [];
    // It leaves its owner where its CC pin is (a power bank's port, a plug lead's end), outwards.
    const from: CableEnd = { at: pinAt(owner, 'cc'), out: rotate({ x: 1, y: 0 }, owner.rotation) };
    const plugged = pluggedInto(board as Board, owner.id);
    const socket = plugged && byId.get(plugged.socket);
    const mouth = socket && mouthOf(socket);
    if (socket && mouth) return [{ owner: owner.id, socket: socket.id, from, to: placed(socket, mouth) }];
    // Out of any socket: a plug lead's plug lies just past its end. A power bank's cable is put away.
    return owner.kind === 'usbcplug' ? [{ owner: owner.id, from }] : [];
  });
}

/** The wires that are cables' (not drawn as wires: the cable is drawn instead). */
export const cableWires = (board: Pick<Board, 'parts' | 'wires'>): Set<string> => new Set(board.wires.filter((wire) => isCable(board, wire)).map((wire) => wire.id));

/**
 * A cable's path, drawing units: out of its owner, round in a gentle curve, and into the back of its plug, straight
 * in line with the mouth. With no socket, the plug lies a little way out from its owner.
 */
export function cablePath(cable: CableShown): { readonly d: string; readonly plug: { readonly at: Point; readonly out: Point } } {
  const long = PLUG.long * UNITS_PER_MM;
  const { from } = cable;
  const plugAt = cable.to ? cable.to.at : { x: from.at.x + from.out.x * (long + 30), y: from.at.y + from.out.y * (long + 30) };
  const plugOut = cable.to ? cable.to.out : { x: -from.out.x, y: -from.out.y };
  // The plug's back, where the cable goes in: a plug's length out of the mouth.
  const back = { x: plugAt.x + plugOut.x * long, y: plugAt.y + plugOut.y * long };
  const reach = Math.min(120, Math.max(20, Math.hypot(back.x - from.at.x, back.y - from.at.y) / 2));
  const c1 = { x: from.at.x + from.out.x * reach, y: from.at.y + from.out.y * reach };
  const c2 = { x: back.x + plugOut.x * reach, y: back.y + plugOut.y * reach };
  const n = (v: number) => v.toFixed(2);
  return {
    d: `M${n(from.at.x)},${n(from.at.y)} C${n(c1.x)},${n(c1.y)} ${n(c2.x)},${n(c2.y)} ${n(back.x)},${n(back.y)}`,
    plug: { at: plugAt, out: plugOut },
  };
}
