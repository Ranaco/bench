/**
 * A car's driven wheels on the Board's 3D table: each TT motor's wheel on the end of its shaft, where the car has it
 * (car/make.ts), standing on the table as the chassis does on them (layout/boards.ts CHASSIS_DECK). The steering
 * axle's wheels are its own model's. In the board's units: millimetres times UNITS_PER_MM, y up.
 */
import * as THREE from 'three';
import type { WheelReading } from '@bench/engine';
import type { CarPlan } from '../../car/make';
import { wheelMesh, WHEEL_RADIUS } from '../car/wheel';
import { UNITS_PER_MM } from './scale';

export interface CarWheels {
  readonly root: THREE.Group;
  /** Turns each wheel as far as the car says it has turned. True if any moved. */
  turn(wheels: readonly WheelReading[]): boolean;
}

export function carWheels(plan: CarPlan): CarWheels {
  const root = new THREE.Group();
  root.scale.setScalar(UNITS_PER_MM);
  const { origin, forward, left } = plan.frame;
  // A wheel's own axle is its z: turned about the upright so z points to the car's left.
  const facing = Math.atan2(left.x, left.y);
  const spins = new Map<string, THREE.Group>();
  for (const wheel of plan.wheels) {
    if (wheel.role !== 'driven') continue;
    const at = { x: origin.x + (forward.x * wheel.at.x + left.x * wheel.at.y) * 1000, y: origin.y + (forward.y * wheel.at.x + left.y * wheel.at.y) * 1000 };
    const holder = new THREE.Group();
    holder.position.set(at.x, WHEEL_RADIUS, at.y);
    holder.rotation.y = facing;
    const spin = new THREE.Group();
    spin.add(wheelMesh());
    holder.add(spin);
    root.add(holder);
    spins.set(wheel.name, spin);
  }
  let last = '';
  return {
    root,
    turn(wheels) {
      const now = wheels.map((wheel) => wheel.turned.toFixed(2)).join(' ');
      if (now === last) return false;
      last = now;
      for (const wheel of wheels) {
        const spin = spins.get(wheel.name);
        if (spin) spin.rotation.z = -wheel.turned;
      }
      return true;
    },
  };
}
