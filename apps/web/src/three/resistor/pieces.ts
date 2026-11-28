import type { PieceInfo } from '../core/model';

/** The resistor's pieces: its body, the bands painted on it, and its two leads. */
export const RESISTOR_PIECES = ['body', 'bands', 'leads'] as const;
export type ResistorPiece = (typeof RESISTOR_PIECES)[number];

const SHEET = 'Yageo’s CFR series specification (27 September 2023)';
const KICAD = 'KiCad’s R_Axial_DIN0207 model, reused (CC-BY-SA 4.0; see Credits in Settings)';
const MADE = 'a carbon film resistor sheet hosted by Farnell (its maker isn’t named in it)';

export const RESISTOR_INFO: Readonly<Record<ResistorPiece, PieceInfo>> = {
  body: {
    name: 'Body',
    does: 'A ceramic rod with a thin film of carbon on it, and a groove cut round and round through the film. What’s left is one long, narrow strip of carbon for the current to get along: that’s what resists. A coat of tan lacquer seals it.',
    source: `${KICAD}: 6.3 mm long and 2.5 mm across, inside the sizes ${SHEET} prints (6.3 ± 0.5 long, 2.4 ± 0.2 across). How it’s made is from ${MADE}: “a homogeneous film of pure carbon on high grade ceramic rods”, “a helical groove”, “tan color lacquer”. The inside isn’t drawn yet.`,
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
};
