import type { PieceInfo } from '../core/model';

/** The LED's pieces: the lens it's sealed in, and its two leads. */
export const LED_PIECES = ['lens', 'cathode', 'anode'] as const;
export type LedPiece = (typeof LED_PIECES)[number];

const SHEET = 'Kingbright’s WP7113ID datasheet (V.14A)';
const KICAD = 'KiCad’s LED_D5.0mm model, reused (CC-BY-SA 4.0; see Credits in Settings)';

export const LED_INFO: Readonly<Record<LedPiece, PieceInfo>> = {
  lens: {
    name: 'Lens',
    does: 'Epoxy, tinted red and milky, that the chip and the tops of the leads are sealed in. Being milky, the whole of it glows when the chip lights. It’s brightest seen from straight ahead, and half as bright 15° to the side. The rim round its base is flat on one side: that’s the cathode’s side.',
    source: `${KICAD}: 4.9 mm across, its rim 5.8 mm across and 1 mm thick, 8.6 mm from the rim’s back to the tip, inside the sizes ${SHEET} prints (ø5, ø5.9, 1 and 8.6, each ± 0.25). “Lens Type: Red Diffused”, “Viewing Angle 30°” and the flat by the cathode are the datasheet’s. Standing 3 mm off the board is KiCad’s: the datasheet doesn’t say how high it sits. Its colour is KiCad’s, and the light’s is the 2D board’s. The chip inside isn’t drawn yet.`,
  },
  cathode: {
    name: 'Cathode (−)',
    does: 'The lead the current leaves by, on the side with the flat. An LED only lights with the current going this way: in at the anode, out here.',
    source: `${KICAD}: 0.4 mm square (${SHEET}: 0.5 +0.25/−0.1), 2.54 mm from the anode, cut short as it is once fitted to a board. As it comes, it’s the shorter lead, by 1.5 ± 1 mm.`,
  },
  anode: {
    name: 'Anode (+)',
    does: 'The lead the current comes in by. On a new LED it’s the longer of the two.',
    source: `${KICAD}: 0.4 mm square (${SHEET}: 0.5 +0.25/−0.1), cut short as it is once fitted to a board. As it comes, it’s at least 27 mm long.`,
  },
};
