import type * as THREE from 'three';

/** One place the pointer's ray meets a mesh, and how far along the ray that is. */
export interface Meeting {
  readonly object: THREE.Object3D;
  readonly distance: number;
}

/**
 * How much shorter along the ray a piece has to be than the piece round it to count as inside that one, and not as
 * a skin on it: a resistor's carbon film is as long along any ray as the rod it coats, give or take a few hundredths
 * of a millimetre, and pointing at the film should find the film.
 */
const WELL_INSIDE = 0.9;

/**
 * Looking through a part (x-ray), which of the meshes inside it the pointer is on. `meetings` is every place the
 * pointer's ray meets one of those meshes, going in and coming out (they have to be drawn two-sided for that, as
 * the x-ray's finishes are).
 *
 * It's the nearest one, and then whatever lies within that one along the ray, and within that, as far in as it goes.
 * So a cell's collector pin is reached through its zinc, and the zinc through the ring round it; a motor's magnet
 * through the coil that turns round it; and each outer one wherever the one inside it isn't under the pointer. Two
 * things one behind the other, neither inside the other, give the nearer.
 */
export function insideUnder(meetings: readonly Meeting[]): THREE.Object3D | undefined {
  // Each mesh's stretch of the ray: from where the ray first meets it to where it last does.
  const stretches = new Map<THREE.Object3D, { from: number; to: number }>();
  for (const { object, distance } of meetings) {
    const stretch = stretches.get(object);
    if (!stretch) stretches.set(object, { from: distance, to: distance });
    else {
      stretch.from = Math.min(stretch.from, distance);
      stretch.to = Math.max(stretch.to, distance);
    }
  }
  type Stretch = [THREE.Object3D, { from: number; to: number }];
  const nearestFirst: Stretch[] = [...stretches].sort((a, b) => a[1].from - b[1].from);
  let found: Stretch | undefined = nearestFirst.at(0);
  let innermost: THREE.Object3D | undefined;
  while (found) {
    const [object, around]: Stretch = found;
    innermost = object;
    found = nearestFirst.find(([other, stretch]) => other !== object && stretch.from >= around.from && stretch.to <= around.to && stretch.to - stretch.from < WELL_INSIDE * (around.to - around.from));
  }
  return innermost;
}
