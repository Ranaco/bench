/**
 * The air between the board's ESP32s (engine: program/air.ts), and where each chip's antenna is for it. A chip riding
 * the car is where the car is, its antenna a little above the chassis. A chip that isn't is with you: the remote in
 * your hand, `you.metres` from where the car starts, with `you.walls` walls between you and the car. With no car on
 * the board, every chip is on the table, where it's drawn.
 */
import { Air, NotWrittenYet, type Antenna, type Code, type Machine, type Pose, type RadioModel } from '@bench/engine';
import type { PlacedPart } from '../builder/board';
import type { CarPlan } from '../car/make';
import { MM_PER_UNIT } from '../three/board/scale';
import type { You } from './readings';

/** A remote held in your hand, m off the floor: Bench's estimate, about waist height. */
export const HAND_HEIGHT = 1;
/**
 * An ESP32's antenna riding the car, above the chassis's top, mm: Bench's estimate, a breadboard (BusBoard's are
 * about 9.5 mm high) and the ESP32 board standing on its pins in it.
 */
export const ANTENNA_ON_CAR_MM = 20;
/** A chip on the table, m off the floor: Bench's estimate, a table's height. */
export const TABLE_HEIGHT = 0.75;
/** Where you start: a metre from where the car does, nothing between. */
export const YOU_AT_FIRST: You = { metres: 1, walls: 0 };
/** How far away you can go, m, and how many walls between: the Drive window's You control's ends. */
export const YOU_LIMITS = { nearest: 0.5, furthest: 400, walls: 4 } as const;

/** What the air needs to know of the board, as it is when a message goes. */
export interface AirWorld {
  /** The part id of the chip a machine runs on. */
  idOf(machine: Machine): string | undefined;
  part(id: string): PlacedPart | undefined;
  /** The code a part is built from: its chip's radio link is in it. */
  code(id: string): Code | undefined;
  /** The car, if there's one: its plan, where it is now, and where it starts. */
  car(): { readonly plan: CarPlan; readonly pose: Pose; readonly start: Pose } | undefined;
  you(): You;
}

/** One radio link per class of it: each is only its spec and a method, so one serves every message. */
const links = new WeakMap<Code['radio'], RadioModel>();

/** Whether each version of the radio link's code is written yet, asked once (the trial run has checked it finishes). */
const written = new WeakMap<Code['radio'], NotWrittenYet | false>();

/**
 * The radio link's code isn't written yet: what it threw, asking it about one message. Asked before any message goes,
 * so the Your turn card shows from the start; anything else it throws is for the air to report when a message does.
 */
export function radioUnwritten(radio: Code['radio']): NotWrittenYet | undefined {
  let known = written.get(radio);
  if (known === undefined) {
    try {
      new radio('probe').strength({ metres: 1, heights: [HAND_HEIGHT, TABLE_HEIGHT], walls: 0 });
      known = false;
    } catch (error) {
      known = error instanceof NotWrittenYet ? error : false;
    }
    written.set(radio, known);
  }
  return known === false ? undefined : known;
}

/** A car's antenna for `reachOf`, m off the floor: about where an ESP32 on a breadboard on the chassis has it. */
export const CAR_ANTENNA = 0.05;
/** Walls between for `reachOf`'s second answer. */
export const REACH_WALLS = 2;

/** How far a message from your hand reaches a car on the floor, by a radio link: in the open, and through walls. */
export interface Reach {
  readonly open: number;
  readonly walls: number;
}

const reaches = new WeakMap<Code['radio'], Reach | false>();

/**
 * How far a radio link says a message from your hand reaches a car's antenna on the floor, m: where its strength()
 * falls to the receiver's sensitivity, before fading. Undefined while it isn't written, or fails. Asked once for each
 * version of its code (the trial run has checked it finishes).
 */
export function reachOf(radio: Code['radio']): Reach | undefined {
  let known = reaches.get(radio);
  if (known === undefined) {
    try {
      const link = new radio('reach');
      const at = (walls: number) => {
        const strength = (metres: number) => link.strength({ metres, heights: [HAND_HEIGHT, CAR_ANTENNA], walls });
        let near = Math.log(0.2);
        let far = Math.log(100_000);
        if (!(strength(Math.exp(near)) >= link.spec.sensitivity)) return 0;
        if (strength(Math.exp(far)) >= link.spec.sensitivity) return Infinity;
        for (let i = 0; i < 40; i++) {
          const middle = (near + far) / 2;
          if (strength(Math.exp(middle)) >= link.spec.sensitivity) near = middle;
          else far = middle;
        }
        return Math.exp(near);
      };
      known = { open: at(0), walls: at(REACH_WALLS) };
    } catch {
      known = false;
    }
    reaches.set(radio, known);
  }
  return known === false ? undefined : known;
}

export function makeAir(world: AirWorld): Air {
  const riding = (machine: Machine) => {
    const id = world.idOf(machine);
    const car = world.car();
    return id !== undefined && car?.plan.riders.includes(id) === true;
  };
  const antenna = (machine: Machine): Antenna => {
    const id = world.idOf(machine);
    const car = world.car();
    if (car && riding(machine)) return { x: car.pose.x, y: car.pose.y, height: (car.plan.deck + ANTENNA_ON_CAR_MM) / 1000 };
    if (car) return { x: car.start.x - world.you().metres, y: car.start.y, height: HAND_HEIGHT };
    const part = id === undefined ? undefined : world.part(id);
    return { x: ((part?.x ?? 0) * MM_PER_UNIT) / 1000, y: ((part?.y ?? 0) * MM_PER_UNIT) / 1000, height: TABLE_HEIGHT };
  };
  const link = (from: Machine): RadioModel => {
    const id = world.idOf(from);
    const radio = (id === undefined ? undefined : world.code(id))?.radio;
    if (!radio) throw new Error(`No radio code for ${id ?? 'a chip that has gone'}.`);
    let made = links.get(radio);
    if (!made) {
      made = new radio('air');
      links.set(radio, made);
    }
    return made;
  };
  return new Air(link, {
    antenna,
    // Walls stand between you and the car: between two chips both on the car, or both with you, there are none.
    walls: (a, b) => (world.car() !== undefined && riding(a) !== riding(b) ? world.you().walls : 0),
  });
}
