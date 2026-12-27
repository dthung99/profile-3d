// Make models smaller for the web, in place: merge duplicates, drop redundant animation keys,
// then meshopt-compress geometry and animations (EXT_meshopt_compression; the game decodes it).
// Skips files that are already compressed, so it's safe to run again after adding models.
// Usage: node scripts/models/optimize.mjs [file or folder...]   (default: public/models)
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const targets = process.argv.slice(2);
const files = [];
const walk = (p) => {
  if (statSync(p).isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
  else if (/\.(glb|gltf)$/.test(p)) files.push(p);
};
for (const t of targets.length ? targets : ['public/models']) walk(t);

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const size = (p) => {
  if (p.endsWith('.glb')) return statSync(p).size;
  return statSync(p).size + statSync(p.replace(/\.gltf$/, '.bin')).size;
};

let before = 0;
let after = 0;
let done = 0;
for (const file of files) {
  const doc = await io.read(file);
  if (
    doc
      .getRoot()
      .listExtensionsUsed()
      .some((e) => e.extensionName === 'EXT_meshopt_compression')
  )
    continue;
  const was = size(file);
  await doc.transform(dedup(), resample(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(file, doc);
  before += was;
  after += size(file);
  done++;
}
console.log(
  done
    ? `${done} models: ${(before / 1024) | 0} KB -> ${(after / 1024) | 0} KB`
    : 'Nothing to do: all models are already compressed.',
);
