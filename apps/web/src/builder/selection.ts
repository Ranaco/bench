import type { Board } from './board';

/**
 * What's selected on the board: any number of parts, wires and circuit boards. A circuit board is picked, moved,
 * turned, copied and taken away as a part is; `boards` also holds a PCB's tracks (picked one at a time, for their card).
 */
export interface Selection {
  readonly parts: readonly string[];
  readonly wires: readonly string[];
  readonly boards: readonly string[];
}

export type ItemKind = 'part' | 'wire' | 'board';

export const NOTHING: Selection = { parts: [], wires: [], boards: [] };

export const isEmpty = (selection: Selection) => selection.parts.length === 0 && selection.wires.length === 0 && selection.boards.length === 0;

export const size = (selection: Selection) => selection.parts.length + selection.wires.length + selection.boards.length;

const KEY = { part: 'parts', wire: 'wires', board: 'boards' } as const;

export const only = (kind: ItemKind, id: string): Selection => ({ ...NOTHING, [KEY[kind]]: [id] });

export const includes = (selection: Selection, kind: ItemKind, id: string) => selection[KEY[kind]].includes(id);

/** Adds an item, or takes it out if it's already in: Shift- or Ctrl-click. */
export function toggle(selection: Selection, kind: ItemKind, id: string): Selection {
  const list = selection[KEY[kind]];
  return { ...selection, [KEY[kind]]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] };
}

/** Everything in either selection. */
export function union(a: Selection, b: Selection): Selection {
  return {
    parts: [...new Set([...a.parts, ...b.parts])],
    wires: [...new Set([...a.wires, ...b.wires])],
    boards: [...new Set([...a.boards, ...b.boards])],
  };
}

/** The circuit boards on a board, and their tracks: the ids a selection's `boards` may hold. */
const boardIds = (board: Board): string[] => (board.layout?.boards ?? []).flatMap((doc) => [doc.id, ...(doc.tracks ?? []).map((track) => track.id)]);

/** Everything on the board (its circuit boards, not their tracks). */
export const all = (board: Board): Selection => ({
  parts: board.parts.map((p) => p.id),
  wires: board.wires.map((w) => w.id),
  boards: (board.layout?.boards ?? []).map((doc) => doc.id),
});

/** The selection without anything that's left the board (after an undo, say). The same object when nothing has. */
export function prune(board: Board, selection: Selection): Selection {
  const parts = selection.parts.filter((id) => board.parts.some((p) => p.id === id));
  const wires = selection.wires.filter((id) => board.wires.some((w) => w.id === id));
  const there = selection.boards.length === 0 ? [] : boardIds(board);
  const boards = selection.boards.filter((id) => there.includes(id));
  return parts.length === selection.parts.length && wires.length === selection.wires.length && boards.length === selection.boards.length
    ? selection
    : { parts, wires, boards };
}
