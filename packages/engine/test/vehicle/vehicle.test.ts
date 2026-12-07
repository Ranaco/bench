/**
 * A car on its wheels (src/vehicle/vehicle.ts): two TT motors on the back wheels, a steering axle's two wheels at the
 * front, on Bench's wooden floor. Each check is against what the parts' own numbers say it must do.
 */
import { describe, expect, it } from 'vitest';
import {
  ADAFRUIT_3763,
  ADAFRUIT_3777_TT,
  Arena,
  Battery,
  BOUNCE,
  Circuit,
  GRAVITY,
  GROUND,
  Motor,
  room,
  SteeringAxle,
  TICK,
  Vehicle,
  wheelLoads,
  WOODEN_FLOOR,
  type Cone,
  type Pose,
  type VehicleSpec,
  type Wall,
} from '../../src/index';

const WHEEL = ADAFRUIT_3763;
const TT = ADAFRUIT_3777_TT;
const GEARS = TT.gearRatio ?? 48;
const WHEELBASE = 0.15;
const TRACK = 0.13;
/** About what the Lesson 11 car weighs, kg: two TT motors, four wheels, a servo, four AAs, an ESP32, a breadboard, the plate. */
const MASS = 0.38;
const CENTRE = { x: 0.07, y: 0 };
/** A box 230 × 170 mm turning about its middle: m (a² + b²) ÷ 12. */
const INERTIA = (MASS * (0.23 ** 2 + 0.17 ** 2)) / 12;
const OUTLINE = [
  { x: -0.04, y: -0.085 },
  { x: 0.19, y: -0.085 },
  { x: 0.19, y: 0.085 },
  { x: -0.04, y: 0.085 },
];

interface Rig {
  readonly volts?: number;
  /** The servo's arm, degrees: 90 is straight ahead. */
  readonly arm?: number;
  readonly walls?: readonly Wall[];
  readonly cones?: readonly Cone[];
  readonly start?: Pose;
}

/** The car, its two motors straight across a battery, on the floor. `run(seconds)` moves it on. */
function rig({ volts = 6, arm = 90, walls = [], cones = [], start = { x: 0.5, y: 1, heading: 0 } }: Rig = {}) {
  const c = new Circuit();
  const plus = c.node('+');
  const battery = c.add(new Battery('B1', plus, GROUND, volts, 0.001));
  const left = c.add(new Motor('M1', plus, GROUND, TT));
  const right = c.add(new Motor('M2', plus, GROUND, TT));
  const axle = c.add(new SteeringAxle('A1'));
  axle.wheelbase = WHEELBASE;
  axle.servo = () => arm;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const spec: VehicleSpec = {
    mass: MASS,
    centre: CENTRE,
    inertia: INERTIA,
    outline: OUTLINE,
    wheels: [
      { name: 'M1', at: { x: 0, y: TRACK / 2 }, radius: WHEEL.radius, inertia: WHEEL.inertia, drive: { motor: left, gearRatio: GEARS, sign: 1 } },
      { name: 'M2', at: { x: 0, y: -TRACK / 2 }, radius: WHEEL.radius, inertia: WHEEL.inertia, drive: { motor: right, gearRatio: GEARS, sign: 1 } },
      { name: 'A1 left', at: { x: WHEELBASE, y: TRACK / 2 }, radius: WHEEL.radius, inertia: WHEEL.inertia, steer: () => radians(axle.left) },
      { name: 'A1 right', at: { x: WHEELBASE, y: -TRACK / 2 }, radius: WHEEL.radius, inertia: WHEEL.inertia, steer: () => radians(axle.right) },
    ],
  };
  const car = c.addMechanism(new Vehicle(spec, new Arena({ floor: WOODEN_FLOOR, walls, cones, bounce: BOUNCE }), start));
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += TICK) expect(c.step(TICK).converged).toBe(true);
  };
  return { c, battery, left, right, axle, car, spec, run };
}

/** The car's speed at the middle of its back axle, m/s, along the way it faces, and how fast it turns. */
function atBackAxle(car: Vehicle) {
  const { heading } = car.pose;
  const r = { x: -CENTRE.x * Math.cos(heading), y: -CENTRE.x * Math.sin(heading) };
  const v = { x: car.vx - car.spin * r.y, y: car.vy + car.spin * r.x };
  return Math.hypot(v.x, v.y);
}

describe('A car on its wheels', () => {
  it('shares its weight between its wheels from where its centre of mass is', () => {
    const { spec } = rig();
    const loads = wheelLoads(spec);
    const weight = MASS * GRAVITY;
    expect(loads.reduce((a, b) => a + b)).toBeCloseTo(weight, 9);
    // 70 mm of the 150 mm from the back axle: 70/150 of it on the front.
    expect(loads[2] + loads[3]).toBeCloseTo((weight * CENTRE.x) / WHEELBASE, 9);
    expect(loads[0]).toBeCloseTo(loads[1], 9);
  });

  it('stays where it is put with nothing turning its wheels', () => {
    const { car, run } = rig({ volts: 0 });
    run(1);
    expect(car.distance).toBeLessThan(1e-9);
    expect(car.pose.x).toBeCloseTo(0.5, 9);
  });

  it('drives straight, at the speed its motors can turn its wheels against what the car costs them', () => {
    const volts = 6;
    const { car, left, run } = rig({ volts });
    run(3);
    // Each motor turns its wheel against its own friction and half the rolling cost of the whole car.
    const rolling = (WOODEN_FLOOR.rolling * MASS * GRAVITY * WHEEL.radius) / GEARS / 2;
    const amps = (TT.frictionTorque + rolling) / TT.torquePerAmp;
    const shaft = (volts - amps * TT.ohms) / TT.torquePerAmp;
    const expected = (shaft / GEARS) * WHEEL.radius;
    expect(car.speed).toBeGreaterThan(0.5);
    expect(Math.abs(car.speed / expected - 1)).toBeLessThan(0.01);
    expect(Math.abs(left.amps / amps - 1)).toBeLessThan(0.02);
    // Straight to within a thousandth of a degree: the tyres are settled one after another each step, and that
    // leaves a drift far smaller than any two real motors' difference.
    expect(Math.abs(car.pose.heading)).toBeLessThan(2e-5);
    expect(Math.abs(car.pose.y - 1)).toBeLessThan(1e-5);
    expect(car.wheels.some((wheel) => wheel.slipping)).toBe(false);
  });

  it('goes round the point its steering says: the wheelbase ÷ tan of the angle, from the back axle’s middle', () => {
    const arm = 110;
    const { car, run } = rig({ volts: 3, arm });
    run(3);
    const radius = atBackAxle(car) / Math.abs(car.spin);
    const expected = WHEELBASE / Math.tan(((arm - 90) * Math.PI) / 180);
    expect(car.spin).toBeGreaterThan(0);
    expect(Math.abs(radius / expected - 1)).toBeLessThan(0.03);
  });

  it('coasts to a stop in as far as its motors’ friction and rolling allow, once the power is cut', () => {
    const { c, battery, car, run } = rig({ volts: 6 });
    run(2);
    const v0 = car.speed;
    const from = car.distance;
    c.remove(battery);
    run(2);
    expect(Math.abs(car.speed)).toBeLessThan(1e-6);
    // Both motors' friction, through their gears to the floor, and rolling at every wheel, slow the car, its wheels
    // and both motors' rotors (each as heavy as its inertia × 48² ÷ r²).
    const turning = TT.inertia * GEARS * GEARS + WHEEL.inertia;
    const heavy = MASS + (2 * turning) / WHEEL.radius ** 2;
    const force = (2 * TT.frictionTorque * GEARS) / WHEEL.radius + WOODEN_FLOOR.rolling * MASS * GRAVITY;
    const expected = (v0 * v0 * heavy) / (2 * force);
    expect(Math.abs((car.distance - from) / expected - 1)).toBeLessThan(0.03);
  });

  it('against a wall, spins its back wheels rather than stalling its motors', () => {
    const volts = 6;
    // Facing a wall 0.3 m ahead of its front.
    const { car, left, run } = rig({ volts, walls: room(1, 1), start: { x: 0.5, y: 0.5, heading: 0 } });
    run(3);
    expect(car.touching).toBe(true);
    expect(car.hits).toBeGreaterThanOrEqual(1);
    expect(Math.abs(car.speed)).toBeLessThan(0.01);
    const back = car.wheels.slice(0, 2);
    expect(back.every((wheel) => wheel.slipping)).toBe(true);
    // Each motor then pushes as hard as its tyre can, and no harder: friction plus grip × the weight on its wheel.
    const load = wheelLoads(rig().spec)[0];
    const amps = (TT.frictionTorque + (WOODEN_FLOOR.grip * load * WHEEL.radius) / GEARS) / TT.torquePerAmp;
    expect(Math.abs(left.amps / amps - 1)).toBeLessThan(0.02);
    expect(left.amps).toBeLessThan(volts / TT.ohms / 2);
  });

  it('draws its motors’ full stall current with its wheels held still', () => {
    const volts = 6;
    const { car, left, right, run } = rig({ volts });
    left.held = true;
    right.held = true;
    run(0.5);
    expect(car.distance).toBeLessThan(1e-9);
    expect(left.amps).toBeCloseTo(volts / (TT.ohms + 2 * 0.001), 2);
  });

  it('runs into a cone and comes back off it, not through it', () => {
    const { car, run } = rig({ volts: 6, cones: [{ at: { x: 1.2, y: 1 }, radius: 0.04 }] });
    run(3);
    expect(car.hits).toBeGreaterThanOrEqual(1);
    const front = Math.max(...car.outline().map((corner) => corner.x));
    expect(front).toBeLessThan(1.2);
  });

  it('does the same thing every time', () => {
    const one = rig({ volts: 5, arm: 70 });
    const two = rig({ volts: 5, arm: 70 });
    one.run(2);
    two.run(2);
    expect(two.car.pose).toEqual(one.car.pose);
  });
});
