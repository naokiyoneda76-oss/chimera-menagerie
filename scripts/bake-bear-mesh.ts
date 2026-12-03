// Offline baker of the plush brown bear mesh: runs the recipe of scripts/bear-bake.ts and writes app/src/render/bear-mesh-data.ts.
// Usage (no dependencies, no network): node scripts/bake-bear-mesh.ts          write the data file
//                                      node scripts/bake-bear-mesh.ts --check  fail when the committed data differs from the recipe
import { readFileSync, writeFileSync } from 'node:fs';
import { bake, bakedModule, encodeBaked } from './bear-bake.ts';

const target = new URL('../app/src/render/bear-mesh-data.ts', import.meta.url);
const baked = bake();
const text = bakedModule(encodeBaked(baked).b64, baked.landmarks);
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== text) {
    console.error('bear-mesh-data.ts differs from the recipe: run node scripts/bake-bear-mesh.ts');
    process.exit(1);
  }
  console.log('bear-mesh-data.ts matches the recipe');
} else {
  writeFileSync(target, text);
  console.log(`wrote bear-mesh-data.ts (${text.length} bytes, ${baked.positions.length / 3} vertices, ${baked.indices.length / 3} triangles)`);
}
