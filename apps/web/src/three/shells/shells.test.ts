/**
 * The reused outsides, as shipped: each .glb reads back with three's loader (no browser needed), holds the pieces
 * its model is built from, and is the size its source says. Sizes against each part's datasheet are checked where
 * the part's model is built.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import manifest from './manifest.json';
import { bytesOf, SHELL_FILES } from './forTests';
import { parseShell, shellBox } from './load';

const { 'button-6mm': button, 'led-5mm': led, 'motor-tt': motor, 'pinheader-1x08': header, 'resistor-axial': resistor } = SHELL_FILES;

const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());

describe('Reused outsides', () => {
  it('KiCad’s axial resistor: a 6.3 × 2.5 mm body on leads 10.16 mm apart, pin 1 at the origin', async () => {
    const shell = await parseShell(bytesOf(resistor));
    expect(Object.keys(shell).sort()).toEqual(['body', 'leads']);
    const body = sizeOf(shellBox(shell, ['body']));
    expect(body.x).toBeCloseTo(6.3, 2);
    expect(body.y).toBeCloseTo(2.5, 2);
    expect(body.z).toBeCloseTo(2.5, 2);
    const leads = shellBox(shell, ['leads']);
    // 0.6 mm leads centred on x = 0 and x = 10.16, going 3 mm down through the board.
    expect(leads.min.x).toBeCloseTo(-0.3, 2);
    expect(leads.max.x).toBeCloseTo(10.16 + 0.3, 2);
    expect(leads.min.y).toBeCloseTo(-3, 2);
  });

  it('Adafruit’s TT motor: its shaft a piece of its own, so it can turn', async () => {
    const shell = await parseShell(bytesOf(motor));
    expect(Object.keys(shell).sort()).toEqual(['can', 'cap', 'gearboxBack', 'gearboxFront', 'shaft', 'tail', 'terminals']);
    const size = sizeOf(shellBox(shell));
    expect(size.z).toBeCloseTo(70.6, 1);
    expect(size.x).toBeCloseTo(22.4, 1);
    // The output shaft runs along y, through the origin.
    const shaft = shellBox(shell, ['shaft']);
    expect(sizeOf(shaft).y).toBeCloseTo(36.6, 1);
    expect(Math.abs(shaft.min.x + shaft.max.x)).toBeLessThan(0.02);
    expect(Math.abs(shaft.min.z + shaft.max.z)).toBeLessThan(0.02);
  });

  it('KiCad’s 1 × 8 pin header: a 2.54 mm strip of plastic, 0.64 mm pins reaching 3 mm one way and 6 mm the other', async () => {
    const shell = await parseShell(bytesOf(header));
    expect(Object.keys(shell).sort()).toEqual(['pins', 'plastic']);
    const plastic = shellBox(shell, ['plastic']);
    expect(sizeOf(plastic).x).toBeCloseTo(2.54, 2);
    expect(sizeOf(plastic).y).toBeCloseTo(2.54, 2);
    expect(sizeOf(plastic).z).toBeCloseTo(20.32, 2);
    const pins = shellBox(shell, ['pins']);
    expect(pins.min.x).toBeCloseTo(-0.32, 2);
    expect(pins.max.x).toBeCloseTo(0.32, 2);
    expect(pins.min.y).toBeCloseTo(-3, 2);
    expect(pins.max.y).toBeCloseTo(2.54 + 6, 2);
    // Pin 1 at the origin, the eighth 7 × 2.54 mm along +z.
    expect(pins.min.z).toBeCloseTo(-0.32, 2);
    expect(pins.max.z).toBeCloseTo(7 * 2.54 + 0.32, 2);
  });

  it('KiCad’s 5 mm LED: the lens and each lead a piece of its own, the cathode at the origin, standing 3 mm up', async () => {
    const shell = await parseShell(bytesOf(led));
    expect(Object.keys(shell).sort()).toEqual(['anode', 'cathode', 'lens']);
    const lens = shellBox(shell, ['lens']);
    expect(lens.min.y).toBeCloseTo(3, 2);
    expect(lens.max.y).toBeCloseTo(11.6, 2);
    const cathode = shellBox(shell, ['cathode']);
    const anode = shellBox(shell, ['anode']);
    expect(cathode.min.x).toBeCloseTo(-0.2, 2);
    expect(cathode.max.x).toBeCloseTo(0.2, 2);
    expect(anode.min.x).toBeCloseTo(2.54 - 0.2, 2);
    expect(anode.max.x).toBeCloseTo(2.54 + 0.2, 2);
    expect(cathode.min.y).toBeCloseTo(-2.5, 2);
  });

  it('KiCad’s 6 mm push button: body, cover and cap each a piece of its own, and none of its legs', async () => {
    const shell = await parseShell(bytesOf(button));
    expect(Object.keys(shell).sort()).toEqual(['body', 'cap', 'cover']);
    const cap = shellBox(shell, ['cap']);
    expect(sizeOf(cap).x).toBeCloseTo(3.5, 2);
    expect(cap.max.y).toBeCloseTo(4.3, 2);
    // Nothing of it goes below the board, or past the body's sides: the legs were left out.
    const all = shellBox(shell);
    expect(all.min.y).toBeCloseTo(0, 2);
    expect(sizeOf(all).x).toBeCloseTo(6, 2);
    expect(sizeOf(all).z).toBeCloseTo(6, 2);
    expect(manifest.find((one) => one.id === 'button-6mm')?.changes).toContain('Left out: its four legs');
  });

  it('are all here: every shell in the manifest is one of these, and the other way round', () => {
    expect(Object.keys(SHELL_FILES).sort()).toEqual(manifest.map((shell) => shell.id).sort());
  });

  it('every piece has normals and whole triangles', async () => {
    for (const file of Object.values(SHELL_FILES)) {
      for (const geometry of Object.values(await parseShell(bytesOf(file)))) {
        expect(geometry.getAttribute('normal').count).toBe(geometry.getAttribute('position').count);
        expect((geometry.getIndex()?.count ?? 1) % 3).toBe(0);
      }
    }
  });
});
