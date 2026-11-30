// Scenarios exercised by the check-care-loop-recovery hook (task 5.19).
// Uses ONLY the Phase 4 fixture bundle and the care/SVG functions.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { renderSvg } from '../render/svg.ts';
import type { SnapshotBundle } from '../types.ts';
import { displayFromSnapshot, executeFeed } from './feed.ts';
import weatherJson from '../data/snapshots-test/weather.json' with { type: 'json' };
import seismicJson from '../data/snapshots-test/seismic.json' with { type: 'json' };
import speciesJson from '../data/snapshots-test/species.json' with { type: 'json' };
import manifestJson from '../data/snapshots-test/manifest.json' with { type: 'json' };

const fixture = (): SnapshotBundle =>
  structuredClone({ weather: weatherJson, seismic: seismicJson, species: speciesJson, manifest: manifestJson }) as unknown as SnapshotBundle;
const NOW = '2026-11-30T12:00:00.000Z';
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function stub(fail: Array<'weather' | 'seismic' | 'species'>, weatherTime = '2026-11-30T11:55'): void {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });
    if (url.includes('open-meteo')) return fail.includes('weather') ? j({}, 500) : j({ utc_offset_seconds: 0, current: { time: weatherTime, temperature_2m: 12, relative_humidity_2m: 60, weather_code: 1, wind_speed_10m: 8, wind_direction_10m: 90, precipitation: 0 } });
    if (url.includes('usgs')) return fail.includes('seismic') ? j({}, 503) : j({ metadata: { generated: Date.parse(NOW) - 60000 }, features: [] });
    return fail.includes('species') ? j({}, 404) : j({ scientificName: 'x', canonicalName: 'x', usageKey: 1, matchType: 'EXACT' });
  }) as typeof fetch;
}

test('cold start renders the wilted snapshot creature for every city in the fixture bundle', () => {
  const b = fixture();
  for (const city of CITIES.filter((c) => c.id in b.weather.cities)) {
    const r = displayFromSnapshot(city, b, '2026-11-30T07:00:00Z');
    assert.equal(r.health, 'stale', `${city.id}: expected stale, got ${r.health}`);
    assert.ok(renderSvg(r.model, r.health).includes('data-health="stale"'), `${city.id}: not wilted`);
  }
});

test('one-feed failure: per-feed fallback to snapshot, then to the emergency constant', async () => {
  const tokyo = CITIES.find((c) => c.id === 'tokyo')!;
  for (const f of ['weather', 'seismic', 'species'] as const) {
    stub([f]);
    const r = await executeFeed(tokyo, fixture(), () => NOW);
    assert.equal(r.slices[f].source, 'snapshot', `${f}: expected snapshot fallback`);
    assert.equal(r.health, 'stale', `${f}: expected stale`);
  }
  stub(['seismic']);
  const broken = fixture();
  (broken as { seismic: unknown }).seismic = null;
  const r = await executeFeed(tokyo, broken, () => NOW);
  assert.equal(r.slices.seismic.source, 'emergency');
  assert.equal(r.health, 'emergency');
});

test('a successful all-live Feed restores the fresh creature; a far-future slice keeps it wilted', async () => {
  const tokyo = CITIES.find((c) => c.id === 'tokyo')!;
  stub([]);
  const ok = await executeFeed(tokyo, fixture(), () => NOW);
  assert.equal(ok.health, 'fresh');
  assert.ok(renderSvg(ok.model, ok.health).includes('data-health="fresh"'));
  stub([], '2026-11-30T12:10'); // +10 min: diverted to fallback
  const future = await executeFeed(tokyo, fixture(), () => NOW);
  assert.equal(future.health, 'stale');
});
