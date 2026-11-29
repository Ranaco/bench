import type { PieceInfo } from '../core/model';

/**
 * The diode's pieces: its body, the band that marks its cathode and its two leads, then what the body is moulded
 * round, which shows through x-ray or taken apart.
 */
export const DIODE_PIECES = ['body', 'band', 'leads', 'heads', 'die'] as const;
export type DiodePiece = (typeof DIODE_PIECES)[number];

const SHEET = 'Vishay’s 1N4001–1N4007 datasheet (document 88503)';
const KICAD = 'KiCad’s D_DO-41_SOD81 model, reused (CC-BY-SA 4.0; see Credits in Settings)';

export const DIODE_INFO: Readonly<Record<DiodePiece, PieceInfo>> = {
  body: {
    name: 'Body',
    does: 'Black epoxy moulded round the chip and the ends of the leads. Inside is one junction: current gets through it from the anode to the cathode, and almost none the other way.',
    source: `${KICAD}: 5.2 mm long and 2.7 mm across, the most ${SHEET} allows (5.2 to 4.1 long, 2.7 to 2.0 across). “Case: DO-41 (DO-204AL), molded epoxy body”. What it’s moulded round is drawn as pieces of its own: look through it with x-ray, or take it apart.`,
  },
  band: {
    name: 'Band',
    does: 'Marks the cathode end: the end current comes out of. It’s the bar across the point of the diode’s symbol.',
    source: `${KICAD}. “Polarity: color band denotes cathode end” (${SHEET}). How wide the band is, and its colour, aren’t printed: KiCad’s.`,
  },
  leads: {
    name: 'Leads',
    does: 'The anode, at the plain end, and the cathode, at the band’s end. A diode only works one way round: turned about, it blocks.',
    source: `${KICAD}: 0.8 mm across (${SHEET}: 0.86 to 0.71), bent down 10.16 mm apart and cut short, as they are once fitted to a board. As it comes, each lead is straight and at least 25.4 mm long. “Terminals: matte tin plated leads”.`,
  },
  heads: {
    name: 'Lead heads',
    does: 'Each lead carries on into the body and ends in a flat head. The two heads hold the silicon between them, one on each face, and carry the current into it and out.',
    source: 'Inside, so not on the datasheet, which draws the outside only: an illustration of how such a diode is put together. Their shape and size are drawn.',
  },
  die: {
    name: 'The silicon',
    does: 'The diode itself: a small square of silicon made in two layers, P-type on the anode’s side and N-type on the cathode’s. Where the two layers meet is the junction. Current gets across it from P to N, and almost none the other way.',
    source: 'Inside, so not on the datasheet: an illustration. Its size isn’t published: drawn, and far thicker than the real thing. The two layers are coloured only to tell them apart; real silicon is one grey all through.',
  },
};
