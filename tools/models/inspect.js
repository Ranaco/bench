/**
 * Prints what a STEP file holds, as occt-import-js reads it: each solid, its colour, the colours of its faces,
 * its size and how many triangles it comes to. For choosing how to split a reused model into Bench's pieces.
 *
 *   node inspect.js "sources/kicad/R_Axial_….step" [linear deflection, mm] [angular deflection, rad]
 */
import { readFileSync } from 'node:fs';
import occtimportjs from 'occt-import-js';

const [file, linear = '0.02', angular = '0.2'] = process.argv.slice(2);
if (!file) {
  console.error('Which file? node inspect.js <file.step> [linear mm] [angular rad]');
  process.exit(1);
}

const occt = await occtimportjs();
const result = occt.ReadStepFile(new Uint8Array(readFileSync(file)), {
  linearUnit: 'millimeter',
  linearDeflectionType: 'absolute_value',
  linearDeflection: Number(linear),
  angularDeflection: Number(angular),
});
if (!result.success) {
  console.error('occt-import-js could not read it.');
  process.exit(1);
}

const round = (n) => Math.round(n * 1000) / 1000;
const colour = (c) => (c ? c.map((v) => round(v)).join(', ') : 'none');

/** The box round some of a mesh's triangles (all of them when no range is given). */
function boxOf(mesh, first = 0, last = mesh.index.array.length / 3 - 1) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const { array: position } = mesh.attributes.position;
  const { array: index } = mesh.index;
  for (let t = first; t <= last; t++) {
    for (let corner = 0; corner < 3; corner++) {
      const v = index[t * 3 + corner] * 3;
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], position[v + axis]);
        max[axis] = Math.max(max[axis], position[v + axis]);
      }
    }
  }
  return { min: min.map(round), max: max.map(round), size: max.map((m, i) => round(m - min[i])) };
}

let total = 0;
console.log(`${file}\n${String(result.meshes.length)} solid(s), deflection ${linear} mm / ${angular} rad`);
result.meshes.forEach((mesh, i) => {
  const triangles = mesh.index.array.length / 3;
  total += triangles;
  const box = boxOf(mesh);
  console.log(`\n#${String(i)} "${mesh.name}"  colour ${colour(mesh.color)}  ${String(triangles)} triangles`);
  console.log(`   from ${box.min.join(', ')} to ${box.max.join(', ')}  (size ${box.size.join(' x ')} mm)`);
  // Faces grouped by colour: how a one-solid KiCad model is told apart into body, leads and markings.
  const groups = new Map();
  for (const face of mesh.brep_faces) {
    const key = colour(face.color);
    const group = groups.get(key) ?? { faces: 0, triangles: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    const part = boxOf(mesh, face.first, face.last);
    group.faces += 1;
    group.triangles += face.last - face.first + 1;
    group.min = group.min.map((v, axis) => Math.min(v, part.min[axis]));
    group.max = group.max.map((v, axis) => Math.max(v, part.max[axis]));
    groups.set(key, group);
  }
  for (const [key, group] of groups) {
    console.log(`   faces coloured ${key}: ${String(group.faces)} faces, ${String(group.triangles)} triangles, from ${group.min.join(', ')} to ${group.max.join(', ')}`);
  }
});
console.log(`\n${String(total)} triangles in all`);
