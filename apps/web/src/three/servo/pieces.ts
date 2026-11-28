import type { PieceInfo } from '../core/model';

/** The servo's pieces: its case, the output shaft, the arm on it, and its three wires. */
export const SERVO_PIECES = ['case', 'shaft', 'horn', 'wires'] as const;
export type ServoPiece = (typeof SERVO_PIECES)[number];

const PAGE = 'TowerPro’s page for the SG90';

export const SERVO_INFO: Readonly<Record<ServoPiece, PieceInfo>> = {
  case: {
    name: 'Case',
    does: 'Holds a small motor, a train of gears that slows it down, a sensor on the output shaft, and a little circuit that compares where the shaft is with where the pulses say it should be, and drives the motor until they agree. The two tabs are for screwing it down.',
    source: `${PAGE}: 22.7 × 12.2 mm, 27 mm to the top of the case, 32.3 mm across the tabs, which are 17 mm up. The shape of its top, how thick the tabs are and its blue aren’t printed: drawn. What’s inside isn’t drawn yet.`,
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
};
