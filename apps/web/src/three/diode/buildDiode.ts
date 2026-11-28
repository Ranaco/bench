import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { FITTED, KICAD } from './do41';
import { DIODE_PIECES, type DiodePiece } from './pieces';

/**
 * The diode as three.js meshes (docs/3d.md), one group per piece: KiCad's model of a DO-41 diode, reused (give
 * `buildDiode` the loaded shell). The cathode, at the band's end, is the origin; the anode is along +x.
 */
export type Diode3d = Model3d<DiodePiece>;

/** What each piece is made of (docs/3d.md §4): stand-ins. The band's colour is KiCad's. */
const MADE_OF: Readonly<Record<DiodePiece, FinishName>> = {
  body: 'blackBody',
  band: 'whiteBody',
  leads: 'tin',
};

export function buildDiode(shell: Shell): Diode3d {
  // Taken apart, the body lifts off its leads and the band off the body.
  const lift: Record<DiodePiece, number> = { leads: 0, body: 4, band: 7 };
  const k = kit(DIODE_PIECES, MADE_OF, lift);
  for (const piece of DIODE_PIECES) k.add(piece, shell[piece].clone());
  const pitch = FITTED.pitch.mm;
  const anchors = {
    cathode: k.anchor('leads', -1.5, 1.85, 0),
    anode: k.anchor('leads', pitch + 1.5, 1.85, 0),
  };
  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x, 0, 0], direction: [0, -1, 0], widthMm: KICAD.lead.mm });
  return k.model([0, 0, 0], [pin('cathode', 'cathode (−), the band', 0), pin('anode', 'anode (+)', pitch)], anchors);
}
