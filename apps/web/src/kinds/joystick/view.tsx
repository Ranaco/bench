import { ADAFRUIT_512 } from '@bench/engine';
import { formatSI } from '../../format';
import { amps, volts, type KindView } from '../view';
import { Cap, FootprintCap } from './controls';
import { STICK_SHEET } from './sheet';
import { StickIcon, StickSymbol } from './symbol';

/** Where it's pushed, in words: "right 40 %, away 10 %", or "in the middle". */
function pushedTo(x: number, y: number): string {
  const part = (value: number, plus: string, minus: string) => (Math.abs(value) < 0.005 ? undefined : `${value > 0 ? plus : minus} ${String(Math.round(Math.abs(value) * 100))} %`);
  const words = [part(x, 'right', 'left'), part(y, 'away', 'towards you')].filter((w) => w !== undefined);
  return words.length > 0 ? words.join(', ') : 'in the middle, let go';
}

export const joystickView: KindView = {
  Controls: ({ part, reading, holds, onHold }) => (
    <div className="notice-row">
      <p>{reading?.stick?.pressed ? 'Pressed in: Sel is joined to GND.' : 'Drag its cap on the board to push it. Pressed in, it joins Sel to GND.'}</p>
      <button
        type="button"
        className="ghost"
        aria-pressed={holds.has(part.id)}
        onClick={() => {
          onHold(part.id, !holds.has(part.id));
        }}
      >
        {holds.has(part.id) ? 'Let go' : 'Press in'}
      </button>
    </div>
  ),
  rows: (_part, reading) => {
    const stick = reading.stick;
    if (!stick) return [];
    return [
      ['Pushed', pushedTo(stick.x, stick.y)],
      ['Xout', volts(stick.xVolts)],
      ['Yout', volts(stick.yVolts)],
      ['Sel', stick.pressed ? 'joined to GND' : 'open (nothing on the board pulls it up)'],
      ['Into Vcc, down both pots', amps(reading.amps)],
    ];
  },
  overWarning: () =>
    `Over what Bench takes its pots to stand, ${formatSI(ADAFRUIT_512.pot.ratedWatts, 'W', { trim: true })} each (an estimate: there's no datasheet for the stick). On an ESP32, give it 3.3 V: what its analog pins read up to.`,
  sheet: () => STICK_SHEET,
  Symbol: StickSymbol,
  Icon: StickIcon,
  label: (part) => [part.label],
  Actuator: Cap,
  FootprintActuator: FootprintCap,
};
