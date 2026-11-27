import * as THREE from 'three';
import { cylinder, extrudeUp, tube } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { CASE_HIGH, OUTSIDE } from './e522';
import { E522_PIECES, type E522Piece } from './pieces';

const FINISH: Readonly<Record<E522Piece, FinishName>> = {
  jacket: 'greyBody',
  top: 'blackBody',
  plusSnap: 'steel',
  minusSnap: 'steel',
};
/** Taken apart, how far each piece lifts clear of the one below, mm. */
const LIFT: Readonly<Record<E522Piece, number>> = { jacket: 0, top: 10, plusSnap: 18, minusSnap: 18 };

/** A rectangle with rounded corners, centred, for extrudeUp. */
function rounded(halfX: number, halfY: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-halfX + r, -halfY);
  s.lineTo(halfX - r, -halfY);
  s.absarc(halfX - r, -halfY + r, r, -Math.PI / 2, 0, false);
  s.lineTo(halfX, halfY - r);
  s.absarc(halfX - r, halfY - r, r, 0, Math.PI / 2, false);
  s.lineTo(-halfX + r, halfY);
  s.absarc(-halfX + r, halfY - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-halfX, -halfY + r);
  s.absarc(-halfX + r, -halfY + r, r, Math.PI, (3 * Math.PI) / 2, false);
  return s;
}

/**
 * The 9 V battery standing up, its snaps on top, side by side across its width (x). The top of the + stud is the
 * model's origin, the − snap 12.7 mm along +x (docs/3d.md §2).
 */
export function buildE522(): Model3d<E522Piece> {
  const o = OUTSIDE;
  const k = kit(E522_PIECES, FINISH, LIFT);
  const halfX = o.width.mm / 2;
  const halfZ = o.thick.mm / 2;
  const below = CASE_HIGH - o.top.mm;

  k.add('jacket', extrudeUp(rounded(halfX, halfZ, o.corner.mm), 0, below));
  k.add('top', extrudeUp(rounded(halfX, halfZ, o.corner.mm), below, o.top.mm));
  const plusX = -o.apart.mm / 2;
  const minusX = o.apart.mm / 2;
  k.add('plusSnap', cylinder(o.stud.mm / 2, CASE_HIGH, o.high.mm, plusX, 0));
  k.add('minusSnap', tube(o.socket.mm / 2, o.socket.mm / 2 - o.socketWall.mm, CASE_HIGH, o.high.mm, minusX, 0));

  const pins: PinDecl[] = [
    { id: 'plus', name: '+', at: [0, 0, 0], direction: [0, 1, 0], widthMm: o.stud.mm },
    { id: 'minus', name: '−', at: [o.apart.mm, 0, 0], direction: [0, 1, 0], widthMm: o.socket.mm },
  ];
  const anchors = {
    plus: k.anchor('plusSnap', plusX, o.high.mm + 1, 0),
    minus: k.anchor('minusSnap', minusX, o.high.mm + 1, 0),
  };
  return k.model([plusX, o.high.mm, 0], pins, anchors);
}
