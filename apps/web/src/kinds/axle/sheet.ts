import { ADAFRUIT_3763, STARTER_AXLE } from '@bench/engine';
import { field, type SpecSheet } from '../sheet';

const MM = 1e-3;

export const AXLE_SHEET: SpecSheet = {
  maker: 'Bench',
  model: 'Steering axle',
  description:
    'A car’s front axle: two wheels on knuckles that pivot, a tie rod joining them, and a link from a servo’s arm. Bench’s own design, like a kit’s: its sizes are drawn, not a maker’s.',
  document: 'Bench’s own design; its wheels are Adafruit’s 3763 (adafruit.com/product/3763: “Wheel body: 65 x 18mm”, “Product Weight: 31.5g”)',
  sections: [
    {
      title: 'Steering',
      fields: [
        field('Between its wheels', STARTER_AXLE.track, 'mm', MM, 'estimate', 'Bench’s design: a hobby chassis about 130 mm wide.'),
        field('Wheel turn per degree of the servo’s arm', STARTER_AXLE.linkRatio, '', 1, 'estimate', 'Bench’s design: the servo’s arm and the knuckles’ arms the same length, so one to one.'),
        field('Furthest lock', STARTER_AXLE.maxLock, '°', 1, 'estimate', 'Bench’s design: the inner wheel stops here; the outer one, tied to it, a little short of it.'),
        field('Servo arm for straight ahead', STARTER_AXLE.straight, '°', 1, 'estimate', 'The middle of an SG90’s travel: fit the arm pointing straight across with the servo at 90°.'),
      ],
    },
    {
      title: 'Wheels',
      fields: [
        field('Across', ADAFRUIT_3763.radius * 2, 'mm', MM, 'datasheet', 'Adafruit 3763, “Wheel body: 65 x 18mm”.'),
        field('Wide', ADAFRUIT_3763.width, 'mm', MM, 'datasheet', 'Adafruit 3763.'),
        field('Weight', ADAFRUIT_3763.mass, 'g', 1e-3, 'datasheet', 'Adafruit 3763, “Product Weight: 31.5g”.'),
      ],
    },
  ],
};
