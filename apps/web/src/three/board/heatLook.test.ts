/**
 * The heat lens in 3D: the finishes models wear for it, the bands they're drawn in, and that taking them off again
 * leaves every model and every batch of resting parts exactly as it was.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HEAT_BANDS, HEAT_COLD, HEAT_COLD_BAND, HEAT_COLD_LINE, HEAT_STEPS, stepColour } from '../../heat/palette';
import { buildLed } from '../led/buildLed';
import { shellOf } from '../shells/forTests';
import { BAND_DROP, bandDrawn, bandOf, bandsDown, bandsFit, HeatLook, partColour, rimFits, shadeAt, wireColour } from './heatLook';
import { isLight, isOverlay, isTwoSided, KindBatch, piecesOf } from './kindBatch';
import { putOn, takeOff, type Finish } from './wear';

const GLOW = '#64d2ff';
const THREES = THREE.ShaderLib.matcap.fragmentShader;
/** A program three might ship one day: the same, with the line the bands replace written another way. */
const MOVED = THREES.replace('vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;', 'vec3 outgoingLight = matcapColor.rgb * diffuseColor.rgb;');

/** A model of three pieces: a box, a ball (seen from both sides), and a light over it. */
function toy(x: number, colour: string) {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshStandardMaterial({ color: colour, metalness: 1 }));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshStandardMaterial({ color: '#aa3322', side: THREE.DoubleSide }));
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.6), new THREE.MeshBasicMaterial({ color: '#ff0000', blending: THREE.AdditiveBlending, transparent: true }));
  root.add(body, ball, light);
  root.position.x = x;
  root.updateMatrixWorld(true);
  return { root, body, ball, light, meshes: [body, ball, light] };
}

/** Dresses a model as the board does: each piece at a step of the scale, light and print in nothing. */
const dress = (look: HeatLook, meshes: readonly THREE.Mesh[], step: number, worn?: ReturnType<typeof putOn>) =>
  putOn(meshes, worn, String(step), (_mesh, own) => (isOverlay(own) ? look.nothing : look.finish(step, isTwoSided(own))));

/** What a finish carries for a step: the band's number as a colour (or, flat, the colour itself). */
const carried = (look: HeatLook, step: number) => look.finish(step, false).color.getHexString();
const copiesIn = (layer: THREE.Object3D) => layer.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
const colourAt = (copies: THREE.InstancedMesh, place: number) => {
  const colour = new THREE.Color();
  copies.getColorAt(place, colour);
  return colour.getHexString();
};
const drawnAt = (copies: THREE.InstancedMesh, place: number) => {
  const matrix = new THREE.Matrix4();
  copies.getMatrixAt(place, matrix);
  return matrix.determinant() !== 0;
};
/** Runs a finish's changes to three's program, as three would when first drawing with it. */
function compiled(material: THREE.Material, program = THREES) {
  const shader = { uniforms: {} as Record<string, { value: unknown }>, fragmentShader: program, vertexShader: THREE.ShaderLib.matcap.vertexShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return shader;
}

describe('The bands a heat-coloured model is drawn in', () => {
  it('leave a face that looks up in the part’s own colour, flat or a little tilted', () => {
    expect(bandsDown(0, 1)).toBe(0);
    for (const step of [0, 1, 7, HEAT_STEPS]) expect(bandDrawn(step, 0, 1)).toBe(bandOf(step));
    // A top that leans up to 20° any way (a chamfer, a slightly domed can) is still read as the top.
    for (const lean of [5, 10, 20]) {
      const [across, up] = [Math.sin((lean * Math.PI) / 180), Math.cos((lean * Math.PI) / 180)];
      for (const x of [-across, 0, across]) expect(bandDrawn(9, x, up), `${String(lean)}°`).toBe(bandOf(9));
    }
  });

  it('step a side down by which way it faces on the table: west two bands, north and south four, east six', () => {
    expect(bandDrawn(12, -1, 0)).toBe(bandOf(12) - 2);
    expect(bandDrawn(12, 0, 0)).toBe(bandOf(12) - 4);
    expect(bandDrawn(12, 1, 0)).toBe(bandOf(12) - BAND_DROP);
    // Underneath, as far down as it goes, and never further.
    expect(bandDrawn(12, 0, -1)).toBe(bandOf(12) - BAND_DROP);
    expect(bandDrawn(12, 1, -1)).toBe(bandOf(12) - BAND_DROP);
    // A colour and a half of the rainbow, no more: the scale has four steps to each.
    expect(BAND_DROP).toBe((HEAT_STEPS / (7 - 1)) * 1.5);
  });

  it('give a cold part sides too, in the shades under cold, and never run off either end', () => {
    expect(bandOf(0)).toBe(HEAT_COLD_BAND);
    expect(HEAT_BANDS[bandDrawn(0, 0, 1)]).toBe(HEAT_COLD);
    expect(bandDrawn(0, 1, 0)).toBe(0);
    expect(bandDrawn(0, -1, 0)).toBe(HEAT_COLD_BAND - 2);
    expect(bandDrawn(1, 1, 0)).toBe(Math.max(0, HEAT_COLD_BAND + 1 - BAND_DROP));
    expect(HEAT_BANDS[bandDrawn(HEAT_STEPS, 0, 1)]).toBe(stepColour(HEAT_STEPS));
    expect(bandDrawn(HEAT_STEPS + 5, 0, 1)).toBe(HEAT_BANDS.length - 1);
  });
});

describe('The heat lens’s finishes', () => {
  it('fit the program three ships: models are drawn in bands, and a picked one gets its rim', () => {
    expect(bandsFit(THREES)).toBe(true);
    expect(rimFits(THREES)).toBe(true);
    const look = new HeatLook(GLOW);
    expect(look.banded).toBe(true);
    look.dispose();
  });

  it('carry a band’s number, which the program turns into the band’s colour: no tone curve, no light of the scene’s', () => {
    const look = new HeatLook(GLOW);
    for (const step of [0, 1, 12, HEAT_STEPS]) {
      const finish = look.finish(step, false);
      // The number over 32, the same in red, green and blue: read back, it's the band.
      expect(finish.color.r * 32).toBeCloseTo(bandOf(step), 6);
      expect(finish.color.g).toBe(finish.color.r);
      expect(finish.toneMapped).toBe(false);
      expect(finish).toBeInstanceOf(THREE.MeshMatcapMaterial);
      expect(finish.vertexColors).toBe(false);
      expect(HEAT_BANDS[bandOf(step)]).toBe(partColour(step));
    }
    expect(partColour(0)).toBe(HEAT_COLD);
    expect(wireColour(0)).toBe(HEAT_COLD_LINE);
    expect(wireColour(7)).toBe(stepColour(7));
    // Wires and solder are thin: they're the flat kind, in their colours as they are.
    expect(`#${look.solder.color.getHexString()}`).toBe(HEAT_COLD_LINE);
    expect(compiled(look.wires).fragmentShader).toBe(THREES);
    look.dispose();
  });

  it('write the bands into three’s program, in place of the one line that shaded a colour', () => {
    const look = new HeatLook(GLOW);
    const shader = compiled(look.finish(3, false));
    expect(shader.fragmentShader).not.toContain('vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;');
    expect(shader.fragmentShader).toContain('uniform sampler2D heatBands;');
    expect(shader.fragmentShader).toContain('vec3 heatFacing = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );');
    // The same sum as bandsDown, with the same numbers.
    expect(shader.fragmentShader).toContain(`( 1.0 - heatFacing.y ) * ( 2.0 + heatFacing.x ) * ${(BAND_DROP / 3).toFixed(4)}, 0.0, ${BAND_DROP.toFixed(1)} )`);
    expect(shader.fragmentShader).toContain(`( heatBand + 0.5 ) / ${HEAT_BANDS.length.toFixed(1)}`);
    expect(shader.fragmentShader).toContain('vec3 outgoingLight = texture2D( heatBands');
    // Everything else of the program is as three wrote it.
    expect(shader.fragmentShader.split('\n').filter((line) => !THREES.includes(line.trim()) && line.trim() !== '')).toHaveLength(5);
    const bands = shader.uniforms.heatBands.value as THREE.DataTexture;
    expect(bands.image.width).toBe(HEAT_BANDS.length);
    expect(bands.magFilter).toBe(THREE.NearestFilter);
    expect(bands.colorSpace).toBe(THREE.SRGBColorSpace);
    const data = bands.image.data as Uint8Array;
    HEAT_BANDS.forEach((hex, i) => {
      expect(`#${[...data.slice(i * 4, i * 4 + 3)].map((value) => value.toString(16).padStart(2, '0')).join('')}`).toBe(hex);
    });
    // The batch's own finish is the same program: white, so each copy's colour is its band's number.
    expect(compiled(look.copies.oneSided).fragmentShader).toBe(shader.fragmentShader);
    expect((look.copies.oneSided as THREE.Material & { color: THREE.Color }).color.getHexString()).toBe('ffffff');
    look.dispose();
  });

  it('put a rim of light round a part pointed at or picked, and none on the face that’s read', () => {
    const look = new HeatLook(GLOW);
    const [pointed, picked] = [compiled(look.finish(3, false, 'pointed')), compiled(look.finish(3, false, 'picked'))];
    for (const shader of [pointed, picked]) {
      expect(shader.fragmentShader).toContain('uniform vec3 rim;');
      expect(shader.fragmentShader).toContain('outgoingLight += rim * pow( 1.0 - abs( dot( normal, viewDir ) ), 2.0 ) * ( 1.0 - smoothstep( 0.7, 0.95, heatFacing.y ) );');
      // After the bands have set the colour, before three finishes the dot.
      expect(shader.fragmentShader.indexOf('outgoingLight += rim')).toBeGreaterThan(shader.fragmentShader.indexOf('texture2D( heatBands'));
      expect(shader.fragmentShader.indexOf('outgoingLight += rim')).toBeLessThan(shader.fragmentShader.indexOf('#include <opaque_fragment>'));
    }
    const strength = (shader: typeof picked) => (shader.uniforms.rim.value as THREE.Color).b;
    expect(strength(picked)).toBeGreaterThan(strength(pointed));
    // The same band as when it isn't picked: only the program differs, and it's a program of its own.
    expect(look.finish(3, false, 'picked').color.getHexString()).toBe(look.finish(3, false).color.getHexString());
    expect(look.finish(3, false, 'picked').customProgramCacheKey()).not.toBe(look.finish(3, false).customProgramCacheKey());
    look.dispose();
  });

  it('are made once each and shared: one for each step, each side, each way of being picked', () => {
    const look = new HeatLook(GLOW);
    expect(look.finish(5, false)).toBe(look.finish(5, false));
    expect(look.finish(5, true)).not.toBe(look.finish(5, false));
    expect(look.finish(5, true).side).toBe(THREE.DoubleSide);
    expect(look.finish(5, false).side).toBe(THREE.FrontSide);
    expect(look.finish(5, false, 'picked')).not.toBe(look.finish(5, false));
    expect(look.finish(5, false, 'picked')).toBe(look.finish(5, false, 'picked'));
    // A wire drawn on its own gets one of its own each time: it's disposed of with the wire.
    expect(look.wire('#ffffff')).not.toBe(look.wire('#ffffff'));
    expect(look.wires.vertexColors).toBe(true);
    expect(look.nothing.visible).toBe(false);
    look.dispose();
  });

  it('fall back to flat colour, shaded a little, if three’s program has moved: never to wrong colours', () => {
    expect(bandsFit(MOVED)).toBe(false);
    const look = new HeatLook(GLOW, MOVED);
    expect(look.banded).toBe(false);
    for (const step of [0, 1, 12, HEAT_STEPS]) {
      const finish = look.finish(step, false);
      // The colour itself, and three's program untouched.
      expect(`#${finish.color.getHexString()}`).toBe(partColour(step));
      expect(compiled(finish, MOVED).fragmentShader).toBe(MOVED);
    }
    // The rim is its own two lines, and still fits.
    expect(compiled(look.finish(3, false, 'picked'), MOVED).fragmentShader).toContain('outgoingLight += rim * pow( 1.0 - abs( dot( normal, viewDir ) ), 2.0 );');
    expect(compiled(look.finish(3, false, 'picked'), MOVED).fragmentShader).not.toContain('heatFacing');
    // The flat kind's shade: the colour itself on a face turned up towards you, never more than a quarter darker.
    for (const tilt of [30, 45, 60]) expect(shadeAt(0, Math.cos((tilt * Math.PI) / 180)), `${String(tilt)}°`).toBeGreaterThan(0.96);
    for (let across = -1; across <= 1; across += 0.25) for (let up = -1; up <= 1; up += 0.25) expect(shadeAt(across, up)).toBeGreaterThanOrEqual(0.75);
    look.dispose();
    // And with nothing of three's to hold on to at all: plain finishes, no rim, nothing thrown.
    const bare = new HeatLook(GLOW, 'void main(){}');
    expect(bare.banded).toBe(false);
    expect(compiled(bare.finish(3, false, 'picked'), 'void main(){}').fragmentShader).toBe('void main(){}');
    bare.dispose();
  });
});

describe('A model looked at for heat, and then not', () => {
  it('wears the lens’s finishes, and has its own back afterwards: the very same ones', () => {
    const look = new HeatLook(GLOW);
    const one = toy(0, '#335577');
    const own = one.meshes.map((mesh) => mesh.material);
    let worn = dress(look, one.meshes, 4);
    expect(one.body.material).toBe(look.finish(4, false));
    expect(one.ball.material).toBe(look.finish(4, true));
    // Light isn't a thing with heat: it isn't drawn.
    expect(one.light.material).toBe(look.nothing);
    // Dressed again as its heat moves: its own finishes are still the ones first set aside.
    worn = dress(look, one.meshes, 9, worn);
    worn = dress(look, one.meshes, 0, worn);
    expect(one.body.material).toBe(look.finish(0, false));
    expect([...worn.own.values()]).toEqual(own);
    takeOff(worn);
    one.meshes.forEach((mesh, i) => {
      expect(mesh.material).toBe(own[i]);
    });
    expect(one.body.material.metalness).toBe(1);
    expect(one.body.material.color.getHexString()).toBe('335577');
    look.dispose();
  });

  it('keeps an LED’s light as the LED sets it meanwhile: it comes back as bright as the LED is by then', async () => {
    const shell = await shellOf('led-5mm');
    const look = new HeatLook(GLOW);
    const led = buildLed(shell);
    const meshes = piecesOf(led.root) ?? [];
    const light = led.light.material;
    const worn = dress(look, meshes, 6);
    expect(led.light.material).toBe(look.nothing);
    led.setLight(0.75);
    takeOff(worn);
    expect(led.light.material).toBe(light);
    expect((light as THREE.MeshBasicMaterial).color.r).toBeGreaterThan(0.2);
    expect(led.light.visible).toBe(true);
    led.dispose();
    look.dispose();
  });
});

describe('The resting parts of one kind, looked at for heat', () => {
  it('wear the lens’s finish, each copy carrying its own part’s band, with light not drawn', () => {
    const look = new HeatLook(GLOW);
    const layer = new THREE.Group();
    const [a, b] = [toy(0, '#335577'), toy(10, '#557733')];
    // The batch is made from the model's own finishes, before anything's put on.
    const batch = new KindBatch(layer, a.meshes);
    const [first, second] = [batch.take(), batch.take()];
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    const [bodies, balls, lights] = copiesIn(layer);
    const own = [bodies.material, balls.material, lights.material];
    batch.setLook(look.copies);
    dress(look, a.meshes, 3);
    dress(look, b.meshes, 20);
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    expect(bodies.material).toBe(look.copies.oneSided);
    expect(balls.material).toBe(look.copies.twoSided);
    // Resting or standing on its own, a part carries the same band: it can't change colour for being pointed at.
    expect(colourAt(bodies, first)).toBe(carried(look, 3));
    expect(colourAt(bodies, second)).toBe(carried(look, 20));
    expect(colourAt(balls, second)).toBe(carried(look, 20));
    expect(carried(look, 3)).not.toBe(carried(look, 20));
    expect(drawnAt(bodies, first)).toBe(true);
    expect(drawnAt(lights, first)).toBe(false);
    expect(drawnAt(lights, second)).toBe(false);
    // Its shadows are its own finish's business, lens or no lens.
    expect(isLight(own[2])).toBe(true);
    expect(lights.castShadow).toBe(false);
    expect(bodies.castShadow).toBe(true);
    batch.dispose();
    look.dispose();
  });

  it('are as they were once the lens is off: their own finishes, their own colours, their lights', () => {
    const look = new HeatLook(GLOW);
    const layer = new THREE.Group();
    const [a, b] = [toy(0, '#335577'), toy(10, '#557733')];
    const batch = new KindBatch(layer, a.meshes);
    const [first, second] = [batch.take(), batch.take()];
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    const state = () => copiesIn(layer).map((copies) => ({ material: copies.material, colours: [colourAt(copies, first), colourAt(copies, second)], drawn: [drawnAt(copies, first), drawnAt(copies, second)] }));
    const before = state();
    batch.setLook(look.copies);
    const worn = [dress(look, a.meshes, 3), dress(look, b.meshes, 20)];
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    worn.forEach(takeOff);
    batch.setLook(undefined);
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    state().forEach((piece, i) => {
      expect(piece.material, `piece ${String(i)}`).toBe(before[i].material);
      expect(piece.colours).toEqual(before[i].colours);
      expect(piece.drawn).toEqual(before[i].drawn);
    });
    expect(state()[0].colours).toEqual(['335577', '557733']);
    batch.dispose();
    look.dispose();
  });

  it('keep their own finishes through growing to make room while the lens is on', () => {
    const look = new HeatLook(GLOW);
    const layer = new THREE.Group();
    const toys = Array.from({ length: 20 }, (_, i) => toy(i * 3, '#335577'));
    const batch = new KindBatch(layer, toys[0].meshes);
    const own: Finish[] = copiesIn(layer).map((copies) => copies.material);
    batch.setLook(look.copies);
    // Twenty parts come while it's on: more than the batch began with room for, so its meshes are made anew.
    const places = toys.map((one, i) => {
      const place = batch.take();
      dress(look, one.meshes, (i % HEAT_STEPS) + 1);
      batch.show(place, one.meshes);
      return place;
    });
    const grown = copiesIn(layer);
    expect(grown[0].instanceMatrix.count).toBeGreaterThanOrEqual(20);
    expect(grown[0].material).toBe(look.copies.oneSided);
    places.forEach((place, i) => {
      expect(colourAt(grown[0], place)).toBe(carried(look, (i % HEAT_STEPS) + 1));
    });
    batch.setLook(undefined);
    copiesIn(layer).forEach((copies, i) => {
      expect(copies.material, `piece ${String(i)}`).toBe(own[i]);
    });
    batch.dispose();
    look.dispose();
  });

  it('take up the lens straight away when the first of a kind comes while it’s on', () => {
    const look = new HeatLook(GLOW);
    const layer = new THREE.Group();
    const one = toy(0, '#335577');
    const own = one.meshes.map((mesh) => mesh.material);
    // As the board does it: the batch first, from the model's own finishes; then the lens, on both.
    const batch = new KindBatch(layer, one.meshes);
    batch.setLook(look.copies);
    const worn = dress(look, one.meshes, 11);
    const place = batch.take();
    batch.show(place, one.meshes);
    const [bodies] = copiesIn(layer);
    expect(colourAt(bodies, place)).toBe(carried(look, 11));
    takeOff(worn);
    batch.setLook(undefined);
    batch.show(place, one.meshes);
    // Its own finish is a copy of the model's own (white, to take each copy's colour), never of the lens's.
    expect(bodies.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((bodies.material as THREE.MeshStandardMaterial).metalness).toBe(1);
    expect(colourAt(bodies, place)).toBe('335577');
    one.meshes.forEach((mesh, i) => {
      expect(mesh.material).toBe(own[i]);
    });
    batch.dispose();
    look.dispose();
  });
});
