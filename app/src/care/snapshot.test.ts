import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import { renderSpecimenLabel } from '../render/label.ts';
import type { CityPreset, FeedResult, SnapshotBundle } from '../types.ts';
import { EMERGENCY_FEED_VALUES } from './constants.ts';
import { loadSnapshot } from './snapshot.ts';
import weatherJson from '../data/snapshots-test/weather.json' with { type: 'json' };
import seismicJson from '../data/snapshots-test/seismic.json' with { type: 'json' };
import speciesJson from '../data/snapshots-test/species.json' with { type: 'json' };
import manifestJson from '../data/snapshots-test/manifest.json' with { type: 'json' };

const NOW = '2026-11-30T07:00:00Z'; // fixed test instant
const fixture = (): SnapshotBundle =>
  structuredClone({ weather: weatherJson, seismic: seismicJson, species: speciesJson, manifest: manifestJson }) as unknown as SnapshotBundle;
const city = (id: string): CityPreset => CITIES.find((c) => c.id === id)!;
const tokyo = city('tokyo');
const reykjavik = city('reykjavik');
const bad = (b: unknown): SnapshotBundle => b as SnapshotBundle;

function assertAllEmergency(r: ReturnType<typeof loadSnapshot>): void {
  for (const k of ['weather', 'seismic', 'species'] as const) {
    assert.equal(r.slices[k].source, 'emergency', k);
    assert.equal(r.slices[k].referenceTimeUtc, NOW, k);
  }
  assert.equal(r.manifestFetchedAtUtc, null);
}

test('4.4 valid fixture bundle: all snapshot slices with their own reference times (Tokyo and Reykjavik)', () => {
  for (const c of [tokyo, reykjavik]) {
    const b = fixture();
    const { slices, manifestFetchedAtUtc } = loadSnapshot(c, b, NOW);
    assert.equal(slices.weather.source, 'snapshot');
    assert.equal(slices.seismic.source, 'snapshot');
    assert.equal(slices.species.source, 'snapshot');
    assert.equal(slices.weather.referenceTimeUtc, slices.weather.values.observedAtUtc);
    assert.equal(slices.seismic.referenceTimeUtc, slices.seismic.values.generatedAtUtc);
    const rec = b.species.find((r) => r.canonicalName === c.speciesName)!;
    assert.equal(slices.species.referenceTimeUtc, rec.resolvedAtUtc);
    assert.equal(slices.species.values.canonicalName, c.speciesName);
    assert.notEqual(slices.species.referenceTimeUtc, manifestFetchedAtUtc); // never the manifest date
    assert.deepEqual(slices.weather.values, b.weather.cities[c.id]);
  }
});

test('fixture species records carry a non-null resolvedAtUtc distinct from manifest fetchedAtUtc', () => {
  for (const r of fixture().species) {
    assert.equal(typeof r.resolvedAtUtc, 'string');
    assert.notEqual(r.resolvedAtUtc, manifestJson.fetchedAtUtc);
  }
});

test('4.5 corrupted weather slice (missing temperatureC) substitutes only weather', () => {
  const b = fixture();
  delete (b.weather.cities.tokyo as any).temperatureC;
  const { slices, manifestFetchedAtUtc } = loadSnapshot(tokyo, b, NOW);
  assert.equal(slices.weather.source, 'emergency');
  assert.equal(slices.weather.referenceTimeUtc, NOW);
  assert.equal(slices.weather.values.temperatureC, EMERGENCY_FEED_VALUES.weather.temperatureC);
  assert.equal(slices.weather.values.observedAtUtc, NOW);
  assert.equal(slices.seismic.source, 'snapshot');
  assert.equal(slices.species.source, 'snapshot');
  assert.equal(manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
});

test('4.5 corrupted seismic document substitutes only seismic', () => {
  const b = fixture();
  (b.seismic as any).eventCount = 'ten';
  const { slices } = loadSnapshot(tokyo, b, NOW);
  assert.equal(slices.seismic.source, 'emergency');
  assert.deepEqual(slices.seismic.values, { ...EMERGENCY_FEED_VALUES.seismic, generatedAtUtc: NOW });
  assert.equal(slices.weather.source, 'snapshot');
  assert.equal(slices.species.source, 'snapshot');
});

test('4.6 missing weather key for the city substitutes only weather', () => {
  const b = fixture();
  delete b.weather.cities.tokyo;
  const { slices } = loadSnapshot(tokyo, b, NOW);
  assert.equal(slices.weather.source, 'emergency');
  assert.equal(slices.seismic.source, 'snapshot');
  assert.equal(slices.species.source, 'snapshot');
  // a city that is not covered at all behaves the same
  const sapporo = loadSnapshot(city('sapporo'), fixture(), NOW);
  assert.equal(sapporo.slices.weather.source, 'emergency');
});

test('4.7 no species match for the city substitutes only species', () => {
  const b = fixture();
  b.species = b.species.filter((r) => r.canonicalName !== tokyo.speciesName);
  const { slices } = loadSnapshot(tokyo, b, NOW);
  assert.equal(slices.species.source, 'emergency');
  assert.equal(slices.species.referenceTimeUtc, NOW);
  assert.equal(slices.species.values.resolvedAtUtc, null);
  assert.equal(slices.species.values.canonicalName, 'Felis catus');
  assert.equal(slices.weather.source, 'snapshot');
  assert.equal(slices.seismic.source, 'snapshot');
});

function resultFrom(c: CityPreset, bundle: SnapshotBundle): FeedResult {
  const { slices, manifestFetchedAtUtc } = loadSnapshot(c, bundle, NOW);
  return { slices, health: 'stale', cityId: c.id, model: generateCreature(slices, c), manifestFetchedAtUtc };
}

test('4.8 manifest date is returned and rendered as the recording date; unusable bundle says unavailable', () => {
  const r = resultFrom(tokyo, fixture());
  assert.equal(r.manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
  const html = renderSpecimenLabel(r);
  assert.ok(html.includes(`recorded ${manifestJson.fetchedAtUtc}`), html);
  assert.ok(!html.includes('recording date unavailable'));

  const b = fixture();
  delete (b as any).manifest;
  const u = resultFrom(tokyo, b);
  assert.equal(u.manifestFetchedAtUtc, null);
  const uhtml = renderSpecimenLabel(u);
  assert.ok(!uhtml.includes(manifestJson.fetchedAtUtc));
  assert.ok(/recording date unavailable/i.test(uhtml), uhtml);
});

test('4.8 label with null manifest date but valid snapshot slices states the date is unavailable', () => {
  const b = fixture();
  (b.manifest as any).fetchedAtUtc = 123;
  const r = resultFrom(tokyo, b);
  assert.equal(r.slices.weather.source, 'snapshot');
  assert.equal(r.manifestFetchedAtUtc, null);
  const html = renderSpecimenLabel(r);
  assert.ok(html.includes('recording date unavailable'), html);
  assert.ok(!html.includes(manifestJson.fetchedAtUtc));
});

// ---- Ladder stage 0: outer shape -> everything emergency, null date ----
test('stage 0: structurally unusable bundles yield all-emergency and null date, never throw', () => {
  const cases: unknown[] = [null, undefined, 42, 'x', [], {}, true];
  const withOut = (k: string) => {
    const b: any = fixture();
    delete b[k];
    return b;
  };
  for (const k of ['weather', 'seismic', 'species', 'manifest']) cases.push(withOut(k));
  const wrongType = (k: string, v: unknown) => ({ ...(fixture() as any), [k]: v });
  cases.push(wrongType('weather', []), wrongType('weather', null), wrongType('seismic', []), wrongType('seismic', 'x'));
  cases.push(wrongType('species', {}), wrongType('species', null), wrongType('manifest', []), wrongType('manifest', 7));
  for (const b of cases) assertAllEmergency(loadSnapshot(tokyo, bad(b), NOW));
});

test('stage 0: throwing getters in the bundle do not make the loader throw', () => {
  const b = {
    get weather(): never {
      throw new Error('boom');
    },
  };
  assertAllEmergency(loadSnapshot(tokyo, bad(b), NOW));
});

// ---- Ladder stage 1: per-document content ----
test('stage 1: weather {cities: null} substitutes only weather; manifest date kept', () => {
  const b: any = fixture();
  b.weather = { cities: null };
  const r = loadSnapshot(tokyo, b, NOW);
  assert.equal(r.slices.weather.source, 'emergency');
  assert.equal(r.slices.seismic.source, 'snapshot');
  assert.equal(r.slices.species.source, 'snapshot');
  assert.equal(r.manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
});

test('stage 1: normalized anomalies substitute only the affected feed', () => {
  const weatherCases: [string, unknown][] = [
    ['precipitationMm', -1],
    ['temperatureC', Infinity],
    ['temperatureC', NaN],
    ['temperatureC', 61],
    ['humidityPct', 101],
    ['windSpeedKmh', -0.1],
    ['weatherCode', 4],
    ['observedAtUtc', 'not a date'],
  ];
  for (const [k, v] of weatherCases) {
    const b = fixture();
    (b.weather.cities.tokyo as any)[k] = v;
    const r = loadSnapshot(tokyo, b, NOW);
    assert.equal(r.slices.weather.source, 'emergency', `${k}=${String(v)}`);
    assert.equal(r.slices.seismic.source, 'snapshot');
    assert.equal(r.slices.species.source, 'snapshot');
  }
  const seismicCases: [number, number | null][] = [
    [-1, 5],
    [1.5, 5],
    [0, 5],
    [3, null],
  ];
  for (const [count, mag] of seismicCases) {
    const b = fixture();
    b.seismic.eventCount = count;
    b.seismic.maxMagnitude = mag;
    const r = loadSnapshot(tokyo, b, NOW);
    assert.equal(r.slices.seismic.source, 'emergency', `${count}/${mag}`);
    assert.equal(r.slices.weather.source, 'snapshot');
    assert.equal(r.slices.species.source, 'snapshot');
  }
});

test('stage 1: empty seismic feed (eventCount 0, maxMagnitude null) is valid', () => {
  const b = fixture();
  b.seismic.eventCount = 0;
  b.seismic.maxMagnitude = null;
  assert.equal(loadSnapshot(tokyo, b, NOW).slices.seismic.source, 'snapshot');
});

// ---- Ladder stage 2: per-record ----
test('stage 2: invalid records are skipped; a valid matching record still wins', () => {
  const b: any = fixture();
  const good = b.species.find((r: any) => r.canonicalName === tokyo.speciesName);
  b.species = [null, 5, 'x', [], { canonicalName: tokyo.speciesName, resolvedAtUtc: null }, good];
  const r = loadSnapshot(tokyo, b, NOW);
  assert.equal(r.slices.species.source, 'snapshot');
  assert.equal(r.slices.species.referenceTimeUtc, good.resolvedAtUtc);
});

test('stage 2: species [null] or only-invalid matching record substitutes only species', () => {
  for (const species of [[null], [{ ...fixture().species[0], resolvedAtUtc: null }], [{ ...fixture().species[0], usageKey: 'x' }]]) {
    const b: any = fixture();
    b.species = species;
    const r = loadSnapshot(tokyo, b, NOW);
    assert.equal(r.slices.species.source, 'emergency');
    assert.equal(r.slices.weather.source, 'snapshot');
    assert.equal(r.slices.seismic.source, 'snapshot');
    assert.equal(r.manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
  }
});

// ---- Ladder stage 3: manifest ----
test('stage 3: missing or invalid manifest fetchedAtUtc gives null date, slices kept', () => {
  for (const m of [{ fetchedAtUtc: 123 }, {}, { fetchedAtUtc: 'yesterday' }, { fetchedAtUtc: null }, { fetchedAtUtc: '' }]) {
    const b: any = fixture();
    b.manifest = m;
    const r = loadSnapshot(tokyo, b, NOW);
    assert.equal(r.manifestFetchedAtUtc, null);
    assert.equal(r.slices.weather.source, 'snapshot');
    assert.equal(r.slices.seismic.source, 'snapshot');
    assert.equal(r.slices.species.source, 'snapshot');
  }
});

// ---- Contract 1 future-time rule with the loader's single instant ----
test('future rule: reference time <= 5 min ahead is accepted, > 5 min ahead is a validation failure', () => {
  const obs = Date.parse(fixture().weather.cities.tokyo.observedAtUtc);
  const at = (offsetMs: number) => new Date(obs - offsetMs).toISOString();
  const edge = loadSnapshot(tokyo, fixture(), at(5 * 60 * 1000)); // exactly 5 min ahead
  assert.equal(edge.slices.weather.source, 'snapshot');
  const over = loadSnapshot(tokyo, fixture(), at(5 * 60 * 1000 + 1000)); // 5 min 1 s ahead
  assert.equal(over.slices.weather.source, 'emergency');
  assert.equal(over.slices.weather.referenceTimeUtc, at(5 * 60 * 1000 + 1000));
});

test('future rule applies per slice, including species records, with one instant', () => {
  const b = fixture();
  const early = '2026-11-28T15:30:00Z'; // after the weather/seismic reference times, before the species resolvedAtUtc
  const r = loadSnapshot(tokyo, b, early);
  assert.equal(r.slices.species.source, 'emergency'); // resolvedAtUtc 2026-11-30 is far ahead
  assert.equal(r.slices.weather.source, 'snapshot');
  assert.equal(r.slices.seismic.source, 'snapshot');
});

test('loader does not mutate the bundle or the emergency constants', () => {
  const b = fixture();
  const before = JSON.stringify(b);
  const emergencyBefore = JSON.stringify(EMERGENCY_FEED_VALUES);
  delete b.weather.cities.tokyo;
  const snapshotBefore = JSON.stringify(b);
  const r = loadSnapshot(tokyo, b, NOW);
  r.slices.weather.values.temperatureC = 99;
  assert.equal(JSON.stringify(b), snapshotBefore);
  assert.notEqual(snapshotBefore, before);
  assert.equal(JSON.stringify(EMERGENCY_FEED_VALUES), emergencyBefore);
});

test('emergency constants match task 4.1', () => {
  assert.deepEqual(EMERGENCY_FEED_VALUES.species, {
    scientificName: 'Felis catus', canonicalName: 'Felis catus', usageKey: 2435099, matchType: 'EMERGENCY',
    klass: 'Mammalia', family: 'Felidae', phylum: 'Chordata', genus: 'Felis', resolvedAtUtc: null,
  });
  assert.equal(EMERGENCY_FEED_VALUES.weather.temperatureC, 15);
  assert.equal(EMERGENCY_FEED_VALUES.weather.weatherCode, 1);
  assert.equal(EMERGENCY_FEED_VALUES.seismic.eventCount, 0);
  assert.equal(EMERGENCY_FEED_VALUES.seismic.maxMagnitude, null);
});
