import * as THREE from 'three';
import type { BatchLook } from './kindBatch';

/**
 * How the board's models are finished while it's looked at through x-ray: as an X-ray picture shows things. No
 * colour: every piece is see-through white on the dark table, and what you see is how much stuff is in the way.
 *
 * - **Pieces add up.** Where one piece is in front of another, their light is summed, so a chip under its can, a
 *   wiper inside a knob, the foil in a capacitor all show through their shells, as bone shows through skin.
 * - **Metal is brighter than plastic**, as denser things are on an X-ray: a piece whose own finish is a metal's is
 *   drawn at full strength, anything else at under a third of it.
 * - **Edges are brightest.** A shell seen edge-on has more of itself in the way than one seen face-on, which is
 *   why a hollow thing's outline is its brightest part on a real X-ray. Here that's the faces that look sideways
 *   at you.
 *
 * It is light, not paint: it's added to whatever is behind it, the table included, and hides almost nothing. The
 * canvas the models are drawn on is see-through, with the table under it, and the page puts the two together. Where
 * a piece is drawn, the canvas is marked covered by as much as the piece is bright, never less: a browser may put
 * the two together only for colour that has at least that much cover (Firefox does), and drew none of the models
 * when they were left marked see-through. So the table, which is near black, is dimmed under a piece by the
 * piece's own brightness: under a bright edge, gone; under a faint face, hardly at all.
 *
 * Like the heat lens's bands (heatLook.ts), the look is a line written into three's own program for its plainest
 * finish, and whether it fits is decided once: if it doesn't, the finish is plain see-through light, dimmer.
 */

/**
 * How much of white a face that looks straight at you adds, on a full-strength piece, and how much more its edges
 * do. Small, so that it takes several pieces one behind another to reach white: a part's insides are what's seen.
 */
const FACE = 0.06;
const EDGE = 0.45;
/** How strong a piece that isn't metal is, of one that is. */
export const SOFT = 0.35;
/** The grey a wire's copper is drawn in: solid, so a thin strand reads, and short of white, which current's dots are. */
export const XRAY_WIRE = '#bababa';
/**
 * How much light each face of a circuit board's metal adds, on the screen's scale: a strip's top and underside
 * together are a plain grey, and a part over it still shows, added on top.
 */
const PLATE = 0.14;

const PLAIN = 'vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;';
const MAIN = 'void main() {';
/** The program's last step to the screen's own scale; after it, what's drawn is what the page gets. */
const ON_SCREEN = '#include <colorspace_fragment>';
/** The cover a piece marks: as much as its brightest colour, on the screen's scale, so the colour never has more. */
const COVER = `${ON_SCREEN}\n\tgl_FragColor.a = max( max( gl_FragColor.r, gl_FragColor.g ), gl_FragColor.b );`;
// The sum is done on the screen's own scale of grey (what's drawn is added to what's there as the screen holds it),
// so the strength is put on that scale first: raised to 2.2, which three's last step all but undoes.
const XRAY = `vec3 outgoingLight = pow( diffuseColor.rgb * ( ${FACE.toFixed(2)} + ${EDGE.toFixed(2)} * pow( 1.0 - abs( dot( normal, viewDir ) ), 2.0 ) ), vec3( 2.2 ) );`;

/** Whether the x-ray's line fits a program (three's, for its matcap finish). */
export function xrayFits(program: string): boolean {
  return (
    program.split(PLAIN).length === 2 &&
    program.split(ON_SCREEN).length === 2 &&
    program.includes(MAIN) &&
    program.includes('#include <normal_fragment_begin>') &&
    program.includes('vec3 viewDir')
  );
}

/** Whether a piece's own finish is a metal's: on an X-ray, the dense stuff. */
export function isDense(finish: THREE.Material | THREE.Material[]): boolean {
  return (Array.isArray(finish) ? finish : [finish]).some((one) => one instanceof THREE.MeshStandardMaterial && one.metalness >= 0.5);
}

/** The x-ray lens's finishes, shared by every piece on the board. */
export class XrayLook {
  /** Whether edges are drawn brighter, or (three's program having moved) every face alike. */
  readonly drawn: boolean;
  /** What a metal piece wears, and what anything else does: the same light, weaker. */
  readonly dense: THREE.MeshMatcapMaterial;
  readonly soft: THREE.MeshMatcapMaterial;
  /** What the resting parts drawn together wear: the same, in white, each copy taking its own model's strength. */
  readonly copies: BatchLook;
  /** What a wire's copper wears: plain grey, solid. */
  readonly wire = new THREE.MeshBasicMaterial({ color: XRAY_WIRE, toneMapped: false });
  /**
   * What a circuit board's metal wears (boardMetal.ts): the same light, but as strong whichever way it's turned. A
   * stripboard's strip seen from above is all face and no edge, and in the parts' finish all but vanished.
   */
  readonly plate: THREE.MeshBasicMaterial;
  /** What a piece that's only light or print wears: nothing. An X-ray shows neither. */
  readonly nothing = new THREE.MeshBasicMaterial({ visible: false });

  constructor(program: string = THREE.ShaderLib.matcap.fragmentShader) {
    this.drawn = xrayFits(program);
    const full = this.drawn ? 1 : 0.2;
    this.dense = this.finish(full);
    this.soft = this.finish(full * SOFT);
    const white = this.finish(1);
    this.copies = { oneSided: white, twoSided: white };
    this.plate = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(PLATE, PLATE, PLATE, THREE.SRGBColorSpace), ...this.adding() });
    if (this.drawn) {
      this.plate.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(ON_SCREEN, COVER);
      };
      this.plate.customProgramCacheKey = () => 'xray-plate';
    }
  }

  /** How every x-ray finish is drawn: light added to what's behind it, through everything. */
  private adding() {
    return {
      side: THREE.DoubleSide,
      // Both sides in one go: three draws a see-through two-sided piece twice (backs, then fronts) so one hides the
      // other in the right order, and here neither hides anything.
      forceSinglePass: true,
      transparent: true,
      depthWrite: false,
      // Through everything: a piece behind another is still in the way of the ray.
      depthTest: false,
      toneMapped: false,
      // Added to what's behind it, and its cover added to the cover there: summed, the colour never has more.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: this.drawn ? THREE.OneFactor : THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    } as const;
  }

  private finish(strength: number): THREE.MeshMatcapMaterial {
    const material = new THREE.MeshMatcapMaterial({ color: new THREE.Color(strength, strength, strength), ...this.adding() });
    if (!this.drawn) return material;
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(PLAIN, XRAY).replace(ON_SCREEN, COVER);
    };
    material.customProgramCacheKey = () => 'xray';
    return material;
  }

  /** The finish a piece wears, by its own: nothing for light and print, full strength for metal, weaker for the rest. */
  for(own: THREE.Material | THREE.Material[], overlay: boolean): THREE.Material {
    if (overlay) return this.nothing;
    return isDense(own) ? this.dense : this.soft;
  }

  dispose(): void {
    for (const material of [this.dense, this.soft, this.copies.oneSided, this.wire, this.plate, this.nothing]) material.dispose();
  }
}
