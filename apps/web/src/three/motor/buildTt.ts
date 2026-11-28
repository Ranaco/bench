import * as THREE from 'three';
import { materialFor, type FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { TT_PIECES, type TtPiece } from './pieces';
import { TERMINAL } from './tt3777';

/**
 * The TT gear motor as three.js meshes (docs/3d.md), one group per piece: Adafruit's own model of it, reused (give
 * `buildTt` the loaded shell). It lies on its narrow side: its length along z, the motor's end towards −z, and its
 * output shaft level, along x. The upper terminal, Bench's +, is the origin.
 */
export interface TtModel extends Model3d<TtPiece> {
  /** Turns the output shaft to an angle, radians. */
  setShaft(angle: number): void;
  /** The output shaft's own mesh, which turns. */
  readonly shaft: THREE.Mesh;
}

/** What each piece is made of (docs/3d.md §4): stand-ins. The gearbox's yellow is Adafruit's model's. */
const MADE_OF: Readonly<Record<TtPiece, FinishName>> = {
  gearbox: 'yellowBody',
  outputShaft: 'whiteBody',
  can: 'steel',
  cap: 'blackBody',
  tail: 'steel',
  terminals: 'tin',
};

/** A piece of Adafruit's model, laid on its side: the shaft it has standing up (along y) goes level (along x). */
const laid = (geometry: THREE.BufferGeometry) => geometry.clone().rotateZ(-Math.PI / 2);

export function buildTt(shell: Shell): TtModel {
  // Taken apart: the output shaft and the motor's parts lift clear of the gearbox.
  const lift: Record<TtPiece, number> = { gearbox: 0, outputShaft: 14, can: 0, cap: 0, tail: 0, terminals: 6 };
  const k = kit(TT_PIECES, MADE_OF, lift);
  const { add } = k;
  add('gearbox', laid(shell.gearboxBack));
  add('gearbox', laid(shell.gearboxFront));
  // The output shaft is on the model's own x axis, so it turns about it where it is.
  const shaft = add('outputShaft', laid(shell.shaft));
  add('can', laid(shell.can));
  add('cap', laid(shell.cap));
  add('tail', laid(shell.tail));
  const terminals = laid(shell.terminals);
  add('terminals', terminals, k.own(materialFor('tin')));

  // The two terminals: on the side of the end cap, one above the motor's axis and one below. Each one's pin is the
  // middle of its outer face.
  const [above, below] = [new THREE.Box3(), new THREE.Box3()];
  const corners = terminals.getAttribute('position');
  const corner = new THREE.Vector3();
  for (let i = 0; i < corners.count; i++) {
    corner.fromBufferAttribute(corners, i);
    (corner.y > 0 ? above : below).expandByPoint(corner);
  }
  const out = above.max.x;
  const along = (above.min.z + above.max.z) / 2;
  const [upper, lower] = [(above.min.y + above.max.y) / 2, (below.min.y + below.max.y) / 2];
  const pin = (id: string, name: string, y: number): PinDecl => ({ id, name, at: [0, y - upper, 0], direction: [1, 0, 0], widthMm: TERMINAL.wide.mm });
  const anchors = {
    plus: k.anchor('terminals', out + 2, upper, along),
    minus: k.anchor('terminals', out + 2, lower, along),
    shaft: k.anchor('outputShaft', 20, 0, 0),
  };
  const base = k.model([out, upper, along], [pin('plus', '+', upper), pin('minus', '−', lower)], anchors);
  return {
    ...base,
    shaft,
    setShaft(angle) {
      shaft.rotation.x = angle;
    },
  };
}
