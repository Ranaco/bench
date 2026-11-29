import type { PieceInfo } from '../core/model';

/**
 * The LED's pieces: the lens it's sealed in and its two leads, then what's sealed inside, which shows through x-ray
 * or taken apart.
 */
export const LED_PIECES = ['lens', 'cathode', 'anode', 'anvil', 'post', 'die', 'bondWire'] as const;
export type LedPiece = (typeof LED_PIECES)[number];

const SHEET = 'Kingbright’s WP7113ID datasheet (V.14A)';
const KICAD = 'KiCad’s LED_D5.0mm model, reused (CC-BY-SA 4.0; see Credits in Settings)';
const INSIDE = 'Inside, so not on the datasheet, whose drawing shows the outside only';
const WIKI = 'Wikipedia, “Light-emitting diode”, its drawing of a 5 mm LED’s parts';

export const LED_INFO: Readonly<Record<LedPiece, PieceInfo>> = {
  lens: {
    name: 'Lens',
    does: 'Epoxy, tinted red and milky, that the chip and the tops of the leads are sealed in. Being milky, the whole of it glows when the chip lights. It’s brightest seen from straight ahead, and half as bright 15° to the side. The rim round its base is flat on one side: that’s the cathode’s side.',
    source: `${KICAD}: 4.9 mm across, its rim 5.8 mm across and 1 mm thick, 8.6 mm from the rim’s back to the tip, inside the sizes ${SHEET} prints (ø5, ø5.9, 1 and 8.6, each ± 0.25). “Lens Type: Red Diffused”, “Viewing Angle 30°” and the flat by the cathode are the datasheet’s. Standing 3 mm off the board is KiCad’s: the datasheet doesn’t say how high it sits. Its colour is KiCad’s, and the light’s is the 2D board’s. What’s sealed in it is drawn as pieces of its own: look through it with x-ray, or take it apart.`,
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
  anvil: {
    name: 'Anvil',
    does: 'The cathode’s lead, carried on up inside the lens and widened to hold the chip. The chip sits in a small cup in its top: the cup’s sloping wall throws the light that leaves the chip sideways up and out through the dome.',
    source: `${INSIDE}. ${WIKI}: the “anvil”, with its “reflective cavity”. It’s usually the cathode’s lead that carries the chip, though some LEDs are made the other way round and Kingbright doesn’t say for this one. Its shape and every size are drawn.`,
  },
  post: {
    name: 'Post',
    does: 'The anode’s lead, carried on up inside the lens. It stops beside the anvil without touching it: the only way across is the bond wire and the chip.',
    source: `${INSIDE}. ${WIKI}: the “post”. Its shape and size are drawn.`,
  },
  die: {
    name: 'The chip',
    does: 'The LED itself, a crystal no bigger than a grain of sand. All the light is made here, where its two layers meet, as the current goes through. Everything else is there to hold it, feed it and spread its light.',
    source: `${INSIDE}. ${SHEET}: “Gallium Arsenide Phosphide on Gallium Phosphide Orange Light Emitting Diode”. Its size isn’t printed: drawn, and its colour is an illustration.`,
  },
  bondWire: {
    name: 'Bond wire',
    does: 'A hair-thin wire from the top of the chip across to the post. The current comes up the anode’s lead, over this wire, down through the chip and out by the cathode.',
    source: `${INSIDE}. ${WIKI}: the “wire bond”. Drawn far thicker than the real thing so it can be seen, and gold-coloured; its metal isn’t printed.`,
  },
};
