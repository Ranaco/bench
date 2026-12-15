import type { PieceInfo } from '../core/model';

/** The thumbstick's pieces: its board and header, the stick's frame, its two pots and its button, and the dome and cap you push. */
export const STICK_PIECES = ['board', 'header', 'pins', 'frame', 'potX', 'potY', 'button', 'dome', 'cap'] as const;
export type StickPiece = (typeof STICK_PIECES)[number];

const FILE = 'Adafruit’s board file for its thumbstick breakout (product 512, joystick.brd)';
const PHOTO = 'scaled off Adafruit’s photo of it, so rough';

export const STICK_INFO: Readonly<Record<StickPiece, PieceInfo>> = {
  board: {
    name: 'Board',
    does: 'Joins the stick’s pins to the row of five: both pots’ ends to Vcc and GND, their wipers to Xout and Yout, the button to Sel and GND. It prints what each pin is, and that “SEL shorts to ground when pressed”.',
    source: `${FILE}: 38.1 mm square, corners cut 3.81, four 3.2 mm holes. How thick it is isn’t given: drawn 1.6. Blue, by eye from Adafruit’s photo: a stand-in.`,
  },
  header: {
    name: 'Header',
    does: 'The plastic strip holding the five pins in a row, 2.54 mm apart, so they go into a breadboard’s holes. Adafruit sell the board without it: you solder a strip on.',
    source: 'Its pins’ places are in the board file; the strip’s size is drawn, as a common one.',
  },
  pins: {
    name: 'Pins',
    does: 'Five pins: Vcc, Xout, Yout, Sel, GND. Give Vcc 3.3 V and GND; Xout and Yout are each a pot’s wiper, anywhere from 0 V to Vcc; Sel is joined to GND while the stick is pressed in, and to nothing otherwise.',
    source: `${FILE}: their order and the holes they’re in, as the board prints them. 0.64 mm square, 0.025 in, as a breadboard takes (BusBoard’s sheets).`,
  },
  frame: {
    name: 'Gimbal frame',
    does: 'The metal frame the stick swings in: two slotted arms at right angles, one turning each pot, so pushing it any way turns X’s pot by how far it’s gone left or right and Y’s by how far forward or back.',
    source: `${FILE}: its four legs’ holes, 15.24 by 13.3 mm apart. How high it stands is drawn.`,
  },
  potX: {
    name: 'X pot',
    does: 'A 10 kΩ pot turned by the stick going left and right: its wiper is Xout. Pushed right, Xout rises towards Vcc (Bench’s choice: the board doesn’t say which way).',
    source: `${FILE}: its three pins in a row 10.16 mm left of the stick’s middle (the pot the file calls V). “X and Y act like 10K pots”, the board prints. Its housing is drawn.`,
  },
  potY: {
    name: 'Y pot',
    does: 'A 10 kΩ pot turned by the stick going forward and back: its wiper is Yout. Pushed away from the header, Yout rises (Bench’s choice).',
    source: `${FILE}: its three pins in a row 10.16 mm from the stick’s middle, towards the header (the pot the file calls H). Its housing is drawn.`,
  },
  button: {
    name: 'Button',
    does: 'A push switch under the stick: press the stick straight down and it joins Sel to GND. Nothing on the board pulls Sel up, so give its GPIO INPUT_PULLUP, and it reads LOW while pressed.',
    source: `${FILE}: its four pins, 6.35 mm apart, on the far side of the stick. Its housing is drawn, white as in Adafruit’s photo.`,
  },
  dome: {
    name: 'Dome',
    does: 'The top of the gimbal’s ball: it tilts with the stick and covers the frame’s slots.',
    source: `Not in the board file: 26 mm across, ${PHOTO}.`,
  },
  cap: {
    name: 'Cap',
    does: 'What your thumb pushes: any way to move it, straight down to press its button. Let go and its springs bring it back to the middle, though not quite to where each pot reads half of Vcc.',
    source: `Not in the board file: 20 mm across, ${PHOTO}. How far it tilts, 25° each way, is Bench’s estimate.`,
  },
};
