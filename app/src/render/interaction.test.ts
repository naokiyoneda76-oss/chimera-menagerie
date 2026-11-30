import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, FeedSlices } from '../types.ts';
import { buildScene } from './scene3d.ts';
import {
  applyDrag, clampPolar, initialOrbit, isTap, orbitOffset, reactionPose, TapReaction,
  ORBIT_POLAR_MAX, ORBIT_POLAR_MIN, ORBIT_SENSITIVITY, REACTION_MS, REST_POSE,
} from './interaction.ts';

const DEG = Math.PI / 180;
const near = (a: number, b: number, eps = 1e-9): void => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

// ---- orbit ----
test('L70 orbit: sensitivity is 0.005 rad per pixel on both axes', () => {
  assert.equal(ORBIT_SENSITIVITY, 0.005);
  const s = applyDrag({ azimuth: 0, polar: 50 * DEG }, 100, 0);
  near(s.azimuth, -0.5);
  near(s.polar, 50 * DEG);
  near(applyDrag({ azimuth: 0, polar: 50 * DEG }, 0, 20).polar, 50 * DEG - 0.1);
});

test('L70 orbit: azimuth is free, polar is clamped to 20..75 degrees, the start view is inside the clamp', () => {
  near(ORBIT_POLAR_MIN, 20 * DEG);
  near(ORBIT_POLAR_MAX, 75 * DEG);
  const a = applyDrag(initialOrbit(), -100000, 0);
  assert.ok(a.azimuth > 100, 'azimuth is not limited or wrapped');
  near(applyDrag(initialOrbit(), 0, 100000).polar, 20 * DEG);
  near(applyDrag(initialOrbit(), 0, -100000).polar, 75 * DEG);
  near(clampPolar(0), 20 * DEG);
  near(clampPolar(Math.PI), 75 * DEG);
  const i = initialOrbit();
  assert.ok(i.polar >= ORBIT_POLAR_MIN && i.polar <= ORBIT_POLAR_MAX);
  near(i.azimuth, 37 * DEG);
});

test('L70 orbit: the camera offset keeps its distance and follows the angles; the view never goes below the horizon', () => {
  const o = orbitOffset({ azimuth: 0, polar: 90 * DEG }, 10);
  near(o[0], 0); near(o[1], 0, 1e-9); near(o[2], 10);
  for (const polar of [20, 45, 75]) for (const az of [0, 1, 4]) {
    const v = orbitOffset({ azimuth: az, polar: polar * DEG }, 7);
    near(Math.hypot(...v), 7);
    assert.ok(v[1] > 0);
  }
});

// ---- tap detection ----
test('L70 tap: under 8 px and under 350 ms at pointerup', () => {
  const d = { x: 100, y: 100, t: 1000 };
  assert.equal(isTap(d, { x: 100, y: 100, t: 1100 }), true);
  assert.equal(isTap(d, { x: 105, y: 105, t: 1349 }), true); // 7.07 px, 349 ms
  assert.equal(isTap(d, { x: 108, y: 100, t: 1100 }), false); // exactly 8 px
  assert.equal(isTap(d, { x: 100, y: 100, t: 1350 }), false); // exactly 350 ms
  assert.equal(isTap(d, { x: 160, y: 100, t: 1100 }), false); // a drag
  assert.equal(isTap(d, { x: 100, y: 100, t: 2000 }), false); // a long press
});

// ---- reaction ----
const sizes = { height: 2, width: 1 };

test('L70 reaction: fresh and wilted magnitudes (hop 0.06H / 0.02H, head lift 6 / 2 degrees, ripple radius 1.2W / 0.7W)', () => {
  const f = reactionPose(0.5, false, sizes);
  near(f.hop, 0.06 * 2);
  near(f.headLift, 6 * DEG);
  near(f.eyeScaleY, 1);
  const w = reactionPose(0.5, true, sizes);
  near(w.hop, 0.02 * 2);
  near(w.headLift, 2 * DEG);
  // Peak over the whole run, and the ripple's final radius.
  const peak = (wilted: boolean, key: 'hop' | 'headLift' | 'rippleRadius'): number =>
    Math.max(...Array.from({ length: 1000 }, (_, i) => reactionPose((i + 0.5) / 1000, wilted, sizes)[key]));
  near(peak(false, 'hop'), 0.12, 1e-5);
  near(peak(true, 'hop'), 0.04, 1e-5);
  near(peak(false, 'headLift'), 6 * DEG, 1e-5);
  near(peak(true, 'headLift'), 2 * DEG, 1e-5);
  assert.ok(peak(false, 'rippleRadius') <= 1.2 && peak(false, 'rippleRadius') > 1.19);
  assert.ok(peak(true, 'rippleRadius') <= 0.7 && peak(true, 'rippleRadius') > 0.69);
});

test('L70 reaction: blink closes and reopens, ripple grows and fades, rest pose outside the run', () => {
  assert.equal(reactionPose(0.01, false, sizes).eyeScaleY, 1);
  assert.ok(reactionPose(0.325, false, sizes).eyeScaleY <= 0.11);
  assert.equal(reactionPose(0.9, false, sizes).eyeScaleY, 1);
  const a = reactionPose(0.2, false, sizes);
  const b = reactionPose(0.8, false, sizes);
  assert.ok(b.rippleRadius > a.rippleRadius && b.rippleOpacity < a.rippleOpacity);
  assert.deepEqual(reactionPose(0, false, sizes), REST_POSE);
  assert.deepEqual(reactionPose(1, true, sizes), REST_POSE);
  assert.deepEqual(reactionPose(7, true, sizes), REST_POSE);
});

test('L70 reaction: the pose is a pure function of time, so repeated taps cannot add up', () => {
  const r = new TapReaction();
  assert.equal(r.start(1000), true);
  const at = (t: number) => r.pose(t, false, sizes);
  const first = at(1350);
  // Ten extra taps during the reaction are ignored and change nothing.
  for (let i = 0; i < 10; i++) assert.equal(r.start(1100 + i * 50), false);
  assert.deepEqual(at(1350), first);
  assert.deepEqual(first, reactionPose(350 / REACTION_MS, false, sizes));
  // Never exceeds the single-reaction maximum, however often it is asked.
  for (let t = 1000; t < 1000 + REACTION_MS; t += 7) assert.ok(at(t).hop <= 0.12 + 1e-9);
  // After the end it is idle and a new tap is accepted again.
  assert.deepEqual(at(1000 + REACTION_MS + 1), REST_POSE);
  assert.equal(r.active, false);
  assert.equal(r.start(5000), true);
});

// ---- boundary: the camera and the reaction are not in the scene description ----
test('L70 scene description: deterministic and free of camera and reaction data', () => {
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
  const model = generateCreature(slices, CITIES.find((c) => c.id === 'tokyo') as CityPreset);
  for (const health of ['fresh', 'wilted'] as const) {
    const a = JSON.stringify(buildScene(model, health));
    // Simulate user interaction state; it must not be able to change the description.
    applyDrag(initialOrbit(), 300, -200);
    new TapReaction().start(0);
    assert.equal(JSON.stringify(buildScene(model, health)), a);
    assert.ok(!/azimuth|polar|orbit|camera|reaction|hop\b|tap\b/i.test(a.replace(/"name":"[^"]*"/g, '')), 'no interaction keys in the description');
  }
  const src = readFileSync(new URL('./scene3d.ts', import.meta.url), 'utf8');
  assert.ok(!/interaction\.ts/.test(src), 'scene3d.ts does not import the interaction module');
  assert.ok(!/fixture/i.test(readFileSync(new URL('./interaction.ts', import.meta.url), 'utf8')), 'no fixture string in the new production module');
});
