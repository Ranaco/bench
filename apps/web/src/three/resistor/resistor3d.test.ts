/**
 * The resistor in 3D: KiCad's outside inside the sizes Yageo prints for a CFR-25, and Bench's own bands on it, the
 * right colours in the right order for every value in the kit.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { bandsFor } from '../../bands';
import { resistor } from '../../kinds/resistor/model';
import { RESISTOR_VALUES } from '../../kinds/resistor/model';
import { shellOf } from '../shells/forTests';
import { shellBox, type Shell } from '../shells/load';
import { bandPlaces, buildResistor, paintOf, type Resistor3d } from './buildResistor';
import { BANDS, BODY, CFR25, CFR25_RANGES, FITTED } from './cfr25';
import { RESISTOR_INFO, RESISTOR_PIECES } from './pieces';

let shell: Shell;
beforeAll(async () => {
  shell = await shellOf('resistor-axial');
});

/** A size read back from a file of 32-bit numbers: this much either side of a printed limit still counts as on it. */
const ROUNDING = 1e-3;
const within = (value: number, [least, most]: readonly [number, number]) => value >= least - ROUNDING && value <= most + ROUNDING;
const sizeOf = (box: THREE.Box3) => box.getSize(new THREE.Vector3());

const meshOf = (model: Resistor3d, piece: string) => {
  const mesh = model.root.getObjectByName(piece)?.children.find((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  if (!mesh) throw new Error(`no mesh for ${piece}`);
  return mesh;
};

/** The bands as painted: each ring's colour and where along the body it is, left to right. */
function paintedOn(model: Resistor3d) {
  const geometry = meshOf(model, 'bands').geometry;
  const at = geometry.getAttribute('position');
  const paint = geometry.getAttribute('color');
  // A ring's corners are all on one of its two edges: the edges, left to right, pair up into rings.
  const edges = [...new Set(Array.from({ length: at.count }, (_, i) => Math.round(at.getX(i) * 1e4) / 1e4))].sort((a, b) => a - b);
  const rings: { colour: THREE.Color; radius: number; from: number; to: number }[] = [];
  for (let e = 0; e + 1 < edges.length; e += 2) rings.push({ colour: new THREE.Color(), radius: 0, from: edges[e], to: edges[e + 1] });
  for (let i = 0; i < at.count; i++) {
    const ring = rings.find((one) => at.getX(i) >= one.from - 1e-3 && at.getX(i) <= one.to + 1e-3);
    if (!ring) throw new Error('a corner on no ring');
    ring.colour.setRGB(paint.getX(i), paint.getY(i), paint.getZ(i));
    ring.radius = Math.max(ring.radius, Math.hypot(at.getY(i) - BODY.axis.mm, at.getZ(i)));
  }
  return rings;
}

describe('KiCad’s axial resistor, as a ¼ W carbon film resistor', () => {
  it('is inside the sizes Yageo prints for a CFR-25: 6.3 ± 0.5 long, 2.4 ± 0.2 across, leads 0.55 ± 0.05', () => {
    const body = sizeOf(shellBox(shell, ['body']));
    expect(within(body.x, CFR25_RANGES.bodyLong), `long ${String(body.x)}`).toBe(true);
    expect(within(body.y, CFR25_RANGES.bodyAcross), `across ${String(body.y)}`).toBe(true);
    expect(within(body.z, CFR25_RANGES.bodyAcross), `across ${String(body.z)}`).toBe(true);
    // A lead where it goes down through the board: as wide as it is across.
    const leads = shellBox(shell, ['leads']);
    expect(within(sizeOf(leads).z, CFR25_RANGES.lead), `lead ${String(sizeOf(leads).z)}`).toBe(true);
    expect(sizeOf(leads).z).toBeCloseTo(BODY.lead.mm, 3);
    // What the middle of each printed range is, the table says.
    expect(CFR25.bodyLong.mm).toBe((CFR25_RANGES.bodyLong[0] + CFR25_RANGES.bodyLong[1]) / 2);
    expect(CFR25.bodyAcross.mm).toBeCloseTo((CFR25_RANGES.bodyAcross[0] + CFR25_RANGES.bodyAcross[1]) / 2, 9);
  });

  it('isn’t checked for how long its leads are: they’re bent down 10.16 mm apart and cut, as fitted, not 28 mm and straight as it comes', () => {
    const leads = shellBox(shell, ['leads']);
    expect(leads.max.x - leads.min.x - BODY.lead.mm).toBeCloseTo(FITTED.pitch.mm, 3);
    expect(leads.min.y).toBeCloseTo(-FITTED.below.mm, 3);
    expect(CFR25.leadLong.source).toBe('printed');
    expect(FITTED.pitch.source).toBe('drawn');
  });

  it('has the body where its bands are drawn: full width at each end, a narrower waist between, its axis 1.25 mm up', () => {
    const at = shell.body.getAttribute('position');
    /** The least and most the body reaches from its axis, among its corners between two places along it. */
    const reach = (from: number, to: number) => {
      const radii: number[] = [];
      for (let i = 0; i < at.count; i++) if (at.getX(i) >= from - 1e-3 && at.getX(i) <= to + 1e-3) radii.push(Math.hypot(at.getY(i) - BODY.axis.mm, at.getZ(i)));
      return { least: Math.min(...radii), most: Math.max(...radii) };
    };
    // Each end is its full width all the way along; where it meets the waist, it steps down to the waist's.
    expect(reach(BODY.leftEnd.mm, BODY.leftEnd.mm).most).toBeCloseTo(BODY.end.mm, 3);
    expect(reach(BODY.rightEnd.mm, BODY.rightEnd.mm).most).toBeCloseTo(BODY.end.mm, 3);
    for (const step of [BODY.waistStart.mm, BODY.waistEnd.mm]) {
      expect(reach(step, step).most).toBeCloseTo(BODY.end.mm, 3);
      expect(reach(step, step).least).toBeCloseTo(BODY.waist.mm, 3);
    }
    // Nothing between the steps: the waist is one straight stretch.
    expect(reach(BODY.waistStart.mm + 0.01, BODY.waistEnd.mm - 0.01).most).toBe(-Infinity);
  });
});

describe('the resistor’s model', () => {
  it('has a piece for the body, the bands and the leads, each with a card and one mesh', () => {
    const model = buildResistor(shell, 330);
    expect(model.pieces).toEqual(RESISTOR_PIECES);
    expect(Object.keys(RESISTOR_INFO).sort()).toEqual([...RESISTOR_PIECES].sort());
    expect(model.pickables).toHaveLength(3);
    for (const piece of RESISTOR_PIECES) expect(model.pieceOf(meshOf(model, piece))).toBe(piece);
    model.dispose();
  });

  it('leaves KiCad’s shapes as they were for the next resistor built from them', () => {
    const before = shell.body.getAttribute('position').count;
    buildResistor(shell, 330).dispose();
    const again = buildResistor(shell, 1000);
    expect(meshOf(again, 'body').geometry).not.toBe(shell.body);
    expect(shell.body.getAttribute('position').count).toBe(before);
    again.dispose();
  });

  it('has its two pins where the part’s are: pin 1 at the origin, the other 10.16 mm along, both going down', () => {
    const model = buildResistor(shell, 330);
    expect(model.pins.map((pin) => pin.id).sort()).toEqual(resistor.pins.map((pin) => pin.id).sort());
    const [a, b] = model.pins;
    expect(a.at).toEqual([0, 0, 0]);
    expect(b.at).toEqual([FITTED.pitch.mm, 0, 0]);
    for (const pin of model.pins) expect(pin.direction).toEqual([0, -1, 0]);
    model.dispose();
  });

  it('paints every value in the kit with its four bands, in order from the end they’re nearest', () => {
    for (const ohms of RESISTOR_VALUES) {
      const model = buildResistor(shell, ohms);
      const painted = paintedOn(model);
      const wanted = bandsFor(ohms).map((band) => paintOf(band.color));
      expect(painted, `${String(ohms)} Ω`).toHaveLength(4);
      painted.forEach((ring, i) => {
        expect(ring.colour.r, `${String(ohms)} Ω, band ${String(i + 1)}`).toBeCloseTo(wanted[i].r, 5);
        expect(ring.colour.g).toBeCloseTo(wanted[i].g, 5);
        expect(ring.colour.b).toBeCloseTo(wanted[i].b, 5);
      });
      model.dispose();
    }
  });

  it('reads 330 Ω as orange, orange, brown, gold', () => {
    expect(bandsFor(330).map((band) => band.name)).toEqual(['orange', 'orange', 'brown', 'gold']);
  });

  it('paints each band just proud of the body there, the first three together and the last set apart', () => {
    const model = buildResistor(shell, 4700);
    const painted = paintedOn(model);
    const places = bandPlaces(4);
    painted.forEach((ring, i) => {
      expect(ring.radius).toBeCloseTo(places[i].radius + BANDS.proud.mm, 3);
    });
    const gaps = places.slice(1).map((place, i) => place.at - places[i].at);
    expect(gaps[0]).toBeCloseTo(gaps[1], 6);
    expect(gaps[2]).toBeGreaterThan(gaps[0] * 1.5);
    // Each on a straight stretch of the body, not over where an end steps down to the waist.
    const half = BANDS.wide.mm / 2;
    expect(places[0].at - half).toBeGreaterThanOrEqual(BODY.leftEnd.mm);
    expect(places[0].at + half).toBeLessThanOrEqual(BODY.waistStart.mm);
    expect(places[1].at - half).toBeGreaterThanOrEqual(BODY.waistStart.mm);
    expect(places[2].at + half).toBeLessThanOrEqual(BODY.waistEnd.mm);
    expect(places[3].at - half).toBeGreaterThanOrEqual(BODY.waistEnd.mm);
    expect(places[3].at + half).toBeLessThanOrEqual(BODY.rightEnd.mm);
    model.dispose();
  });

  it('keeps every band’s paint between 30 and 240, like any colour that isn’t a metal’s', () => {
    for (const ohms of [...RESISTOR_VALUES, 0]) {
      for (const band of bandsFor(ohms)) {
        const shown = paintOf(band.color).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
        for (const channel of [shown.r, shown.g, shown.b]) {
          expect(Math.round(channel * 255), band.name).toBeGreaterThanOrEqual(30);
          expect(Math.round(channel * 255), band.name).toBeLessThanOrEqual(240);
        }
      }
    }
  });

  it('paints a plain link, were there one, with its single band on the waist', () => {
    const model = buildResistor(shell, 0);
    expect(paintedOn(model)).toHaveLength(1);
    model.dispose();
  });
});
