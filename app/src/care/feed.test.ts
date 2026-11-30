import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { renderSpecimenLabel } from '../render/label.ts';
import type { CityPreset, SnapshotBundle } from '../types.ts';
import { displayFromSnapshot, executeFeed } from './feed.ts';
import weatherJson from '../data/snapshots-test/weather.json' with { type: 'json' };
import seismicJson from '../data/snapshots-test/seismic.json' with { type: 'json' };
import speciesJson from '../data/snapshots-test/species.json' with { type: 'json' };
import manifestJson from '../data/snapshots-test/manifest.json' with { type: 'json' };

const fixture = (): SnapshotBundle =>
  structuredClone({ weather: weatherJson, seismic: seismicJson, species: speciesJson, manifest: manifestJson }) as unknown as SnapshotBundle;
const tokyo: CityPreset = CITIES.find((c) => c.id === 'tokyo')!;
const NOW = '2026-11-30T12:00:00.000Z';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

interface Stub {
  weatherTime?: string; // Open-Meteo local time (offset 0), minute resolution
  seismicGeneratedMs?: number;
  fail?: Array<'weather' | 'seismic' | 'species'>;
}
function stubFetch(s: Stub = {}): void {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
    if (url.includes('open-meteo')) {
      if (s.fail?.includes('weather')) return json({}, 500);
      return json({
        utc_offset_seconds: 0,
        current: {
          time: s.weatherTime ?? '2026-11-30T11:55',
          temperature_2m: 12,
          relative_humidity_2m: 60,
          weather_code: 1,
          wind_speed_10m: 8,
          wind_direction_10m: 90,
          precipitation: 0,
        },
      });
    }
    if (url.includes('usgs')) {
      if (s.fail?.includes('seismic')) return json({}, 503);
      return json({ metadata: { generated: s.seismicGeneratedMs ?? Date.parse(NOW) - 60000 }, features: [{ properties: { mag: 5.1, tsunami: 0 } }] });
    }
    if (url.includes('gbif')) {
      if (s.fail?.includes('species')) return json({}, 404);
      return json({ scientificName: 'Hippocampus kuda Bleeker, 1852', canonicalName: 'Hippocampus kuda', usageKey: 2400000, matchType: 'EXACT', class: 'Actinopterygii', family: 'Syngnathidae', phylum: 'Chordata', genus: 'Hippocampus' });
    }
    throw new Error(`unexpected url ${url}`);
  }) as typeof fetch;
}
const clock = (iso: string) => () => iso;

test('displayFromSnapshot: snapshot slices, stale health, manifest propagated', () => {
  const r = displayFromSnapshot(tokyo, fixture(), '2026-11-30T07:00:00Z');
  assert.equal(r.health, 'stale');
  assert.equal(r.cityId, 'tokyo');
  assert.equal(r.manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
  assert.ok(r.model);
});

test('5.16 unusable bundle: displayFromSnapshot is all-emergency without throwing; live Feed still uses live data', async () => {
  for (const b of [null, {}, { weather: null }]) {
    const r = displayFromSnapshot(tokyo, b as unknown as SnapshotBundle, NOW);
    assert.equal(r.health, 'emergency');
    assert.equal(r.manifestFetchedAtUtc, null);
    for (const k of ['weather', 'seismic', 'species'] as const) assert.equal(r.slices[k].source, 'emergency');
  }
  stubFetch();
  const live = await executeFeed(tokyo, null as unknown as SnapshotBundle, clock(NOW));
  assert.equal(live.health, 'fresh');
  assert.equal(live.manifestFetchedAtUtc, null);
  for (const k of ['weather', 'seismic', 'species'] as const) assert.equal(live.slices[k].source, 'live');
});

test('executeFeed all live -> fresh with feed-specific reference times', async () => {
  stubFetch();
  const r = await executeFeed(tokyo, fixture(), clock(NOW));
  assert.equal(r.health, 'fresh');
  assert.equal(r.slices.weather.referenceTimeUtc, '2026-11-30T11:55:00.000Z');
  assert.equal(r.slices.seismic.referenceTimeUtc, new Date(Date.parse(NOW) - 60000).toISOString());
  assert.equal(r.slices.species.referenceTimeUtc, NOW);
  assert.equal(r.manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
});

test('per-feed fallback: failed feed takes its snapshot slice; state stale', async () => {
  for (const f of ['weather', 'seismic', 'species'] as const) {
    stubFetch({ fail: [f] });
    const r = await executeFeed(tokyo, fixture(), clock(NOW));
    assert.equal(r.slices[f].source, 'snapshot', f);
    assert.equal(r.health, 'stale', f);
    for (const o of (['weather', 'seismic', 'species'] as const).filter((k) => k !== f)) assert.equal(r.slices[o].source, 'live');
  }
});

test('per-feed fallback: missing snapshot slice falls to emergency constant', async () => {
  stubFetch({ fail: ['seismic'] });
  const b = fixture();
  (b as { seismic: unknown }).seismic = null;
  const r = await executeFeed(tokyo, b, clock(NOW));
  assert.equal(r.slices.seismic.source, 'emergency');
  assert.equal(r.health, 'emergency');
});

test('5.17a live future boundary (seismic, ms resolution): +5:00 accepted, +5:01 diverted to fallback', async () => {
  stubFetch({ seismicGeneratedMs: Date.parse(NOW) + 300_000 });
  let r = await executeFeed(tokyo, fixture(), clock(NOW));
  assert.equal(r.slices.seismic.source, 'live');
  assert.equal(r.health, 'fresh'); // age clamped to 0

  stubFetch({ seismicGeneratedMs: Date.parse(NOW) + 301_000 });
  r = await executeFeed(tokyo, fixture(), clock(NOW));
  assert.equal(r.slices.seismic.source, 'snapshot');
  assert.equal(r.slices.seismic.referenceTimeUtc, seismicJson.generatedAtUtc);
  assert.equal(r.health, 'stale');
});

test('5.17a live future boundary (weather): +5:00 accepted, +5:01 diverted to fallback', async () => {
  stubFetch({ weatherTime: '2026-11-30T12:05' });
  let r = await executeFeed(tokyo, fixture(), clock('2026-11-30T12:00:00.000Z'));
  assert.equal(r.slices.weather.source, 'live');
  assert.equal(r.health, 'fresh');

  stubFetch({ weatherTime: '2026-11-30T12:06' });
  r = await executeFeed(tokyo, fixture(), clock('2026-11-30T12:00:59.000Z')); // +5:01
  assert.equal(r.slices.weather.source, 'snapshot');
  assert.equal(r.health, 'stale');
});

test('executeFeed samples the provider once after the fetch settles for fallback and health', async () => {
  stubFetch();
  const calls: string[] = [];
  let n = 0;
  const provider = () => {
    const v = new Date(Date.parse(NOW) + n++ * 1000).toISOString();
    calls.push(v);
    return v;
  };
  const r = await executeFeed(tokyo, fixture(), provider);
  // one call from resolveSpecies, one post-settle sample
  assert.equal(calls.length, 2);
  assert.equal(r.slices.species.referenceTimeUtc, calls[0]);
});

test('5.18 manifest propagation: results carry manifestFetchedAtUtc and the label shows it', async () => {
  const snap = displayFromSnapshot(tokyo, fixture(), '2026-11-30T07:00:00Z');
  assert.equal(snap.manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
  assert.ok(renderSpecimenLabel(snap).includes(manifestJson.fetchedAtUtc));
  stubFetch({ fail: ['weather'] });
  const fed = await executeFeed(tokyo, fixture(), clock(NOW));
  assert.equal(fed.manifestFetchedAtUtc, manifestJson.fetchedAtUtc);
  assert.ok(renderSpecimenLabel(fed).includes(manifestJson.fetchedAtUtc));
});
