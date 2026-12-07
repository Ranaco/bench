/**
 * How Claude's hand moves from one place to another: as a hand does, along a gentle curve, quick in the middle and
 * easing in and out at the ends (a minimum-jerk profile, how people move a pointer), taking longer the further it goes.
 */
import type { Point } from '../../geometry';

/** How much slower or faster than a person each speed is (instant shows nothing). */
export const PACE: Readonly<Record<string, number>> = { slow: 1.6, normal: 1, fast: 0.45 };

/** How long a move of `distance` pixels takes at normal pace, ms: a short hop to a sweep across the board. */
export function moveMs(distance: number, pace = 1): number {
  return Math.min(900, Math.max(280, distance / 1.4)) * pace;
}

/** Minimum jerk: 0 to 1, with no sudden start or stop. */
export const ease = (t: number) => t * t * t * (10 - 15 * t + 6 * t * t);

/** A point on the way from `a` to `b`, `t` from 0 to 1, bowed a little to one side as a wrist's arc is. */
export function along(a: Point, b: Point, t: number): Point {
  const s = ease(Math.min(1, Math.max(0, t)));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  // The bow: a tenth of the way, at most 40 px, out to the left of the line, nothing at either end.
  const bow = Math.min(40, length * 0.1) * Math.sin(Math.PI * s);
  const nx = length > 0 ? -dy / length : 0;
  const ny = length > 0 ? dx / length : 0;
  return { x: a.x + dx * s + nx * bow, y: a.y + dy * s + ny * bow };
}
