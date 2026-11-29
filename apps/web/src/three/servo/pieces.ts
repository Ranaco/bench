import type { PieceInfo } from '../core/model';

/**
 * The servo's pieces: its case, the output shaft, the arm on it and its three wires, then what's in the case, which
 * shows through x-ray or taken apart.
 */
export const SERVO_PIECES = ['case', 'shaft', 'horn', 'wires', 'gears', 'motor', 'pot', 'board'] as const;
export type ServoPiece = (typeof SERVO_PIECES)[number];

const PAGE = 'TowerPro’s page for the SG90';
const DRAWN_INSIDE = 'Not on TowerPro’s page, which prints nothing about what’s inside: an illustration of how such a servo is laid out, following published teardowns of SG90s';

export const SERVO_INFO: Readonly<Record<ServoPiece, PieceInfo>> = {
  case: {
    name: 'Case',
    does: 'Holds a small motor, a train of gears that slows it down, a sensor on the output shaft, and a little circuit that compares where the shaft is with where the pulses say it should be, and drives the motor until they agree. The two tabs are for screwing it down.',
    source: `${PAGE}: 22.7 × 12.2 mm, 27 mm to the top of the case, 32.3 mm across the tabs, which are 17 mm up. The shape of its top, how thick the tabs are and its blue aren’t printed: drawn. What’s in it is drawn as pieces of its own: look through it with x-ray, or take it apart.`,
  },
  shaft: {
    name: 'Output shaft',
    does: 'The last gear’s shaft: it turns to where the pulses say and holds there, about half a turn from end to end.',
    source: `${PAGE}: its top is 30.3 mm above the base, “Gear type: POM gear set”. How wide it is and where on the case it stands aren’t printed: drawn, towards one end as an SG90’s is.`,
  },
  horn: {
    name: 'Arm',
    does: 'Pushed onto the output shaft, so you can see where it points and fix something to it. It’s the arm on the servo’s symbol.',
    source: 'Drawn: servos come with several arms, and neither sheet gives their sizes.',
  },
  wires: {
    name: 'Wires',
    does: 'Brown is ground, red is the supply, orange carries the pulses that say where to point.',
    source: `The one-page SG90 sheet names the three colours; ${PAGE} says “servo wire length: 25 cm”. Only their first few millimetres are drawn, and where they leave the case is drawn. Their ends are spread 2.54 mm apart, as the pins of a servo’s plug are, so each can be pointed at.`,
  },
  gears: {
    name: 'Gears',
    does: 'A tiny gear on the motor turns a bigger one, which carries a small gear that turns the next, four times over. Each step is slower and stronger, so a motor that spins fast and weakly ends up moving the arm slowly and firmly. The last gear is fixed to the output shaft.',
    source: `${PAGE}: “Gear type: POM gear set”. ${DRAWN_INSIDE}: four double gears on two shafts, one of them the output’s own, and a small gear on the motor. Their sizes and teeth aren’t published: drawn, so the 59 or so turns of the motor that one turn of the arm takes here is the drawing’s number, not TowerPro’s. Their teeth are plain wedges, and their white is a stand-in.`,
  },
  motor: {
    name: 'Motor',
    does: 'A small DC motor, standing on end. It’s the only thing in the servo that makes anything move: the circuit runs it one way or the other until the arm is where the pulses say.',
    source: `${DRAWN_INSIDE}. Its size and where it stands are drawn.`,
  },
  pot: {
    name: 'Position sensor',
    does: 'A potentiometer, like the knob in your kit, turned by the output shaft instead of by hand. What it reads tells the circuit where the arm is now.',
    source: `${DRAWN_INSIDE}: the three-legged part under the output shaft. Its size and its legs are drawn.`,
  },
  board: {
    name: 'Control board',
    does: 'The servo’s own little circuit. It times each pulse on the orange wire, compares that with what the position sensor reads, and drives the motor one way or the other until the two agree.',
    source: `${DRAWN_INSIDE}. Its size, its place and the one chip on it are drawn.`,
  },
};
