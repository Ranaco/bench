import * as THREE from 'three';
import { box, cylinder, extrudeUp, tube } from '../core/geometry';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { CASE_HIGH, INSIDE, OUTSIDE } from './e522';
import { E522_PIECES, type E522Piece } from './pieces';

const FINISH: Readonly<Record<E522Piece, FinishName>> = {
  jacket: 'greyBody',
  top: 'blackBody',
  plusSnap: 'steel',
  minusSnap: 'steel',
  // Each cell is a small steel can.
  sixCells: 'steel',
  straps: 'tin',
};
/**
 * Taken apart, how far each piece lifts clear of the one below, mm. The straps go with the cells they're welded to:
 * half of them are under the cells, and would be lifted up through them otherwise.
 */
const LIFT: Readonly<Record<E522Piece, number>> = { jacket: 0, top: 62, plusSnap: 70, minusSnap: 70, sixCells: 46, straps: 46 };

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

  // What's inside (e522.ts, INSIDE): six cells standing three by two, strapped top and bottom into one chain.
  const i = INSIDE;
  const across = [-i.cell.mm, 0, i.cell.mm];
  const deep = [-i.cell.mm / 2, i.cell.mm / 2];
  const feet = i.cellFrom.mm;
  const heads = feet + i.cellHigh.mm;
  for (const x of across) for (const z of deep) k.addInside('sixCells', cylinder(i.cell.mm / 2, feet, heads, x, z, 24));
  // On top, each front cell to the one behind it; underneath, each pair to the next along; and up to the snaps.
  for (const x of across) k.addInside('straps', box(i.strapWide.mm, i.strap.mm, i.cell.mm, x, heads + i.strap.mm / 2, 0));
  for (const [x, z] of [
    [-i.cell.mm / 2, deep[0]],
    [i.cell.mm / 2, deep[1]],
  ] as const) {
    k.addInside('straps', box(i.cell.mm, i.strap.mm, i.strapWide.mm, x, feet - i.strap.mm / 2, z));
  }
  for (const x of [plusX, minusX]) k.addInside('straps', box(i.strapWide.mm, below - heads - i.strap.mm, i.strap.mm, x, (heads + i.strap.mm + below) / 2, 0));

  const pins: PinDecl[] = [
    { id: 'plus', name: '+', at: [0, 0, 0], direction: [0, 1, 0], widthMm: o.stud.mm, piece: 'plusSnap' },
    { id: 'minus', name: '−', at: [o.apart.mm, 0, 0], direction: [0, 1, 0], widthMm: o.socket.mm, piece: 'minusSnap' },
  ];
  const anchors = {
    plus: k.anchor('plusSnap', plusX, o.high.mm + 1, 0),
    minus: k.anchor('minusSnap', minusX, o.high.mm + 1, 0),
  };
  return k.model([plusX, o.high.mm, 0], pins, anchors);
}
