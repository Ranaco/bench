import * as THREE from 'three';
import { HEAT_BANDS, HEAT_COLD, HEAT_COLD_BAND, HEAT_COLD_LINE, stepColour } from '../../heat/palette';
import type { BatchLook } from './kindBatch';

/**
 * How the board's models are finished while it's looked at for heat, as through a thermal camera: every piece in
 * solid colour, the scale's for the heat its part is giving off, or cold's. Nothing of the scene's light gets at
 * it: no sun, no reflections, no tone curve. So the colour on a part is the colour in the key.
 *
 * What gives a model its shape is bands of colour, as in a thermal camera's picture. A face that looks straight up
 * is in the part's own colour: **that's the face to read**. Its sides are a band or more colder, by which way they
 * face on the table (a side facing east is six bands down, one facing west two, north and south four), and a
 * rounded piece steps through the bands between. The bands go by the way a face looks in the world, not at you, so
 * they stay where they are as the view turns.
 *
 * A model wears these in place of its own finishes, which are put back untouched (BoardScene.setLens).
 *
 * The bands are a few lines written into three's own program for its plainest finish. Whether they fit the program
 * three ships is decided once, here (`bandsFit`): if an upgrade ever moved it, every finish falls back to the flat
 * kind, the colour itself shaded a little darker on the faces turned away, which needs nothing of three's but the
 * finish as it comes. A test runs the lines against the program three really has.
 */

/** How many bands down the coldest-looking side of a piece goes: a colour and a half of the rainbow (the scale has four steps to each). */
export const BAND_DROP = 6;
/** The colour a finish carries is its band's number over this (a colour's red runs 0 to 1). */
const BAND_SCALE = 32;

/** The flat kind's shade: how dark a face turned right away goes, how fast, and which way the lightest face looks. */
const SHADE_LEAST = 0.76;
const SHADE_RATE = 0.2;
const SHADE_UP = 0.45;
/** How wide the picture of the shade is, pixels: it's smooth, so it needn't be big. */
const SHADE_SIZE = 64;

/**
 * The flat kind's shade for each way a face can look at you: across is left to right, up is up the screen, and the
 * middle is straight at you. Three takes a face's place in it from its normal (meshmatcap's `uv`), and multiplies
 * the colour by it.
 */
export function shadeAt(across: number, up: number): number {
  const from = Math.hypot(across, up - SHADE_UP);
  return Math.min(1, Math.max(SHADE_LEAST, 1 - SHADE_RATE * from * from));
}

function shadeTexture(): THREE.DataTexture {
  const data = new Uint8Array(SHADE_SIZE * SHADE_SIZE * 4);
  for (let row = 0; row < SHADE_SIZE; row++) {
    for (let column = 0; column < SHADE_SIZE; column++) {
      // The picture's edge is a face looking sideways (three reads it at 0.495 of the way out from the middle).
      const across = ((column + 0.5) / SHADE_SIZE - 0.5) / 0.495;
      const up = ((row + 0.5) / SHADE_SIZE - 0.5) / 0.495;
      const value = Math.round(shadeAt(across, up) * 255);
      data.set([value, value, value, 255], (row * SHADE_SIZE + column) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, SHADE_SIZE, SHADE_SIZE, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Every band's colour in a row, coldest first, for the program to pick from: exactly these, never a blend. */
function bandTexture(): THREE.DataTexture {
  const data = new Uint8Array(HEAT_BANDS.length * 4);
  HEAT_BANDS.forEach((hex, i) => {
    data.set([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255], i * 4);
  });
  const texture = new THREE.DataTexture(data, HEAT_BANDS.length, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * How many bands down a face is, by the way it looks in the world (y is up, x is east on the table): none straight
 * up, one to three round the sides, three underneath. The program below does the same sum for every dot it draws.
 */
export function bandsDown(x: number, y: number): number {
  return Math.min(BAND_DROP, Math.max(0, ((1 - y) * (2 + x) * BAND_DROP) / 3));
}

/** The band a part at a step of the scale is in (step 0 is cold), and the band one of its faces is drawn in. */
export const bandOf = (step: number): number => HEAT_COLD_BAND + step;
export const bandDrawn = (step: number, x: number, y: number): number => Math.min(HEAT_BANDS.length - 1, Math.max(0, Math.floor(bandOf(step) - bandsDown(x, y) + 0.5)));

/** The line of three's program the bands take the place of, and what else of it they lean on. */
const PLAIN = 'vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;';
const BANDED = [
  // The way the face looks in the world: its normal, as three has it (from where you stand), turned back by the view.
  'vec3 heatFacing = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );',
  `float heatBand = diffuseColor.r * ${BAND_SCALE.toFixed(1)} - clamp( ( 1.0 - heatFacing.y ) * ( 2.0 + heatFacing.x ) * ${(BAND_DROP / 3).toFixed(4)}, 0.0, ${BAND_DROP.toFixed(1)} );`,
  `heatBand = clamp( floor( heatBand + 0.5 ), 0.0, ${(HEAT_BANDS.length - 1).toFixed(1)} );`,
  `vec3 outgoingLight = texture2D( heatBands, vec2( ( heatBand + 0.5 ) / ${HEAT_BANDS.length.toFixed(1)}, 0.5 ) ).rgb;`,
].join('\n\t');
/** The rim of light round a part pointed at or picked: on the faces that look sideways at you. */
const RIMMED = 'outgoingLight += rim * pow( 1.0 - abs( dot( normal, viewDir ) ), 2.0 );';
/** In bands, none of it on a face that looks up: that face is the part's own colour, to be read. */
const RIMMED_IN_BANDS = 'outgoingLight += rim * pow( 1.0 - abs( dot( normal, viewDir ) ), 2.0 ) * ( 1.0 - smoothstep( 0.7, 0.95, heatFacing.y ) );';
const MAIN = 'void main() {';
const LAST = '#include <opaque_fragment>';

/** Whether the bands' lines fit a program (three's, for its matcap finish): their place is there, once, and the normal they read. */
export function bandsFit(program: string): boolean {
  return program.split(PLAIN).length === 2 && program.includes(MAIN) && program.includes('#include <normal_fragment_begin>');
}

/** Whether the rim's line fits it. */
export function rimFits(program: string): boolean {
  return program.includes(MAIN) && program.split(LAST).length === 2 && program.includes('vec3 viewDir');
}

/** A part being pointed at or picked: the rim of light round it says so, and how strong the rim is. */
export type Picking = 'none' | 'pointed' | 'picked';

const RIM: Readonly<Record<Exclude<Picking, 'none'>, number>> = { pointed: 0.3, picked: 0.6 };

/** The heat lens's finishes. One of each is made, when first asked for, and shared by every model on the board. */
export class HeatLook {
  private readonly shade = shadeTexture();
  private readonly bandColours = bandTexture();
  private readonly finishes = new Map<string, THREE.MeshMatcapMaterial>();
  private readonly rims: Readonly<Record<Exclude<Picking, 'none'>, THREE.Color>>;
  /**
   * Whether models are drawn in bands, or (three's program having moved) flat. Decided once, from the program three
   * ships; a test says so if it ever comes out false.
   */
  readonly banded: boolean;
  private readonly rimmed: boolean;
  /** What the resting parts drawn together wear: each copy drawn in the colour its own part's model has. */
  readonly copies: BatchLook;
  /** What the settled wires wear: white, each wire's own colour being in its corners. Always the flat kind. */
  readonly wires: THREE.MeshMatcapMaterial;
  /** What the solder where wires join wears: a cold wire's colour. */
  readonly solder: THREE.MeshMatcapMaterial;
  /** What a piece that's only light or print wears: nothing. It isn't drawn. */
  readonly nothing = new THREE.MeshBasicMaterial({ visible: false });

  /**
   * `glow` is the colour the 3D view's glows are drawn in: the rim round a part pointed at or picked. `program` is
   * three's own, unless a test wants to see what happens when it has changed.
   */
  constructor(glow: string, program: string = THREE.ShaderLib.matcap.fragmentShader) {
    this.banded = bandsFit(program);
    this.rimmed = rimFits(program);
    this.rims = { pointed: new THREE.Color(glow).multiplyScalar(RIM.pointed), picked: new THREE.Color(glow).multiplyScalar(RIM.picked) };
    const white = new THREE.Color(1, 1, 1);
    this.copies = { oneSided: this.model(white, false, 'none'), twoSided: this.model(white, true, 'none') };
    this.wires = this.flat('#ffffff', false);
    this.wires.vertexColors = true;
    this.solder = this.flat(HEAT_COLD_LINE, false);
  }

  /** The flat kind: a colour, shaded a little by which way a face looks at you. */
  private flat(colour: THREE.ColorRepresentation, twoSided: boolean): THREE.MeshMatcapMaterial {
    return new THREE.MeshMatcapMaterial({ color: colour, matcap: this.shade, side: twoSided ? THREE.DoubleSide : THREE.FrontSide, toneMapped: false });
  }

  /**
   * A finish for a model's piece. Banded, its colour isn't a colour but its band's number, which the program turns
   * into the band's colour (or, for a face turned away, a colder band's); a copy's own colour multiplies it, which
   * is how the copies of a batch each say their own band (the batch's finish being white: times one).
   */
  private model(colour: THREE.Color, twoSided: boolean, picking: Picking): THREE.MeshMatcapMaterial {
    const material = this.flat(colour, twoSided);
    const rim = picking !== 'none' && this.rimmed ? this.rims[picking] : undefined;
    if (!this.banded && !rim) return material;
    const bands = this.banded ? this.bandColours : undefined;
    material.onBeforeCompile = (shader) => {
      let program = shader.fragmentShader;
      if (bands) {
        program = program.replace(MAIN, `uniform sampler2D heatBands;\n${MAIN}`).replace(PLAIN, BANDED);
        shader.uniforms.heatBands = { value: bands };
      }
      if (rim) {
        program = program.replace(MAIN, `uniform vec3 rim;\n${MAIN}`).replace(LAST, `${bands ? RIMMED_IN_BANDS : RIMMED}\n\t${LAST}`);
        shader.uniforms.rim = { value: rim };
      }
      shader.fragmentShader = program;
    };
    material.customProgramCacheKey = () => `heat${bands ? ' bands' : ''}${rim ? ' rim' : ''}`;
    return material;
  }

  /** The finish for a piece of a part at a step of the scale (0 is cold), seen from one side or both. */
  finish(step: number, twoSided: boolean, picking: Picking = 'none'): THREE.MeshMatcapMaterial {
    const key = `${String(step)} ${twoSided ? 'both' : 'one'} ${picking}`;
    let material = this.finishes.get(key);
    if (!material) {
      const band = bandOf(step) / BAND_SCALE;
      material = this.model(this.banded ? new THREE.Color(band, band, band) : new THREE.Color(partColour(step)), twoSided, picking);
      this.finishes.set(key, material);
    }
    return material;
  }

  /** A finish of its own for a wire drawn by itself, while it's changing. Whoever asks for it disposes of it. */
  wire(colour: string): THREE.MeshMatcapMaterial {
    return this.flat(colour, false);
  }

  dispose(): void {
    for (const material of [...this.finishes.values(), this.copies.oneSided, this.copies.twoSided, this.wires, this.solder, this.nothing]) material.dispose();
    this.shade.dispose();
    this.bandColours.dispose();
  }
}

/** A part's colour at a step of the scale: the scale's, or cold's at step 0. */
export const partColour = (step: number): string => (step === 0 ? HEAT_COLD : stepColour(step));

/** A wire's: the scale's, or a cold wire's. */
export const wireColour = (step: number): string => (step === 0 ? HEAT_COLD_LINE : stepColour(step));
