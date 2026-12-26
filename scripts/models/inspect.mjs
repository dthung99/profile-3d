// Print size, ground offset, meshes and animation names of .glb/.gltf files.
// Usage: node scripts/models/inspect.mjs <file>...
import { NodeIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import fs from 'node:fs';

const io = new NodeIO();
for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const { min, max } = getBounds(scene);
  const size = max.map((v, i) => (v - min[i]).toFixed(2)).join(' x ');
  const kb = Math.round(fs.statSync(file).size / 1024);
  console.log(`${file}  ${kb} KB  size ${size}  minY ${min[1].toFixed(2)}`);
  console.log(
    `  meshes: ${root
      .listNodes()
      .filter((n) => n.getMesh())
      .map((n) => n.getName())
      .join(', ')}`,
  );
  const anims = root.listAnimations().map((a) => a.getName());
  if (anims.length) console.log(`  animations (${anims.length}): ${anims.join(', ')}`);
}
