import * as THREE from 'three';

/**
 * Gears for the insides of the parts that have them (the TT gear motor, the servo). A gear's size is its number of
 * teeth times its "module": that is how far across its pitch circle is, the circle two meshing gears roll on. Two
 * gears mesh when they share a module and their middles are half the sum of their pitch circles apart.
 *
 * These are drawings of gears: their teeth are plain wedges, not the curved shape real ones are cut to. What is
 * exact is how they turn: each by the ratio of its teeth to its neighbour's, the other way round.
 */

/** From a gear's middle to its pitch circle. */
export const pitchRadius = (teeth: number, module: number): number => (teeth * module) / 2;
/** From a gear's middle to the tips of its teeth. */
export const tipRadius = (teeth: number, module: number): number => pitchRadius(teeth, module) + module;
/** How far apart the middles of two meshing gears are. */
export const centresApart = (teethA: number, teethB: number, module: number): number => pitchRadius(teethA, module) + pitchRadius(teethB, module);

/** Where a tooth's flanks are, as shares of the angle from one tooth to the next: at its root, and at its tip. */
const FLANK = { root: 0.3, tip: 0.14 } as const;

/**
 * A spur gear: flat in the x–y plane about the origin, from z = 0 to z = `thick`, with a tooth centred on +x.
 * Give it a `bore` to leave a round hole through its middle.
 */
export function spurGear(teeth: number, module: number, thick: number, bore = 0): THREE.BufferGeometry {
  const pitch = (2 * Math.PI) / teeth;
  const root = pitchRadius(teeth, module) - 1.25 * module;
  const tip = tipRadius(teeth, module);
  const outline: THREE.Vector2[] = [];
  for (let tooth = 0; tooth < teeth; tooth++) {
    const at = tooth * pitch;
    for (const [radius, share] of [
      [root, -FLANK.root],
      [tip, -FLANK.tip],
      [tip, FLANK.tip],
      [root, FLANK.root],
    ] as const) {
      outline.push(new THREE.Vector2(radius * Math.cos(at + share * pitch), radius * Math.sin(at + share * pitch)));
    }
  }
  const shape = new THREE.Shape(outline);
  if (bore > 0) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, bore / 2, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 16 });
}

/**
 * How a gear turns as whatever drives its train turns: which way one of its teeth points when the drive is at 0,
 * and how many times it turns for each turn of the drive (negative: the other way).
 */
export interface Turning {
  readonly teeth: number;
  readonly rest: number;
  readonly rate: number;
}

/**
 * The turning of a gear with `teeth` teeth that meshes with `driver`, its middle in the direction `towards` from the
 * driver's (radians, counted the same way round as the turns are). It turns the other way, by the ratio of their
 * teeth, and has a gap where the driver has a tooth.
 */
export function meshedWith(driver: Turning, teeth: number, towards: number): Turning {
  const ratio = driver.teeth / teeth;
  return { teeth, rest: towards + Math.PI - Math.PI / teeth - (driver.rest - towards) * ratio, rate: -driver.rate * ratio };
}

/** Another gear on the same shaft as one whose turning is known, fixed to it: it turns with it. */
export const onShaftOf = (turning: Turning, teeth: number): Turning => ({ ...turning, teeth });

/** Which way a gear's tooth points when its drive is at `drive` radians. */
export const turnOf = (turning: Turning, drive: number): number => turning.rest + turning.rate * drive;
