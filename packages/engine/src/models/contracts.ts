/**
 * What the rest of Bench needs from each part's code: its pins as nodes, what it reports (a temperature, a charge, a
 * pin's mode), and how it's built. Any code for a part works on the board as long as it keeps to these, whether it's
 * Bench's default, the learner's own from a lesson, or a project's own copy.
 */
import type { CellSpec } from '../parts/battery';
import type { ElectrolyticSpec } from '../parts/electrolytic';
import type { ResistorSpec } from '../parts/resistor';
import type { Side } from '../parts/slide-switch';
import type { LedSpec } from './led/default';
import type { SwitchSpec } from './switch/default';
import type { PotSpec } from './potentiometer/default';
import type { Inside, TransistorSpec } from './transistor/default';
import type { MotorSpec } from './motor/default';
import type { AxleSpec, Steered } from '../parts/axle';
import type { RadioPath, RadioSpec } from '../parts/radio';
import type { ChannelInputs, DriverPins, DriverSpec, Outputs } from './driver/default';
import type { RegulatorMode, RegulatorSpec } from './regulator/default';
import type { BoardPower, ChipPower } from '../parts/esp32';
import type { DiodeSpec } from '../parts/diode';
import type { ServoMode, ServoSpec } from '../parts/servo';
import type { GpioMode, GpioSpec, Level } from './gpio/default';
import type { Node, Part, Readings } from '../types';

export interface BatteryModel extends Part {
  readonly plus: Node;
  readonly minus: Node;
}

export interface ResistorModel extends Part {
  readonly a: Node;
  readonly b: Node;
  readonly spec: ResistorSpec;
  readonly burnt: boolean;
  readonly temperature: number;
}

export interface LedModel extends Part {
  readonly anode: Node;
  readonly cathode: Node;
  readonly spec: LedSpec;
  readonly burnt: boolean;
  readonly temperature: number;
}

export interface SwitchModel extends Part {
  readonly a: Node;
  readonly b: Node;
  readonly spec: SwitchSpec;
  closed: boolean;
}

export interface SlideSwitchModel extends Part {
  readonly common: Node;
  readonly a: Node;
  readonly b: Node;
  readonly spec: SwitchSpec;
  side: Side;
}

export interface PotentiometerModel extends Part {
  readonly a: Node;
  readonly wiper: Node;
  readonly b: Node;
  readonly spec: PotSpec;
  /** Ohms from pin 1 to the wiper, and from the wiper to pin 3. */
  legs(): readonly [number, number];
}

export interface CapacitorModel extends Part {
  readonly a: Node;
  readonly b: Node;
  /** Volts it's holding, a to b, as of the last tick. */
  readonly held: number;
  settle(r: Parameters<NonNullable<Part['settle']>>[0], dt: number): void;
}

export interface ElectrolyticModel extends Part {
  readonly plus: Node;
  readonly minus: Node;
  readonly spec: ElectrolyticSpec;
  readonly held: number;
}

export interface TransistorModel extends Part {
  readonly collector: Node;
  readonly base: Node;
  readonly emitter: Node;
  readonly spec: TransistorSpec;
  /** The nodes just inside its base and collector leads: there once its stamp has run. */
  readonly inside: Inside;
  /** Bench's own: the highest collector-to-emitter volts since last asked, and starts again. */
  takeHighest?(): number;
}

export interface MotorModel extends Part {
  readonly plus: Node;
  readonly minus: Node;
  readonly spec: MotorSpec;
  /** The winding's current at the end of the last step, A. */
  readonly amps: number;
  /** How fast the shaft turns, radians per second: a car on its wheel sets it too (see vehicle/vehicle.ts). */
  speed: number;
  /** How far the shaft has turned, radians: kept in step with `speed`. */
  angle: number;
  /** The volts it makes by turning. */
  readonly backEmf: number;
  /** True while something holds the shaft still. */
  held: boolean;
}

export interface DriverModel extends Part {
  readonly pins: DriverPins;
  readonly spec: DriverSpec;
  /** STBY as last read: HIGH to run. */
  readonly stby: boolean;
  /** Each channel's inputs as last read: A, then B. */
  readonly inputs: readonly [ChannelInputs, ChannelInputs];
  /** Each channel's outputs: A, then B. */
  readonly outputs: readonly [Outputs, Outputs];
  /** True while its logic supply is high enough to run. */
  readonly powered: boolean;
  /** True while an input sits between LOW and HIGH. */
  readonly uncertain: boolean;
  /** The current out of a channel's OUT1, through its load, and back in at OUT2. */
  loadAmps(r: Readings, channel: 0 | 1): number;
}

export interface RegulatorModel extends Part {
  readonly input: Node;
  readonly output: Node;
  readonly gnd: Node;
  readonly spec: RegulatorSpec;
  /** The volts it puts out for `vin` volts in. */
  regulate(vin: number): number;
  /** The current out of its output, into what it powers. */
  outputAmps(r: Readings): number;
  /** What it's doing, from its input and output now. */
  mode(r: Readings): RegulatorMode;
}

export interface DiodeModel extends Part {
  readonly anode: Node;
  readonly cathode: Node;
  readonly spec: DiodeSpec;
}

export interface ServoModel extends Part {
  readonly vplus: Node;
  readonly gnd: Node;
  readonly signal: Node;
  readonly spec: ServoSpec;
  /** Where its arm points, degrees: 0 at one end of its travel. */
  readonly angle: number;
  /** Where its pulses tell it to go, degrees; undefined with none. */
  readonly target: number | undefined;
  readonly moving: boolean;
  /** The width of the pulses reaching its signal pin right now, µs: set by whoever wires it up. */
  pulse: () => number | undefined;
  /** Where the arm is after one more step, told `microseconds` and able to turn `step` degrees in it. */
  aim(microseconds: number, step: number): number;
  mode(): ServoMode;
}

export interface AxleModel extends Part {
  readonly spec: AxleSpec;
  /** Each front wheel's angle after the last step, degrees: + turns the car to its left. */
  readonly left: number;
  readonly right: number;
  /** Where the servo's arm points now, degrees, or undefined with none: set by whoever builds the car. */
  servo: () => number | undefined;
  /** From the axle back to the back wheels' axle, m: set by whoever builds the car. */
  wheelbase: number;
  /** Each front wheel's angle for the servo's arm at `servoAngle` degrees. */
  steer(servoAngle: number): Steered;
}

/** The radio link between two ESP32s (not a part in the circuit: Bench's air asks it about each message). */
export interface RadioModel {
  readonly spec: RadioSpec;
  /** The signal's strength where it's heard, dBm, along `path`. */
  strength(path: RadioPath): number;
}

export interface GpioModel extends Part {
  readonly pin: Node;
  readonly spec: GpioSpec;
  mode: GpioMode;
  high: boolean;
  /** What it reads at `volts` against the chip's ground, held there through `ohms`. */
  read(volts: number, ohms: number): Level;
}

export interface Esp32Model extends Part {
  readonly vdd: Node;
  readonly gnd: Node;
  /** The 5V pin: into its regulator. */
  readonly v5: Node;
  /** True while a USB cable powers it. */
  readonly usb: boolean;
  readonly spec: GpioSpec;
  /** The regulator from its 5V pin to its 3V3 pin. */
  readonly regulator: RegulatorModel;
  /** Running, reset or starting up; undefined until the board's first step. */
  readonly power: ChipPower | undefined;
  /** Its radio on, listening, as it is once a program starts Wi-Fi: it draws more. Set by the program's Machine. */
  radioOn: boolean;
  /** How many times its supply has sagged below the brownout level while it ran. */
  readonly brownouts: number;
  /** When it started running this time, s. */
  readonly bootedAt: number;
  /** The current into the board from its USB cable. */
  usbAmps(r: Readings): number;
  /** The current into the board at its 5V pin, from whatever's wired there. */
  pinAmps(r: Readings): number;
  /** The lowest its 3V3 and 5V pins have been since last asked, every step counted; starts again from now. */
  takeLowest(): { readonly v3: number; readonly v5: number };
  /** Each GPIO by its number: GPIO4 is pins.get(4). */
  readonly pins: ReadonlyMap<number, GpioModel>;
  /** Pins that can only read. */
  readonly inputOnly: ReadonlySet<number>;
}

/** How each code module builds its part. A composite takes the code of the part inside it, last. */
export interface ModuleClasses {
  battery: new (name: string, plus: Node, minus: Node, volts: number, ohms: number) => BatteryModel;
  resistor: new (name: string, a: Node, b: Node, ohms: number, spec?: ResistorSpec) => ResistorModel;
  led: new (name: string, anode: Node, cathode: Node, spec?: LedSpec) => LedModel;
  switch: new (name: string, a: Node, b: Node, closed?: boolean, spec?: SwitchSpec) => SwitchModel;
  'slide-switch': new (
    name: string,
    common: Node,
    a: Node,
    b: Node,
    side?: Side,
    spec?: SwitchSpec,
    contact?: ModuleClasses['switch'],
  ) => SlideSwitchModel;
  potentiometer: new (name: string, a: Node, wiper: Node, b: Node, turn?: number, spec?: PotSpec) => PotentiometerModel;
  capacitor: new (name: string, a: Node, b: Node, farads: number) => CapacitorModel;
  electrolytic: new (
    name: string,
    plus: Node,
    minus: Node,
    spec?: ElectrolyticSpec,
    capacitor?: ModuleClasses['capacitor'],
  ) => ElectrolyticModel;
  transistor: new (name: string, collector: Node, base: Node, emitter: Node, spec?: TransistorSpec) => TransistorModel;
  diode: new (name: string, anode: Node, cathode: Node, spec?: DiodeSpec) => DiodeModel;
  motor: new (name: string, plus: Node, minus: Node, spec?: MotorSpec) => MotorModel;
  driver: new (name: string, pins: DriverPins, spec?: DriverSpec, grounds?: readonly Node[]) => DriverModel;
  regulator: new (name: string, input: Node, output: Node, gnd: Node, spec?: RegulatorSpec) => RegulatorModel;
  servo: new (name: string, vplus: Node, gnd: Node, signal: Node, spec?: ServoSpec, start?: number) => ServoModel;
  axle: new (name: string, spec?: AxleSpec) => AxleModel;
  radio: new (name: string, spec?: RadioSpec) => RadioModel;
  gpio: new (name: string, pin: Node, vdd: Node, gnd: Node, spec?: GpioSpec) => GpioModel;
  esp32: new (
    name: string,
    vdd: Node,
    gnd: Node,
    gpios: Readonly<Record<number, Node>>,
    power: BoardPower,
    spec?: GpioSpec,
    grounds?: readonly Node[],
    inputOnly?: ReadonlySet<number>,
    gpio?: ModuleClasses['gpio'],
    regulator?: ModuleClasses['regulator'],
  ) => Esp32Model;
}

/** A code module: one part's code, in one file. */
export type ModuleId = keyof ModuleClasses;

/** A full set of code, one class per module: what a board builds its parts from. */
export type Code = { readonly [K in ModuleId]: ModuleClasses[K] };

/** Every module, in the order a learner meets them (the built-ins first). */
export const MODULES: readonly ModuleId[] = [
  'battery',
  'resistor',
  'led',
  'switch',
  'slide-switch',
  'potentiometer',
  'capacitor',
  'electrolytic',
  'transistor',
  'gpio',
  'esp32',
  'diode',
  'motor',
  'driver',
  'regulator',
  'servo',
  'axle',
  'radio',
];

/** Cell specs, for code that builds a battery from one. */
export type { CellSpec };
