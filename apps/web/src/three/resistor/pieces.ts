import type { PieceInfo } from '../core/model';

/**
 * The resistor's pieces: its body, the bands painted on it and its two leads, then what the body covers, which shows
 * through x-ray or taken apart.
 */
export const RESISTOR_PIECES = ['body', 'bands', 'leads', 'rod', 'film', 'caps'] as const;
export type ResistorPiece = (typeof RESISTOR_PIECES)[number];

const SHEET = 'Yageo’s CFR series specification (27 September 2023)';
const KICAD = 'KiCad’s R_Axial_DIN0207 model, reused (CC-BY-SA 4.0; see Credits in Settings)';
const MADE = 'a carbon film resistor sheet hosted by Farnell (its maker isn’t named in it)';
const GUIDE = 'eepower.com’s resistor guide, “Carbon film resistor”';

export const RESISTOR_INFO: Readonly<Record<ResistorPiece, PieceInfo>> = {
  body: {
    name: 'Body',
    does: 'A coat of tan lacquer over everything inside: the ceramic rod, the carbon film on it and the two end caps. It keeps damp and fingers off the film, and the colour bands are painted on it.',
    source: `${KICAD}: 6.3 mm long and 2.5 mm across, inside the sizes ${SHEET} prints (6.3 ± 0.5 long, 2.4 ± 0.2 across). “Tan color lacquer”: ${MADE}. What it covers is drawn as pieces of its own: look through it with x-ray, or take it apart.`,
  },
  bands: {
    name: 'Colour bands',
    does: 'Its value, painted on, because a number this small couldn’t be read. Start from the end the bands are nearest: the first two are digits, the third is how many zeros to add. The last, set apart, says how close to that value it was made: gold is within 5%.',
    source: 'The colours and what they stand for are the standard code (IEC 60062). Where the bands sit and how wide they are isn’t on any datasheet: drawn. Their colours are the ones Bench’s value picker shows.',
  },
  leads: {
    name: 'Leads',
    does: 'Two tinned copper wires, each welded to a metal cap on an end of the rod. A resistor has no right way round: either lead can go to either side.',
    source: `${KICAD}: 0.6 mm across (${SHEET}: 0.55 ± 0.05), bent down 10.16 mm apart and cut short, as they are once fitted to a board. As it comes, each lead is straight and 28 mm long. “Tinned connecting leads of electrolytic copper are welded to the end-caps”: ${MADE}.`,
  },
  rod: {
    name: 'Ceramic rod',
    does: 'What the resistor is built on. Ceramic carries no current itself: it’s there to hold the carbon film, and to soak up the heat the film makes.',
    source: `Inside, so on no drawing. “A homogeneous film of pure carbon on high grade ceramic rods”: ${MADE}. Its size isn’t printed: drawn, to fit inside the body. Its white is a stand-in.`,
  },
  film: {
    name: 'Carbon film',
    does: 'The part that resists. A thin coat of carbon covers the rod, and a groove is cut through it round and round, leaving one long, narrow strip. The current has to go the whole way along that strip, from one cap to the other. The longer and narrower the strip, the higher the resistance.',
    source: `“A helical groove” cut in the film: ${MADE}. A tighter spiral makes a longer path and a higher resistance (${GUIDE}), so a real resistor’s turns depend on its value: here every value is drawn with the same six. The film is drawn far thicker than it is, to be seen.`,
  },
  caps: {
    name: 'End caps',
    does: 'A metal cap over each end of the rod, touching the carbon film all the way round, with a lead welded to it. That’s how the current gets from the wire into the film, and out again at the other end.',
    source: `“Tinned connecting leads of electrolytic copper are welded to the end-caps”: ${MADE}. Their size and their metal aren’t printed: drawn, tin-coloured, each with the end of its lead.`,
  },
};
