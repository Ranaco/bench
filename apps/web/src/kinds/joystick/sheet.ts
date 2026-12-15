import { ADAFRUIT_512 } from '@bench/engine';
import { field, type SpecSheet } from '../sheet';

const { pot, button, rest } = ADAFRUIT_512;

export const STICK_SHEET: SpecSheet = {
  maker: 'Adafruit',
  model: 'Product 512',
  description: 'Analog 2-axis thumb joystick with select button, on its breakout board',
  document: 'Adafruit’s design files (joystick.sch, joystick.brd) and what the board prints',
  sections: [
    {
      title: 'Its two pots',
      fields: [
        field('Resistance, end to end', pot.totalOhms, 'kΩ', 1e3, 'datasheet', 'The board prints “X and Y act like 10K pots”. Each runs from Vcc to GND, its wiper out to Xout or Yout.'),
        field('Left at each end', pot.residualOhms, 'Ω', 1, 'estimate', 'Bench’s estimate: there’s no datasheet for the stick.'),
        field('How far it tilts', pot.turnDegrees, '°', 1, 'estimate', 'Bench’s estimate, edge to edge. Pushed all the way, Bench takes each wiper to the end of its track.'),
        field('Heat each track can take', pot.ratedWatts, 'W', 1, 'estimate', 'Bench’s estimate, as for a small carbon pot. On 3.3 V each takes about 1 mW.', 'P'),
      ],
    },
    {
      title: 'Let go',
      fields: [
        field('Xout rests at', rest.x, '% of Vcc', 0.01, 'estimate', 'Bench’s estimate. A real stick’s pots aren’t set exactly in the middle, nor to each other: read yours, and give your program a dead zone.'),
        field('Yout rests at', rest.y, '% of Vcc', 0.01, 'estimate', 'Bench’s estimate, as for X.'),
      ],
    },
    {
      title: 'Its button',
      fields: [
        field('Contacts, closed', button.closedOhms, 'Ω', 1, 'estimate', 'Bench’s estimate, as for the TL1105 push button. The board prints “SEL shorts to ground when pressed”: nothing pulls Sel up, so use INPUT_PULLUP.'),
        field('Rated for', button.ratedAmps, 'mA', 1e-3, 'estimate', 'Bench’s estimate, as for the TL1105.'),
      ],
    },
  ],
};
