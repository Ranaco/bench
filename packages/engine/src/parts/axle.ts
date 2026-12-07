import type { Part, Readings, Stamp } from '../types';

/**
 * A car's front axle that steers: two wheels on knuckles that pivot, joined by a tie rod, and a link from a servo's
 * arm to it. The servo turns its arm; the link turns the wheels. No wires: it's all mechanical, so it has nothing in
 * the circuit, and it's told the servo's angle by whoever builds the car (`servo`).
 */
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
 * Bench's own steering axle, for a hobby car: two of Adafruit's 65 mm TT wheels, 130 mm apart, turned one to one by
 * the servo's arm (its arm and the knuckles' arms the same length), up to 30° either way. All of that is Bench's
 * design, drawn, not a product's: a kit's axle is much like it, and the numbers are yours to change.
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
const RADIANS = Math.PI / 180;

/**
 * A steering axle. Its job is steer(servoAngle): from where the servo's arm points, how far each front wheel turns.
 *
 *   1. Through the link: the wheels turn (servoAngle − spec.straight) × spec.linkRatio.
 *   2. The inner wheel turns more (Ackermann). Turning, every wheel goes round the same point, on the line through
 *      the back wheels: wheelbase ÷ tan(angle) from the car's middle. The inner front wheel is track ÷ 2 nearer that
 *      point and the outer one track ÷ 2 further, so each turns to atan(wheelbase ÷ its own distance). Turning left,
 *      the left wheel is the inner one.
 *   3. Its stops: the inner wheel can't turn past spec.maxLock. Turned that far, it stops there, and the outer one,
 *      tied to it, stops where job 2 puts it for that: atan(wheelbase ÷ (wheelbase ÷ tan(maxLock) + track)).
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

  steer(servoAngle: number): Steered {
    const { straight, linkRatio, track, maxLock } = this.spec;
    const angle = (servoAngle - straight) * linkRatio;
    if (angle === 0) return STRAIGHT;
    const radius = this.wheelbase / Math.tan(Math.abs(angle) * RADIANS);
    let inner = Math.atan2(this.wheelbase, radius - track / 2) / RADIANS;
    let outer = Math.atan2(this.wheelbase, radius + track / 2) / RADIANS;
    if (inner > maxLock) {
      inner = maxLock;
      outer = Math.atan2(this.wheelbase, this.wheelbase / Math.tan(maxLock * RADIANS) + track) / RADIANS;
    }
    return angle > 0 ? { left: inner, right: outer } : { left: -outer, right: -inner };
  }
}
