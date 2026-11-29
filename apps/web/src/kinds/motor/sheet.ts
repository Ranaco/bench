import { ADAFRUIT_3777_TT as TT, FAULHABER_1516_009SR as M } from '@bench/engine';
import type { Props } from '../kind';
import { field, type SpecSheet } from '../sheet';
import { motorModelFor } from './model';

/** Radians a second in one rpm. */
const RPM = (2 * Math.PI) / 60;

export const MOTOR_SHEET: SpecSheet = {
  maker: 'Faulhaber',
  model: '1516 T 009 SR',
  description:
    'DC micromotor, 15 mm across, precious-metal brushes, 9 V. Its datasheet gives every number a model needs, the winding’s inductance and the rotor’s inertia included; a hobby gear motor’s doesn’t.',
  document: 'Series 1516 … SR datasheet, edition 2026 Jul. 28, the 009 SR column',
  sections: [
    {
      title: 'At its 9 V',
      fields: [
        field('Speed with nothing on its shaft', M.noLoadRpm, 'rpm', 1, 'datasheet', 'Bench’s model reaches about 12 800: the sheet rounds.', 'n0'),
        field('Current with nothing on its shaft', M.noLoadAmps, 'mA', 1e-3, 'datasheet', 'All of it spent on friction.', 'I0'),
        field('Torque held still', M.stallTorque, 'mNm', 1e-3, 'datasheet', 'Its current held still is 9 V ÷ 32.5 Ω, about 277 mA.', 'MH'),
      ],
    },
    {
      title: 'Inside',
      fields: [
        field('Winding resistance', M.ohms, 'Ω', 1, 'datasheet', 'All a held motor is.', 'R'),
        field('Winding inductance', M.henries, 'µH', 1e-6, 'datasheet', 'Why its current can’t stop at once: the kick.', 'L'),
        field('Torque per amp', M.torquePerAmp, 'mNm/A', 1e-3, 'datasheet', 'Also the volts it makes per radian a second: 6.25 mV.', 'kM'),
        field('Friction', M.frictionTorque, 'mNm', 1e-3, 'datasheet', 'Bearings and brushes.', 'MR'),
        field('Rotor inertia', M.inertia, 'g·cm²', 1e-7, 'datasheet', 'How quickly it speeds up and slows down.', 'J'),
        field('Speed per volt', 60 / (2 * Math.PI) / M.torquePerAmp, 'rpm/V', 1, 'worked-out', 'From the torque per amp. The sheet says 1530.', 'kn'),
      ],
    },
    {
      title: 'Limits',
      fields: [
        field('Current for good', M.ratedAmps, 'mA', 1e-3, 'datasheet', 'Its winding’s thermal limit. Held still on 9 V it draws more: fine for a moment, not for long. Bench doesn’t model its heat yet.', 'IN'),
        field('Fastest', M.maxRpm, 'rpm', 1, 'datasheet', 'Bench warns past it.', 'nmax'),
      ],
    },
  ],
};

const TT_GEARS = TT.gearRatio ?? 1;

/** The TT gear motor: Adafruit's bench test of one, and what Bench works out from it. */
export const TT_SHEET: SpecSheet = {
  maker: 'Adafruit',
  model: 'DC Gearbox Motor, "TT", 1:48 (product 3777)',
  description:
    'The yellow gear motor nearly every two-wheeled robot kit uses: a small motor and plastic gears in one case, 3 to 6 V. Its maker publishes no datasheet, so most of its numbers are worked out from Adafruit’s bench test of one motor, and two are Bench’s estimates.',
  document: 'adafruit.com/product/3777: Technical Details, and the bench test on the page',
  sections: [
    {
      title: 'Adafruit’s bench test, at 6 V',
      fields: [
        field('Speed at its output, free', TT.noLoadRpm / TT_GEARS, 'rpm', 1, 'datasheet', '“160mA @ 250 RPM no-load”. 120 rpm at 3 V and 185 at 4.5 V; Bench’s model lands within 5% of all three.'),
        field('Current, free', TT.noLoadAmps, 'mA', 1e-3, 'datasheet', 'All of it spent on friction: in the motor, and in its gears.'),
        field('Current held still', TT.ratedAmps, 'A', 1, 'datasheet', '“1.5 Amps when stalled” at 6 V; 1.1 A at 3 V, 1.2 A at 4.5 V.'),
        field('Gears', TT_GEARS, ': 1', 1, 'datasheet', 'The motor turns 48 times for each turn of its output shaft: slower, and stronger.'),
      ],
    },
    {
      title: 'Inside, worked out',
      fields: [
        field('Winding resistance', TT.ohms, 'Ω', 1, 'worked-out', '4.5 V ÷ 1.2 A, held still. The 3 V and 6 V runs give 2.7 and 4.0 Ω: “there will be variation from motor to motor”, the page says.', 'R'),
        field('Torque per amp', TT.torquePerAmp, 'mNm/A', 1e-3, 'worked-out', 'From the three free runs: each one’s volts, less its current through the winding, is what it makes by turning.', 'kM'),
        field('Speed per volt, inside', 1 / TT.torquePerAmp / RPM, 'rpm/V', 1, 'worked-out', 'From the torque per amp.', 'kn'),
        field('Friction', TT.frictionTorque, 'mNm', 1e-3, 'worked-out', 'What its 160 mA free at 6 V pays for.', 'MR'),
      ],
    },
    {
      title: 'Estimates',
      fields: [
        field('Winding inductance', TT.henries, 'mH', 1e-3, 'estimate', 'Not published for any motor like it. It only sets how fast its current rises, in about 0.05 ms: far quicker than anything here.', 'L'),
        field('Rotor inertia', TT.inertia, 'g·cm²', 1e-7, 'estimate', 'Not published either: a rotor about 13 mm across and 12 mm long, mostly iron. It gets up to speed in a few tens of milliseconds.', 'J'),
      ],
    },
  ],
};

/** A motor's sheet: its model's. */
export const motorSheet = (props: Props) => (motorModelFor(props).id === 'tt' ? TT_SHEET : MOTOR_SHEET);
