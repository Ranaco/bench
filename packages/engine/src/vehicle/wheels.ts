/** Wheels for a car, as their makers give them, in Bench's units (m, kg, kg·m²). */

export interface WheelSize {
  /** What the maker calls it. */
  readonly model: string;
  readonly radius: number;
  /** How wide its tyre is. */
  readonly width: number;
  readonly mass: number;
  /** About its axle. */
  readonly inertia: number;
}

/** A solid disc's moment of inertia about its axle: m r² ÷ 2. */
const disc = (mass: number, radius: number) => (mass * radius * radius) / 2;

/**
 * Adafruit's thin white wheel for the TT motor (product 3763), which pushes onto its D-shaped shaft. Adafruit's page
 * gives "Wheel body: 65 x 18mm" and "Product Weight: 31.5g". Its inertia is Bench's estimate: a solid disc that size
 * and weight (a real one has its rubber at the rim, so a little more).
 */
export const ADAFRUIT_3763: WheelSize = {
  model: 'Adafruit 3763',
  radius: 0.065 / 2,
  width: 0.018,
  mass: 0.0315,
  inertia: disc(0.0315, 0.065 / 2),
};
