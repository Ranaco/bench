import type { ModuleClasses, PotentiometerModel, SwitchModel } from '../models/contracts';
import type { PotSpec } from '../models/potentiometer/default';
import type { SwitchSpec } from '../models/switch/default';
import type { Node, Part, Readings, Stamp } from '../types';

/**
 * An analog thumbstick on its breakout: Adafruit's product 512, the PSP-style stick on Adafruit's breakout board. From
 * Adafruit's design files for it (the 2-axis-joystick-breakout-board-with-mounting-holes repository on GitHub,
 * joystick.sch and joystick.brd) and what the board itself prints:
 *
 *   Its five header pins, 0.1 in apart, as the board prints them along its edge: Vcc, Xout, Yout, Sel, GND.
 *   Inside, two pots: each track from Vcc to GND, its wiper out to Xout (the pot the board file calls V) or Yout (H).
 *     "X and Y act like 10K pots", the board says.
 *   A push switch from Sel to GND: "SEL shorts to ground when pressed". Nothing on the board pulls Sel up, so a
 *     program needs INPUT_PULLUP on it, or it floats while the stick isn't pressed.
 *
 * Adafruit publish no datasheet for the stick itself: what its pots do past "10K", where it rests and how far it
 * tilts, are Bench's estimates (ADAFRUIT_512 says which). Pushed all the way, Bench takes each wiper to the end of its
 * track; let go, it springs back to where it rests, which isn't quite the middle: a real stick's pots aren't set
 * exactly, so a program needs a dead zone round the middle. Which way is "up" isn't printed either: Bench takes pushed
 * right as Xout rising and pushed away from the header as Yout rising.
 */
export interface ThumbstickSpec {
  /** Each of its two pots. */
  readonly pot: PotSpec;
  /** Its push switch. */
  readonly button: SwitchSpec;
  /** Where each wiper rests, let go: how far along its track from GND towards Vcc, 0 to 1. */
  readonly rest: { readonly x: number; readonly y: number };
}

export const ADAFRUIT_512: ThumbstickSpec = {
  pot: {
    // The board's print: "X and Y act like 10K pots".
    totalOhms: 10_000,
    // Bench's estimates, from here: no datasheet gives them.
    residualOhms: 100,
    deadZone: 0,
    turnDegrees: 50,
    ratedWatts: 0.05,
    ratedVolts: 12,
  },
  // Bench's estimates, as for the TL1105 push button: no datasheet gives the stick's own switch.
  button: { closedOhms: 0.1, openOhms: 100e6, ratedAmps: 0.05, ratedVolts: 12 },
  // Bench's estimates: a little off the middle, as a real stick's pots are, by about 2 % of the track.
  rest: { x: 0.49, y: 0.515 },
};

/** Where its five pins are joined. */
export interface ThumbstickPins {
  readonly vcc: Node;
  readonly xout: Node;
  readonly yout: Node;
  readonly sel: Node;
  readonly gnd: Node;
}

export class Thumbstick implements Part {
  /** The pot that X moves: its wiper is Xout. Pin a is Vcc, pin b GND. */
  readonly x: PotentiometerModel & { turn: number };
  /** The pot that Y moves: its wiper is Yout. */
  readonly y: PotentiometerModel & { turn: number };
  /** Its push switch, from Sel to GND. */
  readonly select: SwitchModel;
  private pushedTo = { x: 0, y: 0 };

  constructor(
    readonly name: string,
    readonly pins: ThumbstickPins,
    /** The knob's code, yours from Lesson 3 or Bench's, for its two pots. */
    pot: ModuleClasses['potentiometer'],
    /** The switch's code, yours from Lesson 2 or Bench's, for its push switch. */
    button: ModuleClasses['switch'],
    readonly spec: ThumbstickSpec = ADAFRUIT_512,
  ) {
    this.x = asTurnable(new pot(`${name} X`, pins.vcc, pins.xout, pins.gnd, turnFor(0, spec.rest.x), spec.pot));
    this.y = asTurnable(new pot(`${name} Y`, pins.vcc, pins.yout, pins.gnd, turnFor(0, spec.rest.y), spec.pot));
    this.select = new button(`${name} SEL`, pins.sel, pins.gnd, false, spec.button);
  }

  /** Where it's pushed: x from −1 (all the way left) to 1 (right), y from −1 (towards its header) to 1 (away); 0 at rest. */
  get pushed(): { readonly x: number; readonly y: number } {
    return this.pushedTo;
  }

  /** Pushes it to (x, y), each −1 to 1, held to the round its gimbal allows. True if that moved it. */
  push(x: number, y: number): boolean {
    const far = Math.hypot(x, y);
    const scale = far > 1 ? 1 / far : 1;
    const to = { x: clampUnit(x * scale), y: clampUnit(y * scale) };
    if (to.x === this.pushedTo.x && to.y === this.pushedTo.y) return false;
    this.pushedTo = to;
    this.x.turn = turnFor(to.x, this.spec.rest.x);
    this.y.turn = turnFor(to.y, this.spec.rest.y);
    return true;
  }

  /** Whether its switch is pressed in. */
  get pressed(): boolean {
    return this.select.closed;
  }

  set pressed(down: boolean) {
    this.select.closed = down;
  }

  stamp(s: Stamp): void {
    this.x.stamp(s);
    this.y.stamp(s);
    this.select.stamp(s);
  }

  /** Amps into its Vcc pin: down both pots' tracks. */
  current(r: Readings): number {
    return this.x.current(r) + this.y.current(r);
  }
}

/**
 * How far along its pot a wiper is, for the stick pushed `to` (−1 to 1): `rest` let go, the Vcc end all the way one
 * way and the GND end all the way the other. A pot's turn runs from 0 (all the way to pin a, Vcc) to 1 (pin b, GND).
 */
function turnFor(to: number, rest: number): number {
  const along = to >= 0 ? rest + to * (1 - rest) : rest + to * rest;
  return 1 - along;
}

const clampUnit = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0);

/** A pot whose turn can be set: Bench's has it, and so does the one you write in Lesson 3 (its stub's constructor). */
function asTurnable(pot: PotentiometerModel): PotentiometerModel & { turn: number } {
  if (!('turn' in pot) || typeof pot.turn !== 'number') {
    throw new Error(`${pot.name}: its potentiometer code has no turn to set, so the stick can't move it. Keep "public turn" in its constructor, as the Lesson 3 stub has it.`);
  }
  return pot as PotentiometerModel & { turn: number };
}
