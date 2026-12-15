import type { Point } from '../geometry';
import { KINDS } from '../kinds/models';
import type { Props } from '../kinds/kind';
import { footprintBox, footprintOfPart, type Footprint } from '../layout/footprints';
import { UNITS_PER_MM } from '../three/board/scale';
import type { PartKind, PlacedPart, Rotation } from './board';

export type { KindModel as KindDef, PinDef } from '../kinds/kind';

/** Board spacing: every pin sits on this grid, so wires always meet pins exactly. */
export const GRID = 20;

/** Every kind of part, by its kind: its pins, size and settings, and how it's built (see kinds/). */
export const CATALOG = KINDS;

export const PALETTE: readonly PartKind[] = ['battery', 'powerbank', 'usbcplug', 'usbcbreakout', 'usbc', 'resistor', 'led', 'switch', 'button', 'knob', 'joystick', 'capacitor', 'transistor', 'diode', 'motor', 'driver', 'servo', 'axle', 'esp32', 'ground'];

/** Rotates a point about the origin by a multiple of 90°. */
export function rotate(p: Point, rotation: Rotation): Point {
  switch (rotation) {
    case 0:
      return p;
    case 90:
      return { x: -p.y, y: p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: p.y, y: -p.x };
  }
}

/** A part's footprint, worked out once for each of its settings (they never change in place) and its legs' bend. */
const footprints = new WeakMap<Props, Map<string, Footprint | undefined>>();
function footprintFor(part: PlacedPart): Footprint | undefined {
  let byKind = footprints.get(part.props);
  if (!byKind) {
    byKind = new Map();
    footprints.set(part.props, byKind);
  }
  const key = `${part.kind}|${String(part.span ?? '')}`;
  if (!byKind.has(key)) byKind.set(key, footprintOfPart(part));
  return byKind.get(key);
}

/** A part on a circuit board: its footprint, drawn as itself. Undefined for a part off any board. */
export const mountedFootprint = (part: PlacedPart): Footprint | undefined => (part.onBoard === undefined ? undefined : footprintFor(part));

/**
 * The box round a part as it's drawn, unturned, about its middle: its symbol's, or on a board, its footprint's (true
 * size, in board units).
 */
export function boxOf(part: PlacedPart): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const footprint = mountedFootprint(part);
  if (!footprint) return CATALOG[part.kind].box;
  const box = footprintBox(footprint);
  return { x: box.x * UNITS_PER_MM, y: box.y * UNITS_PER_MM, width: box.width * UNITS_PER_MM, height: box.height * UNITS_PER_MM };
}

/** Where a pin of a placed part sits on the board: on its symbol, or on a board, where its leg is. */
export function pinAt(part: PlacedPart, pinId: string): Point {
  const leg = mountedFootprint(part)?.pins[pinId];
  if (leg) {
    const r = rotate({ x: leg.x * UNITS_PER_MM, y: leg.y * UNITS_PER_MM }, part.rotation);
    return { x: part.x + r.x, y: part.y + r.y };
  }
  const pin = CATALOG[part.kind].pins.find((p) => p.id === pinId);
  if (!pin) return { x: part.x, y: part.y };
  const r = rotate(pin, part.rotation);
  return { x: part.x + r.x, y: part.y + r.y };
}

export const snap = (value: number) => Math.round(value / GRID) * GRID;
