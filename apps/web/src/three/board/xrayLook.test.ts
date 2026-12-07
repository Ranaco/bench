/**
 * The x-ray lens in 3D: the finishes a model's pieces wear (no colour, metal brighter than the rest, pieces adding
 * up), and that going from any lens to any other and back leaves every model exactly as it was.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HeatLook } from './heatLook';
import { isLight, isOverlay, isTwoSided, KindBatch } from './kindBatch';
import { putOn, takeOff, type Finish, type Worn } from './wear';
import { isDense, SOFT, XRAY_WIRE, xrayFits, XrayLook } from './xrayLook';

const THREES = THREE.ShaderLib.matcap.fragmentShader;
const MOVED = THREES.replace('vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;', 'vec3 outgoingLight = matcapColor.rgb * diffuseColor.rgb;');

/** A model of a metal can, a plastic chip (a finish for each face) and a light. */
function toy() {
  const can = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshStandardMaterial({ color: '#335577', metalness: 1 }));
  const faces = [new THREE.MeshStandardMaterial({ color: '#111111' }), new THREE.MeshStandardMaterial({ color: '#eeeeee' })];
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.5), faces);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.6), new THREE.MeshBasicMaterial({ color: '#ff0000', blending: THREE.AdditiveBlending, transparent: true }));
  const root = new THREE.Group();
  root.add(can, chip, light);
  root.updateMatrixWorld(true);
  return { can, chip, light, meshes: [can, chip, light] };
}

/** Dressed as the board dresses a model, under each lens. */
const xray = (look: XrayLook, model: ReturnType<typeof toy>, worn?: Worn) => putOn(model.meshes, worn, 'xray', (_mesh, own) => look.for(own, isOverlay(own)));
const heat = (look: HeatLook, model: ReturnType<typeof toy>, step: number, worn?: Worn) =>
  putOn(model.meshes, worn, String(step), (_mesh, own) => (isOverlay(own) ? look.nothing : look.finish(step, isTwoSided(own))));

function compiled(material: THREE.Material, program = THREES) {
  const shader = { uniforms: {} as Record<string, { value: unknown }>, fragmentShader: program, vertexShader: THREE.ShaderLib.matcap.vertexShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return shader.fragmentShader;
}
const grey = (colour: THREE.Color) => colour.r === colour.g && colour.g === colour.b;

describe('What a piece wears through x-ray', () => {
  it('has no colour in it: white, at a strength, for metal and for everything else', () => {
    const look = new XrayLook();
    expect(grey(look.dense.color)).toBe(true);
    expect(grey(look.soft.color)).toBe(true);
    expect(look.dense.color.r).toBe(1);
    // Metal is the dense stuff, and shows brighter: anything else is under half as strong.
    expect(look.soft.color.r).toBeCloseTo(SOFT, 9);
    expect(SOFT).toBeLessThan(0.5);
    expect(grey(look.wire.color)).toBe(true);
    expect(`#${look.wire.color.getHexString()}`).toBe(XRAY_WIRE);
    // A wire's copper is short of white, which current's dots are.
    expect(look.wire.color.r).toBeLessThan(0.9);
    look.dispose();
  });

  it('is light that adds up, marking the canvas covered by as much as it adds, so every browser draws it', () => {
    const look = new XrayLook();
    const finishes: readonly THREE.Material[] = [look.dense, look.soft, look.copies.oneSided, look.plate];
    for (const finish of finishes) {
      expect(finish.transparent).toBe(true);
      expect(finish.depthWrite).toBe(false);
      // Through everything: a piece behind another is still in the way of the ray.
      expect(finish.depthTest).toBe(false);
      expect(finish.toneMapped).toBe(false);
      expect(finish.side).toBe(THREE.DoubleSide);
      expect(finish.forceSinglePass).toBe(true);
      // Summed with what's behind it: that's what lets a chip show under its can.
      expect(finish.blending).toBe(THREE.CustomBlending);
      expect(finish.blendEquation).toBe(THREE.AddEquation);
      expect([finish.blendSrc, finish.blendDst]).toEqual([THREE.OneFactor, THREE.OneFactor]);
      // Its cover summed too: a sum of colours each no more than its cover is no more than the sum of the covers.
      expect([finish.blendEquationAlpha, finish.blendSrcAlpha, finish.blendDstAlpha]).toEqual([THREE.AddEquation, THREE.OneFactor, THREE.OneFactor]);
      expect(isLight(finish)).toBe(false);
    }
    look.dispose();
  });

  it('fits the program three ships: brightest at a piece’s edges, in place of the one line that shaded a colour', () => {
    expect(xrayFits(THREES)).toBe(true);
    const look = new XrayLook();
    expect(look.drawn).toBe(true);
    const program = compiled(look.dense);
    expect(program).not.toContain('vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;');
    expect(program).toContain('pow( 1.0 - abs( dot( normal, viewDir ) ), 2.0 )');
    // On the screen's own scale of grey, where the sum is done.
    expect(program).toContain('vec3( 2.2 ) );');
    // Its cover, after the last step to the screen's scale: its brightest colour, never less.
    expect(program).toContain('#include <colorspace_fragment>\n\tgl_FragColor.a = max( max( gl_FragColor.r, gl_FragColor.g ), gl_FragColor.b );');
    expect(program.split('\n').filter((line) => !THREES.includes(line.trim()) && line.trim() !== '')).toHaveLength(2);
    // Metal, the rest and the batches' copies are one program: only their strength differs.
    expect(compiled(look.soft)).toBe(program);
    expect(compiled(look.copies.oneSided)).toBe(program);
    look.dispose();
  });

  it('falls back to plain see-through light, dimmer, if three’s program has moved', () => {
    expect(xrayFits(MOVED)).toBe(false);
    const look = new XrayLook(MOVED);
    expect(look.drawn).toBe(false);
    expect(compiled(look.dense, MOVED)).toBe(MOVED);
    expect(look.dense.color.r).toBeLessThan(0.3);
    expect(look.dense.blendEquation).toBe(THREE.AddEquation);
    expect(look.dense.blendSrcAlpha).toBe(THREE.ZeroFactor);
    look.dispose();
  });

  it('goes by the piece’s own finish: nothing for light and print, full strength for metal, less for the rest', () => {
    const look = new XrayLook();
    const model = toy();
    expect(isDense(model.can.material)).toBe(true);
    expect(isDense(model.chip.material)).toBe(false);
    // A piece with a finish for each face is metal if any of them is.
    expect(isDense([new THREE.MeshStandardMaterial({ metalness: 0 }), new THREE.MeshStandardMaterial({ metalness: 1 })])).toBe(true);
    expect(isDense(new THREE.MeshBasicMaterial())).toBe(false);
    const own = model.meshes.map((mesh) => mesh.material);
    const worn = xray(look, model);
    expect(model.can.material).toBe(look.dense);
    expect(model.chip.material).toBe(look.soft);
    expect(model.light.material).toBe(look.nothing);
    takeOff(worn);
    model.meshes.forEach((mesh, i) => {
      expect(mesh.material).toBe(own[i]);
    });
    look.dispose();
  });
});

describe('The resting parts of one kind, looked at through x-ray', () => {
  const copiesIn = (layer: THREE.Object3D) => layer.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
  const colourAt = (copies: THREE.InstancedMesh, place: number) => {
    const colour = new THREE.Color();
    copies.getColorAt(place, colour);
    return colour;
  };
  const drawnAt = (copies: THREE.InstancedMesh, place: number) => {
    const matrix = new THREE.Matrix4();
    copies.getMatrixAt(place, matrix);
    return matrix.determinant() !== 0;
  };

  it('wear the lens’s finish, each copy at its own piece’s strength, and are as they were after', () => {
    const look = new XrayLook();
    const layer = new THREE.Group();
    const [a, b] = [toy(), toy()];
    const batch = new KindBatch(layer, a.meshes);
    const [first, second] = [batch.take(), batch.take()];
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    const [cans, chips, lights] = copiesIn(layer);
    const own = [cans.material, chips.material, lights.material];
    const before = copiesIn(layer).map((copies) => [colourAt(copies, first).getHexString(), drawnAt(copies, first)]);
    batch.setLook(look.copies);
    const worn = [xray(look, a), xray(look, b)];
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    expect(cans.material).toBe(look.copies.oneSided);
    // The batch's finish is white: the copy's colour is its piece's strength.
    expect(colourAt(cans, first).r).toBe(1);
    expect(colourAt(chips, second).r).toBeCloseTo(SOFT, 6);
    expect(drawnAt(chips, first)).toBe(true);
    expect(drawnAt(lights, first)).toBe(false);
    worn.forEach(takeOff);
    batch.setLook(undefined);
    batch.show(first, a.meshes);
    batch.show(second, b.meshes);
    copiesIn(layer).forEach((copies, i) => {
      expect(copies.material, `piece ${String(i)}`).toBe(own[i]);
      expect([colourAt(copies, first).getHexString(), drawnAt(copies, first)]).toEqual(before[i]);
    });
    batch.dispose();
    look.dispose();
  });
});

describe('A model looked at through one lens after another', () => {
  it('is as it was after any round of them: heat, x-ray, heat again, in any order', () => {
    const through = new XrayLook();
    const thermal = new HeatLook('#ffffff');
    const model = toy();
    const own: Finish[] = model.meshes.map((mesh) => mesh.material);
    const rounds: readonly (readonly ('heat' | 'xray')[])[] = [['heat', 'xray'], ['xray', 'heat'], ['xray', 'heat', 'xray'], ['heat', 'xray', 'heat', 'heat', 'xray']];
    for (const round of rounds) {
      let worn: Worn | undefined;
      for (const [i, lens] of round.entries()) {
        worn = lens === 'heat' ? heat(thermal, model, 3 + i, worn) : xray(through, model, worn);
        // Whatever it wears now, its own finishes are still the ones first set aside: so x-ray still knows the can
        // is metal when it comes to it from heat.
        expect([...worn.own.values()]).toEqual(own);
      }
      if (round[round.length - 1] === 'xray') {
        expect(model.can.material).toBe(through.dense);
        expect(model.chip.material).toBe(through.soft);
        expect(model.light.material).toBe(through.nothing);
      }
      if (worn) takeOff(worn);
      model.meshes.forEach((mesh, i) => {
        expect(mesh.material, round.join(' → ')).toBe(own[i]);
      });
    }
    expect((own[0] as THREE.MeshStandardMaterial).color.getHexString()).toBe('335577');
    through.dispose();
    thermal.dispose();
  });
});
