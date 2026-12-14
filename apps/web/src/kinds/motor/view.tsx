import { Segmented } from '../../components/Segmented';
import { formatSI } from '../../format';
import { MotorSymbol } from '../simple-symbols';
import { amps, volts, type KindView } from '../view';
import { WHEEL_ID } from '../../car/masses';
import { isFlipped, MOTOR_MODELS, motorModelFor } from './model';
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
      {motorModelFor(part.props).id === 'tt' && (
        <Segmented
          label="Wheel"
          options={[
            { value: 'none', label: 'None', detail: 'its shaft bare' },
            { value: WHEEL_ID, label: '65 mm wheel', detail: 'Adafruit 3763' },
          ]}
          value={part.props.wheel === WHEEL_ID ? WHEEL_ID : 'none'}
          onChange={(wheel) => {
            onProp(part.id, 'wheel', wheel);
          }}
        />
      )}
      {motorModelFor(part.props).id === 'tt' && (
        <Segmented
          label="Mounted"
          options={[
            { value: 'upright', label: 'Upright', detail: 'as it comes' },
            { value: 'flipped', label: 'Flipped', detail: 'upside down' },
          ]}
          value={isFlipped(part.props) ? 'flipped' : 'upright'}
          onChange={(mount) => {
            onProp(part.id, 'mount', mount);
          }}
        />
      )}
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
  // Its speed, of the fastest it's built to turn (its spec's `maxRpm`: printed for the Faulhaber; for the TT, the
  // free speed its seller measured on 6 V and the tenth more that seller allows): at its output, for a gear motor.
  // A motor running free on a fresh battery is near the end of it; past the end, it's being run too fast.
  dial: (part, reading) => {
    const m = reading.motor;
    if (!m) return undefined;
    const { spec } = motorModelFor(part.props);
    const gears = spec.gearRatio ?? 1;
    const most = spec.maxRpm / gears;
    return { text: rpm(m.rpm / gears), share: Math.abs(m.rpm / gears) / most, full: `of ${rpm(most)}${gears === 1 ? '' : ' at its output'}, the fastest it’s made for` };
  },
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
  // Its symbol is the same either way up: a flipped one says so under it.
  label: (part) => [part.label, isFlipped(part.props) ? `${motorModelFor(part.props).board} · flipped` : motorModelFor(part.props).board],
  Actuator: Shaft,
};
