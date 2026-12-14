import * as THREE from 'three';
import { GLOW } from '../three/board/BoardScene';
import type { Glass } from './window';

/** The room's grid, mm between lines. */
const GRID = 10;

/** Lines on the faces of a box behind the glass, as one set of segments. */
function gridOn(width: number, height: number, depth: number): THREE.BufferGeometry {
  const points: number[] = [];
  const line = (a: readonly number[], b: readonly number[]) => points.push(...a, ...b);
  const [x0, x1, y0, y1, z0] = [-width / 2, width / 2, -height / 2, height / 2, -depth];
  // Rings round the room, one every GRID deep: they're what shows how far back something is.
  for (let z = 0; z >= z0 - 1e-6; z -= GRID) {
    line([x0, y0, z], [x1, y0, z]);
    line([x0, y1, z], [x1, y1, z]);
    line([x0, y0, z], [x0, y1, z]);
    line([x1, y0, z], [x1, y1, z]);
  }
  // Lines running back: along the floor and ceiling across, and up the walls.
  for (let x = Math.ceil(x0 / GRID) * GRID; x <= x1 + 1e-6; x += GRID) {
    line([x, y0, 0], [x, y0, z0]);
    line([x, y1, 0], [x, y1, z0]);
    line([x, y0, z0], [x, y1, z0]);
  }
  for (let y = Math.ceil(y0 / GRID) * GRID; y <= y1 + 1e-6; y += GRID) {
    line([x0, y, 0], [x0, y, z0]);
    line([x1, y, 0], [x1, y, z0]);
    line([x0, y, z0], [x1, y, z0]);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
}

/**
 * A room behind the glass, the glass's size and `depth` deep, drawn as a faint grid in Bench's glow, with a floor that
 * takes shadows. Its lines running back are what make the depth readable: they shift against each other as the head
 * moves.
 */
export class Room {
  readonly group = new THREE.Group();
  private readonly lines: THREE.LineSegments;
  private readonly floor: THREE.Mesh;

  constructor(glass: Glass, depth: number) {
    this.lines = new THREE.LineSegments(gridOn(glass.width, glass.height, depth), new THREE.LineBasicMaterial({ color: GLOW, transparent: true, opacity: 0.22 }));
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45, depthWrite: false }));
    this.floor.receiveShadow = true;
    this.group.add(this.lines, this.floor);
    this.fit(glass, depth);
  }

  /** Sizes the room to the glass. */
  fit(glass: Glass, depth: number): void {
    this.lines.geometry.dispose();
    this.lines.geometry = gridOn(glass.width, glass.height, depth);
    this.floor.scale.set(glass.width, 1, depth);
    this.floor.position.set(0, -glass.height / 2 + 0.05, -depth / 2);
  }

  dispose(): void {
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
    this.floor.geometry.dispose();
    (this.floor.material as THREE.Material).dispose();
  }
}

/** Lines across a floor `size` mm square round the fold, one every GRID. */
function floorGrid(size: number): THREE.BufferGeometry {
  const points: number[] = [];
  const half = Math.ceil(size / 2 / GRID) * GRID;
  for (let at = -half; at <= half + 1e-6; at += GRID) points.push(at, 0, -half, at, 0, half, -half, 0, at, half, 0, at);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
}

/**
 * The desk, for a phone half-folded on one (fold.ts): a dark floor with a faint grid, on the lower screen as it lies
 * and carried on beyond the fold, where it fades into the dark (the scene's fog). No walls: open space reads as more
 * real than a box. The floor isn't black, so the parts' shadows show on it: they're what sets a thing down on a
 * surface.
 */
export class DeskRoom {
  readonly group = new THREE.Group();
  private readonly lines: THREE.LineSegments;
  private readonly floor: THREE.Mesh;

  constructor() {
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: GLOW, transparent: true, opacity: 0.16 }));
    this.lines.position.y = 0.1;
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1a1e24', roughness: 0.9 }));
    this.floor.receiveShadow = true;
    this.group.add(this.floor, this.lines);
  }

  /** Sizes the floor: `size` mm square, round the fold. */
  fit(size: number): void {
    this.lines.geometry.dispose();
    this.lines.geometry = floorGrid(size);
    this.floor.scale.set(size, 1, size);
  }
}
