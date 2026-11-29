import { UVR_25V } from '@bench/engine';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAPACITOR_VALUES } from '../../kinds/capacitor/model';
import { isInside } from '../core/model';
import { buildCapacitor } from './buildCapacitor';
import { CAP_INFO, CAP_PIECES } from './pieces';

const boxOfPiece = (root: THREE.Object3D, name: string) => {
  const piece = root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};

describe('the capacitor in 3D', () => {
  it('is the size its datasheet row says, for every size', () => {
    for (const uf of CAPACITOR_VALUES) {
      const spec = UVR_25V[uf];
      const model = buildCapacitor(spec);
      const sleeve = boxOfPiece(model.root, 'sleeve');
      expect(sleeve.max.x - sleeve.min.x, `${String(uf)} µF across`).toBeCloseTo(spec.diameterMm, 2);
      const can = boxOfPiece(model.root, 'can');
      expect(can.max.y, `${String(uf)} µF long`).toBeCloseTo(spec.lengthMm, 6);
      expect(can.min.y).toBeCloseTo(0, 6); // it stands on the surface at y = 0
      model.dispose();
    }
  });

  it('puts pin 1, the + lead, at the origin and the − lead along +x, at the datasheet’s spacing', () => {
    for (const uf of CAPACITOR_VALUES) {
      const spec = UVR_25V[uf];
      const model = buildCapacitor(spec);
      expect(model.pins.map((p) => p.at)).toEqual([
        [0, 0, 0],
        [spec.leadSpacingMm, 0, 0],
      ]);
      const plus = boxOfPiece(model.root, 'plusLead');
      const minus = boxOfPiece(model.root, 'minusLead');
      expect((plus.min.x + plus.max.x) / 2).toBeCloseTo(0, 6);
      expect((minus.min.x + minus.max.x) / 2).toBeCloseTo(spec.leadSpacingMm, 6);
      expect(plus.max.x - plus.min.x).toBeCloseTo(spec.leadDiameterMm, 2);
      // "15 min." below the case, and the + lead "4 min." longer: the model uses the minimums.
      expect(minus.min.y).toBeCloseTo(-15, 6);
      expect(plus.min.y).toBeCloseTo(-19, 6);
      model.dispose();
    }
  });

  it('comes apart upwards, sleeve over can over roll, and unrolls its layers out of the roll', () => {
    const model = buildCapacitor(UVR_25V[1000]);
    model.setExplode(1);
    const y = (name: string) => model.root.getObjectByName(name)?.position.y ?? Number.NaN;
    expect(y('seal')).toBe(0);
    expect(y('roll')).toBeGreaterThan(0);
    expect(y('can')).toBeGreaterThan(y('roll'));
    expect(y('sleeve')).toBeGreaterThan(y('can'));
    const anode = model.root.getObjectByName('anode')?.children[0];
    expect(anode?.visible).toBe(false);
    model.setUnroll(1);
    expect(anode?.visible).toBe(true);
    expect(anode?.scale.x).toBeGreaterThan(UVR_25V[1000].diameterMm); // pulled out past the roll
    model.dispose();
  });

  it('unrolls whichever way round its roll it’s asked to, its layers’ label points with them, and back along its own x when it isn’t', () => {
    const model = buildCapacitor(UVR_25V[1000]);
    const end = (id: string) => {
      const anchor = model.anchors[`${id}End`];
      anchor.updateWorldMatrix(true, false);
      return anchor.getWorldPosition(new THREE.Vector3());
    };
    const axis = () => {
      const roll = boxOfPiece(model.root, 'roll');
      return { x: (roll.min.x + roll.max.x) / 2, z: (roll.min.z + roll.max.z) / 2 };
    };
    const { x, z } = axis();
    model.setUnroll(1);
    const out = end('anode');
    // By itself: out along +x, the shortest layer (the cathode's foil) in front of the others, towards +z.
    expect(out.x - x).toBeGreaterThan(2 * UVR_25V[1000].diameterMm);
    expect(end('cathode').z).toBeGreaterThan(end('paper').z);
    expect(end('paper').z).toBeGreaterThan(out.z);
    // A quarter of the way round: out along −z, at the same height, as far from the roll's axis; the short one in
    // front is now towards +x.
    model.setUnroll(1, Math.PI / 2);
    const turned = end('anode');
    expect(turned.z - z).toBeCloseTo(-(out.x - x), 6);
    expect(turned.x - x).toBeCloseTo(out.z - z, 6);
    expect(turned.y).toBeCloseTo(out.y, 9);
    expect(end('cathode').x).toBeGreaterThan(turned.x);
    // The roll hasn't gone anywhere.
    expect(axis().x).toBeCloseTo(x, 9);
    expect(axis().z).toBeCloseTo(z, 9);
    // Rolled up again with nothing said, it's as it was built: the next unrolling is along its own x.
    model.setUnroll(0);
    model.setUnroll(1);
    expect(end('anode').x).toBeCloseTo(out.x, 9);
    expect(end('anode').z).toBeCloseTo(out.z, 9);
    model.dispose();
  });

  it('keeps the roll and its tabs inside the can, in every size, and counts nothing else as inside', () => {
    for (const uf of CAPACITOR_VALUES) {
      const model = buildCapacitor(UVR_25V[uf]);
      const can = boxOfPiece(model.root, 'can');
      const inside = model.pickables.filter(isInside);
      expect([...new Set(inside.map((mesh) => model.pieceOf(mesh)))].sort(), String(uf)).toEqual(['minusTab', 'plusTab', 'roll']);
      for (const mesh of inside) {
        const box = new THREE.Box3().setFromObject(mesh);
        expect(can.containsBox(box), `${String(uf)} µF ${String(model.pieceOf(mesh))}`).toBe(true);
        // The can is round: every point of the piece is nearer its axis than its wall is, not just inside its box.
        const points = mesh.geometry.getAttribute('position');
        const axis = (can.min.x + can.max.x) / 2;
        let reach = 0;
        for (let n = 0; n < points.count; n++) {
          const at = new THREE.Vector3().fromBufferAttribute(points, n).applyMatrix4(mesh.matrixWorld);
          reach = Math.max(reach, Math.hypot(at.x - axis, at.z));
        }
        expect(reach, `${String(uf)} µF ${String(model.pieceOf(mesh))}`).toBeLessThan((can.max.x - can.min.x) / 2);
      }
      // The strips that come out of the roll when it's unrolled aren't inside: they're not drawn until then.
      for (const piece of ['anode', 'paper', 'cathode'] as const) {
        const strip = model.pickables.find((mesh) => model.pieceOf(mesh) === piece);
        expect(strip && !isInside(strip) && !strip.visible, piece).toBe(true);
      }
      model.dispose();
    }
  });

  it('has every piece, each explained', () => {
    const model = buildCapacitor(UVR_25V[220]);
    for (const id of CAP_PIECES) {
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === id), id).toBe(true);
      expect(CAP_INFO[id].does.length).toBeGreaterThan(20);
      expect(CAP_INFO[id].source.length).toBeGreaterThan(20);
    }
    model.dispose();
  });
});
