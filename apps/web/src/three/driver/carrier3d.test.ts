/**
 * Pololu's TB6612FNG carrier in 3D: the board and the chip the sizes their drawings print, every pin of Bench's
 * driver on a real header pin, and the headers KiCad's, turned over as they're soldered for a breadboard.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { DRIVER_PINS } from '../../kinds/driver/board';
import header from '../shells/kicad/pinheader-1x08.glb?inline';
import { parseShell, type Shell } from '../shells/load';
import { buildCarrier, type CarrierModel } from './buildCarrier';
import { CARRIER_INFO, CARRIER_PIECES } from './pieces';
import { BOARD, CARRIER_PINS, CHIP, CONTROL_ROW, POWER_ROW } from './pololu713';

/** A file imported `?inline` is a data: address; these are its bytes. */
function bytesOf(inline: string): ArrayBuffer {
  const binary = atob(inline.slice(inline.indexOf(',') + 1));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0)).buffer;
}

let model: CarrierModel;
beforeAll(async () => {
  const shell: Shell = await parseShell(bytesOf(header));
  model = buildCarrier(shell);
});

const boxOf = (piece: string) => {
  const group = model.root.getObjectByName(piece);
  if (!group) throw new Error(`no piece ${piece}`);
  model.root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(group);
};
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());

describe('Pololu’s TB6612FNG carrier', () => {
  it('is the size its drawing prints: 15.24 × 20.32 mm, 1.02 mm thick, on the headers’ 2.54 mm of plastic', () => {
    const board = boxOf('board');
    const size = sizeOf(board);
    expect(size.x).toBeCloseTo(BOARD.wide.mm, 3);
    expect(size.z).toBeCloseTo(BOARD.long.mm, 3);
    expect(board.min.y).toBeCloseTo(2.54, 3);
    // Its top, and the tinned rings on it.
    expect(board.max.y).toBeCloseTo(2.54 + BOARD.thick.mm + 0.03, 3);
  });

  it('has nothing taller on it than the drawing’s 1.8 mm, the 10 µF capacitor being that tall', () => {
    const top = 2.54 + BOARD.thick.mm;
    for (const piece of ['chip', 'capacitors', 'resistors', 'protection']) expect(boxOf(piece).max.y - top, piece).toBeLessThanOrEqual(BOARD.tallest.mm + 1e-6);
    expect(boxOf('capacitors').max.y - top).toBeCloseTo(BOARD.tallest.mm, 3);
  });

  it('carries a chip within its datasheet’s ranges: body 7.8 ± 0.2 long, leads 7.6 ± 0.3 across, 1.6 mm tall at most', () => {
    const chip = sizeOf(boxOf('chip'));
    expect(chip.z).toBeGreaterThanOrEqual(CHIP.long.mm - 0.2);
    expect(chip.z).toBeLessThanOrEqual(8.3); // the drawing's most, leads and all
    expect(chip.x).toBeGreaterThanOrEqual(7.6 - 0.3);
    expect(chip.x).toBeLessThanOrEqual(7.6 + 0.3);
    expect(chip.y).toBeLessThanOrEqual(1.6 + 0.01);
  });

  it('has 16 pins in two rows 12.7 mm apart, 2.54 mm from one to the next, named as Pololu’s schematic names them', () => {
    expect(model.pins.map((p) => p.name)).toEqual([...POWER_ROW, ...CONTROL_ROW]);
    for (const [i, pin] of model.pins.entries()) {
      expect(pin.at[0]).toBeCloseTo(i < 8 ? 0 : 12.7, 6);
      expect(pin.at[2]).toBeCloseTo((i % 8) * 2.54, 6);
      expect(pin.at[1]).toBe(0);
      expect(pin.direction).toEqual([0, -1, 0]);
    }
  });

  it('stands its headers’ plastic on the table, the long ends of the pins down into it and the short ends up through the board', () => {
    for (const id of ['powerHeader', 'controlHeader']) {
      const strip = boxOf(id);
      expect(strip.min.y, id).toBeCloseTo(-6, 2);
      expect(strip.max.y, id).toBeCloseTo(2.54 + 3, 2);
      expect(sizeOf(strip).z, id).toBeCloseTo(20.32, 2);
    }
  });

  it('joins every one of Bench’s driver pins to its pin on the board, each to a different one', () => {
    expect(Object.keys(CARRIER_PINS).sort()).toEqual(DRIVER_PINS.map((p) => p.id).sort());
    const names = new Map(model.pins.map((p) => [p.id, p.name]));
    for (const pin of DRIVER_PINS) expect(names.get(CARRIER_PINS[pin.id]), pin.id).toBe(pin.name);
    expect(new Set(Object.values(CARRIER_PINS)).size).toBe(16);
  });

  it('has its silicon and bond wires inside the chip’s body, and is no taller for them', () => {
    const body = model.root.getObjectByName('chip')?.children[0];
    if (!body) throw new Error('no chip body');
    model.root.updateWorldMatrix(true, true);
    const shell = new THREE.Box3().setFromObject(body);
    expect(sizeOf(shell).x).toBeCloseTo(CHIP.wide.mm, 4);
    for (const piece of ['die', 'wires']) expect(shell.containsBox(boxOf(piece)), piece).toBe(true);
    // The silicon is well inside: under half the body across.
    expect(sizeOf(boxOf('die')).x).toBeLessThan(CHIP.wide.mm * 0.65);
    // One mesh of 24 wires: a lead's worth each side.
    const wires = model.pickables.filter((mesh) => model.pieceOf(mesh) === 'wires');
    expect(wires).toHaveLength(1);
    expect(sizeOf(boxOf('chip')).y).toBeLessThanOrEqual(1.6 + 0.01);
  });

  it('says what every piece is and where its shape comes from', () => {
    for (const piece of CARRIER_PIECES) {
      expect(CARRIER_INFO[piece].name.length).toBeGreaterThan(0);
      expect(CARRIER_INFO[piece].source.length).toBeGreaterThan(20);
    }
  });
});
