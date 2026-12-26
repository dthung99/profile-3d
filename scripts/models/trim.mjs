// Shrink a glTF model: keep only some animations, drop some nodes (held weapons...), prune the rest.
// Usage: node scripts/models/trim.mjs <in.glb> <out.glb> [--keep Idle,Walking_A] [--drop "Sword|Shield"]
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune } from '@gltf-transform/functions';

const [input, output, ...rest] = process.argv.slice(2);
if (!input || !output) {
  console.error('Usage: node scripts/models/trim.mjs <in.glb> <out.glb> [--keep A,B] [--drop regex]');
  process.exit(1);
}
const arg = (name) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};
const keep = arg('--keep') ? new Set(arg('--keep').split(',')) : null;
const drop = arg('--drop') ? new RegExp(arg('--drop')) : null;

const io = new NodeIO();
const doc = await io.read(input);
const root = doc.getRoot();
if (keep)
  for (const a of root.listAnimations()) {
    if (keep.has(a.getName())) continue;
    // Disposing an animation leaves its samplers (and their data) behind: dispose them too.
    for (const c of a.listChannels()) c.dispose();
    for (const s of a.listSamplers()) s.dispose();
    a.dispose();
  }
if (drop) for (const n of root.listNodes()) if (n.getMesh() && drop.test(n.getName())) n.dispose();
await doc.transform(dedup(), prune());
await io.write(output, doc);
console.log(`${input} -> ${output}: ${root.listAnimations().length} animations`);
