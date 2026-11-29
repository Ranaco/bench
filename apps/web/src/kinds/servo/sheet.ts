import { TOWERPRO_SG90 as SG90 } from '@bench/engine';
import { field, type SpecSheet } from '../sheet';

const [LOW, HIGH] = SG90.endPulses;
const US = 1e-6;
const FS90 = 'From FEETECH’s FS90 datasheet, a 9 g micro servo of the same kind: the SG90’s isn’t published.';

export const SERVO_SHEET: SpecSheet = {
  maker: 'TowerPro',
  model: 'SG90',
  description: 'The blue 9 g micro servo: a small motor, gears and a position sensor, turning its arm to where its pulses say.',
  document:
    'towerpro.com.tw/product/sg90-7; the one-page “SG90 9 g Micro Servo” sheet (pulse widths, travel, dead band); FEETECH FS90 datasheet (current)',
  in3d: 'In 3D it’s built by Bench to the six sizes on TowerPro’s page: 22.7 × 12.2 mm, 32.3 mm across its tabs, 27 mm to the top of the case and 30.3 mm to the top of the shaft. The shape of its top, its arm and its blue aren’t published: drawn.',
  sections: [
    {
      title: 'Pulses',
      fields: [
        field('Pulse for one end (0°)', LOW * US, 'ms', 1e-3, 'datasheet', '“~1 ms pulse is all the way to the left”: the sheet’s −90°.'),
        field('Pulse for the middle (90°)', ((LOW + HIGH) / 2) * US, 'ms', 1e-3, 'datasheet', '“1.5 ms pulse is middle”.'),
        field('Pulse for the other end (180°)', HIGH * US, 'ms', 1e-3, 'datasheet', '“~2 ms pulse is all the way to the right”: the sheet’s +90°.'),
        field('Travel', SG90.travelDegrees, '°', 1, 'datasheet', '“Approximately 180 degrees”. TowerPro, answering a review, says 0–150°, but gives no pulses for it.'),
        field('Dead band', SG90.deadbandMicroseconds * US, 'µs', 1e-6, 'datasheet', 'A change in pulse smaller than this doesn’t move it. TowerPro’s own pages say 1 µs.'),
        field('Pulse period', 0.02, 'ms', 1e-3, 'datasheet', 'One pulse every 20 ms (50 Hz). Bench reads only each pulse’s width.'),
      ],
    },
    {
      title: 'Motion and supply',
      fields: [
        field('Rated supply', SG90.ratedVolts, 'V', 1, 'datasheet', '“Operating voltage: 4.8v”.'),
        field('Speed', SG90.secondsPer60, 's', 1, 'datasheet', 'Per 60°, with nothing on the arm, at 4.8 V. Bench scales it with the supply.'),
        field('Current holding still', SG90.idleAmps, 'mA', 1e-3, 'typical', FS90),
        field('Current turning', SG90.movingAmps, 'mA', 1e-3, 'typical', `${FS90} Nothing on the arm, at 4.8 V.`),
        field('Lowest supply that turns it', SG90.minVolts, 'V', 1, 'estimate', 'Not published.'),
        field('Signal input', SG90.inputOhms, 'kΩ', 1e3, 'estimate', 'Not published. Bench takes a 3.3 V ESP32’s pulses as enough; FEETECH says its FS90 works with 3.3 V signals.'),
      ],
    },
    {
      title: 'Limits (warned, not simulated)',
      fields: [
        field('Most supply', SG90.maxVolts, 'V', 1, 'datasheet', 'TowerPro, answering a review on its SG90 page: “Voltages from 4.8V – 6V are fine.”'),
        field('Stall torque', 1.8, 'kg·cm', 1, 'datasheet', 'At 4.8 V. Bench puts nothing on its arm, so it never stalls.'),
      ],
    },
  ],
};
