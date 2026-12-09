/**
 * A car on its wheels, on a flat floor, seen from above: Bench's own, small enough to read, and checked by its tests
 * (test/vehicle/). It moves on with the circuit, a step at a time, after the parts have settled: a motor's current has
 * just turned its shaft, and the car takes it from there.
 *
 * What it is:
 *   - A body that slides and turns on the floor (x, y and heading), with its mass and how hard it is to turn (its
 *     moment of inertia about its centre of mass). The floor is flat: nothing tips, bounces or leans.
 *   - Wheels, each touching the floor at one point. A tyre grips: it stops its wheel sliding sideways, and a driven
 *     one pushes the car along as its motor turns it. But only so hard: grip × the weight on it (the "friction
 *     circle"). Ask more of it than that and it slips, spinning on the spot or sliding sideways.
 *   - A driven wheel is on its motor's shaft, through the motor's gears. The motor's rotor, small as it is, turns 48
 *     times for each turn of a TT motor's wheel, so it is as hard to get going as a lot of car (its inertia × 48²):
 *     the wheel and its motor are one thing here, and what the floor does to one, the other feels.
 *   - Steered wheels turn by an angle something else works out (the steering axle, from its servo).
 *
 * How a step goes (settle):
 *   1. Each driven wheel takes up what its motor's current did to its shaft this step.
 *   2. The tyres: for each wheel, the push that would stop it slipping, within its grip, a few times round all the
 *      wheels so each sees what the others did (sequential impulses: they settle together, and stay steady at any
 *      step length).
 *   3. The car moves, and anything it ran into (a wall, a cone) pushes it back out.
 *   4. Each driven wheel's speed goes back to its motor, whose back-EMF the next step's circuit then sees.
 *
 * Units are SI throughout: metres, kilograms, seconds, radians. The car's own frame has x forwards and y to its left;
 * the floor's has x and y along it, with headings measured from x towards y.
 */

/** A point or a direction on the floor, or in the car's frame, m. */
export interface Vec {
  readonly x: number;
  readonly y: number;
}

/** Where the car is: its own frame's origin on the floor, m, and the way it faces, radians from the floor's x. */
export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly heading: number;
}

/** Standard gravity, m/s² (the 1901 CGPM's value). */
export const GRAVITY = 9.80665;

/** Times round all the wheels each step: enough for four wheels to agree to well under a millimetre a second. */
const PASSES = 8;

/**
 * How close counts as touching, m: a car resting against a wall is touching it, not in and out of it every step.
 * Bench's choice: half a millimetre.
 */
export const SKIN = 0.0005;

/** Slower than this into something, m/s, the car stops against it rather than bouncing (Bench's choice). */
const BOUNCES_FROM = 0.05;

/** Faster than this into something, m/s, counts as running into it (Bench's choice). */
const HITS_FROM = 0.05;

/**
 * Sliding faster than this over the floor, m/s, counts as slipping (Bench's choice): a tyre at its grip for a moment
 * (a step a hundred-millionth of a second long, just after a pin changes) isn't a wheel spinning.
 */
const SLIPPING_FROM = 0.005;

/** What a car needs of a motor that turns a wheel. Bench's Motor has these, and so does one you write. */
export interface WheelMotor {
  /** Its shaft's speed, rad/s: the car writes it back after each step. */
  speed: number;
  /** How far its shaft has turned, radians: kept in step with `speed`. */
  angle: number;
  readonly held: boolean;
  readonly spec: { readonly inertia: number };
}

/** A wheel's motor and gears. */
export interface Drive {
  readonly motor: WheelMotor;
  /** Turns of the motor's own shaft to one of the wheel's: its gears (48 for a TT motor). */
  readonly gearRatio: number;
  /** +1 if the motor turning forwards (its positive speed) rolls the car forwards; −1 if it's fitted facing the other way. */
  readonly sign: 1 | -1;
}

export interface WheelSpec {
  /** What to call it: its motor's label, or the axle's and a side. */
  readonly name: string;
  /** Where it touches the floor, in the car's frame, m. */
  readonly at: Vec;
  readonly radius: number;
  /** Its own, about its axle, kg·m²: without its motor's. */
  readonly inertia: number;
  /** The motor that turns it; none for a wheel that rolls freely. */
  readonly drive?: Drive;
  /** How far it's turned to steer right now, radians, + to the car's left; none for a wheel fixed straight ahead. */
  readonly steer?: () => number;
}

/** The floor under the car. */
export interface Floor {
  /** How hard a tyre can push along it, as a share of the weight on the tyre (the friction coefficient, μ). */
  readonly grip: number;
  /** What rolling costs, as a share of the weight on each wheel (the rolling resistance coefficient). */
  readonly rolling: number;
}

/** Something on the floor the car can run into. */
export interface Touch {
  /** The point of the car that touched, on the floor, m. */
  readonly point: Vec;
  /** Which way out: a unit vector pointing from the obstacle into where the car should be. */
  readonly normal: Vec;
  /** How far in it went, m. */
  readonly depth: number;
}

/** Whatever is on the floor besides the car: what it touches, given its outline on the floor. */
export interface Obstacles {
  readonly floor: Floor;
  touching(outline: readonly Vec[]): Touch[];
  /** How much of its speed into an obstacle the car keeps, bouncing off (0 to 1). */
  readonly bounce: number;
}

export interface VehicleSpec {
  readonly mass: number;
  /** Its centre of mass, car frame, m. */
  readonly centre: Vec;
  /** Its moment of inertia about a vertical axis through its centre of mass, kg·m². */
  readonly inertia: number;
  readonly wheels: readonly WheelSpec[];
  /** Its outline seen from above, car frame, m: a convex polygon. */
  readonly outline: readonly Vec[];
}

/** One wheel, as the last step left it. */
export interface WheelReading {
  readonly name: string;
  /** How fast it turns, rad/s: + rolls the car forwards. */
  readonly speed: number;
  /** How far it has turned, radians: for drawing it. */
  readonly turned: number;
  /** How far it's steered, radians, + to the left. */
  readonly steer: number;
  /** The weight on it, N. */
  readonly load: number;
  /** How fast its tyre slides over the floor, m/s: 0 while it grips. */
  readonly slip: number;
  /** True while it asks more of its tyre than the grip allows. */
  readonly slipping: boolean;
  /** The floor's push on the car through it, along the way it points, N. */
  readonly push: number;
}

const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
const turn = (v: Vec, cos: number, sin: number): Vec => ({ x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos });

/**
 * The weight on each wheel, N, standing still: shared between the front and back from where the centre of mass is,
 * then between left and right the same way. Steered wheels are the front. (A real car leans its weight back as it
 * speeds up and outwards in a turn; this one doesn't: a simplification.)
 */
export function wheelLoads(spec: Pick<VehicleSpec, 'mass' | 'centre' | 'wheels'>): number[] {
  const weight = spec.mass * GRAVITY;
  const front = spec.wheels.map((_, i) => i).filter((i) => spec.wheels[i].steer !== undefined);
  const back = spec.wheels.map((_, i) => i).filter((i) => spec.wheels[i].steer === undefined);
  const loads = spec.wheels.map(() => 0);
  const mean = (list: number[], of: (i: number) => number) => list.reduce((sum, i) => sum + of(i), 0) / list.length;
  const share = (a: number, b: number, at: number) => (a === b ? 0.5 : Math.min(1, Math.max(0, (at - b) / (a - b))));
  const split = (list: number[], total: number) => {
    if (list.length === 0) return;
    if (list.length !== 2) {
      for (const i of list) loads[i] = total / list.length;
      return;
    }
    const [a, b] = list;
    const onA = share(spec.wheels[a].at.y, spec.wheels[b].at.y, spec.centre.y);
    loads[a] = total * onA;
    loads[b] = total * (1 - onA);
  };
  if (front.length === 0 || back.length === 0) {
    split(spec.wheels.map((_, i) => i), weight);
    return loads;
  }
  const onFront = share(mean(front, (i) => spec.wheels[i].at.x), mean(back, (i) => spec.wheels[i].at.x), spec.centre.x);
  split(front, weight * onFront);
  split(back, weight * (1 - onFront));
  return loads;
}

/** A wheel's speed as its motor's shaft gives it, rad/s. */
const fromMotor = (drive: Drive) => (drive.sign * drive.motor.speed) / drive.gearRatio;

export class Vehicle {
  /** Where its centre of mass is on the floor, m. */
  private cx = 0;
  private cy = 0;
  /** The way it faces, radians. */
  heading = 0;
  /** Its centre of mass's velocity, m/s, along the floor's x and y. */
  vx = 0;
  vy = 0;
  /** How fast it turns, rad/s: + to the left. */
  spin = 0;
  /** How far its centre of mass has travelled since it was put down, m. */
  distance = 0;
  /** Times it has run into something since it was put down. */
  hits = 0;
  /** True while it's pressed against something. */
  touching = false;

  private loads: number[] = [];
  private wheelSpeeds: number[] = [];
  private turned: number[] = [];
  private slips: number[] = [];
  private slipping: boolean[] = [];
  private pushes: number[] = [];
  private steers: number[] = [];
  /** Each driven wheel's motor speed as this car last left it: what the motor did since is its own current's work. */
  private told: number[] = [];

  constructor(
    private spec: VehicleSpec,
    private world: Obstacles,
    private start: Pose = { x: 0, y: 0, heading: 0 },
  ) {
    this.rebuild(spec);
    this.reset(start);
  }

  /** Where it is: its own frame's origin, and the way it faces. */
  get pose(): Pose {
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    const c = turn(this.spec.centre, cos, sin);
    return { x: this.cx - c.x, y: this.cy - c.y, heading: this.heading };
  }

  /** How fast it's going the way it faces, m/s: − backwards. */
  get speed(): number {
    return this.vx * Math.cos(this.heading) + this.vy * Math.sin(this.heading);
  }

  get wheels(): WheelReading[] {
    return this.spec.wheels.map((wheel, i) => ({
      name: wheel.name,
      speed: this.wheelSpeeds[i],
      turned: this.turned[i],
      steer: this.steers[i],
      load: this.loads[i],
      slip: this.slips[i],
      slipping: this.slipping[i],
      push: this.pushes[i],
    }));
  }

  /** The car as it is now, built again (a part added, moved or swapped): where it is and how it's moving stay. */
  rebuild(spec: VehicleSpec): void {
    const where = this.spec === spec ? undefined : this.pose;
    const old = new Map(this.spec.wheels.map((wheel, i) => [wheel.name, i]));
    const keep = (list: readonly number[], name: string) => {
      const was = old.get(name);
      return was === undefined ? 0 : (list[was] ?? 0);
    };
    // A wheel new to the car turns as its motor already was.
    const wheelSpeeds = spec.wheels.map((wheel) => (old.has(wheel.name) || !wheel.drive ? keep(this.wheelSpeeds, wheel.name) : fromMotor(wheel.drive)));
    const turned = spec.wheels.map((wheel) => keep(this.turned, wheel.name));
    this.spec = spec;
    this.loads = wheelLoads(spec);
    this.wheelSpeeds = wheelSpeeds;
    this.turned = turned;
    this.slips = spec.wheels.map(() => 0);
    this.slipping = spec.wheels.map(() => false);
    this.pushes = spec.wheels.map(() => 0);
    this.steers = spec.wheels.map((wheel) => wheel.steer?.() ?? 0);
    this.told = spec.wheels.map((wheel) => wheel.drive?.motor.speed ?? 0);
    if (where) this.place(where);
  }

  /** Puts it down at `pose` (where it started, unless given), standing still, its motors stopped. */
  reset(pose: Pose = this.start): void {
    this.start = pose;
    this.place(pose);
    this.vx = 0;
    this.vy = 0;
    this.spin = 0;
    this.distance = 0;
    this.hits = 0;
    this.touching = false;
    this.wheelSpeeds = this.spec.wheels.map(() => 0);
    this.slips = this.spec.wheels.map(() => 0);
    this.slipping = this.spec.wheels.map(() => false);
    this.pushes = this.spec.wheels.map(() => 0);
    for (const wheel of this.spec.wheels) if (wheel.drive) wheel.drive.motor.speed = 0;
    this.told = this.spec.wheels.map(() => 0);
  }

  private place(pose: Pose): void {
    const cos = Math.cos(pose.heading);
    const sin = Math.sin(pose.heading);
    const c = turn(this.spec.centre, cos, sin);
    this.cx = pose.x + c.x;
    this.cy = pose.y + c.y;
    this.heading = pose.heading;
  }

  /** A driven wheel and its motor's rotor, as one: how hard they are to turn, at the wheel, kg·m². */
  private static wheelInertia(wheel: WheelSpec): number {
    const drive = wheel.drive;
    return wheel.inertia + (drive ? drive.motor.spec.inertia * drive.gearRatio * drive.gearRatio : 0);
  }

  /** Moves on `dt` seconds. */
  settle(dt: number): void {
    if (dt <= 0) return;
    const { mass, inertia, wheels } = this.spec;
    const grip = this.world.floor.grip;
    const rolling = this.world.floor.rolling;

    // 1. What each motor's current did to its shaft this step, taken up by its wheel (and the rotor with it).
    for (let i = 0; i < wheels.length; i++) {
      const drive = wheels[i].drive;
      if (!drive) continue;
      if (drive.motor.held) {
        this.wheelSpeeds[i] = 0;
        continue;
      }
      const rotor = drive.motor.spec.inertia;
      const kick = (drive.sign * (drive.motor.speed - this.told[i]) * rotor * drive.gearRatio) / Vehicle.wheelInertia(wheels[i]);
      this.wheelSpeeds[i] += kick;
    }

    // 2. The tyres.
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    const arms = wheels.map((wheel) => turn({ x: wheel.at.x - this.spec.centre.x, y: wheel.at.y - this.spec.centre.y }, cos, sin));
    this.steers = wheels.map((wheel) => wheel.steer?.() ?? 0);
    const along = this.steers.map((steer) => ({ x: Math.cos(this.heading + steer), y: Math.sin(this.heading + steer) }));
    const across = along.map((t) => ({ x: -t.y, y: t.x }));
    const velocityAt = (r: Vec): Vec => ({ x: this.vx - this.spin * r.y, y: this.vy + this.spin * r.x });
    const push = (r: Vec, impulse: Vec) => {
      this.vx += impulse.x / mass;
      this.vy += impulse.y / mass;
      this.spin += cross(r, impulse) / inertia;
    };
    /** How much the car's own motion at `r` along `dir` changes for one N·s there. */
    const give = (r: Vec, dir: Vec) => 1 / mass + cross(r, dir) ** 2 / inertia;

    // Rolling costs a little at every wheel, never more than stops it.
    for (let i = 0; i < wheels.length; i++) {
      const t = along[i];
      const v = velocityAt(arms[i]);
      const forwards = v.x * t.x + v.y * t.y;
      if (forwards === 0 || rolling === 0) continue;
      const most = Math.abs(forwards) / give(arms[i], t);
      const cost = Math.min(rolling * this.loads[i] * dt, most) * -Math.sign(forwards);
      push(arms[i], { x: t.x * cost, y: t.y * cost });
    }

    const pushed = wheels.map(() => ({ along: 0, across: 0 }));
    const wanted = wheels.map(() => false);
    for (let pass = 0; pass < PASSES; pass++) {
      for (let i = 0; i < wheels.length; i++) {
        const wheel = wheels[i];
        const r = arms[i];
        const t = along[i];
        const n = across[i];
        const v = velocityAt(r);
        const sideways = v.x * n.x + v.y * n.y;
        const forwards = v.x * t.x + v.y * t.y;
        const held = wheel.drive?.motor.held === true;
        const driven = wheel.drive !== undefined && !held;
        const turning = driven ? Vehicle.wheelInertia(wheel) : 0;
        // Sideways, every tyre grips. Along, a driven tyre holds the floor to its rim's speed, a held one to standing
        // still; a free one just rolls.
        let wantAcross = -sideways / give(r, n);
        let wantAlong = 0;
        if (driven) wantAlong = -(forwards - this.wheelSpeeds[i] * wheel.radius) / (give(r, t) + wheel.radius ** 2 / turning);
        else if (held) wantAlong = -forwards / give(r, t);
        // Within the friction circle: grip × the weight on it, for this step.
        let totalAlong = pushed[i].along + wantAlong;
        let totalAcross = pushed[i].across + wantAcross;
        const most = grip * this.loads[i] * dt;
        const asked = Math.hypot(totalAlong, totalAcross);
        wanted[i] = asked > most * (1 + 1e-9);
        if (wanted[i]) {
          totalAlong *= most / asked;
          totalAcross *= most / asked;
        }
        wantAlong = totalAlong - pushed[i].along;
        wantAcross = totalAcross - pushed[i].across;
        pushed[i] = { along: totalAlong, across: totalAcross };
        push(r, { x: t.x * wantAlong + n.x * wantAcross, y: t.y * wantAlong + n.y * wantAcross });
        // The floor pushes the car forwards as much as it holds the wheel back.
        if (driven) this.wheelSpeeds[i] -= (wantAlong * wheel.radius) / turning;
      }
    }

    // Each wheel's own state, for readings and drawing.
    for (let i = 0; i < wheels.length; i++) {
      const wheel = wheels[i];
      const v = velocityAt(arms[i]);
      const forwards = v.x * along[i].x + v.y * along[i].y;
      const sideways = v.x * across[i].x + v.y * across[i].y;
      if (!wheel.drive) this.wheelSpeeds[i] = forwards / wheel.radius;
      this.slips[i] = Math.hypot(forwards - this.wheelSpeeds[i] * wheel.radius, sideways);
      this.slipping[i] = wanted[i] && this.slips[i] > SLIPPING_FROM;
      this.pushes[i] = pushed[i].along / dt;
      this.turned[i] += this.wheelSpeeds[i] * dt;
    }

    // 3. It moves, and comes back out of anything it ran into.
    this.cx += this.vx * dt;
    this.cy += this.vy * dt;
    this.heading += this.spin * dt;
    this.distance += Math.hypot(this.vx, this.vy) * dt;
    this.collide();

    // 4. Back to the motors.
    for (let i = 0; i < wheels.length; i++) {
      const drive = wheels[i].drive;
      if (!drive) continue;
      if (drive.motor.held) {
        this.told[i] = drive.motor.speed;
        continue;
      }
      const before = drive.motor.speed;
      drive.motor.speed = drive.sign * this.wheelSpeeds[i] * drive.gearRatio;
      drive.motor.angle += (drive.motor.speed - before) * dt;
      this.told[i] = drive.motor.speed;
    }
  }

  /** Its outline on the floor, m. */
  outline(): Vec[] {
    const { x, y, heading } = this.pose;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    return this.spec.outline.map((corner) => {
      const at = turn(corner, cos, sin);
      return { x: x + at.x, y: y + at.y };
    });
  }

  private collide(): void {
    const touches = this.world.touching(this.outline());
    const was = this.touching;
    this.touching = touches.length > 0;
    let struck = false;
    for (const touch of touches) {
      const r = { x: touch.point.x - this.cx, y: touch.point.y - this.cy };
      const n = touch.normal;
      // Out of it first, all the way.
      if (touch.depth > 0) {
        this.cx += n.x * touch.depth;
        this.cy += n.y * touch.depth;
      }
      const v = { x: this.vx - this.spin * r.y, y: this.vy + this.spin * r.x };
      const into = v.x * n.x + v.y * n.y;
      if (into >= 0) continue;
      const bounce = -into > BOUNCES_FROM ? this.world.bounce : 0;
      const impulse = (-(1 + bounce) * into) / (1 / this.spec.mass + cross(r, n) ** 2 / this.spec.inertia);
      this.vx += (n.x * impulse) / this.spec.mass;
      this.vy += (n.y * impulse) / this.spec.mass;
      this.spin += (cross(r, n) * impulse) / this.spec.inertia;
      if (-into > HITS_FROM) struck = true;
    }
    if (struck && !was) this.hits++;
  }
}

