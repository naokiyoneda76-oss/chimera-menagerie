import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, wiltColor, WILT_DROOP_DEG, KOALA_BODY_TOP_PER_H } from './scene3d.ts';
import type { ScenePart } from './scene3d.ts';
import {
  KOALA_FLAT_Z, KOALA_HEAD_TRIM, koalaHeadTrim, KOALA_REF_GROUND, KOALA_REF_HEIGHT, KOALA_SPINE_CTRL, KOALA_SWEEP_RADIAL, KOALA_SWEEP_RINGS, SweepMesh, buildKoalaSweep,
  koalaProfile, koalaSpine, koalaUnit, koalaWeatherProfile, ringVertexScale, smoothstep, sweepFront, type SweepSpec,
} from './koala-body.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices: FeedSlices = {
  weather: { values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Phascolarctos cinereus', canonicalName: 'Phascolarctos cinereus', usageKey: 1, matchType: 'EXACT', klass: 'Mammalia', family: 'Phascolarctidae', phylum: 'Chordata', genus: 'Phascolarctos', resolvedAtUtc: T },
    source: 'live', referenceTimeUtc: T,
  },
};
const koala = (over: Partial<CreatureModel> = {}): CreatureModel => ({ ...generateCreature(slices, tokyo), bulk: 1, posture: 'neutral', postureTiltDeg: 0, ...over });
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const sweepOf = (m: CreatureModel, h: HealthState = 'fresh'): SweepSpec => part(buildScene(m, h).parts, 'body').sweep!;
const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);

// Effective half-widths of the PR #84 koala body (pichon/fresh-zoo at bfc539e), found by bisection on its own field
// (fresh-common/field.js, 3 control points, 28 samples, flat z 0.9). Golden numbers, measured once, not computed by this code.
const GOLD_84: Record<string, [number, number][]> = {
  '1': [[0.1, 0.38066], [0.5, 0.88595], [1.0, 1.06532], [1.3, 1.05557], [1.6, 1.01827], [1.98, 0.90298], [2.3, 0.70407], [2.6, 0.40398]],
  '0.9': [[1.3, 1.04743], [1.6, 0.95145], [1.98, 0.79702], [2.3, 0.66723]],
  '1.26': [[1.0, 1.18296], [1.3, 1.25521], [1.6, 1.26515], [2.3, 1.0155]],
};

test('PR #84 port: backbone data and effective cross-sections match the #84 field (golden bisection numbers)', () => {
  assert.deepEqual(KOALA_SPINE_CTRL, [[0, 1.1, 0, 1.07], [0, 1.55, 0, 1.0], [0, 1.98, 0, 0.74]]);
  assert.equal(KOALA_FLAT_Z, 0.9);
  const sp = koalaSpine(1);
  assert.equal(sp.pts.length, 29, '28 samples joined by linear segments, as in #84');
  assert.equal(sp.pts.every((p) => p[0] === 0 && p[2] === 0), true, 'a short, straight, vertical backbone');
  near(sp.rad[0]!, 1.07, 1e-12);
  near(sp.rad[14]!, 1.0, 1e-12);
  near(sp.rad[28]!, 0.74, 1e-12);
  for (const [mid, rows] of Object.entries(GOLD_84)) {
    const prof = koalaProfile(Number(mid));
    for (const [y, w] of rows) near(prof.halfWidth(y), w, 2e-5, `mid ${mid} y ${y}`);
  }
  const p = koalaProfile(1);
  near(p.bottom, 0.03, 1e-9, 'bottom pole = 1.1 - 1.07');
  near(p.top, 2.72, 1e-9, 'crown pole = 1.98 + 0.74');
  assert.equal(p.halfWidth(0.02), 0);
  assert.equal(p.halfWidth(2.73), 0);
});

test('matched neutral scale: the neutral koala is the #84 koala scaled by H / 3.1092, rings measured against the #84 profile', () => {
  assert.equal(KOALA_REF_GROUND, -0.0413);
  near(KOALA_REF_HEIGHT, 3.1092, 1e-9);
  const m = koala();
  const s = buildScene(m, 'fresh');
  const sw = part(s.parts, 'body').sweep!;
  const H = sw.heightUnit;
  near(H, 2 / KOALA_BODY_TOP_PER_H, 1e-9, 'neutral H from the body height 2');
  near(sw.scale, koalaUnit(H), 1e-5);
  near(sw.scale, 2 / KOALA_BODY_TOP_PER_H / KOALA_REF_HEIGHT, 1e-5);
  const prof = koalaWeatherProfile(1); // the #84 outline times the polish head trim (identical below the shoulder line, y84 <= 1.55)
  sw.rings.forEach((r, k) => {
    const y84 = r.y / sw.scale + sw.ground;
    if (k > 0 && k < sw.rings.length - 1) near(r.rx / sw.scale, prof.halfWidth(y84), 2e-4, `ring ${k} half-width`);
    near(r.rz, r.rx * KOALA_FLAT_Z, 2e-5, `ring ${k} depth`);
    assert.equal(r.cx, 0, 'neutral posture: straight spine');
  });
  near(sw.rings[0]!.y / sw.scale + sw.ground, 0.03, 1e-4, 'bottom pole');
  near(sw.rings.at(-1)!.y / sw.scale + sw.ground, 2.72, 1e-4, 'crown pole');
  near(sw.unit, Math.max(...sw.rings.map((r) => r.rx)), 1e-4);
  assert.equal(part(s.parts, 'body').scale.every((v) => v === sw.unit), true, 'part scale = width unit (contact shadow and tap width keep working)');
  near(s.framing.height, H, 1e-3, 'H is still ground to ear top');
});

test('weather: mid-spine radius follows sx / sy, fades out toward the head, and the head keeps its #84 shape', () => {
  const ring = (sw: SweepSpec, y84: number): number => {
    const y = (y84 - sw.ground) * sw.scale;
    const k = sw.rings.findIndex((r) => r.y >= y);
    const a = sw.rings[k - 1]!;
    const b = sw.rings[k]!;
    return (a.rx + ((b.rx - a.rx) * (y - a.y)) / (b.y - a.y)) / sw.scale;
  };
  const neutral = sweepOf(koala());
  const hunched = sweepOf(koala({ posture: 'hunched' }));
  const upright = sweepOf(koala({ posture: 'upright' }));
  const mid = (sw: SweepSpec): number => ring(sw, 1.4);
  assert.ok(mid(upright) < mid(neutral) && mid(neutral) < mid(hunched), 'slimmer when upright, fatter when hunched');
  near(koalaSpine(1.2588).rad[14]!, 1.2588, 1e-12, 'the control radius itself is scaled by sx / sy');
  // the head (crown control height and above) is the same whatever the weather, in units of #84
  for (const y of [2.1, 2.3, 2.45, 2.65]) { // tolerance: the rings are placed differently per weather, so the chords differ a little
    near(ring(hunched, y), ring(neutral, y), 8e-3, `head ${y} hunched`);
    near(ring(upright, y), ring(neutral, y), 8e-3, `head ${y} upright`);
  }
  // bulk scales the whole animal, it does not change the proportions
  const big = sweepOf(koala({ bulk: 1.3 }));
  near(big.unit / neutral.unit, 1.3, 2e-3);
  near(ring(big, 1.4), ring(neutral, 1.4), 2e-3);
  const wp = koalaWeatherProfile(1.2588);
  assert.ok(wp.halfWidth(1.4) > koalaProfile(1).halfWidth(1.4));
  assert.equal(wp.halfWidth(1.5), koalaWeatherProfile(1.2588).halfWidth(1.5));
  near(wp.halfWidth(2.3), koalaProfile(1).halfWidth(2.3) * koalaHeadTrim(2.3), 1e-12, 'the head is the #84 head trimmed by the polish factor, whatever the weather');
  assert.ok(koalaHeadTrim(1.2) > 0.999 && koalaHeadTrim(1.2) <= 1.001, 'the lower trunk keeps the #84 width');
  assert.ok(koalaHeadTrim(1.75) < koalaHeadTrim(1.5) && koalaHeadTrim(2.2) > 1 - KOALA_HEAD_TRIM.depth + 0.04, 'a slightly narrower neck below high cheeks (the cheek bump keeps the eye line wider than the plain trim)');
  assert.ok(koalaHeadTrim(2.0) < 1 && koalaHeadTrim(2.0) > koalaHeadTrim(2.3), 'smooth shoulder and neck flow, no step');
  assert.equal(wp.top, koalaProfile(1).top);
});

test('weather: posture lean shifts the spine smoothly from the ground (0) to the head offset; the head is translated, not turned', () => {
  for (const deg of [-12, 0, 7, 12]) {
    const s = buildScene(koala({ postureTiltDeg: deg }), 'fresh');
    const sw = part(s.parts, 'body').sweep!;
    const x = s.headGroup.pivot[0];
    near(x, -Math.sin((deg * Math.PI) / 180) * 1, 1e-4, 'pivot offset, as the old body tilt');
    near(sw.rings[0]!.cx, 0, 0.01 * Math.abs(x), 'planted at the bottom (the bottom pole is just above the ground)');
    near(sw.rings.at(-1)!.cx, x, 1e-9, 'crown at the pivot offset');
    for (let i = 1; i < sw.rings.length; i++) {
      assert.ok((sw.rings[i]!.cx - sw.rings[i - 1]!.cx) * Math.sign(x || 1) >= -1e-9, 'monotone lean');
      if (sw.rings[i - 1]!.y >= s.headGroup.pivot[1]) near(sw.rings[i]!.cx, x, 1e-9, 'head above the pivot is not leaned further');
    }
  }
});

test('colour: the body is the weather body colour through the wilt rule; ears and nose keep their head colours', () => {
  const m = koala();
  const f = buildScene(m, 'fresh');
  const w = buildScene(m, 'stale');
  assert.equal(part(f.parts, 'body').color, m.palettes.body.primary);
  assert.equal(part(w.parts, 'body').color, wiltColor(m.palettes.body.primary));
  assert.equal(part(f.parts, 'ear-left').color, m.palettes.head.secondary);
  assert.ok(f.parts.every((p) => p.name !== 'head' && p.name !== 'neck'));
  assert.deepEqual(w.parts.filter((p) => p.name.startsWith('lid-')).map((p) => p.color), [wiltColor(m.palettes.body.primary), wiltColor(m.palettes.body.primary)]);
});

test('wilt: the droop is the head group turn, and the body bends headward about the same pivot by the same angle', () => {
  const m = koala();
  const f = buildScene(m, 'fresh');
  const w = buildScene(m, 'stale');
  near(w.headGroup.tilt, (WILT_DROOP_DEG.koala * Math.PI) / 180, 1e-9);
  assert.equal(f.headGroup.tilt, 0);
  const sw = part(w.parts, 'body').sweep!;
  assert.equal(sw.bend.pivotY, w.headGroup.pivot[1]);
  assert.equal(sw.bend.y0, w.headGroup.pivot[1], 'nothing below the neck pivot moves');
  assert.ok(sw.bend.y1 > sw.bend.y0 && sw.bend.y1 < sw.rings.at(-1)!.y, 'the crown turns rigidly above y1');
  // the idle numbers (speed, amplitude, clock) are not part of the description: same top-level keys as before, nothing idle in the body
  assert.deepEqual(Object.keys(w).sort(), ['breathe', 'framing', 'headGroup', 'lighting', 'parts', 'tremorAmplitude', 'wilt', 'wilted']);
  assert.ok(!/speed|idle|twitch|blink/i.test(JSON.stringify(w.parts)));
  assert.deepEqual(JSON.parse(JSON.stringify(sw)), sw, 'the sweep round-trips through JSON');
  assert.deepEqual(buildScene(m, 'stale'), w);
  assert.equal(w.framing.height, f.framing.height);
});

// ---- mesh ----
const specs = (): Record<string, SweepSpec> => ({
  neutral: sweepOf(koala()),
  hunched: sweepOf(koala({ posture: 'hunched', postureTiltDeg: 12 })),
  wilted: sweepOf(koala(), 'stale'),
});

test('mesh: closed, outward, finite, one vertex per ring vertex plus two poles', () => {
  for (const [name, sw] of Object.entries(specs())) {
    const mesh = new SweepMesh(sw);
    const V = 2 + (sw.rings.length - 2) * sw.radial;
    assert.equal(mesh.vertexCount, V, name);
    assert.equal(mesh.triangleCount, 2 * V - 4, `${name}: closed genus-0 surface (Euler)`);
    const edges = new Map<string, number>();
    for (let f = 0; f < mesh.indices.length; f += 3) {
      const t = [mesh.indices[f]!, mesh.indices[f + 1]!, mesh.indices[f + 2]!];
      assert.equal(new Set(t).size, 3, 'no degenerate triangle');
      for (let e = 0; e < 3; e++) {
        const a = t[e]!;
        const b = t[(e + 1) % 3]!;
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    assert.ok([...edges.values()].every((n) => n === 2), `${name}: every edge shared by exactly two triangles`);
    assert.ok([...mesh.positions, ...mesh.normals].every(Number.isFinite));
    for (let v = 0; v < mesh.vertexCount; v++) {
      const l = Math.hypot(mesh.normals[v * 3]!, mesh.normals[v * 3 + 1]!, mesh.normals[v * 3 + 2]!);
      near(l, 1, 1e-5, `${name}: unit normal`);
    }
    // outward: the normal points away from the vertical axis (or up/down at the poles)
    const mid = 1 + Math.floor((sw.rings.length / 2) * sw.radial);
    const dx = mesh.positions[mid * 3]! - sw.rings[Math.floor(sw.rings.length / 2)]!.cx / sw.unit;
    assert.ok(mesh.normals[mid * 3]! * dx + mesh.normals[mid * 3 + 2]! * mesh.positions[mid * 3 + 2]! > 0, `${name}: outward`);
    assert.ok(mesh.normals[1]! < -0.5, 'bottom pole faces down');
    assert.ok(mesh.normals[(V - 1) * 3 + 1]! > 0.5, 'crown pole faces up');
  }
});

test('mesh budget: 30 rings x 26 around = 756 vertices and 1508 triangles; Uint16 indices', () => {
  assert.equal(KOALA_SWEEP_RINGS, 30);
  assert.equal(KOALA_SWEEP_RADIAL, 26);
  const mesh = new SweepMesh(sweepOf(koala()));
  assert.equal(mesh.vertexCount, 756);
  assert.equal(mesh.triangleCount, 1508);
  assert.ok(mesh.indices instanceof Uint16Array);
});

// Largest distance from the mesh surface to the exact #84 outline, in the (height, half-width) half plane, as a fraction of H.
// Sampled at vertices, triangle centres and edge midpoints. The outline is the weather profile at a fine height step.
function deviation(sw: SweepSpec, mid: number, radial = sw.radial): number {
  const prof = koalaWeatherProfile(mid);
  const D = 3000;
  const Y: number[] = [];
  const R: number[] = [];
  for (let i = 0; i <= D; i++) {
    const y = prof.bottom + ((prof.top - prof.bottom) * i) / D;
    Y.push(y);
    R.push(prof.halfWidth(y));
  }
  const mesh = new SweepMesh(radial === sw.radial ? sw : { ...sw, radial });
  const P = mesh.positions;
  let worst = 0;
  for (let f = 0; f < mesh.indices.length; f += 3) {
    const a = mesh.indices[f]! * 3;
    const b = mesh.indices[f + 1]! * 3;
    const c = mesh.indices[f + 2]! * 3;
    for (const [wa, wb, wc] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]] as const) {
      const x = (P[a]! * wa + P[b]! * wb + P[c]! * wc) * sw.unit;
      const y = (P[a + 1]! * wa + P[b + 1]! * wb + P[c + 1]! * wc) * sw.unit;
      const z = (P[a + 2]! * wa + P[b + 2]! * wb + P[c + 2]! * wc) * sw.unit;
      const y84 = y / sw.scale + sw.ground;
      const rho = Math.hypot(x, z / KOALA_FLAT_Z) / sw.scale;
      const centre = Math.round(((y84 - prof.bottom) / (prof.top - prof.bottom)) * D);
      let best = Infinity;
      for (let i = Math.max(0, centre - 120); i < Math.min(D, centre + 120); i++) {
        const dy = Y[i + 1]! - Y[i]!;
        const dr = R[i + 1]! - R[i]!;
        const t = Math.max(0, Math.min(1, ((y84 - Y[i]!) * dy + (rho - R[i]!) * dr) / (dy * dy + dr * dr)));
        best = Math.min(best, Math.hypot(y84 - Y[i]! - dy * t, rho - R[i]! - dr * t));
      }
      worst = Math.max(worst, best);
    }
  }
  return (worst * sw.scale) / sw.heightUnit;
}

test('measured approximation error: 24 x 26 stays within 0.3% of H over the whole weather range; a coarse mesh does not', () => {
  const TOL = 0.003;
  const results: string[] = [];
  // sx / sy of the three postures: upright 1 / 1.1, neutral 1, hunched 1.07 / 0.85
  for (const [posture, mid] of [['upright', 1 / 1.1], ['neutral', 1], ['hunched', 1.07 / 0.85]] as const) {
    const sw = sweepOf(koala({ posture }));
    const e = deviation(sw, mid);
    results.push(`${posture} ${(100 * e).toFixed(3)}%`);
    assert.ok(e <= TOL, `${posture}: ${e}`);
  }
  console.log(`# koala sweep ${KOALA_SWEEP_RINGS}x${KOALA_SWEEP_RADIAL}: max deviation from the #84 outline: ${results.join(', ')}`);
  const coarse = buildKoalaSweep({ heightUnit: 2 / KOALA_BODY_TOP_PER_H, midScale: 1, pivotFresh: 1.88, pivot: 1.88, leanX: 0, widen: 1, rings: 12, radial: 14 });
  assert.ok(deviation(coarse, 1) > TOL, 'the 12 x 14 mesh (about the old tube defaults) is outside the tolerance');
  // the vertex push-out balances the polygon error: inside and outside by the same amount
  near(ringVertexScale(26), (1 + 1 / Math.cos(Math.PI / 26)) / 2, 1e-12);
  assert.ok(ringVertexScale(26) > 1 && ringVertexScale(26) < 1.01);
});

test('bend: one smooth headward forward bend, rigid at the crown, still below the neck pivot, buffers reused', () => {
  const sw = sweepOf(koala(), 'stale');
  const mesh = new SweepMesh(sw);
  const positions = mesh.positions;
  const normals = mesh.normals;
  const rest = Float32Array.from(positions);
  const a = (10 * Math.PI) / 180;
  assert.equal(mesh.setBend(0), false, 'already at rest');
  assert.equal(mesh.setBend(a), true);
  assert.equal(mesh.setBend(a), false, 'unchanged angle does no work');
  assert.equal(mesh.positions, positions, 'same typed array');
  assert.equal(mesh.normals, normals);
  const py = sw.bend.pivotY / sw.unit;
  const M = sw.radial;
  const N = sw.rings.length - 1;
  const ringAngle: number[] = [0];
  for (let k = 1; k < N; k++) {
    const v = 1 + (k - 1) * M;
    const y0 = rest[v * 3 + 1]! - py;
    const z0 = rest[v * 3 + 2]!;
    const y1 = positions[v * 3 + 1]! - py;
    const z1 = positions[v * 3 + 2]!;
    const turned = Math.atan2(z1, y1) - Math.atan2(z0, y0);
    ringAngle.push(Number.isNaN(turned) ? 0 : turned);
    near(Math.hypot(y1, z1), Math.hypot(y0, z0), 1e-5, `ring ${k} turns about the pivot (no stretch)`);
  }
  ringAngle.push(a); // the crown pole is on the rest axis above y1: rigid
  for (let k = 0; k < sw.rings.length; k++) {
    const y = sw.rings[k]!.y;
    if (y <= sw.bend.y0) near(ringAngle[k]!, 0, 1e-6, `ring ${k} below the pivot is still`);
    if (y >= sw.bend.y1) near(ringAngle[k]!, a, 1e-6, `ring ${k} above y1 is rigid with the head`);
    near(ringAngle[k]!, a * smoothstep(sw.bend.y0, sw.bend.y1, y), 1e-5, `ring ${k} follows smoothstep`);
    if (k > 0) assert.ok(ringAngle[k]! >= ringAngle[k - 1]! - 1e-5, 'the turn grows monotonically toward the head');
  }
  // forward = toward +z (the viewer), like the head group's positive x rotation
  const top = (mesh.vertexCount - 1) * 3;
  assert.ok(positions[top + 2]! > rest[top + 2]!, 'the crown moves forward');
  assert.ok(positions[top + 1]! < rest[top + 1]!, 'and down');
  for (let v = 0; v < mesh.vertexCount; v++) {
    near(Math.hypot(normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!), 1, 1e-5);
  }
  mesh.setBend(0);
  assert.deepEqual(Array.from(mesh.positions), Array.from(rest), 'back to rest exactly');
  assert.ok(sweepFront(sw, 0, sw.rings[12]!.y) > 0);
});
