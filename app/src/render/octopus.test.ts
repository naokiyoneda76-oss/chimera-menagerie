import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateCreature } from '../creature/generate.ts';
import { CITIES, type CityPreset } from '../data/cities.ts';
import type { CreatureModel, FeedSlices, HealthState } from '../types.ts';
import {
  arcCurve, buildScene, headTint, liftOctopusBody, meridianRingParams, octopusAdvanceTime, octopusArmOf, octopusArmWave, octopusFullnessWeight,
  octopusHubProfile, octopusIdle, octopusLiftOf, octopusMotionRates, octopusRingParams, octopusWavePhase, wiltColor, WILT_DROOP_DEG,
  OCTOPUS_ARMS, OCTOPUS_ARM_COUNT, OCTOPUS_DEPTH_RATIO, OCTOPUS_EYES, OCTOPUS_NECK_Y, OCTOPUS_MANTLE_Y, OCTOPUS_PIXEL_TOLERANCE, OCTOPUS_TESSELLATION,
  OCTOPUS_TUBE_VERTEX_BUDGET, OCTOPUS_WAVE_ORDER,
} from './scene3d.ts';
import type { ScenePart, Vec3 } from './scene3d.ts';

// Octopus integration: #84 rest geometry (one central sweep, eight swept arms, face details), #85 motion as pure functions, per-creature tessellation.
const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices: FeedSlices = {
  weather: { values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Octopus vulgaris', canonicalName: 'Octopus vulgaris', usageKey: 1, matchType: 'EXACT', klass: 'Cephalopoda', family: 'Octopodidae', phylum: 'Mollusca', genus: 'Octopus', resolvedAtUtc: T },
    source: 'live', referenceTimeUtc: T,
  },
} as unknown as FeedSlices;
const octo = (over: Partial<CreatureModel> = {}): CreatureModel => ({ ...generateCreature(slices, tokyo), bulk: 1, posture: 'neutral', postureTiltDeg: 0, aura: null, ...over });
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
const zero = <O extends object>(o: O): O => JSON.parse(JSON.stringify(o, (_k, v) => (v === 0 ? 0 : v))) as O; // -0 reads as 0
const deg = (r: number): number => (r * 180) / Math.PI;
const sweepPts = (s: ReturnType<typeof buildScene>, name: string): { pts: Vec3[]; rad: number[] } => {
  const b = part(s.parts, name);
  return { pts: b.points!.map((p): Vec3 => [p[0] * b.scale[0], p[1] * b.scale[1], p[2] * b.scale[2]]), rad: b.radiusProfile!.map((e) => e.radius * b.scale[0]) };
};
const spine = (s: ReturnType<typeof buildScene>): { pts: Vec3[]; rad: number[] } => {
  const a = sweepPts(s, 'body');
  const b = sweepPts(s, 'mantle');
  return { pts: [...a.pts, ...b.pts.slice(1)], rad: [...a.rad, ...b.rad.slice(1)] };
};

// ---- Independent references, written from the #84 / #85 sources (fresh-common/surface.js, field.js, motion.js; fresh-octopus/octopus.js) ----
function refSpline(pts: number[][], samples: number): number[][] {
  const n = pts.length;
  const get = (i: number): number[] => pts[Math.max(0, Math.min(n - 1, i))]!;
  return Array.from({ length: samples + 1 }, (_, s) => {
    const u = (s / samples) * (n - 1);
    const i = Math.min(n - 2, Math.floor(u));
    const t = u - i;
    const [p0, p1, p2, p3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    return [0, 1, 2].map((a) => 0.5 * (2 * p1[a]! + (-p0[a]! + p2[a]!) * t + (2 * p0[a]! - 5 * p1[a]! + 4 * p2[a]! - p3[a]!) * t * t + (-p0[a]! + 3 * p1[a]! - 3 * p2[a]! + p3[a]!) * t ** 3));
  });
}
const HUB = [
  { c: [-0.04, 2.52, 0], r: [0.68, 0.62, 0.62] },
  { c: [0, 1.96, 0.02], r: [0.52, 0.3, 0.48] },
  { c: [0, 1.02, 0], r: [0.87, 0.78, 0.76] },
];
const hubField = (x: number, y: number, z: number): number =>
  -Math.log(HUB.reduce((acc, e) => {
    const p = [x - e.c[0]!, y - e.c[1]!, z - e.c[2]!];
    const k0 = Math.hypot(p[0]! / e.r[0]!, p[1]! / e.r[1]!, p[2]! / e.r[2]!);
    const k1 = Math.hypot(p[0]! / e.r[0]! ** 2, p[1]! / e.r[1]! ** 2, p[2]! / e.r[2]! ** 2);
    return acc + Math.exp(-18 * (k1 < 1e-9 ? -0.3 : (k0 * (k0 - 1)) / k1));
  }, 0)) / 18;
const smooth = (a: number, b: number, x: number): number => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

test('octopus shape: one central sweep (body + mantle on one spine, shared seam ring) and exactly eight swept arms; old parts gone; deterministic', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = buildScene(octo(), h);
    const body = part(s.parts, 'body');
    const mantle = part(s.parts, 'mantle');
    assert.equal(body.kind, 'tube');
    assert.equal(mantle.kind, 'tube');
    assert.deepEqual(body.points!.at(-1)!.map((v) => v * body.scale[0]).slice(0, 2), mantle.points![0]!.map((v) => v * mantle.scale[0]).slice(0, 2), 'seam ring shared');
    near(body.radiusProfile!.at(-1)!.radius * body.scale[0], mantle.radiusProfile![0]!.radius * mantle.scale[0], 1e-6, 'seam radius');
    assert.equal(body.radiusProfile![0]!.radius, 0, 'closed at the base');
    assert.equal(mantle.radiusProfile!.at(-1)!.radius, 0, 'the dome closes');
    assert.equal(s.parts.filter((p) => p.kind === 'tube' && /^arm-\d$/.test(p.name)).length, OCTOPUS_ARM_COUNT);
    for (const gone of ['head', 'head-lower', 'siphon']) assert.ok(!s.parts.some((p) => p.name === gone), gone);
    for (const p of s.parts) assert.ok(['sphere', 'torus', 'cylinder', 'cone', 'tube', 'ring'].includes(p.kind), p.name);
  }
  assert.equal(JSON.stringify(buildScene(octo(), 'fresh')), JSON.stringify(buildScene(octo(), 'fresh')));
  assert.deepEqual(buildScene(octo(), 'stale'), buildScene({ ...octo(), headFamily: 'Cephalopoda' }, 'stale'));
});

test('#84 rest geometry: at neutral fresh inputs the arms are the #84 armFrames samples and radii, the eyes sit at the #84 (x, y), the dome top at (-0.04, 3.14)', () => {
  const s = buildScene(octo(), 'fresh');
  near(s.framing.height, 3.14, 1e-3, 'the nominal height is the #84 mantle top');
  OCTOPUS_ARMS.forEach((arm, i) => {
    const samples = arm.curl === true ? 64 : 48;
    const ref = refSpline(arm.ctrl.map((c) => [c[0], c[1], c[2]]), samples);
    const refR = refSpline(arm.ctrl.map((c) => [c[3], 0, 0]), samples).map((p) => Math.max(0.001, p[0]!));
    const a = part(s.parts, `arm-${i}`);
    assert.equal(a.points!.length, samples + 1);
    a.points!.forEach((p, j) => p.forEach((v, c) => near(v, ref[j]![c]!, 2e-6, `arm ${i} sample ${j}`)));
    a.radiusProfile!.forEach((e, j) => near(e.radius, refR[j]!, 2e-6, `arm ${i} radius ${j}`));
    near(part(s.parts, `arm-tip-${i}`).params.radius!, refR.at(-1)!, 2e-6);
  });
  const top = sweepPts(s, 'mantle').pts.at(-1)!;
  near(top[0], -0.04, 1e-6);
  near(top[1], 3.14, 1e-6);
  OCTOPUS_EYES.forEach((e, i) => {
    const eye = part(s.parts, `eye-${i === 0 ? 'left' : 'right'}`);
    near(eye.position[0] + s.headGroup.pivot[0], e.x, 1e-3, 'eye x');
    near(eye.position[1] + s.headGroup.pivot[1], e.y, 5e-3, 'eye y');
    const w = [0, 1, 2].map((c) => eye.position[c]! + s.headGroup.pivot[c]!);
    assert.ok(Math.abs(hubField(w[0]!, w[1]!, w[2]! / 1)) < 0.03, 'eye centre on the hub surface');
  });
});

test('#84 hub: the sweep profile is the smooth union of mantle, neck and belly (k = 18), cosine-spaced to the poles; the depth factor fits within 0.02 u', () => {
  const hub = octopusHubProfile();
  near(hub.y[0]!, 0.24, 1e-6);
  near(hub.y.at(-1)!, 3.14, 1e-6);
  for (let j = 1; j < hub.y.length - 1; j++) {
    near(hubField(hub.cx[j]! + hub.r[j]!, hub.y[j]!, 0), 0, 1e-6, `+x surface ${j}`); // the front width is solved in the z = 0 plane
    near(hubField(hub.cx[j]! - hub.r[j]!, hub.y[j]!, 0), 0, 1e-6, `-x surface ${j}`);
    if (hub.r[j]! > 0.05) near(hubField(hub.cx[j]!, hub.y[j]!, hub.cz[j]! + OCTOPUS_DEPTH_RATIO * hub.r[j]!), 0, 0.02, `depth ${j}`);
  }
  // Between samples the linear profile stays within the tessellation tolerance of the true silhouette (distance in the meridian plane), poles included.
  const tau = OCTOPUS_PIXEL_TOLERANCE * 3.14;
  for (let j = 0; j < hub.y.length - 1; j++) {
    const y = (hub.y[j]! + hub.y[j + 1]!) / 2;
    const r = (hub.r[j]! + hub.r[j + 1]!) / 2;
    const cx = (hub.cx[j]! + hub.cx[j + 1]!) / 2;
    let lo = 0;
    let hi = 2;
    for (let k = 0; k < 60; k++) {
      const m = (lo + hi) / 2;
      if (hubField(cx + m, y, 0) < 0) lo = m;
      else hi = m;
    }
    const [dy, dr] = [hub.y[j + 1]! - hub.y[j]!, hub.r[j + 1]! - hub.r[j]!];
    const dist = Math.abs((y - hub.y[j]!) * dr - (lo - hub.r[j]!) * dy) / Math.hypot(dy, dr);
    assert.ok(dist <= tau, `profile between samples ${j}: ${dist} (radial ${Math.abs(lo - r)})`);
  }
});

test('octopus weather and posture: bulk changes only the belly radii; height follows posture; the colours are the app palettes (no demo colours)', () => {
  const lo = spine(buildScene(octo({ bulk: 0.9 }), 'fresh'));
  const hi = spine(buildScene(octo({ bulk: 1.2 }), 'fresh'));
  const hub = octopusHubProfile();
  lo.pts.forEach((p, j) => near(p[1], hi.pts[j]![1], 1e-5, `height ${j}`));
  lo.rad.forEach((r, j) => {
    const w = octopusFullnessWeight(hub.y[j]!);
    if (w === 0) near(r, hi.rad[j]!, 1e-5, `unchanged radius at y ${hub.y[j]}`);
    if (w === 1) near(hi.rad[j]! / r, 1.2 / 0.9, 1e-3, 'belly radius');
  });
  assert.equal(octopusFullnessWeight(OCTOPUS_NECK_Y), 0);
  assert.equal(octopusFullnessWeight(1.0), 1);
  near(buildScene(octo({ bulk: 0.9 }), 'fresh').framing.height, buildScene(octo({ bulk: 1.2 }), 'fresh').framing.height, 1e-9, 'framing ignores bulk');
  assert.ok(buildScene(octo({ posture: 'upright' }), 'fresh').framing.height > buildScene(octo({ posture: 'hunched' }), 'fresh').framing.height);
  const m = octo();
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = buildScene(m, h);
    const col = (hex: string): string => (h === 'fresh' ? hex : wiltColor(hex));
    assert.equal(part(s.parts, 'body').color, col(m.palettes.body.primary), 'belly = weather body colour');
    for (const n of ['mantle', 'arm-3', 'lid-left']) assert.equal(part(s.parts, n).color, col(m.palettes.head.primary), n);
    assert.equal(part(s.parts, 'arm-strip-3').color, col(headTint(m.palettes.head.primary)));
    for (const demo of ['#4f9a80', '#7a7832', '#d6b98b', '#eacfa0', '#d9bd8e', '#5a3524', '#e49a8c', '#b04540']) assert.ok(!s.parts.some((p) => p.color === demo), demo);
  }
});

test('octopus lean and droop: posture tilt leans the spine from the belly to the neck; the species droop is ONE forward bend of the head side, applied once', () => {
  const lean = spine(buildScene(octo({ postureTiltDeg: 12 }), 'fresh'));
  const hub = octopusHubProfile();
  const angle = (b: { pts: Vec3[] }, j: number, ax: 0 | 2): number => Math.atan2(ax === 0 ? -(b.pts[j + 1]![0] - b.pts[j]![0]) : b.pts[j + 1]![2] - b.pts[j]![2], b.pts[j + 1]![1] - b.pts[j]![1]);
  const rest = spine(buildScene(octo(), 'fresh'));
  const jAt = (y: number): number => hub.y.findIndex((v) => v >= y);
  assert.deepEqual(lean.pts[0], rest.pts[0], 'the base stays');
  near(deg(angle(lean, jAt(2.3), 0) - angle(rest, jAt(2.3), 0)), 12, 0.2, 'leaned by the posture angle above the neck');
  near(deg(angle(lean, jAt(0.35), 0) - angle(rest, jAt(0.35), 0)), 0, 0.05, 'not at the base');
  const droop = (WILT_DROOP_DEG.octopus * Math.PI) / 180;
  const f = buildScene(octo(), 'fresh');
  const w = buildScene(octo(), 'stale');
  assert.equal(f.headGroup.tilt, 0);
  assert.equal(w.headGroup.tilt, 0, 'no second angle on the head group');
  near(w.wilt!.headTilt, droop, 1e-12);
  const fs = spine(f);
  const ws = spine(w);
  for (let j = 0; j < hub.y.length - 1; j++) {
    const d = angle(ws, j, 2) - angle(fs, j, 2);
    const y = (hub.y[j]! + hub.y[j + 1]!) / 2;
    if (y < OCTOPUS_NECK_Y - 0.01) {
      // Below the neck only the 0.95 wilt squash acts (it steepens the small z offsets of the neck section), no bend.
      const [dy, dz] = [fs.pts[j + 1]![1] - fs.pts[j]![1], fs.pts[j + 1]![2] - fs.pts[j]![2]];
      near(d, Math.atan2(dz, dy * 0.95) - Math.atan2(dz, dy), 1e-4, `no bend below the neck (${y.toFixed(3)})`);
    }
    if (y > OCTOPUS_MANTLE_Y + 0.01 && y < 3.1) near(d, droop, 2e-3, `full droop above the mantle centre (${y.toFixed(3)})`);
  }
  near(w.headGroup.pivot[1], f.headGroup.pivot[1] - (OCTOPUS_NECK_Y - 0.24) * 0.05, 2e-3, 'the neck sinks with the 0.95 wilt squash');
  const dPitch = part(w.parts, 'eye-right').rotation[0] - part(f.parts, 'eye-right').rotation[0];
  assert.ok(deg(dPitch) > 2 && deg(dPitch) < 9, `the eyes follow the bend (${deg(dPitch)})`);
});

test('#84 suckers: placement rule, sizes and count per arm; every sucker sits on its arm surface and carries the arm wave binding', () => {
  const s = buildScene(octo(), 'fresh');
  OCTOPUS_ARMS.forEach((arm, i) => {
    const samples = arm.curl === true ? 64 : 48;
    const P = refSpline(arm.ctrl.map((c) => [c[0], c[1], c[2]]), samples);
    const R = refSpline(arm.ctrl.map((c) => [c[3], 0, 0]), samples).map((p) => Math.max(0.001, p[0]!));
    const S = [0];
    for (let j = 1; j < P.length; j++) S.push(S[j - 1]! + Math.hypot(P[j]![0]! - P[j - 1]![0]!, P[j]![1]! - P[j - 1]![1]!, P[j]![2]! - P[j - 1]![2]!));
    const expect: { j: number; rho: number }[] = [];
    for (let at = S[4]! + 0.06; at < S.at(-1)! - 0.05;) {
      const j = S.findIndex((v) => v >= at);
      const rho = Math.max(0.028, R[j]! * 0.5);
      expect.push({ j, rho });
      at += rho * 2.55 + 0.012;
    }
    const rims = s.parts.filter((p) => new RegExp(`^sucker-${i}-\\d+-rim$`).test(p.name));
    assert.equal(rims.length, expect.length, `arm ${i} sucker count`);
    assert.equal(s.parts.filter((p) => new RegExp(`^sucker-${i}-\\d+-dish$`).test(p.name)).length, expect.length);
    rims.forEach((r, k) => {
      const e = expect[k]!;
      near(r.params.radius!, e.rho * 0.74, 2e-6);
      near(r.params.tube!, e.rho * 0.34, 2e-6);
      const b = octopusArmOf(r)!;
      assert.equal(b.armIndex, i);
      near(b.u0, e.j / samples, 1e-6);
      const d = Math.hypot(r.position[0] - P[e.j]![0]!, r.position[1] - P[e.j]![1]!, r.position[2] - P[e.j]![2]!);
      near(d, R[e.j]! + e.rho * 0.1, 2e-5, `arm ${i} sucker ${k} on the surface`);
      assert.ok(b.weight > 0.9 && b.weight <= 1, '#85 falloff at the sucker');
    });
  });
});

test('octopus eyes keep the app health expression: lid in both states, wilted lid lower (closure), eye squashed, highlight moves down, glint only fresh', () => {
  const f = buildScene(octo(), 'fresh');
  const w = buildScene(octo(), 'stale');
  for (const nm of ['left', 'right']) {
    for (const layer of ['eye-rim', 'eye', 'eye-iris', 'eye-pupil', 'eye-highlight', 'lid']) assert.equal(part(f.parts, `${layer}-${nm}`).group, 'head');
    const rel = (s: ReturnType<typeof buildScene>, n: string): number => part(s.parts, `${n}-${nm}`).position[1] - part(s.parts, `eye-${nm}`).position[1];
    assert.ok(rel(w, 'lid') < rel(f, 'lid'), 'the wilted lid closes further');
    assert.ok(part(w.parts, `eye-${nm}`).scale[1] < part(f.parts, `eye-${nm}`).scale[1]);
    assert.ok(rel(w, 'eye-highlight') < rel(f, 'eye-highlight'));
    assert.ok(f.parts.some((p) => p.name === `eye-glint-${nm}`) && !w.parts.some((p) => p.name === `eye-glint-${nm}`));
  }
  for (const n of ['brow-left', 'brow-right', 'mouth', 'mouth-tongue']) assert.equal(part(f.parts, n).group, 'head');
});

test('#85 motion: rates Fresh 1 / 1 and Wilted 0.55 / 0.35, clamped clock, float / sway / breath / blink / shadow formulas, amplitude 0 is the rest pose', () => {
  assert.deepEqual(octopusMotionRates(false), { speed: 1, amplitude: 1 });
  assert.deepEqual(octopusMotionRates(true), { speed: 0.55, amplitude: 0.35 });
  near(octopusAdvanceTime(2, 0.016, 0.55), 2 + 0.016 * 0.55, 1e-12);
  near(octopusAdvanceTime(2, 3, 1), 2.05, 1e-12, 'a long frame gap advances at most 0.05 s');
  assert.equal(octopusAdvanceTime(2, -1, 1), 2);
  const unit = 1.1;
  for (const [t, a] of [[0.3, 1], [2.7, 0.35], [9.1, 1]] as const) {
    const p = octopusIdle(t, a, unit);
    const lift = Math.sin(t * 1.28);
    const cycle = (t + 1.15) % 4.65;
    near(p.floatY, (0.5 + 0.5 * lift) * 0.032 * a * unit, 1e-12);
    near(p.rotZ, Math.sin(t * 0.91) * 0.018 * a, 1e-12);
    near(p.rotX, Math.sin(t * 0.78) * 0.009 * a, 1e-12);
    near(p.breath, Math.sin(t * 1.52) * 0.016 * a, 1e-12);
    near(p.blink, Math.min(1, a) * 0.985 * smooth(0, 0.095, cycle) * (1 - smooth(0.12, 0.27, cycle)), 1e-12);
    near(p.shadow, 1 - lift * 0.04 * a, 1e-12);
  }
  assert.deepEqual(zero(octopusIdle(3.7, 0, unit)), { floatY: 0, rotZ: 0, rotX: 0, breath: 0, blink: 0, shadow: 1 });
});

test('#85 arm wave: equals the motion.js armSin / armCos displacement on the arm, phases follow the root order, zero at the root and at amplitude 0', () => {
  assert.deepEqual([...OCTOPUS_WAVE_ORDER], [2, 3, 5, 7, 6, 4, 0, 1]);
  const s = buildScene(octo(), 'fresh');
  // motion.js: path = armFrames(ARMS[order[idx]], 30); a vertex on the arm surface at sample j gets w = smooth(0.13, 0.64, u), phase -idx tau / 8 - 4.2 u.
  for (const [idx, i] of OCTOPUS_WAVE_ORDER.entries()) {
    const arm = OCTOPUS_ARMS[i]!;
    const path = refSpline(arm.ctrl.map((c) => [c[0], c[1], c[2]]), 30);
    const binding = octopusArmOf(part(s.parts, `arm-${i}`))!;
    near(binding.wavePhase, (-idx * 2 * Math.PI) / 8, 1e-6);
    near(octopusWavePhase(i), (-idx * 2 * Math.PI) / 8, 1e-12);
    for (const j of [0, 5, 12, 20, 30]) {
      const u = j / 30;
      const w = smooth(0.13, 0.64, u);
      const phase = (-idx * 2 * Math.PI) / 8 - 4.2 * u;
      const side = Math.sign(path[j]![0]!);
      const S = [side * 0.03 * w * Math.cos(phase), 0.086 * w * Math.cos(phase), 0.075 * w * Math.sin(phase)];
      const C = [side * 0.03 * w * Math.sin(phase), 0.086 * w * Math.sin(phase), -0.075 * w * Math.cos(phase)];
      for (const t of [0, 1.7, 4.4]) {
        const ref = [0, 1, 2].map((c) => S[c]! * Math.sin(t * 2.05) + C[c]! * Math.cos(t * 2.05));
        const got = octopusArmWave(t, 1, u, binding.wavePhase, binding.waveSide, binding.waveUnit);
        got.forEach((v, c) => near(v, ref[c]!, 1e-6, `arm ${i} u ${u} t ${t}`));
      }
    }
  }
  assert.deepEqual(zero(octopusArmWave(1, 1, 0.05, 0, 1, 1)), [0, 0, 0], 'still near the root');
  assert.deepEqual(zero(octopusArmWave(1, 0, 0.9, 0, 1, 1)), [0, 0, 0]);
  // Ring parameters come from the nearest spine sample, as motion.js does.
  const pts: Vec3[] = [[0, 0, 0], [0, 1, 0], [0, 2, 0]];
  assert.deepEqual(octopusRingParams(pts, 0, 1, [[0, 0.1, 0], [0, 0.9, 0], [0, 1.6, 0]]), [0, 0.5, 1]);
});

test('octopus tap head lift: absolute (no accumulation), only above the neck, returns to rest; only the mantle sweep carries it', () => {
  const s = buildScene(octo({ bulk: 1.2 }), 'stale');
  const mantle = part(s.parts, 'mantle');
  const lift = octopusLiftOf(mantle)!;
  assert.ok(lift !== null);
  assert.equal(octopusLiftOf(part(s.parts, 'body')), null);
  assert.equal(octopusLiftOf(part(buildScene({ ...octo(), headFamily: 'Mammalia' }, 'fresh').parts, 'body')), null);
  const rest = new Float32Array(mantle.points!.flat());
  const a = new Float32Array(rest.length);
  const b = new Float32Array(rest.length);
  liftOctopusBody(rest, a, lift, 0.1);
  liftOctopusBody(rest, a, lift, 0.1);
  liftOctopusBody(rest, b, lift, 0.1);
  assert.deepEqual(a, b);
  for (let i = 0; i < rest.length; i += 3) if (rest[i + 1]! * lift.ky < lift.pivotY) for (let c = 0; c < 3; c++) near(a[i + c]!, rest[i + c]!, 1e-6, 'below the neck');
  assert.ok(Math.abs(a[a.length - 1]! - rest[rest.length - 1]!) > 0.05, 'the dome top moves');
  liftOctopusBody(rest, a, lift, 0);
  a.forEach((v, i) => near(v, rest[i]!, 1e-6));
});

// Along-length deviation of a tube rendered with its own ring count, from its own centre line and radius profile (scene units).
const tubeDeviation = (p: ScenePart): number => {
  const N = p.params.tubularSegments!;
  const curve = arcCurve(p.points!, 2000);
  const pr = p.radiusProfile!;
  const r = (t: number): number => {
    for (let i = 1; i < pr.length; i++) if (t <= pr[i]!.t) return pr[i - 1]!.radius + ((pr[i]!.radius - pr[i - 1]!.radius) * (t - pr[i - 1]!.t)) / (pr[i]!.t - pr[i - 1]!.t || 1);
    return pr.at(-1)!.radius;
  };
  const ts = p.params.meridianRings === 1 ? meridianRingParams(pr, curve.total, N) : Array.from({ length: N + 1 }, (_, i) => i / N);
  let worst = 0;
  for (let i = 0; i < N; i++) {
    const a = curve.at(ts[i]!).p;
    const b = curve.at(ts[i + 1]!).p;
    for (let q = 1; q < 8; q++) {
      const w = q / 8;
      const t = ts[i]! + (ts[i + 1]! - ts[i]!) * w;
      const c = curve.at(t).p;
      const sag = Math.hypot(...([0, 1, 2].map((k) => c[k]! - (a[k]! + (b[k]! - a[k]!) * w)) as Vec3));
      worst = Math.max(worst, (sag + Math.abs(r(t) - (r(ts[i]!) + (r(ts[i + 1]!) - r(ts[i]!)) * w))) * p.scale[0]);
    }
  }
  return worst;
};

test('octopus tessellation: per-tube counts within the per-creature budget; every tube within half a device pixel over the weather range; other species keep the defaults', () => {
  const T8 = OCTOPUS_TESSELLATION;
  assert.equal(T8.arms.length, 8);
  assert.equal(T8.strips.length, 8);
  for (const [m, h] of [[octo(), 'fresh'], [octo({ bulk: 1.3, posture: 'hunched', postureTiltDeg: 12 }), 'stale'], [octo({ bulk: 0.8, posture: 'upright', postureTiltDeg: -12 }), 'fresh']] as const) {
    const s = buildScene(m, h);
    const tubes = s.parts.filter((p) => p.kind === 'tube' && p.group === undefined);
    assert.deepEqual(tubes.map((p) => p.name).sort(), ['body', 'mantle', ...Array.from({ length: 8 }, (_, i) => [`arm-${i}`, `arm-strip-${i}`]).flat()].sort());
    const tau = OCTOPUS_PIXEL_TOLERANCE * s.framing.height;
    let verts = 0;
    for (const p of tubes) {
      verts += (p.params.tubularSegments! + 1) * (p.params.radialSegments! + 1);
      assert.ok(tubeDeviation(p) <= tau * 1.02, `${p.name}: ${tubeDeviation(p)} > ${tau}`);
      const rmax = Math.max(...p.radiusProfile!.map((e) => e.radius)) * p.scale[0];
      assert.ok(rmax * (1 - Math.cos(Math.PI / p.params.radialSegments!)) <= tau * 1.02, `${p.name} sides`);
    }
    assert.equal(verts, 23561);
    assert.ok(verts <= OCTOPUS_TUBE_VERTEX_BUDGET);
  }
  // meridian rings: monotone, both ends, denser near the poles than uniform rings
  const b = part(buildScene(octo(), 'fresh').parts, 'mantle');
  const ts = meridianRingParams(b.radiusProfile!, arcCurve(b.points!).total, 104);
  assert.equal(ts[0], 0);
  assert.equal(ts.at(-1), 1);
  for (let i = 1; i < ts.length; i++) assert.ok(ts[i]! > ts[i - 1]!);
  assert.ok(1 - ts.at(-2)! < 1 / 104 / 3, 'the last ring before the pole is much closer than a uniform ring');
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Ursidae']) {
    for (const p of buildScene({ ...octo(), headFamily: f }, 'fresh').parts) assert.ok(p.params.tubularSegments === undefined && p.params.radialSegments === undefined && p.params.meridianRings === undefined, `${f} ${p.name}`);
  }
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('const tubular = p.tubularSegments ?? (profile !== undefined ? 48 : 24);') && src.includes('const radial = p.radialSegments ?? 14;'), 'renderer defaults kept');
});

test('octopus scene stays pure (no time state), ripple rules unchanged; renderer: rig, one frame loop, no timers, buffers reused, normals only on the lift', () => {
  const m = octo({ aura: { size: 0.5, colorHeat: 0.5, hasHalo: true, tremorAmplitude: 2 } });
  const json = JSON.stringify(buildScene(m, 'fresh'));
  assert.ok(!/time|clock|elapsed|"now"/i.test(json), 'no animation time in the description');
  const rs = buildScene(m, 'fresh').parts.filter((p) => p.name.startsWith('ripple-'));
  assert.ok(rs.length >= 1 && rs.length <= 3 && rs.every((r) => r.kind === 'ring' && r.group === undefined));
  assert.ok(!buildScene(m, 'stale').parts.some((p) => p.name.startsWith('ripple-')));
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('rig.add(headGroup)') && src.includes("(part.group === 'head' ? headGroup : isRipple ? group : rig).add(mesh)"));
  assert.ok(src.includes('const octAmp = reduced ? 0 : octRates.amplitude'));
  assert.ok(src.includes('headGroup.rotation.x = description.headGroup.tilt - pose.headLift'));
  assert.ok(src.includes('const blink = applyOctopus(pose.headLift);') && /e\.mesh\.scale\.y = e\.scaleY \* pose\.eyeScaleY \*[^;\n]*\* \(1 - blink\);/.test(src), 'idle blink composes with the tap blink');
  assert.ok(src.includes('e.mesh.scale.z = e.scaleZ * (1 - 0.32 * blink)'), 'the blink also flattens the eye 32% in z');
  assert.equal((src.match(/requestAnimationFrame\(/g) ?? []).length, 2, 'no new frame loop (tick and wake)');
  assert.equal((src.match(/setInterval|setTimeout/g) ?? []).length, 0);
  // Outside the per-frame seahorse spine rebuild (its own guard, seahorse.test.ts): egg body, tapered tubes, and the octopus mantle lift only.
  // Merged butterfly (PR #92) adds three sites of its own, enumerated here so any further site still fails: the spine geometry build, the
  // ribbon geometry build (both one-time constructions in geometryFor's helpers), and the per-frame butterfly spine head lift in applyReaction.
  const motionSrc = src.slice(src.indexOf('const applyOctopus'), src.indexOf('const applyReaction'));
  assert.equal((src.match(/computeVertexNormals\(\)/g) ?? []).length - (src.slice(src.indexOf('const applyReaction')).match(/spineMesh[^]*?computeVertexNormals\(\)/g) ?? []).length, 6, 'egg body, tapered tubes, the mantle lift, and the three enumerated butterfly sites only');
  assert.equal((motionSrc.match(/computeVertexNormals\(\)/g) ?? []).length, 1, 'the octopus frame code recomputes normals only for the mantle lift');
  assert.ok(!/new (TubeGeometry|BufferGeometry|Float32Array)[^;]*\n[^]*?applyOctopus/.test(src.slice(src.indexOf('const applyOctopus'))), 'no geometry built per frame');
  const loop = src.slice(src.indexOf('const applyOctopus'), src.indexOf('const applyReaction'));
  assert.ok(!/new |computeBounding/.test(loop.slice(0, loop.indexOf('if (octMantle !== null'))), 'arm frames only write into the cached buffers');
});
