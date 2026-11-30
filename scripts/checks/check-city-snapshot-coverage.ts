// Task 7.2 check: every preset city.id has a weather.json key, every city.speciesName
// matches exactly one species.json record, and the manifest batch is consistent.
// Usage: node scripts/checks/check-city-snapshot-coverage.ts   (exit 1 on failure)
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITIES } from '../../app/src/data/cities.ts';
import { validateBundleDocuments, validateCoverage } from '../refresh-snapshot-bundle.ts';

const dir = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'app', 'src', 'data', 'snapshots');
const read = (f: string): any => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const bundle = { weather: read('weather.json'), seismic: read('seismic.json'), species: read('species.json'), manifest: read('manifest.json') };

const errors: string[] = [];
const schema = validateBundleDocuments(bundle);
if (schema) errors.push(`manifest/batch consistency: ${schema}`);
else {
  const cov = validateCoverage(bundle, CITIES);
  if (cov) errors.push(`coverage: ${cov}`);
  // Batch consistency: no feed may be recorded after the manifest fetch time, and every
  // weather city key must belong to a preset city.
  const fetched = Date.parse(bundle.manifest.fetchedAtUtc);
  const stamps: Array<[string, string]> = [
    ['seismic.json generatedAtUtc', bundle.seismic.generatedAtUtc],
    ...Object.entries(bundle.weather.cities).map(([id, v]: [string, any]): [string, string] => [`weather.json ${id} observedAtUtc`, v.observedAtUtc]),
    ...bundle.species.map((r: any): [string, string] => [`species.json ${r.canonicalName} resolvedAtUtc`, r.resolvedAtUtc]),
  ];
  for (const [field, t] of stamps) if (Date.parse(t) > fetched) errors.push(`manifest batch: ${field} (${t}) is after manifest.fetchedAtUtc (${bundle.manifest.fetchedAtUtc})`);
  const ids = new Set(CITIES.map((c) => c.id));
  for (const id of Object.keys(bundle.weather.cities)) if (!ids.has(id)) errors.push(`weather.json has key ${id} that is not a preset city`);
}
if (errors.length > 0) {
  for (const e of errors) console.error(`check-city-snapshot-coverage FAILED: ${e}`);
  process.exit(1);
}
console.log(`OK: ${CITIES.length} cities covered; manifest batch consistent`);
