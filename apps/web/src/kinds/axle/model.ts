import type { AxleModel } from '@bench/engine';
import { MM_PER_UNIT } from '../../three/board/scale';
import { defineKind } from '../kind';

/** Drawing units in a millimetre: the axle is drawn at its true size, as a circuit board is. */
const UNITS = 1 / MM_PER_UNIT;

/**
 * Its sizes on the board, drawing units, from Bench's starter axle (130 mm between its wheels' middles) and its
 * wheels (Adafruit's 3763: 65 mm across, 18 mm wide). It faces +x: its left wheel is up the screen (−y), its right
 * one down, as a car driving to the right has them.
 */
export const AXLE_DRAWN = {
  halfTrack: (0.13 / 2) * 1000 * UNITS,
  wheelLength: 65 * UNITS,
  wheelWidth: 18 * UNITS,
} as const;

export const axle = defineKind<AxleModel>({
  kind: 'axle',
  name: 'Steering axle',
  tile: 'Steering axle',
  blurb: 'A car’s front axle: two wheels on pivots, turned together by a servo’s arm through a link. Put it on a chassis, at the front',
  group: 'output',
  aliases: ['axle', 'steering', 'front wheels', 'wheels', 'car', 'ackermann', 'knuckle', 'tie rod'],
  // All mechanical: nothing to wire. The servo that turns it is the one on the same car.
  pins: [],
  box: {
    x: -AXLE_DRAWN.wheelLength / 2,
    y: -AXLE_DRAWN.halfTrack - AXLE_DRAWN.wheelWidth / 2,
    width: AXLE_DRAWN.wheelLength,
    height: 2 * AXLE_DRAWN.halfTrack + AXLE_DRAWN.wheelWidth,
  },
  defaults: {},
  modules: ['axle'],
  create: (label, _nodes, _props, code) => new code.axle(label),
  // Its wheels' angles, and the servo's arm that sets them (linked by the car it's on: sim/car.ts).
  read: ({ part, written, failed }) => {
    if (!written || failed) return { axle: undefined };
    return { axle: { left: part.left, right: part.right, servoAngle: part.servo(), wheelbase: part.wheelbase * 1000 } };
  },
});
