/**
 * The kinds of circuit board on offer, as the parts box and the Add part picker offer them, and found the same way:
 * by their names or the other words for them ("solderless", "vero", "printed"). Choosing one picks it to draw on the
 * Layout: drag on the table, and the board fills the rectangle drawn.
 */
import { termsOf } from '../builder/partSearch';
import { BOARD_KINDS, type BoardKind, type BoardKindInfo } from './boards';

/** The kinds of board on offer, of `kinds`, in the parts box's order. */
export const boardsOffered = (kinds: readonly BoardKind[]) => BOARD_KINDS.filter((info) => kinds.includes(info.kind));

/** The kinds of board a search finds, of `kinds`: every word typed has to fit one of a kind's words, or the start of one. */
export function searchBoards(query: string, kinds: readonly BoardKind[]): BoardKindInfo[] {
  const terms = termsOf(query);
  if (terms.length === 0) return [];
  return boardsOffered(kinds).filter((info) => {
    const words = [info.name.toLowerCase(), ...info.words, 'board', 'circuit'];
    return terms.every((term) => words.some((word) => word.startsWith(term)));
  });
}
