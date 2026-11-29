import type { PieceInfo } from '../core/model';

/**
 * The push button's pieces: its body and cover, the cap you press and its two pairs of legs, then the dome inside,
 * which shows through x-ray or taken apart.
 */
export const BUTTON_PIECES = ['body', 'cover', 'cap', 'legsA', 'legsB', 'dome'] as const;
export type ButtonPiece = (typeof BUTTON_PIECES)[number];

const SHEET = 'E-Switch’s TL1105 datasheet (2.28.2018)';
const KICAD = 'KiCad’s SW_PUSH_6mm_H4.3mm model, reused (CC-BY-SA 4.0; see Credits in Settings)';

export const BUTTON_INFO: Readonly<Record<ButtonPiece, PieceInfo>> = {
  body: {
    name: 'Body',
    does: 'The plastic box the contacts and the dome sit in, 6 mm square. Pressing the cap closes the contacts, and letting go opens them again.',
    source: `${KICAD}: 6 mm square and 3.6 mm above the board with its cover, as ${SHEET} prints. “Housing: Nylon or PBT”. What’s in it is drawn as pieces of its own: look through it with x-ray.`,
  },
  cover: {
    name: 'Cover',
    does: 'The plate on top that holds the cap and the dome in, staked down at its four corners.',
    source: `${KICAD}, which draws it as metal. ${SHEET} lists “Cover: Polyester”: Bench keeps KiCad’s look and says so.`,
  },
  cap: {
    name: 'Cap',
    does: 'What you press. It goes down a quarter of a millimetre: enough to close the contacts, too little to see.',
    source: `${KICAD}: 3.5 mm across, its top 4.3 mm above the board, as ${SHEET} prints for the plain cap. “Actuator: Nylon, Acetal or PBT”. Travel 0.25 mm (+0.20 / −0.10), which is how far it moves here. Its stem inside, which presses on the dome, isn’t on the datasheet: drawn.`,
  },
  legsA: {
    name: 'Legs, one side',
    does: 'Two legs that are one piece of metal inside: the same contact, brought out twice. That’s why a push button has four legs and only two contacts. On the board they’re its left pin.',
    source: `Built by Bench to ${SHEET}: 0.7 mm wide, 0.3 mm thick, 3.5 mm below the board, 6.5 mm apart at their feet and bowing out to 7.9 mm across on the way, so they grip the holes. “Terminals: Silver plated brass”; its schematic joins the two. KiCad’s legs bow out less than that, so they aren’t reused. Where the bow starts and ends isn’t dimensioned: drawn. Inside the body, the strip that joins the two, and the tab on it that the dome’s rim rests on, are an illustration: the datasheet draws nothing inside.`,
  },
  legsB: {
    name: 'Legs, other side',
    does: 'The other contact, also brought out twice, 4.5 mm from the first pair. Pressing the cap joins this pair to that one. On the board they’re its right pin.',
    source: `Built by Bench, as the first pair. The pairs are 4.5 mm apart on the datasheet’s board layout. Inside the body, the strip that joins the two, and its tongue out to a contact under the middle of the dome, are an illustration. Which pair has the middle contact isn’t on the datasheet: drawn as this one.`,
  },
  dome: {
    name: 'Dome',
    does: 'A thin, springy disc of metal, bowed upward. Its rim always rests on one contact. Pressing the cap pushes its middle down onto the other contact, and the two are joined through it. Let go, and it springs back up: that’s the click you feel.',
    source: `“Reliable dome contact technology”: ${SHEET}, which doesn’t draw it. Its size, its shape, how far it bows and its metal are drawn: an illustration of how a dome switch works. Its middle goes down by the cap’s 0.25 mm of travel.`,
  },
};
