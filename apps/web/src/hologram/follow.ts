import type { Eye } from './window';

/** How fast an eye is moving across and up, mm per second. */
export interface Speed {
  readonly x: number;
  readonly y: number;
}

/** The longest an eye is carried on along its speed, ms: past this it holds (a face that's lost shouldn't drift off). */
export const MOST_CARRIED = 60;

/**
 * The eye between camera frames. The phone's front camera gives 40 to 60 a second and the screen draws 60 or more,
 * so drawing only from the newest sample would step.
 *
 * With the app's speed for each sample (its smoothed speed, which is steady), the eye is carried on along it for up
 * to MOST_CARRIED ms. Without one (the pointer, in a desktop browser), along the line of the last two samples, for
 * at most `reach` of the time between them. That one guesses the speed from when samples arrive, which is uneven on
 * the phone, so it jitters there: the app's speed is what the phone uses.
 */
export class EyeFollow {
  private last: { readonly eye: Eye; readonly at: number; readonly speed?: Speed } | undefined;
  private before: { readonly eye: Eye; readonly at: number } | undefined;

  constructor(private readonly reach = 1.5) {}

  /** A new sample, at `at` ms, with how fast it's moving if that's known. */
  push(eye: Eye, at: number, speed?: Speed): void {
    this.before = this.last;
    this.last = { eye, at, speed };
  }

  /** Forget the samples so far: the next is taken as it comes (a face found again, somewhere else). */
  reset(): void {
    this.last = undefined;
    this.before = undefined;
  }

  /** Where the eye is at `now` ms; undefined before the first sample. */
  at(now: number): Eye | undefined {
    const { last, before } = this;
    if (!last) return undefined;
    if (last.speed) {
      const seconds = Math.min(Math.max(now - last.at, 0), MOST_CARRIED) / 1000;
      return { x: last.eye.x + last.speed.x * seconds, y: last.eye.y + last.speed.y * seconds, z: last.eye.z };
    }
    if (!before) return last.eye;
    const gap = last.at - before.at;
    if (gap <= 0) return last.eye;
    const ahead = Math.min(Math.max(now - last.at, 0), gap * this.reach) / gap;
    return {
      x: last.eye.x + (last.eye.x - before.eye.x) * ahead,
      y: last.eye.y + (last.eye.y - before.eye.y) * ahead,
      z: last.eye.z + (last.eye.z - before.eye.z) * ahead,
    };
  }
}
