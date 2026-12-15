/**
 * Footprints: a part as it really is, seen from above, at true size: where its legs go into a board, and how big its
 * body is. Taken from the same datasheet numbers as the parts' 3D models (three/<kind>/), so a part on a board in 2D
 * and its model in 3D stand on the same holes.
 *
 * Every footprint is drawn about the middle of its legs, the way the part's symbol is about its middle, its legs the
 * way the symbol's pins go: a resistor's across, an LED's up and down. Legs that aren't 0.1 in apart on the real part
 * are bent to the nearest 0.1 in, as you'd bend them to fit a board, and say so (`bent`): a TO-92 transistor's 1.27 mm
 * legs spread to 2.54, the smallest capacitor's 3.5 mm leads to 2.54. Parts that don't go into a board (a battery, a
 * motor, a servo) have none: they're joined to one with wires.
 */
import type { Point } from '../geometry';
import type { PartKind } from '../builder/board';
import type { Props } from '../kinds/kind';
import { capacitorSpec } from '../kinds/capacitor/model';
import { LEFT_ROW, RIGHT_ROW } from '../kinds/esp32/board';
import { CARRIER_PINS, BOARD as CARRIER } from '../three/driver/pololu713';
import { BOARD as DEVKITC } from '../three/esp32/devkitc';
import { EG1218 } from '../three/switch/eg1218';
import { TL1105 } from '../three/button/tl1105';
import { CASE as TO92 } from '../three/transistor/to92';
import { BOB15100, BOB_PINS } from '../three/usbcbreakout/bob15100';
import { ADAFRUIT512, STICK_OUT, STICK_PIN_IDS } from '../three/joystick/adafruit512';
import { PITCH } from './breadboard';

/** What's drawn of a part's body from above. */
export type BodyShape =
  | { readonly type: 'rect'; readonly width: number; readonly height: number; readonly at?: Point }
  | { readonly type: 'circle'; readonly diameter: number; readonly at?: Point };

export interface Footprint {
  /** Each pin's leg, mm from the middle, lying as the part does unturned. */
  readonly pins: Readonly<Record<string, Point>>;
  readonly body: BodyShape;
  /** Legs bent to fit holes 0.1 in apart, in words, where the part's own aren't. */
  readonly bent?: string;
  /** Legs drawn that aren't pins of their own: a push button's second leg of each pair. */
  readonly extraLegs?: readonly Point[];
  /** Its pads on a PCB, mm across, where they're smaller than a through-hole part's (layout/islands.ts PAD_DIAMETER). */
  readonly pad?: number;
  /** It goes only on a PCB: its pins are pads on the board's surface, not legs a hole could take (a USB-C socket). */
  readonly pcbOnly?: boolean;
}

/**
 * A USB-C socket's six pads (GCT USB4125, KiCad's footprint), mm from the middle of their row, its mouth to the right
 * (+x): A12 and B12 its GND pins, A9 and B9 its VBUS, A5 and B5 its CC1 and CC2. Down the row, top to bottom: GND,
 * VBUS, CC2, CC1, VBUS, GND, the same either way from the middle, as a plug is either way up. Its symbol's pins are in
 * this order, and its 3D model's are these (three/usbc).
 */
export const USBC_PADS: Readonly<Record<string, Point>> = {
  gnd: { x: 0, y: -2.75 },
  vbus: { x: 0, y: -1.52 },
  cc2: { x: 0, y: -0.5 },
  cc1: { x: 0, y: 0.5 },
  vbus2: { x: 0, y: 1.52 },
  gnd2: { x: 0, y: 2.75 },
};

/** To the nearest 0.1 in. */
const onGrid = (mm: number) => Math.max(1, Math.round(mm / PITCH)) * PITCH;

/** How far apart an axial part's legs are, as it comes: four holes, as KiCad's footprints have them. */
export const LEAD_SPACING = 4 * PITCH;

/**
 * The parts whose two legs bend to fit the holes they go into, as an axial part's leads do: how near and how far
 * apart, mm. Bench's estimates: lying flat, no nearer than its body is long (Yageo CFR-25: 6.3; Vishay DO-41: at most
 * 5.2) and a millimetre for the leads to bend round; no further than 25 (a CFR-25's leads are 28 long).
 */
export const BEND: Partial<Record<PartKind, { readonly min: number; readonly max: number }>> = {
  resistor: { min: 7.3, max: 25 },
  diode: { min: 6.2, max: 25 },
};

/** A two-legged footprint with its legs `span` mm apart, along the line they're on, about the same middle. */
export function withSpan(footprint: Footprint, span: number): Footprint {
  const [[aId, a], [bId, b]] = Object.entries(footprint.pins);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1e-9) return footprint;
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  return {
    ...footprint,
    pins: {
      [aId]: { x: middle.x - (along.x * span) / 2, y: middle.y - (along.y * span) / 2 },
      [bId]: { x: middle.x + (along.x * span) / 2, y: middle.y + (along.y * span) / 2 },
    },
  };
}

/** A part's footprint on a board: its kind's, with its legs as far apart as they're bent. */
export function footprintOfPart(part: { readonly kind: PartKind; readonly props: Props; readonly span?: number }): Footprint | undefined {
  const footprint = footprintOf(part.kind, part.props);
  return footprint && part.span !== undefined && BEND[part.kind] ? withSpan(footprint, part.span) : footprint;
}

/** A row of legs along x, 0.1 in apart, about the middle: their ids in order. */
function row(ids: readonly string[], y = 0): Record<string, Point> {
  return Object.fromEntries(ids.map((id, index) => [id, { x: (index - (ids.length - 1) / 2) * PITCH, y }]));
}

/** The footprint of a part of this kind, with these settings; undefined for a part that doesn't go into a board. */
export function footprintOf(kind: PartKind, props: Props): Footprint | undefined {
  switch (kind) {
    // Yageo CFR-25: body 6.3 mm long, 2.4 across; leads bent 10.16 mm apart (KiCad's R_Axial_DIN0207 P10.16mm).
    case 'resistor':
      return { pins: { a: { x: -5.08, y: 0 }, b: { x: 5.08, y: 0 } }, body: { type: 'rect', width: 6.3, height: 2.4 } };
    // Vishay 1N4007, DO-41: body at most 5.2 long and 2.7 across; leads 10.16 apart (KiCad's D_DO-41 P10.16mm).
    case 'diode':
      return { pins: { anode: { x: 0, y: -5.08 }, cathode: { x: 0, y: 5.08 } }, body: { type: 'rect', width: 2.7, height: 5.2 } };
    // Kingbright WP7113: 5 mm LED, rim 5.9 across, legs 2.54 apart.
    case 'led':
      return { pins: { anode: { x: 0, y: -1.27 }, cathode: { x: 0, y: 1.27 } }, body: { type: 'circle', diameter: 5.9 } };
    // Nichicon UVR: case and lead spacing by value, from its table.
    case 'capacitor': {
      const spec = capacitorSpec(props);
      const spacing = onGrid(spec.leadSpacingMm);
      return {
        pins: { plus: { x: 0, y: -spacing / 2 }, minus: { x: 0, y: spacing / 2 } },
        body: { type: 'circle', diameter: spec.diameterMm },
        ...(Math.abs(spacing - spec.leadSpacingMm) > 0.2 ? { bent: `Leads bent from ${String(spec.leadSpacingMm)} to ${String(spacing)} mm apart` } : {}),
      };
    }
    // TO-92 (onsemi case 135AN): legs 1.27 apart in a row, the flat face in front; spread to 2.54.
    case 'transistor':
      return {
        pins: { collector: { x: 0, y: -PITCH }, base: { x: 0, y: 0 }, emitter: { x: 0, y: PITCH } },
        body: { type: 'rect', width: TO92.depth.mm, height: TO92.width.mm, at: { x: -0.6, y: 0 } },
        bent: 'Legs spread from 1.27 to 2.54 mm apart',
      };
    // Bourns PTV09: pins 2.5 apart in a row (into 2.54 holes), the body 10 mm across, its shaft 7 mm behind the pins.
    case 'knob':
      return { pins: row(['a', 'wiper', 'b']), body: { type: 'rect', width: 10, height: 11, at: { x: 0, y: -7 } } };
    // E-Switch EG1218: terminals 2.5 apart in a row, common in the middle; body 11.6 × 4. Its row runs up and down, as
    // its model stands in 3D.
    case 'switch':
      return {
        pins: { a: { x: 0, y: -PITCH }, common: { x: 0, y: 0 }, b: { x: 0, y: PITCH } },
        body: { type: 'rect', width: EG1218.wide.mm, height: EG1218.long.mm },
      };
    // E-Switch TL1105: 6 mm square; one leg of each pair is the pin (its pair are joined inside), 4.5 apart → 5.08,
    // the pairs 6.5 apart → 7.62, so it straddles a breadboard's channel.
    case 'button':
      return {
        pins: { a: { x: -PITCH, y: 3.81 }, b: { x: PITCH, y: 3.81 } },
        body: { type: 'rect', width: TL1105.body.mm, height: TL1105.body.mm },
        extraLegs: [
          { x: -PITCH, y: -3.81 },
          { x: PITCH, y: -3.81 },
        ],
        bent: 'Legs bent to 5.08 × 7.62 mm from 4.5 × 6.5',
      };
    // Pololu 713: two rows of eight, 12.7 apart; signals on its left, power on its right, pin 1 of each at the bottom
    // (as its model stands in 3D).
    case 'driver': {
      const pins: Record<string, Point> = {};
      for (const [id, header] of Object.entries(CARRIER_PINS)) {
        const power = header.startsWith('power');
        const index = Number(header.replace(/^\D+/, '')) - 1;
        pins[id] = { x: ((power ? 1 : -1) * CARRIER.rows.mm) / 2, y: (3.5 - index) * CARRIER.pitch.mm };
      }
      return { pins, body: { type: 'rect', width: CARRIER.wide.mm, height: CARRIER.long.mm } };
    }
    // Espressif ESP32-DevKitC V4: two rows of nineteen, 25.40 apart, pin 1 (3V3) at the antenna end.
    case 'esp32': {
      const pins: Record<string, Point> = {};
      const along = (index: number) => (index - 9) * DEVKITC.pitch.mm;
      LEFT_ROW.forEach((id, index) => (pins[id] = { x: -DEVKITC.rows.mm / 2, y: along(index) }));
      RIGHT_ROW.forEach((id, index) => (pins[id] = { x: DEVKITC.rows.mm / 2, y: along(index) }));
      return { pins, body: { type: 'rect', width: DEVKITC.wide.mm, height: DEVKITC.long.mm } };
    }
    // GCT USB4125, power only: six pads in a row, its body 8.94 mm across the row and 6.8 deep, its middle 3.08 mm in
    // front of the pads and its mouth at the front, as KiCad's footprint for it has them (USB_C_Receptacle_GCT_USB4125-
    // xx-x_6P_TopMnt_Horizontal, after GCT's drawing usb4125.pdf), turned so its mouth is to the right, away from its
    // symbol's pins. Its pads are 0.7 to 0.8 mm wide and 1.2 long: drawn round, 0.7 across, so the nearest two (CC2
    // and CC1, 1 mm apart) don't touch. Soldered on top of the board, not through it: a PCB's only.
    case 'usbc':
      return {
        pins: USBC_PADS,
        body: { type: 'rect', width: 6.8, height: 8.94, at: { x: 3.08, y: 0 } },
        pad: 0.7,
        pcbOnly: true,
      };
    // SparkFun's USB-C Breakout (BOB-15100), from its board file: six header pins in a row, CC2 first, 1.27 mm in from
    // the board's edge; the board 12.7 mm deep behind them, its socket's mouth at the far edge (FootprintView draws it
    // reaching 1.3 mm past). Its symbol has its pins along its bottom and its socket at the top, as here.
    // Adafruit's thumbstick breakout (product 512), from its board file: five header pins in a row, Vcc first, 2.54 mm
    // in from the board's edge; the board 38.1 mm square behind them, the stick in its middle.
    case 'joystick':
      return {
        pins: row(STICK_PIN_IDS),
        body: { type: 'rect', width: ADAFRUIT512.side.mm, height: ADAFRUIT512.side.mm, at: { x: 0, y: -STICK_OUT } },
      };
    case 'usbcbreakout':
      return {
        pins: row(BOB_PINS),
        body: { type: 'rect', width: BOB15100.long.mm, height: BOB15100.wide.mm, at: { x: 0, y: BOB15100.headerIn.mm - BOB15100.wide.mm / 2 } },
      };
    default:
      return undefined;
  }
}

/** Whether a kind of part goes into a board (has a footprint). */
export const mounts = (kind: PartKind) => footprintOf(kind, {}) !== undefined;

/** The box round a footprint (its body and its legs), mm, lying as it does unturned. */
export function footprintBox(footprint: Footprint): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const points = [...Object.values(footprint.pins), ...(footprint.extraLegs ?? [])];
  const body = footprint.body;
  const at = body.at ?? { x: 0, y: 0 };
  const halfW = body.type === 'rect' ? body.width / 2 : body.diameter / 2;
  const halfH = body.type === 'rect' ? body.height / 2 : body.diameter / 2;
  const left = Math.min(at.x - halfW, ...points.map((p) => p.x - 0.5));
  const right = Math.max(at.x + halfW, ...points.map((p) => p.x + 0.5));
  const top = Math.min(at.y - halfH, ...points.map((p) => p.y - 0.5));
  const bottom = Math.max(at.y + halfH, ...points.map((p) => p.y + 0.5));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
