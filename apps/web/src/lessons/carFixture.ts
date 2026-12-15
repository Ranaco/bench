/**
 * Lesson 11's car, as its first step has it built, for the tests of the lessons that drive it (car.test.ts,
 * remote.test.ts): every part and wire as the lesson says, and its motors driven the way a program drives them.
 */
import { arduino } from '@bench/engine';
import { addWire, EMPTY_BOARD, type Board, type PartKind, type Rotation } from '../builder/board';
import { place } from '../builder/fixtures';
import { WHEEL_ID } from '../car/masses';
import { addCircuitBoard } from '../layout/doc';
import { UNITS_PER_MM } from '../three/board/scale';

/** Puts a part at (x, y) mm, turned. */
export function put(board: Board, kind: PartKind, x: number, y: number, rotation: Rotation = 0, props?: Record<string, string | number>) {
  const added = place(board, kind, x * UNITS_PER_MM, y * UNITS_PER_MM, props);
  return { board: { ...added.board, parts: added.board.parts.map((p) => (p.id === added.id ? { ...p, rotation } : p)) }, id: added.id };
}

/** The car as the lesson's first step has it built, every wire as it says. */
export function carBoard({ usb = 'unplugged' }: { usb?: string } = {}) {
  let board = addCircuitBoard(EMPTY_BOARD, 'chassis', { x: 0, y: 0, width: 220, height: 140 }).board;
  const ids: Record<string, string> = {};
  const add = (name: string, kind: PartKind, x: number, y: number, rotation: Rotation = 0, props?: Record<string, string | number>) => {
    const added = put(board, kind, x, y, rotation, props);
    board = added.board;
    ids[name] = added.id;
  };
  add('axle', 'axle', 185, 70);
  add('left', 'motor', 45, 25, 90, { model: 'tt', wheel: WHEEL_ID });
  add('right', 'motor', 45, 115, 90, { model: 'tt', wheel: WHEEL_ID, mount: 'flipped' });
  add('servo', 'servo', 150, 70);
  add('chip', 'esp32', 110, 70, 0, { usb });
  add('driver', 'driver', 80, 70);
  add('pack', 'battery', 110, 110, 0, { supply: '4aa' });
  const wire = (a: string, aPin: string, b: string, bPin: string) => {
    board = addWire(board, { part: ids[a], pin: aPin }, { part: ids[b], pin: bPin });
  };
  wire('pack', 'plus', 'chip', 'v5');
  wire('pack', 'plus', 'driver', 'vm');
  wire('pack', 'plus', 'servo', 'vcc');
  wire('pack', 'minus', 'chip', 'gnd');
  wire('pack', 'minus', 'driver', 'gnd2');
  wire('pack', 'minus', 'servo', 'gnd');
  wire('chip', 'v3', 'driver', 'vcc');
  wire('chip', 'gnd2', 'driver', 'gnd');
  wire('chip', 'v3', 'driver', 'stby');
  wire('chip', 'gpio32', 'driver', 'ain1');
  wire('chip', 'gpio33', 'driver', 'ain2');
  wire('chip', 'gpio25', 'driver', 'pwma');
  wire('chip', 'gpio26', 'driver', 'bin1');
  wire('chip', 'gpio27', 'driver', 'bin2');
  wire('chip', 'gpio14', 'driver', 'pwmb');
  wire('left', 'plus', 'driver', 'ao1');
  wire('left', 'minus', 'driver', 'ao2');
  wire('right', 'plus', 'driver', 'bo1');
  wire('right', 'minus', 'driver', 'bo2');
  wire('chip', 'gpio13', 'servo', 'signal');
  return { board, ids };
}

const { HIGH, LOW } = arduino;
/** AIN1, AIN2, PWMA, BIN1, BIN2, PWMB: on the ESP32's 3V3 side, the one with free holes beside it. */
export const DRIVER_PINS = [32, 33, 25, 26, 27, 14];

/** The left motor's and the right one's way: 1 forwards, −1 backwards, 0 off; with the right one flipped in code, or not. */
export function motors(left: number, right: number, flipped: boolean) {
  const set = (in1: number, in2: number, pwm: number, way: number) => {
    arduino.digitalWrite(in1, way > 0 ? HIGH : LOW);
    arduino.digitalWrite(in2, way < 0 ? HIGH : LOW);
    arduino.digitalWrite(pwm, way === 0 ? LOW : HIGH);
  };
  set(32, 33, 25, left);
  set(26, 27, 14, flipped ? -right : right);
}

