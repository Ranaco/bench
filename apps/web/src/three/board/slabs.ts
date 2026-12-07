/**
 * The circuit boards in 3D: each a slab as thick as the real board (layout/boards.ts boardThickness), its top painted
 * as the 2D board draws it (holes, strips, rails, tracks), its sides the board's own colour. In the board's units, as
 * everything in the scene is: a millimetre is UNITS_PER_MM of them.
 */
import * as THREE from 'three';
import { breadboardHoles, PITCH, railColumns, railY, RAILS, ROWS, rowY, columnX } from '../../layout/breadboard';
import { boardThickness, breadboardShape, stripsAlongRows } from '../../layout/boards';
import type { CircuitBoardDoc } from '../../layout/doc';
import { metalFor } from './boardMetal';
import { UNITS_PER_MM } from './scale';

/** Each kind's colours: the same stand-ins as the 2D drawing's (styles.css). */
const COLOURS = {
  breadboard: { body: '#e9e8e3', channel: '#d4d3cd', hole: '#3b3b3e' },
  board: { body: '#9c7446', copper: '#c98b5a', hole: '#1b140d', solder: '#d4d7dc' },
  pcb: { body: '#15532f', track: '#5fb36e', edge: '#2c7a4b' },
  chassis: { body: '#2b3440', hole: '#151a21' },
} as const;

/** How far apart a chassis plate's fixing holes are, mm (as layout/BoardViews.tsx draws them). */
const CHASSIS_PITCH = 10;

/** The name of a slab's metal, and what it wears until a lens that shows it dresses it: nothing to be seen. */
const METAL = 'metal';
const UNSEEN = new THREE.MeshBasicMaterial({ visible: false });

/** The top's picture: as many pixels to a millimetre as fit a texture this big along its longer side. */
const MOST_PIXELS = 4096;
const PIXELS_PER_MM = 10;

/** Paints a board's top, as seen from above, onto a canvas (its x and y the board's). */
function paintTop(doc: CircuitBoardDoc): HTMLCanvasElement {
  const k = Math.min(PIXELS_PER_MM, MOST_PIXELS / Math.max(doc.width, doc.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(doc.width * k));
  canvas.height = Math.max(1, Math.round(doc.height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(k, k);
  if (doc.kind === 'breadboard') paintBreadboard(ctx, doc, k);
  else if (doc.kind === 'pcb') paintPcb(ctx, doc);
  else if (doc.kind === 'chassis') paintChassis(ctx, doc);
  else paintHoleBoard(ctx, doc);
  return canvas;
}

/**
 * Writes on a board's top, `size` mm tall, centred on (x, y) mm: drawn at the canvas's own pixels (`k` to a mm), so
 * small print stays sharp rather than being a tiny font scaled up.
 */
function print(ctx: CanvasRenderingContext2D, k: number, text: string, x: number, y: number, size: number, colour: string, weight = 400): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 / k, 1 / k);
  ctx.fillStyle = colour;
  ctx.font = `${String(weight)} ${String(size * k)}px Geist, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** A chassis plate: its colour, and its rows of fixing holes. */
function paintChassis(ctx: CanvasRenderingContext2D, doc: CircuitBoardDoc): void {
  ctx.fillStyle = COLOURS.chassis.body;
  ctx.fillRect(0, 0, doc.width, doc.height);
  ctx.fillStyle = COLOURS.chassis.hole;
  for (let x = CHASSIS_PITCH / 2; x < doc.width - 2; x += CHASSIS_PITCH) {
    for (let y = CHASSIS_PITCH / 2; y < doc.height - 2; y += CHASSIS_PITCH) {
      ctx.beginPath();
      ctx.arc(x, y, 1.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

/** Where the numbers are printed along a breadboard: every fifth column, and the first (as on the 2D board). */
const numbered = (columns: number) => Array.from({ length: columns }, (_, i) => i + 1).filter((column) => column === 1 || column % 5 === 0);

function paintBreadboard(ctx: CanvasRenderingContext2D, doc: CircuitBoardDoc, k: number): void {
  const shape = breadboardShape(doc);
  const across = doc.width >= doc.height;
  const long = across ? doc.width : doc.height;
  const short = across ? doc.height : doc.width;
  ctx.fillStyle = COLOURS.breadboard.body;
  ctx.fillRect(0, 0, doc.width, doc.height);
  // Standing, it's the board turned a quarter clockwise (as the 2D drawing turns it).
  if (!across) {
    ctx.translate(doc.width, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.fillStyle = COLOURS.breadboard.channel;
  ctx.fillRect(0.8, short / 2 - 1.1, long - 1.6, 2.2);
  if (shape.rails) {
    const rails = railColumns(shape);
    const ends = [columnX(shape, rails[rails.length - 1]) - 2, columnX(shape, rails[0]) + 2];
    ctx.lineWidth = 0.35;
    for (const rail of RAILS) {
      ctx.strokeStyle = rail.endsWith('+') ? '#d63a2f' : '#26262a';
      const y = railY(shape, rail) + (rail.endsWith('+') ? -1.6 : 1.6);
      ctx.beginPath();
      ctx.moveTo(ends[0], y);
      ctx.lineTo(ends[1], y);
      ctx.stroke();
    }
  }
  ctx.fillStyle = COLOURS.breadboard.hole;
  for (const hole of breadboardHoles(shape)) ctx.fillRect(hole.x - 0.5, hole.y - 0.5, 1, 1);
  // Its legend, printed as BusBoard's is (and as the 2D board draws it): the columns' numbers along both sides, the
  // rows' letters at both ends, + and − by the rails, and its name in the channel.
  // A shade darker and a touch bigger than the 2D drawing's: lit from above in 3D, pale print washes out.
  const legend = '#3e3e42';
  for (const column of numbered(shape.columns)) {
    print(ctx, k, String(column), columnX(shape, column), rowY(shape, 'a') - 2.1, 1.7, legend, 600);
    print(ctx, k, String(column), columnX(shape, column), rowY(shape, 'j') + 2.1, 1.7, legend, 600);
  }
  for (const row of ROWS) {
    print(ctx, k, row.toUpperCase(), columnX(shape, 1) + 2.4, rowY(shape, row), 1.7, legend, 600);
    print(ctx, k, row.toUpperCase(), columnX(shape, shape.columns) - 2.4, rowY(shape, row), 1.7, legend, 600);
  }
  if (shape.rails) {
    const end = columnX(shape, railColumns(shape)[0]) + 2 + 1.6;
    for (const rail of RAILS) print(ctx, k, rail.endsWith('+') ? '+' : '−', end, railY(shape, rail), 2.4, rail.endsWith('+') ? '#d63a2f' : '#26262a', 600);
  }
  print(ctx, k, doc.label, 4, short / 2, 1.7, '#8e8e93');
}

function paintHoleBoard(ctx: CanvasRenderingContext2D, doc: CircuitBoardDoc): void {
  ctx.fillStyle = COLOURS.board.body;
  ctx.fillRect(0, 0, doc.width, doc.height);
  const columns = Math.round(doc.width / PITCH);
  const rows = Math.round(doc.height / PITCH);
  const cuts = new Set(doc.cuts ?? []);
  ctx.fillStyle = COLOURS.board.copper;
  if (doc.kind === 'stripboard') {
    // Its strips along its long side, in pieces between the cuts.
    const alongRows = stripsAlongRows(doc);
    const lines = alongRows ? rows : columns;
    const along = alongRows ? columns : rows;
    for (let line = 1; line <= lines; line++) {
      let from = 1;
      for (let at = 1; at <= along + 1; at++) {
        const id = alongRows ? `${String(line)}:${String(at)}` : `${String(at)}:${String(line)}`;
        if (at <= along && !cuts.has(id)) continue;
        if (at > from) {
          const start = (from - 1) * PITCH + 0.3;
          const length = (at - from) * PITCH - 0.6;
          if (alongRows) ctx.fillRect(start, (line - 1) * PITCH + 0.3, length, PITCH - 0.6);
          else ctx.fillRect((line - 1) * PITCH + 0.3, start, PITCH - 0.6, length);
        }
        from = at + 1;
      }
    }
  }
  for (let row = 1; row <= rows; row++) {
    for (let column = 1; column <= columns; column++) {
      const x = (column - 0.5) * PITCH;
      const y = (row - 0.5) * PITCH;
      if (doc.kind === 'perfboard') {
        ctx.fillStyle = COLOURS.board.copper;
        ctx.beginPath();
        ctx.arc(x, y, 0.9, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.fillStyle = COLOURS.board.hole;
      ctx.beginPath();
      ctx.arc(x, y, 0.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  // Its solder, seen through it as its copper is: a blob on each soldered hole, a bar for each bridge.
  ctx.fillStyle = COLOURS.board.solder;
  const at = (id: string) => {
    const [row, column] = id.split(':').map(Number);
    return { x: (column - 0.5) * PITCH, y: (row - 0.5) * PITCH };
  };
  for (const bridge of doc.bridges ?? []) {
    const [p, q] = bridge.split('|').map(at);
    const half = 0.85;
    ctx.beginPath();
    ctx.roundRect(Math.min(p.x, q.x) - half, Math.min(p.y, q.y) - half, Math.abs(p.x - q.x) + 2 * half, Math.abs(p.y - q.y) + 2 * half, half);
    ctx.fill();
  }
  for (const id of doc.joints ?? []) {
    const { x, y } = at(id);
    ctx.beginPath();
    ctx.arc(x, y, 0.95, 0, 2 * Math.PI);
    ctx.fill();
  }
}

function paintPcb(ctx: CanvasRenderingContext2D, doc: CircuitBoardDoc): void {
  ctx.fillStyle = COLOURS.pcb.body;
  ctx.fillRect(0, 0, doc.width, doc.height);
  ctx.strokeStyle = COLOURS.pcb.edge;
  ctx.lineWidth = 0.3;
  ctx.strokeRect(0.15, 0.15, doc.width - 0.3, doc.height - 0.3);
  ctx.strokeStyle = COLOURS.pcb.track;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const track of doc.tracks ?? []) {
    ctx.lineWidth = track.width;
    ctx.beginPath();
    track.points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x - doc.x, p.y - doc.y);
      else ctx.lineTo(p.x - doc.x, p.y - doc.y);
    });
    ctx.stroke();
  }
}

/** A board's slab: in the scene's units, standing on the table where the board is drawn. */
export function slabFor(doc: CircuitBoardDoc): THREE.Mesh {
  const thick = boardThickness(doc);
  const geometry = new THREE.BoxGeometry(doc.width * UNITS_PER_MM, thick * UNITS_PER_MM, doc.height * UNITS_PER_MM);
  const texture = new THREE.CanvasTexture(paintTop(doc));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const body = doc.kind === 'breadboard' ? COLOURS.breadboard.body : doc.kind === 'pcb' ? COLOURS.pcb.body : doc.kind === 'chassis' ? COLOURS.chassis.body : COLOURS.board.body;
  const side = new THREE.MeshStandardMaterial({ color: body, roughness: 0.8 });
  const top = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8 });
  // The box's faces: +x, −x, +y (its top), −y, +z, −z.
  const own = [side, side, top, side, side, side];
  const mesh = new THREE.Mesh(geometry, own);
  // Its own finish, kept: a lens (heat, x-ray) dresses it in one of its own for a while.
  mesh.userData.own = own;
  // The metal inside it, joining its holes: seen only through x-ray (BoardScene.dressSlab).
  const inside = metalFor(doc);
  if (inside) {
    const metal = new THREE.Mesh(inside, UNSEEN);
    metal.name = METAL;
    metal.visible = false;
    // Copper lying flat (a strip seen from above is all face), or a breadboard's clips standing up in it.
    metal.userData.flat = doc.kind !== 'breadboard';
    mesh.add(metal);
  }
  placeSlab(mesh, doc);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = `slab-${doc.id}`;
  return mesh;
}

/** Puts a board's slab where the board is: standing on the table, or held as high above it as the board's raised. */
export function placeSlab(mesh: THREE.Mesh, doc: CircuitBoardDoc): void {
  mesh.position.set((doc.x + doc.width / 2) * UNITS_PER_MM, ((doc.raised ?? 0) + boardThickness(doc) / 2) * UNITS_PER_MM, (doc.y + doc.height / 2) * UNITS_PER_MM);
}

/** Whether two versions of a board look the same from above (only where it is, or how high, may differ). */
export function samePainting(a: CircuitBoardDoc, b: CircuitBoardDoc): boolean {
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  return a.kind === b.kind && a.label === b.label && a.width === b.width && a.height === b.height && a.strips === b.strips && same(a.cuts, b.cuts) && same(a.joints, b.joints) && same(a.bridges, b.bridges) && same(a.tracks?.map((t) => t.points.map((p) => [p.x - a.x, p.y - a.y]).concat([[t.width, 0]])), b.tracks?.map((t) => t.points.map((p) => [p.x - b.x, p.y - b.y]).concat([[t.width, 0]])));
}

/** A slab's own finish (whatever a lens has it wearing now). */
export function ownFinish(mesh: THREE.Mesh): THREE.Material[] {
  const own: unknown = mesh.userData.own;
  return Array.isArray(own) ? own.filter((one): one is THREE.Material => one instanceof THREE.Material) : [];
}

/** The metal inside a slab (boardMetal.ts), if it has any. */
export function metalOf(mesh: THREE.Mesh): THREE.Mesh | undefined {
  const metal = mesh.getObjectByName(METAL);
  return metal instanceof THREE.Mesh ? metal : undefined;
}

/** Whether a slab's metal is copper lying flat (a stripboard's, a perfboard's, a PCB's), not clips standing up. */
export const lyingFlat = (metal: THREE.Mesh) => metal.userData.flat === true;

/** Lets go of a slab's geometry, its own materials and painting (not a lens's, which others wear too). */
export function disposeSlab(mesh: THREE.Mesh): void {
  mesh.geometry.dispose();
  metalOf(mesh)?.geometry.dispose();
  for (const material of ownFinish(mesh)) {
    if (material instanceof THREE.MeshStandardMaterial) material.map?.dispose();
    material.dispose();
  }
}
