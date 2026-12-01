import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import {
  SEAHORSE_FULLNESS_RESPONSE, seahorseFullness, SEAHORSE_HEIGHT_PER_BODY, SEAHORSE_SPINE, SEAHORSE_NECK_BASE, SEAHORSE_SPINE_SEGMENTS, SEAHORSE_SNOUT_PITCH_RAD, MOTION_FRESH, MOTION_WILTED,
  advanceMotionTime, buildScene, clampMotion, crownShade, deformSeahorseSpine, headShade, motionRates, mouthInnerColor, seahorseFullnessWeight, seahorseIdle,
  spineMotionOf, wiltColor, WILT_EYE_SCALE_Y, WILT_LID_RADIUS_MULT, WILT_DROOP_DEG,
} from './scene3d.ts';
import type { ScenePart, Vec3 } from './scene3d.ts';

// The seahorse is ONE continuous swept tube (design v2.32). These tests pin that spine: continuity, weather radii, posture lean, the single
// droop bend, anchored accessories and the presentation motion helpers. The renderer (three) is not importable in node: its wiring is checked
// on the source text, and the motion math it calls is tested here as pure functions.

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
const SEA = (health: HealthState = 'fresh', o: Partial<CreatureModel> = {}): ReturnType<typeof buildScene> =>
  buildScene({ ...base(), bulk: 1, posture: 'neutral', postureTiltDeg: 0, headFamily: 'Syngnathidae', aura: null, ...o }, health);
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;
const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
const sub = (a: readonly number[], b: readonly number[]): Vec3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const len = (a: readonly number[]): number => Math.hypot(a[0]!, a[1]!, a[2]!);
const PER = SEAHORSE_SPINE_SEGMENTS / (SEAHORSE_SPINE.length - 1); // rings per control interval (8)
const unitOf = (s: ReturnType<typeof buildScene>): number => part(s.parts, 'body').params.spineUnit!;
// The ring centres and radii of the body tube in world units (the mesh factor k is multiplied back in).
const rings = (s: ReturnType<typeof buildScene>): { p: Vec3; r: number }[] => {
  const b = part(s.parts, 'body');
  const k = b.scale[0];
  return (b.points as Vec3[]).map((p, j) => ({ p: [p[0] * k, p[1] * k, p[2] * k] as Vec3, r: b.radiusProfile![j]!.radius * k }));
};
const ringAt = (s: ReturnType<typeof buildScene>, index: number): { p: Vec3; r: number } => rings(s)[Math.round(index * PER)]!;
const tangentAt = (s: ReturnType<typeof buildScene>, index: number): Vec3 => {
  const rs = rings(s);
  const j = Math.round(index * PER);
  return sub(rs[Math.min(rs.length - 1, j + 4)]!.p, rs[Math.max(0, j - 4)]!.p); // half a control interval each way (less rounding noise)
};
// Pitch (down, about x) of the spine tangent in the y-z plane.
const pitchAt = (s: ReturnType<typeof buildScene>, index: number): number => {
  const t = tangentAt(s, index);
  return Math.atan2(-t[1], t[2]);
};
const world = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 =>
  p.group === 'head' ? [s.headGroup.pivot[0] + p.position[0], s.headGroup.pivot[1] + p.position[1], s.headGroup.pivot[2] + p.position[2]] : p.position;
// Signed distance from a point to the nearest swept sphere of the body tube (about the skin distance).
const skinGap = (s: ReturnType<typeof buildScene>, w: readonly number[]): number => Math.min(...rings(s).map((q) => len(sub(w, q.p)) - q.r));

test('seahorse body is ONE continuous variable-radius tube named body: uniform mesh factor, aligned profile, no separate neck, tail, head or snout parts', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const tubes = s.parts.filter((p) => p.kind === 'tube' && p.params.spineUnit !== undefined);
    assert.equal(tubes.length, 1);
    const b = tubes[0]!;
    assert.equal(b.name, 'body');
    assert.equal(b.group, undefined, 'the spine is in the world group');
    assert.deepEqual(b.position, [0, 0, 0]);
    assert.deepEqual(b.rotation, [0, 0, 0]);
    assert.ok(b.scale[0] > 0 && b.scale[0] === b.scale[1] && b.scale[1] === b.scale[2], 'one uniform factor');
    assert.equal(b.points!.length, SEAHORSE_SPINE_SEGMENTS + 1);
    assert.equal(b.radiusProfile!.length, b.points!.length, 'profile entry j belongs to point j');
    assert.equal(b.radiusProfile![0]!.t, 0);
    assert.equal(b.radiusProfile![b.radiusProfile!.length - 1]!.t, 1);
    for (let j = 1; j < b.radiusProfile!.length; j++) assert.ok(b.radiusProfile![j]!.t > b.radiusProfile![j - 1]!.t, 'arc length strictly increases');
    assert.equal(b.params.tubularSegments, undefined, 'no tessellation override: the renderer keeps its own ring and side counts');
    assert.equal(b.params.radialSegments, undefined);
    for (const gone of ['neck', 'tail', 'tail-tip', 'head', 'cheek', 'muzzle', 'snout']) assert.ok(!s.parts.some((p) => p.name === gone), `${gone} is part of the spine now`);
    assert.equal(s.parts.filter((p) => p.kind === 'tube' && p.group === undefined).length, 1, 'no other world tube');
  }
});

test('the sweep is continuous from tail tip to snout: bounded ring spacing and turn, and the control radii are met at every knot', () => {
  const s = SEA();
  const u = unitOf(s);
  const rs = rings(s);
  for (let j = 1; j < rs.length; j++) assert.ok(len(sub(rs[j]!.p, rs[j - 1]!.p)) < 0.2 * u, `ring ${j} spacing`);
  let worst = 0;
  for (let j = 1; j < rs.length - 1; j++) {
    const a = sub(rs[j]!.p, rs[j - 1]!.p);
    const c = sub(rs[j + 1]!.p, rs[j]!.p);
    worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, (a[0] * c[0] + a[1] * c[1] + a[2] * c[2]) / (len(a) * len(c))))));
  }
  assert.ok(deg(worst) < 40, `largest turn between rings ${deg(worst)} deg`);
  // At every control knot the radius is the source radius times the scale (fullness 1 for a neutral bulk 1 creature).
  SEAHORSE_SPINE.forEach((c, i) => near(ringAt(s, i).r, c[3] * u, 2e-3 * u + 1e-3, `knot ${i}`));
  // Anatomical order: tail tip (smallest, near the ground), coil, pear body (widest), neck (narrower), head (wider), tube snout (narrow, last, most forward).
  const idx = (i: number): { p: Vec3; r: number } => ringAt(s, i);
  assert.ok(idx(0).r < idx(4).r && idx(4).r < idx(7).r && idx(7).r < idx(10).r, 'tail grows into the body');
  assert.ok(idx(10).r > idx(13).r && idx(13).r > idx(16).r && idx(18).r > idx(16).r && idx(24).r < idx(18).r, 'body, neck, head, snout');
  assert.ok(idx(0).p[1] < idx(10).p[1] && idx(10).p[1] < idx(13).p[1] && idx(13).p[1] < idx(17).p[1], 'rises from the tail to the head');
  assert.ok(idx(24).p[2] > idx(18).p[2] && idx(18).p[2] > idx(10).p[2], 'the snout points forward');
  const floor = Math.min(...rs.map((q) => q.p[1] - q.r));
  near(floor, 0, 0.03 * u, 'the tail coil rests on the ground');
});

test('weather bulk is the fullness of the middle radii, blended to the unchanged ends; the bookkeeping factor is the old horizontal scale; height does not follow bulk', () => {
  const ref = SEA('fresh', { bulk: 1 });
  for (const bulk of [0.8, 1.15, 1.3]) {
    const s = SEA('fresh', { bulk });
    const u = unitOf(s);
    near(u, unitOf(ref), 1e-9, 'unit');
    assert.equal(s.framing.height, ref.framing.height, 'the framing does not follow bulk');
    near(part(s.parts, 'body').scale[0], bulk, 1e-9, 'the uniform mesh factor is the old horizontal scale (bulk x posture width)');
    for (const i of [0, 1, 2, 3, 4, 5, 6, 14, 16, 18, 20, 24]) near(ringAt(s, i).r, ringAt(ref, i).r, 1e-3, `end knot ${i} unchanged`);
    const F = 1 + SEAHORSE_FULLNESS_RESPONSE * (bulk - 1); // the weather moves the middle radii 30% as far as the old body scale
    near(seahorseFullness(bulk), F, 1e-12);
    near(ringAt(s, 10).r, F * 1.0 * u, 2e-3, 'widest point follows the attenuated bulk');
    near(ringAt(s, 9).r, F * 0.9 * u, 2e-3);
    near(ringAt(s, 11).r, F * 0.92 * u, 2e-3);
    // In between, the weight blends smoothly: 0 at the ends, 1 over the middle.
    for (const i of [7, 8, 12, 13]) {
      const w = seahorseFullnessWeight(i);
      assert.ok(w > 0 && w < 1, `blend at ${i}`);
      near(ringAt(s, i).r, SEAHORSE_SPINE[i]![3] * u * (1 + (F - 1) * w), 2e-3, `blend knot ${i}`);
    }
  }
  assert.deepEqual([6, 9, 10, 11, 14].map(seahorseFullnessWeight), [0, 1, 1, 1, 0]);
  // Posture: width x1.07 and height x0.85 when hunched, height x1.1 when upright.
  const hunched = SEA('fresh', { posture: 'hunched' });
  near(unitOf(hunched) / unitOf(ref), 0.85, 1e-3);
  near(ringAt(hunched, 10).r / unitOf(hunched), seahorseFullness(1.07), 2e-3);
  near(part(hunched.parts, 'body').scale[0], 1.07, 1e-9);
  near(unitOf(SEA('fresh', { posture: 'upright' })) / unitOf(ref), 1.1, 1e-3);
});

test('posture lean: the spine leans by postureTiltDeg from the body base to the neck base and stays leaned; the tail does not move', () => {
  const flat = SEA('fresh', { postureTiltDeg: 0 });
  const lean = SEA('fresh', { postureTiltDeg: 12 });
  const ang = (s: ReturnType<typeof buildScene>, a: number, b: number): number => {
    const d = sub(ringAt(s, b).p, ringAt(s, a).p);
    return Math.atan2(d[1], d[0]);
  };
  for (const i of [0, 2, 4, 6]) near(len(sub(ringAt(lean, i).p, ringAt(flat, i).p)), 0, 1e-3, `tail knot ${i} unmoved`);
  near(deg(ang(lean, 14, 17) - ang(flat, 14, 17)), 12, 0.05, 'neck and head leaned by the full posture angle');
  // The lean grows smoothly along the body (no overshoot past the posture angle).
  const grow = [[7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13]].map(([a, b]) => deg(ang(lean, a!, b!) - ang(flat, a!, b!)));
  for (let i = 1; i < grow.length; i++) assert.ok(grow[i]! > grow[i - 1]!, `lean grows along the body: ${grow.join(', ')}`);
  assert.ok(grow[0]! > 0 && grow[grow.length - 1]! < 12.05, `no overshoot: ${grow.join(', ')}`);
  assert.ok(lean.headGroup.pivot[0] < flat.headGroup.pivot[0], 'the head leans toward -x like the old body tilt');
  // The pivot is the neck base of the leaned spine.
  const q = ringAt(lean, SEAHORSE_NECK_BASE).p;
  assert.ok(len(sub(q, lean.headGroup.pivot)) < 2e-3);
  assert.equal(lean.framing.height <= flat.framing.height + 1e-9, true);
});

test('droop: the species angle (7 deg) bends the head-side spine once, smoothly; the head group keeps rest tilt 0 and the angle stays in the wilt metadata', () => {
  const f = SEA('fresh');
  assert.equal(f.headGroup.tilt, 0);
  assert.equal(f.wilt, null);
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = SEA(h);
    assert.equal(w.headGroup.tilt, 0, 'no second angle on the group');
    assert.equal(w.headGroup.baseTilt, f.headGroup.baseTilt);
    near(w.wilt!.headTilt, rad(WILT_DROOP_DEG.seahorse), 1e-9, 'metadata keeps the requested angle');
    near(w.headGroup.baseTilt, SEAHORSE_SNOUT_PITCH_RAD, 1e-4, 'base tilt is the rest snout pitch');
    // The rigid head (snout end) is bent forward and down by exactly the droop angle: not 0 and not doubled.
    near(deg(pitchAt(w, 23) - pitchAt(f, 23)), WILT_DROOP_DEG.seahorse, 0.05, `${h} snout pitch change`);
    near(deg(pitchAt(w, 19) - pitchAt(f, 19)), WILT_DROOP_DEG.seahorse, 0.05, `${h} head pitch change`);
    // Below the neck base nothing bends; the bend grows smoothly between the neck base and the head.
    near(deg(pitchAt(w, 8) - pitchAt(f, 8)), 0, 0.05, 'body unchanged');
    const d = [13.5, 14, 15, 16].map((i) => deg(pitchAt(w, i) - pitchAt(f, i)));
    for (let i = 1; i < d.length; i++) assert.ok(d[i]! > d[i - 1]!, `bend grows toward the head: ${d.join(', ')}`);
    assert.ok(d[0]! >= 0 && d[d.length - 1]! < WILT_DROOP_DEG.seahorse, `still below the droop angle at index 16: ${d.join(', ')}`);
    for (const i of [17, 17.5, 18, 20, 22]) near(deg(pitchAt(w, i) - pitchAt(f, i)), WILT_DROOP_DEG.seahorse, 0.15, `rigid head at ${i}`); // no overshoot past the droop angle
    // The accessories turn with the head: the vectors between head parts are the fresh ones rotated by the same angle (after the uniform wilt scale).
    const ratio = unitOf(w) / unitOf(f);
    const a = rad(WILT_DROOP_DEG.seahorse);
    const ref = world(f, part(f.parts, 'snout-lip'));
    const refW = world(w, part(w.parts, 'snout-lip'));
    for (const name of ['eye-left', 'eye-right', 'crest-0', 'crest-4', 'spot-head-0']) {
      const pf = sub(world(f, part(f.parts, name)), ref);
      const expected: Vec3 = [pf[0] * ratio, (pf[1] * Math.cos(a) - pf[2] * Math.sin(a)) * ratio, (pf[1] * Math.sin(a) + pf[2] * Math.cos(a)) * ratio];
      const got = sub(world(w, part(w.parts, name)), refW);
      assert.ok(len(sub(got, expected)) < 4e-3 * unitOf(f) + 2e-3, `${h} ${name} turns with the head`);
    }
  }
});

test('face details stay anchored on the skin in every pose (rest, wilted bend, lean, full and slim weather)', () => {
  const poses: [string, ReturnType<typeof buildScene>][] = [
    ['fresh', SEA()], ['stale', SEA('stale')], ['lean', SEA('fresh', { postureTiltDeg: 14 })], ['full', SEA('fresh', { bulk: 1.3 })], ['slim', SEA('emergency', { bulk: 0.8, postureTiltDeg: -10 })],
  ];
  for (const [label, s] of poses) {
    const u = unitOf(s);
    for (const name of ['eye-left', 'eye-right', 'eye-ring-left', 'eye-iris-right', 'eye-pupil-left']) near(skinGap(s, world(s, part(s.parts, name))), name === 'eye-left' || name === 'eye-right' ? -0.045 * u : -0.045 * u, 0.2 * u, `${label} ${name}`);
    for (const p of s.parts.filter((q) => q.name.startsWith('spot-'))) assert.ok(skinGap(s, world(s, p)) > -0.2 * u && skinGap(s, world(s, p)) < 0.05 * u, `${label} ${p.name} sits on the skin (gap ${skinGap(s, world(s, p))})`);
    for (const p of s.parts.filter((q) => q.name.startsWith('crest-stem-'))) assert.ok(skinGap(s, world(s, p)) < 0.3 * u && skinGap(s, world(s, p)) > -0.2 * u, `${label} ${p.name} sits on the crest`);
    // Eyes are on the two sides, mirrored about the spine plane.
    const l = world(s, part(s.parts, 'eye-left'));
    const r = world(s, part(s.parts, 'eye-right'));
    assert.ok(l[0] < r[0], `${label} left eye is on -x`);
    // The mouth caps the snout end ring.
    const end = ringAt(s, 24);
    assert.ok(len(sub(world(s, part(s.parts, 'snout-lip')), end.p)) < 0.02 * u, `${label} lip at the snout end`);
    near(part(s.parts, 'snout-lip').params.radius! + part(s.parts, 'snout-lip').params.tube!, end.r * 1.02, 0.02 * end.r, `${label} lip covers the rim`);
    assert.ok(part(s.parts, 'snout-inner').params.radius! < end.r, `${label} inner wall is inside the tube`);
  }
});

test('head parts are in the head group at the neck base on the spine; the continuous body and the body spots are not', () => {
  const s = SEA();
  assert.ok(len(sub(s.headGroup.pivot, ringAt(s, SEAHORSE_NECK_BASE).p)) < 2e-3);
  const headNames = s.parts.filter((p) => p.group === 'head').map((p) => p.name);
  for (const n of ['eye-left', 'eye-right', 'snout-lip', 'snout-inner', 'snout-floor', 'crest-0', 'crest-ridge', 'smile-left', 'smile-right', 'spot-head-0']) assert.ok(headNames.includes(n), n);
  for (const n of ['body', 'spot-body-0']) assert.equal(part(s.parts, n).group, undefined, n);
  assert.equal(s.parts.filter((p) => p.name.startsWith('spot-body-')).length, 14);
  assert.equal(s.parts.filter((p) => p.name.startsWith('spot-head-')).length, 6);
  assert.equal(s.parts.filter((p) => p.name.startsWith('crest-stem-')).length, 5);
  // Spots away from the eyes, and the same description every time (deterministic).
  assert.equal(JSON.stringify(SEA()), JSON.stringify(SEA()));
});

test('wilted seahorse: lids over the eyes, squashed eyes, gaze and colours through the wilt rule; no aura ripples', () => {
  const f = SEA('fresh');
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = SEA(h);
    assert.equal(w.wilted, true);
    assert.equal(w.parts.filter((p) => p.name.startsWith('lid-')).length, 2);
    for (const side of ['left', 'right']) {
      const lid = part(w.parts, `lid-${side}`);
      const eye = part(w.parts, `eye-${side}`);
      assert.equal(lid.group, 'head');
      near(lid.params.radius! / eye.params.radius!, WILT_LID_RADIUS_MULT, 0.01);
      near(eye.scale[1], WILT_EYE_SCALE_Y, 1e-9);
      assert.equal(lid.color, part(w.parts, 'body').color, 'the lid is the skin colour');
    }
    for (const n of ['body', 'snout-lip', 'crest-0', 'crest-stem-3', 'spot-body-0', 'spot-head-0']) assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color), n);
  }
  const aura = { size: 0.9, colorHeat: 0.5, hasHalo: true, tremorAmplitude: 2 };
  assert.ok(SEA('fresh', { aura }).parts.some((p) => p.name === 'ripple-0'));
  assert.ok(!SEA('stale', { aura }).parts.some((p) => p.name.startsWith('ripple-')));
});

test('framing: height is the crown top, constant over health and bulk; colours come from the app palettes', () => {
  const f = SEA();
  const H0 = SEAHORSE_HEIGHT_PER_BODY * 2;
  const top = Math.max(...f.parts.filter((p) => /^crest-\d$/.test(p.name)).map((p) => f.headGroup.pivot[1] + p.position[1] + p.params.radius!));
  near(f.framing.height, top, 0.02, 'framing follows the crown top');
  assert.ok(f.framing.height / H0 > 0.98 && f.framing.height / H0 < 1.05, `framing ${f.framing.height} vs H ${H0}`);
  for (const h of ['stale', 'emergency'] as HealthState[]) assert.equal(SEA(h).framing.height, f.framing.height);
  const m = base();
  const body = m.palettes.body.primary;
  assert.equal(part(f.parts, 'body').color, body);
  assert.equal(part(f.parts, 'crest-0').color, crownShade(body));
  assert.equal(part(f.parts, 'snout-inner').color, mouthInnerColor(body));
  assert.equal(part(f.parts, 'eye-iris-left').color, headShade(m.palettes.head.secondary));
  // No fixed demo colours of the source (gold, amber, deep orange) are used for the surface.
  for (const demo of ['#e9b43c', '#e58a26', '#cf5f1c', '#f9de94', '#ee9a30', '#c4601a']) assert.ok(!f.parts.some((p) => p.color === demo), demo);
});

// ---- motion: pure presentation helpers (Fresh 1 / 1, Wilted 0.55 / 0.35) ----
test('motion rates follow the state: Fresh speed 1 amplitude 1, Wilted speed 0.55 amplitude 0.35; clamps and reduced motion', () => {
  assert.deepEqual(MOTION_FRESH, { speed: 1, amplitude: 1 });
  assert.deepEqual(MOTION_WILTED, { speed: 0.55, amplitude: 0.35 });
  assert.deepEqual(motionRates(false), { speed: 1, amplitude: 1 });
  assert.deepEqual(motionRates(true), { speed: 0.55, amplitude: 0.35 });
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) assert.deepEqual(motionRates(SEA(h).wilted), h === 'fresh' ? MOTION_FRESH : MOTION_WILTED);
  motionRates(true).speed = 9; // a copy: the presets are not shared
  assert.equal(MOTION_WILTED.speed, 0.55);
  const cur = { speed: 1, amplitude: 1 };
  assert.deepEqual(clampMotion({ speed: 7, amplitude: 9 }, cur), { speed: 3, amplitude: 2 });
  assert.deepEqual(clampMotion({ speed: -1, amplitude: -2 }, cur), { speed: 0, amplitude: 0 });
  assert.deepEqual(clampMotion({ speed: Number.NaN }, cur), cur, 'non-finite values are ignored');
  assert.deepEqual(clampMotion({}, cur), cur);
  assert.deepEqual(clampMotion(MOTION_FRESH, cur, 0), { speed: 1, amplitude: 0 }, 'reduced motion: amplitude capped at 0');
});

test('motion clock keeps its phase across a state change and a frame step is capped', () => {
  let t = 0;
  t = advanceMotionTime(t, 0.016, 1);
  t = advanceMotionTime(t, 0.016, 1);
  near(t, 0.032, 1e-12);
  const before = t;
  t = advanceMotionTime(t, 0.016, 0.55); // state changed to wilted: slower, same phase
  near(t - before, 0.016 * 0.55, 1e-12);
  assert.ok(t > before, 'no reset');
  near(advanceMotionTime(0, 5, 1), 0.05, 1e-12, 'a hidden tab does not jump');
  near(advanceMotionTime(1, -1, 1), 1, 1e-12, 'time never runs backward');
  near(advanceMotionTime(1, 0.016, 0), 1, 1e-12, 'speed 0 freezes');
});

test('idle pose is an absolute function of time and amplitude: breathing, sway, float, blink and shadow', () => {
  const u = 0.5;
  assert.deepEqual(seahorseIdle(3.7, 1, u), seahorseIdle(3.7, 1, u), 'pure');
  const rest = seahorseIdle(2.2, 0, u);
  for (const v of [rest.floatY, rest.rotZ, rest.rotX, rest.breath, rest.blink]) assert.equal(Math.abs(v), 0);
  assert.equal(rest.shadow, 1);
  const a = seahorseIdle(2.2, 1, u);
  const b = seahorseIdle(2.2, 0.35, u);
  for (const k of ['floatY', 'rotZ', 'rotX', 'breath'] as const) near(b[k], a[k] * 0.35, 1e-12, k);
  let maxFloat = 0;
  let maxBlink = 0;
  let maxBlinkW = 0;
  let blinkLen = 0;
  for (let t = 0; t < 10; t += 0.005) {
    const p = seahorseIdle(t, 1, u);
    maxFloat = Math.max(maxFloat, Math.abs(p.floatY));
    maxBlink = Math.max(maxBlink, p.blink);
    maxBlinkW = Math.max(maxBlinkW, seahorseIdle(t, 0.35, u).blink);
    if (p.blink > 0.5) blinkLen += 0.005;
    assert.ok(p.blink >= 0 && p.blink <= 0.985 + 1e-9);
    assert.ok(Math.abs(p.breath) <= 0.016 + 1e-9 && Math.abs(p.rotZ) <= 0.018 + 1e-9 && Math.abs(p.rotX) <= 0.009 + 1e-9);
  }
  near(maxFloat, 0.11 * u, 1e-3, 'float amplitude');
  assert.ok(maxBlink > 0.97, `Fresh blink closes the eyes (${maxBlink})`);
  near(maxBlinkW, 0.35 * 0.985, 0.01, 'Wilted blink is partial');
  assert.ok(blinkLen > 0.1 && blinkLen < 1, `a blink is short (${blinkLen}s of 10s)`);
});

test('spine deformation: rest at zero, tail sway only on the tail, head lift only on the head side, absolute and non-accumulating', () => {
  const s = SEA();
  const body = part(s.parts, 'body');
  const m = spineMotionOf(body, s.headGroup.pivot)!;
  assert.ok(m !== null);
  assert.equal(spineMotionOf(part(buildScene({ ...base(), headFamily: 'Mammalia' }, 'fresh').parts, 'body'), [0, 0, 0]), null, 'other species have no spine motion');
  const rest = Float32Array.from((body.points as Vec3[]).flat());
  const out = new Float32Array(rest.length);
  deformSeahorseSpine(rest, out, m, 1.3, 0, 0);
  assert.deepEqual(Array.from(out), Array.from(rest), 'amplitude 0 and no lift is the rest geometry');
  const u = m.unit;
  const at = (arr: ArrayLike<number>, index: number): Vec3 => {
    const j = Math.round(index * PER) * 3;
    return [arr[j]! * m.factor, arr[j + 1]! * m.factor, arr[j + 2]! * m.factor];
  };
  // Tail sway.
  deformSeahorseSpine(rest, out, m, 1.3, 1, 0);
  const moved = [1, 2, 3, 4].map((i) => len(sub(at(out, i), at(rest, i))));
  assert.ok(moved.some((d) => d > 0.02 * u) && moved.every((d) => d < 0.25 * u), `tail moves a little ${moved}`);
  for (const i of [9, 12, 14, 18, 22, 24]) assert.ok(len(sub(at(out, i), at(rest, i))) < 1e-5, `knot ${i} above the tail stays`);
  const half = new Float32Array(rest.length);
  deformSeahorseSpine(rest, half, m, 1.3, 0.35, 0);
  for (const i of [2, 3, 4]) near(len(sub(at(half, i), at(rest, i))), 0.35 * len(sub(at(out, i), at(rest, i))), 1e-5, `amplitude scales the sway at ${i}`);
  // Head lift: the L70 lift rotates the head side about the neck base by -lift (what the head group does), the body below does not move.
  const lift = rad(6);
  deformSeahorseSpine(rest, out, m, 0, 0, lift);
  for (const i of [0, 4, 8, 12]) assert.ok(len(sub(at(out, i), at(rest, i))) < 1e-5, `knot ${i} below the neck stays`);
  const piv = s.headGroup.pivot;
  for (const i of [18, 20, 24]) {
    const p = sub(at(rest, i), piv);
    const expected: Vec3 = [p[0], p[1] * Math.cos(-lift) - p[2] * Math.sin(-lift), p[1] * Math.sin(-lift) + p[2] * Math.cos(-lift)];
    assert.ok(len(sub(sub(at(out, i), piv), expected)) < 1e-4, `head knot ${i} rotated rigidly like the head group`);
  }
  const partway = deg(Math.atan2(sub(at(out, 15), piv)[2], sub(at(out, 15), piv)[1]) - Math.atan2(sub(at(rest, 15), piv)[2], sub(at(rest, 15), piv)[1]));
  assert.ok(Math.abs(partway) > 0.1 && Math.abs(partway) < 6, `neck bends part way (${partway})`);
  // The deformed skin and the lifted head group agree: an eye stays at the same distance from the skin it had at rest.
  const eye = world(s, part(s.parts, 'eye-left'));
  const pe = sub(eye, piv);
  const lifted: Vec3 = [piv[0] + pe[0], piv[1] + pe[1] * Math.cos(-lift) - pe[2] * Math.sin(-lift), piv[2] + pe[1] * Math.sin(-lift) + pe[2] * Math.cos(-lift)];
  const gapRest = Math.min(...Array.from({ length: SEAHORSE_SPINE_SEGMENTS + 1 }, (_, j) => len(sub(eye, at(rest, j / PER))) - rings(s)[j]!.r));
  const gapLift = Math.min(...Array.from({ length: SEAHORSE_SPINE_SEGMENTS + 1 }, (_, j) => len(sub(lifted, at(out, j / PER))) - rings(s)[j]!.r));
  near(gapLift, gapRest, 2e-3 * u, 'eye keeps its distance to the lifted skin');
  // Absolute and pure: the output depends only on the arguments, not on earlier calls; the rest array is not modified.
  const restCopy = Array.from(rest);
  const o1 = new Float32Array(rest.length);
  const o2 = new Float32Array(rest.length);
  deformSeahorseSpine(rest, o1, m, 4.2, 1, lift);
  deformSeahorseSpine(rest, out, m, 9.9, 0.35, rad(2));
  deformSeahorseSpine(rest, o2, m, 4.2, 1, lift);
  assert.deepEqual(Array.from(o1), Array.from(o2));
  assert.deepEqual(Array.from(rest), restCopy);
});

test('the scene description carries no time, speed or motion state, and motion is not part of the geometry description', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const json = JSON.stringify(SEA(h));
    assert.ok(!/"(motion|speed|phase|time|blink|sway|float)/i.test(json), 'no motion keys');
    const b = part(SEA(h).parts, 'body');
    for (const v of Object.values(b.params)) assert.ok(Number.isFinite(v));
  }
  const a = SEA('fresh');
  const b = SEA('fresh');
  assert.deepEqual(a, b);
  // Building the scene does not depend on the motion rates: they are not inputs.
  assert.equal(buildScene.length, 2);
});

test('renderer wiring (source): rates on mount, setMotion, composed with the tap reaction and the existing frame loop, no new loop, no changes to the pointer code', () => {
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  for (const needle of ['motionRates(description.wilted)', 'setMotion(next', 'seahorseIdle(', 'deformSeahorseSpine(', 'advanceMotionTime(', 'pose.hop + ', 'pose.headLift', 'pose.eyeScaleY * (idle === null ? 1 : 1 - idle.blink)', 'computeBoundingSphere']) {
    assert.ok(src.includes(needle), needle);
  }
  assert.equal((src.match(/requestAnimationFrame\(/g) ?? []).length, 2, 'only the existing tick/wake frame requests');
  assert.ok(!/setInterval|setTimeout/.test(src), 'no timers');
  assert.ok(src.includes("isTap(down, { x: e.clientX, y: e.clientY, t: e.timeStamp }) && hitsCreature(e.clientX, e.clientY)"), 'tap classification and hit test are unchanged');
  assert.ok(src.includes('if (reaction.start(performance.now())) wake();'));
  assert.ok(src.includes('reduced ? 0 : 2'), 'reduced motion caps the amplitude at 0');
  assert.ok(src.includes('const tubular = profile !== undefined ? 48 : 24;') && src.includes('const radial = 14;') && !/tubularSegments|radialSegments/.test(src), 'static tube tessellation is the original');
});

// ---- visual corrections after the first render of PR #86 ----
const LIME = { body: { primary: '#e5b061', secondary: '#d9e250', accent: '#e88273' }, head: { primary: '#e7c679', secondary: '#d9e250', accent: '#eee1c4' } };
const limeModel = (o: Partial<CreatureModel> = {}): Partial<CreatureModel> => ({ palettes: { ...base().palettes, ...LIME }, ...o });

test('mid-body diameter / height matches the fresh-seahorse spine (PR #83) at neutral inputs, and the weather response is small, bounded and monotonic', () => {
  // Landmarks: knots 8 to 12 (the body) and 14, 16, 18 (neck and head), normalised by the creature height (framing, the crown top).
  const demoHeight = 5.85; // crown top minus tail bottom, in the units of the source spine
  const neutral = SEA('fresh', { bulk: 1 });
  for (const i of [7, 8, 9, 10, 11, 12, 14, 16, 18]) {
    const demo = (2 * SEAHORSE_SPINE[i]![3]) / demoHeight;
    const mine = (2 * ringAt(neutral, i).r) / neutral.framing.height;
    near(mine / demo, 1, 0.02, `landmark ${i}: ${mine.toFixed(4)} vs demo ${demo.toFixed(4)}`);
  }
  // The Tokyo bulk (1.046) is within 1.5% of the source silhouette; the full weather range stays within about -6% / +9% of it, in order.
  const tokyoBulk = SEA('fresh', { bulk: 1.046 });
  near(ringAt(tokyoBulk, 10).r / ringAt(neutral, 10).r, 1, 0.015, 'Tokyo mid-body');
  let last = 0;
  for (const bulk of [0.8, 0.9, 1, 1.1, 1.2, 1.3]) {
    const r = ringAt(SEA('fresh', { bulk }), 10).r / unitOf(neutral);
    assert.ok(r > last, `monotonic in bulk (${bulk})`);
    assert.ok(r > 0.93 && r < 1.14, `bounded ${r}`);
    last = r;
  }
  // Even an extreme input is bounded.
  assert.ok(seahorseFullness(5) <= 1 + SEAHORSE_FULLNESS_RESPONSE * 0.45 + 1e-12 && seahorseFullness(-5) >= 1 - SEAHORSE_FULLNESS_RESPONSE * 0.3 - 1e-12);
  // The old bookkeeping scale (ripple width) is untouched: still bulk x posture width.
  near(part(tokyoBulk.parts, 'body').scale[0], 1.046, 1e-9);
});

test('no legacy feet or cheek stains: no leg-/foot-/blush parts, no part drawn in the secondary (lime) palette colour, sails still hang on the body', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    for (const limbs of [{ type: 'long' as const, count: 2, sailCount: 0 }, { type: 'stubby' as const, count: 4, sailCount: 0 }]) {
      const s = SEA(h, limeModel({ limbs }));
      assert.deepEqual(s.parts.filter((p) => /^(leg|foot|blush)/.test(p.name)).map((p) => p.name), [], `${h} ${limbs.type}`);
      for (const p of s.parts) {
        for (const lime of [LIME.body.secondary, LIME.head.secondary]) assert.notEqual(p.color, h === 'fresh' ? lime : wiltColor(lime), `${h} ${p.name} is lime`);
      }
    }
    // The dorsal sails / fins are kept and stay on the body surface.
    const sails = SEA(h, limeModel({ limbs: { type: 'sails', count: 2, sailCount: 3 } }));
    const names = sails.parts.filter((p) => p.name.startsWith('sail-')).map((p) => p.name);
    assert.deepEqual(names, ['sail-0', 'sail-1', 'sail-2']);
    for (const n of names) assert.ok(skinGap(sails, world(sails, part(sails.parts, n))) < 0.35 * unitOf(sails), `${h} ${n} near the body`);
  }
  // The coil is intact: the tail knots are still part of the one tube.
  const s = SEA();
  assert.ok(ringAt(s, 4).p[1] < 0.4 * unitOf(s) * 2 && ringAt(s, 4).r < ringAt(s, 6).r);
  // Other species keep their legs (shared generic limbs are not removed).
  const mammal = buildScene({ ...base(), headFamily: 'Mammalia', limbs: { type: 'long', count: 2, sailCount: 0 } }, 'fresh');
  assert.equal(mammal.parts.filter((p) => p.name.startsWith('leg-')).length, 2);
  assert.equal(mammal.parts.filter((p) => p.name.startsWith('foot-')).length, 2);
});
