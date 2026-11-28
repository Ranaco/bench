/**
 * The diode in 3D: KiCad's DO-41 inside the sizes Vishay prints for the 1N4007, its band at the cathode's end, and the
 * right way round over its symbol.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { diode } from '../../kinds/diode/model';
import { shellOf } from '../shells/forTests';
import { shellBox, type Shell } from '../shells/load';
import { buildDiode } from './buildDiode';
import { DO41, DO41_RANGES, FITTED, KICAD } from './do41';
import { DIODE_INFO, DIODE_PIECES } from './pieces';

let shell: Shell;
beforeAll(async () => {
  shell = await shellOf('diode-do41');
});

/** A size read back from a file of 32-bit numbers: this much either side of a printed limit still counts as on it. */
const ROUNDING = 1e-3;
const within = (value: number, [least, most]: readonly [number, number]) => value >= least - ROUNDING && value <= most + ROUNDING;
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
const middleOf = (box: THREE.Box3) => box.getCenter(new THREE.Vector3());

describe('KiCad’s DO-41 diode, as a Vishay 1N4007', () => {
  it('is inside the sizes its datasheet prints: 4.1–5.2 long, 2.0–2.7 across, leads 0.71–0.86', () => {
    const body = sizeOf(shellBox(shell, ['body']));
    expect(within(body.x, DO41_RANGES.bodyLong), `long ${String(body.x)}`).toBe(true);
    expect(within(body.y, DO41_RANGES.bodyAcross), `across ${String(body.y)}`).toBe(true);
    expect(within(body.z, DO41_RANGES.bodyAcross), `across ${String(body.z)}`).toBe(true);
    // KiCad draws it at the most allowed, which is what the table gives.
    expect(body.x).toBeCloseTo(DO41.bodyLong.mm, 3);
    expect(body.z).toBeCloseTo(DO41.bodyAcross.mm, 3);
    const lead = sizeOf(shellBox(shell, ['leads'])).z;
    expect(within(lead, DO41_RANGES.lead), `lead ${String(lead)}`).toBe(true);
    expect(lead).toBeCloseTo(KICAD.lead.mm, 3);
  });

  it('has its band at pin 1’s end of the body, a hair proud of it: the cathode', () => {
    const [band, body] = [shellBox(shell, ['band']), shellBox(shell, ['body'])];
    expect(sizeOf(band).x).toBeCloseTo(FITTED.band.mm, 3);
    expect(middleOf(band).x).toBeLessThan(middleOf(body).x - 1);
    expect(band.min.x).toBeGreaterThan(body.min.x);
    expect((sizeOf(band).z - sizeOf(body).z) / 2).toBeCloseTo(FITTED.bandProud.mm, 3);
    // Pin 1 is the origin, and the body is between the two pins.
    expect(body.min.x).toBeGreaterThan(0);
    expect(body.max.x).toBeLessThan(FITTED.pitch.mm);
  });

  it('isn’t checked for how long its leads are: bent down 10.16 mm apart and cut, as fitted, not 25.4 mm and straight', () => {
    const leads = shellBox(shell, ['leads']);
    expect(sizeOf(leads).x - KICAD.lead.mm).toBeCloseTo(FITTED.pitch.mm, 3);
    expect(leads.min.y).toBeCloseTo(-FITTED.below.mm, 3);
    expect(DO41.leadLong.source).toBe('printed');
    expect(FITTED.pitch.source).toBe('drawn');
  });
});

describe('the diode’s model', () => {
  it('has a piece for the body, the band and the leads, each with a card and one mesh', () => {
    const model = buildDiode(shell);
    expect(model.pieces).toEqual(DIODE_PIECES);
    expect(Object.keys(DIODE_INFO).sort()).toEqual([...DIODE_PIECES].sort());
    expect(model.pickables).toHaveLength(3);
    model.dispose();
  });

  it('has its cathode at the origin, at the band’s end, and its anode 10.16 mm along', () => {
    const model = buildDiode(shell);
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(diode.pins.map((pin) => pin.id).sort());
    expect(model.pins.find((pin) => pin.id === 'cathode')?.at).toEqual([0, 0, 0]);
    expect(model.pins.find((pin) => pin.id === 'anode')?.at).toEqual([FITTED.pitch.mm, 0, 0]);
    // The band is nearer the cathode's pin than the anode's.
    const band = middleOf(shellBox(shell, ['band'])).x;
    expect(band).toBeLessThan(FITTED.pitch.mm / 2);
    model.dispose();
  });
});
