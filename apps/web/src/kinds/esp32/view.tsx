import { Segmented } from '../../components/Segmented';
import type { ChipPin, ChipPowerReading, ReadoutPin } from '../../sim';
import type { RadioReading } from '../../sim/readings';
import { Esp32Symbol } from './symbol';
import { PinPane } from './graph';
import { amps, nameOnly, volts, type KindView, type Row } from '../view';
import { ESP32_SHEET } from './sheet';
import { usbPlugged } from './model';

/** What its regulator is doing, in words. */
const REGULATOR_TEXT = {
  holding: 'holding 3.3 V',
  dropout: 'not enough room: its input, less 1.1 V',
  off: 'off: nothing coming in',
} as const;

/** What the chip is doing, in words. */
const CHIP_TEXT = {
  running: 'running your program',
  reset: 'held in reset: its 3.3 V is too low',
  booting: 'starting up',
} as const;

/** Below this into the pin, it's USB doing the work. */
const FROM_PIN_AMPS = 1e-3;

/**
 * Where its 5 V comes from, and how much. Plugged in with a battery on the pin too, whichever is higher does the work:
 * USB's diode stops a higher battery pushing back into the computer.
 */
function fiveVolts(power: ChipPowerReading): string {
  const fromPin = !power.usb || power.pinAmps > FROM_PIN_AMPS;
  return `${volts(power.volts5)} · ${fromPin ? `${amps(power.pinAmps)} in at the pin` : 'from USB'}`;
}

/** How a pin is set up, in words. */
const MODE_TEXT = { input: 'input', pullup: 'input, pull-up', pulldown: 'input, pull-down', output: 'output' } as const;

/** What a pin reads, in words. */
const LEVEL_TEXT = { high: 'HIGH', low: 'LOW', unknown: '? (could be either)' } as const;

/** A pin that went both ways within one readout: faster than anyone could read HIGH, then LOW. */
/** Its radio's rows: nothing while Wi-Fi is off and it has never sent or heard anything. */
function radioRows(radio: RadioReading | undefined): Row[] {
  if (!radio) return [];
  const rows: Row[] = [];
  if (radio.wifi) rows.push(['Wi-Fi', `on, listening · ${radio.mac}${radio.espnow ? ' · ESP-NOW started' : ''}`]);
  if (radio.sent > 0 || radio.heard > 0) {
    rows.push(['ESP-NOW', `sent ${String(radio.sent)}, ${String(radio.delivered)} said they got it · heard ${String(radio.heard)}`]);
  }
  if (radio.last) rows.push(['Last heard', `${String(radio.last.rssi)} dBm from ${radio.last.from}`]);
  if (radio.blocked.length > 0) {
    rows.push(['ADC2 while Wi-Fi is on', `GPIO ${radio.blocked.join(', ')}: analogRead gave 0. Wi-Fi uses ADC2: read GPIO 32–39 (ADC1) instead.`]);
  }
  return rows;
}

const switching = (pin: ChipPin | ReadoutPin) => 'switches' in pin && pin.switches >= 2;

/** What an output pin is doing: driving HIGH or LOW, or switching between them. */
function driving(pin: ChipPin | ReadoutPin): string {
  if (pin.servo !== undefined) return `sending servo pulses, ${(pin.servo / 1000).toFixed(2)} ms each`;
  if ('switches' in pin && switching(pin)) return `switching, HIGH ${String(Math.round(pin.highShare * 100))}% of the time`;
  return pin.high ? 'driving HIGH' : 'driving LOW';
}

export const esp32View: KindView = {
  Controls: ({ part, onProp }) => (
    <Segmented
      label="USB cable"
      options={[
        { value: 'plugged', label: 'Plugged in', detail: 'powered by USB' },
        { value: 'unplugged', label: 'Unplugged', detail: 'by its 5V pin' },
      ]}
      value={usbPlugged(part.props) ? 'plugged' : 'unplugged'}
      onChange={(value) => {
        onProp(part.id, 'usb', value);
      }}
    />
  ),
  callout: ['5V pin', '3V3 to GND', 'Out of its 3.3 V supply', 'Chip'],
  rows: (_part, reading) => {
    const chip = reading.chip;
    if (!chip) return [];
    // While a program runs, the pins as a multimeter shows them: 4 times a second, averaged in between.
    const shown = chip.readout ?? chip;
    const { power } = chip;
    const brownouts = power.brownouts === 0 ? '' : ` · browned out ${String(power.brownouts)}×`;
    const rows: Row[] = [
      ['5V pin', fiveVolts(power)],
      ['Regulator', power.regulator ? REGULATOR_TEXT[power.regulator] : '—'],
      ['3V3 to GND', volts(reading.volts)],
      ['Chip', `${power.state ? CHIP_TEXT[power.state] : '—'}${brownouts}`],
      ['Out of its 3.3 V supply', amps(shown.supplyAmps)],
    ];
    const idle: string[] = [];
    for (const pin of Object.values<ChipPin | ReadoutPin>(shown.pins)) {
      // A plain input nothing holds (bare, or wired to something that doesn't: an open button, an LED that's off):
      // not worth a row of its own.
      if (pin.mode === 'input' && pin.floating) {
        idle.push(String(pin.gpio));
        continue;
      }
      const level = pin.mode === 'output' ? driving(pin) : pin.level ? LEVEL_TEXT[pin.level] : '—';
      const at = pin.floating ? 'floating' : volts(pin.volts);
      const analog = pin.analog === undefined ? '' : ` · analogRead ${String(pin.analog)}`;
      const current = pin.mode === 'input' || pin.amps === undefined ? '' : ` · ${amps(pin.amps)}`;
      const average = switching(pin) ? ' on average' : '';
      // Two lines, always: what it's doing, then the numbers. One line that wraps only sometimes makes the rows
      // below jump each time it changes.
      rows.push([`GPIO${String(pin.gpio)}`, `${MODE_TEXT[pin.mode]} · ${level}\n${at}${analog}${current}${average}`]);
    }
    // All 30 of the board's GPIOs may be here: their numbers, once, in order.
    if (idle.length > 0) rows.push(['Floating inputs', `GPIO ${idle.sort((a, b) => Number(a) - Number(b)).join(', ')}`]);
    rows.push(...radioRows(chip.radio));
    return rows;
  },
  overWarning: (_part, reading) =>
    (reading.chip?.power.volts5 ?? 0) > 15
      ? 'Its 5V pin is past the 15 V its regulator can take (the AMS1117’s absolute maximum). Bench doesn’t model the damage, so it only warns.'
      : 'A pin is past what the datasheet allows: more than its typical 40 mA out or 28 mA in, or a voltage outside −0.3 to 3.6 V. Bench doesn’t model the damage, so it only warns.',
  sheet: () => ESP32_SHEET,
  in3d: true,
  Graph: PinPane,
  graphRank: 4,
  Symbol: Esp32Symbol,
  label: nameOnly,
};
