/** Parts at rest drawn together: each piece of a model once, with a list of where every part's copy of it goes. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../../builder/catalog';
import type { KnobModel } from '../knob/buildKnob';
import { KindBatch, piecesOf } from './kindBatch';
import { KIND3D } from './registry';

/** A model of two pieces, stood somewhere: a box, and a ball on a stalk that can be hidden. */
function toy(x: number) {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshStandardMaterial({ color: '#335577', emissive: '#64d2ff', emissiveIntensity: 0.14 }));
  const stalk = new THREE.Group();
  stalk.position.y = 2;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshStandardMaterial({ color: '#aa3322' }));
  stalk.add(ball);
  root.add(body, stalk);
  root.position.x = x;
  root.updateMatrixWorld(true);
  return { root, body, stalk, ball };
}

const copiesIn = (layer: THREE.Object3D) => layer.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
const placeOf = (copies: THREE.InstancedMesh, place: number) => {
  const matrix = new THREE.Matrix4();
  copies.getMatrixAt(place, matrix);
  return matrix;
};

describe('a model’s pieces', () => {
  it('are its meshes, in the order they’re found: the same for every model built the same way', () => {
    const [a, b] = [toy(0), toy(10)];
    expect(piecesOf(a.root)).toEqual([a.body, a.ball]);
    expect(piecesOf(b.root)?.map((mesh) => mesh.geometry.type)).toEqual(piecesOf(a.root)?.map((mesh) => mesh.geometry.type));
  });

  it('can’t be drawn as copies if the model holds a line, or something that already holds copies', () => {
    const lined = toy(0);
    lined.root.add(new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial()));
    expect(piecesOf(lined.root)).toBeUndefined();
    const crowd = toy(0);
    crowd.root.add(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4));
    expect(piecesOf(crowd.root)).toBeUndefined();
    expect(piecesOf(new THREE.Group())).toBeUndefined();
  });

  it('can, for every model Bench has that needs nothing fetched', () => {
    for (const [kind, kind3d] of Object.entries(KIND3D)) {
      if (kind3d.preload) continue;
      const model = kind3d.build(CATALOG[kind as keyof typeof CATALOG].defaults);
      if (!model) continue;
      expect(piecesOf(model.root)?.length, kind).toBeGreaterThan(0);
      model.dispose();
    }
  });
});

describe('the resting parts of one kind', () => {
  it('are drawn as one mesh of copies for each piece, each part’s where its own model has it', () => {
    const layer = new THREE.Group();
    const [a, b] = [toy(0), toy(10)];
    const batch = new KindBatch(layer, piecesOf(a.root) ?? []);
    expect(batch.pieces).toBe(2);
    expect(copiesIn(layer)).toHaveLength(2);
    const [first, second] = [batch.take(), batch.take()];
    expect([first, second]).toEqual([0, 1]);
    expect(batch.parts).toBe(2);
    // Nothing is drawn in a place until its part is shown there.
    for (const copies of copiesIn(layer)) expect(placeOf(copies, first).determinant()).toBe(0);
    batch.show(first, piecesOf(a.root) ?? []);
    batch.show(second, piecesOf(b.root) ?? []);
    const [bodies, balls] = copiesIn(layer);
    expect(bodies.count).toBe(2);
    expect(placeOf(bodies, first).equals(a.body.matrixWorld)).toBe(true);
    expect(placeOf(bodies, second).equals(b.body.matrixWorld)).toBe(true);
    expect(new THREE.Vector3().setFromMatrixPosition(placeOf(balls, second)).toArray()).toEqual([10, 2, 0]);
    batch.dispose();
    expect(layer.children).toHaveLength(0);
  });

  it('take copies of a model’s shapes and finishes for themselves: they outlive it, and never glow', () => {
    const layer = new THREE.Group();
    const a = toy(0);
    const batch = new KindBatch(layer, piecesOf(a.root) ?? []);
    const [bodies] = copiesIn(layer);
    expect(bodies.geometry).not.toBe(a.body.geometry);
    expect(bodies.material).not.toBe(a.body.material);
    expect((bodies.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('335577');
    expect((bodies.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);
    // The model's own still glows as it did.
    expect(a.body.material.emissiveIntensity).toBe(0.14);
    batch.dispose();
  });

  it('draw a hidden piece nowhere, and a part that’s being drawn from its own model not at all', () => {
    const layer = new THREE.Group();
    const a = toy(0);
    const pieces = piecesOf(a.root) ?? [];
    const batch = new KindBatch(layer, pieces);
    const place = batch.take();
    a.stalk.visible = false;
    batch.show(place, pieces);
    const [bodies, balls] = copiesIn(layer);
    expect(placeOf(bodies, place).determinant()).not.toBe(0);
    expect(placeOf(balls, place).determinant()).toBe(0);
    batch.hide(place);
    expect(placeOf(bodies, place).determinant()).toBe(0);
    batch.dispose();
  });

  it('won’t draw a part one of whose pieces has a shape of its own, unless that piece is hidden', () => {
    const layer = new THREE.Group();
    const [a, b] = [toy(0), toy(10)];
    const batch = new KindBatch(layer, piecesOf(a.root) ?? []);
    const [first, second] = [batch.take(), batch.take()];
    expect(batch.show(first, piecesOf(a.root) ?? [])).toBe(true);
    // The second part's ball is redrawn bigger, as a knob's inside is redrawn when it turns.
    b.ball.geometry.dispose();
    b.ball.geometry = new THREE.SphereGeometry(0.8);
    expect(batch.show(second, piecesOf(b.root) ?? [])).toBe(false);
    const [bodies, balls] = copiesIn(layer);
    expect(placeOf(bodies, second).determinant()).toBe(0);
    expect(placeOf(balls, second).determinant()).toBe(0);
    // Hidden, its shape doesn't matter: nothing of it is drawn.
    b.stalk.visible = false;
    expect(batch.show(second, piecesOf(b.root) ?? [])).toBe(true);
    expect(placeOf(bodies, second).equals(b.body.matrixWorld)).toBe(true);
    expect(placeOf(balls, second).determinant()).toBe(0);
    // The first part is untouched by any of it.
    expect(placeOf(bodies, first).equals(a.body.matrixWorld)).toBe(true);
    batch.dispose();
  });

  it('can draw knobs turned different ways together, as they stand on the board: their insides, closed up, aren’t drawn', () => {
    const layer = new THREE.Group();
    const knob = KIND3D.knob;
    if (!knob) throw new Error('no knob');
    const [one, other] = [knob.build({}), knob.build({})] as [KnobModel, KnobModel];
    one.setTurn(0.1);
    other.setTurn(0.9);
    for (const model of [one, other]) model.root.updateMatrixWorld(true);
    const batch = new KindBatch(layer, piecesOf(one.root) ?? []);
    expect(batch.show(batch.take(), piecesOf(one.root) ?? [])).toBe(true);
    expect(batch.show(batch.take(), piecesOf(other.root) ?? [])).toBe(true);
    // With the tints on, as when a knob is taken apart to look at, the two differ in shape, and can't be.
    other.setTinted(true);
    expect(batch.show(1, piecesOf(other.root) ?? [])).toBe(false);
    batch.dispose();
    one.dispose();
    other.dispose();
  });

  it('follow a piece that has moved, when shown again', () => {
    const layer = new THREE.Group();
    const a = toy(0);
    const pieces = piecesOf(a.root) ?? [];
    const batch = new KindBatch(layer, pieces);
    const place = batch.take();
    batch.show(place, pieces);
    a.stalk.position.y = 5;
    a.root.updateMatrixWorld(true);
    batch.show(place, pieces);
    expect(new THREE.Vector3().setFromMatrixPosition(placeOf(copiesIn(layer)[1], place)).y).toBe(5);
    batch.dispose();
  });

  it('give a place back to the next part to come, and make room for more than they started with', () => {
    const layer = new THREE.Group();
    const a = toy(0);
    const pieces = piecesOf(a.root) ?? [];
    const batch = new KindBatch(layer, pieces);
    const places = Array.from({ length: 5 }, () => batch.take());
    batch.show(places[2], pieces);
    batch.give(places[2]);
    expect(batch.parts).toBe(4);
    expect(placeOf(copiesIn(layer)[0], places[2]).determinant()).toBe(0);
    expect(batch.take()).toBe(places[2]);
    // More parts than it had room for: every one already shown stays where it was.
    batch.show(places[0], pieces);
    for (let i = 0; i < 40; i++) batch.show(batch.take(), pieces);
    expect(batch.parts).toBe(45);
    expect(copiesIn(layer)).toHaveLength(2);
    expect(copiesIn(layer)[0].count).toBe(45);
    expect(placeOf(copiesIn(layer)[0], places[0]).equals(a.body.matrixWorld)).toBe(true);
    batch.dispose();
  });
});
