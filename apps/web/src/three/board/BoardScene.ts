import * as THREE from 'three';
import type { PlacedPart } from '../../builder/board';
import { CATALOG, rotate } from '../../builder/catalog';
import { cameraFrame, FOV, type Pose, type Size } from '../../builder/homography';
import type { Picked } from '../../builder/tilt';
import type { BoardSnapshot } from '../../sim';
import type { Model3d } from '../core/model';
import { reducedMotion } from '../stage/tween';
import { STUDIO_SUN, studioEnvironment } from '../stage/studio';
import type { Kind3d } from './kind3d';
import { pinsInWorld, place, poseOf, setPose, stemSegments, stemsOf, type Pose3d, type Stem } from './place';
import { KIND3D, NO_MODEL_NEEDED } from './registry';
import { UNITS_PER_MM } from './scale';

/** The arc-reactor blue every glow in the 3D view is drawn in. */
export const GLOW = '#64d2ff';
/** A lead's colour, for the stems. */
const STEM = '#b8bcc2';
/** How long the parts take to rise out of the table when the board first tilts, ms. */
const RISE_MS = 900;
/** Above the tallest part, in drawing units: where the rising scan line stops. */
const RISE_TOP = 240;
/** How strongly a selected part's model glows: enough to pick it out, not so much that its detail goes. */
const SELECTED_GLOW = 0.14;
/** …and one under the pointer: a hint of what a press would take hold of. */
const HOVER_GLOW = 0.07;
/** How far a held part's model lifts off the table, drawing units: pulled up out of the board, its legs showing. */
const LIFT = 18;
/** How quickly a model glides to where its part now is, ms: about two thirds of the way in this long. */
const GLIDE_MS = 45;
/** The smallest a working piece is to point at, in screen pixels from its middle: a motor's shaft is 1.5 mm across. */
const ACTUATOR_REACH = 10;
/** The camera's distance at which the raise handle is drawn its own size: about 30 pixels tall at 100%. */
const HANDLE_AT = 1400;
/** The "no model yet" label's size on the table, drawing units. */
const LABEL = { width: 120, height: 15 };

/** One part standing on the table: its model, or the marker saying it has none yet. */
interface Entry {
  part: PlacedPart;
  /** What it was built from: rebuilt when this changes (another size, another kind of motor). */
  readonly build: string;
  readonly group: THREE.Group;
  readonly kind: Kind3d | undefined;
  readonly model: Model3d | undefined;
  stems: readonly Stem[];
  readonly glow: readonly THREE.MeshStandardMaterial[];
  /** Where its model is drawn now, and where it's gliding to (the same object once it's there). */
  shown: Pose3d;
  target: Pose3d;
  /** The top of its model above its group's origin, drawing units: where the raise handle stands. */
  readonly top: number;
}

/** How the parts are being handled: picked out, pointed at, held up while dragged. */
export interface Handling {
  readonly selected: ReadonlySet<string>;
  readonly hovered: string | undefined;
  readonly held: ReadonlySet<string>;
  /** The part with the handle above it that raises and lowers it: the one selected. */
  readonly lifter: string | undefined;
}

const buildOf = (part: PlacedPart, kind: Kind3d | undefined) => (kind ? kind.key(part.props) : 'none');
const samePlace = (a: PlacedPart, b: PlacedPart) => a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.raised === b.raised;
/** How far above the table a part is held, drawing units. */
const raisedBy = (part: PlacedPart) => (part.raised ?? 0) * UNITS_PER_MM;
const samePose = (a: Pose3d, b: Pose3d) => a.x === b.x && a.y === b.y && a.angle === b.angle && a.lift === b.lift;
/** An angle brought within half a turn of zero, so a model turns the short way. */
const wrap = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/**
 * The 3D parts over the tilted board (docs/3d.md): a see-through WebGL canvas the size of the board's, drawn only
 * when something changes. It holds no camera of its own: `setView` takes the pose the board is tilted by, so the two
 * always agree. No React here: the layer is told what changed and redraws.
 */
export class BoardScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 10000);
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly entries = new Map<string, Entry>();
  private readonly owner = new Map<THREE.Object3D, Entry>();
  private readonly stems: THREE.LineSegments;
  private readonly lit: THREE.LineSegments;
  private readonly markerLabel: THREE.CanvasTexture;
  /** The table: nothing below it is drawn (the ends of leads that go into it). */
  private readonly table = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  /** The scan line the parts rise through as the board first tilts. */
  private readonly rise = new THREE.Plane(new THREE.Vector3(0, -1, 0), RISE_TOP);
  private size: Size = { width: 1, height: 1 };
  private selected: ReadonlySet<string> = new Set();
  private readings: BoardSnapshot | undefined;
  private rising = 0;
  private gliding = 0;
  private drawn = 0;
  private readonly handle = raiseHandle();
  private handleFor: string | undefined;
  private handleScale = 1;

  /** `redraw` asks for a frame: models gliding into place ask for one each step. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly redraw: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.clippingPlanes = [this.table];
    this.environment = studioEnvironment(this.renderer);
    this.scene.environment = this.environment.texture;
    const sun = new THREE.DirectionalLight('#ffffff', STUDIO_SUN.intensity);
    sun.position.set(...STUDIO_SUN.position);
    this.scene.add(sun);

    this.stems = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: STEM, transparent: true, opacity: 0.85 }));
    this.lit = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: GLOW }));
    this.scene.add(this.stems, this.lit);
    this.markerLabel = labelTexture('No 3D model yet');
    this.scene.add(this.handle.group);
  }

  /** The pose the board is tilted by, and the canvas's size on the page. */
  setView(pose: Pose, size: Size): void {
    if (size.width !== this.size.width || size.height !== this.size.height) {
      this.size = size;
      this.renderer.setSize(Math.max(size.width, 1), Math.max(size.height, 1), false);
    }
    const { eye, up } = cameraFrame(pose);
    const camera = this.camera;
    camera.aspect = Math.max(size.width, 1) / Math.max(size.height, 1);
    camera.near = Math.max(1, pose.distance * 0.02);
    camera.far = pose.distance * 4 + 4000;
    camera.position.set(...eye);
    camera.up.set(...up);
    camera.lookAt(pose.cx, 0, pose.cy);
    camera.updateProjectionMatrix();
    // The handle keeps about the same size on screen however far away the camera is.
    this.handleScale = Math.min(3, Math.max(0.4, pose.distance / HANDLE_AT));
    this.placeHandle();
  }

  /**
   * The parts on the board, as it's drawn (with a dragged part where it would land): models are built for new parts,
   * rebuilt for ones whose shape changed and dropped for removed ones. One that moved or turned glides there.
   */
  setParts(parts: readonly PlacedPart[], handling: Handling): void {
    const seen = new Set<string>();
    for (const part of parts) {
      if (NO_MODEL_NEEDED.has(part.kind)) continue;
      seen.add(part.id);
      const kind = KIND3D[part.kind];
      const before = this.entries.get(part.id);
      // A model moves with its part; a marker, flat on the table, is simply drawn again.
      if (before?.build === buildOf(part, kind) && (before.model || samePlace(before.part, part))) {
        if (before.part !== part) this.follow(before, part);
        continue;
      }
      if (before) this.drop(before);
      this.entries.set(part.id, this.stand(part, kind));
    }
    for (const entry of [...this.entries.values()]) if (!seen.has(entry.part.id)) this.drop(entry);

    this.selected = handling.selected;
    for (const entry of this.entries.values()) {
      const id = entry.part.id;
      for (const material of entry.glow) material.emissiveIntensity = handling.selected.has(id) ? SELECTED_GLOW : handling.hovered === id ? HOVER_GLOW : 0;
      if (!entry.model) continue;
      const target = { ...poseOf(entry.part), lift: raisedBy(entry.part) + (handling.held.has(id) ? LIFT : 0) };
      if (!samePose(target, entry.target)) entry.target = target;
    }
    this.handleFor = handling.lifter;
    this.glide();
    this.restem();
    this.placeHandle();
  }

  /** Stands the raise handle just above its part's model, or hides it. */
  private placeHandle(): void {
    const entry = this.handleFor === undefined ? undefined : this.entries.get(this.handleFor);
    const group = this.handle.group;
    group.visible = entry !== undefined;
    if (!entry) return;
    const base = entry.top + (entry.model ? entry.shown.lift : entry.group.position.y);
    group.position.set(entry.model ? entry.shown.x : entry.part.x, base + 8 * this.handleScale, entry.model ? entry.shown.y : entry.part.y);
    group.scale.setScalar(this.handleScale);
    group.updateMatrixWorld(true);
  }

  /** The live circuit moved on: models follow it (a motor's shaft turns). True if anything you can see changed. */
  live(snapshot: BoardSnapshot): boolean {
    this.readings = snapshot;
    let changed = false;
    for (const entry of this.entries.values()) {
      if (entry.model && entry.kind?.update?.(entry.model, entry.part, snapshot.parts[entry.part.id])) changed = true;
    }
    return changed;
  }

  /**
   * Which part is under a point on the page, if a model is, and how high up the pointer meets it. A working piece too
   * small to point at easily (a motor's shaft) counts from a few pixels round it.
   */
  readonly pick = (clientX: number, clientY: number): Picked | undefined => {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return undefined;
    const pointer = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    // The raise handle is drawn over everything, so it's found first.
    if (this.handle.group.visible && this.handleFor !== undefined) {
      const grip = ray.intersectObject(this.handle.grip, false).at(0);
      if (grip) return { part: this.handleFor, actuator: false, handle: 'lift', height: grip.point.y };
    }
    const meshes = [...this.entries.values()].flatMap((entry) => entry.model?.pickables ?? []);
    // Below the table nothing is drawn (the ends of leads that go into it).
    const hit = ray.intersectObjects(meshes, false).find((h) => h.point.y >= -1e-3 && this.owner.get(h.object)?.model);
    const entry = hit && this.owner.get(hit.object);
    const near = this.workingPieceNear({ x: clientX - rect.left, y: clientY - rect.top });
    if (near && (!entry || entry === near.entry)) return { part: near.entry.part.id, actuator: true, piece: near.piece, height: near.height };
    if (!hit || !entry?.model) return undefined;
    const piece = entry.model.pieceOf(hit.object);
    return { part: entry.part.id, actuator: piece !== undefined && (entry.kind?.actuators?.has(piece) ?? false), piece, height: Math.max(hit.point.y, 0) };
  };

  /** The small working piece whose middle is nearest a point of the canvas, if one is within reach of it there. */
  private workingPieceNear(at: { x: number; y: number }): { entry: Entry; piece: string; height: number } | undefined {
    let best: { entry: Entry; piece: string; height: number; distance: number } | undefined;
    const box = new THREE.Box3();
    const sphere = new THREE.Sphere();
    for (const entry of this.entries.values()) {
      const { model, kind } = entry;
      if (!model || !kind?.actuators) continue;
      for (const mesh of model.pickables) {
        const piece = model.pieceOf(mesh);
        if (piece === undefined || !kind.actuators.has(piece)) continue;
        box.setFromObject(mesh).getBoundingSphere(sphere);
        const middle = this.onCanvas(sphere.center);
        if (!middle) continue;
        // Its size on screen: a piece already easy to point at is pointed at directly, not from round it.
        const edge = this.onCanvas(sphere.center.clone().addScaledVector(this.camera.up, sphere.radius));
        const radius = edge ? Math.hypot(edge.x - middle.x, edge.y - middle.y) : 0;
        if (radius >= ACTUATOR_REACH) continue;
        const distance = Math.hypot(at.x - middle.x, at.y - middle.y);
        if (distance <= ACTUATOR_REACH && (!best || distance < best.distance)) best = { entry, piece, height: Math.max(sphere.center.y, 0), distance };
      }
    }
    return best;
  }

  /** Where a world point is drawn, in pixels from the canvas's corner; undefined behind the camera. */
  private onCanvas(point: THREE.Vector3): { x: number; y: number } | undefined {
    const ndc = point.clone().project(this.camera);
    if (ndc.z > 1) return undefined;
    return { x: ((ndc.x + 1) / 2) * this.size.width, y: ((1 - ndc.y) / 2) * this.size.height };
  }

  /** Draws a frame. */
  render(): void {
    this.renderer.render(this.scene, this.camera);
    this.drawn += 1;
  }

  /** How many frames it has drawn: for checks. */
  frames(): number {
    return this.drawn;
  }

  /** The parts rise out of the table through a scan line; `draw` is called each frame. A cut with "reduce motion". */
  materialise(draw: () => void): void {
    cancelAnimationFrame(this.rising);
    if (reducedMotion()) {
      draw();
      return;
    }
    this.renderer.clippingPlanes = [this.table, this.rise];
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / RISE_MS);
      this.rise.constant = RISE_TOP * (1 - (1 - t) ** 2);
      if (t === 1) this.renderer.clippingPlanes = [this.table];
      draw();
      if (t < 1) this.rising = requestAnimationFrame(step);
    };
    this.rise.constant = 0;
    draw();
    this.rising = requestAnimationFrame(step);
  }

  dispose(): void {
    cancelAnimationFrame(this.rising);
    cancelAnimationFrame(this.gliding);
    this.handle.dispose();
    for (const entry of [...this.entries.values()]) this.drop(entry);
    this.stems.geometry.dispose();
    (this.stems.material as THREE.Material).dispose();
    this.lit.geometry.dispose();
    (this.lit.material as THREE.Material).dispose();
    this.markerLabel.dispose();
    this.environment.dispose();
    this.renderer.dispose();
  }

  private stand(part: PlacedPart, kind: Kind3d | undefined): Entry {
    const model = kind?.build(part.props);
    if (!kind || !model) return this.marker(part, kind);
    const placement = place(part, kind, model);
    kind.update?.(model, part, this.readings?.parts[part.id]);
    this.scene.add(placement.group);
    const glow = [...new Set(model.pickables.flatMap((mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material])))].filter(
      (material): material is THREE.MeshStandardMaterial => material instanceof THREE.MeshStandardMaterial,
    );
    for (const material of glow) {
      material.emissive.set(GLOW);
      material.emissiveIntensity = 0;
    }
    const top = new THREE.Box3().setFromObject(placement.group).max.y;
    const pose = { ...poseOf(part), lift: raisedBy(part) };
    const entry: Entry = { part, build: buildOf(part, kind), group: placement.group, kind, model, stems: [], glow, shown: pose, target: pose, top };
    this.setShown(entry, pose);
    for (const mesh of model.pickables) this.owner.set(mesh, entry);
    return entry;
  }

  /** The same model, for a part that moved, turned, or changed in a way that doesn't change its shape (a knob turned). */
  private follow(entry: Entry, part: PlacedPart): void {
    entry.part = part;
    if (!entry.model) return;
    entry.kind?.update?.(entry.model, part, this.readings?.parts[part.id]);
    // Its pins' places on the board may have moved: the stems' ends go with them at once.
    this.setShown(entry, entry.shown);
  }

  /** Draws a model at a pose, its stems from where its pins now are. */
  private setShown(entry: Entry, pose: Pose3d): void {
    entry.shown = pose;
    if (!entry.model || !entry.kind) return;
    setPose(entry.group, pose);
    entry.stems = stemsOf(entry.part, { pins: pinsInWorld(entry.part, entry.kind, entry.model) });
  }

  /** Moves every model that isn't where it's going a step closer each frame, until all are there. A cut with "reduce motion". */
  private glide(): void {
    if (reducedMotion()) {
      for (const entry of this.entries.values()) if (entry.shown !== entry.target) this.setShown(entry, entry.target);
      return;
    }
    if (this.gliding) return;
    let last = performance.now();
    const step = (now: number) => {
      const k = 1 - Math.exp(-Math.min(now - last, 64) / GLIDE_MS);
      last = now;
      let moving = false;
      for (const entry of this.entries.values()) {
        const { shown, target } = entry;
        if (shown === target) continue;
        const next = {
          x: shown.x + (target.x - shown.x) * k,
          y: shown.y + (target.y - shown.y) * k,
          angle: shown.angle + wrap(target.angle - shown.angle) * k,
          lift: shown.lift + (target.lift - shown.lift) * k,
        };
        const there = Math.hypot(target.x - next.x, target.y - next.y, target.lift - next.lift) < 0.05 && Math.abs(wrap(target.angle - next.angle)) < 1e-3;
        this.setShown(entry, there ? target : next);
        if (!there) moving = true;
      }
      this.restem();
      this.placeHandle();
      this.redraw();
      this.gliding = moving ? requestAnimationFrame(step) : 0;
    };
    this.gliding = requestAnimationFrame(step);
  }

  /** A thin outline round the part's symbol, and a label under it: its symbol is on the table, but it has no model. */
  private marker(part: PlacedPart, kind: Kind3d | undefined): Entry {
    const { x, y, width, height } = CATALOG[part.kind].box;
    const corners = [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ].map((corner) => rotate(corner, part.rotation));
    const group = new THREE.Group();
    group.name = part.id;
    group.position.set(part.x, raisedBy(part), part.y);
    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(corners.map((c) => new THREE.Vector3(c.x, 0.5, c.y))),
      new THREE.LineDashedMaterial({ color: GLOW, dashSize: 6, gapSize: 4, transparent: true, opacity: 0.6 }),
    );
    outline.computeLineDistances();
    const below = Math.max(...corners.map((c) => c.y));
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(LABEL.width, LABEL.height).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.markerLabel, transparent: true, depthWrite: false, toneMapped: false }),
    );
    label.position.set(0, 0.5, below + LABEL.height);
    group.add(outline, label);
    this.scene.add(group);
    const pose = poseOf(part);
    return { part, build: buildOf(part, kind), group, kind, model: undefined, stems: [], glow: [], shown: pose, target: pose, top: 0 };
  }

  private drop(entry: Entry): void {
    this.scene.remove(entry.group);
    if (entry.model) {
      for (const mesh of entry.model.pickables) this.owner.delete(mesh);
      entry.model.dispose();
    } else {
      entry.group.traverse((object) => {
        if (object instanceof THREE.Line || object instanceof THREE.Mesh) {
          (object.geometry as THREE.BufferGeometry).dispose();
          (object.material as THREE.Material).dispose();
        }
      });
    }
    this.entries.delete(entry.part.id);
  }

  /** The stems, as two sets of lines: a selected part's glow. */
  private restem(): void {
    const plain: number[] = [];
    const lit: number[] = [];
    for (const entry of this.entries.values()) {
      const into = this.selected.has(entry.part.id) ? lit : plain;
      for (const stem of entry.stems) into.push(...stemSegments(stem));
    }
    this.stems.geometry.setAttribute('position', new THREE.Float32BufferAttribute(plain, 3));
    this.lit.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lit, 3));
  }
}

/**
 * The handle that raises and lowers a selected part: a glowing up-and-down arrow, about 30 drawing units tall, its
 * foot at its origin. Drawn over everything (it's small, and should never be lost behind a model), and found by a
 * fatter, unseen cylinder round it, so it's easy to take hold of.
 */
function raiseHandle() {
  const material = new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
  const down = new THREE.ConeGeometry(4.5, 7, 24).rotateX(Math.PI).translate(0, 3.5, 0);
  const stem = new THREE.CylinderGeometry(1, 1, 16, 12).translate(0, 15, 0);
  const up = new THREE.ConeGeometry(4.5, 7, 24).translate(0, 26.5, 0);
  const fat = new THREE.CylinderGeometry(10, 10, 36, 12).translate(0, 15, 0);
  const group = new THREE.Group();
  group.visible = false;
  for (const geometry of [down, stem, up]) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 10;
    group.add(mesh);
  }
  const grip = new THREE.Mesh(fat, new THREE.MeshBasicMaterial({ visible: false }));
  group.add(grip);
  return {
    group,
    grip,
    dispose() {
      for (const geometry of [down, stem, up, fat]) geometry.dispose();
      material.dispose();
      (grip.material as THREE.Material).dispose();
    },
  };
}

/** A line of text, drawn once into a texture: the "no model yet" label. */
function labelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  if (g) {
    g.font = '600 64px "Geist Variable", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = GLOW;
    g.fillText(text.toUpperCase(), 512, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
