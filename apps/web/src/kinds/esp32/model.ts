import { adcReading, NotWrittenYet, TICK, USB_VOLTS, type Circuit, type Esp32Model, type Readings } from '@bench/engine';
import type { ChipPin } from '../../sim/readings';
import { record } from '../capacitor/model';
import { cutBack, defineKind } from '../kind';
import { ESP32_ADC, ESP32_BODY, ESP32_GPIOS, ESP32_PINS } from './board';

/** A pin's voltage over the last little while: what the Graph draws for an ESP32. */
export const PIN_TRACE_SECONDS = 5;

/** Whether a board's USB cable is plugged in, from its props: plugged, unless it's been unplugged. */
export const usbPlugged = (props: { readonly usb?: string | number }) => props.usb !== 'unplugged';

/** What happens to one ESP32's pins over time, by pin id ("gpio4"). */
interface ChipMemo {
  /** Each pin's recent voltage; for the 3V3 and 5V pins ("v3", "v5"), the lowest in each step. */
  readonly traces: Map<string, { times: number[]; volts: number[] }>;
  /** Each pin's last level while reading, and how many times it's changed. */
  readonly changes: Map<string, { level: ChipPin['level']; changes: number }>;
  /** Each analog pin's lowest and highest analogRead() value seen. */
  readonly analogSeen: Map<string, [number, number]>;
  /** Its brownouts as last counted, and when the last of them was. */
  brownout: { count: number; at: number | undefined };
  /**
   * What its USB cable has brought in since its heat was last worked out: joules, over how many seconds, and when
   * it was last added to. The cable is outside the circuit, so the engine's own sums don't hold it: it's read each
   * time the board is (once a frame), where everything else is added up tick by tick.
   */
  usb: { joules: number; seconds: number; at: number | undefined };
}

/** What a rewind keeps of a chip's memo: everything but its traces, which are cut back instead. */
interface ChipSaved {
  readonly changes: [string, { level: ChipPin['level']; changes: number }][];
  readonly analogSeen: [string, [number, number]][];
  readonly brownout: ChipMemo['brownout'];
  readonly usb: ChipMemo['usb'];
}

/** What a part method gives, or undefined while it isn't written. */
export function attempt<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch (error) {
    if (error instanceof NotWrittenYet) return undefined;
    throw error;
  }
}

/** A circuit's readings as they stand, for a part's own methods to read from. */
export function readingsOf(c: Circuit): Readings {
  return {
    time: c.time,
    dt: TICK,
    ambient: c.ambient,
    voltage: (node) => c.voltage(node),
    across: (a, b) => c.across(a, b),
    branchCurrent: () => 0,
  };
}

/** Watts coming into the board by its USB cable right now: nothing unplugged, or while its code isn't written. */
function usbWatts(chip: Esp32Model, c: Circuit): number {
  return USB_VOLTS * (attempt(() => chip.usbAmps(readingsOf(c))) ?? 0);
}

/**
 * Each of the board's GPIO pins as the circuit stands: its voltage against the chip's GND, the resistance holding it
 * there (all from one elimination), and whether nothing is: its 50 nA of leak could move it further than the supply.
 */
export function chipPins(chip: Esp32Model, c: Circuit) {
  const pins = ESP32_GPIOS.flatMap((p) => {
    const gpioPart = chip.pins.get(p.gpio);
    return gpioPart ? [{ ...p, gpioPart }] : [];
  });
  const ohmsOf = c.resistancesBetween(pins.map((p) => [p.gpioPart.pin, chip.gnd] as const));
  return pins.map((p, i) => {
    const ohms = ohmsOf[i] ?? Infinity;
    const { leakAmps, supplyVolts } = p.gpioPart.spec;
    return { ...p, volts: c.across(p.gpioPart.pin, chip.gnd), ohms, floating: leakAmps * ohms > supplyVolts };
  });
}

export const esp32 = defineKind<Esp32Model, ChipMemo>({
  kind: 'esp32',
  name: 'ESP32 board',
  tile: 'ESP32',
  blurb: 'An ESP32-DevKitC: a microcontroller that runs your program, powered from USB or a battery on its 5V pin',
  group: 'chips',
  aliases: ['microcontroller', 'mcu', 'brain', 'arduino', 'devkit', 'controller', 'chip', 'wifi'],
  pins: ESP32_PINS.map(({ id, name, x, y }) => ({ id, name, x, y })),
  box: { x: -ESP32_BODY.halfX - 20, y: -ESP32_BODY.halfY, width: 2 * ESP32_BODY.halfX + 40, height: 2 * ESP32_BODY.halfY },
  labelAbove: true,
  defaults: { usb: 'plugged' },
  modules: ['esp32', 'gpio', 'regulator', 'radio'],
  create: (label, nodes, props, code) =>
    new code.esp32(
      label,
      nodes.v3,
      nodes.gnd,
      Object.fromEntries(ESP32_GPIOS.map((p) => [p.gpio, nodes[p.id]])),
      { v5: nodes.v5, usb: usbPlugged(props) },
      undefined,
      [nodes.gnd2, nodes.gnd3],
      new Set(ESP32_GPIOS.filter((p) => p.inputOnly).map((p) => p.gpio)),
      code.gpio,
      code.regulator,
    ),
  memo: () => ({ traces: new Map(), changes: new Map(), analogSeen: new Map(), brownout: { count: 0, at: undefined }, usb: { joules: 0, seconds: 0, at: undefined } }),
  /**
   * Its pins over time: each one's voltage, its level changes while reading, and its analog range. A floating pin's
   * voltage means nothing, so it leaves a gap in the trace and counts towards nothing.
   */
  track: ({ c, part, memo, failed }) => {
    if (failed) return;
    if (part.brownouts !== memo.brownout.count) memo.brownout = { count: part.brownouts, at: c.time };
    const since = memo.usb.at === undefined ? 0 : c.time - memo.usb.at;
    if (since > 0) memo.usb = { joules: memo.usb.joules + usbWatts(part, c) * since, seconds: memo.usb.seconds + since, at: c.time };
    else memo.usb.at = c.time;
    // Its supply: the lowest each pin got since the last step, so a dip of a millisecond still shows.
    const lowest = part.takeLowest();
    for (const [id, low, node] of [['v3', lowest.v3, part.vdd], ['v5', lowest.v5, part.v5]] as const) {
      let trace = memo.traces.get(id);
      if (!trace) {
        trace = { times: [], volts: [] };
        memo.traces.set(id, trace);
      }
      // No step since the last (an edit, solved without time passing): as it stands now.
      record(trace, c.time, Number.isFinite(low) ? low : c.across(node, part.gnd), PIN_TRACE_SECONDS);
    }
    for (const { id, gpio: number, gpioPart: gpio, volts, ohms, floating } of chipPins(part, c)) {
      let trace = memo.traces.get(id);
      if (!trace) {
        trace = { times: [], volts: [] };
        memo.traces.set(id, trace);
      }
      record(trace, c.time, floating ? Number.NaN : volts, PIN_TRACE_SECONDS);
      if (gpio.mode !== 'output') {
        const level = attempt(() => gpio.read(volts, ohms));
        const seen = memo.changes.get(id) ?? { level: undefined, changes: 0 };
        const changed = level !== undefined && level !== 'unknown' && seen.level !== undefined && seen.level !== 'unknown' && level !== seen.level;
        memo.changes.set(id, { level, changes: seen.changes + (changed ? 1 : 0) });
      }
      const unit = ESP32_ADC[number];
      if (unit !== undefined && !floating) {
        const value = adcReading(volts, unit);
        const range = memo.analogSeen.get(id);
        memo.analogSeen.set(id, range ? [Math.min(range[0], value), Math.max(range[1], value)] : [value, value]);
      }
    }
  },
  trace: (memo, pinId) => (pinId === undefined ? undefined : memo.traces.get(pinId)),
  // Its traces are cut back when time goes back (what's before then is as it was); the rest is small, and kept whole.
  rewind: {
    save: (memo): ChipSaved => ({ changes: [...memo.changes], analogSeen: [...memo.analogSeen], brownout: memo.brownout, usb: { ...memo.usb } }),
    restore: (memo, saved, time) => {
      const was = saved as ChipSaved;
      for (const trace of memo.traces.values()) cutBack(trace, time);
      memo.changes.clear();
      for (const [id, change] of was.changes) memo.changes.set(id, change);
      memo.analogSeen.clear();
      for (const [id, range] of was.analogSeen) memo.analogSeen.set(id, range);
      memo.brownout = was.brownout;
      memo.usb = { ...was.usb };
    },
  },
  // A board on USB is fed from outside the circuit: its heat is what comes in by the cable, less what it passes on
  // to the rest of the board (which the engine has as watts it gave). Of that, its regulator's share is the drop
  // from its 5V pin to its 3V3 pin at the current the 3V3 side draws; the chip and the rest of the board have the
  // remainder. With no regulator written there's no telling them apart.
  heat: ({ c, part, memo }, { watts, amps, volts }) => {
    const usb = memo.usb.seconds > 0 ? memo.usb.joules / memo.usb.seconds : usbWatts(part, c);
    memo.usb = { joules: 0, seconds: 0, at: memo.usb.at };
    const total = Math.max(0, watts + usb);
    const regulated = attempt(() => part.regulator.mode(readingsOf(c))) !== undefined;
    const regulator = Math.min(total, Math.max(0, (volts(part.v5) - volts(part.vdd)) * amps));
    return { watts: total, supplied: usb, ...(regulated ? { spots: { regulator, chip: total - regulator } } : {}) };
  },
  read: ({ c, part, memo, written, failed, amps, program }) => {
    const pins: Record<string, ChipPin> = {};
    let over = false;
    const readings = readingsOf(c);
    for (const { id, gpio: number, gpioPart: gpio, volts: measured, ohms, floating: adrift } of chipPins(part, c)) {
      const volts = failed ? 0 : measured;
      const floating = failed || adrift;
      const pinAmps = written && !failed ? attempt(() => gpio.current(readings)) : undefined;
      const spec = gpio.spec;
      const unit = ESP32_ADC[number];
      // Past the datasheet: more than its typical drive current, or (on a pin something's holding) a voltage outside
      // what a pin may be given. A floating pin's voltage means nothing, so it can't be over.
      const outside = !floating && (volts > spec.maxVolts || volts < -0.3);
      if ((pinAmps ?? 0) > spec.sourceAmps || (pinAmps ?? 0) < -spec.sinkAmps || outside) over = true;
      pins[id] = {
        gpio: number,
        mode: gpio.mode,
        high: gpio.high,
        level: written && !failed ? attempt(() => gpio.read(volts, ohms)) : undefined,
        volts,
        amps: pinAmps,
        changes: memo.changes.get(id)?.changes ?? 0,
        analogRange: memo.analogSeen.get(id),
        // Shown where the program reads it as a number; a pin it reads as HIGH or LOW needn't say.
        analog: unit === undefined || floating || !program?.analogPins.has(number) ? undefined : adcReading(volts, unit),
        floating,
        servo: program?.servoPins.get(number),
      };
    }
    const supplyAmps = failed ? 0 : (amps ?? 0);
    const live = written && !failed;
    const volts5 = live ? c.across(part.v5, part.gnd) : 0;
    const power = {
      usb: part.usb,
      volts5,
      pinAmps: live ? part.pinAmps(readings) : 0,
      regulator: live ? part.regulator.mode(readings) : undefined,
      state: live ? part.power : undefined,
      brownouts: part.brownouts,
      sinceBrownout: memo.brownout.at === undefined ? undefined : c.time - memo.brownout.at,
    };
    const chip = { pins, supplyAmps, readout: failed ? undefined : program?.readout(pins, supplyAmps), power, radio: program?.radio };
    // Past its regulator's absolute maximum on the 5V pin, too.
    const overInput = live && volts5 > part.regulator.spec.maxInputVolts;
    return { volts: failed ? 0 : c.across(part.vdd, part.gnd), over: written && (over || overInput), chip };
  },
});
