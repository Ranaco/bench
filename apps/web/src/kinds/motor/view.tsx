import { Segmented } from '../../components/Segmented';
import { formatSI } from '../../format';
import { MotorSymbol } from '../simple-symbols';
import { amps, volts, type KindView } from '../view';
import { MOTOR_MODELS, motorModelFor } from './model';
import { motorSheet } from './sheet';
import { Shaft } from './shaft';

const rpm = (value: number) => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.abs(value))} rpm`;

export const motorView: KindView = {
  Controls: ({ part, reading, holds, onHold, onProp }) => (
    <>
      <Segmented
        label="Motor"
        options={MOTOR_MODELS.map((m) => ({ value: m.id, label: m.label, detail: m.detail }))}
        value={motorModelFor(part.props).id}
        onChange={(id) => {
          onProp(part.id, 'model', id);
        }}
      />
    <div className="notice-row">
      <p>{reading?.motor?.held ? 'Held still: a finger on its shaft.' : 'Free to turn.'}</p>
      <button
        type="button"
        className="ghost"
        aria-pressed={holds.has(part.id)}
        onClick={() => {
          onHold(part.id, !holds.has(part.id));
        }}
      >
        {holds.has(part.id) ? 'Let go' : 'Hold its shaft'}
      </button>
    </div>
    </>
  ),
  state: (reading, part) => {
    const m = reading.motor;
    if (!m) return undefined;
    if (m.held) return (reading.amps ?? 0) > motorModelFor(part.props).spec.ratedAmps ? 'Held still: all it draws turns to heat, more than it can take for long' : 'Held still';
    return Math.abs(m.rpm) < 1 ? 'Stopped' : 'Turning';
  },
  rows: (part, reading) => {
    const m = reading.motor;
    const { spec } = motorModelFor(part.props);
    const gears = spec.gearRatio ?? 1;
    // A gear motor's wheel turns at its output: the motor inside spins 48 times as fast.
    const speed = (value: number) => (gears === 1 ? rpm(value) : `${rpm(value / gears)} at its output · ${rpm(value)} inside`);
    const rated =
      gears === 1
        ? `${formatSI(spec.ratedAmps, 'A', { trim: true })} for good · ${rpm(spec.maxRpm)}`
        : `3 to ${formatSI(spec.volts, 'V', { trim: true })} · ${rpm(spec.noLoadRpm / gears)} at its output, free`;
    return [
      ['Current through it', amps(reading.amps)],
      ['Across it', volts(reading.volts)],
      ...(m
        ? ([
            ['Speed', speed(m.rpm)],
            ['Pushing back as it turns', volts(m.backEmf)],
          ] as const)
        : []),
      ['Rated for', rated],
    ];
  },
  overWarning: (part) => `Turning faster than it’s built to (${rpm(motorModelFor(part.props).spec.maxRpm)} inside).`,
  sheet: (props) => motorSheet(props),
  Symbol: MotorSymbol,
  label: (part) => [part.label, motorModelFor(part.props).board],
  Actuator: Shaft,
};
