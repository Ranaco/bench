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

/** The room the car drives in: 3 × 2 m, its floor wooden, a cone a metre and a bit in front of where it starts (all Bench's choice). */
export const ARENA: ArenaSpec = {
  floor: WOODEN_FLOOR,
  walls: room(3, 2),
  cones: [{ at: { x: 1.8, y: 1 }, radius: 0.04 }],
  bounce: BOUNCE,
};

/** Where the car starts, its chassis's middle on the floor, facing along the room. */
export const START: Pose = { x: 0.6, y: 1, heading: 0 };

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
}

export class CarLink {
  private vehicle: Vehicle | undefined;
  private planned: CarPlan | undefined;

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
      this.circuit.addMechanism(this.vehicle);
    }
  }

  /** Puts the car back where it started, standing still. */
  reset(): void {
    this.vehicle?.reset(START);
  }

  reading(): VehicleReading | undefined {
    const plan = this.planned;
    if (!plan) return undefined;
    const car = this.vehicle;
    return {
      drives: car !== undefined,
      problems: plan.problems,
      pose: car?.pose ?? START,
      speed: car?.speed ?? 0,
      spin: car?.spin ?? 0,
      distance: car?.distance ?? 0,
      hits: car?.hits ?? 0,
      touching: car?.touching ?? false,
      wheels: car?.wheels ?? [],
      mass: plan.mass,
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
