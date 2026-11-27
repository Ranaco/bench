/**
 * Whether a key pressed anywhere on the page is the board's to act on: not while typing (in a text field, the code
 * editor), and not in a menu, a window's tabs or a splitter, whose keys are their own.
 */
export function boardMayTake(event: KeyboardEvent): boolean {
  const target = event.target;
  const key = event.key.toLowerCase();
  if (target instanceof HTMLTextAreaElement) return false;
  if (target instanceof HTMLInputElement && (target.type !== 'range' || key.startsWith('arrow'))) return false;
  if (target instanceof HTMLElement && target.closest('[role="separator"], [role="menu"], .dv-tabs-container')) return false;
  // Typing in the code editor (it doesn't always type into a textarea): its keys are its own.
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('.monaco-editor'))) return false;
  return true;
}
