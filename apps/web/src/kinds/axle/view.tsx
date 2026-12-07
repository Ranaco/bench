import { STARTER_AXLE } from '@bench/engine';
import type { KindView } from '../view';
import { AXLE_SHEET } from './sheet';
import { AxleIcon, AxleSymbol, LiveAxleWheels } from './symbol';

/** An angle the way a wheel turns it: left or right of straight ahead. */
function turned(degrees: number): string {
  const size = Math.abs(degrees);
  if (size < 0.05) return 'straight ahead';
  return `${size.toFixed(1)}° ${degrees > 0 ? 'left' : 'right'}`;
}

export const axleView: KindView = {
  callout: ['Left wheel', 'Right wheel', 'Servo arm'],
  rows: (_part, reading) => {
    const axle = reading.axle;
    if (!axle) return [];
    return [
      ['Left wheel', turned(axle.left)],
      ['Right wheel', turned(axle.right)],
      ['Servo arm', axle.servoAngle === undefined ? 'no servo on its car: it points straight ahead' : `${String(Math.round(axle.servoAngle))}°`],
      ['Wheelbase', `${axle.wheelbase.toFixed(0)} mm back to the driven wheels`],
      ['Furthest lock', `${String(STARTER_AXLE.maxLock)}° either way`],
    ];
  },
  state: (reading) => {
    const axle = reading.axle;
    if (axle?.servoAngle === undefined) return undefined;
    const [inner, outer] = Math.abs(axle.left) >= Math.abs(axle.right) ? [axle.left, axle.right] : [axle.right, axle.left];
    if (Math.abs(inner) < 0.05) return 'Straight ahead.';
    return Math.abs(Math.abs(inner) - Math.abs(outer)) < 0.05
      ? 'Both wheels turned the same: going round a bend, the inner one should turn more.'
      : `Turning ${inner > 0 ? 'left' : 'right'}: the inner wheel turns ${Math.abs(inner - outer).toFixed(1)}° more than the outer.`;
  },
  sheet: () => AXLE_SHEET,
  Symbol: AxleSymbol,
  Icon: AxleIcon,
  label: (part) => [part.label],
  Actuator: LiveAxleWheels,
};
