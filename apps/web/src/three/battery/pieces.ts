import type { PieceInfo } from '../core/model';

/** The 9 V battery's pieces, outside in: the last two are inside it, and show through x-ray or taken apart. */
export const E522_PIECES = ['jacket', 'top', 'plusSnap', 'minusSnap', 'sixCells', 'straps'] as const;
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
  sixCells: {
    name: 'Six cells',
    does: 'Six small 1.5 V cells, joined end to end so their voltages add: 6 × 1.5 = 9 V. A 9 V battery is really a pack. That’s also why it can’t give much current: each cell is tiny.',
    source: 'Not on the datasheet. Most alkaline 9 V batteries hold six small round cells (LR61); some hold a stack of six flat ones (Wikipedia, "Nine-volt battery"). Which the 522 has isn’t printed: drawn as the round kind, an illustration, sized to fit the printed case.',
  },
  straps: {
    name: 'Straps',
    does: 'Thin metal strips that join one cell’s top to the next one’s bottom, in a chain, and the two ends of the chain to the snaps.',
    source: 'Not on the datasheet: an illustration of how such a pack is joined up. Their shapes and where they run are drawn.',
  },
};

/**
 * An AA pack's pieces: the cells, the holder they lie in, the strips that join them and its two terminals, then
 * what's in each cell, which shows through x-ray or taken apart.
 */
export const AA_PIECES = ['cells', 'holder', 'links', 'plusTerminal', 'minusTerminal', 'cathode', 'anode', 'collector'] as const;
export type AaPiece = (typeof AA_PIECES)[number];

const E91_SHEET = 'Energizer E91 datasheet (Form No. E91NA0426)';
const DRAWN = 'Drawn: Bench’s packs name no holder, so this is a plain one and no maker’s.';
const CUTAWAY = 'Energizer’s cutaway of an alkaline cell (“Alkaline Cylindrical Cross Section”)';
const HANDBOOK = 'Energizer’s alkaline handbook';

export const AA_INFO: Readonly<Record<AaPiece, PieceInfo>> = {
  cells: {
    name: 'AA cells',
    does: 'Each cell pushes 1.5 V when it’s new, out of the nub on one end (+) and back in at its flat end (−). They lie head to tail and are joined in a chain, so their pushes add up: two make 3 V, four make 6 V. A worn cell pushes less, and resists more inside.',
    source: `${E91_SHEET}: 14.1 mm across (14.50 / 13.70) and 50 mm long with its nub (50.50 / 49.50); the nub at most 5.5 mm across and at least 1 mm high, and drawn as exactly that. Its other sheet says “Jacket: Plastic Label” and “Terminal: Flat Contact”. How far the label stops short of each end, and every colour, aren’t printed: drawn. What’s in a cell is drawn as pieces of its own: look through it with x-ray, or take it apart.`,
  },
  holder: {
    name: 'Holder',
    does: 'A tray that keeps the cells in line, each with its two ends pressed on the metal that joins it to the next.',
    source: `${DRAWN} The two holders in Adafruit’s library are closed boxes with a switch, wider than there’s room for, so neither is reused.`,
  },
  links: {
    name: 'Strips and springs',
    does: 'Metal strips in the two end walls: each joins one cell’s flat end to the next cell’s nub, so the same current goes through every cell in turn. A spring at each flat end keeps its cell pressed home.',
    source: DRAWN,
  },
  plusTerminal: {
    name: 'Terminal +',
    does: 'Joined to the nub of the first cell in the chain. Current leaves the pack here, and goes round the circuit back to the − terminal.',
    source: DRAWN,
  },
  minusTerminal: {
    name: 'Terminal −',
    does: 'Joined, through a spring, to the flat end of the last cell in the chain: the current’s way back in.',
    source: DRAWN,
  },
  cathode: {
    name: 'Cathode',
    does: 'The + side’s chemical: a thick ring of manganese dioxide, with carbon mixed in so it conducts, pressed against the inside of the steel can. That’s why the whole can, and the nub on its end, are +.',
    source: `${CUTAWAY} labels the “Cathode” against the “Can”. ${HANDBOOK}: “a mixture of high purity electrolytic manganese dioxide and carbon conductor”. Neither prints a size: drawn. Its black is a stand-in.`,
  },
  anode: {
    name: 'Anode',
    does: 'The − side’s chemical: powdered zinc in a gel, filling the middle. The zinc is the fuel. It’s used up as the cell works, and when it’s gone the cell is flat. Between it and the cathode is a thin separator, too thin to draw: it keeps the two from touching.',
    source: `${CUTAWAY} labels the “Anode” and the “Separator” round it. ${HANDBOOK}: “a gelled mixture of zinc powder and electrolyte”; separators “prevent migration of any solid particles”. No size is printed: drawn, and its grey is an illustration.`,
  },
  collector: {
    name: 'Current collector',
    does: 'A metal pin down the middle of the zinc, fixed to the cover on the flat end. It gathers the current from the zinc and brings it out to the flat end: the − terminal.',
    source: `${CUTAWAY} labels the “Current Collector” and the “Negative Cover” it meets. Its size and its metal aren’t printed there: drawn, brass-coloured, as such pins usually are.`,
  },
};
