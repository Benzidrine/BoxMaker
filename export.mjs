import { writeFileSync, mkdirSync } from 'node:fs';
import { toBinarySTL, openEdges } from './stl.mjs';
import { makeModel } from './models.mjs';

const args = process.argv.slice(2);
const shapeArg = args.find((a) => a.startsWith('--shape='));
const shape = shapeArg ? shapeArg.slice('--shape='.length) : 'cup';

const overrides = {};
for (const arg of args) {
  const m = arg.match(/^--([a-zA-Z]+)=(.+)$/);
  if (!m) continue;
  const [, key, value] = m;
  if (key === 'shape') continue;
  if (Number.isFinite(Number(value))) overrides[key] = Number(value);
  else if (value === 'true' || value === 'false') overrides[key] = value === 'true';
}

const model = await makeModel(shape, overrides);
mkdirSync('out', { recursive: true });
for (const part of model.parts) {
  const holes = openEdges(part.mesh);
  if (holes.open || holes.over) {
    throw new Error(
      `${part.filename} is not watertight: ${holes.open} open edges, `
      + `${holes.over} edges used more than twice`,
    );
  }
  const buf = toBinarySTL(part.mesh, part.filename);
  writeFileSync(`out/${part.filename}`, buf);
  console.log(
    `wrote out/${part.filename}  (${(buf.length / 1024 / 1024).toFixed(2)} MB, `
    + `${part.mesh.triVerts.length / 3} triangles, ${part.grams.toFixed(1)} g PLA)`,
  );
}
console.log('');
for (const [label, value] of model.summary) console.log(`${label.padEnd(16)}${value}`);
