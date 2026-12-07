/**
 * Where a car drives: a floor, the walls round it and cones on it, seen from above. Walls and cones don't move; the
 * car comes back out of them (see Vehicle.collide).
 */
import { SKIN, type Floor, type Obstacles, type Touch, type Vec } from './vehicle';

/** A straight wall, from one end to the other: the car's side is on the left, walking from `from` to `to`. */
export interface Wall {
  readonly from: Vec;
  readonly to: Vec;
}

/** A cone (or any round post), m. */
export interface Cone {
  readonly at: Vec;
  readonly radius: number;
}

export interface ArenaSpec {
  readonly floor: Floor;
  readonly walls: readonly Wall[];
  readonly cones: readonly Cone[];
  /** How much of its speed into a wall or a cone the car keeps, bouncing off (0 to 1). */
  readonly bounce: number;
}

/**
 * A wooden floor, as Bench guesses it for a rubber-tyred hobby wheel: no maker publishes these. Grip 0.7 and rolling
 * 0.02 are Bench's estimates; measure your own floor by tilting a board with the car on it until it slides (the
 * grip is the slope then: rise ÷ run).
 */
export const WOODEN_FLOOR: Floor = { grip: 0.7, rolling: 0.02 };

/** A bump off a wall or a cone keeps this much of the speed into it: Bench's estimate for a plastic car. */
export const BOUNCE = 0.3;

/** A room `width` × `depth` m with its corner at the origin: four walls, facing in. */
export function room(width: number, depth: number): Wall[] {
  const a = { x: 0, y: 0 };
  const b = { x: width, y: 0 };
  const c = { x: width, y: depth };
  const d = { x: 0, y: depth };
  return [
    { from: a, to: b },
    { from: b, to: c },
    { from: c, to: d },
    { from: d, to: a },
  ];
}

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;

/** The point of a segment nearest `p`. */
function nearestOn(a: Vec, b: Vec, p: Vec): Vec {
  const ab = { x: b.x - a.x, y: b.y - a.y };
  const length = dot(ab, ab);
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, dot({ x: p.x - a.x, y: p.y - a.y }, ab) / length));
  return { x: a.x + ab.x * t, y: a.y + ab.y * t };
}

/** True if `p` is inside the convex polygon `outline` (corners in either order). */
function inside(outline: readonly Vec[], p: Vec): boolean {
  let sign = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const side = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (side === 0) continue;
    if (sign === 0) sign = Math.sign(side);
    else if (Math.sign(side) !== sign) return false;
  }
  return true;
}

export class Arena implements Obstacles {
  constructor(readonly spec: ArenaSpec) {}

  get floor(): Floor {
    return this.spec.floor;
  }

  get bounce(): number {
    return this.spec.bounce;
  }

  touching(outline: readonly Vec[]): Touch[] {
    const touches: Touch[] = [];
    // A corner of the car through a wall.
    for (const wall of this.spec.walls) {
      const along = { x: wall.to.x - wall.from.x, y: wall.to.y - wall.from.y };
      const length = Math.hypot(along.x, along.y);
      if (length === 0) continue;
      const normal = { x: -along.y / length, y: along.x / length };
      for (const corner of outline) {
        const depth = -dot({ x: corner.x - wall.from.x, y: corner.y - wall.from.y }, normal);
        if (depth <= -SKIN) continue;
        const t = dot({ x: corner.x - wall.from.x, y: corner.y - wall.from.y }, along) / (length * length);
        // Only along the wall itself, and only a corner that came through it, not one far behind it.
        if (t < 0 || t > 1 || depth > 0.1) continue;
        touches.push({ point: corner, normal, depth });
      }
    }
    // A cone against the car's outline.
    for (const cone of this.spec.cones) {
      if (outline.length === 0) continue;
      let nearest = outline[0];
      let gap = Infinity;
      for (let i = 0; i < outline.length; i++) {
        const point = nearestOn(outline[i], outline[(i + 1) % outline.length], cone.at);
        const d = Math.hypot(point.x - cone.at.x, point.y - cone.at.y);
        if (d < gap) {
          gap = d;
          nearest = point;
        }
      }
      if (inside(outline, cone.at)) {
        // Right over it: out the shortest way, back past the edge nearest it.
        const out = { x: cone.at.x - nearest.x, y: cone.at.y - nearest.y };
        const d = Math.hypot(out.x, out.y) || 1;
        touches.push({ point: nearest, normal: { x: -out.x / d, y: -out.y / d }, depth: gap + cone.radius });
        continue;
      }
      if (gap >= cone.radius + SKIN) continue;
      const away = { x: nearest.x - cone.at.x, y: nearest.y - cone.at.y };
      const d = Math.hypot(away.x, away.y) || 1;
      touches.push({ point: nearest, normal: { x: away.x / d, y: away.y / d }, depth: cone.radius - gap });
    }
    return touches;
  }
}
