import * as THREE from 'three';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { KICAD, LED_LIGHT, LIGHT_BIGGER, WP7113 } from './wp7113';
import { LED_PIECES, type LedPiece } from './pieces';

/**
 * A 5 mm red LED as three.js meshes (docs/3d.md), one group per piece. Its lens and leads are KiCad's model of a
 * 5 mm LED, reused: give `buildLed` the loaded shell. It can light up.
 */
export interface Led3d extends Model3d<LedPiece> {
  /** How strongly it's lit: 0 is dark, 1 is as bright as it's drawn, and between them as the 2D board fades its own. */
  setLight(level: number): void;
  /** The mesh that is its light: hidden while it's dark. */
  readonly light: THREE.Mesh;
}

/** What each piece is made of (docs/3d.md §4): stand-ins. */
const MADE_OF: Readonly<Record<LedPiece, FinishName>> = {
  lens: 'redEpoxy',
  cathode: 'tin',
  anode: 'tin',
};

export function buildLed(shell: Shell): Led3d {
  // Taken apart, the lens lifts off the leads it was moulded round.
  const lift: Record<LedPiece, number> = { cathode: 0, anode: 0, lens: 6 };
  const k = kit(LED_PIECES, MADE_OF, lift);
  const { add } = k;

  // KiCad's outside, as it is: the cathode already at the origin, the anode along +x.
  const lens = shell.lens.clone();
  add('lens', lens);
  add('cathode', shell.cathode.clone());
  add('anode', shell.anode.clone());

  // Its light: the lens once more, a little bigger about its own middle, in a colour that's added to what's behind
  // it. Lit, that colour is the light's, as strong as the LED is bright; dark, it isn't drawn at all. It's a finish of
  // its own kind, so nothing else that lights a model up (pointing at it, picking it) changes it.
  lens.computeBoundingBox();
  const middle = (lens.boundingBox ?? new THREE.Box3()).getCenter(new THREE.Vector3());
  const glowing = lens.clone().translate(-middle.x, -middle.y, -middle.z).scale(LIGHT_BIGGER, LIGHT_BIGGER, LIGHT_BIGGER).translate(middle.x, middle.y, middle.z);
  const lit = k.own(new THREE.MeshBasicMaterial({ color: '#000000', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  const light = add('lens', glowing, lit);
  light.visible = false;
  const full = new THREE.Color(LED_LIGHT).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);

  const spacing = WP7113.spacing.mm;
  const anchors = {
    cathode: k.anchor('cathode', -1.5, 1.5, 0),
    anode: k.anchor('anode', spacing + 1.5, 1.5, 0),
  };
  const pin = (id: string, name: string, x: number): PinDecl => ({ id, name, at: [x, 0, 0], direction: [0, -1, 0], widthMm: KICAD.lead.mm });
  const base = k.model([0, 0, 0], [pin('cathode', 'cathode (−)', 0), pin('anode', 'anode (+)', spacing)], anchors);

  // As strong as the 2D board shows it: that share of the light's colour as it's seen on the screen, which is how
  // the page fades its own (a share of the light itself would look far brighter at the faint end).
  const setLight = (level: number) => {
    const strength = Math.min(1, Math.max(0, level));
    light.visible = strength > 0;
    lit.color.setRGB(full.r * strength, full.g * strength, full.b * strength, THREE.SRGBColorSpace);
  };
  return { ...base, setLight, light };
}
