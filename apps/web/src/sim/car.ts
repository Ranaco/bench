/**
 * The car on the board, simulated: the chassis and what rides on it (car/make.ts) made into the engine's Vehicle,
 * which moves on with the circuit, a step at a time, after the parts have settled: its motors' currents turn its
 * wheels, its servo turns its steering, and the floor pushes back.
 *
 * The car drives on a floor of its own, the arena: a room with a cone in it. Where it is there is never saved: drive
 * it, and the board's undo doesn't see it; Reset puts it back where it started.
 */
import {
  Arena,
  BOUNCE,
  room,
  Vehicle,
  WOODEN_FLOOR,
  type ArenaSpec,
  type AxleModel,
  type Circuit,
  type MotorModel,
  type Pose,
  type ServoModel,
  type VehicleSpec,
  type WheelReading,
  type WheelSpec,
} from '@bench/engine';
import { ADAFRUIT_3763 } from '@bench/engine';
import type { Board } from '../builder/board';
import { carOf, type CarPlan } from '../car/make';
import type { LivePart } from './live';

/**
 * The room the car drives in: 3 × 2 m, its floor wooden, and a cone 1.1 m along from where the car starts and
 * 0.35 m to its left, out of its way driving straight, with room to go round it (all Bench's choice).
 */
export const ARENA: ArenaSpec = {
  floor: WOODEN_FLOOR,
  walls: room(3, 2),
  cones: [{ at: { x: 1.6, y: 1.35 }, radius: 0.04 }],
  bounce: BOUNCE,
};

/** Where the car starts, its chassis's middle on the floor, facing along the room. */
export const START: Pose = { x: 0.5, y: 1, heading: 0 };

/** What the car has done since it was last put down: what a lesson's checks look back on. */
export interface Course {
  /** The most it has gone round the cone, either way, radians: π is half way round it, 2π all the way. */
  readonly round: number;
  /** How far it is from where it started, m. */
  readonly fromStart: number;
}

const RADIANS = Math.PI / 180;

/** The car, as the board's snapshot reads it. */
export interface VehicleReading {
  /** Whether it's on its wheels and can move: a steering axle and at least one driven wheel. */
  readonly drives: boolean;
  /** Why it can't drive, or what it lacks: in plain words. */
  readonly problems: readonly string[];
  /** Where its chassis's middle is on the floor, m, and the way it faces, radians (anticlockwise from the room's x). */
  readonly pose: Pose;
  /** How fast it's going the way it faces, m/s (− backwards), and turning, rad/s (+ to its left). */
  readonly speed: number;
  readonly spin: number;
  /** How far it has gone since it was last put down, m, and how many times it has run into something. */
  readonly distance: number;
  readonly hits: number;
  readonly touching: boolean;
  readonly wheels: readonly WheelReading[];
  /** All it weighs, kg. */
  readonly mass: number;
  readonly course: Course;
}

export class CarLink {
  private vehicle: Vehicle | undefined;
  private planned: CarPlan | undefined;
  /** Counts each Vehicle made: a car taken apart and made again is a new one. */
  private made = 0;
  /** How far round the cone it has gone since it was put down (radians, + anticlockwise), and the most either way. */
  private swept = 0;
  private most = 0;
  private lastBearing: number | undefined;

  constructor(private readonly circuit: Circuit) {}

  /** The car the board makes now, as last linked: undefined with no chassis. */
  get plan(): CarPlan | undefined {
    return this.planned;
  }

  /**
   * Builds the car again from the board and its live parts: after any change, since a rebuilt part is a new one. Where
   * it is and how it's moving stay.
   */
  link(board: Board | undefined, parts: ReadonlyMap<string, LivePart>): void {
    const plan = board ? carOf(board) : undefined;
    this.planned = plan;
    // Every axle's servo and wheelbase come from its car: one not on a car points straight ahead.
    for (const live of parts.values()) {
      if (live.doc.kind !== 'axle') continue;
      const axle = live.part as AxleModel;
      if (plan?.axle === live.doc.id) {
        const servo = plan.servo ? (parts.get(plan.servo)?.part as ServoModel | undefined) : undefined;
        axle.servo = servo ? () => servo.angle : () => undefined;
        axle.wheelbase = plan.wheelbase;
      } else axle.servo = () => undefined;
    }
    const spec = plan && specOf(plan, parts);
    if (!spec) {
      if (this.vehicle) this.circuit.removeMechanism(this.vehicle);
      this.vehicle = undefined;
      return;
    }
    if (this.vehicle) this.vehicle.rebuild(spec);
    else {
      this.vehicle = new Vehicle(spec, new Arena(ARENA), START);
      this.made++;
      this.circuit.addMechanism(this.vehicle);
    }
  }

  /**
   * What the car is made of, as far as going back in time goes: which car, and its wheels (which parts drive or steer
   * them). Moving a part on it, or adding one, doesn't change it; taking a wheel off, or the chassis, does.
   */
  get makeup(): string {
    if (!this.vehicle || !this.planned) return 'none';
    return `${String(this.made)}:${this.planned.wheels.map((wheel) => `${wheel.name}/${wheel.part}/${wheel.role}`).join(',')}`;
  }

  /** Where the car is on the floor now: where it started until it's driven; undefined with no car. */
  get pose(): Pose | undefined {
    return this.planned ? (this.vehicle?.pose ?? START) : undefined;
  }

  /** Puts the car back where it started, standing still. */
  reset(): void {
    this.vehicle?.reset(START);
    this.swept = 0;
    this.most = 0;
    this.lastBearing = undefined;
  }

  /** Follows the car round the cone, from where it was last seen to where it is now (a frame apart: a few cm). */
  private follow(pose: Pose): void {
    const cone = ARENA.cones[0];
    const bearing = Math.atan2(pose.y - cone.at.y, pose.x - cone.at.x);
    if (this.lastBearing !== undefined) {
      let turned = bearing - this.lastBearing;
      if (turned > Math.PI) turned -= 2 * Math.PI;
      if (turned < -Math.PI) turned += 2 * Math.PI;
      this.swept += turned;
      this.most = Math.max(this.most, Math.abs(this.swept));
    }
    this.lastBearing = bearing;
  }

  reading(): VehicleReading | undefined {
    const plan = this.planned;
    if (!plan) return undefined;
    const car = this.vehicle;
    const pose = car?.pose ?? START;
    this.follow(pose);
    return {
      drives: car !== undefined,
      problems: plan.problems,
      pose,
      speed: car?.speed ?? 0,
      spin: car?.spin ?? 0,
      distance: car?.distance ?? 0,
      hits: car?.hits ?? 0,
      touching: car?.touching ?? false,
      wheels: car?.wheels ?? [],
      mass: plan.mass,
      course: { round: this.most, fromStart: Math.hypot(pose.x - START.x, pose.y - START.y) },
    };
  }
}

/** The engine's car, from the plan and the live parts: undefined if it can't stand on its wheels and drive. */
function specOf(plan: CarPlan, parts: ReadonlyMap<string, LivePart>): VehicleSpec | undefined {
  const axle = plan.axle ? (parts.get(plan.axle)?.part as AxleModel | undefined) : undefined;
  const wheels: WheelSpec[] = [];
  for (const wheel of plan.wheels) {
    const base = { name: wheel.name, at: wheel.at, radius: ADAFRUIT_3763.radius, inertia: ADAFRUIT_3763.inertia };
    if (wheel.role === 'steered') {
      if (!axle) continue;
      wheels.push({ ...base, steer: () => (wheel.side === 'left' ? axle.left : axle.right) * RADIANS });
      continue;
    }
    const motor = parts.get(wheel.part)?.part as MotorModel | undefined;
    if (!motor) continue;
    wheels.push({ ...base, drive: { motor, gearRatio: motor.spec.gearRatio ?? 1, sign: wheel.sign } });
  }
  const driven = wheels.filter((wheel) => wheel.drive !== undefined).length;
  const steered = wheels.filter((wheel) => wheel.steer !== undefined).length;
  if (driven === 0 || steered === 0) return undefined;
  return { mass: plan.mass, centre: plan.centre, inertia: plan.inertia, wheels, outline: plan.outline };
}
