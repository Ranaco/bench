import * as THREE from 'three';
import { ADAFRUIT_3763, STARTER_AXLE } from '@bench/engine';
import { box, cylinder } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d, type PieceInfo } from '../core/model';

/**
 * Bench's steering axle in 3D: its beam across, a knuckle at each end that the wheel turns on, an arm back from each
 * knuckle and the tie rod joining them, and two of Adafruit's 65 mm wheels. It faces +x (the way the car goes), its
 * left wheel towards −z (up the board, as its symbol has it), the wheels' axles 11.2 mm above its beam's underside:
 * as high as a TT motor's shaft over what it lies on (car/make.ts), so a car's four wheels stand level.
 */
export const AXLE_PIECES = ['beam', 'knuckles', 'rod', 'wheels'] as const;
export type AxlePiece = (typeof AXLE_PIECES)[number];

const DESIGN = 'Bench’s own design, drawn: no maker’s axle. Its track is what the simulation uses: 130 mm between the wheels’ middles.';

export const AXLE_INFO: Readonly<Record<AxlePiece, PieceInfo>> = {
  beam: { name: 'Beam', does: 'Holds the two knuckles the width of the car apart, and is fixed to the chassis.', source: DESIGN },
  knuckles: {
    name: 'Knuckles',
    does: 'Each front wheel turns on one, about an upright pin, so it can point left or right. An arm sticks back from each.',
    source: DESIGN,
  },
  rod: {
    name: 'Tie rod',
    does: 'Joins the two knuckles’ arms, so the wheels turn together. The servo’s arm pushes it one way or the other. Its arms set how much more the inner wheel turns on a bend (Ackermann): that’s your steer().',
    source: DESIGN,
  },
  wheels: {
    name: 'Wheels',
    does: 'Two free wheels: nothing drives them, they roll and steer. Their tyres grip sideways, which is what turns the car.',
    source: 'Adafruit 3763 (adafruit.com/product/3763): “Wheel body: 65 x 18mm”. Its spokes and tread aren’t published: drawn.',
  },
};

const MADE_OF: Readonly<Record<AxlePiece, FinishName>> = { beam: 'greyBody', knuckles: 'steel', rod: 'steel', wheels: 'whiteBody' };

export interface Axle3d extends Model3d<AxlePiece> {
  /** Turns each wheel, degrees: + to the car's left. */
  setSteer(left: number, right: number): void;
}

/** How high the wheels' axles are above the beam's underside, mm (a TT motor's shaft over what it lies on). */
const AXLE_HIGH = 11.2;

export function buildAxle(): Axle3d {
  const k = kit(AXLE_PIECES, MADE_OF, { beam: 0, knuckles: 8, rod: 16, wheels: 30 });
  const half = (STARTER_AXLE.track * 1000) / 2;
  const radius = ADAFRUIT_3763.radius * 1000;
  const wide = ADAFRUIT_3763.width * 1000;
  // The knuckles' pins, inside the wheels: each wheel turns about its own.
  const pin = half - wide / 2 - 6;
  const arm = 18;
  k.add('beam', box(10, 6, 2 * pin, 0, AXLE_HIGH, 0));
  const turners: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    // Each wheel, its knuckle and arm turn together about the knuckle's pin.
    const turner = new THREE.Group();
    turner.position.set(0, 0, side * pin);
    k.groups.knuckles.add(turner);
    turners.push(turner);
    const knuckle = new THREE.Mesh(k.own(cylinder(4, AXLE_HIGH - 7, AXLE_HIGH + 7)), k.materials.knuckles);
    const reach = new THREE.Mesh(k.own(box(arm, 3, 4, -arm / 2, AXLE_HIGH, 0)), k.materials.knuckles);
    const stub = new THREE.Mesh(k.own(box(3, 3, wide / 2 + 6, 0, AXLE_HIGH, side * (wide / 4 + 3))), k.materials.knuckles);
    const wheel = new THREE.Group();
    wheel.position.set(0, AXLE_HIGH, side * (half - pin));
    const rim = new THREE.Mesh(k.own(cylinder(radius - 3, -wide * 0.4, wide * 0.4, 0, 0, 40)), k.materials.wheels);
    const tread = new THREE.Mesh(k.own(cylinder(radius, -wide / 2, wide / 2, 0, 0, 48)), k.own(new THREE.MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.9 })));
    rim.rotation.x = Math.PI / 2;
    tread.rotation.x = Math.PI / 2;
    tread.scale.set(1, 0.98, 1);
    wheel.add(tread, rim);
    turner.add(knuckle, reach, stub, wheel);
    for (const mesh of [knuckle, reach, stub, rim, tread]) {
      k.owner.set(mesh, mesh === rim || mesh === tread ? 'wheels' : 'knuckles');
      k.pickables.push(mesh);
    }
  }
  k.add('rod', box(3, 3, 2 * pin, -arm, AXLE_HIGH, 0));
  const model = k.model([0, 0, 0], [], {});
  return {
    ...model,
    setSteer(left, right) {
      // + to the car's left: anticlockwise seen from above, a turn about +y.
      turners[0].rotation.y = (left * Math.PI) / 180;
      turners[1].rotation.y = (right * Math.PI) / 180;
    },
  };
}
