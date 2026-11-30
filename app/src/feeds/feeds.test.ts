import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { CITIES } from '../data/cities.ts';
import type { CityPreset, SeismicValues, SpeciesValues, WeatherValues } from '../types.ts';
import { normalizeWeather, fetchWeather } from './weather.ts';
import { normalizeSeismic, fetchSeismic } from './seismic.ts';
import { normalizeSpecies, resolveSpecies } from './species.ts';
import { validateNormalized, WEATHER_CODE_CLASS } from './validate.ts';

const snap = (n: string): any => JSON.parse(readFileSync(new URL(`../data/snapshots-previous-raw/${n}`, import.meta.url), 'utf8'));
const rawWeather = snap('weather.json');
const rawSeismic = snap('seismic.json');
const rawSpecies = snap('species.json') as any[];
const city = (id: string): CityPreset => CITIES.find((c) => c.id === id)!;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
function stubFetch(body: unknown, status = 200): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: any) => {
    urls.push(String(input));
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return urls;
}

// ---- normalizeWeather ----
test('normalizeWeather: Tokyo fixture converts local time to UTC via utc_offset_seconds', () => {
  const v = normalizeWeather(rawWeather.tokyo, 'Asia/Tokyo');
  const t = rawWeather.tokyo;
  assert.equal(v.observedAtUtc, new Date(Date.parse(t.current.time + ':00Z') - t.utc_offset_seconds * 1000).toISOString());
  assert.equal(v.temperatureC, t.current.temperature_2m);
  assert.equal(v.weatherCode, t.current.weather_code);
  assert.equal(v.precipitationMm, t.current.precipitation);
});

test('normalizeWeather: Reykjavik payload viewed from a Tokyo timezone uses its own utc_offset_seconds', () => {
  const r = rawWeather.reykjavik;
  const v = normalizeWeather(r, 'Asia/Tokyo');
  assert.equal(r.utc_offset_seconds, 0);
  assert.equal(v.observedAtUtc, r.current.time + ':00.000Z');
  const shifted = clone(r);
  shifted.utc_offset_seconds = 32400;
  assert.equal(normalizeWeather(shifted, 'Asia/Tokyo').observedAtUtc, new Date(Date.parse(r.current.time + ':00Z') - 32400000).toISOString());
});

test('normalizeWeather: all fixture cities normalize and pass shared validation', () => {
  for (const c of CITIES) {
    assert.equal(validateNormalized('weather', normalizeWeather(rawWeather[c.id], c.timezone)), null, c.id);
  }
});

test('normalizeWeather: missing precipitation defaults to 0', () => {
  const r = clone(rawWeather.tokyo);
  delete r.current.precipitation;
  assert.equal(normalizeWeather(r, 'Asia/Tokyo').precipitationMm, 0);
});

test('normalizeWeather: invalid raw payloads throw', () => {
  const bad: [string, (r: any) => void][] = [
    ['missing current', (r) => delete r.current],
    ['missing temperature', (r) => delete r.current.temperature_2m],
    ['missing humidity', (r) => delete r.current.relative_humidity_2m],
    ['missing weather_code', (r) => delete r.current.weather_code],
    ['missing wind speed', (r) => delete r.current.wind_speed_10m],
    ['missing wind direction', (r) => delete r.current.wind_direction_10m],
    ['missing utc_offset_seconds', (r) => delete r.utc_offset_seconds],
    ['string temperature', (r) => (r.current.temperature_2m = '10')],
    ['string precipitation', (r) => (r.current.precipitation = 'wet')],
    ['unparseable time', (r) => (r.current.time = 'yesterday')],
    ['out-of-range time', (r) => (r.current.time = '2026-13-45T25:00')],
    ['missing time', (r) => delete r.current.time],
    ['unknown weather_code', (r) => (r.current.weather_code = 4)],
    ['NaN temperature', (r) => (r.current.temperature_2m = NaN)],
    ['Infinity wind', (r) => (r.current.wind_speed_10m = Infinity)],
    ['Infinity precipitation', (r) => (r.current.precipitation = Infinity)],
  ];
  for (const [name, mutate] of bad) {
    const r = clone(rawWeather.tokyo);
    mutate(r);
    assert.throws(() => normalizeWeather(r, 'Asia/Tokyo'), Error, name);
  }
  assert.throws(() => normalizeWeather(null, 'Asia/Tokyo'));
});

// ---- normalizeSeismic ----
test('normalizeSeismic: aggregates the fixture feed', () => {
  const v = normalizeSeismic(rawSeismic);
  const mags = rawSeismic.features.map((f: any) => f.properties.mag);
  assert.equal(v.eventCount, rawSeismic.features.length);
  assert.equal(v.maxMagnitude, Math.max(...mags));
  assert.equal(v.anyTsunami, rawSeismic.features.some((f: any) => f.properties.tsunami === 1));
  assert.equal(v.generatedAtUtc, new Date(rawSeismic.metadata.generated).toISOString());
  assert.equal(validateNormalized('seismic', v), null);
});

test('normalizeSeismic: empty feed is success with count 0, null magnitude, no tsunami', () => {
  const v = normalizeSeismic({ metadata: { generated: rawSeismic.metadata.generated }, features: [] });
  assert.equal(v.eventCount, 0);
  assert.equal(v.maxMagnitude, null);
  assert.equal(v.anyTsunami, false);
  assert.equal(validateNormalized('seismic', v), null);
});

test('normalizeSeismic: invalid raw payloads throw', () => {
  const bad: [string, (r: any) => void][] = [
    ['missing features', (r) => delete r.features],
    ['features not array', (r) => (r.features = {})],
    ['missing metadata', (r) => delete r.metadata],
    ['missing generated', (r) => delete r.metadata.generated],
    ['string generated', (r) => (r.metadata.generated = '2026-11-28')],
    ['unparseable generated', (r) => (r.metadata.generated = 1e20)],
    ['missing properties', (r) => delete r.features[0].properties],
    ['string mag', (r) => (r.features[0].properties.mag = '6')],
    ['null mag', (r) => (r.features[0].properties.mag = null)],
    ['Infinity mag', (r) => (r.features[0].properties.mag = Infinity)],
  ];
  for (const [name, mutate] of bad) {
    const r = clone(rawSeismic);
    mutate(r);
    assert.throws(() => normalizeSeismic(r), Error, name);
  }
  assert.throws(() => normalizeSeismic(undefined));
});

// ---- normalizeSpecies ----
test('normalizeSpecies: all fixture records normalize with resolvedAtUtc null', () => {
  for (const r of rawSpecies) {
    const d = normalizeSpecies(r);
    assert.equal(d.resolvedAtUtc, null);
    assert.equal(d.canonicalName, r.canonicalName);
    assert.equal(d.usageKey, r.usageKey);
    assert.equal(d.matchType, 'EXACT');
    assert.equal(d.klass, r.class ?? null);
  }
});

test('normalizeSpecies: missing class rank normalizes to klass null', () => {
  const kuda = rawSpecies.find((r) => r.canonicalName === 'Hippocampus kuda');
  const d = normalizeSpecies(kuda);
  assert.equal(d.klass, null);
  assert.equal(d.family, 'Syngnathidae');
  assert.equal(d.phylum, 'Chordata');
  const noClassKey = clone(kuda);
  delete noClassKey.class;
  assert.equal(normalizeSpecies(noClassKey).klass, null);
});

test('normalizeSpecies: nullable ranks are accepted, invalid payloads throw', () => {
  const base = rawSpecies[0];
  const noRanks = { ...base, family: null, phylum: undefined, genus: null, class: null };
  const d = normalizeSpecies(noRanks);
  assert.deepEqual([d.klass, d.family, d.phylum, d.genus], [null, null, null, null]);
  const bad: [string, (r: any) => void][] = [
    ['missing usageKey', (r) => delete r.usageKey],
    ['string usageKey', (r) => (r.usageKey = '1')],
    ['missing scientificName', (r) => delete r.scientificName],
    ['missing canonicalName', (r) => delete r.canonicalName],
    ['missing matchType', (r) => delete r.matchType],
    ['numeric class', (r) => (r.class = 5)],
    ['numeric genus', (r) => (r.genus = 5)],
  ];
  for (const [name, mutate] of bad) {
    const r = clone(base);
    mutate(r);
    assert.throws(() => normalizeSpecies(r), Error, name);
  }
  assert.throws(() => normalizeSpecies({ matchType: 'NONE' }));
  assert.throws(() => normalizeSpecies(null));
});

test('normalizeSpecies never reads a clock', () => {
  const realNow = Date.now;
  const RealDate = globalThis.Date;
  Date.now = () => {
    throw new Error('clock read');
  };
  try {
    normalizeSpecies(rawSpecies[0]);
  } finally {
    Date.now = realNow;
    assert.equal(globalThis.Date, RealDate);
  }
});

// ---- shared validation (normalized anomalies, live-path ladder outcome: fetch failure) ----
const goodWeather: WeatherValues = normalizeWeather(rawWeather.tokyo, 'Asia/Tokyo');
const goodSeismic: SeismicValues = normalizeSeismic(rawSeismic);

test('validate: weather-code table is complete and exact', () => {
  const expected = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 71, 73, 75, 77, 85, 86, 95, 96, 99];
  assert.deepEqual([...WEATHER_CODE_CLASS.keys()].sort((a, b) => a - b), [...expected].sort((a, b) => a - b));
  assert.equal(WEATHER_CODE_CLASS.get(0), 'clear');
  assert.equal(WEATHER_CODE_CLASS.get(48), 'fog');
  assert.equal(WEATHER_CODE_CLASS.get(82), 'rain');
  assert.equal(WEATHER_CODE_CLASS.get(86), 'snow');
  assert.equal(WEATHER_CODE_CLASS.get(99), 'thunderstorm');
  for (const bad of [4, 10, 44, 58, 70, 100, -1, 1.5]) {
    assert.notEqual(validateNormalized('weather', { ...goodWeather, weatherCode: bad }), null, String(bad));
  }
});

test('validate: weather ranges', () => {
  assert.equal(validateNormalized('weather', goodWeather), null);
  const cases: Partial<WeatherValues>[] = [
    { humidityPct: -1 }, { humidityPct: 101 }, { windSpeedKmh: -0.1 }, { temperatureC: -90.1 }, { temperatureC: 60.1 },
    { precipitationMm: NaN }, { windDirectionDeg: NaN }, { observedAtUtc: 'nope' }, { observedAtUtc: '2026-11-29 00:00' },
  ];
  for (const c of cases) assert.notEqual(validateNormalized('weather', { ...goodWeather, ...c }), null, JSON.stringify(c));
  assert.equal(validateNormalized('weather', { ...goodWeather, temperatureC: -90, humidityPct: 100 }), null);
  assert.notEqual(validateNormalized('weather', null), null);
});

test('validate: seismic and species rules', () => {
  assert.equal(validateNormalized('seismic', goodSeismic), null);
  assert.equal(validateNormalized('seismic', { ...goodSeismic, eventCount: 0, maxMagnitude: null }), null);
  assert.notEqual(validateNormalized('seismic', { ...goodSeismic, eventCount: 3, maxMagnitude: null }), null);
  assert.notEqual(validateNormalized('seismic', { ...goodSeismic, anyTsunami: 1 }), null);
  assert.notEqual(validateNormalized('seismic', { ...goodSeismic, generatedAtUtc: 'x' }), null);
  const sp: SpeciesValues = { ...normalizeSpecies(rawSpecies[0]), resolvedAtUtc: '2026-11-28T15:00:00.000Z' };
  assert.equal(validateNormalized('species', sp), null);
  assert.notEqual(validateNormalized('species', { ...sp, resolvedAtUtc: null }), null);
  assert.notEqual(validateNormalized('species', { ...sp, usageKey: Infinity }), null);
  assert.notEqual(validateNormalized('species', { ...sp, klass: 3 }), null);
});

test('normalized anomalies: precipitationMm -1', () => {
  assert.notEqual(validateNormalized('weather', { ...goodWeather, precipitationMm: -1 }), null);
});
test('normalized anomalies: eventCount -1', () => {
  assert.notEqual(validateNormalized('seismic', { ...goodSeismic, eventCount: -1 }), null);
});
test('normalized anomalies: eventCount 1.5', () => {
  assert.notEqual(validateNormalized('seismic', { ...goodSeismic, eventCount: 1.5 }), null);
});
test('normalized anomalies: eventCount 0 with maxMagnitude 5', () => {
  assert.notEqual(validateNormalized('seismic', { ...goodSeismic, eventCount: 0, maxMagnitude: 5 }), null);
});
test('normalized anomalies: temperature Infinity', () => {
  assert.notEqual(validateNormalized('weather', { ...goodWeather, temperatureC: Infinity }), null);
});

// ---- fetchers (stubbed fetch, no network); validation failure = fetch failure ----
test('fetchWeather: success uses real endpoint, coordinates and timezone', async () => {
  const urls = stubFetch(rawWeather.tokyo);
  const v = await fetchWeather(city('tokyo'));
  assert.equal(validateNormalized('weather', v), null);
  const u = new URL(urls[0]!);
  assert.equal(u.origin + u.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(u.searchParams.get('latitude'), String(city('tokyo').latitude));
  assert.equal(u.searchParams.get('timezone'), city('tokyo').timezone);
  assert.match(u.searchParams.get('current')!, /wind_direction_10m/);
});

test('fetchWeather: HTTP error, malformed payload and shared-validation failures reject', async () => {
  stubFetch(rawWeather.tokyo, 500);
  await assert.rejects(fetchWeather(city('tokyo')));
  const neg = clone(rawWeather.tokyo);
  neg.current.precipitation = -1;
  stubFetch(neg);
  await assert.rejects(fetchWeather(city('tokyo')), /precipitationMm/);
  const hot = clone(rawWeather.tokyo);
  hot.current.temperature_2m = 100;
  stubFetch(hot);
  await assert.rejects(fetchWeather(city('tokyo')));
  const noTemp = clone(rawWeather.tokyo);
  delete noTemp.current.temperature_2m;
  stubFetch(noTemp);
  await assert.rejects(fetchWeather(city('tokyo')));
  globalThis.fetch = (async () => {
    throw new TypeError('network down');
  }) as typeof fetch;
  await assert.rejects(fetchWeather(city('tokyo')));
});

test('fetchSeismic: success and failures', async () => {
  const urls = stubFetch(rawSeismic);
  const v = await fetchSeismic();
  assert.equal(v.eventCount, rawSeismic.features.length);
  assert.equal(urls[0], 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson');
  stubFetch(rawSeismic, 503);
  await assert.rejects(fetchSeismic());
  stubFetch({ features: 'x' });
  await assert.rejects(fetchSeismic());
});

test('resolveSpecies: stamps resolvedAtUtc from nowProvider after its own fetch settles', async () => {
  const kuda = rawSpecies.find((r) => r.canonicalName === 'Hippocampus kuda');
  const urls = stubFetch(kuda);
  const calls: string[] = [];
  let fetched = false;
  const inner = globalThis.fetch;
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => {
    const r = await inner(...a);
    fetched = true;
    return r;
  }) as typeof fetch;
  const v = await resolveSpecies('Hippocampus kuda', () => {
    assert.equal(fetched, true);
    calls.push('2026-11-29T01:02:03.000Z');
    return '2026-11-29T01:02:03.000Z';
  });
  assert.equal(calls.length, 1);
  assert.equal(v.resolvedAtUtc, '2026-11-29T01:02:03.000Z');
  assert.equal(v.klass, null);
  assert.equal(urls[0], 'https://api.gbif.org/v1/species/match?name=Hippocampus%20kuda');
});

test('resolveSpecies: non-EXACT, no match, HTTP error and invalid stamp reject', async () => {
  const now = () => '2026-11-29T01:02:03.000Z';
  stubFetch({ ...rawSpecies[0], matchType: 'FUZZY' });
  await assert.rejects(resolveSpecies('Ailuropoda melanoleuca', now), /EXACT/);
  stubFetch({ matchType: 'NONE', confidence: 100 });
  await assert.rejects(resolveSpecies('Nonexistent name', now));
  stubFetch(rawSpecies[0], 404);
  await assert.rejects(resolveSpecies('Ailuropoda melanoleuca', now));
  stubFetch(rawSpecies[0]);
  await assert.rejects(resolveSpecies('Ailuropoda melanoleuca', () => 'not a time'));
});

// ---- SpeciesDraft containment ----
test('SpeciesDraft is not imported or referenced outside feeds/ (types.ts defines it)', () => {
  const root = join(import.meta.dirname, '..');
  const offenders: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      const rel = relative(root, p).split(sep).join('/');
      if (!/\.(ts|tsx)$/.test(rel) || rel.startsWith('feeds/') || rel === 'types.ts' || /\.test\.ts$/.test(rel)) continue;
      if (/\bSpeciesDraft\b/.test(readFileSync(p, 'utf8'))) offenders.push(rel);
    }
  };
  walk(root);
  assert.deepEqual(offenders, []);
});
