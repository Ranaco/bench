import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bandsFor } from '../../bands';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { BANDS, BODY, FITTED } from './cfr25';
import { RESISTOR_PIECES, type ResistorPiece } from './pieces';

/**
 * A ¼ W resistor as three.js meshes (docs/3d.md), one group per piece. Its body and leads are KiCad's model of an
 * axial resistor this size, reused: give `buildResistor` the loaded shell. The bands are Bench's own, painted for the
 * value it's given.
 */
export type Resistor3d = Model3d<ResistorPiece>;

/** What each piece is made of (docs/3d.md §4): stand-ins. The bands' material is white, and each band's paint is its own. */
const MADE_OF: Readonly<Record<ResistorPiece, FinishName>> = {
  body: 'tanLacquer',
  bands: 'tanLacquer',
  leads: 'tin',
};

/** A band's colour as paint: the one Bench's value picker shows, kept inside 30–240 like every non-metal (docs/3d.md §4). */
export function paintOf(hex: string): THREE.Color {
  const shown = new THREE.Color(hex).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const kept = (channel: number) => Math.min(240, Math.max(30, Math.round(channel * 255))) / 255;
  return new THREE.Color().setRGB(kept(shown.r), kept(shown.g), kept(shown.b), THREE.SRGBColorSpace);
}

/** Where each band's middle is, from pin 1, and the body's radius there: four bands, or the one a plain link has. */
export function bandPlaces(count: number): readonly { readonly at: number; readonly radius: number }[] {
  const end = BODY.end.mm;
  const waist = BODY.waist.mm;
  if (count !== 4) return [{ at: (BODY.waistStart.mm + BODY.waistEnd.mm) / 2, radius: waist }];
  return [
    { at: BANDS.first.mm, radius: end },
    { at: BANDS.second.mm, radius: waist },
    { at: BANDS.third.mm, radius: waist },
    { at: BANDS.last.mm, radius: end },
  ];
}

/** One band: a ring of paint round the body, in one colour. */
function band(at: number, radius: number, colour: THREE.Color): THREE.BufferGeometry {
  const ring = new THREE.CylinderGeometry(radius + BANDS.proud.mm, radius + BANDS.proud.mm, BANDS.wide.mm, 40, 1, true);
  ring.rotateZ(Math.PI / 2); // its axis along the body's
  ring.translate(at, BODY.axis.mm, 0);
  const corners = ring.getAttribute('position').count;
  const paint = new Float32Array(corners * 3);
  for (let i = 0; i < corners; i++) paint.set([colour.r, colour.g, colour.b], i * 3);
  ring.setAttribute('color', new THREE.BufferAttribute(paint, 3));
  return ring;
}

export function buildResistor(shell: Shell, ohms: number): Resistor3d {
  // Taken apart, the body lifts off its leads and the paint off the body.
  const lift: Record<ResistorPiece, number> = { leads: 0, body: 4, bands: 7 };
  const k = kit(RESISTOR_PIECES, MADE_OF, lift);
  const { add } = k;

  // KiCad's outside, as it is: pin 1 already at the origin, the leads along x.
  add('body', shell.body.clone());
  add('leads', shell.leads.clone());

  // The bands, all one mesh, each ring in its own paint.
  const bands = bandsFor(ohms);
  const places = bandPlaces(bands.length);
  const rings = bands.map((colour, i) => band(places[i].at, places[i].radius, paintOf(colour.color)));
  k.materials.bands.color.set('#ffffff');
  k.materials.bands.vertexColors = true;
  add('bands', mergeGeometries(rings));
  for (const ring of rings) ring.dispose();

  const pitch = FITTED.pitch.mm;
  const anchors = {
    a: k.anchor('leads', -1.5, BODY.axis.mm, 0),
    b: k.anchor('leads', pitch + 1.5, BODY.axis.mm, 0),
  };
  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x, 0, 0], direction: [0, -1, 0], widthMm: BODY.lead.mm });
  return k.model([0, 0, 0], [pin('a', 'one end', 0), pin('b', 'the other end', pitch)], anchors);
}
