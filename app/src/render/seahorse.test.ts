import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import {
  SEAHORSE_FULLNESS_RESPONSE, seahorseFullness, SEAHORSE_RENDER_ARC_DIVISIONS, seahorseFromSource, SEAHORSE_HEIGHT_PER_BODY, SEAHORSE_SPINE, SEAHORSE_NECK_BASE, SEAHORSE_SPINE_SEGMENTS, SEAHORSE_SNOUT_PITCH_RAD, MOTION_FRESH, MOTION_WILTED,
  advanceMotionTime, buildScene, clampMotion, crownShade, deformSeahorseSpine, headShade, motionRates, mouthInnerColor, seahorseFullnessWeight, seahorseIdle,
  spineMotionOf, wiltColor, WILT_EYE_SCALE_Y, WILT_LID_RADIUS_MULT, WILT_DROOP_DEG,
  SEAHORSE_CORONET_BLADE, SEAHORSE_CORONET_CAP, SEAHORSE_CORONET_RIDGE_HEIGHT, SEAHORSE_CROWN_ROOT, SEAHORSE_BODY_MESH_RINGS, SEAHORSE_TAIL_BANDS, SEAHORSE_SNOUT_FILLET, seahorseFilletRadius, seahorseSpine, SEAHORSE_CORONET_RIDGE_END, SEAHORSE_CORONET_RIDGE_RANGE, SEAHORSE_FIN_INDEX, lightPartTone, SEAHORSE_LID_SHAPE, SEAHORSE_EYE, SEAHORSE_LID_CLOSE_FRESH, seahorseLidArc, WILT_LID_CLOSE,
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
const unitOf = (s: ReturnType<typeof buildScene>): number => part(s.parts, 'body').params.spineUnit!;
const PER = SEAHORSE_SPINE_SEGMENTS / (SEAHORSE_SPINE.length - 1); // dense samples per control interval used by these tests (8)
// ---- independent evaluators (written here, not imported): three.js CatmullRomCurve3 'centripetal', three's arc-length map, and the PCHIP
// radius of the fresh-seahorse source. Used both for the #83 reference and to evaluate the description the way the renderer reads it.
function crEval(P: readonly Vec3[], t: number): Vec3 {
  const l = P.length;
  const q = (l - 1) * t;
  let i = Math.floor(q);
  let w = q - i;
  if (w === 0 && i === l - 1) { i = l - 2; w = 1; }
  const p1 = P[i]!, p2 = P[i + 1]!;
  const p0: Vec3 = i === 0 ? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], 2 * p1[2] - p2[2]] : P[i - 1]!;
  const p3: Vec3 = i + 2 < l ? P[i + 2]! : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], 2 * p2[2] - p1[2]];
  const dd = (a: Vec3, b: Vec3): number => Math.pow((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2, 0.25);
  let dt0 = dd(p0, p1), dt1 = dd(p1, p2), dt2 = dd(p2, p3);
  if (dt1 < 1e-4) dt1 = 1;
  if (dt0 < 1e-4) dt0 = dt1;
  if (dt2 < 1e-4) dt2 = dt1;
  const o: Vec3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const x0 = p0[k]!, x1 = p1[k]!, x2 = p2[k]!, x3 = p3[k]!;
    const t1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
    const t2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
    o[k] = (2 * x1 - 2 * x2 + t1 + t2) * w ** 3 + (-3 * x1 + 3 * x2 - 2 * t1 - t2) * w * w + t1 * w + x1;
  }
  return o;
}
function arcMap(P: readonly Vec3[], div: number): { total: number; u2t: (u: number) => number; t2u: (t: number) => number } {
  const L = [0];
  let prev = crEval(P, 0);
  for (let i = 1; i <= div; i++) { const c = crEval(P, i / div); L.push(L[i - 1]! + len(sub(c, prev))); prev = c; }
  const total = L[div]!;
  const u2t = (u: number): number => {
    const target = u * total;
    let i = 0;
    while (i < div - 1 && L[i + 1]! <= target) i++;
    return (i + Math.max(0, Math.min(1, (target - L[i]!) / (L[i + 1]! - L[i]! || 1)))) / div;
  };
  const t2u = (t: number): number => { const x = t * div; const i = Math.min(div - 1, Math.floor(x)); return (L[i]! + (L[i + 1]! - L[i]!) * (x - i)) / total; };
  return { total, u2t, t2u };
}
function pchip(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length, h: number[] = [], d: number[] = [];
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1]! - xs[i]!; d[i] = (ys[i + 1]! - ys[i]!) / h[i]!; }
  const edge = (h0: number, h1: number, d0: number, d1: number): number => {
    let v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (Math.sign(v) !== Math.sign(d0)) v = 0;
    else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(v) > 3 * Math.abs(d0)) v = 3 * d0;
    return v;
  };
  const m = new Array<number>(n).fill(0);
  m[0] = edge(h[0]!, h[1]!, d[0]!, d[1]!);
  m[n - 1] = edge(h[n - 2]!, h[n - 3]!, d[n - 2]!, d[n - 3]!);
  for (let i = 1; i < n - 1; i++) { if (d[i - 1]! * d[i]! > 0) { const w1 = 2 * h[i]! + h[i - 1]!, w2 = h[i]! + 2 * h[i - 1]!; m[i] = (w1 + w2) / (w1 / d[i - 1]! + w2 / d[i]!); } }
  return (x: number): number => {
    let k = 0;
    while (k < n - 2 && x > xs[k + 1]!) k++;
    const t = Math.max(0, Math.min(1, (x - xs[k]!) / h[k]!)), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[k]! + (t3 - 2 * t2 + t) * h[k]! * m[k]! + (-2 * t3 + 3 * t2) * ys[k + 1]! + (t3 - t2) * h[k]! * m[k + 1]!;
  };
}
const profileAt = (prof: readonly { t: number; radius: number }[], f: number): number => {
  if (f <= prof[0]!.t) return prof[0]!.radius;
  for (let i = 1; i < prof.length; i++) if (f <= prof[i]!.t) return prof[i - 1]!.radius + ((prof[i]!.radius - prof[i - 1]!.radius) * (f - prof[i - 1]!.t)) / (prof[i]!.t - prof[i - 1]!.t || 1);
  return prof[prof.length - 1]!.radius;
};
// The description's body tube as the renderer reads it, in world units: centre = CatmullRomCurve3(points) at curve parameter t, radius =
// the radiusProfile at the renderer's (200 division) arc fraction of t, both times the uniform mesh factor.
const descSpine = (s: ReturnType<typeof buildScene>): { at: (t: number) => { p: Vec3; r: number }; total: number } => {
  const b = part(s.parts, 'body');
  const k = b.scale[0];
  const pts = (b.points as Vec3[]).map((p): Vec3 => [p[0] * k, p[1] * k, p[2] * k]);
  const map = arcMap(pts, 200);
  return { at: (t) => ({ p: crEval(pts, t), r: profileAt(b.radiusProfile!, map.t2u(t)) * k }), total: map.total };
};
// Dense samples at uniform curve parameter (8 per control interval), so sample index / 8 is the source knot index.
const rings = (s: ReturnType<typeof buildScene>): { p: Vec3; r: number }[] => {
  const d = descSpine(s);
  return Array.from({ length: SEAHORSE_SPINE_SEGMENTS + 1 }, (_, j) => d.at(j / SEAHORSE_SPINE_SEGMENTS));
};
const ringAt = (s: ReturnType<typeof buildScene>, index: number): { p: Vec3; r: number } => descSpine(s).at(index / (SEAHORSE_SPINE.length - 1));
const tangentAt = (s: ReturnType<typeof buildScene>, index: number): Vec3 => {
  const d = descSpine(s);
  const e = 0.25 / (SEAHORSE_SPINE.length - 1);
  return sub(d.at(Math.min(1, index / (SEAHORSE_SPINE.length - 1) + e)).p, d.at(Math.max(0, index / (SEAHORSE_SPINE.length - 1) - e)).p);
};
// Pitch (down, about x) of the spine tangent in the y-z plane.
const pitchAt = (s: ReturnType<typeof buildScene>, index: number): number => {
  const t = tangentAt(s, index);
  return Math.atan2(-t[1], t[2]);
};
const world = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 =>
  p.group === 'head' ? [s.headGroup.pivot[0] + p.position[0], s.headGroup.pivot[1] + p.position[1], s.headGroup.pivot[2] + p.position[2]] : p.position;
// Signed distance from a point to the nearest swept sphere of the body tube (about the skin distance).
// The coronet surface in world units: its stored points (part frame) -> head group -> world, with the part's sideways scale; r is the swept
// radius (the upper bound of the flattened section). Dense samples at uniform curve parameter (as the renderer's CatmullRomCurve3).
const crownWorld = (s: ReturnType<typeof buildScene>, n = 400): { p: Vec3; r: number; f: number }[] => {
  const c = part(s.parts, 'crown');
  const P = c.points as Vec3[];
  const m = arcMap(P, 200);
  const rot = (v: Vec3): Vec3 => {
    let [x, y, z] = [v[0] * c.scale[0], v[1] * c.scale[1], v[2] * c.scale[2]];
    const r = c.rotation;
    [x, y] = [x * Math.cos(r[2]) - y * Math.sin(r[2]), x * Math.sin(r[2]) + y * Math.cos(r[2])];
    [x, z] = [x * Math.cos(r[1]) + z * Math.sin(r[1]), -x * Math.sin(r[1]) + z * Math.cos(r[1])];
    [y, z] = [y * Math.cos(r[0]) - z * Math.sin(r[0]), y * Math.sin(r[0]) + z * Math.cos(r[0])];
    return [x, y, z];
  };
  const piv = s.headGroup.pivot;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const q = rot(crEval(P, t));
    return { p: [piv[0] + c.position[0] + q[0], piv[1] + c.position[1] + q[1], piv[2] + c.position[2] + q[2]] as Vec3, r: profileAt(c.radiusProfile!, m.t2u(t)), f: m.t2u(t) };
  });
};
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
    assert.equal(b.points!.length, SEAHORSE_SPINE.length, 'the centre line is the 25 source knots, not resampled points');
    assert.equal(b.radiusProfile!.length, SEAHORSE_RENDER_ARC_DIVISIONS + 1, 'one radius per renderer arc division');
    assert.equal(b.radiusProfile![0]!.t, 0);
    assert.equal(b.radiusProfile![b.radiusProfile!.length - 1]!.t, 1);
    for (let j = 1; j < b.radiusProfile!.length; j++) assert.ok(b.radiusProfile![j]!.t > b.radiusProfile![j - 1]!.t, 'arc length strictly increases');
    assert.equal(b.params.tubularSegments, undefined, 'no tessellation override: the renderer keeps its own ring and side counts');
    assert.equal(b.params.radialSegments, undefined);
    for (const gone of ['neck', 'tail', 'tail-tip', 'head', 'cheek', 'muzzle', 'snout']) assert.ok(!s.parts.some((p) => p.name === gone), `${gone} is part of the spine now`);
    // No other world tube except the two thin flush tail lines (round 3), which are surface markings, not anatomy.
    assert.deepEqual(s.parts.filter((p) => p.kind === 'tube' && p.group === undefined).map((p) => p.name), ['body', 'tail-line-left', 'tail-line-right']);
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
    for (const name of ['eye-left', 'eye-right', 'crown-tip-0', 'crown-tip-4', 'spot-head-0']) {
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
    for (const p of s.parts.filter((q) => q.name.startsWith('crown-tip-'))) assert.ok(skinGap(s, world(s, p)) < 0.3 * u && skinGap(s, world(s, p)) > -0.2 * u, `${label} ${p.name} sits on the crest`);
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
  for (const n of ['eye-left', 'eye-right', 'snout-lip', 'snout-inner', 'snout-floor', 'crown', 'crown-tip-0', 'smile-left', 'smile-right', 'spot-head-0']) assert.ok(headNames.includes(n), n);
  for (const n of ['body', 'spot-body-0']) assert.equal(part(s.parts, n).group, undefined, n);
  assert.equal(s.parts.filter((p) => p.name.startsWith('spot-body-')).length, 14);
  assert.equal(s.parts.filter((p) => p.name.startsWith('spot-head-')).length, 6);
  assert.equal(s.parts.filter((p) => p.name.startsWith('crown-tip-')).length, 5);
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
      assert.equal(lid.kind, 'tube', 'round 2: the lid is a roll along the upper rim of the eye'); void WILT_LID_RADIUS_MULT; void eye;
      near(eye.scale[1], WILT_EYE_SCALE_Y, 1e-9);
      assert.equal(lid.color, part(w.parts, 'body').color, 'the lid is the skin colour');
    }
    for (const n of ['body', 'snout-lip', 'crown', 'crown-tip-3', 'spot-body-0', 'spot-head-0']) assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color), n);
  }
  const aura = { size: 0.9, colorHeat: 0.5, hasHalo: true, tremorAmplitude: 2 };
  assert.ok(SEA('fresh', { aura }).parts.some((p) => p.name === 'ripple-0'));
  assert.ok(!SEA('stale', { aura }).parts.some((p) => p.name.startsWith('ripple-')));
});

test('framing: height is the crown top, constant over health and bulk; colours come from the app palettes', () => {
  const f = SEA();
  const H0 = SEAHORSE_HEIGHT_PER_BODY * 2;
  const top = Math.max(...crownWorld(f).map((q) => q.p[1] + q.r));
  near(f.framing.height, top, 0.002, 'framing follows the crown top');
  assert.ok(f.framing.height / H0 > 0.98 && f.framing.height / H0 < 1.05, `framing ${f.framing.height} vs H ${H0}`);
  for (const h of ['stale', 'emergency'] as HealthState[]) assert.equal(SEA(h).framing.height, f.framing.height);
  const m = base();
  const body = m.palettes.body.primary;
  assert.equal(part(f.parts, 'body').color, body);
  assert.ok(lightness(part(f.parts, 'crown').color) < lightness(body) && lightness(part(f.parts, 'crown').color) > lightness(crownShade(body)), 'crown tone between skin and crown shade');
  assert.equal(part(f.parts, 'snout-inner').color, mouthInnerColor(body));
  assert.equal(part(f.parts, 'eye-iris-left').color, headShade(headShade(body)), 'dark iris in the skin hue');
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
  const k0 = body.scale[0];
  const rest = Float32Array.from(rings(s).flatMap((q) => [q.p[0] / k0, q.p[1] / k0, q.p[2] / k0])); // dense skin-centre stand-in, in mesh coordinates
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
  // Static tube tessellation: the renderer defaults stay 48 x 14 (profiled) / 24 x 14 (unprofiled); only the octopus sets per-part counts,
  // so every seahorse tube (the spine body and any other) carries no override and falls through to those defaults, fresh and wilted.
  // Round 5: the one exception is the added crown-root fillet mesh, which carries its own finer counts (the body and all others are unchanged).
  assert.ok(src.includes('const tubular = p.tubularSegments ?? (profile !== undefined ? 48 : 24);') && src.includes('const radial = p.radialSegments ?? 14;'), 'renderer tube defaults are the original');
  assert.ok(src.includes('p.meridianRings === 1 &&'), 'ring remapping only for parts that opt in');
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    for (const o of [{}, { posture: 'hunched' as const }, { posture: 'upright' as const }]) {
      const tubes = SEA(h, o).parts.filter((p) => p.kind === 'tube');
      assert.ok(tubes.some((p) => p.name === 'body' && p.radiusProfile !== undefined), 'the profiled spine body is a tube');
      for (const p of tubes) {
        if (p.name === 'crown-root') {
          assert.deepEqual([p.params.tubularSegments, p.params.radialSegments, p.params.meridianRings], [SEAHORSE_CROWN_ROOT.rings, SEAHORSE_CROWN_ROOT.sides, undefined]);
          continue;
        }
        for (const k of ['tubularSegments', 'radialSegments', 'meridianRings']) assert.equal(p.params[k], undefined, `${h} ${p.name} ${k}: seahorse tubes use the renderer defaults`);
      }
    }
  }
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

// ---- exact rest evaluation against the fresh-seahorse source (PR #83, branch pichon/seahorse-fresh, commit 16f12f2) ----
// The control table below is copied from fresh-seahorse/seahorse.js at 16f12f2 (CP: x, y, z, radius); the source sweeps the skin along
// CatmullRomCurve3(CP, false, 'centripetal') with arcLengthDivisions 4000, rings at getUtoTmapping(i / 899) and radius = PCHIP(curve t).
const CP83: readonly (readonly [number, number, number, number])[] = [
  [0.30, -1.32, 0.05, 0.014], [0.43, -1.22, 0.05, 0.030], [0.62, -1.30, 0.04, 0.052], [0.66, -1.58, 0.03, 0.075], [0.32, -1.80, 0.02, 0.100],
  [-0.07, -1.69, 0.01, 0.130], [-0.17, -1.35, 0.0, 0.170], [-0.11, -1.09, 0.0, 0.420], [-0.05, -0.88, 0.0, 0.670], [0.0, -0.55, 0.0, 0.900],
  [0.0, -0.10, 0.0, 1.000], [0.0, 0.35, 0.0, 0.920], [-0.02, 0.80, 0.0, 0.720], [-0.08, 1.20, 0.0, 0.540], [-0.17, 1.60, 0.0, 0.460],
  [-0.27, 2.00, 0.0, 0.420], [-0.28, 2.41, 0.0, 0.410], [-0.09, 2.83, 0.0, 0.450], [0.19, 3.07, 0.0, 0.550], [0.54, 3.18, 0.0, 0.550],
  [1.04, 3.14, 0.0, 0.400], [1.30, 3.06, 0.0, 0.220], [1.55, 3.03, 0.0, 0.170], [1.80, 3.00, 0.0, 0.170], [2.00, 2.976, 0.0, 0.170],
];
const REF_P: Vec3[] = CP83.map((c) => [c[0], c[1], c[2]]);
const REF_R = pchip(CP83.map((_, i) => i / (CP83.length - 1)), CP83.map((c) => c[3]));
const REF_MAP = arcMap(REF_P, 4000);
const ref = (f: number): { p: Vec3; r: number; t: number } => { const t = REF_MAP.u2t(f); return { p: crEval(REF_P, t), r: REF_R(t), t }; };
// Proper rotation (-90 deg about y), isotropic unit, translation: written out here independently of seahorseFromSource.
const toScene = (p: Vec3, u: number): Vec3 => [-p[2] * u, (p[1] + 1.9) * u, p[0] * u];
// Silhouette metrics of a swept tube given dense (centre, radius) samples along its arc: all normalised by the tube's own height.
const metrics = (samples: { p: Vec3; r: number; f: number }[]): Record<string, number> => {
  const top = Math.max(...samples.map((q) => q.p[1] + q.r));
  const bottom = Math.min(...samples.map((q) => q.p[1] - q.r));
  const H = top - bottom;
  const body = samples.filter((q) => q.f > 0.2 && q.f < 0.6);
  const belly = body.reduce((a, q) => (q.r > a.r ? q : a));
  const neck = samples.filter((q) => q.f > belly.f && q.f < 0.75).reduce((a, q) => (q.r < a.r ? q : a));
  let span = 0, run = 0, last: Vec3 | null = null;
  for (const q of samples.filter((x) => x.f > belly.f && x.f < 0.8)) {
    if (q.r < neck.r * 1.15) { if (last !== null) run += len(sub(q.p, last)); span = Math.max(span, run); } else run = 0;
    last = q.p;
  }
  return { height: H, bellyD: (2 * belly.r) / H, bellyAt: belly.f, bellyY: (belly.p[1] - bottom) / H, neckD: (2 * neck.r) / H, neckAt: neck.f, neckToBelly: neck.r / belly.r, thinNeckSpan: span / H };
};

test('neutral rest spine equals the #83 evaluator: centres and radii at 1000 arc fractions and at equal curve parameter; rotation is proper; the mesh factor cancels', () => {
  const s = SEA('fresh', { bulk: 1 });
  const b = part(s.parts, 'body');
  const u = unitOf(s);
  assert.equal(b.scale[0], 1, 'neutral: the uniform factor is exactly 1');
  // The basis change is a proper rotation (det +1) with one isotropic unit.
  const M = [seahorseFromSource([1, 0, 0], 1), seahorseFromSource([0, 1, 0], 1).map((v, i) => v - seahorseFromSource([0, 0, 0], 1)[i]!), seahorseFromSource([0, 0, 1], 1)].map((c, i) => i === 0 || i === 2 ? c.map((v, j) => v - seahorseFromSource([0, 0, 0], 1)[j]!) : c);
  const det = M[0]![0]! * (M[1]![1]! * M[2]![2]! - M[1]![2]! * M[2]![1]!) - M[0]![1]! * (M[1]![0]! * M[2]![2]! - M[1]![2]! * M[2]![0]!) + M[0]![2]! * (M[1]![0]! * M[2]![1]! - M[1]![1]! * M[2]![0]!);
  near(det, 1, 1e-12, 'det');
  // The centre line knots ARE the mapped source knots.
  (b.points as Vec3[]).forEach((q, i) => assert.ok(len(sub(q, toScene(REF_P[i]!, u))) < 2e-6, `knot ${i}`));
  const d = descSpine(s);
  let maxParamC = 0, maxParamR = 0, maxArcC = 0, maxArcR = 0;
  for (let i = 0; i <= 1000; i++) {
    const t = i / 1000;
    const a = d.at(t);
    maxParamC = Math.max(maxParamC, len(sub(a.p, toScene(crEval(REF_P, t), u))) / u);
    maxParamR = Math.max(maxParamR, Math.abs(a.r - REF_R(t) * u) / u);
    // Same arc fraction: the description read through the renderer's 200-division arc map vs the source's 4000-division map.
    const dm = arcMap((b.points as Vec3[]), 200);
    const f = i / 1000;
    const tt = dm.u2t(f);
    const g = ref(f);
    maxArcC = Math.max(maxArcC, len(sub(crEval(b.points as Vec3[], tt), toScene(g.p, u))) / u);
    maxArcR = Math.max(maxArcR, Math.abs(profileAt(b.radiusProfile!, f) - g.r * u) / u);
  }
  assert.ok(maxParamC < 1e-5, `centre at equal curve parameter ${maxParamC}`);
  assert.ok(maxParamR < 1.5e-3, `radius at equal curve parameter (linear profile between 201 entries) ${maxParamR}`);
  assert.ok(maxArcC < 5e-3, `centre at equal arc fraction (renderer arc map, 200 divisions) ${maxArcC}`);
  assert.ok(maxArcR < 5e-3, `radius at equal arc fraction ${maxArcR}`);
});

test('neutral and Tokyo silhouette metrics match #83: belly and neck diameter / height, where they sit, thin neck span; the renderer mesh (48 rings) error is bounded', () => {
  const N = 1200;
  const refS = Array.from({ length: N + 1 }, (_, i) => { const g = ref(i / N); return { p: g.p, r: g.r, f: i / N }; });
  const R = metrics(refS);
  // Source values (for the record): belly 2r/H about 0.34 at about 0.42 of the arc, neck 2r/H about 0.14, neck/belly about 0.41.
  near(R.bellyD! * R.height!, 2, 0.002, 'the source belly radius is 1.0 at its widest');
  const sample = (s: ReturnType<typeof buildScene>): { p: Vec3; r: number; f: number }[] => {
    const b = part(s.parts, 'body');
    const k = b.scale[0];
    const pts = (b.points as Vec3[]).map((p): Vec3 => [p[0] * k, p[1] * k, p[2] * k]);
    const m = arcMap(pts, 200);
    return Array.from({ length: N + 1 }, (_, i) => ({ p: crEval(pts, m.u2t(i / N)), r: profileAt(b.radiusProfile!, i / N) * k, f: i / N }));
  };
  const neutral = metrics(sample(SEA('fresh', { bulk: 1 })));
  for (const key of ['bellyD', 'bellyAt', 'bellyY', 'neckD', 'neckAt', 'neckToBelly', 'thinNeckSpan']) near(neutral[key]!, R[key]!, Math.max(0.004, 0.01 * R[key]!), `neutral ${key}`);
  // Tokyo snapshot inputs as generated (bulk 1.046, neutral posture, tilt 8.5 deg): only the intended +1.4% middle fullness changes the radii.
  const tokyo = SEA('fresh', { bulk: 1.046, postureTiltDeg: 8.5 });
  const T = metrics(sample(tokyo));
  // Radii in source units (the lean lowers the total height a little, so compare radii / unit, not / height).
  near(ringAt(tokyo, 10).r / unitOf(tokyo), seahorseFullness(1.046) * REF_R(10 / 24), 2e-3, 'Tokyo belly: only the intended +1.4%');
  for (const i of [14, 15, 16, 17, 18, 20, 22]) near(ringAt(tokyo, i).r / unitOf(tokyo), REF_R(i / 24) * (1 + (seahorseFullness(1.046) - 1) * seahorseFullnessWeight(i)), 2e-3, `Tokyo neck/head knot ${i}`);
  near(T.neckD! / R.neckD!, 1, 0.02, 'Tokyo neck diameter / height');
  near(T.thinNeckSpan!, R.thinNeckSpan!, 0.01, 'Tokyo thin neck span');
  near(T.bellyAt!, R.bellyAt!, 0.01);
  // Lean and droop are rotations of spine segments: the torso (knots 7-13) and neck (13-17) arc lengths are the source lengths x unit.
  const segLen = (P: Vec3[], a: number, z: number): number => { let L = 0; let prev = crEval(P, a / 24); for (let i = 1; i <= 200; i++) { const c = crEval(P, (a + ((z - a) * i) / 200) / 24); L += len(sub(c, prev)); prev = c; } return L; };
  for (const [label, s] of [['tokyo fresh', tokyo], ['tokyo stale', SEA('stale', { bulk: 1.046, postureTiltDeg: 8.5 })]] as const) {
    const b = part(s.parts, 'body');
    const P = (b.points as Vec3[]).map((p): Vec3 => [p[0] * b.scale[0], p[1] * b.scale[0], p[2] * b.scale[0]]);
    const u = unitOf(s);
    for (const [a, z] of [[0, 7], [7, 13], [13, 17], [17, 24]] as const) near(segLen(P, a, z) / u, segLen(REF_P, a, z), 0.03 * segLen(REF_P, a, z), `${label} arc ${a}-${z}`);
  }
  // Wilted is the explicit isotropic squash (0.95) only: same proportions.
  near(unitOf(SEA('stale')) / unitOf(SEA('fresh')), 0.95, 1e-3);
  // Renderer mesh: rings at getPointAt(i / 48) with radius profile(i / 48) (radialSegments 14 not modelled); radius error vs the exact PCHIP at
  // the ring's own curve parameter, and ring spacing in source units.
  const s = SEA('fresh', { bulk: 1 });
  const b = part(s.parts, 'body');
  const u = unitOf(s);
  const m = arcMap(b.points as Vec3[], 200);
  let worst = 0, spacing = 0;
  let prev: Vec3 | null = null;
  for (let i = 0; i <= 48; i++) {
    const t = m.u2t(i / 48);
    worst = Math.max(worst, Math.abs(profileAt(b.radiusProfile!, i / 48) - REF_R(t) * u) / u);
    const c = crEval(b.points as Vec3[], t);
    if (prev !== null) spacing = Math.max(spacing, len(sub(c, prev)) / u);
    prev = c;
  }
  assert.ok(worst < 2e-3, `ring radius error ${worst} source units`);
  near(spacing, REF_MAP.total / 48, 0.02, 'ring spacing is the arc length / 48 (the remaining mesh approximation)');
});

// ---- reference read from the normal app angles: joined coronet, restrained dorsal fin, banded tail that follows the sway ----
const lightness = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
};
// Local axis of a part after its XYZ Euler rotation (three.js order: R = Rx Ry Rz).
const axisOf = (r: readonly number[], v: Vec3): Vec3 => {
  let [x, y, z] = v;
  [x, y] = [x * Math.cos(r[2]!) - y * Math.sin(r[2]!), x * Math.sin(r[2]!) + y * Math.cos(r[2]!)];
  [x, z] = [x * Math.cos(r[1]!) + z * Math.sin(r[1]!), -x * Math.sin(r[1]!) + z * Math.cos(r[1]!)];
  [y, z] = [y * Math.cos(r[0]!) - z * Math.sin(r[0]!), y * Math.sin(r[0]!) + z * Math.cos(r[0]!)];
  return [x, y, z];
};

test('dorsal fin: one thin, low fin on the back of the trunk below the neck, half buried, derived tone between the skin and the light part tone, outside the tail sway', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const fins = s.parts.filter((p) => p.name.includes('fin'));
    assert.deepEqual(fins.map((p) => p.name), ['dorsal-fin']);
    const fin = fins[0]!;
    assert.equal(fin.group, undefined, 'a trunk part, not in the head group');
    const c = world(s, fin);
    const at = ringAt(s, SEAHORSE_FIN_INDEX);
    assert.ok(c[2] < at.p[2], 'on the back (-z), the creature faces +z');
    assert.ok(Math.abs(c[0] - at.p[0]) < 0.05 * u, 'on the spine plane');
    assert.ok(skinGap(s, c) < 0, 'centre inside the skin (half buried)');
    const r = fin.params.radius!;
    const out = Math.abs(fin.scale[2]) * r + skinGap(s, c); // how far the fin edge stands out of the skin
    assert.ok(out > 0.03 * u && out < 0.25 * u, `restrained: stands out ${out / u}`);
    assert.ok(Math.abs(fin.scale[0]) < 0.15 && fin.scale[1] > Math.abs(fin.scale[2]), 'thin across, long along the spine');
    const along = axisOf(fin.rotation, [0, 1, 0]);
    const t = tangentAt(s, SEAHORSE_FIN_INDEX);
    assert.ok(Math.abs(along[0] * t[0] + along[1] * t[1] + along[2] * t[2]) / len(t) > 0.99, 'long axis along the spine');
    assert.ok(c[1] < s.headGroup.pivot[1] && c[1] > ringAt(s, 9).p[1], 'on the upper trunk, below the neck base');
    const m = spineMotionOf(part(s.parts, 'body'), s.headGroup.pivot)!;
    assert.ok(c[1] - r * fin.scale[1] > m.tailY1, 'entirely above the tail sway range (needs no motion)');
    const L = lightness(fin.color);
    const bp = h === 'fresh' ? base().palettes.body.primary : wiltColor(base().palettes.body.primary);
    const lp = h === 'fresh' ? lightPartTone(base().palettes.body.primary) : wiltColor(lightPartTone(base().palettes.body.primary));
    assert.ok(L > lightness(bp) && L < lightness(lp), `derived tone between skin and light tone (${fin.color})`);
  }
});

test('tail bands: thin rings flush on the tail tube, perpendicular to it, darker derived tone; they follow the tail sway with the skin', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const bands = s.parts.filter((p) => p.name.startsWith('tail-band-'));
    assert.equal(bands.length, SEAHORSE_TAIL_BANDS.length);
    assert.deepEqual(s.parts.filter((p) => p.params.tailAccent === 1).map((p) => p.name), [...bands.map((p) => p.name), 'tail-line-left', 'tail-line-right'], 'only the bands and tail lines carry the sway flag');
    const body = part(s.parts, 'body');
    for (const [i, b] of bands.entries()) {
      const at = ringAt(s, SEAHORSE_TAIL_BANDS[i]!);
      assert.equal(b.kind, 'torus');
      assert.equal(b.group, undefined);
      assert.ok(len(sub(b.position, at.p)) < 0.01 * u, `band ${i} centred on the tail centre line`);
      const nrmAxis = axisOf(b.rotation, [0, 0, 1]);
      const t = tangentAt(s, SEAHORSE_TAIL_BANDS[i]!);
      assert.ok(Math.abs(nrmAxis[0] * t[0] + nrmAxis[1] * t[1] + nrmAxis[2] * t[2]) / len(t) > 0.97, `band ${i} wraps the tube`);
      const outer = b.params.radius! + b.params.tube!;
      assert.ok(outer > at.r && outer - at.r < 0.12 * at.r + 0.004 * u, `band ${i} is nearly flush (${(outer - at.r) / at.r})`);
      assert.ok(b.params.radius! - b.params.tube! < at.r, 'its inner edge is inside the skin (no gap)');
      assert.ok(lightness(b.color) < lightness(body.color), 'darker derived tone');
    }
    // Following the sway: the band vertices deformed with the same function move with the skin point under them.
    const m = spineMotionOf(body, s.headGroup.pivot)!;
    const k = m.factor;
    for (const i of [1, 2, 4]) {
      const b = bands[i]!;
      const ax = axisOf(b.rotation, [1, 0, 0]);
      const surfacePt: Vec3 = [b.position[0] + ax[0] * b.params.radius!, b.position[1] + ax[1] * b.params.radius!, b.position[2] + ax[2] * b.params.radius!];
      const centre = ringAt(s, SEAHORSE_TAIL_BANDS[i]!).p;
      const restArr = Float32Array.from([...surfacePt, ...centre].map((x) => x / k));
      const out = new Float32Array(6);
      deformSeahorseSpine(restArr, out, m, 2.3, 1, 0);
      const dBand: Vec3 = [out[0]! * k - surfacePt[0], out[1]! * k - surfacePt[1], out[2]! * k - surfacePt[2]];
      const dSkin: Vec3 = [out[3]! * k - centre[0], out[4]! * k - centre[1], out[5]! * k - centre[2]];
      assert.ok(len(dSkin) > 0.01 * u, `band ${i} region sways`);
      assert.ok(len(sub(dBand, dSkin)) < 0.35 * len(dSkin) + 0.01 * u, `band ${i} moves with the tail (${len(sub(dBand, dSkin)) / u} vs ${len(dSkin) / u})`);
    }
  }
  // Renderer wiring (source): the bands are deformed by the same spine function in the existing frame code; no new loop.
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('part.params.tailAccent === 1') && src.includes('deformSeahorseSpine(a.rest, a.out, sm, motionTime, motion.amplitude, pose.headLift)'));
  assert.equal((src.match(/requestAnimationFrame\(/g) ?? []).length, 2);
});

test('the new accents are seahorse-only and leave the approved spine, pivot, droop and framing untouched', () => {
  for (const f of ['Mammalia', 'Aves', 'Octopodidae', 'Insecta', 'Zzz']) {
    const sc = buildScene({ ...base(), headFamily: f }, 'fresh');
    assert.ok(!sc.parts.some((p) => /^(tail-band-|dorsal-fin)/.test(p.name) || p.params.tailAccent !== undefined), f);
  }
  const s = SEA();
  const b = part(s.parts, 'body');
  (b.points as Vec3[]).forEach((q, i) => assert.ok(len(sub(q, seahorseFromSource(SEAHORSE_SPINE[i]!, unitOf(s)))) < 2e-6, `knot ${i}`));
  assert.equal(s.headGroup.tilt, 0);
});

// ---- round 2: eyes, upper lid and brow read as the reference (dark iris in the skin hue, lid and brow on the face, blink and tap safe) ----
// Inverse of the XYZ Euler rotation (world offset to the part's own frame).
const toLocal = (r: readonly number[], v: Vec3): Vec3 => {
  let [x, y, z] = v;
  [y, z] = [y * Math.cos(r[0]!) + z * Math.sin(r[0]!), -y * Math.sin(r[0]!) + z * Math.cos(r[0]!)];
  [x, z] = [x * Math.cos(r[1]!) - z * Math.sin(r[1]!), x * Math.sin(r[1]!) + z * Math.cos(r[1]!)];
  [x, y] = [x * Math.cos(r[2]!) + y * Math.sin(r[2]!), -x * Math.sin(r[2]!) + y * Math.cos(r[2]!)];
  return [x, y, z];
};
const eyeFrame = (s: ReturnType<typeof buildScene>, nm: string): ((p: readonly number[]) => Vec3) => {
  const ball = part(s.parts, `eye-${nm}`);
  const u = unitOf(s);
  return (p) => toLocal(ball.rotation, sub(p, ball.position)).map((v) => v / u) as Vec3;
};
const hueOf = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d === 0) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

test('round 2 eye colours: dark iris and ring in the skin hue, near-black pupil, a restrained white, no head-secondary (lime) part, wilt rule applied', () => {
  const LIME_M = limeModel();
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const s = SEA(h, LIME_M);
    const bp = LIME.body.primary;
    const w = (c: string): string => (h === 'fresh' ? c : wiltColor(c));
    for (const nm of ['left', 'right']) {
      const iris = part(s.parts, `eye-iris-${nm}`).color;
      assert.equal(iris, w(headShade(headShade(bp))));
      assert.equal(part(s.parts, `eye-ring-${nm}`).color, w(headShade(headShade(headShade(bp)))));
      assert.ok(lightness(iris) < 0.5 * lightness(w(bp)) + 0.05, `${h} iris is dark (${iris})`);
      const dh = Math.abs(hueOf(iris) - hueOf(w(bp)));
      assert.ok(Math.min(dh, 360 - dh) < 12, `${h} iris in the skin hue (${hueOf(iris)} vs ${hueOf(w(bp))})`);
      assert.ok(lightness(part(s.parts, `eye-pupil-${nm}`).color) < 0.15);
      const white = part(s.parts, `eye-${nm}`).color;
      assert.ok(lightness(white) < lightness(w('#e9e6dc')) && lightness(white) > lightness(w(bp)), `${h} white is restrained (${white})`);
    }
    for (const p of s.parts) for (const lime of [LIME.head.secondary, LIME.body.secondary]) assert.notEqual(p.color, w(lime), `${h} ${p.name}`);
  }
});

test('round 2 eye shape: larger visible eye that bulges less; iris covers most of it; layers stack without gaps; catchlights on the blink line', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    for (const nm of ['left', 'right']) {
      const ball = part(s.parts, `eye-${nm}`);
      const a = ball.params.radius! / u;
      const c = (ball.params.radius! * ball.scale[2]) / u;
      const sink = -skinGap(s, world(s, ball)) / u;
      near(a, SEAHORSE_EYE.a, 1e-3);
      near(c, SEAHORSE_EYE.c, 1e-3);
      const visible = a * Math.sqrt(1 - (Math.min(sink, c) / c) ** 2);
      const bulge = c - sink;
      // a84e3d8: eyeball 0.21 x 0.13 sunk 0.045: visible radius 0.197, bulge 0.085 (source units).
      assert.ok(visible > 0.197 * 1.08 && visible < 0.197 * 1.3, `${h} ${nm} visible radius ${visible.toFixed(3)} (larger)`);
      assert.ok(bulge < 0.085 * 0.85, `${h} ${nm} bulge ${bulge.toFixed(3)} (less)`);
      const L = eyeFrame(s, nm);
      const layer = (n: string): { r: number; d: number; z: number; y: number } => {
        const p = part(s.parts, `${n}-${nm}`);
        const q = L(p.position);
        return { r: p.params.radius! / u, d: (p.params.radius! * p.scale[2]) / u, z: q[2], y: q[1] };
      };
      const ballZ = (rho: number): number => c * Math.sqrt(Math.max(0, 1 - (rho / a) ** 2));
      const iris = layer('eye-iris'), ring = layer('eye-ring'), pupil = layer('eye-pupil');
      assert.ok(iris.r / visible > 0.8, `${h} iris covers ${(iris.r / visible).toFixed(2)} of the visible eye (dark-eyed)`);
      assert.ok(pupil.r / iris.r > 0.6, 'large pupil');
      // Each layer's rim is on or above the surface below it, and its front is not far above the eyeball front.
      assert.ok(iris.z >= ballZ(iris.r) - 1e-3, `${h} iris rim on the eyeball`);
      assert.ok(ring.z >= ballZ(ring.r) - 1e-3 && ring.r > iris.r, 'dark rim just outside the iris');
      assert.ok(pupil.z >= iris.z + iris.d * Math.sqrt(1 - (pupil.r / iris.r) ** 2) - 1e-3, 'pupil rim on the iris');
      for (const t of [iris, ring, pupil]) assert.ok(t.z + t.d - c < 0.02, 'no layer stands far out of the eye');
      // Catchlights on the iris line (y = the gaze lift): the renderer's blink squashes each eye part about its own centre.
      for (const n of ['eye-highlight', 'eye-highlight-b']) near(layer(n).y, iris.y, 2e-3, `${h} ${n} on the blink line`);
      near(iris.y, pupil.y, 5e-4); // positions are rounded to 1e-4 scene units
    }
  }
});

test('round 2 upper lid: a tapered roll on the upper rim in the skin colour, closure Fresh 15% / Wilted 30%, lying on the face (no brim)', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const wy = h === 'fresh' ? 1 : WILT_EYE_SCALE_Y;
    const close = h === 'fresh' ? SEAHORSE_LID_CLOSE_FRESH : WILT_LID_CLOSE.seahorse;
    for (const nm of ['left', 'right']) {
      const name = h === 'fresh' ? `upper-lid-${nm}` : `lid-${nm}`;
      const lid = part(s.parts, name);
      assert.equal(lid.kind, 'tube');
      assert.equal(lid.group, 'head', 'moves with the head (droop, tap lift)');
      assert.equal(lid.color, part(s.parts, 'body').color, 'skin colour');
      assert.ok(!s.parts.some((p) => p.name === (h === 'fresh' ? `lid-${nm}` : `upper-lid-${nm}`)), 'one lid per eye');
      const L = eyeFrame(s, nm);
      const pts = (lid.points as Vec3[]).map((p) => L([p[0] + s.headGroup.pivot[0], p[1] + s.headGroup.pivot[1], p[2] + s.headGroup.pivot[2]].map((v, i) => v - s.headGroup.pivot[i]!) as Vec3));
      const prof = lid.radiusProfile!;
      const mid = Math.floor(pts.length / 2);
      const r = prof[mid]!.radius / u;
      const edge = pts[mid]![1] - r;
      near((SEAHORSE_EYE.a * wy - edge) / (2 * SEAHORSE_EYE.a * wy), close, 0.01, `${h} ${nm} closure`);
      assert.ok(prof[0]!.radius < 0.5 * prof[mid]!.radius && prof[prof.length - 1]!.radius < 0.5 * prof[mid]!.radius, 'thin ends (no slab)');
      // On the face: each roll centre rests on the surface it covers (the higher of the skin and the eyeball, half sunk), so the roll stands
      // at most about half its radius above it; and nothing stands more than 0.12 above the skin (the a84e3d8 wilted lid stood 0.20 above it).
      for (const [j, p] of (lid.points as Vec3[]).entries()) {
        const wpt: Vec3 = [p[0] + s.headGroup.pivot[0], p[1] + s.headGroup.pivot[1], p[2] + s.headGroup.pivot[2]];
        const g = skinGap(s, wpt) / u;
        const q = pts[j]!;
        const eyeTop = SEAHORSE_EYE.c * Math.sqrt(Math.max(0, 1 - (q[0] / SEAHORSE_EYE.a) ** 2 - (q[1] / (SEAHORSE_EYE.a * wy)) ** 2));
        const above = Math.min(g, q[2] - eyeTop); // height of the roll centre above the covered surface
        const rr = prof[j]!.radius / u;
        assert.ok(above > -1.2 * rr && above + rr < 0.6 * rr + 0.012, `${h} ${nm} lid point ${j} rests on the face (above ${above.toFixed(3)}, r ${rr.toFixed(3)})`);
        assert.ok(g + rr < 0.12, `${h} ${nm} lid point ${j} no brim (${(g + rr).toFixed(3)} above the skin)`);
      }
      // The roll spans the visible eye and covers the eye top: it runs from one corner to the other above the eye centre.
      const xs = pts.map((p) => p[0]);
      assert.ok(Math.max(...xs) - Math.min(...xs) > 1.6 * SEAHORSE_EYE.a * Math.sqrt(1 - (SEAHORSE_EYE.sink / SEAHORSE_EYE.c) ** 2) * 0.97 - 0.05);
      assert.ok(pts.every((p) => p[1] > 0), 'above the eye centre');
      assert.ok(pts[mid]![1] + r >= SEAHORSE_EYE.a * wy * Math.sqrt(1 - (SEAHORSE_EYE.sink / SEAHORSE_EYE.c) ** 2) - 0.01, `${h} covers the visible eye top`);
    }
  }
  const arc = seahorseLidArc(0.15, 1);
  near(arc.edge, SEAHORSE_EYE.a * 0.7, 1e-12);
});

test('round 2 brow: a short arched stroke on the skin above the lid, darker derived tone, clear of the eye, lid and coronet', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const piv = s.headGroup.pivot;
    for (const nm of ['left', 'right']) {
      const brow = part(s.parts, `brow-${nm}`);
      assert.equal(brow.kind, 'tube');
      assert.equal(brow.group, 'head');
      assert.ok(lightness(brow.color) < lightness(part(s.parts, 'body').color), 'darker than the skin');
      const W = (brow.points as Vec3[]).map((p): Vec3 => [p[0] + piv[0], p[1] + piv[1], p[2] + piv[2]]);
      let length = 0;
      for (let i = 1; i < W.length; i++) length += len(sub(W[i]!, W[i - 1]!));
      assert.ok(length / u > 0.15 && length / u < 0.45, `${h} short (${(length / u).toFixed(2)})`);
      const L = eyeFrame(s, nm);
      const lid = part(s.parts, h === 'fresh' ? `upper-lid-${nm}` : `lid-${nm}`);
      const lidTop = Math.max(...(lid.points as Vec3[]).map((p, j) => L([p[0] + piv[0], p[1] + piv[1], p[2] + piv[2]])[1] + lid.radiusProfile![j]!.radius / u));
      for (const w of W) {
        near(skinGap(s, w) / u, 0.004, 0.02, `${h} ${nm} brow on the skin`);
        const q = L(w);
        assert.ok(q[1] > lidTop, `${h} ${nm} above the lid (${q[1].toFixed(3)} > ${lidTop.toFixed(3)})`);
        const e = (q[0] / SEAHORSE_EYE.a) ** 2 + (q[1] / (SEAHORSE_EYE.a * (h === 'fresh' ? 1 : WILT_EYE_SCALE_Y))) ** 2 + (q[2] / SEAHORSE_EYE.c) ** 2;
        assert.ok(e > 1.2, 'outside the eyeball');
        for (const c of crownWorld(s)) assert.ok(len(sub(w, c.p)) > c.r + 0.02 * u, 'clear of the coronet');
      }
    }
  }
});

test('round 2 blink and tap lift: eye, lid and brow sit where the skin moves rigidly with the head, so the L70 head lift opens no gap', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const m = spineMotionOf(part(s.parts, 'body'), s.headGroup.pivot)!;
    const piv = s.headGroup.pivot;
    const u = unitOf(s);
    const pts: Vec3[] = [];
    for (const p of s.parts.filter((q) => q.group === 'head' && /^(eye-|upper-lid-|lid-|brow-)/.test(q.name))) {
      if (p.points) for (const q of p.points) pts.push([q[0] + piv[0], q[1] + piv[1], q[2] + piv[2]]);
      else pts.push(world(s, p));
    }
    // The skin under them: their lowest point minus the eye radius stays above the end of the neck ramp (deformation weight 1 = rigid).
    const lowest = Math.min(...pts.map((p) => p[1])) - SEAHORSE_EYE.a * u;
    assert.ok(lowest > m.rampY1, `${h} rigid region (${lowest.toFixed(3)} > ${m.rampY1})`);
    // And numerically: lifting the head moves a skin point under the eye exactly like the head group (same rotation about the pivot).
    const eye = world(s, part(s.parts, 'eye-right'));
    const k = m.factor;
    const out = new Float32Array(3);
    const lift = (6 * Math.PI) / 180;
    deformSeahorseSpine([eye[0] / k, eye[1] / k, eye[2] / k], out, m, 0, 0, lift);
    const d = sub(eye, piv);
    const rigid: Vec3 = [piv[0] + d[0], piv[1] + d[1] * Math.cos(-lift) - d[2] * Math.sin(-lift), piv[2] + d[1] * Math.sin(-lift) + d[2] * Math.cos(-lift)];
    assert.ok(len(sub([out[0]! * k, out[1]! * k, out[2]! * k], rigid)) < 1e-6 * u + 1e-9);
  }
  // Blink (renderer): only eye-* meshes are squashed; lids and brows are not, so the lid stays over the closing eye.
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("const isEye = part.name.startsWith('eye');"));
  for (const n of ['upper-lid-left', 'lid-left', 'brow-left']) assert.ok(!n.startsWith('eye'));
});

// ---- round 3: the tail reads as one body curling to its tip; the snout and the coronet grow out of the head ----
test('round 3 tail lines: one continuous flush line per side from where the tail leaves the body to the tip, tapering, darker derived tone, swaying with the tail', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const body = part(s.parts, 'body');
    const m = spineMotionOf(body, s.headGroup.pivot)!;
    for (const [nm, side] of [['left', -1], ['right', 1]] as const) {
      const line = part(s.parts, `tail-line-${nm}`);
      assert.equal(line.group, undefined);
      assert.equal(line.params.tailAccent, 1);
      const pts = line.points as Vec3[];
      const prof = line.radiusProfile!;
      assert.equal(prof.length, pts.length);
      // Starts at the tail root on the lower body and ends at the tail tip.
      near(len(sub(pts[0]!, ringAt(s, 7.6).p)), ringAt(s, 7.6).r, 0.02 * u, 'start on the skin at the tail root');
      near(len(sub(pts[pts.length - 1]!, ringAt(s, 0.15).p)), ringAt(s, 0.15).r, 0.01 * u, 'end at the tip');
      // Continuous: no gaps between samples, each point on the skin (flush), on its own side.
      for (let j = 0; j < pts.length; j++) {
        if (j > 0) assert.ok(len(sub(pts[j]!, pts[j - 1]!)) < 0.12 * u, `${h} ${nm} continuous at ${j}`);
        const w = prof[j]!.radius;
        // Flush on its own tail ring (sunk 0.6 of its width); near the root the wider belly can cover it (it fades in there).
        const i = 7.6 - ((7.6 - 0.15) * j) / (pts.length - 1);
        const own = ringAt(s, i);
        near(len(sub(pts[j]!, own.p)) - own.r, -0.6 * w, 0.01 * u, `${h} ${nm} point ${j} flush on its ring`);
        assert.ok(skinGap(s, pts[j]!) + w < 0.5 * w + 0.002 * u, 'stands out at most half its width');
      }
      // Not swallowed by another turn of the coil: away from its own place on the spine, no ring of the tail contains it.
      const rs = rings(s);
      for (const [j, p] of pts.entries()) {
        const i = 7.6 - ((7.6 - 0.15) * j) / (pts.length - 1);
        if (i > 6.5) continue; // the root fades in under the belly on purpose
        const other = rs.filter((_, k) => Math.abs(k / PER - i) > 1.5 && k / PER < 7);
        assert.ok(Math.min(...other.map((q) => len(sub(p, q.p)) - q.r)) > 0, `${h} ${nm} point ${j} not inside another coil turn`);
      }
      // Tapers toward the tip, never wider than a third of the tail there.
      assert.ok(prof[prof.length - 1]!.radius < 0.4 * Math.max(...prof.map((e) => e.radius)), 'thin at the tip');
      assert.ok(prof[0]!.radius < Math.max(...prof.map((e) => e.radius)), 'fades in at the root');
      // Darker derived tone, between the skin and the band tone family.
      assert.ok(lightness(line.color) < lightness(body.color), 'darker than the skin');
      // Most of it is in the tail sway range (it moves with the tail), the start stays still with the body.
      assert.ok(pts.filter((p) => p[1] < m.tailY1).length > 0.6 * pts.length);
    }
    // The two lines are on opposite sides of the tail (mirror across the spine plane).
    const L = part(s.parts, 'tail-line-left').points as Vec3[];
    const R = part(s.parts, 'tail-line-right').points as Vec3[];
    const mid = Math.floor(L.length / 2);
    const c = ringAt(s, 3).p;
    assert.ok(L[mid]![0] < c[0] && R[mid]![0] > c[0], 'left on -x, right on +x');
  }
});

test('round 3 tail bands: five graduated bands, closer toward the tip, thinner than R2, so the coil does not read as a jointed leg', () => {
  const s = SEA();
  const bands = s.parts.filter((p) => p.name.startsWith('tail-band-'));
  assert.equal(bands.length, 5);
  const d = descSpine(s);
  const arcAt = (idx: number): number => { let L = 0; let prev = d.at(0).p; for (let i = 1; i <= 400; i++) { const c = d.at((idx / 24) * (i / 400)).p; L += len(sub(c, prev)); prev = c; } return L; };
  const gaps = SEAHORSE_TAIL_BANDS.slice(1).map((x, i) => arcAt(x) - arcAt(SEAHORSE_TAIL_BANDS[i]!));
  for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i]! > gaps[i - 1]!, `spacing grows toward the body: ${gaps.map((g) => g.toFixed(3)).join(', ')}`);
  for (const [i, b] of bands.entries()) assert.ok(b.params.tube! <= 0.125 * ringAt(s, SEAHORSE_TAIL_BANDS[i]!).r + 0.005 * unitOf(s) + 1e-4, `band ${i} thin`);
});

test('round 3 snout fillet: fills only the inner corner where the head narrows into the tube snout; buried ends, skin colour, smoother outline', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const f = part(s.parts, 'snout-fillet');
    assert.equal(f.group, 'head');
    assert.equal(f.color, part(s.parts, 'body').color);
    const piv = s.headGroup.pivot;
    const pts = (f.points as Vec3[]).map((p): Vec3 => [p[0] + piv[0], p[1] + piv[1], p[2] + piv[2]]);
    const prof = f.radiusProfile!;
    // Centre line on the spine; radius >= 97% of the skin radius, at most 0.07 above it; both ends buried.
    const eff: number[] = [];
    const baseR: number[] = [];
    for (const [j, p] of pts.entries()) {
      const i = SEAHORSE_SNOUT_FILLET[0] + ((SEAHORSE_SNOUT_FILLET[1] - SEAHORSE_SNOUT_FILLET[0]) * j) / (pts.length - 1);
      const g = ringAt(s, i);
      assert.ok(len(sub(p, g.p)) < 2e-3 * u, `point ${j} on the spine`);
      const r = prof[j]!.radius;
      assert.ok(r >= 0.97 * g.r - 2e-4 && r - g.r < 0.08 * u, `${h} radius ${j}: ${(r / u).toFixed(3)} vs skin ${(g.r / u).toFixed(3)}`);
      eff.push(Math.max(r, g.r) / u);
      baseR.push(g.r / u);
    }
    assert.ok(prof[0]!.radius < ringAt(s, SEAHORSE_SNOUT_FILLET[0]).r && prof[prof.length - 1]!.radius < ringAt(s, SEAHORSE_SNOUT_FILLET[1]).r, 'ends buried');
    assert.ok(eff.some((r, j) => r > baseR[j]! + 0.01), 'it does fill the corner');
    assert.ok(Math.max(...eff.map((r, j) => r - baseR[j]!)) < 0.045, 'restrained: at most 0.045 above the skin');
    // Softer corner, no new edge: the peak curvature of the visible radius (max of skin and fillet, second difference per index squared,
    // including 0.3 index past both ends) is at most 70% of the skin's. One evaluator for both (the spine's own radius function), and the
    // description's fillet profile is checked against it.
    const sp = seahorseSpine({ unit: u, fullness: 1, leanRad: 0, droopRad: 0 });
    const [a0, a1] = SEAHORSE_SNOUT_FILLET;
    const slope = (i: number): number => (sp.radiusAt(i + 1e-3) - sp.radiusAt(i - 1e-3)) / 2e-3;
    const fil = (t: number): number => seahorseFilletRadius(sp.radiusAt(a0), slope(a0), sp.radiusAt(a1), slope(a1), a1 - a0, t);
    prof.forEach((e, j) => near(e.radius, fil(j / (prof.length - 1)) * (0.97 + 0.03 * Math.sin((Math.PI * j) / (prof.length - 1)) ** 0.5), 2e-4, `profile ${j}`));
    const vis = (withFillet: boolean): number[] => Array.from({ length: 241 }, (_, k) => {
      const i = a0 - 0.3 + ((a1 - a0 + 0.6) * k) / 240;
      const g = sp.radiusAt(i);
      if (!withFillet || i <= a0 || i >= a1) return g / u;
      return Math.max(g, fil((i - a0) / (a1 - a0))) / u;
    });
    const peak = (r: number[]): number => { const h2 = ((a1 - a0 + 0.6) / 240) ** 2; return Math.max(...r.slice(1, -1).map((v, j) => Math.abs(r[j]! - 2 * v + r[j + 2]!) / h2)); };
    const before = peak(vis(false)), after = peak(vis(true));
    assert.ok(after < 0.7 * before, `${h} corner peak curvature ${after.toFixed(3)} vs ${before.toFixed(3)}`);
    assert.ok(Array.from({ length: 101 }, (_, k) => fil(k / 100) - sp.radiusAt(a0 + ((a1 - a0) * k) / 100)).every((d) => d > -1e-6 * u), 'never below the skin');
    // The smile on each cheek stays on top of the fillet (its points stand 0.004 above the fillet surface where the fillet is above the skin).
    for (const nm of ['left', 'right']) {
      for (const q of part(s.parts, `smile-${nm}`).points as Vec3[]) {
        const w: Vec3 = [q[0] + piv[0], q[1] + piv[1], q[2] + piv[2]];
        // Ring surface (as the renderer builds it): the radial distance from the nearest centre-line point, minus the fillet radius there.
        let best = { d: Infinity, r: 0 };
        for (let j = 0; j < pts.length - 1; j++) for (let k = 0; k <= 10; k++) {
          const c: Vec3 = [pts[j]![0] + ((pts[j + 1]![0] - pts[j]![0]) * k) / 10, pts[j]![1] + ((pts[j + 1]![1] - pts[j]![1]) * k) / 10, pts[j]![2] + ((pts[j + 1]![2] - pts[j]![2]) * k) / 10];
          const d = len(sub(w, c));
          if (d < best.d) best = { d, r: prof[j]!.radius + ((prof[j + 1]!.radius - prof[j]!.radius) * k) / 10 };
        }
        const gap = best.d - best.r;
        assert.ok(gap > -0.003 * u, `${h} smile-${nm} not buried in the fillet (${(gap / u).toFixed(4)})`);
      }
    }

    // The mouth parts are unchanged and stay at the snout end, outside the fillet.
    assert.ok(len(sub(world(s, part(s.parts, 'snout-lip')), pts[pts.length - 1]!)) > 0.3 * u);
  }
});

test('round 3 scope: head motion region, approved spine and the other species are unchanged by the new accents', () => {
  for (const f of ['Mammalia', 'Aves', 'Octopodidae', 'Insecta', 'Zzz']) {
    const sc = buildScene({ ...base(), headFamily: f }, 'fresh');
    assert.ok(!sc.parts.some((p) => /^(tail-line-|snout-fillet)/.test(p.name)), f);
  }
  const s = SEA();
  const m = spineMotionOf(part(s.parts, 'body'), s.headGroup.pivot)!;
  // The fillet lies in the rigid head region (the tap lift moves it exactly with the skin under it).
  const piv = s.headGroup.pivot;
  for (const p of part(s.parts, 'snout-fillet').points as Vec3[]) assert.ok(p[1] + piv[1] > m.rampY1);
  (part(s.parts, 'body').points as Vec3[]).forEach((q, i) => assert.ok(len(sub(q, seahorseFromSource(SEAHORSE_SPINE[i]!, unitOf(s)))) < 2e-6, `knot ${i}`));
});

// ---- round 4: the coronet is ONE swept surface: a low ridge along the crest with five rounded crowns growing out of it ----
test('round 4 coronet: one surface from forehead to the back of the head, low continuous ridge, five rounded crowns at the R3 tip places, no stems or base parts', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    assert.ok(!s.parts.some((p) => /^crest-/.test(p.name)), 'no R3 stems, tip balls or base ridge');
    const crown = part(s.parts, 'crown');
    assert.equal(crown.kind, 'tube');
    assert.equal(crown.group, 'head');
    assert.equal(crown.params.tubularSegments, undefined, 'default renderer tessellation');
    assert.equal(crown.params.radialSegments, undefined);
    near(crown.scale[0], SEAHORSE_CORONET_BLADE, 1e-9, 'flattened sideways like a crest');
    const W = crownWorld(s);
    // Along the crest, sampled densely: the surface top above the skin (centre gap + r; the centre is out along the crest normal) and its
    // underside relative to the skin (centre gap - r).
    const above = W.map((q) => skinGap(s, q.p) + q.r);
    const under = W.map((q) => skinGap(s, q.p) - q.r);
    // Underside always in the skin (attached: no gap under any crown, no arch).
    under.forEach((g, i) => assert.ok(g < -0.005 * u, `${h} underside buried at ${i} (${(g / u).toFixed(3)})`));
    // Both ends sink into the skull.
    assert.ok(above[0]! < 0.01 * u && above[above.length - 1]! < 0.01 * u, `${h} ends sink (${(above[0]! / u).toFixed(3)}, ${(above.at(-1)! / u).toFixed(3)})`);
    // Five local maxima (crowns) separated by a low ridge that stays above the skin between them (continuous, not five lumps).
    const peaks: number[] = [];
    for (let i = 2; i < above.length - 2; i++) if (above[i]! > above[i - 1]! && above[i]! >= above[i + 1]! && above[i]! > 0.08 * u) peaks.push(i);
    assert.equal(peaks.length, 5, `${h} five crowns (${peaks.length})`);
    for (let k = 1; k < peaks.length; k++) {
      const valley = Math.min(...above.slice(peaks[k - 1]!, peaks[k]! + 1));
      assert.ok(valley > 0.015 * u, `${h} ridge between crowns ${k - 1} and ${k} stays above the skin (${(valley / u).toFixed(3)})`);
      assert.ok(valley < 0.6 * Math.min(above[peaks[k - 1]!]!, above[peaks[k]!]!), `${h} crowns ${k - 1} and ${k} stand out of the ridge`);
    }
    // The crowns are where the R3 tips were along the crest (front to back) and their caps sit on them.
    for (const [k, i] of peaks.entries()) {
      const cap = part(s.parts, `crown-tip-${k}`);
      const capW = world(s, cap);
      assert.ok(len(sub(capW, W[i]!.p)) < 0.08 * u, `${h} cap ${k} on its crown`);
      near(cap.params.radius!, SEAHORSE_CORONET_CAP * W[i]!.r, 0.01 * u, `${h} cap ${k} radius matches the surface there (no step)`);
      assert.ok(skinGap(s, capW) - cap.params.radius! < -0.003 * u, 'cap is buried in the crown, rounding only its top');
      assert.equal(cap.color, crown.color);
    }
    // Front crown sits over the eyes, the last over the back of the head: in order along the crest.
    const eyeY = world(s, part(s.parts, 'eye-right'))[1];
    assert.ok(W[peaks[0]!]!.p[1] > eyeY, 'front crown above the eyes');
  }
});

test('round 4 coronet: same framing as R3, crown proportions kept, tone derived from the skin and the crown shade, droop and tap lift carry it with the skull', () => {
  const f = SEA();
  const u = unitOf(f);
  // The stored top is the R3 crown top (R3 rounding) and the surface is fitted to it; the framing is that value (Tokyo: 3.1305, as in R3).
  assert.equal(f.framing.height, SEA('stale').framing.height);
  const top = Math.max(...crownWorld(f).map((q) => q.p[1] + q.r));
  near(top, part(f.parts, 'crown').params.crownTop!, 5e-4, 'stored top = the surface top (between-sample curve and rounding)');
  near(f.framing.height, part(f.parts, 'crown').params.crownTop!, 1e-4);
  // Crown heights above the skin: 0.15 to 0.30 source units (the R3 tips stood 0.16 to 0.27).
  const W = crownWorld(f);
  const above = W.map((q) => skinGap(f, q.p) + q.r);
  assert.ok(Math.max(...above) / u > 0.15 && Math.max(...above) / u < 0.32, `tallest crown ${(Math.max(...above) / u).toFixed(3)}`);
  // Droop and tap lift: the crown lies in the rigid head region (the skin under it moves exactly with the head group).
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const m = spineMotionOf(part(s.parts, 'body'), s.headGroup.pivot)!;
    for (const q of crownWorld(s)) assert.ok(q.p[1] - q.r > m.rampY1, `${h} crown in the rigid head region`);
  }
  // Colours: one tone, through the wilt rule.
  const bp = base().palettes.body.primary;
  const w = SEA('stale');
  assert.equal(part(w.parts, 'crown').color, wiltColor(part(f.parts, 'crown').color));
  assert.ok(lightness(part(f.parts, 'crown').color) < lightness(bp) && lightness(part(f.parts, 'crown').color) > lightness(crownShade(bp)));
  // Bulk and lean: still five crowns, ends in the skull, underside buried.
  for (const o of [{ bulk: 1.3 }, { bulk: 0.8, postureTiltDeg: -12 }, { postureTiltDeg: 14 }]) {
    const s = SEA('fresh', o);
    const Ws = crownWorld(s);
    assert.ok(Ws.every((q) => skinGap(s, q.p) - q.r < -0.003 * unitOf(s)), JSON.stringify(o));
  }
});

// ---- round 5: the crown root: a skin-coloured fillet carries the scalp up to the coronet (no dark ribbon on the head) ----
// The fillet surface in world units: dense rings (centre, radius, in-plane up and side axes) as the renderer builds the tube.
const rootRings = (s: ReturnType<typeof buildScene>, n = 240): { c: Vec3; r: number; up: Vec3 }[] => {
  const L = part(s.parts, 'crown-root');
  const piv = s.headGroup.pivot;
  const P = (L.points as Vec3[]).map((p): Vec3 => [p[0] + piv[0], p[1] + piv[1], p[2] + piv[2]]);
  const m = arcMap(P, 200);
  return Array.from({ length: n + 1 }, (_, j) => {
    const t = m.u2t(j / n);
    const c = crEval(P, t);
    const T = sub(crEval(P, Math.min(1, t + 1e-3)), crEval(P, Math.max(0, t - 1e-3)));
    const tl = len(T);
    const up: Vec3 = [0, -T[2] / tl, T[1] / tl]; // x cross T: the in-plane normal (the spine is planar in x = const)
    return { c, r: profileAt(L.radiusProfile!, j / n), up };
  });
};
const rootGap = (rr: { c: Vec3; r: number }[], w: readonly number[]): number => Math.min(...rr.map((q) => len(sub(w, q.c)) - q.r));

test('round 5 crown root: one skin-coloured fillet in the head group, centre line parallel to the spine, low, ends buried; only this mesh is finer', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const L = part(s.parts, 'crown-root');
    assert.equal(L.kind, 'tube');
    assert.equal(L.group, 'head');
    assert.equal(L.color, part(s.parts, 'body').color, 'skin colour: no colour step where it meets the scalp');
    assert.deepEqual([L.params.tubularSegments, L.params.radialSegments], [SEAHORSE_CROWN_ROOT.rings, SEAHORSE_CROWN_ROOT.sides]);
    assert.ok(L.params.crownTop! <= s.framing.height + 1e-9, 'below the coronet top (framing unchanged)');
    const rr = rootRings(s);
    // Centre line: on the spine's crest normal at offset share x local radius from the spine (rings stay in the head's sections).
    for (const [j, q] of rr.entries()) {
      if (j % 12) continue;
      const g = skinGap(s, q.c) / u; // the centre is inside the head
      assert.ok(g < -0.1, `${h} centre ${j} inside the head (${g.toFixed(3)})`);
    }
    // Heights above the skin along the crest: at most 0.08 (under the crowns), both ends buried.
    const top = rr.map((q) => skinGap(s, [q.c[0] + q.up[0] * q.r, q.c[1] + q.up[1] * q.r, q.c[2] + q.up[2] * q.r]) / u);
    const upSign = top[Math.floor(top.length / 2)]! > 0 ? 1 : -1;
    const tops = rr.map((q) => skinGap(s, [q.c[0] + upSign * q.up[0] * q.r, q.c[1] + upSign * q.up[1] * q.r, q.c[2] + upSign * q.up[2] * q.r]) / u);
    assert.ok(Math.max(...tops) < 0.085, `${h} low: ${Math.max(...tops).toFixed(3)}`);
    assert.ok(tops[0]! < 0 && tops[tops.length - 1]! < 0, `${h} ends buried (${tops[0]!.toFixed(3)}, ${tops.at(-1)!.toFixed(3)})`);
    assert.ok(tops.filter((t) => t > 0.02).length > 0.6 * tops.length, 'stands along most of the crest');
  }
});

test('round 5 crown root: covers the low ridge (no dark band), the five crowns still stand out of it, no stray coronet specks', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const rr = rootRings(s);
    const W = crownWorld(s, 360);
    // Height of the coronet surface above the skin and above the fillet, along its crest line (its top point: centre + r along the crest normal).
    const above = W.map((q) => skinGap(s, q.p) + q.r);
    const peaks: number[] = [];
    for (let i = 2; i < above.length - 2; i++) if (above[i]! > above[i - 1]! && above[i]! >= above[i + 1]! && above[i]! > 0.08 * u) peaks.push(i);
    assert.equal(peaks.length, 5, `${h} five crowns`);
    // The top of a coronet section: centre + r along the skin's outward normal there (numerical gradient of the skin gap).
    const normalAt = (p: Vec3): Vec3 => {
      const e = 0.003 * u;
      const g: Vec3 = [0, 1, 2].map((a) => { const d: Vec3 = [0, 0, 0]; d[a] = e; return (skinGap(s, [p[0] + d[0], p[1] + d[1], p[2] + d[2]]) - skinGap(s, [p[0] - d[0], p[1] - d[1], p[2] - d[2]])) / (2 * e); }) as Vec3;
      const gl = len(g) || 1;
      return [g[0] / gl, g[1] / gl, g[2] / gl];
    };
    const normals = new Map<Vec3, Vec3>();
    const nrmOf = (p: Vec3): Vec3 => { let n = normals.get(p); if (!n) { n = normalAt(p); normals.set(p, n); } return n; };
    const topOf = (q: { p: Vec3; r: number }): Vec3 => { const n = nrmOf(q.p); return [q.p[0] + n[0] * q.r, q.p[1] + n[1] * q.r, q.p[2] + n[2] * q.r]; };
    // Each crown stands out of the fillet by at least 55% of its height above the skin (5 rounded crowns kept).
    for (const [k, i] of peaks.entries()) {
      const tip = topOf(W[i]!);
      const abovefillet = rootGap(rr, tip);
      assert.ok(abovefillet > 0.55 * above[i]!, `${h} crown ${k} stands ${(abovefillet / u).toFixed(3)} out of the fillet (height ${(above[i]! / u).toFixed(3)})`);
    }
    // Between the crowns, where the coronet is only its low ridge, the ridge is inside the fillet everywhere (top and flanks): the dark band is
    // gone and those gaps are skin. (Where two crowns stand close their bases join in a higher saddle, which is part of the crowns.)
    const valleys: number[] = [];
    let lowValleys = 0;
    // A point on the coronet section at angle a from its top (sideways = x, flattened by the blade scale; up = the skin normal).
    const sideways = (q: { p: Vec3; r: number }, a: number): Vec3 => { const n = nrmOf(q.p); return [q.p[0] + Math.sin(a) * q.r * SEAHORSE_CORONET_BLADE + n[0] * Math.cos(a) * q.r, q.p[1] + n[1] * Math.cos(a) * q.r, q.p[2] + n[2] * Math.cos(a) * q.r]; };
    for (let k = 1; k < peaks.length; k++) {
      const vi = peaks[k - 1]! + above.slice(peaks[k - 1]!, peaks[k]! + 1).indexOf(Math.min(...above.slice(peaks[k - 1]!, peaks[k]! + 1)));
      valleys.push(above[vi]! / u);
      if (above[vi]! > (SEAHORSE_CORONET_RIDGE_HEIGHT + 0.02) * u) continue; // a high saddle where two crowns meet is part of the crowns
      lowValleys++;
      for (const a of [-1.2, -0.6, 0, 0.6, 1.2]) {
        const pt = sideways(W[vi]!, a);
        assert.ok(rootGap(rr, pt) < 0 || skinGap(s, pt) < 0, `${h} ridge between crowns ${k - 1} and ${k} covered (angle ${a}): pokes ${(rootGap(rr, pt) / u).toFixed(4)}, skin ${(skinGap(s, pt) / u).toFixed(4)}, valley height ${(above[vi]! / u).toFixed(4)}`);
      }
    }
    // No slivers: each crown breaks out of the fillet steeply. Along the crest, from where a crown first shows (0.003 out of the fillet) to where
    // it stands 0.02 out takes less than 0.03 of the crest length; a long thin tail would show as a stray speck (the R5 first fillet left one
    // at the forehead, 0.07 long).
    const outAt = W.map((q) => Math.max(...[-1.4, -0.9, -0.5, -0.2, 0, 0.2, 0.5, 0.9, 1.4].map((a) => { const pt = sideways(q, a); return skinGap(s, pt) > 0 ? rootGap(rr, pt) : -1; })));
    const tails: number[] = [];
    for (let i = 1; i < W.length; i++) {
      if (outAt[i]! >= 0.003 * u && outAt[i - 1]! < 0.003 * u) { // a crown starts showing (front side)
        let j = i; while (j < W.length - 1 && outAt[j]! < 0.02 * u && outAt[j]! >= 0.003 * u) j++;
        tails.push(W[j]!.f - W[i]!.f);
      }
      if (outAt[i - 1]! >= 0.003 * u && outAt[i]! < 0.003 * u) { // a crown stops showing (back side)
        let j = i - 1; while (j > 0 && outAt[j]! < 0.02 * u && outAt[j]! >= 0.003 * u) j--;
        tails.push(W[i - 1]!.f - W[j]!.f);
      }
    }
    if (process.env.SPECK_DEBUG) console.log('TAILS', h, tails.map((t) => t.toFixed(3)).join(' '));
    for (const t of tails) assert.ok(t < 0.03, `${h} thin coronet tail ${t.toFixed(3)} long`);
    assert.ok(lowValleys >= 2, `${h} low ridge gaps between crowns: ${valleys.map((v) => v.toFixed(3)).join(', ')}`);
    // No specks: the coronet is visible (outside skin and fillet) only around the crowns, in at most five runs (one per crown or joined pair).
    const vis = W.map((q, i) => [-1.4, -0.8, -0.3, 0, 0.3, 0.8, 1.4].some((a) => { const pt = sideways(q, a); return skinGap(s, pt) > 0 && rootGap(rr, pt) > 0.003 * u; }) ? i : -1).filter((i) => i >= 0);
    let runs = 0;
    for (let j = 0; j < vis.length; j++) if (j === 0 || vis[j]! !== vis[j - 1]! + 1) runs++;
    assert.ok(runs >= 5 - (peaks.length - 1 - lowValleys) && runs <= 5, `${h} visible coronet in ${runs} runs`);
    // Every visible coronet sample is within a crown's half width of a crown apex (no stray speck along the ridge or at the ends).
    for (const i of vis) assert.ok(peaks.some((pk) => Math.abs(W[pk]!.f - W[i]!.f) < 0.09), `${h} visible coronet at arc ${W[i]!.f.toFixed(3)} belongs to a crown`);
  }
});

test('round 5 crown root: meets the drawn skin at a shallow angle along a smooth seam (it follows the 48-ring body chords, no sawtooth)', () => {
  const s = SEA();
  const u = unitOf(s);
  const b = part(s.parts, 'body');
  const k = b.scale[0];
  const P = (b.points as Vec3[]).map((p): Vec3 => [p[0] * k, p[1] * k, p[2] * k]);
  const m = arcMap(P, 200);
  const rings48 = Array.from({ length: SEAHORSE_BODY_MESH_RINGS + 1 }, (_, i) => ({ c: crEval(P, m.u2t(i / SEAHORSE_BODY_MESH_RINGS)), r: profileAt(b.radiusProfile!, i / SEAHORSE_BODY_MESH_RINGS) * k }));
  // The body mesh as the renderer draws it along its length: straight between its 48 rings.
  const meshGap = (X: Vec3): number => {
    let best = Infinity;
    for (let i = 0; i < rings48.length - 1; i++) {
      const A = rings48[i]!, B = rings48[i + 1]!;
      if (Math.min(len(sub(X, A.c)), len(sub(X, B.c))) > 3 * (A.r + B.r)) continue;
      for (let q = 0; q <= 16; q++) {
        const w = q / 16;
        const c: Vec3 = [A.c[0] + (B.c[0] - A.c[0]) * w, A.c[1] + (B.c[1] - A.c[1]) * w, A.c[2] + (B.c[2] - A.c[2]) * w];
        best = Math.min(best, len(sub(X, c)) - (A.r + (B.r - A.r) * w));
      }
    }
    return best;
  };
  const rr = rootRings(s, 160);
  const seam: number[] = [];
  const cross: number[] = [];
  for (const q of rr) {
    let up = q.up;
    const at = (a: number, sg = 1): Vec3 => [q.c[0] + q.r * Math.sin(a), q.c[1] + sg * q.r * Math.cos(a) * up[1], q.c[2] + sg * q.r * Math.cos(a) * up[2]];
    if (meshGap(at(0)) < meshGap(at(0, -1))) up = [0, -up[1], -up[2]];
    if (meshGap(at(0)) <= 0) continue; // buried ends
    let lo = 0, hi = Math.PI / 2;
    for (let it = 0; it < 26; it++) { const a = (lo + hi) / 2; if (meshGap(at(a)) > 0) lo = a; else hi = a; }
    seam.push(lo);
    // Crossing angle: between the fillet's surface direction and the skin's at the seam (in the section): from the gap slope across the seam.
    const d = 0.01;
    const slope = (meshGap(at(lo - d)) - meshGap(at(lo + d))) / (2 * d * q.r);
    cross.push(Math.asin(Math.min(1, Math.max(0, slope))));
  }
  assert.ok(seam.length > 100, 'the fillet stands along most of its length');
  // Smooth seam, no sawtooth from the body chords or kinks: away from the two buried ends, the seam's second difference between neighbouring
  // samples (about 0.03 apart) stays below 1.5 degrees, and its first difference below 4 degrees.
  let zig = 0, step = 0;
  for (let i = 6; i < seam.length - 6; i++) {
    zig = Math.max(zig, Math.abs(seam[i + 1]! - 2 * seam[i]! + seam[i - 1]!));
    step = Math.max(step, Math.abs(seam[i]! - seam[i - 1]!));
  }
  if (process.env.SEAM_DEBUG) console.log('SEAM', seam.map((x) => ((x * 180) / Math.PI).toFixed(1)).join(' '));
  assert.ok((zig * 180) / Math.PI < 1.5, `seam zigzag ${((zig * 180) / Math.PI).toFixed(2)} deg`);
  assert.ok((step * 180) / Math.PI < 4, `seam step ${((step * 180) / Math.PI).toFixed(2)} deg`);
  // Shallow: the median crossing angle is below 40 degrees (R4's coronet met the scalp nearly square).
  const sorted = [...cross].sort((a, b2) => a - b2);
  const med = (sorted[Math.floor(sorted.length / 2)]! * 180) / Math.PI;
  assert.ok(med < 40 && med > 5, `median crossing angle ${med.toFixed(1)} deg`);
  void u;
});

test('round 5 crown root: in the rigid head region (tap lift and breathing carry it with the skull), clear of eyes, lids, brows and head spots', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = SEA(h);
    const u = unitOf(s);
    const m = spineMotionOf(part(s.parts, 'body'), s.headGroup.pivot)!;
    const rr = rootRings(s, 120);
    for (const q of rr) for (let a = 0; a < 48; a++) {
      const ang = (2 * Math.PI * a) / 48;
      const p: Vec3 = [q.c[0] + q.r * Math.sin(ang), q.c[1] + q.r * Math.cos(ang) * q.up[1], q.c[2] + q.r * Math.cos(ang) * q.up[2]];
      if (skinGap(s, p) > 0) assert.ok(p[1] > m.rampY1, `${h} visible fillet at y ${p[1].toFixed(3)} is in the rigid region (> ${m.rampY1})`);
    }
    const piv = s.headGroup.pivot;
    for (const p of s.parts.filter((x) => x.group === 'head' && /^(eye-|upper-lid-|lid-|brow-|spot-head-)/.test(x.name))) {
      const pts: Vec3[] = p.points ? (p.points as Vec3[]).map((q) => [q[0] + piv[0], q[1] + piv[1], q[2] + piv[2]]) : [world(s, p)];
      for (const w of pts) assert.ok(rootGap(rr, w) > 0.03 * u, `${h} ${p.name} clear of the fillet`);
    }
  }
  for (const f of ['Mammalia', 'Aves', 'Octopodidae', 'Insecta', 'Zzz']) assert.ok(!buildScene({ ...base(), headFamily: f }, 'fresh').parts.some((p) => p.name === 'crown-root'), f);
});
