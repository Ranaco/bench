/**
 * Turns the reused STEP models listed in sources.json into the .glb "shells" Bench ships
 * (apps/web/src/three/shells/). Run by hand when a source or its rules change; the results are committed, so the
 * site's build never runs this.
 *
 *   node convert.js            every shell
 *   node convert.js battery-9v just that one
 *
 * For each shell: check the source file is the pinned one (sha256), turn it into triangles (occt-import-js), give
 * every triangle to one named piece (by which solid it's in, the colour of its face, and where the face is), turn it
 * y-up, move its origin, and write one mesh per piece. A shell may leave part of its file out (`leaveOut`, with
 * `leftOut` saying what and why): a piece that doesn't fit the part's datasheet is built by Bench instead, and the
 * credit says so. No colours or materials are written: Bench gives each piece one of its own
 * finishes. Sizes stay in millimetres, as every Bench model is built; the file's root is scaled to metres, so other
 * viewers show it the right size.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import occtimportjs from 'occt-import-js';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', 'apps', 'web', 'src', 'three', 'shells');
const { libraries, shells } = JSON.parse(readFileSync(join(HERE, 'sources.json'), 'utf8'));
const only = process.argv[2];

/** How close two colour channels must be to count as the same colour. */
const COLOUR_TOLERANCE = 0.01;
const sameColour = (a, b) => (a === null || b === null ? a === b : a.every((v, i) => Math.abs(v - b[i]) <= COLOUR_TOLERANCE));

/** How far outside a selector's box a face may reach and still count as inside it, mm. */
const BOX_TOLERANCE = 1e-3;

/** The box round a face's triangles, in the file's own frame. */
function boxOfFace(mesh, face) {
  const position = mesh.attributes.position.array;
  const index = mesh.index.array;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let t = face.first; t <= face.last; t++) {
    for (let corner = 0; corner < 3; corner++) {
      const v = index[t * 3 + corner] * 3;
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], position[v + axis]);
        max[axis] = Math.max(max[axis], position[v + axis]);
      }
    }
  }
  return { min, max };
}

/**
 * Whether a face (of solid `solid`, coloured `colour` or null, with `box` round it) is picked by a selector: by its
 * solid, by its colour, and by lying wholly inside a box given in the file's own frame (`inside`, millimetres), which
 * tells apart two pieces of one colour in one solid (an LED's two leads).
 */
function picks(selector, solid, colour, box) {
  if (selector.solid !== undefined && selector.solid !== solid) return false;
  if ('faceColour' in selector && !sameColour(selector.faceColour, colour)) return false;
  if (selector.inside) {
    const { min, max } = selector.inside;
    if (box.min.some((v, axis) => v < min[axis] - BOX_TOLERANCE) || box.max.some((v, axis) => v > max[axis] + BOX_TOLERANCE)) return false;
  }
  return true;
}

/** A point or a direction from the file's frame into Bench's: y up. */
const TURN = {
  y: (x, y, z) => [x, y, z],
  z: (x, y, z) => [x, z, -y],
};

const round = (n) => Math.round(n * 1000) / 1000;

/** What Bench did to a file, for its credit. */
const changesTo = (shell) =>
  `Turned into triangles, turned y-up, origin moved, split into named pieces, colours dropped.${shell.leftOut ? ` Left out: ${shell.leftOut}.` : ''}`;

function convert(shell, occt) {
  const bytes = readFileSync(join(HERE, shell.file));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== shell.sha256) throw new Error(`${shell.file} isn't the pinned file: its sha256 is ${sha256}`);
  if (/GPL|General Public/i.test(bytes.toString('latin1'))) throw new Error(`${shell.file} names the GPL: not reused`);

  const result = occt.ReadStepFile(new Uint8Array(bytes), {
    linearUnit: 'millimeter',
    linearDeflectionType: 'absolute_value',
    linearDeflection: shell.tessellation.linear,
    angularDeflection: shell.tessellation.angular,
  });
  if (!result.success) throw new Error(`occt-import-js could not read ${shell.file}`);

  const turn = TURN[shell.up];
  const [ox, oy, oz] = shell.origin;
  /** Per piece: its vertices (deduplicated per source vertex), normals and triangles. */
  const pieces = new Map(shell.pieces.map((piece) => [piece.id, { positions: [], normals: [], indices: [], seen: new Map() }]));
  let unclaimed = 0;

  result.meshes.forEach((mesh, solid) => {
    const position = mesh.attributes.position.array;
    const normal = mesh.attributes.normal.array;
    const index = mesh.index.array;
    for (const face of mesh.brep_faces) {
      const box = boxOfFace(mesh, face);
      if (shell.leaveOut?.some((selector) => picks(selector, solid, face.color, box))) continue;
      const piece = shell.pieces.find((p) => p.select.some((selector) => picks(selector, solid, face.color, box)));
      if (!piece) {
        unclaimed += face.last - face.first + 1;
        continue;
      }
      const into = pieces.get(piece.id);
      for (let t = face.first; t <= face.last; t++) {
        for (let corner = 0; corner < 3; corner++) {
          const v = index[t * 3 + corner];
          const key = `${String(solid)}:${String(v)}`;
          let at = into.seen.get(key);
          if (at === undefined) {
            at = into.positions.length / 3;
            into.seen.set(key, at);
            const [x, y, z] = turn(position[v * 3], position[v * 3 + 1], position[v * 3 + 2]);
            into.positions.push(x - ox, y - oy, z - oz);
            into.normals.push(...turn(normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]));
          }
          into.indices.push(at);
        }
      }
    }
  });
  if (unclaimed > 0) throw new Error(`${shell.id}: ${String(unclaimed)} triangles belong to no piece. Check its rules against "node inspect.js".`);

  const library = libraries[shell.library];
  const document = new Document();
  const buffer = document.createBuffer();
  const root = document.createNode(shell.id).setScale([0.001, 0.001, 0.001]);
  document.createScene(shell.id).addChild(root);
  const asset = document.getRoot().getAsset();
  asset.copyright = `${library.copyright}. ${library.licence}. Changed by Bench: see extras.`;
  document.getRoot().setExtras({
    source: `${library.url}/blob/${library.commit}/${shell.path}`,
    licence: library.licence,
    units: 'millimetres in the vertex data; the root node scales to metres',
    changes: changesTo(shell),
  });

  const report = [];
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const [id, piece] of pieces) {
    if (piece.indices.length === 0) throw new Error(`${shell.id}: piece "${id}" picked nothing.`);
    const positions = new Float32Array(piece.positions);
    const vertices = positions.length / 3;
    const pieceMin = [Infinity, Infinity, Infinity];
    const pieceMax = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < vertices; v++) {
      for (let axis = 0; axis < 3; axis++) {
        pieceMin[axis] = Math.min(pieceMin[axis], positions[v * 3 + axis]);
        pieceMax[axis] = Math.max(pieceMax[axis], positions[v * 3 + axis]);
      }
    }
    min = min.map((m, axis) => Math.min(m, pieceMin[axis]));
    max = max.map((m, axis) => Math.max(m, pieceMax[axis]));
    const primitive = document
      .createPrimitive()
      .setAttribute('POSITION', document.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
      .setAttribute('NORMAL', document.createAccessor().setType('VEC3').setArray(new Float32Array(piece.normals)).setBuffer(buffer))
      .setIndices(
        document
          .createAccessor()
          .setType('SCALAR')
          .setArray(vertices > 65535 ? new Uint32Array(piece.indices) : new Uint16Array(piece.indices))
          .setBuffer(buffer),
      );
    root.addChild(document.createNode(id).setMesh(document.createMesh(id).addPrimitive(primitive)));
    report.push({ id, triangles: piece.indices.length / 3, min: pieceMin.map(round), max: pieceMax.map(round) });
  }
  return { document, report, min: min.map(round), max: max.map(round), sha256, library };
}

const occt = await occtimportjs();
const io = new NodeIO();
const manifest = [];
for (const shell of shells) {
  if (only && shell.id !== only) continue;
  const { document, report, min, max, sha256, library } = convert(shell, occt);
  const glb = await io.writeBinary(document);
  const file = join(shell.library, `${shell.id}.glb`);
  mkdirSync(join(OUT, shell.library), { recursive: true });
  writeFileSync(join(OUT, file), glb);
  const triangles = report.reduce((sum, piece) => sum + piece.triangles, 0);
  const size = max.map((m, axis) => round(m - min[axis]));
  console.log(`${shell.id}: ${String(report.length)} pieces, ${String(triangles)} triangles, ${String(glb.byteLength)} bytes, ${size.join(' x ')} mm`);
  for (const piece of report) console.log(`   ${piece.id.padEnd(14)} ${String(piece.triangles).padStart(6)} triangles   ${piece.min.join(', ')}  to  ${piece.max.join(', ')}`);
  manifest.push({
    id: shell.id,
    file: file.replaceAll('\\', '/'),
    library: shell.library,
    source: `${library.url}/blob/${library.commit}/${shell.path}`,
    commit: library.commit,
    sha256,
    licence: library.licence,
    copyright: library.copyright,
    changes: changesTo(shell),
    pieces: report.map((piece) => piece.id),
    size,
    triangles,
    bytes: glb.byteLength,
  });
}

if (!only) {
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nWrote ${String(manifest.length)} shells and manifest.json to ${OUT}`);
}
