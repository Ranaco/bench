import type { PieceInfo } from '../core/model';

/** The slide switch's pieces: its body, the slider, and its three terminals. */
export const SWITCH_PIECES = ['housing', 'slider', 'terminalA', 'common', 'terminalB'] as const;
export type SwitchPiece = (typeof SWITCH_PIECES)[number];

const DRAWING = 'E-Switch’s EG1218 drawing (P040040 rev C)';

export const SWITCH_INFO: Readonly<Record<SwitchPiece, PieceInfo>> = {
  housing: {
    name: 'Body',
    does: 'Inside, the middle terminal is joined to one of the other two, whichever the slider is at: the drawing’s circuit shows a contact that swings from one to the other.',
    source: `${DRAWING}: 11.6 × 4.0 mm, 5.4 mm high. What it’s made of isn’t on the drawing: its metal finish is a stand-in, and its base is drawn. The contacts inside aren’t drawn yet.`,
  },
  slider: {
    name: 'Slider',
    does: 'Slides 2.5 mm from one end of its slot to the other. Whichever side it’s slid to, the middle terminal is joined to that side’s terminal, and cut off from the other.',
    source: `${DRAWING}: 2 mm square, 2 mm above the body, “BLACK ACTUATOR”, “TRAVEL: 2.5mm”, “TIMING: NON SHORTING” (it lets go of one side before it touches the other). The drawing shows it on terminal 1’s side with common joined to 1.`,
  },
  terminalA: {
    name: 'Side A (terminal 1)',
    does: 'Joined to common while the slider is at this end.',
    source: `${DRAWING}: 0.6 × 0.5 mm, 4.7 mm below the body, 2.5 mm from the middle one. “CONTACT MATERIAL: Copper Alloy W/Silver Plating”.`,
  },
  common: {
    name: 'Common (terminal 2)',
    does: 'The middle terminal: always joined to one side or the other, never both. What you want switched goes here.',
    source: `${DRAWING}: “2 Com”, in the middle of the row.`,
  },
  terminalB: {
    name: 'Side B (terminal 3)',
    does: 'Joined to common while the slider is at this end.',
    source: `${DRAWING}: as terminal 1, at the other end of the row.`,
  },
};
