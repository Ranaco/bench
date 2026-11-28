/**
 * The LED in 3D: KiCad's outside inside the sizes Kingbright prints for the WP7113ID, the flat on the cathode's side,
 * and a light that follows the circuit as the 2D board's does.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { RED_LED } from '@bench/engine';
import { ledGlow } from '../../flow';
import { led } from '../../kinds/led/model';
import type { PartReading } from '../../sim';
import styles from '../../styles.css?raw';
import { KIND3D } from '../board/registry';
import { shellOf, withShellsServed } from '../shells/forTests';
import { shellBox, type Shell } from '../shells/load';
import { buildLed, type Led3d } from './buildLed';
import { LED_INFO, LED_PIECES } from './pieces';
import { FITTED, KICAD, LED_LIGHT, LIGHT_BIGGER, WP7113, WP7113_RANGES } from './wp7113';

let shell: Shell;
beforeAll(async () => {
  shell = await shellOf('led-5mm');
});

/** A size read back from a file of 32-bit numbers: this much either side of a printed limit still counts as on it. */
const ROUNDING = 1e-3;
const within = (value: number, [least, most]: readonly [number, number]) => value >= least - ROUNDING && value <= most + ROUNDING;
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());
const middleOf = (box: THREE.Box3) => box.getCenter(new THREE.Vector3());
/** A colour as the screen shows it: red, green and blue from 0 to 1. */
const shownOf = (colour: THREE.Color) => colour.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);

/** How far the lens reaches from its own axis, between two heights. */
function reach(from: number, to: number): number {
  const at = shell.lens.getAttribute('position');
  const axis = WP7113.spacing.mm / 2;
  let radius = 0;
  for (let i = 0; i < at.count; i++) if (at.getY(i) >= from && at.getY(i) <= to) radius = Math.max(radius, Math.hypot(at.getX(i) - axis, at.getZ(i)));
  return radius;
}

describe('KiCad’s 5 mm LED, as a Kingbright WP7113ID', () => {
  it('is inside the sizes its datasheet prints: lens ø5, rim ø5.9 and 1 thick, 8.6 tall, each ± 0.25', () => {
    const lens = shellBox(shell, ['lens']);
    const rimBack = lens.min.y;
    const rimTop = rimBack + WP7113.rimThick.mm;
    expect(within(sizeOf(lens).y, WP7113_RANGES.tall), `tall ${String(sizeOf(lens).y)}`).toBe(true);
    // The rim, across the way it has no flat; and above it, the lens.
    expect(within(sizeOf(lens).z, WP7113_RANGES.rim), `rim ${String(sizeOf(lens).z)}`).toBe(true);
    expect(sizeOf(lens).z).toBeCloseTo(KICAD.rim.mm, 1);
    expect(within(2 * reach(rimTop + 0.01, Infinity), WP7113_RANGES.lens), `lens ${String(2 * reach(rimTop + 0.01, Infinity))}`).toBe(true);
    expect(2 * reach(rimTop + 0.01, Infinity)).toBeCloseTo(KICAD.lens.mm, 3);
    // The rim's thickness: it's as wide as the rim up to its top, and nothing above that is wider than the lens.
    expect(reach(rimBack, rimTop)).toBeCloseTo(KICAD.rim.mm / 2, 2);
    expect(within(rimTop - rimBack, WP7113_RANGES.rimThick)).toBe(true);
  });

  it('has square leads 2.54 mm apart, inside the datasheet’s 0.5 +0.25/−0.1', () => {
    const cathode = shellBox(shell, ['cathode']);
    const anode = shellBox(shell, ['anode']);
    for (const lead of [cathode, anode]) {
      expect(within(sizeOf(lead).x, WP7113_RANGES.lead), `lead ${String(sizeOf(lead).x)}`).toBe(true);
      expect(sizeOf(lead).z).toBeCloseTo(sizeOf(lead).x, 4);
      expect(sizeOf(lead).x).toBeCloseTo(KICAD.lead.mm, 4);
    }
    const apart = middleOf(anode).x - middleOf(cathode).x;
    expect(within(apart, WP7113_RANGES.spacing)).toBe(true);
    expect(apart).toBeCloseTo(WP7113.spacing.mm, 3);
    // Pin 1, the cathode, is the origin.
    expect(middleOf(cathode).x).toBeCloseTo(0, 4);
    expect(middleOf(cathode).z).toBeCloseTo(0, 4);
  });

  it('has the flat on its rim on the cathode’s side, as the datasheet draws it', () => {
    const lens = shellBox(shell, ['lens']);
    const axis = WP7113.spacing.mm / 2;
    // Towards the anode the rim is its full width; towards the cathode it's cut back to the lens.
    expect(lens.max.x - axis).toBeCloseTo(KICAD.rim.mm / 2, 2);
    expect(axis - lens.min.x).toBeCloseTo(2.5, 2);
    expect(axis - lens.min.x).toBeLessThan(lens.max.x - axis - 0.3);
  });

  it('isn’t checked for how long its leads are or how high it stands: cut level and stood 3 mm up, as fitted, both KiCad’s', () => {
    const cathode = shellBox(shell, ['cathode']);
    const anode = shellBox(shell, ['anode']);
    expect(cathode.min.y).toBeCloseTo(-FITTED.below.mm, 3);
    expect(anode.min.y).toBeCloseTo(cathode.min.y, 4);
    expect(shellBox(shell, ['lens']).min.y).toBeCloseTo(FITTED.standoff.mm, 3);
    expect(WP7113.cathodeShorter.source).toBe('printed');
    expect(FITTED.standoff.source).toBe('drawn');
  });
});

describe('the LED’s model', () => {
  it('has a piece for the lens and each lead, each with a card', () => {
    const model = buildLed(shell);
    expect(model.pieces).toEqual(LED_PIECES);
    expect(Object.keys(LED_INFO).sort()).toEqual([...LED_PIECES].sort());
    // The lens, its light, and the two leads.
    expect(model.pickables).toHaveLength(4);
    expect(model.pieceOf(model.light)).toBe('lens');
    model.dispose();
  });

  it('has its two pins where the part’s are: the cathode at the origin, the anode 2.54 mm along, both going down', () => {
    const model = buildLed(shell);
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(led.pins.map((pin) => pin.id).sort());
    expect(model.pins.find((pin) => pin.id === 'cathode')?.at).toEqual([0, 0, 0]);
    expect(model.pins.find((pin) => pin.id === 'anode')?.at).toEqual([WP7113.spacing.mm, 0, 0]);
    for (const pin of model.pins) expect(pin.direction).toEqual([0, -1, 0]);
    model.dispose();
  });

  it('is dark until it’s lit, and its light is as strong as it’s told, in the 2D board’s own colour', () => {
    const model = buildLed(shell);
    const finish = model.light.material as THREE.MeshBasicMaterial;
    expect(model.light.visible).toBe(false);
    model.setLight(0.5);
    expect(model.light.visible).toBe(true);
    // Half lit is half the colour as the screen shows it, the way the page fades the symbol's light.
    const full = shownOf(new THREE.Color(LED_LIGHT));
    const half = shownOf(finish.color);
    expect(half.r).toBeCloseTo(full.r / 2, 4);
    expect(half.g).toBeCloseTo(full.g / 2, 4);
    expect(half.b).toBeCloseTo(full.b / 2, 4);
    model.setLight(7);
    expect(finish.color.getHexString()).toBe(new THREE.Color(LED_LIGHT).getHexString());
    model.setLight(0);
    expect(model.light.visible).toBe(false);
    // The colour the 2D board fills its symbol with.
    expect(styles).toContain(`--led: ${LED_LIGHT};`);
    model.dispose();
  });

  it('draws its light as the lens once more, just outside it, adding to what’s behind: nothing that glows a picked part touches it', () => {
    const model = buildLed(shell);
    const finish = model.light.material as THREE.Material;
    expect(finish).not.toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(finish.blending).toBe(THREE.AdditiveBlending);
    expect(finish.depthWrite).toBe(false);
    model.light.geometry.computeBoundingBox();
    const lens = shellBox(shell, ['lens']);
    const light = model.light.geometry.boundingBox ?? new THREE.Box3();
    expect(sizeOf(light).y).toBeCloseTo(sizeOf(lens).y * LIGHT_BIGGER, 3);
    expect(middleOf(light).distanceTo(middleOf(lens))).toBeLessThan(1e-3);
    model.dispose();
  });
});

describe('the LED on the board', () => {
  const kind = KIND3D.led;
  if (!kind?.update) throw new Error('no LED on the board');
  const update: NonNullable<typeof kind.update> = (...given) => kind.update?.(...given) ?? false;
  const reading = (over: Partial<PartReading>): PartReading => ({ written: true, burnt: false, amps: 0, glowAmps: undefined, ...over }) as PartReading;
  const part = { id: 'D1', kind: 'led', label: 'D1', x: 0, y: 0, rotation: 0, props: {} } as const;
  let model: Led3d;
  beforeAll(async () => {
    await withShellsServed(async () => {
      await kind.preload?.({});
    });
    model = kind.build({}) as Led3d;
  });

  const brightness = () => (model.light.visible ? shownOf((model.light.material as THREE.MeshBasicMaterial).color).r / shownOf(new THREE.Color(LED_LIGHT)).r : 0);

  it('lights as strongly as the 2D board’s does, and says only its look changed', () => {
    expect(update(model, part, reading({ amps: 0 }))).toBe('look');
    expect(brightness()).toBe(0);
    expect(update(model, part, reading({ amps: 0.01 }))).toBe('look');
    expect(brightness()).toBeCloseTo(ledGlow(0.01), 1);
    expect(brightness()).toBeGreaterThan(0.5);
    // At its rated current it's as bright as it's drawn; past it, no brighter.
    update(model, part, reading({ amps: RED_LED.maxAmps }));
    expect(brightness()).toBeCloseTo(1, 5);
    update(model, part, reading({ amps: 3 * RED_LED.maxAmps }));
    expect(brightness()).toBeCloseTo(1, 5);
  });

  it('says nothing changed when nothing you could see did', () => {
    update(model, part, reading({ amps: 0.01 }));
    expect(update(model, part, reading({ amps: 0.01 }))).toBe(false);
    expect(update(model, part, reading({ amps: 0.010001 }))).toBe(false);
  });

  it('goes by what an eye sees when a pin switches it too fast to follow', () => {
    update(model, part, reading({ amps: 0.02, glowAmps: 0.002 }));
    expect(brightness()).toBeCloseTo(ledGlow(0.002), 1);
  });

  it('is dark burnt out, with its code unwritten, or with no reading at all', () => {
    update(model, part, reading({ amps: 0.01 }));
    update(model, part, reading({ amps: 0.01, burnt: true }));
    expect(brightness()).toBe(0);
    update(model, part, reading({ amps: 0.01 }));
    update(model, part, reading({ amps: 0.01, written: false }));
    expect(brightness()).toBe(0);
    update(model, part, reading({ amps: 0.01 }));
    update(model, part, undefined);
    expect(brightness()).toBe(0);
  });
});
