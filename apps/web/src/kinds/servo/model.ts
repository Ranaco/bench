import type { ServoModel } from '@bench/engine';
import { defineKind } from '../kind';

/** Where its arm turns about, on its symbol. */
export const SERVO_PIVOT = { x: 16, y: 0 };

export const servo = defineKind<ServoModel>({
  kind: 'servo',
  name: 'Servo',
  blurb:
    'A hobby servo: a motor, gears and a position sensor in one case. The width of the pulses on its signal wire says where its arm points, and it holds it there',
  group: 'output',
  aliases: ['sg90', 'steering', 'arm', 'angle'],
  // As its three wires come out of the case: brown, red, orange.
  pins: [
    { id: 'gnd', x: -60, y: -20, name: 'GND (brown)' },
    { id: 'vcc', x: -60, y: 0, name: 'V+ (red)' },
    { id: 'signal', x: -60, y: 20, name: 'signal (orange)' },
  ],
  box: { x: -60, y: -36, width: 112, height: 72 },
  defaults: {},
  modules: ['servo'],
  create: (label, nodes, _props, code) => new code.servo(label, nodes.vcc, nodes.gnd, nodes.signal),
  read: ({ c, part, written, failed, servoSignal }) => {
    if (!written || failed) return { servo: undefined };
    const supplyVolts = c.across(part.vplus, part.gnd);
    return {
      volts: supplyVolts,
      over: supplyVolts > part.spec.maxVolts,
      servo: {
        angle: part.angle,
        target: part.target,
        moving: part.moving,
        signal: servoSignal ?? { kind: 'unwired' },
        supplyVolts,
        starved: part.mode() === 'starved',
      },
    };
  },
});
