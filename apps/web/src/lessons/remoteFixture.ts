/**
 * Lesson 12's board and programs, for its tests and the rewind's: the Lesson 11 car, the remote off it (an ESP32 on a
 * 4 × AA pack through a slide switch, with a thumbstick), and each one's program as the lesson has the learner write it.
 */
import { arduino, type Program } from '@bench/engine';
import { addWire, type Board } from '../builder/board';
import { carBoard, DRIVER_PINS, motors, put } from './carFixture';

const { INPUT_PULLUP, LOW, OUTPUT, WIFI_STA, WiFi } = arduino;

/** The car, and the remote off it, 150 mm behind the chassis: wired as the lesson's first step says. */
export function remoteBoard() {
  const car = carBoard();
  let board = car.board;
  const ids: Record<string, string> = { car: car.ids.chip };
  const add = (name: string, kind: Parameters<typeof put>[1], x: number, y: number, props?: Record<string, string | number>) => {
    const added = put(board, kind, x, y, 0, props);
    board = added.board;
    ids[name] = added.id;
  };
  add('remote', 'esp32', -150, 70, { usb: 'unplugged' });
  add('stick', 'joystick', -260, 70);
  add('pack', 'battery', -150, 150, { supply: '4aa' });
  add('power', 'switch', -60, 150);
  const wire = (a: string, aPin: string, b: string, bPin: string) => {
    board = addWire(board, { part: ids[a], pin: aPin }, { part: ids[b], pin: bPin });
  };
  wire('stick', 'vcc', 'remote', 'v3');
  wire('stick', 'gnd', 'remote', 'gnd2');
  wire('stick', 'xout', 'remote', 'gpio34');
  wire('stick', 'yout', 'remote', 'gpio35');
  wire('stick', 'sel', 'remote', 'gpio32');
  wire('pack', 'plus', 'power', 'common');
  wire('power', 'a', 'remote', 'v5');
  wire('pack', 'minus', 'remote', 'gnd');
  return { board, ids };
}

export const labelOf = (board: Board, id: string) => board.parts.find((part) => part.id === id)?.label ?? '?';
/** A chip's address as six bytes. */
export const bytesOf = (mac: string) => mac.split(':').map((byte) => parseInt(byte, 16));

/** The remote: reads the stick, and with `send`, sends it to `car` every 50 ms, X and Y as their top 8 bits. */
export function remote(car: readonly number[] | undefined): Program {
  return {
    setup() {
      arduino.pinMode(32, INPUT_PULLUP);
      if (!car) return;
      WiFi.mode(WIFI_STA);
      arduino.esp_now_init();
      arduino.esp_now_add_peer({ peer_addr: car });
    },
    async loop() {
      const x = arduino.analogRead(34);
      const y = arduino.analogRead(35);
      const pressed = arduino.digitalRead(32) === LOW;
      if (car) arduino.esp_now_send(car, [x >> 4, y >> 4, pressed ? 1 : 0], 3);
      else arduino.Serial.println(`${String(x)} ${String(y)} ${String(pressed)}`);
      await arduino.delay(car ? 50 : 100);
    },
  };
}

/** Round where the stick rests, in the top 8 bits of a reading, either way: the dead zone. */
export const DEAD_ZONE = 24;
/** write(92): the library's nearest pulse to the middle (Lesson 11). */
export const TRIM = 92;

/**
 * The car: its radio on and its address said; with `drive`, it keeps the latest message and drives from it, and with
 * `failsafe`, it stops once it has heard nothing for 300 ms.
 */
export function car({ drive = false, failsafe = false } = {}): Program {
  const steering = new arduino.Servo();
  let latest = [128, 128, 0];
  let rest: readonly number[] | undefined;
  let heardAt = 0;
  return {
    setup() {
      steering.attach(13, 1000, 2000);
      for (const pin of DRIVER_PINS) arduino.pinMode(pin, OUTPUT);
      WiFi.mode(WIFI_STA);
      arduino.Serial.println(WiFi.macAddress());
      if (!drive) return;
      arduino.esp_now_init();
      arduino.esp_now_register_recv_cb((_info, data) => {
        latest = [...data];
        // The first message is the stick at rest: where its middle is.
        rest ??= latest;
        heardAt = arduino.millis();
      });
    },
    loop() {
      const quiet = failsafe && arduino.millis() - heardAt > 300;
      const middle = rest ?? [128, 128];
      const y = latest[1] - middle[1];
      const x = latest[0] - middle[0];
      const way = quiet || Math.abs(y) < DEAD_ZONE ? 0 : Math.sign(y);
      motors(way, way, true);
      steering.write(Math.abs(x) < DEAD_ZONE ? TRIM : TRIM - Math.round(x / 3));
    },
  };
}
