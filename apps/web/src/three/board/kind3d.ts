import type * as THREE from 'three';
import type { PlacedPart } from '../../builder/board';
import type { PartReading } from '../../sim';
import type { Model3d, PieceInfo } from '../core/model';

/** A part's settings, as saved with the board. */
type Props = PlacedPart['props'];

/**
 * How a model stands over its part's symbol on the tilted board: turned by `euler` (radians, three.js's XYZ order, in
 * the model's own frame: millimetres, y up), with its point `at` put over the part's middle (the middle of its
 * footprint, unless given). It is then lowered until its lowest point touches the table. Model +x is the board's
 * right and model +z the board's down, so a model built pin 1 → pin 2 along +x lies along a symbol whose pins run
 * left to right as it is.
 */
export interface Stance {
  readonly euler: readonly [number, number, number];
  readonly at?: readonly [number, number, number];
  /** The height in the model (mm, after `euler`) that rests on what it's on: its lowest point, unless given. */
  readonly base?: number;
}

/**
 * A kind of part in the whole-board 3D view: how to build its model, where it stands, which of its pins is which,
 * and how it follows the live circuit. Models are plain three.js (docs/3d.md §3), built once any outside they
 * reuse has loaded.
 */
export interface Kind3d<M extends Model3d = Model3d> {
  /** Settings that change the model: a different key means build it again (a capacitor's size, a motor's type). */
  key(props: Props): string;
  /** Loads anything the model is built from (a reused outside). Until it has, `build` gives undefined. */
  preload?(props: Props): Promise<unknown>;
  /** Undefined: these settings have no model yet (a battery pack still to come), or what it's built from is still loading. */
  build(props: Props): M | undefined;
  stance(props: Props, model: M): Stance;
  /** Each of the part's pins on the board, by id, as the model's own pin id. */
  pins(props: Props): Readonly<Record<string, string>>;
  /** What each piece is, for its card. */
  readonly info: Readonly<Record<string, PieceInfo>>;
  /** Pieces that work the part when pressed or dragged: a knob's shaft, a button's cap. */
  readonly actuators?: ReadonlySet<string>;
  /**
   * Where the part's heat is made, when its kind says so (an ESP32's is in its regulator and its chip, not in its
   * board): the model's pieces for each spot its kind's `heat` names. Looked at for heat, those pieces take their
   * own spot's colour and the rest of the model is cold.
   */
  readonly spots?: Readonly<Record<string, readonly string[]>>;
  /**
   * Brings the model in line with the board and the live circuit, and says what changed that you can see: nothing
   * (false), something that moved (true: a shaft turned, so its shadow did), or only how it's lit or coloured
   * ('look': an LED came on, and no shadow is any different).
   */
  update?(model: M, part: PlacedPart, reading: PartReading | undefined): boolean | 'look';
}

/** An axial part's leads' span as its model is built to (mm, to a hundredth: holes' places are sums of floats). */
const SPAN_STEP = 100;

/**
 * A part's settings as its model is built from them: its own, and (bent to fit a circuit board's holes) its leads'
 * span, so a bent part has a model of its own (layout/footprints.ts BEND).
 */
export function modelProps(part: PlacedPart): Props {
  return part.span === undefined ? part.props : { ...part.props, span: Math.round(part.span * SPAN_STEP) / SPAN_STEP };
}

/** A model standing on the board for one part. */
export interface Standing {
  readonly part: PlacedPart;
  readonly kind: Kind3d;
  readonly model: Model3d;
  /** The group that places it: scaled to drawing units, turned and put over its symbol. */
  readonly group: THREE.Group;
}
