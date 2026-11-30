import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from './data/cities.ts';
import { SPECIES_SEED_LIST } from './data/species-seed-list.ts';
import type { EmergencySpeciesValues, SpeciesDraft, SpeciesValues } from './types.ts';

const snapshot = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./data/snapshots-previous-raw/${name}`, import.meta.url), 'utf8'));

const rawSpecies = snapshot('species.json') as { canonicalName: string }[];
const rawWeather = snapshot('weather.json') as Record<string, unknown>;

const EXPECTED: Record<string, string> = {
  tokyo: 'Hippocampus kuda',
  osaka: 'Octopus vulgaris',
  sapporo: 'Ursus arctos',
  reykjavik: 'Corvus corax',
  sydney: 'Phascolarctos cinereus',
  naha: 'Danaus plexippus',
  fukuoka: 'Bubo bubo',
};

test('seed list has 22 unique names matching species.json', () => {
  assert.equal(SPECIES_SEED_LIST.length, 22);
  assert.equal(new Set(SPECIES_SEED_LIST).size, 22);
  assert.deepEqual([...SPECIES_SEED_LIST].sort(), rawSpecies.map((s) => s.canonicalName).sort());
});

test('cities: 7 presets with the fixed species table and snapshot coverage', () => {
  assert.equal(CITIES.length, 7);
  for (const c of CITIES) {
    assert.equal(c.speciesName, EXPECTED[c.id]);
    assert.ok(SPECIES_SEED_LIST.includes(c.speciesName));
    assert.ok(c.id in rawWeather);
    assert.equal(rawSpecies.filter((s) => s.canonicalName === c.speciesName).length, 1);
  }
  assert.deepEqual(CITIES.map((c) => c.id).sort(), Object.keys(EXPECTED).sort());
});

test('SpeciesDraft and EmergencySpeciesValues carry null resolvedAtUtc', () => {
  const draft: SpeciesDraft = {
    scientificName: 'x', canonicalName: 'x', usageKey: 1, matchType: 'EXACT',
    klass: null, family: null, phylum: null, genus: null, resolvedAtUtc: null,
  };
  const emergency: EmergencySpeciesValues = draft;
  const committed: SpeciesValues = { ...draft, resolvedAtUtc: '2026-11-28T15:09:03Z' };
  assert.equal(emergency.resolvedAtUtc, null);
  assert.equal(typeof committed.resolvedAtUtc, 'string');
});
