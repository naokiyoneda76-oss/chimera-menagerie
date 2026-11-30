// Task 6.10 verification: loadSnapshot(city, BUNDLED_SNAPSHOT_BUNDLE, now) for every
// preset city must give source 'snapshot' for every slice and zero emergency slices.
// Usage: node scripts/verify-bundled-snapshot.ts   (exit 1 on any failure)
import { CITIES } from '../app/src/data/cities.ts';
import { BUNDLED_SNAPSHOT_BUNDLE } from '../app/src/care/bundled-snapshot.ts';
import { loadSnapshot } from '../app/src/care/snapshot.ts';

const now = new Date().toISOString();
let failures = 0;
for (const city of CITIES) {
  const { slices } = loadSnapshot(city, BUNDLED_SNAPSHOT_BUNDLE, now);
  for (const feed of ['weather', 'seismic', 'species'] as const) {
    const source = slices[feed].source;
    if (source !== 'snapshot') {
      failures++;
      console.error(`FAIL ${city.id} ${feed}: source is '${source}', expected 'snapshot'`);
    }
  }
}
if (failures > 0) {
  console.error(`${failures} slice(s) did not resolve to 'snapshot'`);
  process.exit(1);
}
console.log(`OK: all ${CITIES.length} cities resolve every slice to 'snapshot' (zero emergency)`);
