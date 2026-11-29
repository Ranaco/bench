import type { PieceInfo } from '../core/model';

/**
 * The slide switch's pieces: its body, the slider and its three terminals, then the bridge inside, which shows
 * through x-ray or taken apart.
 */
export const SWITCH_PIECES = ['housing', 'slider', 'terminalA', 'common', 'terminalB', 'bridge'] as const;
export type SwitchPiece = (typeof SWITCH_PIECES)[number];

const DRAWING = 'E-Switch’s EG1218 drawing (P040040 rev C)';

export const SWITCH_INFO: Readonly<Record<SwitchPiece, PieceInfo>> = {
  housing: {
    name: 'Body',
    does: 'The case round the contacts. Inside, the middle terminal is joined to one of the other two, whichever the slider is at: the drawing’s circuit shows a contact that swings from one to the other.',
    source: `${DRAWING}: 11.6 × 4.0 mm, 5.4 mm high. What it’s made of isn’t on the drawing: its metal finish is a stand-in, and its base is drawn. What’s in it is drawn as pieces of its own: look through it with x-ray.`,
  },
  slider: {
    name: 'Slider',
    does: 'Slides 2.5 mm from one end of its slot to the other. Whichever side it’s slid to, the middle terminal is joined to that side’s terminal, and cut off from the other.',
    source: `${DRAWING}: 2 mm square, 2 mm above the body, “BLACK ACTUATOR”, “TRAVEL: 2.5mm”, “TIMING: NON SHORTING” (it lets go of one side before it touches the other). The drawing shows it on terminal 1’s side with common joined to 1. How far it reaches down inside, to carry the bridge, isn’t on the drawing: drawn.`,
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
  bridge: {
    name: 'Bridge',
    does: 'A strip of springy metal carried along by the slider. It rests on the tops of two terminals at once: common and the side the slider is at. That’s the whole switch: slide it, and the bridge lets go of one side and lands on the other.',
    source: `Inside, so not on the drawing, which shows only the circuit: an illustration of how a slide switch joins common to one side. Its shape and size are drawn. “TIMING: NON SHORTING” is the drawing’s: the bridge is drawn short enough to leave one side before it reaches the other. “CONTACT MATERIAL: Copper Alloy W/Silver Plating”.`,
  },
};
