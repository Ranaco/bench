import { ADAFRUIT_3777_TT, FAULHABER_1516_009SR, type MotorModel, type MotorSpec } from '@bench/engine';
import { defineKind, type Props } from '../kind';

/** The motors in the kit: the precise one Lessons 7 and 8 use, and the gear motor a robot car runs on. */
export const MOTOR_MODELS = [
  { id: 'faulhaber-1516', label: 'Faulhaber 1516', detail: '9 V micromotor', board: '1516 SR', spec: FAULHABER_1516_009SR },
  { id: 'tt', label: 'TT gear motor', detail: '6 V, gears 1:48', board: 'TT 1:48', spec: ADAFRUIT_3777_TT },
] as const satisfies readonly { id: string; label: string; detail: string; board: string; spec: MotorSpec }[];

export type MotorModelId = (typeof MOTOR_MODELS)[number]['id'];

/** The motor a part's saved setting names: the Faulhaber when it names none (every motor before there was a choice). */
export const motorModelFor = (props: Props) => MOTOR_MODELS.find((m) => m.id === props.model) ?? MOTOR_MODELS[0];

/**
 * A TT motor flipped upside down: rolled half a turn about its own length, as a robot car's second motor is mounted,
 * the mirror image of its first. Its output shaft is where it was (it's in the middle of the gearbox's height, and the
 * roll keeps its place along the motor) but faces the other way, so the same current turns its wheel the other way.
 * Upright, unless its setting says so; only a TT motor has a way up that matters.
 */
export const isFlipped = (props: Props) => props.mount === 'flipped' && motorModelFor(props).id === 'tt';

/** Radians a second in one rpm. */
export const RPM = (2 * Math.PI) / 60;

/** How long its speed is averaged over, s: fifty PWM cycles at 10 ms, so their ripple averages out. */
const AVERAGE_SECONDS = 0.5;

/**
 * Two averages in a row this close count as steady. Ours: wider than what's left of PWM's ripple in a half-second
 * average, far narrower than the change across a spin-up.
 */
const STEADY_SHARE = 0.03;

/** Its speed, added up a half second at a time: the one filling now and the two before it. */
interface MotorMemo {
  halves: { start: number; sum: number; count: number }[];
  /** The energy in its spin at the last readout, J: what it has taken since that went into spinning faster isn't heat. */
  spin: number | undefined;
}

export const motor = defineKind<MotorModel, MotorMemo>({
  kind: 'motor',
  name: 'Motor',
  blurb: 'A DC motor: current through it turns its shaft, and turning, it pushes back',
  group: 'output',
  aliases: ['dc motor', 'gear motor', 'tt', 'faulhaber', 'wheel', 'spin', 'drive'],
  pins: [
    { id: 'plus', x: 0, y: -60, name: 'plus (+)' },
    { id: 'minus', x: 0, y: 60, name: 'minus (−)' },
  ],
  box: { x: -30, y: -60, width: 60, height: 120 }, // out to its circle
  // A TT motor can have a wheel on its shaft (car/masses.ts WHEEL_ID): none, unless given. And be mounted upside
  // down (isFlipped): upright, unless given.
  defaults: { model: 'faulhaber-1516', wheel: 'none', mount: 'upright' },
  modules: ['motor'],
  create: (label, nodes, props, code) => new code.motor(label, nodes.plus, nodes.minus, motorModelFor(props).spec),
  memo: () => ({ halves: [], spin: undefined }),
  track: ({ c, part, memo, written, failed }) => {
    if (!written || failed) return;
    const start = Math.floor(c.time / AVERAGE_SECONDS) * AVERAGE_SECONDS;
    if (memo.halves.at(-1)?.start !== start) memo.halves = [...memo.halves.slice(-2), { start, sum: 0, count: 0 }];
    const half = memo.halves.at(-1);
    if (!half) return;
    half.sum += part.speed / RPM;
    half.count += 1;
  },
  read: ({ part, memo, written, failed }) => {
    if (!written || failed) return { motor: undefined };
    const rpm = part.speed / RPM;
    // The two whole half seconds before the one filling now.
    const whole = memo.halves.slice(0, -1).map((half) => half.sum / Math.max(half.count, 1));
    const [before, last] = memo.halves.length === 3 ? whole : [undefined, undefined];
    const steady = before !== undefined && last !== undefined && Math.abs(last - before) <= STEADY_SHARE * Math.max(Math.abs(last), Math.abs(before));
    return {
      motor: { rpm, turns: part.angle / (2 * Math.PI), backEmf: part.backEmf, held: part.held, averageRpm: last, steady },
      // Its rated current is a limit for good (heat), not for a moment: only spinning faster than it's built to warns.
      over: Math.abs(rpm) > part.spec.maxRpm,
    };
  },
  // Everything it takes ends up as heat, in its winding or in friction, except what's gone into its spin since the
  // last readout (which comes back as heat, or as current, when it slows).
  heat: ({ part, memo }, { watts, seconds }) => {
    const spin = 0.5 * part.spec.inertia * part.speed ** 2;
    const gained = spin - (memo.spin ?? spin);
    memo.spin = spin;
    return { watts: watts - gained / seconds };
  },
  // A finger on its shaft: held still for as long as it's pressed.
  press: (part, down) => {
    if (part.held === down) return false;
    part.held = down;
    return true;
  },
});
