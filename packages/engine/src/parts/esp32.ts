import { ESP32_GPIO, Gpio, type GpioSpec } from '../models/gpio/default';
import { Regulator } from '../models/regulator/default';
import type { GpioModel, ModuleClasses, RegulatorModel } from '../models/contracts';
import { awgArea, conductorOhms, COPPER } from '../materials';
import type { Node, Part, Readings, Stamp } from '../types';
import { Diode, DIODES_BAT760 } from './diode';

/** A USB port's supply, V: what the USB standard sets its power pin at. */
export const USB_VOLTS = 5;

/**
 * A USB port's 5 V reaches the board through a cable: here 1 m with 28 AWG copper for its power and ground wires
 * (common in charging cables), so its resistance is worked out from copper, not guessed. The port's own small output
 * resistance isn't included.
 */
export const USB_CABLE_OHMS = 2 * conductorOhms(COPPER, 1, awgArea(28), 25);

/** What the chip itself needs from its 3.3 V, and what it does without it. */
export interface ChipSpec {
  /** What it draws while it runs, A… */
  readonly runningAmps: number;
  /** …and with its radio on, listening, A… */
  readonly listeningAmps: number;
  /** …at this supply, V. */
  readonly atVolts: number;
  /** Its supply falling below this resets it: the brownout detector, V. */
  readonly brownoutVolts: number;
  /** From its supply coming back to your setup() starting, s. */
  readonly bootSeconds: number;
}

/**
 * The ESP32 chip on a DevKitC. Its draw is from the ESP32 Series Datasheet v5.3, Table "Power Consumption by Power
 * Modes": 30 to 68 mA with both cores at 240 MHz and the radio off (Modem-sleep). An Arduino loop() keeps a core busy,
 * so Bench takes the top, 68 mA, and draws it as the resistance that takes 68 mA at 3.3 V: a simplification, so it
 * falls as its supply sags. With Wi-Fi on, the same table's "Wi-Fi/BT Rx and listening" is 95 to 100 mA for the whole
 * chip, and Bench takes the top again, 100 mA; sending is 240 mA, but only for the fraction of a millisecond a short
 * ESP-NOW message takes, so Bench leaves it out. The brownout level is the ESP32 Technical Reference Manual v5.9's level 0, 2.43 V, which
 * ESP-IDF and Arduino set by default. The boot time is Bench's estimate: Espressif doesn't publish one.
 */
export const ESP32_CHIP: ChipSpec = {
  runningAmps: 0.068,
  listeningAmps: 0.1,
  atVolts: 3.3,
  brownoutVolts: 2.43,
  bootSeconds: 0.3,
};

/**
 * Whether the chip is running your program, held in reset with its supply too low (a brownout, or no power at all),
 * or starting up again after one.
 */
export type ChipPower = 'running' | 'reset' | 'booting';

/** How a board gets its power: its 5V pin, and whether a USB cable is plugged in too. */
export interface BoardPower {
  /** The 5V pin: into the regulator, and where USB's 5 V arrives through the board's diode. */
  readonly v5: Node;
  /** True while a USB cable powers it. Unplugged, only its 5V pin does. */
  readonly usb?: boolean;
}

/**
 * ESP32-DevKitC: the chip on its dev board, as far as the circuit sees it. The board's power comes in at 5 V, from
 * USB through a diode or from a battery on its 5V pin, and its regulator turns that into the chip's 3.3 V, on the
 * 3V3 pin. The chip draws its own current from that, and each GPIO is one of your pins. Its 3.3 V sagging below
 * 2.43 V resets it: a brownout.
 *
 * It's a part like any other, made of other parts: the regulator, the USB diode, then each pin. Until your
 * regulator's regulate() and your pin's stamp() are written, the whole board stays out of the circuit.
 */
export class Esp32 implements Part {
  /** Each GPIO by its number: GPIO4 is pins.get(4). */
  readonly pins: ReadonlyMap<number, GpioModel>;
  /** The regulator from the 5V pin to the 3V3 pin: yours from Lesson 9, or Bench's. */
  readonly regulator: RegulatorModel;
  readonly v5: Node;
  readonly usb: boolean;
  /** Running, reset or starting up; undefined until the board's first step. */
  power: ChipPower | undefined;
  /** How many times its supply has sagged below the brownout level while it ran. */
  brownouts = 0;
  /** Its radio on, listening: it draws ESP32_CHIP.listeningAmps instead. Set by the program's Machine. */
  radioOn = false;
  /** When it started running this time, s: when the board first ran, or last finished starting up. */
  bootedAt = 0;
  private startsAt = 0;
  private usbDiode: Diode | undefined;
  /** The lowest its 3V3 and 5V pins have been since takeLowest() last asked, V. */
  private lowest = { v3: Infinity, v5: Infinity };

  constructor(
    readonly name: string,
    /** The 3V3 pin. */
    readonly vdd: Node,
    /** The GND pin. */
    readonly gnd: Node,
    /** The node on each GPIO pin, by its number. */
    gpios: Readonly<Record<number, Node>>,
    power: BoardPower,
    readonly spec: GpioSpec = ESP32_GPIO,
    /** More GND pins, joined to `gnd` inside the board. */
    readonly grounds: readonly Node[] = [],
    /** Pins that can only read (on an ESP32, GPIO34 to 39): no output driver, no pull-up or pull-down. */
    readonly inputOnly: ReadonlySet<number> = new Set(),
    /** The code for one pin: yours from Lesson 6, or Bench's. */
    gpio: ModuleClasses['gpio'] = Gpio,
    /** The code for its regulator: yours from Lesson 9, or Bench's. */
    regulator: ModuleClasses['regulator'] = Regulator,
  ) {
    this.v5 = power.v5;
    this.usb = power.usb ?? true;
    this.pins = new Map(Object.entries(gpios).map(([number, node]) => [Number(number), new gpio(name, node, vdd, gnd, spec)]));
    this.regulator = new regulator(name, this.v5, vdd, gnd);
  }

  stamp(s: Stamp): void {
    this.regulator.stamp(s);
    if (this.usb) {
      // The computer's 5 V, through the cable's two wires, then the board's diode onto its 5V pin.
      const port = s.internal('usb');
      const vbus = s.internal('vbus');
      s.voltageSource(port, this.gnd, USB_VOLTS);
      s.conductance(port, vbus, 1 / USB_CABLE_OHMS);
      this.usbDiode ??= new Diode(this.name, vbus, this.v5, DIODES_BAT760);
      this.usbDiode.stamp(s);
    }
    s.conductance(this.vdd, this.gnd, (this.radioOn ? ESP32_CHIP.listeningAmps : ESP32_CHIP.runningAmps) / ESP32_CHIP.atVolts);
    // The board's other GND pins: the same ground, joined by its copper.
    for (const ground of this.grounds) s.voltageSource(ground, this.gnd, 0);
    for (const gpio of this.pins.values()) gpio.stamp(s);
  }

  /**
   * Whether the chip runs, from its 3.3 V after every step. A board that starts with its power already good is
   * running at once: Bench's boards come already started. One that comes back from a reset takes its boot time first.
   */
  settle(r: Readings): void {
    const v3 = r.across(this.vdd, this.gnd);
    this.lowest = { v3: Math.min(this.lowest.v3, v3), v5: Math.min(this.lowest.v5, r.across(this.v5, this.gnd)) };
    const good = v3 >= ESP32_CHIP.brownoutVolts;
    switch (this.power) {
      case undefined:
        this.power = good ? 'running' : 'reset';
        this.bootedAt = r.time;
        return;
      case 'running':
        if (good) return;
        this.power = 'reset';
        this.brownouts++;
        return;
      case 'reset':
        if (!good) return;
        this.power = 'booting';
        this.startsAt = r.time + ESP32_CHIP.bootSeconds;
        return;
      case 'booting':
        if (!good) this.power = 'reset';
        else if (r.time >= this.startsAt - 1e-9) {
          this.power = 'running';
          this.bootedAt = r.time;
        }
        return;
    }
  }

  /**
   * The lowest its 3V3 and 5V pins have been since this was last asked, every step counted: a dip too short for any
   * screen to show still shows here. Starts again from now.
   */
  takeLowest(): { readonly v3: number; readonly v5: number } {
    const lowest = this.lowest;
    this.lowest = { v3: Infinity, v5: Infinity };
    return lowest;
  }

  /** The current out of the 3V3 supply into everything the chip powers: itself, its own pins, and the circuit. */
  current(r: Readings): number {
    return this.regulator.outputAmps(r);
  }

  /** The current into the board from its USB cable: 0 unplugged. */
  usbAmps(r: Readings): number {
    return this.usbDiode === undefined || !this.usb ? 0 : this.usbDiode.current(r);
  }

  /** The current into the board at its 5V pin, from whatever's wired there: negative while USB feeds the pin out. */
  pinAmps(r: Readings): number {
    return this.regulator.current(r) - this.usbAmps(r);
  }
}
