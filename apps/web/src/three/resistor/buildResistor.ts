import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bandsFor } from '../../bands';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import { shellBox, type Shell } from '../shells/load';
import { bentLeads } from '../core/bentLeads';
import { BANDS, BODY, FITTED, GROOVE_TURNS, INSIDE } from './cfr25';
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
  // Ceramic is white: KiCad's "white body", for want of a measured one.
  rod: 'whiteBody',
  film: 'carbon',
  caps: 'tin',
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

/** A round bar along the body's axis, from one x to another. */
function bar(radius: number, from: number, to: number): THREE.BufferGeometry {
  const made = new THREE.CylinderGeometry(radius, radius, to - from, 32);
  made.rotateZ(Math.PI / 2); // its axis along the body's
  made.translate((from + to) / 2, BODY.axis.mm, 0);
  return made;
}

/**
 * The carbon that's left once the groove is cut: one strip wound round the body's axis from `from` to `to`, `turns`
 * times round, with the groove's width between one turn and the next. Its face looks outward.
 */
export function woundStrip(from: number, to: number, radius: number, turns: number, groove: number): THREE.BufferGeometry {
  const wide = (to - from - turns * groove) / (turns + 1);
  const perTurn = 32;
  const steps = turns * perTurn;
  const at: number[] = [];
  const corners: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / perTurn) * Math.PI * 2;
    const x = from + (i / steps) * (to - from - wide);
    const y = BODY.axis.mm + radius * Math.cos(angle);
    const z = radius * Math.sin(angle);
    at.push(x, y, z, x + wide, y, z);
    if (i < steps) corners.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  strip.setIndex(corners);
  strip.computeVertexNormals();
  return strip;
}

/**
 * `span`: how far apart its leads go into the board, mm. As it comes, KiCad's four holes (FITTED.pitch), its leads as
 * KiCad's; bent nearer or further (from a rail to a row, say), its body stays in the middle and each lead runs out to
 * its hole and bends down into it.
 */
export function buildResistor(shell: Shell, ohms: number, span: number = FITTED.pitch.mm): Resistor3d {
  // Taken apart, the body lifts off what it covers, and the paint off the body.
  const lift: Record<ResistorPiece, number> = { leads: 0, rod: 0, film: 0, caps: 0, body: 4, bands: 7 };
  const k = kit(RESISTOR_PIECES, MADE_OF, lift);
  const { add, addInside } = k;

  // KiCad's outside, as it is: pin 1 already at the origin, the leads along x.
  // Its body (and all on it and in it) kept in the middle of its leads, however far apart they're bent.
  const pitch = FITTED.pitch.mm;
  const shift = (span - pitch) / 2;
  const bentTo = Math.abs(shift) > 0.005;
  const ends = shellBox(shell, ['body']);
  add('body', shell.body.clone().translate(shift, 0, 0));
  add('leads', bentTo ? bentLeads(span, ends.min.x + shift, ends.max.x + shift, BODY.axis.mm, BODY.lead.mm / 2, FITTED.below.mm) : shell.leads.clone());

  // The bands, all one mesh, each ring in its own paint.
  const bands = bandsFor(ohms);
  const places = bandPlaces(bands.length);
  const rings = bands.map((colour, i) => band(places[i].at + shift, places[i].radius, paintOf(colour.color)));
  k.materials.bands.color.set('#ffffff');
  k.materials.bands.vertexColors = true;
  add('bands', mergeGeometries(rings));
  for (const ring of rings) ring.dispose();

  // What the body covers (cfr25.ts, INSIDE): the rod from cap to cap, the film's strip wound round it between them,
  // and each cap with the end of its lead, which KiCad's stops at the body's face.
  const i = INSIDE;
  const leftCap = [i.capFrom.mm + shift, i.capFrom.mm + i.capLong.mm + shift] as const;
  const rightCap = [pitch - (i.capFrom.mm + i.capLong.mm) + shift, pitch - i.capFrom.mm + shift] as const;
  addInside('rod', bar(i.rod.mm / 2, leftCap[0] + i.capEnd.mm, rightCap[1] - i.capEnd.mm));
  addInside('film', woundStrip(leftCap[1], rightCap[0], i.rod.mm / 2 + i.film.mm, GROOVE_TURNS, i.groove.mm));
  const capped = [
    bar(i.cap.mm / 2, ...leftCap),
    bar(i.cap.mm / 2, ...rightCap),
    bar(BODY.lead.mm / 2, ends.min.x + shift, leftCap[0]),
    bar(BODY.lead.mm / 2, rightCap[1], ends.max.x + shift),
  ];
  addInside('caps', mergeGeometries(capped));
  for (const one of capped) one.dispose();

  const anchors = {
    a: k.anchor('leads', -1.5, BODY.axis.mm, 0),
    b: k.anchor('leads', span + 1.5, BODY.axis.mm, 0),
  };
  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x, 0, 0], direction: [0, -1, 0], widthMm: BODY.lead.mm });
  return k.model([0, 0, 0], [pin('a', 'one end', 0), pin('b', 'the other end', span)], anchors);
}
