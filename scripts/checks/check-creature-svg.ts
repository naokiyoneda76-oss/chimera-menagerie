// Task 7.3 check: determinism (same inputs twice give byte-identical SVG), empty seismic
// gives no aura and tremor 0, klass null gives a head via the family/phylum fallback.
// Usage: node scripts/checks/check-creature-svg.ts   (exit 1 on failure)
import { CITIES } from '../../app/src/data/cities.ts';
import { generateCreature } from '../../app/src/creature/generate.ts';
import { renderSvg, tremorAmplitude } from '../../app/src/render/svg.ts';
import type { FeedSlices, HealthState } from '../../app/src/types.ts';

const T = '2025-01-01T00:00:00Z';
const city = CITIES.find((c) => c.id === 'tokyo')!;
const mk = (): FeedSlices => ({
  weather: { values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Hippocampus kuda Bleeker, 1852', canonicalName: 'Hippocampus kuda', usageKey: 2379235, matchType: 'EXACT', klass: 'Actinopterygii', family: 'Syngnathidae', phylum: 'Chordata', genus: 'Hippocampus', resolvedAtUtc: T },
    source: 'live',
    referenceTimeUtc: T,
  },
});

const failures: string[] = [];
const fail = (name: string, detail: string): void => void failures.push(`${name}: ${detail}`);
const firstDiff = (a: string, b: string): string => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `first difference at index ${i}: ${JSON.stringify(a.slice(i, i + 60))} vs ${JSON.stringify(b.slice(i, i + 60))}`;
};

for (const health of ['fresh', 'stale', 'emergency'] as HealthState[]) {
  const a = renderSvg(generateCreature(mk(), city), health);
  const b = renderSvg(generateCreature(mk(), city), health);
  if (a !== b) fail(`determinism (${health})`, firstDiff(a, b));
}

const empty = mk();
empty.seismic.values = { eventCount: 0, maxMagnitude: null, anyTsunami: false, generatedAtUtc: T };
const emptyModel = generateCreature(empty, city);
if (emptyModel.aura !== null) fail('empty seismic', `expected model.aura null, got ${JSON.stringify(emptyModel.aura)}`);
if (tremorAmplitude(emptyModel, 'fresh') !== 0) fail('empty seismic', `expected tremor 0, got ${tremorAmplitude(emptyModel, 'fresh')}`);
const emptySvg = renderSvg(emptyModel, 'fresh');
if (/data-fragment="aura"/.test(emptySvg)) fail('empty seismic', 'SVG contains an aura fragment');
if (/class="tremor"/.test(emptySvg)) fail('empty seismic', 'SVG has a tremor class');

const nullKlass = mk();
nullKlass.species.values = { ...nullKlass.species.values, klass: null };
const m1 = generateCreature(nullKlass, city);
if (m1.headFamily !== 'Syngnathidae') fail('klass null', `expected headFamily 'Syngnathidae' (family fallback), got ${JSON.stringify(m1.headFamily)}`);
nullKlass.species.values = { ...nullKlass.species.values, family: null };
const m2 = generateCreature(nullKlass, city);
if (m2.headFamily !== 'Chordata') fail('klass null, family null', `expected headFamily 'Chordata' (phylum fallback), got ${JSON.stringify(m2.headFamily)}`);
if (renderSvg(m1, 'fresh') === '') fail('klass null', 'empty SVG');

if (failures.length > 0) {
  for (const f of failures) console.error(`check-creature-svg FAILED: ${f}`);
  process.exit(1);
}
console.log('OK: determinism, empty seismic, klass-null fallback');
