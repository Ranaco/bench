import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ESP32_PINS } from '../../kinds/esp32/board';
import { isInside } from '../core/model';
import { buildDevKitC } from './buildDevKitC';
import { BACK_ROW, BOARD, BOARD_PINS, FRONT_ROW, MODULE } from './devkitc';
import { DK_INFO, DK_PIECES } from './pieces';
import { besidePin } from './pinLabels';

const boxOfPiece = (root: THREE.Object3D, name: string) => {
  const piece = root.getObjectByName(name);
  if (!piece) throw new Error(`no ${name}`);
  root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(piece);
};

describe('the ESP32-DevKitC in 3D', () => {
  it('is the size Espressif’s drawing prints, and its module the size its datasheet does', () => {
    const model = buildDevKitC();
    const board = boxOfPiece(model.root, 'board');
    expect(board.max.x - board.min.x, 'long').toBeCloseTo(BOARD.long.mm, 4); // geometry is stored in 32-bit floats
    expect(board.max.z - board.min.z, 'across').toBeCloseTo(BOARD.wide.mm, 4);
    const module = boxOfPiece(model.root, 'module');
    expect(module.max.x - module.min.x).toBeCloseTo(MODULE.long.mm, 4);
    expect(module.max.z - module.min.z).toBeCloseTo(MODULE.wide.mm, 4);
    // Its antenna hangs 6.04 mm past the board's end.
    expect(board.min.x - module.min.x).toBeCloseTo(BOARD.overhang.mm, 4);
    // Shield and all, 3.1 mm tall above the board.
    const can = boxOfPiece(model.root, 'can');
    expect(can.max.y - board.max.y).toBeCloseTo(MODULE.tall.mm, 4);
    model.dispose();
  });

  it('has 38 pins, 2.54 mm apart in two rows 25.40 mm apart, pin 1 (3V3) at the origin', () => {
    const model = buildDevKitC();
    expect(model.pins).toHaveLength(38);
    expect(model.pins[0]).toMatchObject({ name: '3V3', at: [0, 0, 0] });
    expect(model.pins[1]?.at[0]).toBeCloseTo(2.54, 9);
    expect(model.pins[18]).toMatchObject({ name: '5V' });
    expect(model.pins[18]?.at[0]).toBeCloseTo(18 * 2.54, 9);
    expect(model.pins[19]).toMatchObject({ name: 'GND' });
    expect(model.pins[19]?.at[2]).toBeCloseTo(-25.4, 9);
    model.dispose();
  });

  it('puts every one of the board’s 38 pins on Bench’s board, each on the real pin of the same name', () => {
    expect(ESP32_PINS).toHaveLength(38);
    expect(new Set(Object.values(BOARD_PINS).map((p) => `${p.row}${String(p.index)}`)).size).toBe(38);
    for (const pin of ESP32_PINS) {
      expect(Object.hasOwn(BOARD_PINS, pin.id), pin.id).toBe(true);
      const place = BOARD_PINS[pin.id];
      const silkscreen = (place.row === 'front' ? FRONT_ROW : BACK_ROW)[place.index];
      // "GPIO36 VP" is printed VP; "GPIO34", 34.
      const printed = pin.name.includes(' ') ? pin.name.split(' ')[1] : pin.name.replace('GPIO', '');
      expect(silkscreen, pin.id).toBe(printed);
    }
  });

  it('has a label point beside every pin: level with the board’s top, just off its edge on the pin’s own side', () => {
    const model = buildDevKitC();
    const board = boxOfPiece(model.root, 'board');
    const at = (id: string) => {
      const anchor = model.anchors[id];
      anchor.updateWorldMatrix(true, false);
      return anchor.getWorldPosition(new THREE.Vector3());
    };
    for (const [id, place] of Object.entries(BOARD_PINS)) {
      const beside = at(besidePin(id));
      const tip = at(id);
      // Opposite its own pin along the row, not a neighbour's: they're 2.54 mm apart.
      expect(beside.x, id).toBeCloseTo(tip.x, 9);
      expect(beside.y, id).toBeCloseTo(board.max.y, 6);
      // Off the edge the pin is at, by less than a pin's spacing; its tip's own point is below the board.
      const off = place.row === 'front' ? beside.z - board.max.z : board.min.z - beside.z;
      expect(off, id).toBeGreaterThan(0);
      expect(off, id).toBeLessThan(BOARD.pitch.mm);
      expect(tip.y, id).toBeLessThan(board.min.y);
    }
    model.dispose();
  });

  it('lays the 2D symbol out in the board’s own order: down each side as down each row', () => {
    for (const pin of ESP32_PINS) {
      const place = BOARD_PINS[pin.id];
      expect(pin.x < 0 ? 'front' : 'back', pin.id).toBe(place.row);
      expect(pin.y, pin.id).toBe(-180 + 20 * place.index);
    }
  });

  it('comes apart: the module off the board, its can off the module, the chip with the module', () => {
    const model = buildDevKitC();
    model.setExplode(1);
    const y = (name: string) => model.root.getObjectByName(name)?.position.y ?? Number.NaN;
    expect(y('board')).toBe(0);
    expect(y('module')).toBeGreaterThan(0);
    expect(y('chip')).toBe(y('module'));
    expect(y('can')).toBeGreaterThan(y('module') + MODULE.tall.mm);
    model.dispose();
  });

  it('keeps the chip and its flash memory under the shield can, and counts nothing else as inside', () => {
    const model = buildDevKitC();
    const can = boxOfPiece(model.root, 'can');
    const inside = model.pickables.filter(isInside);
    expect([...new Set(inside.map((mesh) => model.pieceOf(mesh)))].sort()).toEqual(['chip', 'flash']);
    for (const mesh of inside) expect(can.containsBox(new THREE.Box3().setFromObject(mesh)), model.pieceOf(mesh)).toBe(true);
    model.dispose();
  });

  it('has every piece, each explained', () => {
    const model = buildDevKitC();
    for (const id of DK_PIECES) {
      expect(model.pickables.some((mesh) => model.pieceOf(mesh) === id), id).toBe(true);
      expect(DK_INFO[id].does.length, id).toBeGreaterThan(20);
      expect(DK_INFO[id].source.length, id).toBeGreaterThan(20);
    }
    model.dispose();
  });
});
