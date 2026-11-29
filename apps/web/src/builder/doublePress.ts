/**
 * Two presses on the same thing, soon after each other and close together: a double press. Worked out from the
 * presses themselves, so that it's the same for a mouse, a pen and a finger (a pointer press doesn't carry a click
 * count the way a mouse click does).
 */
export interface Press {
  /** When, ms: the event's own timestamp. */
  readonly at: number;
  readonly x: number;
  readonly y: number;
  /** What was pressed: a part's id. */
  readonly on: string;
}

/** How soon the second press has to come, ms, and how near the first, px. */
export const DOUBLE_PRESS_MS = 400;
export const DOUBLE_PRESS_PX = 8;

/** Whether `now` is the second press of a double press that `before` began. */
export function isDoublePress(before: Press | undefined, now: Press): boolean {
  if (before?.on !== now.on) return false;
  const waited = now.at - before.at;
  return waited >= 0 && waited < DOUBLE_PRESS_MS && Math.hypot(now.x - before.x, now.y - before.y) < DOUBLE_PRESS_PX;
}

/**
 * Takes each press in turn and says whether it completed a double press. The press after a double starts counting
 * again: three quick presses are one double and one single, not two doubles.
 */
export function doublePresses(): (press: Press) => boolean {
  let before: Press | undefined;
  return (press) => {
    const twice = isDoublePress(before, press);
    before = twice ? undefined : press;
    return twice;
  };
}
