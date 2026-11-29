import type { PieceInfo } from '../core/model';

/** The FAULHABER 1516 … SR's pieces, outside in: the last four are inside it, and show through x-ray or taken apart. */
export const FAULHABER_PIECES = ['housing', 'frontBoss', 'shaft', 'endCap', 'plusTerminal', 'minusTerminal', 'magnet', 'coil', 'commutator', 'brushes'] as const;
export type FaulhaberPiece = (typeof FAULHABER_PIECES)[number];

const SHEET = 'FAULHABER 1516 … SR datasheet (edition 2026 Jul. 28)';
const WITHIN = 'Inside, so not on the datasheet’s drawing: its size and shape are drawn, to fit the printed housing.';
const LAYOUT = 'FAULHABER’s own account of its DC motors (faulhaber.com, DC motors)';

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
  magnet: {
    name: 'Magnet',
    does: 'A permanent magnet that stays still in the middle of the motor. The coil turns round it: push current through wire next to a magnet and the wire is pushed sideways, and that push is what turns the shaft.',
    source: `${LAYOUT}: the magnet is a cylinder, inside the rotor, and doesn’t turn. ${WITHIN} Drawn in Bench’s steel finish: no magnet’s is measured.`,
  },
  coil: {
    name: 'Coil (the rotor)',
    does: 'A thin cup of copper wire, wound on the slant, that holds its own shape: no iron inside it. It is the part that turns, with the shaft, so it’s very light, and the motor can start and stop fast.',
    source: `${LAYOUT}: "a self-supporting, skew-wound copper coil", ironless, turning round the magnet. ${WITHIN} Its slanted turns of wire aren’t drawn: it’s a plain cup.`,
  },
  commutator: {
    name: 'Commutator',
    does: 'A small drum on the shaft, with the plate that joins the coil to it. As it turns under the brushes it swaps which way the current goes through the coil, twice a turn or more, so the push keeps going the same way round.',
    source: `The series’ name: "Precious Metal Commutation" (${SHEET}). ${WITHIN} Drawn gold-coloured, and as one drum: its separate segments aren’t drawn.`,
  },
  brushes: {
    name: 'Brushes',
    does: 'Two springy metal fingers, one from each terminal, that rest on the commutator and carry the current to it while it turns.',
    source: `The series’ name: "Precious Metal Commutation" (${SHEET}). ${WITHIN} Drawn gold-coloured, as one flat finger each.`,
  },
};


/** The TT gear motor's pieces: its gearbox and output shaft, the motor on the end of it, and its terminals. */
export const TT_PIECES = ['gearbox', 'outputShaft', 'can', 'cap', 'tail', 'terminals', 'gears', 'rotor', 'magnets'] as const;
export type TtPiece = (typeof TT_PIECES)[number];

const PAGE = 'Adafruit’s page for product 3777';
const ADAFRUIT = 'Adafruit’s own model of it (Adafruit CAD Parts, “3777 TT Motor”), reused (MIT; see Credits in Settings)';

export const TT_INFO: Readonly<Record<TtPiece, PieceInfo>> = {
  gearbox: {
    name: 'Gearbox',
    does: 'A plastic case of gears between the motor and the output shaft. The motor turns 48 times for each turn of the shaft: 48 times slower, and that much stronger.',
    source: `${ADAFRUIT}. ${PAGE}: “Gear Ratio: 1:48”, “plastic gearbox motors”, “Body Dimensions: 70 x 22 x 18mm”; its drawing prints 70.00 long, 22.44 high, 18.60 thick. The model is 70.6 mm long. Its yellow is the model’s. The gears in it are drawn as a piece of their own: look through it with x-ray, or take it apart.`,
  },
  outputShaft: {
    name: 'Output shaft',
    does: 'What turns, slowly and strongly: it comes out of both sides of the gearbox, and a wheel pushes onto either end. Here it turns as fast as it really would: about four turns a second on 6 V with nothing on it.',
    source: `${ADAFRUIT}: 36.6 mm from end to end, as the drawing on ${PAGE} prints (8.70 + 18.60 + 9.30). “160mA @ 250 RPM no-load” at 6 V. Its colour is a stand-in.`,
  },
  can: {
    name: 'Motor',
    does: 'A small DC motor on the end of the gearbox: the part that actually spins, fast and weakly, when current goes through it.',
    source: `${ADAFRUIT}. Nothing on ${PAGE} says what’s inside it; drawn in Bench’s steel finish. Its rotor and magnets are drawn as pieces of their own.`,
  },
  cap: {
    name: 'End cap',
    does: 'Closes the back of the motor, and holds its two terminals and the brushes behind them.',
    source: `${ADAFRUIT}. Its colour is a stand-in.`,
  },
  tail: {
    name: 'Motor shaft, back end',
    does: 'The end of the motor’s own shaft, sticking out of its back: it spins 48 times as fast as the output shaft.',
    source: `${ADAFRUIT}.`,
  },
  terminals: {
    name: 'Terminals',
    does: 'The two tabs the motor is wired by. Current one way through them turns the shaft one way; swap the wires and it turns the other.',
    source: `${ADAFRUIT}: 10 mm apart, middle to middle, on the end cap. A TT motor doesn’t mark which is which: Bench calls the upper one +.`,
  },
  gears: {
    name: 'Gears',
    does: 'A small gear on the motor turns a bigger one, which carries a small gear that turns the next, three times over. Each step turns slower and pushes harder: 3 × 4 × 4 = 48 turns of the motor for one of the output shaft. The first big gear is a crown gear: its teeth stand up from its face, so the motor can turn it from the side.',
    source: `${PAGE} prints only “Gear Ratio: 1:48”. How many gears there are, their sizes and their teeth aren’t published: this train is drawn, with teeth chosen to multiply to 48, so each gear turns at the right speed though none is the real one’s size. Their teeth are plain wedges, and their white is a stand-in.`,
  },
  rotor: {
    name: 'Rotor',
    does: 'The part of the motor that spins: three coils of wire wound on an iron core, on the shaft. Current through a coil makes it a magnet, and the fixed magnets beside it push it round. The commutator at its back end switches the current from coil to coil as it turns, so the push never stops.',
    source: `Nothing on ${PAGE} says what’s in the motor: an illustration of how a small brushed motor is built. Its shape and every size are drawn. It’s drawn turning 48 times as fast as the output shaft, which is too fast to follow.`,
  },
  magnets: {
    name: 'Magnets',
    does: 'Two curved magnets fixed inside the can, one each side of the rotor. They don’t move: they’re what the rotor’s coils push against.',
    source: `Nothing on ${PAGE} says what’s in the motor: an illustration. Their shape, size and colour are drawn.`,
  },
};
