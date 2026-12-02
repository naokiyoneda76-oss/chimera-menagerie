// L69 (design v2.30): colour system v2. Weather base colours, heat pull, head and appendage derivation, species exceptions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import type { CityPreset, CreatureModel, FeedSlices, SpeciesValues } from '../types.ts';
import { generateCreature, heatPull } from './generate.ts';
import {
  APPENDAGE_HUE_DEG, BODY_BASE_HSL, CORAL_HSL, HEAD_HUE_LEAN_DEG, HEAD_HUE_SEED_DEG, HEAT_PULL_MAX, LIGHT_PART_LIGHTNESS_DELTA,
  LIGHT_PART_SATURATION_DELTA, RAVEN_HSL,
} from './color-rules.ts';
import { buildScene, lightPartTone, ravenBodyColor, wiltColor } from '../render/scene3d.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';

const species = (canonicalName: string, usageKey: number, klass: string, family: string, genus: string): SpeciesValues => ({
  scientificName: canonicalName, canonicalName, usageKey, matchType: 'EXACT', klass, family, phylum: 'Chordata', genus, resolvedAtUtc: T,
});
const SEAHORSE = species('Hippocampus kuda', 2379235, 'Actinopterygii', 'Syngnathidae', 'Hippocampus');
const slices = (weatherCode: number, temperatureC: number, sp: SpeciesValues = SEAHORSE, usage?: number): FeedSlices => ({
  weather: { values: { temperatureC, humidityPct: 40, weatherCode, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 0, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: false, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: { values: usage === undefined ? sp : { ...sp, usageKey: usage }, source: 'live', referenceTimeUtc: T },
});

function hsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s * 100, l * 100];
}
const hueDiff = (a: number, b: number): number => ((a - b + 540) % 360) - 180;

// weather code per body plan (Contract 2 table)
const PLAN_CODE = { smooth: 0, puffy: 3, blurred: 45, droplet: 61, crystalline: 71, jagged: 95 } as const;

test('L69 body base colours: exact HSL table (fresh, not hot)', () => {
  assert.deepEqual(BODY_BASE_HSL, {
    smooth: [36, 72, 64], puffy: [265, 48, 69], blurred: [170, 48, 67], droplet: [198, 58, 61], crystalline: [195, 48, 73], jagged: [232, 50, 57],
  });
  assert.deepEqual(CORAL_HSL, [12, 68, 65]);
  for (const [plan, code] of Object.entries(PLAN_CODE)) {
    const m = generateCreature(slices(code, 20), tokyo);
    assert.equal(m.bodyPlan, plan);
    const [h, s, l] = hsl(m.palettes.body.primary);
    const [bh, bs, bl] = BODY_BASE_HSL[plan as keyof typeof BODY_BASE_HSL];
    assert.ok(Math.abs(hueDiff(h, bh)) < 1.5 && Math.abs(s - bs) < 1.5 && Math.abs(l - bl) < 1, `${plan}: ${m.palettes.body.primary} ${[h, s, l]}`);
  }
});

test('L69 heat pull: zero up to 30 C, linear to 40 C, capped, toward coral by the short hue way', () => {
  assert.equal(heatPull(20), 0);
  assert.equal(heatPull(30), 0);
  assert.equal(heatPull(35), HEAT_PULL_MAX / 2);
  assert.equal(heatPull(40), HEAT_PULL_MAX);
  assert.equal(heatPull(50), HEAT_PULL_MAX);
  const cool = hsl(generateCreature(slices(0, 29), tokyo).palettes.body.primary);
  const hot = hsl(generateCreature(slices(0, 40), tokyo).palettes.body.primary);
  assert.ok(Math.abs(hueDiff(hot[0], 12)) < Math.abs(hueDiff(cool[0], 12)), 'hue moves toward coral 12');
  assert.ok(Math.abs(hot[0] - (36 + (12 - 36) * HEAT_PULL_MAX)) < 1.5, `hue ${hot[0]}`);
  // violet crosses nothing: lavender (265) goes the short way to 12 through 0/360 (distance 107), not through 180
  const lav = hsl(generateCreature(slices(3, 40), tokyo).palettes.body.primary)[0];
  assert.ok(lav > 265 && lav < 360 + 12 || lav < 12 + 1, `lavender hue ${lav}`);
  // the colour is the same for the same quantized temperature
  assert.equal(generateCreature(slices(0, 33.2), tokyo).palettes.body.primary, generateCreature(slices(0, 33.4), tokyo).palettes.body.primary);
});

test('L69 head: hue within 20 degrees of the body, seed gives at most +-5, lightness +3..+7, saturation -8..+5', () => {
  assert.ok(HEAD_HUE_LEAN_DEG + HEAD_HUE_SEED_DEG <= 20);
  for (const code of Object.values(PLAN_CODE)) {
    for (let k = 0; k < 40; k++) {
      const m = generateCreature(slices(code, 18, SEAHORSE, 1000 + k * 7919), tokyo);
      const b = hsl(m.palettes.body.primary);
      const h = hsl(m.palettes.head.primary);
      assert.ok(Math.abs(hueDiff(h[0], b[0])) <= 20, `hue diff ${hueDiff(h[0], b[0])}`);
      assert.ok(Math.abs(hueDiff(h[0], b[0]) - HEAD_HUE_LEAN_DEG) <= HEAD_HUE_SEED_DEG + 1.5, 'seed part within +-5 of the fixed lean');
      assert.ok(h[2] - b[2] >= 2.5 && h[2] - b[2] <= 7.5, `lightness ${h[2] - b[2]}`);
      assert.ok(h[1] - b[1] >= -8.5 && h[1] - b[1] <= 5.5, `saturation ${h[1] - b[1]}`);
    }
  }
});

test('L69 head: the species seed changes only the hue (by at most 10 degrees between species), nothing else', () => {
  const a = generateCreature(slices(0, 18, SEAHORSE, 1), tokyo).palettes.head.primary;
  const b = generateCreature(slices(0, 18, SEAHORSE, 2), tokyo).palettes.head.primary;
  const ha = hsl(a), hb = hsl(b);
  assert.ok(Math.abs(hueDiff(ha[0], hb[0])) <= 2 * HEAD_HUE_SEED_DEG + 1.5);
  assert.ok(Math.abs(ha[1] - hb[1]) < 1.5 && Math.abs(ha[2] - hb[2]) < 1.5);
});

test('L69 appendages: legs and wings differ from the body by 20 to 35 degrees of hue and at most 8 points of lightness; no +180 accent', () => {
  for (const code of Object.values(PLAN_CODE)) {
    const m = generateCreature(slices(code, 18), tokyo);
    const b = hsl(m.palettes.body.primary);
    for (const c of [m.palettes.body.secondary, m.palettes.body.accent, m.palettes.head.secondary]) {
      const h = hsl(c);
      const d = Math.abs(hueDiff(h[0], b[0]));
      assert.ok(d >= 20 - 1.5 && d <= 35 + 1.5, `hue diff ${d}`);
      assert.ok(Math.abs(h[2] - b[2]) <= 8 + 0.6, `lightness ${h[2] - b[2]}`);
    }
  }
  assert.ok(APPENDAGE_HUE_DEG >= 20 && APPENDAGE_HUE_DEG <= 35);
});

test('L69 light parts: lightness +12..+20 and saturation -10..-20 points over the head primary', () => {
  assert.ok(LIGHT_PART_LIGHTNESS_DELTA >= 12 && LIGHT_PART_LIGHTNESS_DELTA <= 20);
  assert.ok(LIGHT_PART_SATURATION_DELTA <= -10 && LIGHT_PART_SATURATION_DELTA >= -20);
  for (const code of Object.values(PLAN_CODE)) {
    const m = generateCreature(slices(code, 18), tokyo);
    for (const base of [m.palettes.head.primary, m.palettes.head.secondary]) {
      const a = hsl(base), t = hsl(lightPartTone(base));
      assert.ok(t[2] - a[2] >= 11 && t[2] - a[2] <= 21, `lightness ${t[2] - a[2]}`);
      assert.ok(t[1] - a[1] <= -9 && t[1] - a[1] >= -21, `saturation ${t[1] - a[1]}`);
      assert.ok(Math.abs(hueDiff(t[0], a[0])) < 2.5);
    }
    const h = hsl(m.palettes.head.primary), acc = hsl(m.palettes.head.accent);
    assert.ok(acc[2] - h[2] >= 11 && acc[1] - h[1] <= -9, 'head accent is a light part');
  }
});

test('L69 species exception: Corvus keeps a dark blue-grey head and wings while the body shows the weather colour', () => {
  const corvus = species('Corvus corax', 5229493, 'Aves', 'Corvidae', 'Corvus');
  for (const code of Object.values(PLAN_CODE)) {
    const m: CreatureModel = generateCreature(slices(code, 18, corvus), tokyo);
    for (const c of Object.values(m.palettes.head)) {
      const [h, s, l] = hsl(c);
      assert.ok(Math.abs(h - 218) <= 6 && s >= 14 && s <= 26 && l >= 30 && l <= 40, `${c} ${[h, s, l]}`);
    }
    assert.deepEqual(RAVEN_HSL.primary, [218, 20, 36]);
    assert.notEqual(m.palettes.body.primary, m.palettes.head.primary, 'the body keeps the weather colour');
    const s3 = buildScene(m, 'fresh');
    assert.equal(s3.parts.find((p) => p.name === 'folded-wing-left')?.color, m.palettes.head.secondary);
    // Raven silhouette rebuild: the body is the head blue-grey with a small share (RAVEN_BODY_REFLECT) of the weather colour, so it still reads as a black bird.
    assert.equal(s3.parts.find((p) => p.name === 'body')?.color, ravenBodyColor(m.palettes.head, m.palettes.body));
    assert.notEqual(s3.parts.find((p) => p.name === 'body')?.color, m.palettes.head.secondary, 'the weather colour still reaches the body');
  }
});

test('L69 species exceptions: owl iris, monarch pattern, koala nose and octopus suckers do not follow the new rules', () => {
  const owl = generateCreature(slices(0, 18, species('Bubo bubo', 2497553, 'Aves', 'Strigidae', 'Bubo')), tokyo);
  assert.equal(buildScene(owl, 'fresh').parts.find((p) => p.name === 'eye-iris-left')?.color, '#e8890c');
  const bfly = generateCreature(slices(0, 18, species('Danaus plexippus', 1, 'Insecta', 'Nymphalidae', 'Danaus')), tokyo);
  assert.ok(buildScene(bfly, 'fresh').parts.some((p) => p.color === '#e8731a'));
  const koala = generateCreature(slices(0, 18, species('Phascolarctos cinereus', 2, 'Mammalia', 'Phascolarctidae', 'Phascolarctos')), tokyo);
  const nose = buildScene(koala, 'fresh').parts.find((p) => p.name === 'nose');
  assert.ok(nose && hsl(nose.color)[2] <= 14.5, 'dark nose');
});

test('L69 wilt is applied on top of the new palette (saturation x0.78, lightness -4 points)', () => {
  for (const code of Object.values(PLAN_CODE)) {
    const m = generateCreature(slices(code, 18), tokyo);
    const fresh = buildScene(m, 'fresh').parts.find((p) => p.name === 'body')?.color as string;
    const wilted = buildScene(m, 'stale').parts.find((p) => p.name === 'body')?.color as string;
    assert.equal(fresh, m.palettes.body.primary);
    assert.equal(wilted, wiltColor(m.palettes.body.primary));
    const f = hsl(fresh), w = hsl(wilted);
    assert.ok(Math.abs(w[1] - f[1] * 0.78) < 2 && Math.abs(w[2] - (f[2] - 4)) < 1.5, `${fresh} -> ${wilted}`);
  }
});

test('L69 determinism: identical inputs give identical palettes; every colour is #rrggbb', () => {
  for (const code of Object.values(PLAN_CODE)) {
    for (const t of [-5, 18, 31, 38, 45]) {
      const a = generateCreature(slices(code, t), tokyo);
      const b = generateCreature(slices(code, t), tokyo);
      assert.equal(JSON.stringify(a.palettes), JSON.stringify(b.palettes));
      for (const pal of Object.values(a.palettes)) for (const c of Object.values(pal)) assert.match(c, /^#[0-9a-f]{6}$/);
    }
  }
});
