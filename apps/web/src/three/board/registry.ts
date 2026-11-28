import type { PartKind } from '../../builder/board';
import { supplyFor } from '../../kinds/battery/model';
import { capacitorSpec } from '../../kinds/capacitor/model';
import { turnOf } from '../../kinds/knob/model';
import { motorModelFor } from '../../kinds/motor/model';
import { DRAWN_SLOWER } from '../../kinds/motor/shaft';
import { buildE522 } from '../battery/buildE522';
import { E522_INFO } from '../battery/pieces';
import { buildCapacitor } from '../capacitor/buildCapacitor';
import { CAP_INFO } from '../capacitor/pieces';
import { buildCarrier } from '../driver/buildCarrier';
import { CARRIER_INFO } from '../driver/pieces';
import { CARRIER_PINS } from '../driver/pololu713';
import { buildDevKitC } from '../esp32/buildDevKitC';
import { BOARD_PINS } from '../esp32/devkitc';
import { DK_INFO } from '../esp32/pieces';
import { buildKnob, type KnobModel } from '../knob/buildKnob';
import { PIECES as KNOB_INFO } from '../knob/pieces';
import { buildFaulhaber, type FaulhaberModel } from '../motor/buildFaulhaber';
import { FAULHABER_INFO } from '../motor/pieces';
import { buildTransistor } from '../transistor/buildTransistor';
import headerUrl from '../shells/kicad/pinheader-1x08.glb?url';
import { loadedShell, loadShell } from '../shells/load';
import { Q_INFO } from '../transistor/pieces';
import type { Kind3d } from './kind3d';

/** A quarter turn about the board's up, either way: what most models need to lie along their symbol. */
const QUARTER = Math.PI / 2;
const yaw = (angle: number) => ({ euler: [0, angle, 0] as const });

/** The same pin ids on the board and on the model. */
const same = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, id]));

/** Bench's ESP32 pins, as pins on the DevKitC's two headers: `front1` is the first pin of the front row. */
const DEVKITC_PINS = Object.fromEntries(Object.entries(BOARD_PINS).map(([id, { row, index }]) => [id, `${row}${String(index + 1)}`]));

/** What each model was last set to by `update`, so an update that changes nothing says so (and nothing is redrawn). */
const lastSet = new WeakMap<object, number>();
const changes = (model: object, value: number) => {
  if (lastSet.get(model) === value) return false;
  lastSet.set(model, value);
  return true;
};

/** Pieces that work the part: its shaft, turned (a knob) or held still (a motor). */
const SHAFT: ReadonlySet<string> = new Set(['shaft']);

const knob: Kind3d<KnobModel> = {
  key: () => 'knob',
  // Closed up on the board, its inside can't be seen: the two tinted arcs over its track (a shape of their own for
  // every turn of the knob) aren't drawn, which lets resting knobs be drawn together.
  build: () => {
    const model = buildKnob();
    model.setTinted(false);
    return model;
  },
  stance: () => ({ euler: [0, 0, 0] }),
  pins: () => ({ a: 'pin1', wiper: 'pin2', b: 'pin3' }),
  info: KNOB_INFO,
  actuators: SHAFT,
  update(model, part) {
    const turn = turnOf(part.props);
    if (!changes(model, turn)) return false;
    model.setTurn(turn);
    return true;
  },
};

// Lying on its side, + terminal at the top of the symbol, the shaft out to the left. Its shaft turns as the 2D
// symbol's does, slowed down to be seen.
const motor: Kind3d<FaulhaberModel> = {
  key: (props) => motorModelFor(props).id,
  build: (props) => (motorModelFor(props).id === 'faulhaber-1516' ? buildFaulhaber() : undefined),
  stance: () => yaw(-QUARTER),
  pins: () => same('plus', 'minus'),
  info: FAULHABER_INFO,
  actuators: SHAFT,
  update(model, _part, reading) {
    const angle = (((reading?.motor?.turns ?? 0) / DRAWN_SLOWER) % 1) * 2 * Math.PI;
    if (!changes(model, angle)) return false;
    model.setShaft(-angle);
    return true;
  },
};

/**
 * The parts that have a model, and how each stands over its symbol (docs/3d.md). A kind left out, or settings a
 * kind can't build (`build` gives undefined), show a marker saying there's no model yet: the symbol is still there,
 * on the table. Ground and wire taps never get one.
 */
export const KIND3D: Partial<Readonly<Record<PartKind, Kind3d>>> = {
  knob,
  // Its + lead (model +x is + → −) down the symbol, + at the top.
  capacitor: {
    key: (props) => String(props.uf),
    build: (props) => buildCapacitor(capacitorSpec(props)),
    stance: () => yaw(-QUARTER),
    pins: () => same('plus', 'minus'),
    info: CAP_INFO,
  },
  // Emitter, base, collector along model +x: turned so the collector is at the top, as the symbol has it.
  transistor: {
    key: () => 'to92',
    build: buildTransistor,
    stance: () => yaw(QUARTER),
    pins: () => same('collector', 'base', 'emitter'),
    info: Q_INFO,
  },
  // The headers run down the symbol's sides, pin 1 at the top: the front row on the left, the back row on the right.
  esp32: {
    key: () => 'devkitc',
    build: buildDevKitC,
    stance: () => yaw(-QUARTER),
    pins: () => DEVKITC_PINS,
    info: DK_INFO,
  },
  motor,
  // Pololu's carrier, turned so its control pins face left, as the driver's symbol has them: its headers are KiCad's.
  driver: {
    key: () => 'pololu-713',
    preload: () => loadShell(headerUrl),
    build: () => {
      const header = loadedShell(headerUrl);
      return header && buildCarrier(header);
    },
    stance: () => yaw(Math.PI),
    pins: () => CARRIER_PINS,
    info: CARRIER_INFO,
  },
  // Lying flat, its snaps towards the top of the symbol, + on the left.
  battery: {
    key: (props) => supplyFor(props.supply).id,
    build: (props) => (supplyFor(props.supply).id === '9v' ? buildE522() : undefined),
    stance: () => ({ euler: [-QUARTER, 0, 0] }),
    pins: () => same('plus', 'minus'),
    info: E522_INFO,
  },
};

/** Kinds that never stand anything on the table: their symbols are all there is. */
export const NO_MODEL_NEEDED: ReadonlySet<PartKind> = new Set(['ground', 'junction']);
