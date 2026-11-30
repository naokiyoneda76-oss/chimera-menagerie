import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene } from './scene3d.ts';
import type { ScenePart } from './scene3d.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices: FeedSlices = {
  weather: { values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Hippocampus kuda Bleeker, 1852', canonicalName: 'Hippocampus kuda', usageKey: 1, matchType: 'EXACT', klass: 'Actinopterygii', family: 'Syngnathidae', phylum: 'Chordata', genus: 'Hippocampus', resolvedAtUtc: T },
    source: 'live',
    referenceTimeUtc: T,
  },
};
const base = (): CreatureModel => generateCreature(slices, tokyo);
const aura = (hasHalo: boolean): CreatureModel['aura'] => ({ size: 0.5, colorHeat: 0.5, hasHalo, tremorAmplitude: 2 });
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const rings = (parts: ScenePart[]): ScenePart[] => parts.filter((p) => p.name.startsWith('aura'));
const lum = (hex: string): number => 0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16);
const HEALTHS: HealthState[] = ['fresh', 'stale', 'emergency'];

test('same model and health give identical JSON, and it round-trips', () => {
  for (const h of HEALTHS) {
    const a = JSON.stringify(buildScene(base(), h));
    assert.equal(a, JSON.stringify(buildScene(base(), h)));
    assert.deepEqual(JSON.parse(a), buildScene(base(), h));
  }
});

test('aura: none when null, rings when fresh, halo only with hasHalo', () => {
  const m = base();
  assert.equal(rings(buildScene({ ...m, aura: null }, 'fresh').parts).length, 0);
  const plain = rings(buildScene({ ...m, aura: aura(false) }, 'fresh').parts);
  assert.ok(plain.length >= 1);
  assert.ok(!plain.some((p) => p.name === 'aura-halo'));
  const halo = rings(buildScene({ ...m, aura: aura(true) }, 'fresh').parts);
  assert.ok(halo.some((p) => p.name === 'aura-halo'));
  assert.ok(halo.every((p) => p.kind === 'torus'));
});

test('wilted: no aura, head tilt 0.18, eyes 0.35, group 0.93, darker and greyer', () => {
  const m = { ...base(), aura: aura(true) };
  const fresh = buildScene(m, 'fresh');
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = buildScene(m, h);
    assert.equal(rings(w.parts).length, 0);
    assert.equal(part(w.parts, 'head').rotation[0], 0.18);
    assert.ok(part(w.parts, 'head').position[1] < part(fresh.parts, 'head').position[1]);
    assert.equal(part(w.parts, 'eye-left').scale[1], 0.35);
    assert.equal(part(w.parts, 'eye-right').scale[1], 0.35);
    assert.equal(w.group.scale[1], 0.93);
    assert.equal(w.wilted, true);
    assert.equal(w.tremorAmplitude, 0);
    assert.ok(lum(part(w.parts, 'body').color) < lum(part(fresh.parts, 'body').color));
  }
  assert.equal(part(fresh.parts, 'head').rotation[0], 0);
  assert.equal(part(fresh.parts, 'eye-left').scale[1], 1);
  assert.equal(fresh.group.scale[1], 1);
  assert.equal(fresh.wilted, false);
  assert.equal(fresh.tremorAmplitude, 2);
  assert.ok(rings(fresh.parts).length > 0);
});

test('wilt colours move toward gray: channel spread shrinks', () => {
  const m = { ...base(), palettes: { ...base().palettes, body: { primary: '#ff2000', secondary: '#00ff40', accent: '#2040ff' } } };
  const spread = (hex: string): number => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return Math.max(...c) - Math.min(...c);
  };
  const f = part(buildScene(m, 'fresh').parts, 'body').color;
  const w = part(buildScene(m, 'stale').parts, 'body').color;
  assert.ok(spread(w) < spread(f));
});

test('headFamily variants differ and unknown falls back to head and eyes', () => {
  const m = base();
  const names = (headFamily: string): string => buildScene({ ...m, headFamily }, 'fresh').parts.map((p) => p.name + ':' + p.kind).join(',');
  const syn = names('Syngnathidae');
  const mam = names('Mammalia');
  const ave = names('Aves');
  const gen = names('Zzz');
  assert.equal(new Set([syn, mam, ave, gen]).size, 4);
  assert.ok(syn.includes('snout:cylinder') && syn.includes('crest'));
  assert.ok(mam.includes('ear-left') && mam.includes('ear-right'));
  assert.ok(ave.includes('beak:cone'));
  assert.ok(gen.includes('head:sphere') && gen.includes('eye-left') && !gen.includes('snout') && !gen.includes('beak') && !gen.includes('ear'));
  assert.equal(names(''), gen);
  const snout = part(buildScene({ ...m, headFamily: 'Syngnathidae' }, 'fresh').parts, 'snout');
  assert.ok(snout.position[2] > 0 && snout.rotation[0] > Math.PI / 2); // forward and downward
});

test('posture factors on body scale', () => {
  const m = { ...base(), bulk: 1 };
  const s = (posture: CreatureModel['posture']): number[] => part(buildScene({ ...m, posture }, 'fresh').parts, 'body').scale;
  assert.deepEqual(s('upright'), [1, 1.1, 1]);
  assert.deepEqual(s('neutral'), [1, 1, 1]);
  assert.deepEqual(s('hunched'), [1.07, 0.85, 1.07]);
});

test('head radius is 0.6x body and 22% embedded in the body top', () => {
  const m = { ...base(), bulk: 1.3, posture: 'neutral' as const };
  const { parts } = buildScene(m, 'fresh');
  const body = part(parts, 'body');
  const head = part(parts, 'head');
  const hr = head.params.radius;
  assert.ok(Math.abs(hr - 0.6 * 1.3) < 1e-3);
  const bodyTop = body.position[1] + body.scale[1];
  const headBottom = head.position[1] - hr;
  assert.ok(Math.abs((bodyTop - headBottom) / (2 * hr) - 0.22) < 1e-3);
});

test('limbs follow the model and animation params are derived', () => {
  const m = base();
  const legs = buildScene({ ...m, limbs: { type: 'long', count: 4, sailCount: 0 } }, 'fresh').parts.filter((p) => p.name.startsWith('leg-'));
  assert.equal(legs.length, 4);
  const sails = buildScene({ ...m, limbs: { type: 'sails', count: 2, sailCount: 5 } }, 'fresh').parts.filter((p) => p.name.startsWith('sail-'));
  assert.equal(sails.length, 5);
  assert.equal(buildScene({ ...m, mood: 'gloomy' }, 'fresh').breatheSeconds, 7);
  assert.equal(buildScene({ ...m, mood: 'electric' }, 'fresh').breatheSeconds, 2);
});
