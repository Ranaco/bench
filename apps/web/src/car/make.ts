/**
 * The car a board makes: a chassis, and everything on it. Worked out from the board each time it changes, never
 * saved: put a part on the chassis and it rides on the car; take it off and it doesn't.
 *
 * What rides: a part whose middle is over the chassis (or just past its edge: a motor's wheel sticks out over the
 * side), a circuit board whose middle is, and every part on a board that rides.
 *
 * The car's own frame (what the engine's Vehicle works in, vehicle.ts): its origin the chassis's middle, x forwards
 * (the way its steering axle faces), y to its left, metres. Its wheels:
 *   - the steering axle's two, at the front, turned by its servo;
 *   - each TT motor with a wheel on its shaft, driven. The wheel goes on whichever end of the shaft is the further
 *     out from the car's middle (a TT motor's shaft comes out of both sides of its gearbox).
 */
import type { Vec } from '@bench/engine';
import { ADAFRUIT_3763, STARTER_AXLE } from '@bench/engine';
import type { Board, PlacedPart } from '../builder/board';
import { rotate } from '../builder/catalog';
import type { Point } from '../geometry';
import { CHASSIS_DECK, type Placed } from '../layout/boards';
import { isFlipped } from '../kinds/motor/model';
import { isOver, layoutOf, type CircuitBoardDoc } from '../layout/doc';
import { MM_PER_UNIT } from '../three/board/scale';
import { boardMass, hasWheel, massOf } from './masses';

/**
 * The TT motor, as Adafruit's own 3D model of it has it (three/motor/buildTt.ts), measured: its output shaft's middle
 * 19.3 mm from the middle of the motor along its length (towards the end its symbol has at the bottom), 11.2 mm above
 * the side it lies on, and the gearbox 18.6 mm thick (Adafruit's drawing).
 */
export const TT_SHAFT = { along: 19.3, high: 11.2, gearbox: 18.6 } as const;

/** From the gearbox's side to the middle of a wheel pushed onto its shaft, mm: a millimetre's gap (drawn) and half the wheel. */
const WHEEL_OUT = TT_SHAFT.gearbox / 2 + 1 + (ADAFRUIT_3763.width * 1000) / 2;

/** How far past the chassis's edge a part's middle can be and still ride on it, mm: a motor at the edge, its wheel out over the side. */
const EDGE = 20;

export interface CarWheel {
  /** Its motor's label, or the axle's and its side. */
  readonly name: string;
  /** The part it belongs to: a motor, or the steering axle. */
  readonly part: string;
  /** Where it touches the floor, car frame, m. */
  readonly at: Vec;
  readonly side: 'left' | 'right';
  readonly role: 'driven' | 'steered';
  /** A driven wheel: +1 if its motor turning forwards drives the car forwards, −1 if that drives it backwards. */
  readonly sign: 1 | -1;
}

export interface CarPlan {
  readonly chassis: CircuitBoardDoc;
  /** The parts on it, by id. */
  readonly riders: readonly string[];
  /** The circuit boards on it, by id. */
  readonly boards: readonly string[];
  /** Its frame on the board: origin (the chassis's middle, mm), and its forwards and left (unit vectors). */
  readonly frame: { readonly origin: Point; readonly forward: Point; readonly left: Point };
  readonly wheels: readonly CarWheel[];
  readonly axle: string | undefined;
  /** The servo that turns its axle: the one on the car. */
  readonly servo: string | undefined;
  /** From the axle back to its driven wheels, m. */
  readonly wheelbase: number;
  /** All it weighs, kg, and where that balances (car frame, m), and how hard it is to turn about there (kg·m²). */
  readonly mass: number;
  readonly centre: Vec;
  readonly inertia: number;
  /** Its outline from above, car frame, m: the chassis and its wheels, a convex polygon. */
  readonly outline: readonly Vec[];
  /** How high the chassis's top is off the floor standing on its wheels, mm: so the motors' shafts are level with their wheels' middles. */
  readonly deck: number;
  /** Why it can't drive yet, in plain words: none, and it can. */
  readonly problems: readonly string[];
}

const toMm = (part: PlacedPart): Point => ({ x: part.x * MM_PER_UNIT, y: part.y * MM_PER_UNIT });
const middleOf = (board: Placed): Point => ({ x: board.x + board.width / 2, y: board.y + board.height / 2 });
const widened = (board: Placed, by: number) => ({ x: board.x - by, y: board.y - by, width: board.width + 2 * by, height: board.height + 2 * by });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

/** The convex hull of some points (Andrew's monotone chain), anticlockwise in a y-up frame. */
function hull(points: readonly Vec[]): Vec[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const turn = (o: Vec, a: Vec, b: Vec) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** The car the board makes: undefined with no chassis on it. */
export function carOf(board: Board): CarPlan | undefined {
  const layout = layoutOf(board);
  const chassis = layout.boards.find((doc) => doc.kind === 'chassis');
  if (!chassis) return undefined;
  const reach = widened(chassis, EDGE);
  const boards = layout.boards.filter((doc) => doc.kind !== 'chassis' && isOver(chassis, middleOf(doc)));
  const onBoards = new Set(boards.map((doc) => doc.id));
  const riders = board.parts.filter((part) => (part.onBoard !== undefined ? onBoards.has(part.onBoard) : isOver(reach, toMm(part))));
  const problems: string[] = [];

  // Its frame: forwards the way its steering axle faces (along the chassis's long side, without one).
  const axles = riders.filter((part) => part.kind === 'axle');
  const axle = axles.at(0);
  const origin = middleOf(chassis);
  const forward = axle ? rotate({ x: 1, y: 0 }, axle.rotation) : chassis.width >= chassis.height ? { x: 1, y: 0 } : { x: 0, y: -1 };
  // Left of forwards, seen from above with y down the screen: a quarter turn anticlockwise.
  const left = { x: forward.y, y: -forward.x };
  const inCar = (at: Point): Vec => {
    const d = { x: at.x - origin.x, y: at.y - origin.y };
    return { x: dot(d, forward) / 1000, y: dot(d, left) / 1000 };
  };

  const wheels: CarWheel[] = [];
  if (!axle) problems.push('It has no steering axle: put one on the front of the chassis.');
  if (axles.length > 1) problems.push(`It has ${String(axles.length)} steering axles: a car has one, at the front.`);
  if (axle) {
    const middle = inCar(toMm(axle));
    const half = STARTER_AXLE.track / 2;
    wheels.push({ name: `${axle.label} left`, part: axle.id, at: { x: middle.x, y: middle.y + half }, side: 'left', role: 'steered', sign: 1 });
    wheels.push({ name: `${axle.label} right`, part: axle.id, at: { x: middle.x, y: middle.y - half }, side: 'right', role: 'steered', sign: 1 });
  }

  for (const motor of riders.filter((part) => part.kind === 'motor')) {
    if (!hasWheel(motor)) continue;
    const centre = toMm(motor);
    const shaft = rotate({ x: 0, y: TT_SHAFT.along }, motor.rotation);
    // The axis a forwards-turning motor turns about, by the right hand (three/board/registry.ts turns its drawn shaft
    // back the other way), and which way that rolls a wheel on it: up the screen, for a motor as its symbol stands.
    // Flipped upside down, its shaft is where it was, but faces the other way: it rolls its wheel down the screen.
    const axis = rotate({ x: isFlipped(motor.props) ? 1 : -1, y: 0 }, motor.rotation);
    const rolls = { x: -axis.y, y: axis.x };
    const along = dot(rolls, forward);
    if (Math.abs(along) < 0.9) {
      problems.push(`${motor.label}'s wheel faces across the car: turn ${motor.label} so its shaft points out to the side.`);
      continue;
    }
    const ends = [1, -1].map((way) => ({ x: centre.x + shaft.x + way * axis.x * WHEEL_OUT, y: centre.y + shaft.y + way * axis.y * WHEEL_OUT }));
    const [a, b] = ends.map(inCar);
    const at = Math.abs(a.y) >= Math.abs(b.y) ? a : b;
    wheels.push({ name: motor.label, part: motor.id, at, side: at.y >= 0 ? 'left' : 'right', role: 'driven', sign: along > 0 ? 1 : -1 });
  }
  const driven = wheels.filter((wheel) => wheel.role === 'driven');
  // By the motors that have wheels, not the wheels that drive: one facing across the car has its own problem above.
  const wheeled = riders.filter(hasWheel).length;
  if (wheeled === 0) problems.push('No motor on it has a wheel: put two TT motors at the back, each with a wheel (in its Inspector).');
  else if (wheeled === 1) problems.push('Only one driven wheel: put a second TT motor with a wheel on the other side.');
  const steered = wheels.filter((wheel) => wheel.role === 'steered');
  const rearX = driven.length > 0 ? driven.reduce((sum, wheel) => sum + wheel.at.x, 0) / driven.length : 0;
  const frontX = steered.length > 0 ? steered[0].at.x : 0;
  const wheelbase = frontX - rearX;
  if (axle && driven.length > 0 && wheelbase <= 0.02) problems.push(`${axle.label} has to be in front of the driven wheels: the steering axle goes at the front.`);
  const servos = riders.filter((part) => part.kind === 'servo');
  if (axle && servos.length === 0) problems.push(`No servo on it to turn ${axle.label}: it'll only go straight.`);

  // Its weight, and where it balances: each part at its middle, the chassis and the boards at theirs.
  const pieces: { readonly grams: number; readonly at: Vec }[] = [
    { grams: boardMass(chassis).grams, at: inCar(origin) },
    ...boards.map((doc) => ({ grams: boardMass(doc).grams, at: inCar(middleOf(doc)) })),
    ...riders.map((part) => ({ grams: massOf(part).grams, at: inCar(toMm(part)) })),
  ];
  const grams = pieces.reduce((sum, piece) => sum + piece.grams, 0);
  const mass = grams / 1000;
  const centre = {
    x: pieces.reduce((sum, piece) => sum + piece.grams * piece.at.x, 0) / grams,
    y: pieces.reduce((sum, piece) => sum + piece.grams * piece.at.y, 0) / grams,
  };
  // How hard it is to turn: each piece as a point at its middle, and the chassis plate as the rectangle it is
  // (m (a² + b²) ÷ 12): Bench's estimate.
  const plate = boardMass(chassis).grams / 1000;
  const along = dot({ x: chassis.width, y: chassis.height }, { x: Math.abs(forward.x), y: Math.abs(forward.y) }) / 1000;
  const across = dot({ x: chassis.width, y: chassis.height }, { x: Math.abs(left.x), y: Math.abs(left.y) }) / 1000;
  const inertia =
    (plate * (along * along + across * across)) / 12 +
    pieces.reduce((sum, piece) => sum + (piece.grams / 1000) * ((piece.at.x - centre.x) ** 2 + (piece.at.y - centre.y) ** 2), 0);

  // Its outline: the chassis's corners, and each wheel's, seen from above.
  const r = ADAFRUIT_3763.radius;
  const w = ADAFRUIT_3763.width / 2;
  const corners: Vec[] = [
    { x: along / 2, y: across / 2 },
    { x: -along / 2, y: across / 2 },
    { x: -along / 2, y: -across / 2 },
    { x: along / 2, y: -across / 2 },
    ...wheels.flatMap((wheel) => [
      { x: wheel.at.x + r, y: wheel.at.y + w },
      { x: wheel.at.x + r, y: wheel.at.y - w },
      { x: wheel.at.x - r, y: wheel.at.y + w },
      { x: wheel.at.x - r, y: wheel.at.y - w },
    ]),
  ];

  // Standing on its wheels: the motors' shafts (and the axle's, drawn to match) as high as the wheels' middles.
  const deck = CHASSIS_DECK;
  return {
    chassis,
    riders: riders.map((part) => part.id),
    boards: boards.map((doc) => doc.id),
    frame: { origin, forward, left },
    wheels,
    axle: axle?.id,
    servo: servos.at(0)?.id,
    wheelbase: Math.max(wheelbase, 0.02),
    mass,
    centre,
    inertia,
    outline: hull(corners),
    deck,
    problems,
  };
}
