import type { PieceInfo } from '../core/model';

/** The 9 V battery's pieces, outside in. */
export const E522_PIECES = ['jacket', 'top', 'plusSnap', 'minusSnap'] as const;
export type E522Piece = (typeof E522_PIECES)[number];

const SHEET = 'Energizer 522 datasheet (Form No. 522GL1019)';

export const E522_INFO: Readonly<Record<E522Piece, PieceInfo>> = {
  jacket: {
    name: 'Jacket',
    does: 'The outer case. It holds everything inside together and keeps it from touching anything else.',
    source: `${SHEET}: 25.5 × 16.5 mm across, the middle of each printed range. Its corners and colour aren’t printed: drawn.`,
  },
  top: {
    name: 'Top',
    does: 'The insulating top the two snaps stand in, so they can’t short to the case or each other.',
    source: `${SHEET}: the case is at most 46.40 mm high. How thick the top is isn’t printed: drawn.`,
  },
  plusSnap: {
    name: 'Terminal +',
    does: 'The small round stud. Current leaves the battery here, and goes round the circuit back to the − snap.',
    source: `${SHEET}: "(+) the round stud", 12.7 mm from the − snap (12.95 / 12.45). Its size isn’t printed: drawn.`,
  },
  minusSnap: {
    name: 'Terminal −',
    does: 'The larger snap, the current’s way back in. Its different shape stops a battery clip going on the wrong way round.',
    source: `${SHEET}: "(−) the larger, petal-shaped snap". Its size isn’t printed: drawn, as a plain ring without the petals.`,
  },
};
