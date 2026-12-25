import { NotWrittenYet, type Part, type Readings, type Stamp } from '../types';

const FILE = 'packages/engine/src/lesson-11-car/axle.ts';

/** A steering axle, in Bench's units. */
export interface AxleSpec {
  /** What it is. */
  readonly model: string;
  /** Between its two wheels' middles, m. */
  readonly track: number;
  /** Degrees each wheel turns for each degree of the servo's arm, through the link between them. */
  readonly linkRatio: number;
  /** The furthest either wheel can turn, either way, before its stop, degrees. */
  readonly maxLock: number;
  /** The servo arm's angle that points the wheels straight ahead, degrees: the middle of its travel. */
  readonly straight: number;
}

/**
 * Bench's own steering axle: two 65 mm wheels, 130 mm apart, turned one to one by the servo's arm, up to 30° either
 * way. Bench's design, not a product's (Bench's own axle, packages/engine/src/parts/axle.ts, says more).
 */
export const STARTER_AXLE: AxleSpec = {
  model: 'Bench steering axle',
  track: 0.13,
  linkRatio: 1,
  maxLock: 30,
  straight: 90,
};

/** Each front wheel's angle, degrees: + turns the car to its left. */
export interface Steered {
  readonly left: number;
  readonly right: number;
}

const STRAIGHT: Steered = { left: 0, right: 0 };

/**
 * Steering axle: your eleventh part, the one that turns the car.
 *
 * The front of a car steers by turning its two front wheels, each on a
 * knuckle that pivots, joined by a rod so they turn together. On this car a
 * link joins the servo's arm to that rod: the servo turns its arm, and the
 * wheels turn with it. Your servo from Lesson 10 points its arm; this is what
 * the wheels make of it.
 *
 * Its spec, this.spec: track (m, between the two wheels), linkRatio (degrees
 * a wheel turns for each degree of the arm), maxLock (the most a wheel can
 * turn, degrees), straight (the arm's angle for straight ahead: 90°, the
 * middle of the SG90's travel). And this.wheelbase: from this axle back to
 * the back wheels, m, which Bench sets from where you put them on the car.
 *
 * Your job is steer(servoAngle): where the servo's arm points, degrees;
 * return { left, right }, each front wheel's angle in degrees, + turning the
 * car to its left (so both are + turning left, both − turning right).
 *
 * Your three jobs, in this order.
 *
 *   1. Through the link. Both wheels turn the same: how far the arm is from
 *      this.spec.straight, times this.spec.linkRatio. Return that for both.
 *      The car turns now, but its front tyres fight each other round a bend:
 *      watch the slip on them in the Drive window.
 *
 *   2. The inner wheel turns more. Going round a bend, every wheel goes round
 *      the same point, on the line through the back wheels, at
 *        radius = this.wheelbase ÷ tan(angle)
 *      from the car's middle (job 1's angle, in radians for Math.tan). The
 *      inner front wheel is this.spec.track ÷ 2 nearer that point, the outer
 *      one track ÷ 2 further, so each turns to
 *        atan(this.wheelbase ÷ its own distance)
 *      (Math.atan2(wheelbase, distance) is the safe way to write it). Turning
 *      left (a + angle), the left wheel is the inner one; turning right, the
 *      right one, and both angles are −. Straight ahead, both are 0. This is
 *      Ackermann steering, patented for horse carriages in 1818.
 *
 *   3. Its stops. The inner wheel can't turn past this.spec.maxLock. If
 *      job 2 would turn it further, it stops at maxLock, and the outer one,
 *      tied to it by the rod, stops where job 2 puts it for that: its own
 *      distance is then the inner one's, wheelbase ÷ tan(maxLock), plus the
 *      track. Turn the servo's arm all the way and the wheels stop there.
 *
 * Check yourself
 *   pnpm test:watch   the axle tests go from "todo" to passing, job by job
 *   pnpm dev          then open Lesson 11
 */
export class SteeringAxle implements Part {
  /** Each wheel's angle after the last step, degrees: + to the left. */
  left = 0;
  right = 0;
  /** Where the servo's arm points now, degrees, or undefined with no servo on it: set by whoever builds the car. */
  servo: () => number | undefined = () => undefined;
  /** From this axle back to the back wheels' axle, m: set by whoever builds the car, from where they are. */
  wheelbase = 0.15;

  constructor(
    readonly name: string,
    readonly spec: AxleSpec = STARTER_AXLE,
  ) {}

  /**
   * Written for you. Nothing in the circuit (it has no wires): it only asks steer() for straight ahead, so Bench knows
   * whether steer() is written yet. Until it is, the axle isn't on the car, and its wheels point straight ahead.
   */
  stamp(_s: Stamp): void {
    this.steer(this.spec.straight);
  }

  /** Written for you. */
  current(_r: Readings): number {
    return 0;
  }

  /** Written for you: turns the wheels to where steer() says, for where the servo's arm is now. */
  settle(_r: Readings, _dt: number): void {
    const arm = this.servo();
    const { left, right } = arm === undefined ? STRAIGHT : this.steer(arm);
    this.left = left;
    this.right = right;
  }

  /** Your job: each front wheel's angle, degrees, for the servo's arm at `servoAngle` degrees. */
  steer(servoAngle: number): Steered {
    const a = Math.abs(servoAngle - this.spec.straight) * this.spec.linkRatio * Math.PI / 180;
    const R = this.wheelbase / Math.tan(a);
let inner = Math.atan2(this.wheelbase, R - this.spec.track / 2) * 180 / Math.PI;
let outer = Math.atan2(this.wheelbase, R + this.spec.track / 2) * 180 / Math.PI;
if (inner > this.spec.maxLock) {
  inner = this.spec.maxLock;
  const d = this.wheelbase / Math.tan(this.spec.maxLock * Math.PI / 180) + this.spec.track;
  outer = Math.atan2(this.wheelbase, d) * 180 / Math.PI;
}

    const direction = Math.sign(servoAngle - this.spec.straight);

return direction >= 0
  ? { left: inner, right: outer }
  : { left: -outer, right: -inner };
  }
}
