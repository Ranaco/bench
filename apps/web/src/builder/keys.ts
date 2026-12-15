/**
 * The keys that are still the board's while a part is in focus: letting go of it, looking at it another way, and the
 * time bar's (pausing and stepping are most wanted while watching a part close up).
 */
const IN_FOCUS: ReadonlySet<string> = new Set(['escape', 'f', 'h', 'x', 't', '2', '3', 'k', '.', ',']);

/**
 * Whether a key pressed anywhere on the page is the board's to act on: not while typing (in a text field, the code
 * editor), and not in a menu, a window's tabs or a splitter, whose keys are their own. While a part is in focus
 * (docs/3d.md §12) nothing on the board is changed, so only the keys that let go of it or look at it another way
 * are the board's: not Delete, R, the arrows or undo.
 */
export function boardMayTake(event: KeyboardEvent): boolean {
  const target = event.target;
  const key = event.key.toLowerCase();
  if (focusIsOn() && !IN_FOCUS.has(key)) return false;
  if (target instanceof HTMLTextAreaElement) return false;
  if (target instanceof HTMLInputElement && (target.type !== 'range' || key.startsWith('arrow'))) return false;
  if (target instanceof HTMLElement && target.closest('[role="separator"], [role="menu"], .dv-tabs-container')) return false;
  // Typing in the code editor (it doesn't always type into a textarea): its keys are its own.
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('.monaco-editor'))) return false;
  return true;
}

/** Whether a part is in focus on the board (workspace/FocusInPlace.tsx). */
export const focusIsOn = (): boolean => document.querySelector('.pane-board .focus-bar') !== null;

/** Whether a wire is being drawn on the board: begun at a pin, not yet landed or dropped. */
export const wiringIsOn = (): boolean => document.querySelector('.pane-board .wiring') !== null;
