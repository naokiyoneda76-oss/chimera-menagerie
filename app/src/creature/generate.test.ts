import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import type { CityPreset, FeedSlices, SpeciesValues } from '../types.ts';
import { normalizeSpecies } from '../feeds/species.ts';
import { generateCreature } from './generate.ts';
import { deriveIntegratedSeed, deriveSeismicSeed, deriveSpeciesSeed, deriveWeatherSeed, mulberry32 } from './seed.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';

const baseSpecies: SpeciesValues = {
  scientificName: 'Hippocampus kuda Bleeker, 1852',
  canonicalName: 'Hippocampus kuda',
  usageKey: 2379235,
  matchType: 'EXACT',
  klass: 'Actinopterygii',
  family: 'Syngnathidae',
  phylum: 'Chordata',
  genus: 'Hippocampus',
  resolvedAtUtc: T,
};

const makeSlices = (): FeedSlices => ({
  weather: {
    values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T },
    source: 'live',
    referenceTimeUtc: T,
  },
  seismic: {
    values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: false, generatedAtUtc: T },
    source: 'live',
    referenceTimeUtc: T,
  },
  species: { values: { ...baseSpecies }, source: 'live', referenceTimeUtc: T },
});

const json = (x: unknown): string => JSON.stringify(x);
const weatherParts = (m: ReturnType<typeof generateCreature>): string =>
  json([m.bodyPlan, m.bulk, m.posture, m.postureTiltDeg, m.mood, m.limbs, m.pattern, m.palettes.body]);
const headParts = (m: ReturnType<typeof generateCreature>): string => json([m.headFamily, m.displayName]);
const auraParts = (m: ReturnType<typeof generateCreature>): string => json([m.aura, m.palettes.aura]);

test('mulberry32 is deterministic and in [0, 1)', () => {
  const a = mulberry32(123);
  const b = mulberry32(123);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('seed quantization: same bucket gives the same seed, boundaries go to the higher bucket', () => {
  const w = makeSlices().weather.values;
  assert.equal(deriveWeatherSeed(w), deriveWeatherSeed({ ...w, temperatureC: 20.4, humidityPct: 62, windSpeedKmh: 29.9 }));
  assert.notEqual(deriveWeatherSeed(w), deriveWeatherSeed({ ...w, windSpeedKmh: 30 }));
  assert.equal(deriveWeatherSeed({ ...w, windSpeedKmh: 10 }), deriveWeatherSeed({ ...w, windSpeedKmh: 29 }));
  assert.notEqual(deriveWeatherSeed({ ...w, windSpeedKmh: 9.99 }), deriveWeatherSeed({ ...w, windSpeedKmh: 10 }));
  assert.notEqual(deriveWeatherSeed({ ...w, precipitationMm: 2 }), deriveWeatherSeed({ ...w, precipitationMm: 2.1 }));
  assert.equal(deriveWeatherSeed({ ...w, precipitationMm: 0.1 }), deriveWeatherSeed({ ...w, precipitationMm: 2 }));
  const s = makeSlices().seismic.values;
  assert.equal(deriveSeismicSeed(s), deriveSeismicSeed({ ...s, eventCount: 6, maxMagnitude: 5.62 }));
  assert.notEqual(deriveSeismicSeed(s), deriveSeismicSeed({ ...s, eventCount: 11 }));
  assert.notEqual(deriveSeismicSeed({ ...s, eventCount: 0, maxMagnitude: null }), deriveSeismicSeed({ ...s, eventCount: 0, maxMagnitude: 0 }));
});

test('species seed depends only on usageKey and canonicalName', () => {
  const sp = makeSlices().species.values;
  assert.equal(deriveSpeciesSeed(sp), deriveSpeciesSeed({ ...sp, klass: null, genus: null, family: null }));
  assert.notEqual(deriveSpeciesSeed(sp), deriveSpeciesSeed({ ...sp, usageKey: 1 }));
  assert.notEqual(deriveSpeciesSeed(sp), deriveSpeciesSeed({ ...sp, canonicalName: 'Other name' }));
});

test('2.5 determinism: identical inputs give byte-identical models', () => {
  const a = generateCreature(makeSlices(), tokyo);
  const b = generateCreature(makeSlices(), tokyo);
  assert.equal(json(a), json(b));
  assert.match(a.specimenId, /^[0-9a-f]{8}$/);
  assert.equal(a.specimenId, deriveIntegratedSeed(makeSlices()));
});

test('2.6 independence: weather-only change leaves aura and head shape identical (L69: the head colour follows the body)', () => {
  const base = generateCreature(makeSlices(), tokyo);
  const s = makeSlices();
  s.weather.values = { ...s.weather.values, temperatureC: -5, humidityPct: 95, weatherCode: 95, windSpeedKmh: 70, windDirectionDeg: 200, precipitationMm: 9 };
  const m = generateCreature(s, tokyo);
  assert.notEqual(weatherParts(m), weatherParts(base));
  assert.equal(json(m.aura), json(base.aura));
  assert.equal(json(m.palettes.aura), json(base.palettes.aura));
  assert.equal(headParts(m), headParts(base));
  assert.notEqual(json(m.palettes.head), json(base.palettes.head), 'L69: the head colour is derived from the body colour');
});

test('2.6 independence: seismic-only change leaves body/limbs/pattern and head identical', () => {
  const base = generateCreature(makeSlices(), tokyo);
  const s = makeSlices();
  s.seismic.values = { ...s.seismic.values, eventCount: 30, maxMagnitude: 7.9, anyTsunami: true };
  const m = generateCreature(s, tokyo);
  assert.notEqual(auraParts(m), auraParts(base));
  assert.equal(weatherParts(m), weatherParts(base));
  assert.equal(headParts(m), headParts(base));
  assert.equal(json(m.palettes.head), json(base.palettes.head));
});

test('2.6 independence: species-only change leaves body/limbs/pattern and aura identical', () => {
  const base = generateCreature(makeSlices(), tokyo);
  const s = makeSlices();
  s.species.values = { ...baseSpecies, canonicalName: 'Corvus corax', usageKey: 5229493, klass: 'Aves', family: 'Corvidae', genus: 'Corvus' };
  const m = generateCreature(s, tokyo);
  assert.notEqual(headParts(m), headParts(base));
  assert.equal(weatherParts(m), weatherParts(base));
  assert.equal(auraParts(m), auraParts(base));
});

test('2.7 empty seismic feed gives aura null', () => {
  const s = makeSlices();
  s.seismic.values = { eventCount: 0, maxMagnitude: null, anyTsunami: false, generatedAtUtc: T };
  assert.equal(generateCreature(s, tokyo).aura, null);
  assert.notEqual(generateCreature(makeSlices(), tokyo).aura, null);
});

test('aura reflects magnitude, tsunami and event count', () => {
  const s = makeSlices();
  s.seismic.values = { eventCount: 25, maxMagnitude: 8, anyTsunami: true, generatedAtUtc: T };
  const aura = generateCreature(s, tokyo).aura;
  assert.ok(aura);
  assert.equal(aura.hasHalo, true);
  assert.equal(aura.colorHeat, 1);
  assert.ok(aura.size > 0 && aura.tremorAmplitude > 0);
});

test('natural posture follows temperature (no wilt in the model)', () => {
  const s = makeSlices();
  s.weather.values = { ...s.weather.values, temperatureC: -3 };
  assert.equal(generateCreature(s, tokyo).posture, 'hunched');
  s.weather.values = { ...s.weather.values, temperatureC: 30 };
  assert.equal(generateCreature(s, tokyo).posture, 'upright');
});

test('body plan, limbs and pattern follow the stitching map', () => {
  const s = makeSlices();
  s.weather.values = { ...s.weather.values, weatherCode: 95, windSpeedKmh: 5, precipitationMm: 0 };
  let m = generateCreature(s, tokyo);
  assert.equal(m.bodyPlan, 'jagged');
  assert.equal(m.limbs.type, 'stubby');
  assert.equal(m.pattern, 'plain');
  s.weather.values = { ...s.weather.values, weatherCode: 71, windSpeedKmh: 65, precipitationMm: 3 };
  m = generateCreature(s, tokyo);
  assert.equal(m.bodyPlan, 'crystalline');
  assert.equal(m.limbs.type, 'wings');
  assert.equal(m.pattern, 'stripes');
});

test('2.8 missing class rank falls back to family, then phylum, never blank', () => {
  const s = makeSlices();
  s.species.values = { ...baseSpecies, klass: null };
  assert.equal(generateCreature(s, tokyo).headFamily, 'Syngnathidae');
  s.species.values = { ...baseSpecies, klass: null, family: null };
  assert.equal(generateCreature(s, tokyo).headFamily, 'Chordata');
  s.species.values = { ...baseSpecies, klass: null, family: 'Unknownidae', phylum: 'Chordata' };
  assert.equal(generateCreature(s, tokyo).headFamily, 'Unknownidae');
  s.species.values = { ...baseSpecies, klass: null, family: null, phylum: null };
  assert.equal(generateCreature(s, tokyo).headFamily, 'Generic');
  s.species.values = { ...baseSpecies, klass: '' };
  assert.notEqual(generateCreature(s, tokyo).headFamily.trim(), '');
});

test('2.9 display name uses genus, else canonicalName, plus city label', () => {
  const s = makeSlices();
  assert.equal(generateCreature(s, tokyo).displayName, 'Hippocampus Tokyo');
  s.species.values = { ...baseSpecies, genus: null };
  assert.equal(generateCreature(s, tokyo).displayName, 'Hippocampus kuda Tokyo');
});

test('palettes are per part, not shared', () => {
  const m = generateCreature(makeSlices(), tokyo);
  const { body, head, aura } = m.palettes;
  assert.notEqual(body.primary, head.primary);
  assert.notEqual(body.primary, aura.primary);
  assert.notEqual(head.primary, aura.primary);
  for (const c of [body, head, aura]) {
    for (const v of Object.values(c)) assert.match(v, /^#[0-9a-f]{6}$/);
  }
});

test('wind direction sectors set posture tilt (sin of sector angle, 12 deg max)', () => {
  const s = makeSlices();
  const tilt = (deg: number): number => {
    s.weather.values = { ...s.weather.values, windDirectionDeg: deg };
    return generateCreature(s, tokyo).postureTiltDeg;
  };
  assert.equal(tilt(0), 0);
  assert.equal(tilt(359), 0);
  assert.equal(tilt(22), 0);
  assert.equal(tilt(23), 8.5);
  assert.equal(tilt(90), 12);
  assert.equal(tilt(180), 0);
  assert.equal(tilt(270), -12);
});

test('mood thresholds', () => {
  const s = makeSlices();
  const mood = (temperatureC: number, humidityPct: number) => {
    s.weather.values = { ...s.weather.values, temperatureC, humidityPct };
    return generateCreature(s, tokyo).mood;
  };
  assert.equal(mood(28, 60), 'electric');
  assert.equal(mood(28, 50), 'bright');
  assert.equal(mood(20, 80), 'gloomy');
  assert.equal(mood(3, 40), 'gloomy');
  assert.equal(mood(18, 40), 'bright');
  assert.equal(mood(12, 40), 'calm');
});

test('bulk stays within bounds and grows with temperature', () => {
  const s = makeSlices();
  const bulk = (temperatureC: number, humidityPct: number): number => {
    s.weather.values = { ...s.weather.values, temperatureC, humidityPct };
    return generateCreature(s, tokyo).bulk;
  };
  assert.equal(bulk(-10, 0), 0.8);
  assert.equal(bulk(40, 100), 1.3);
  assert.ok(bulk(30, 50) > bulk(0, 50));
});

test('non-null magnitude with zero events keeps the aura but no tremor', () => {
  const s = makeSlices();
  s.seismic.values = { eventCount: 0, maxMagnitude: 4.5, anyTsunami: false, generatedAtUtc: T };
  const aura = generateCreature(s, tokyo).aura;
  assert.ok(aura);
  assert.equal(aura.tremorAmplitude, 0);
});

test('emergency species values produce a non-blank head family', () => {
  const s = makeSlices();
  s.species.values = { ...baseSpecies, klass: null, family: null, phylum: null, genus: null };
  const m = generateCreature(s, tokyo);
  assert.equal(m.headFamily, 'Generic');
  assert.ok(m.displayName.endsWith(' Tokyo'));
});

test('L41 headFamilyOf: GBIF-shaped records of the 7 preset species give the expected head family', () => {
  // Real GBIF species/match shapes (class and family), passed through the live-path normalizer.
  const gbif: Record<string, [string, string, string, string, string]> = {
    tokyo: ['Hippocampus kuda', 'Actinopterygii', 'Syngnathidae', 'Chordata', 'Hippocampus'],
    osaka: ['Octopus vulgaris', 'Cephalopoda', 'Octopodidae', 'Mollusca', 'Octopus'],
    sapporo: ['Ursus arctos', 'Mammalia', 'Ursidae', 'Chordata', 'Ursus'],
    fukuoka: ['Bubo bubo', 'Aves', 'Strigidae', 'Chordata', 'Bubo'],
    naha: ['Danaus plexippus', 'Insecta', 'Nymphalidae', 'Arthropoda', 'Danaus'],
    reykjavik: ['Corvus corax', 'Aves', 'Corvidae', 'Chordata', 'Corvus'],
    sydney: ['Phascolarctos cinereus', 'Mammalia', 'Phascolarctidae', 'Chordata', 'Phascolarctos'],
  };
  const expected: Record<string, string> = {
    tokyo: 'Syngnathidae', osaka: 'Octopodidae', sapporo: 'Mammalia', fukuoka: 'Aves', naha: 'Insecta', reykjavik: 'Aves', sydney: 'Mammalia',
  };
  for (const [id, [name, klass, family, phylum, genus]] of Object.entries(gbif)) {
    const city = CITIES.find((c) => c.id === id) as CityPreset;
    assert.equal(city.speciesName, name);
    const draft = normalizeSpecies({ scientificName: name, canonicalName: name, usageKey: 1, matchType: 'EXACT', class: klass, family, phylum, genus });
    const s = makeSlices();
    s.species.values = { ...draft, resolvedAtUtc: T };
    assert.equal(generateCreature(s, city).headFamily, expected[id], id);
  }
});

test('L41 headFamilyOf: unknown family keeps the klass -> family -> phylum fallback', () => {
  const s = makeSlices();
  s.species.values = { ...baseSpecies, family: 'Unknownidae', klass: 'Reptilia' };
  assert.equal(generateCreature(s, tokyo).headFamily, 'Reptilia');
  s.species.values = { ...baseSpecies, family: 'Unknownidae', klass: 'Cephalopoda' };
  assert.equal(generateCreature(s, tokyo).headFamily, 'Cephalopoda');
});
