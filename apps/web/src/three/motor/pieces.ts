import type { PieceInfo } from '../core/model';

/** The FAULHABER 1516 … SR's pieces, outside in. */
export const FAULHABER_PIECES = ['housing', 'frontBoss', 'shaft', 'endCap', 'plusTerminal', 'minusTerminal'] as const;
export type FaulhaberPiece = (typeof FAULHABER_PIECES)[number];

const SHEET = 'FAULHABER 1516 … SR datasheet (edition 2026 Jul. 28)';

export const FAULHABER_INFO: Readonly<Record<FaulhaberPiece, PieceInfo>> = {
  housing: {
    name: 'Housing',
    does: 'The steel case, 15 mm across. It holds the magnet and carries its field round the outside, back to the other pole.',
    source: `${SHEET}: ø15 × 15.8 mm, "Housing material: steel, nickel plated". Drawn in Bench’s stainless steel finish: nickel plate isn’t one it has measured.`,
  },
  frontBoss: {
    name: 'Front boss',
    does: 'The stepped front the motor is mounted by, with the bearing the shaft turns in at its middle.',
    source: `${SHEET}: pilot boss ø6 × 1 mm, bearing boss ø3.5 mm ending 2.1 mm out. Its mounting holes aren’t drawn.`,
  },
  shaft: {
    name: 'Shaft',
    does: 'What turns: 1.5 mm across. Whatever the motor drives is pressed or geared onto it.',
    source: `${SHEET}: ø1.5 mm, ending 8.1 mm from the mounting face. The dark line along it is Bench’s own, so that its turning shows.`,
  },
  endCap: {
    name: 'End cap',
    does: 'Closes the back of the case and holds the two terminals, and the brushes behind them.',
    source: `${SHEET}: 1 mm beyond the housing. Its size across and its material aren’t printed: drawn.`,
  },
  plusTerminal: {
    name: 'Terminal +',
    does: 'One of the two tabs the motor is wired by. Current in at this one turns the shaft one way; swap them and it turns the other.',
    source: `${SHEET}: 2 mm wide, ending 4.2 mm from the housing’s rear face, 10.6 mm from the other. Thickness not printed: drawn.`,
  },
  minusTerminal: {
    name: 'Terminal −',
    does: 'The other tab: the current’s way back out.',
    source: `${SHEET}: as the + terminal.`,
  },
};
