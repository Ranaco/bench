import type * as THREE from 'three';
import { isInside } from '../core/model';

/**
 * Which piece a pointer is on, given everything under it from nearest to furthest: the nearest that is a piece of
 * the model and is shown. Looked through (x-ray), the nearest piece inside the part comes first, where the pointer
 * is over one: its outside is no longer in the way of pointing at it.
 */
export function pieceUnder<P extends string>(
  under: readonly THREE.Object3D[],
  through: boolean,
  pieceOf: (object: THREE.Object3D) => P | undefined,
  shown: (object: THREE.Object3D) => boolean,
): P | undefined {
  const pieces = under.filter((object) => shown(object) && pieceOf(object) !== undefined);
  const hit = (through ? pieces.find(isInside) : undefined) ?? pieces.at(0);
  return hit && pieceOf(hit);
}
