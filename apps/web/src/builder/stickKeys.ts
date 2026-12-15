/**
 * The arrow keys push a thumbstick, as a thumb would, while they're held, and let go of it, springing back, when
 * they're not: with nothing picked on the board, since then the arrows nudge what's picked. They're the stick's
 * wherever focus is, but for typing (a text field, the code editor) and menus: on a window's tab just clicked, or the
 * Drive window's You slider, they push the stick, and don't move the slider. Once an arrow is held it stays the
 * stick's until it's let go.
 */
import { useEffect, useRef } from 'react';
import type { Board } from './board';

const ARROWS: Readonly<Record<string, readonly [x: number, y: number]>> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, 1],
  arrowdown: [0, -1],
};

/** Where the held arrows push a stick: each axis −1 to 1, a diagonal no further than straight (it's a round gate). */
export function pushOf(held: ReadonlySet<string>): { readonly x: number; readonly y: number } {
  let x = 0;
  let y = 0;
  for (const key of held) {
    const arrow = ARROWS[key] as readonly [number, number] | undefined;
    if (!arrow) continue;
    x += arrow[0];
    y += arrow[1];
  }
  const length = Math.hypot(x, y);
  return length > 1 ? { x: x / length, y: y / length } : { x, y };
}

/** Whether focus is somewhere the arrows are its own: typing, or a menu. */
export function typingOrMenu(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'button' && target.type !== 'checkbox') return true;
  return target.isContentEditable || target.closest('.monaco-editor, [role="menu"], [role="listbox"]') !== null;
}

/** The thumbstick the arrows push: the board's first, by label. */
function stickOf(board: Board): string | undefined {
  return board.parts
    .filter((part) => part.kind === 'joystick')
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    .at(0)?.id;
}

export function useStickKeys(board: Board, nothingPicked: boolean, stick: (id: string, x: number, y: number) => void): void {
  const latest = useRef({ board, nothingPicked, stick });
  useEffect(() => {
    latest.current = { board, nothingPicked, stick };
  });
  useEffect(() => {
    const held = new Set<string>();
    let pushing: string | undefined;
    const push = () => {
      if (pushing === undefined) return;
      const { x, y } = pushOf(held);
      latest.current.stick(pushing, x, y);
      if (held.size === 0) pushing = undefined;
    };
    const onDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!(key in ARROWS) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (pushing === undefined) {
        const { board: now, nothingPicked: free } = latest.current;
        const id = stickOf(now);
        if (id === undefined || !free || typingOrMenu(event)) return;
        pushing = id;
      }
      event.preventDefault();
      if (held.has(key)) return;
      held.add(key);
      push();
    };
    const onUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!held.has(key)) return;
      event.preventDefault();
      held.delete(key);
      push();
    };
    const letGo = () => {
      held.clear();
      push();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', letGo);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', letGo);
    };
  }, []);
}
