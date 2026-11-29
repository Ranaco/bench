import * as THREE from 'three';
import type { FinishName } from '../core/materials';
import { kit, type Model3d } from '../core/model';
import type { PinDecl } from '../core/units';
import type { Shell } from '../shells/load';
import { box } from '../core/geometry';
import { INSIDE, KICAD, LED_LIGHT, LIGHT_BIGGER, WP7113 } from './wp7113';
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
  // The lead frame is the leads' own metal.
  anvil: 'tin',
  post: 'tin',
  die: 'ledChip',
  bondWire: 'gold',
};

/** A flat piece of the lead frame: an outline in the plane of the two leads (x along, y up), so thick, about z = 0. */
function plate(outline: readonly (readonly [number, number])[], thick: number): THREE.BufferGeometry {
  const made = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: thick, bevelEnabled: false });
  made.translate(0, 0, -thick / 2);
  return made;
}

export function buildLed(shell: Shell): Led3d {
  // Taken apart, the lens lifts off the leads and the frame it was moulded round.
  const lift: Record<LedPiece, number> = { cathode: 0, anode: 0, anvil: 0, post: 0, die: 0, bondWire: 0, lens: 8 };
  const k = kit(LED_PIECES, MADE_OF, lift);
  const { add, addInside } = k;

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

  // What's sealed in the lens (wp7113.ts, INSIDE), from where KiCad's leads stop at the lens's back. The anvil is
  // the cathode's lead carried on up and widened under the lens's axis, with the cup in its top.
  const spacing = WP7113.spacing.mm;
  const i = INSIDE;
  const half = KICAD.lead.mm / 2;
  const back = shell.cathode.boundingBox?.max.y ?? 0;
  const axis = spacing / 2;
  addInside(
    'anvil',
    plate(
      [
        [-half, back],
        [half, back],
        [half, i.stemTop.mm],
        [i.anvilTo.mm, i.headUnder.mm],
        [i.anvilTo.mm, i.anvilTop.mm],
        [i.anvilFrom.mm, i.anvilTop.mm],
        [i.anvilFrom.mm, i.stemTop.mm + 0.2],
        [-half, i.stemTop.mm],
      ],
      i.frame.mm,
    ),
  );
  // The cup, turned about the lens's axis: its outside, its rim, the sloping wall down to its floor, and the floor.
  const rim = i.cup.mm / 2;
  const cupTop = i.anvilTop.mm + i.cupHigh.mm;
  const cup = new THREE.LatheGeometry(
    [
      [0, i.anvilTop.mm - 0.1],
      [rim, i.anvilTop.mm - 0.1],
      [rim, cupTop],
      [rim - i.cupWall.mm, cupTop],
      [i.cupFloor.mm / 2, i.anvilTop.mm],
      [0, i.anvilTop.mm],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    32,
  );
  cup.translate(axis, 0, 0);
  addInside('anvil', cup);
  addInside(
    'post',
    plate(
      [
        [spacing - half, back],
        [spacing + half, back],
        [spacing + half, i.postTop.mm],
        [i.postFrom.mm, i.postTop.mm],
        [i.postFrom.mm, i.postTop.mm - 0.5],
        [spacing - half, i.postTop.mm - 0.8],
      ],
      i.frame.mm,
    ),
  );
  const dieTop = i.anvilTop.mm + i.dieHigh.mm;
  addInside('die', box(i.die.mm, i.dieHigh.mm, i.die.mm, axis, i.anvilTop.mm + i.dieHigh.mm / 2, 0));
  // The wire: up from the chip's top, over the cup's rim, and down onto the post.
  const over = dieTop + i.wireOver.mm;
  const route = new THREE.CatmullRomCurve3([
    new THREE.Vector3(axis, dieTop, 0),
    new THREE.Vector3(axis + 0.2, over - 0.1, 0),
    new THREE.Vector3(axis + rim, over, 0),
    new THREE.Vector3((i.postFrom.mm + spacing + half) / 2, i.postTop.mm, 0),
  ]);
  addInside('bondWire', new THREE.TubeGeometry(route, 32, i.wire.mm / 2, 6, false));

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
