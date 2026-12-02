import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, owlBeakShade, headShade, lightPartTone, wiltColor, OWL_IRIS_COLOR, WILT_DROOP_DEG, WILT_LID_CLOSE, type ScenePart } from './scene3d.ts';
import {
  OWL_BEAK_84, OWL_FACE, OWL_PROFILE, OWL_NEUTRAL_HEIGHT, OWL_SCALE, OwlWing, OwlPlume, owlDecalCentre, owlLoftSpecOf, owlFaceHeight, owlChestZ, owlRingPoint, OWL_EYE_84, OWL_TESSELLATION, OWL_TUFT_TIP_TOP, OWL_YB, OwlDecal, OwlSpine, OwlSurface, owlBodyRange, owlDecalSpecOf, owlEggField, owlHalf,
  owlMapY, owlNeckFactor, owlNeutralHalf, owlShapeOf, owlSpineFacts, owlTuft, type OwlShape,
} from './owl-body.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices = (w: Partial<FeedSlices['weather']['values']> = {}): FeedSlices => ({
  weather: { values: { temperatureC: 15, humidityPct: 0, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 0, precipitationMm: 1, observedAtUtc: T, ...w }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: { values: { scientificName: 'Bubo bubo', canonicalName: 'Bubo bubo', usageKey: 1, matchType: 'EXACT', klass: 'Aves', family: 'Strigidae', phylum: 'Chordata', genus: 'Bubo', resolvedAtUtc: T }, source: 'live', referenceTimeUtc: T },
});
const owl = (w: Partial<FeedSlices['weather']['values']> = {}): CreatureModel => generateCreature(slices(w), tokyo);
const neutralOwl = (): CreatureModel => ({ ...owl(), bulk: 1, posture: 'neutral', postureTiltDeg: 0 });
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
const NEUTRAL: OwlShape = owlShapeOf({ s: 1 });

// Measured on the real #84 field (fresh-common/field.js at bfc539e, the same two ellipsoids, k = 17): [y, half width x, half depth z, radius at 45 degrees].
const GOLD_84: number[][] = [
  [0.05, 0.268886593195, 0.238030754632, 0.25205307347], [0.2, 0.637822107414, 0.564632342914, 0.597893234231], [0.4, 0.884784324961, 0.78326252267, 0.829398848257],
  [0.6, 1.0387071555, 0.91954448919, 0.973697628532], [0.8, 1.1380244951, 1.00752504341, 1.0668302147], [1, 1.19650276486, 1.05944615329, 1.12173264907],
  [1.24, 1.22115778253, 1.08175345634, 1.14511919086], [1.4, 1.21216905805, 1.07446726316, 1.13708857367], [1.62, 1.16821529121, 1.03709165251, 1.09682266797],
  [1.8, 1.10681331908, 0.984024287543, 1.04007333649], [1.92, 1.05391408587, 0.937482319913, 0.990666477596], [2.1, 0.953793569827, 0.848088370694, 0.896334235414],
  [2.3, 0.796934786911, 0.707696033459, 0.748357515006], [2.5, 0.540356587407, 0.479308667467, 0.507095798323], [2.6, 0.302713507438, 0.268407260863, 0.284017804573],
];

test('owl body: effective cross-sections equal the #84 field (golden values, both axes and the diagonal)', () => {
  for (const [y, hx, hz, d] of GOLD_84) {
    const [x, z] = owlNeutralHalf(y!);
    near(x, hx!, 2e-6, `x at ${y}`);
    near(z, hz!, 2e-6, `z at ${y}`);
    const a = Math.PI / 4;
    near(1 / Math.sqrt((Math.cos(a) / x) ** 2 + (Math.sin(a) / z) ** 2), d!, 1e-4, `45 deg at ${y}`); // the section is an ellipse
    near(owlEggField(x, y!, 0), 0, 1e-6, 'on the zero level set');
  }
  const [lo, hi] = owlBodyRange();
  near(lo, 0.02, 1e-9);
  near(hi, 2.642695391925592, 1e-9);
});

test('owl matched scale: the #84 tuft tip reference 3.02 maps to the old framing height 3.1616 (kept by the polish); neutral weather is the #84 body, scaled', () => {
  const t = owlTuft(0);
  assert.ok(t.points[t.points.length - 1]![1] + t.radius[t.radius.length - 1]! < OWL_TUFT_TIP_TOP - 0.15, 'the polished tuft is shorter than the #84 tuft');
  near(OWL_SCALE * OWL_TUFT_TIP_TOP, OWL_NEUTRAL_HEIGHT, 1e-12);
  const s = buildScene(neutralOwl(), 'fresh');
  assert.equal(s.framing.height, 3.1616);
  const sp = new OwlSpine(owlShapeOf({}));
  for (const i of [0, 40, 130, 256, 380, 500]) {
    const [x, z] = owlNeutralHalf(sp.uy[i]!);
    near(sp.rx[i]!, OWL_SCALE * x * owlNeckFactor(sp.uy[i]!), 1e-12); // the waist is the only change to the #84 cross-sections
    near(sp.rz[i]!, OWL_SCALE * z * owlNeckFactor(sp.uy[i]!), 1e-12);
    near(sp.wy[i]!, OWL_SCALE * sp.uy[i]!, 1e-12);
  }
});

test('owl is one continuous surface: no neck, no separate head, face discs and ear tufts present', () => {
  const s = buildScene(owl(), 'fresh');
  const names = s.parts.map((p) => p.name);
  for (const gone of ['head', 'neck', 'chest-feather-0']) assert.ok(!names.includes(gone), gone);
  assert.equal(part(s.parts, 'body').kind, 'surface');
  assert.equal(s.parts.filter((p) => p.kind === 'surface').length, 1);
  for (const n of ['face', 'ear-tuft-left-0', 'ear-tuft-right-1', 'beak']) assert.ok(names.includes(n), n);
});

test('owl colours are app-derived only (palettes, wilt rule, the owl iris constant); none of the #84 demo colours', () => {
  const m = owl();
  const f = buildScene(m, 'fresh').parts;
  const w = buildScene(m, 'stale').parts;
  assert.equal(part(f, 'body').color, m.palettes.body.primary);
  assert.notEqual(part(f, 'face').color, lightPartTone(m.palettes.head.primary), 'the face tone is the light head tone pulled toward the surface colour');
  assert.equal(part(f, 'face').edgeColor, m.palettes.body.primary);
  assert.notEqual(part(f, 'ear-tuft-left-0').color, headShade(m.palettes.head.primary), 'the plumes blend the head tone into the surface colour');
  assert.equal(part(f, 'eye-iris-left').color, OWL_IRIS_COLOR);
  for (const n of ['body', 'face', 'eye-iris-left', 'beak']) assert.equal(part(w, n).color, wiltColor(part(f, n).color), n);
  const demo = ['#a4693f', '#5a3a2c', '#d29a5e', '#e2c396', '#ecd3a8', '#5b4033', '#ee7d1a', '#6d655c'];
  for (const p of [...f, ...w]) assert.ok(!demo.includes(p.color), `${p.name} ${p.color}`);
});

test('owl weather: mid-spine radii follow bulk and posture width, the ends and the head do not; height follows posture only', () => {
  const sh = (fullness: number): OwlShape => ({ ...NEUTRAL, fullness });
  const [x1] = owlHalf(sh(1), 1.0);
  const [x2] = owlHalf(sh(1.2), 1.0);
  near(x2 / x1, 1.2, 1e-12);
  for (const y of [0.02, 0.1, 1.9, 2.3, 2.6]) near(owlHalf(sh(1.2), y)[0], owlHalf(sh(1), y)[0], 1e-12, `unchanged at ${y}`);
  assert.ok(owlHalf(sh(1.2), 1.3)[0] > owlHalf(sh(1), 1.3)[0] && owlHalf(sh(1.2), 1.3)[0] < owlHalf(sh(1.2), 1.0)[0] / 1.2 * 1.2 + 1e-9);
  const lo = buildScene({ ...neutralOwl(), bulk: 0.8 }, 'fresh');
  const hi = buildScene({ ...neutralOwl(), bulk: 1.3 }, 'fresh');
  assert.ok(part(hi.parts, 'body').scale[0] > part(lo.parts, 'body').scale[0]);
  assert.equal(hi.framing.height, lo.framing.height, 'bulk does not change the height');
  const up = buildScene({ ...neutralOwl(), posture: 'upright' }, 'fresh').framing.height;
  const hu = buildScene({ ...neutralOwl(), posture: 'hunched' }, 'fresh').framing.height;
  assert.ok(up > 3.1616 && hu < 3.1616);
});

test('owl posture lean: the spine leans, the head is translated and not turned, arc length is kept, the ground contact stays', () => {
  const lean = (deg: number): OwlSpine => new OwlSpine({ ...NEUTRAL, lean: (deg * Math.PI) / 180 });
  const a = lean(0);
  const b = lean(12);
  assert.equal(b.cx[0], 0);
  assert.equal(b.cy[0], a.cy[0]);
  assert.ok(b.pivot()[0] < -0.05, 'positive tilt moves the head toward -x like the old body rotation');
  assert.equal(b.phi[b.n - 1], 0, 'head upright');
  for (let i = 0; i + 1 < b.n; i++) near(Math.hypot(b.cx[i + 1]! - b.cx[i]!, b.cy[i + 1]! - b.cy[i]!, b.cz[i + 1]! - b.dz[i + 1]! - (b.cz[i]! - b.dz[i]!)), b.wy[i + 1]! - b.wy[i]!, 1e-12); // the chest's forward offset is added on top of the arc
  const mirror = lean(-12);
  near(mirror.pivot()[0], -b.pivot()[0], 1e-12);
  assert.ok(b.phi.some((v) => Math.abs(v - (12 * Math.PI) / 180) < 1e-9), 'full lean reached on the body');
});

test('owl droop: the species droop is one smooth forward bend of the spine into a rigid head, same angle as the head group', () => {
  const m = owl();
  const w = buildScene(m, 'stale');
  near(w.headGroup.tilt, (WILT_DROOP_DEG.owl * Math.PI) / 180, 1e-12);
  const sp = new OwlSpine(owlShapeOf({}));
  const th = w.headGroup.tilt;
  sp.integrate(th);
  let prev = 0;
  for (let i = 0; i < sp.n; i++) {
    const ang = th * sp.dw[i]!;
    assert.ok(ang >= prev - 1e-15, 'monotone');
    prev = ang;
  }
  assert.equal(sp.dw[0], 0);
  assert.equal(sp.dw[sp.iPivot], 1);
  // above the pivot ring every ring offset equals the rigid rotation of the rest offset about the pivot
  const rest = new OwlSpine(owlShapeOf({}));
  rest.integrate(0);
  const p = sp.pivot();
  for (const i of [sp.iPivot + 5, sp.iRoll, sp.n - 1]) {
    const dy = rest.cy[i]! - rest.cy[sp.iPivot]!;
    near(sp.cy[i]! - p[1], dy * Math.cos(th), 1e-12);
    near(sp.cz[i]! - p[2], dy * Math.sin(th), 1e-12);
  }
  for (let i = 0; i + 1 < sp.n; i++) near(Math.hypot(sp.cx[i + 1]! - sp.cx[i]!, sp.cy[i + 1]! - sp.cy[i]!, sp.cz[i + 1]! - sp.dz[i + 1]! - (sp.cz[i]! - sp.dz[i]!)), sp.wy[i + 1]! - sp.wy[i]!, 1e-12);
  assert.equal(w.headGroup.tilt, w.wilt?.headTilt);
  assert.deepEqual(w.headGroup.pivot.map((v) => Math.round(v * 1e4)), owlSpineFacts(owlShapeOf({ ...ownShape(m, true) }), th).pivot.map((v) => Math.round(v * 1e4)));
});
function ownShape(m: CreatureModel, wilted: boolean): OwlShape {
  const Y = { upright: 1.1, neutral: 1, hunched: 0.85 }[m.posture];
  const X = { upright: 1, neutral: 1, hunched: 1.07 }[m.posture];
  return { s: OWL_SCALE, my: Y * (wilted ? 0.95 : 1), fullness: 1 + 0.5 * (m.bulk * X - 1), mx: wilted ? 1.02 : 1, lean: (m.postureTiltDeg * Math.PI) / 180 };
}

test('owl wilt: belly 1.02 wide and 0.95 high, head keeps its shape, lids cover the species share, eyes are squashed', () => {
  const m = neutralOwl();
  const f = buildScene(m, 'fresh');
  const w = buildScene(m, 'stale');
  near(part(w.parts, 'body').scale[0] / part(f.parts, 'body').scale[0], 1.02, 4e-3);
  near(owlMapY(ownShape(m, true), 1.0) / owlMapY(ownShape(m, false), 1.0), 0.95, 1e-9);
  assert.equal(f.framing.height, w.framing.height);
  assert.ok(!f.parts.some((p) => p.name.startsWith('lid-')));
  for (const nm of ['left', 'right']) {
    const eyeF = part(f.parts, `eye-iris-${nm}`);
    const eyeW = part(w.parts, `eye-iris-${nm}`);
    near(eyeW.params.ry! / eyeW.params.rx!, 0.7, 1e-9);
    assert.equal(eyeF.params.ry, eyeF.params.rx);
    // lid lower edge: share of the squashed eye height below its top
    const lid = part(w.parts, `lid-${nm}`);
    // The lid IS the squashed eye outline cut at its lower edge (a clipped ellipse centred on the eye): its closure is the cut share of that outline.
    const eyeCy = lid.params.cy! - lid.params.clipDy!;
    near(eyeCy, eyeW.params.cy!, 1e-9, 'the lid outline is centred on the eye');
    const lowEdge = lid.params.cy! + lid.params.clipLow!;
    near((eyeCy + lid.params.clipRy! - lowEdge) / (2 * lid.params.clipRy!), WILT_LID_CLOSE.owl, 1e-9, 'lid closure');
    assert.ok(lid.params.clipRx! >= eyeW.params.rx! && lid.params.clipRx! <= eyeW.params.rx! * 1.1, 'the lid width follows the eye outline');
    assert.ok(lid.params.clipRy! >= eyeW.params.ry! && lid.params.clipRy! <= eyeW.params.ry! * 1.1, 'the lid height follows the squashed eye outline');
    assert.equal(lid.params.faceFollow, 1, 'the lid lies on the face plane');
    assert.ok(part(w.parts, `eye-pupil-${nm}`).params.shiftY! > 0, 'gaze moves up');
    assert.equal(part(f.parts, `eye-pupil-${nm}`).params.shiftY, 0);
  }
});

// ---- mesh: shape, closure, tessellation ----
const edges = (idx: ArrayLike<number>): Map<string, number> => {
  const e = new Map<string, number>();
  for (let t = 0; t < idx.length; t += 3) for (const [a, b] of [[idx[t]!, idx[t + 1]!], [idx[t + 1]!, idx[t + 2]!], [idx[t + 2]!, idx[t]!]] as const) {
    const k = `${a},${b}`;
    e.set(k, (e.get(k) ?? 0) + 1);
  }
  return e;
};

test('owl surface is a closed, consistently oriented, outward-facing mesh in rest and in a bent, rolled pose', () => {
  for (const [theta, roll] of [[0, 0], [0.087, 0.12]] as const) {
    const s = new OwlSurface(NEUTRAL, 1);
    s.update(theta, roll);
    const e = edges(s.indices);
    for (const [k, n] of e) {
      assert.equal(n, 1, `directed edge ${k} used once`);
      const [a, b] = k.split(',');
      assert.ok(e.has(`${b},${a}`), `edge ${k} has an opposite`);
    }
    let bad = 0;
    for (let t = 0; t < s.indices.length; t += 3) {
      const [a, b, c] = [s.indices[t]!, s.indices[t + 1]!, s.indices[t + 2]!];
      const P = s.positions;
      const u = [0, 1, 2].map((i) => P[b * 3 + i]! - P[a * 3 + i]!);
      const v = [0, 1, 2].map((i) => P[c * 3 + i]! - P[a * 3 + i]!);
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const vn = [0, 1, 2].map((i) => s.normals[a * 3 + i]! + s.normals[b * 3 + i]! + s.normals[c * 3 + i]!);
      if (n[0]! * vn[0]! + n[1]! * vn[1]! + n[2]! * vn[2]! <= 0) bad++;
    }
    assert.equal(bad, 0, 'face normals agree with vertex normals');
    for (let i = 0; i < s.vertexCount; i++) near(Math.hypot(s.normals[i * 3]!, s.normals[i * 3 + 1]!, s.normals[i * 3 + 2]!), 1, 1e-5);
    for (const v of s.positions) assert.ok(Number.isFinite(v));
  }
});

// Distance to the polished surface: the #84 zero level set with the waist applied (x and z scaled by owlNeckFactor(y)), by |g| / |grad g|.
function polished(x: number, y: number, z: number): number {
  const f = owlNeckFactor(y);
  return owlEggField(x / f, y, (z - owlChestZ(y)) / f); // s = 1: the chest sits forward by owlChestZ
}
function fieldDistance(x: number, y: number, z: number): number {
  const e = 1e-4;
  const g = Math.hypot(polished(x + e, y, z) - polished(x - e, y, z), polished(x, y + e, z) - polished(x, y - e, z), polished(x, y, z + e) - polished(x, y, z - e)) / (2 * e) || 1;
  return Math.abs(polished(x, y, z)) / g;
}
const restError = (rings: number, sides: number): { max: number; vertices: number; triangles: number } => {
  const s = new OwlSurface(NEUTRAL, 1, { rings, sides });
  const P = s.positions;
  let max = 0;
  const chk = (x: number, y: number, z: number): void => {
    max = Math.max(max, fieldDistance(x, y, z));
  };
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [s.indices[t]! * 3, s.indices[t + 1]! * 3, s.indices[t + 2]! * 3];
    chk((P[a]! + P[b]! + P[c]!) / 3, (P[a + 1]! + P[b + 1]! + P[c + 1]!) / 3, (P[a + 2]! + P[b + 2]! + P[c + 2]!) / 3);
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) chk((P[u]! + P[v]!) / 2, (P[u + 1]! + P[v + 1]!) / 2, (P[u + 2]! + P[v + 2]!) / 2);
  }
  for (let v = 0; v < s.vertexCount; v++) chk(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!);
  return { max: max / OWL_TUFT_TIP_TOP, vertices: s.vertexCount, triangles: s.triangleCount };
};

test('owl tessellation: 28 rings x 30 sides = 782 vertices, 1560 triangles; rest error to the #84 field with the waist within 0.3% of the height; a coarse mesh fails', () => {
  assert.deepEqual(OWL_TESSELLATION, { rings: 28, sides: 30 });
  const r = restError(OWL_TESSELLATION.rings, OWL_TESSELLATION.sides);
  assert.equal(r.vertices, 782);
  assert.equal(r.triangles, 1560);
  assert.ok(r.max <= 0.003, `max error ${(r.max * 100).toFixed(3)}% of the height`);
  assert.ok(restError(16, 20).max > 0.005, 'the budget is not trivially met');
});

test('owl surface buffers are allocated once and rewritten in place; poses move the mesh; reset returns to rest exactly', () => {
  const s = new OwlSurface(NEUTRAL, 1);
  const [p, n, i] = [s.positions, s.normals, s.indices];
  const rest = Float32Array.from(p);
  s.update(0.1, 0.1);
  assert.equal(s.positions, p);
  assert.equal(s.normals, n);
  assert.equal(s.indices, i);
  assert.ok(p.some((v, k) => Math.abs(v - rest[k]!) > 1e-3));
  s.update(0, 0);
  assert.deepEqual(Array.from(p), Array.from(rest));
});

test('owl surface follows the dense reference in weather extremes, lean, droop and roll (max deviation of ring vertices from the reference sweep)', () => {
  const cases: OwlShape[] = [
    { s: OWL_SCALE, my: 0.85, fullness: 1.2, mx: 1, lean: 0.21 },
    { s: OWL_SCALE, my: 1.1 * 0.95, fullness: 0.9, mx: 1.02, lean: -0.21 },
  ];
  for (const sh of cases) {
    const coarse = new OwlSurface(sh, 1);
    const dense = new OwlSurface(sh, 1, { rings: 120, sides: 120 });
    for (const [th, ro] of [[0, 0], [0.087, 0.14]] as const) {
      coarse.update(th, ro);
      dense.update(th, ro);
      // every coarse vertex lies on a dense ring: compare with the nearest dense vertex of the same ring index set via distance to the dense point cloud
      let worst = 0;
      for (let v = 0; v < coarse.vertexCount; v += 3) {
        let best = Infinity;
        for (let d = 0; d < dense.vertexCount; d++) {
          const dist = Math.hypot(coarse.positions[v * 3]! - dense.positions[d * 3]!, coarse.positions[v * 3 + 1]! - dense.positions[d * 3 + 1]!, coarse.positions[v * 3 + 2]! - dense.positions[d * 3 + 2]!);
          if (dist < best) best = dist;
        }
        worst = Math.max(worst, best);
      }
      assert.ok(worst / (OWL_SCALE * OWL_TUFT_TIP_TOP) < 0.006, `vertex to dense cloud ${(worst * 100).toFixed(3)}`);
    }
  }
});

test('owl decals sit on the surface (lift above the body), are finite and wound outward; face discs follow the head tilt, eye layers stay rigid', () => {
  const s = buildScene(owl(), 'fresh');
  const sh = owlShapeOf(part(s.parts, 'body').params);
  for (const p of s.parts.filter((q) => q.kind === 'decal')) {
    const d = new OwlDecal(sh, owlDecalSpecOf(p.params));
    const c = d.centre;
    near(c[0], p.position[0], 1e-3);
    let bad = 0;
    for (let t = 0; t < d.indices.length; t += 3) {
      const [a, b, cc] = [d.indices[t]!, d.indices[t + 1]!, d.indices[t + 2]!];
      const P = d.positions;
      const u = [0, 1, 2].map((i) => P[b * 3 + i]! - P[a * 3 + i]!);
      const v = [0, 1, 2].map((i) => P[cc * 3 + i]! - P[a * 3 + i]!);
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const vn = [0, 1, 2].map((i) => d.normals[a * 3 + i]! + d.normals[b * 3 + i]! + d.normals[cc * 3 + i]!);
      if (n[0]! * vn[0]! + n[1]! * vn[1]! + n[2]! * vn[2]! < 0) bad++;
    }
    assert.equal(bad, 0, p.name);
    const before = Array.from(d.positions);
    d.update(0.2);
    const moved = d.positions.some((v, k) => Math.abs(v - before[k]!) > 1e-6);
    assert.equal(moved, p.params.skin === 1, `${p.name} skin`);
  }
});

test('owl scale lies within one part: other species keep their parts, kinds and tessellation defaults', () => {
  const kinds = new Set(buildScene({ ...owl(), headFamily: 'Mammalia', genus: 'Phascolarctos' }, 'fresh').parts.map((p) => p.kind));
  assert.ok(!kinds.has('surface') && !kinds.has('decal'));
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('const tubular = p.tubularSegments ?? (profile !== undefined ? 48 : 24);') && src.includes('const radial = p.radialSegments ?? 14;') && src.includes('new SphereGeometry(p.radius ?? 1, 32, 24)'));
  assert.ok(src.includes("const isOwl = description.parts.some((p) => p.kind === 'surface');"));
  assert.ok(src.includes('} else if (octLift === null && !isOwl) {'), 'the generic body breathing is not used for the owl');
});

test('owl description is pure: JSON round trip, deterministic, no time or speed in it', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const a = buildScene(owl(), h);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
    assert.deepEqual(buildScene(owl(), h), a);
    assert.ok(!/speed|amplitude|time/i.test(JSON.stringify(a.parts.map((p) => Object.keys(p.params)))));
  }
});


// ---- structure round (perched raptor): measured proportions, one face plane, closed plumes, wing-to-tail continuity ----
const sIn = OWL_SCALE;
const SH = owlShapeOf({ s: sIn });
const HB = owlBodyRange()[1] * sIn; // body height without tufts, neutral posture
const widthAt = (f: number): number => owlHalf(SH, (f * HB) / sIn)[0] * sIn;
const frontAt = (f: number): number => (owlHalf(SH, (f * HB) / sIn)[1] + owlChestZ((f * HB) / sIn)) * sIn;
const backAt = (f: number): number => (-owlHalf(SH, (f * HB) / sIn)[1] + owlChestZ((f * HB) / sIn)) * sIn;
const scan = (a: number, b: number, fn: (f: number) => number, sign = 1): number => {
  let r = -Infinity;
  for (let f = a; f <= b + 1e-9; f += 0.005) r = Math.max(r, sign * fn(f));
  return sign * r;
};
const structModel = (): CreatureModel => ({ ...owl({ windSpeedKmh: 40 }), bulk: 1, posture: 'neutral', postureTiltDeg: 0 });
// dense world-space vertices of every loft part (wings and tail), on the real spec at a finer tessellation
const loftPoints = (sc: ReturnType<typeof buildScene>, names: (n: string) => boolean): number[][] => {
  const out: number[][] = [];
  for (const p of sc.parts.filter((q) => (q.kind === 'wing' || q.kind === 'loft') && names(q.name))) {
    const w = new OwlWing(owlShapeOf(p.params), p.scale[0], p.params.side ?? 1, { ...owlLoftSpecOf(p.params), rows: 120, cols: 41 });
    for (let i = 0; i < w.positions.length; i += 3) out.push([w.positions[i]! * p.scale[0], w.positions[i + 1]! * p.scale[0], w.positions[i + 2]! * p.scale[0]]);
  }
  return out;
};

test('structure front: head 0.82 to 0.88 of the chest, waist about half the chest, a slight neck dip, a shoulder gain from the folded wings', () => {
  const chest = scan(0.3, 0.55, widthAt);
  const head = scan(0.62, 0.95, widthAt);
  let neck = Infinity;
  for (let f = 0.5; f <= 0.64; f += 0.005) neck = Math.min(neck, widthAt(f));
  const dip = 1 - neck / scan(0.6, 0.9, widthAt);
  const waist = widthAt(0.12) / chest;
  const wings = loftPoints(buildScene(structModel(), 'fresh'), () => true);
  const silhouette = (f: number): number => {
    let r = widthAt(f);
    for (const q of wings) if (Math.abs(q[1]! / HB - f) < 0.01) r = Math.max(r, Math.abs(q[0]!));
    return r;
  };
  const gain = scan(0.35, 0.5, silhouette) / scan(0.35, 0.5, widthAt) - 1;
  console.log(`# front: head/chest ${(head / chest).toFixed(3)} waist/chest ${waist.toFixed(3)} neck dip ${(dip * 100).toFixed(1)}% shoulder gain ${(gain * 100).toFixed(1)}%`);
  assert.ok(head / chest >= 0.82 && head / chest <= 0.88, `head ${head / chest}`); // contour round: a sloping shoulder, not a shelf (was <= 0.80)
  assert.ok(waist <= 0.62 && waist >= 0.35, `waist ${waist}`);
  assert.ok(dip >= 0.01 && dip <= 0.03, `dip ${dip}`); // a faint neck dip (was 3 to 6%)
  assert.ok(gain >= 0.06 && gain <= 0.1, `gain ${gain}`);
});

test('structure side: the chest leans forward of the head, the back stays near upright, the wings run into a tail behind the back line, the beak is a wedge out of the face', () => {
  const sc = buildScene(structModel(), 'fresh');
  const overhang = (scan(0.3, 0.55, frontAt) - scan(0.62, 0.9, frontAt)) / HB;
  const pts: [number, number][] = [];
  for (let f = 0.25; f <= 0.85; f += 0.03) pts.push([f, backAt(f)]);
  const n = pts.length;
  const sx = pts.reduce((a, q) => a + q[0], 0);
  const sy = pts.reduce((a, q) => a + q[1], 0);
  const sxx = pts.reduce((a, q) => a + q[0] ** 2, 0);
  const sxy = pts.reduce((a, q) => a + q[0] * q[1], 0);
  const lean = (Math.atan((n * sxy - sx * sy) / (n * sxx - sx * sx) / HB) * 180) / Math.PI;
  const backLine = scan(0.15, 0.6, backAt, -1);
  const tail = loftPoints(sc, () => true);
  const tailMin = Math.min(...tail.map((q) => q[2]!));
  const behind = (backLine - tailMin) / HB;
  const beak = part(sc.parts, 'beak');
  const bp = beak.points!;
  const pivot = sc.headGroup.pivot;
  const tipY = bp[bp.length - 1]![1] + pivot[1];
  const tipZ = bp[bp.length - 1]![2] + pivot[2];
  const faceFront = frontAt((OWL_BEAK_84.y * sIn) / HB);
  const fwd = (tipZ - faceFront) / HB;
  const drop = (bp[0]![1] - bp[bp.length - 1]![1]) / HB;
  const belowEye = (OWL_EYE_84.y * sIn - tipY) / HB;
  console.log(`# side: chest overhang ${overhang.toFixed(3)}H back lean ${lean.toFixed(1)}deg tail behind back line ${behind.toFixed(3)}H beak forward ${fwd.toFixed(3)}H drop ${drop.toFixed(3)}H tip below eye line ${belowEye.toFixed(3)}H`);
  assert.ok(overhang >= 0.06 && overhang <= 0.12, `overhang ${overhang}`); // contour round: less horizontal chest bulge (was >= 0.12)
  assert.ok(Math.abs(lean) <= 8, `lean ${lean}`);
  assert.ok(behind >= 0.2, `tail ${behind}`);
  assert.ok(fwd >= 0.07 && drop >= 0.04 && belowEye >= 0.04, `beak ${fwd} ${drop} ${belowEye}`);
});

test('structure diagonal (35 degrees): the wing tapers to the tail, hugs the flank, and adds no contour concavity; the body alone is convex there', () => {
  const sc = buildScene(structModel(), 'fresh');
  // taper: the width of the mantle at 90% of its length against its widest row
  const mantle = part(sc.parts, 'wing-right-0');
  const sp = owlLoftSpecOf(mantle.params);
  const w = new OwlWing(owlShapeOf(mantle.params), mantle.scale[0], 1, sp);
  const widths: number[] = [];
  for (let r = 0; r < sp.rows; r++) {
    const a = r * sp.cols * 3;
    const b = (r * sp.cols + sp.cols - 1) * 3;
    widths.push(Math.hypot(...[0, 1, 2].map((i) => (w.positions[a + i]! - w.positions[b + i]!) * mantle.scale[0])));
  }
  const taper = widths[Math.round(0.9 * (sp.rows - 1))]! / Math.max(...widths);
  // offset of the wing from the body surface where it lies on the flank (y / H above 0.3)
  const wingPts = loftPoints(sc, (n) => n.startsWith('wing-'));
  const off = (q: number[]): number => {
    const y = q[1]! / sIn;
    const [hx, hz] = owlHalf(SH, y);
    const r = Math.hypot(q[0]! / sIn / hx, (q[2]! / sIn - owlChestZ(y)) / hz);
    return Math.max(0, r - 1) * Math.min(hx, hz) * sIn;
  };
  const offset = Math.max(...wingPts.filter((q) => q[1]! / HB > 0.3).map(off)) / HB;
  // contour concavity at 35 degrees: body analytic, wings and tail dense, band 0.15..0.5 and 0.7..0.95 of H
  const yaw = (35 * Math.PI) / 180;
  const all = loftPoints(sc, () => true);
  const bodyEdge = (f: number): number => {
    const y = (f * HB) / sIn;
    const [a, b] = owlHalf(SH, y);
    let r = -Infinity;
    for (let t = 0; t < 720; t++) {
      const ps = (t / 720) * 2 * Math.PI;
      r = Math.max(r, (a * Math.cos(ps) * Math.cos(yaw) + (b * Math.sin(ps) + owlChestZ(y)) * Math.sin(yaw)) * sIn);
    }
    return r / HB;
  };
  const withEdge = (f: number): number => {
    let r = bodyEdge(f);
    for (const q of all) if (Math.abs(q[1]! / HB - f) < 0.004) r = Math.max(r, (q[0]! * Math.cos(yaw) + q[2]! * Math.sin(yaw)) / HB);
    return r;
  };
  const concavity = (fn: (f: number) => number, lo: number, hi: number): number => {
    const e: [number, number][] = [];
    for (let f = lo; f <= hi + 1e-9; f += 0.005) e.push([f, fn(f)]);
    const hull: [number, number][] = [];
    for (const p of e) {
      while (hull.length >= 2) {
        const a = hull[hull.length - 2]!;
        const b = hull[hull.length - 1]!;
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0) hull.pop();
        else break;
      }
      hull.push(p);
    }
    const at = (f: number): number => {
      for (let i = 1; i < hull.length; i++) if (f <= hull[i]![0]) return hull[i - 1]![1] + ((hull[i]![1] - hull[i - 1]![1]) * (f - hull[i - 1]![0])) / (hull[i]![0] - hull[i - 1]![0] || 1);
      return hull[hull.length - 1]![1];
    };
    return Math.max(...e.map(([f, x]) => at(f) - x));
  };
  const added = Math.max(concavity(withEdge, 0.15, 0.5), concavity(withEdge, 0.7, 0.95)) - Math.max(concavity(bodyEdge, 0.15, 0.5), concavity(bodyEdge, 0.7, 0.95));
  console.log(`# diagonal: wing tip/shoulder width ${taper.toFixed(3)} wing offset ${offset.toFixed(3)}H added contour concavity ${added.toFixed(3)}H (body alone ${concavity(bodyEdge, 0.15, 0.5).toFixed(3)}H)`);
  assert.ok(taper <= 0.25, `taper ${taper}`);
  assert.ok(offset <= 0.06, `offset ${offset}`);
  assert.ok(concavity(bodyEdge, 0.15, 0.5) < 0.005, 'the body alone is convex');
  assert.ok(added <= 0.02, `added ${added}`);
});

test('structure parts: wings, tail and feet for every limb type and health; no ruff, bib, brow, disc rim or cap spheres; wing tones are low contrast', () => {
  for (const wind of [5, 40, 90]) {
    const m = owl({ windSpeedKmh: wind });
    for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
      const sc = buildScene(m, h);
      const names = sc.parts.map((p) => p.name);
      assert.deepEqual(sc.parts.filter((p) => p.kind === 'wing').map((p) => p.name), ['wing-left-0', 'wing-left-1', 'wing-right-0', 'wing-right-1']);
      assert.equal(part(sc.parts, 'tail').kind, 'loft');
      assert.equal(names.filter((n) => n.startsWith('toe-')).length, 6);
      for (const gone of ['chest-bib', 'throat-ruff', 'facial-disc-bridge', 'brow-left', 'facial-disc-left', 'facial-disc-ruff-left', 'beak-tip']) assert.ok(!names.includes(gone), gone);
      assert.ok(!names.some((n) => /^ear-tuft-(tip|root)-/.test(n) || /^tail-feather-/.test(n)), 'no balls on the tufts, no spike feathers');
      assert.ok(!sc.parts.some((p) => /^(wing|sail|leg|foot)-\d+$/.test(p.name)), 'no generic limbs');
      assert.deepEqual(buildScene(m, h), sc);
      for (const t of sc.parts.filter((p) => p.name.startsWith('toe-'))) near(t.position[1] - t.params.radius! * t.scale[1], 0, 1e-3, 'toe on the ground');
      const lum = (hex: string): number => {
        const n = parseInt(hex.slice(1), 16);
        return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
      };
      assert.ok(Math.abs(lum(part(sc.parts, 'wing-left-0').color) - lum(part(sc.parts, 'wing-left-1').color)) <= 0.12, 'wing tones stay close');
    }
  }
});

test('structure face: ONE plane, smooth heart outline, height eases to the surface at the rim, colour fades into the body colour, eyes lie on it', () => {
  const m = owl();
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const sc = buildScene(m, h);
    const face = part(sc.parts, 'face');
    if (h === 'stale') assert.equal(face.color, wiltColor(part(buildScene(m, 'fresh').parts, 'face').color));
    assert.equal(face.edgeColor, h === 'fresh' ? m.palettes.body.primary : wiltColor(m.palettes.body.primary), 'fades into the surface colour: no colour border');
    const spec = owlDecalSpecOf(face.params);
    assert.ok(spec.heart > 0 && spec.faceFollow === 1 && spec.lobes === 0 && spec.dish === 0);
    const d = new OwlDecal(owlShapeOf(face.params), spec);
    const c = owlDecalCentre(owlShapeOf(face.params), spec);
    const pivotY = owlMapY(owlShapeOf(face.params), OWL_YB);
    const hts: number[] = [];
    for (let v = 0; v < d.vertexCount; v++) hts.push(fieldDistance((d.positions[v * 3]! + c[0]) / sIn, (d.positions[v * 3 + 1]! + c[1] + pivotY) / sIn, (d.positions[v * 3 + 2]! + c[2]) / sIn));
    assert.equal(d.fade[0], 1);
    assert.ok(Math.max(...Array.from(d.fade).slice(-spec.segs)) < 1e-9, 'colour is the edge colour at the outline');
    if (h !== 'fresh') continue; // the heights are measured against the neutral fresh surface; the wilted shape is squashed and widened
    const outline = hts.slice(-spec.segs);
    assert.ok(Math.max(...outline) <= OWL_FACE.base + 0.003, `rim height ${Math.max(...outline)}`);
    assert.ok(Math.max(...hts) >= OWL_FACE.lift * 0.9, 'a plateau above the surface');
    // no step: adjacent vertices (along rings and along radii) differ by at most 0.004 H
    let step = 0;
    for (let r = 1; r <= spec.rings; r++) {
      for (let s = 0; s < spec.segs; s++) {
        const v = 1 + (r - 1) * spec.segs + s;
        step = Math.max(step, Math.abs(hts[v]! - hts[1 + (r - 1) * spec.segs + ((s + 1) % spec.segs)]!), Math.abs(hts[v]! - (r > 1 ? hts[v - spec.segs]! : hts[0]!)));
      }
    }
    console.log(`# face (${h}): max adjacent height step ${((step * sIn) / HB).toFixed(4)}H, rim height ${Math.max(...outline).toFixed(4)}`);
    assert.ok((step * sIn) / HB <= 0.004, `step ${step}`);
    assert.equal(d.fade[0], 1);
    assert.ok(Math.max(...Array.from(d.fade).slice(-spec.segs)) < 1e-9, 'colour is the edge colour at the outline');
    for (const nm of ['left', 'right']) {
      assert.equal(owlDecalSpecOf(part(sc.parts, `eye-iris-${nm}`).params).faceFollow, 1);
      assert.equal(owlDecalSpecOf(part(sc.parts, `eye-${nm}`).params).faceFollow, 1);
      assert.ok(part(sc.parts, `eye-${nm}`).edgeColor !== undefined, 'a soft halo, not a ring');
      assert.ok(owlFaceHeight(OWL_EYE_84.x, OWL_EYE_84.y) > OWL_FACE.lift * 0.9, 'the eyes are on the plateau');
    }
  }
  assert.equal(owlFaceHeight(5, 5), OWL_FACE.base, 'far outside the outline the height is the rim height');
});

test('structure plumes: closed flat ribbons, short, near upright, round tips, no horn', () => {
  const sc = buildScene(owl(), 'fresh');
  const pivotY = sc.headGroup.pivot[1];
  for (const side of ['left', 'right']) {
    for (const k of [0, 1]) {
      const p = part(sc.parts, `ear-tuft-${side}-${k}`);
      assert.equal(p.kind, 'plume');
      const pl = new OwlPlume(p.points! as [number, number, number][], p.radiusProfile!.map((e) => e.radius), p.params.flat!);
      // closed: every edge is shared by exactly two triangles
      const edges = new Map<string, number>();
      for (let t = 0; t < pl.indices.length; t += 3) {
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
          const i = pl.indices[t + a]!;
          const j = pl.indices[t + b]!;
          const key = i < j ? `${i}-${j}` : `${j}-${i}`;
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      assert.ok([...edges.values()].every((c) => c === 2), `${p.name} is closed`);
      for (const v of pl.positions) assert.ok(Number.isFinite(v));
      const pts = p.points!;
      const lean = (Math.atan2(Math.abs(pts[pts.length - 1]![0] - pts[0]![0]), pts[pts.length - 1]![1] - pts[0]![1]) * 180) / Math.PI;
      assert.ok(lean <= 20, `${p.name} leans ${lean}`);
      assert.ok(p.radiusProfile![p.radiusProfile!.length - 1]!.radius >= 0.09 * sIn, 'a round tip, not a horn point');
      let top = -Infinity;
      for (let i = 1; i < pl.positions.length; i += 3) top = Math.max(top, pl.positions[i]! + pivotY);
      assert.ok(top - HB <= 0.2 * 1.2 * HB * 0.6, `${p.name} rises ${(top - HB) / HB}H above the crown`);
    }
  }
});

test('structure profile: perched shape constants, the chest forward offset is 0 from the head-group ring up and the head is not moved', () => {
  assert.equal(owlChestZ(OWL_YB), 0);
  assert.equal(owlChestZ(2), 0);
  assert.ok(owlChestZ(0.95) > 0.05, 'the chest sits forward');
  assert.ok(OWL_PROFILE.baseTaper >= 0.2 && OWL_PROFILE.headShrink > 0);
  const calm = buildScene(structModel(), 'fresh');
  near(calm.headGroup.pivot[2], 0, 1e-9, 'rest pivot z');
  const ring = owlRingPoint(SH, 0.25, Math.PI / 2);
  assert.ok(ring[2] > 0, 'ring points include the forward offset');
  assert.equal(calm.framing.height, 3.1616, 'framing keeps the reference tip');
});

// ---- contour round: face rim, wilted lids on the eye, one layered tuft per side, wing roots, tail wedge ----
test('contour face rim: the rim stands above the chord error of the tessellated body (no z-fight into a jagged line) and the colour has no white band', () => {
  const chord = restError(OWL_TESSELLATION.rings, OWL_TESSELLATION.sides).max * OWL_TUFT_TIP_TOP; // unit space
  assert.ok(OWL_FACE.base >= 2 * chord, `rim ${OWL_FACE.base} vs chord error ${chord}`);
  const sc = buildScene(owl(), 'fresh');
  const face = part(sc.parts, 'face');
  assert.ok(owlDecalSpecOf(face.params).fadeFrom <= 0.5, 'the colour has faded to the surface colour well before the outline');
  const lum = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16);
    return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  };
  assert.ok(lum(face.color) - lum(face.edgeColor!) < 0.2, 'the face tone is a gentle step from the surface colour, not white');
});

test('contour lids: the wilted lid is the eye outline cut at the closure, on the face plane, blinking with the eye (no overhang)', () => {
  const m = owl();
  const w = buildScene(m, 'stale');
  assert.ok(!buildScene(m, 'fresh').parts.some((p) => p.name.startsWith('lid-')));
  const fresh = owlShapeOf({ s: sIn });
  for (const nm of ['left', 'right']) {
    const lid = part(w.parts, `lid-${nm}`);
    const iris = part(w.parts, `eye-iris-${nm}`);
    assert.equal(lid.params.bcy, iris.params.bcy, 'the lid blinks with the eye');
    assert.equal(lid.params.rw, iris.params.rw, 'and rolls with it');
    const spec = owlDecalSpecOf(lid.params);
    const d = new OwlDecal(fresh, spec);
    const c = owlDecalCentre(fresh, spec);
    const pivotY = owlMapY(fresh, OWL_YB);
    const ex = iris.params.cx!;
    const ey = iris.params.cy!;
    let maxOut = 0;
    let minAbove = Infinity;
    let heightErr = 0;
    for (let v = 0; v < d.vertexCount; v++) {
      const x = (d.positions[v * 3]! + c[0]) / sIn;
      const y = (d.positions[v * 3 + 1]! + c[1] + pivotY) / sIn;
      const z = (d.positions[v * 3 + 2]! + c[2]) / sIn;
      // inside the eye ellipse (in the front view) and above the cut line
      maxOut = Math.max(maxOut, ((x - ex) / spec.clipRx) ** 2 + ((y - ey) / spec.clipRy) ** 2);
      minAbove = Math.min(minAbove, y - (ey + spec.cy - ey + spec.clipLow));
      // follows the face plane: height above the surface is the face height plus the lid offset (0.012 to 0.016)
      heightErr = Math.max(heightErr, Math.abs(fieldDistance(x, y, z) - (owlFaceHeight(x, y) + spec.base + spec.lift * 0.5)));
    }
    assert.ok(maxOut <= 1.2, `the lid stays within 10% of the eye outline (${maxOut})`); // laid out in the tangent plane, then projected
    assert.ok(minAbove >= -0.02, `no vertex below the lower edge (${minAbove})`);
    assert.ok(heightErr <= 0.012, `the lid follows the face curvature (${heightErr})`);
  }
});

test('contour tufts: ONE low layered tuft per side (a main and a rear plume of close tones sharing the root area), not four horns', () => {
  const m = owl();
  const sc = buildScene(m, 'fresh');
  const lum = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16);
    return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  };
  const plumes = sc.parts.filter((p) => p.kind === 'plume');
  assert.equal(plumes.length, 4);
  for (const side of ['left', 'right']) {
    const a = part(sc.parts, `ear-tuft-${side}-0`);
    const b = part(sc.parts, `ear-tuft-${side}-1`);
    assert.ok(Math.abs(lum(a.color) - lum(b.color)) <= 0.05, 'close tones');
    assert.ok(Math.abs(a.points![0]![0] - b.points![0]![0]) <= 0.12 * sIn, 'the roots overlap');
    const topA = Math.max(...a.points!.map((q) => q[1]!)) + sc.headGroup.pivot[1] + a.radiusProfile![a.radiusProfile!.length - 1]!.radius;
    const topB = Math.max(...b.points!.map((q) => q[1]!)) + sc.headGroup.pivot[1] + b.radiusProfile![b.radiusProfile!.length - 1]!.radius;
    assert.ok(topB < topA, 'the rear plume is lower, peeking out beside the main one');
    assert.ok((topA - HB) / HB <= 0.06, `low: ${(topA - HB) / HB}H above the crown`);
  }
});

test('contour wings and tail: wing edges and roots are tangent to the body (no flange), the tail is a tapering ridged wedge', () => {
  const sc = buildScene(structModel(), 'fresh');
  const mantle = part(sc.parts, 'wing-right-0');
  const sp = owlLoftSpecOf(mantle.params);
  assert.ok(sp.edgePow >= 1.4 && sp.thickPow >= 0.85, 'a profile that is tangent to the surface at the edge and grows out of the root');
  const w = new OwlWing(owlShapeOf(mantle.params), 1, 1, sp);
  const R = sp.rows;
  const C = sp.cols;
  // the wing normal at the edge columns agrees with the body normal (xz) within 35 degrees; the first rows stand less than 0.02 H proud
  let worst = 0;
  let rootProud = 0;
  for (let r = 1; r < R - 1; r++) {
    for (const c of [0, C - 1]) {
      const v = r * C + c;
      const x = w.positions[v * 3]!;
      const z = w.positions[v * 3 + 2]!;
      const y = w.positions[v * 3 + 1]!;
      const [hx, hz] = owlHalf(SH, y / sIn);
      const nb = [x / sIn / hx ** 2, (z / sIn - owlChestZ(y / sIn)) / hz ** 2];
      const nl = Math.hypot(nb[0]!, nb[1]!) || 1;
      const wl = Math.hypot(w.normals[v * 3]!, w.normals[v * 3 + 2]!) || 1;
      if (wl < 0.3) continue; // dominated by the vertical component at the ends
      const dot = (w.normals[v * 3]! * nb[0]! + w.normals[v * 3 + 2]! * nb[1]!) / (nl * wl);
      worst = Math.max(worst, (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI);
    }
  }
  for (let r = 1; r <= 2; r++) {
    for (let c = 0; c < C; c++) {
      const v = r * C + c;
      const y = w.positions[v * 3 + 1]!;
      const [hx, hz] = owlHalf(SH, y / sIn);
      const rr = Math.hypot(w.positions[v * 3]! / sIn / hx, (w.positions[v * 3 + 2]! / sIn - owlChestZ(y / sIn)) / hz);
      rootProud = Math.max(rootProud, (Math.max(0, rr - 1) * Math.min(hx, hz) * sIn) / HB);
    }
  }
  console.log(`# wing edge normal vs body normal ${worst.toFixed(1)}deg, root proud ${rootProud.toFixed(3)}H`);
  assert.ok(worst <= 35, `edge angle ${worst}`);
  assert.ok(rootProud <= 0.02, `root ${rootProud}`);
  // tail wedge: widest near the root, narrow at the tip, with a ridge down the middle
  const tail = part(sc.parts, 'tail');
  const ts = owlLoftSpecOf(tail.params);
  assert.equal(ts.lens, 3);
  const t = new OwlWing(owlShapeOf(tail.params), 1, 1, ts);
  const rowWidth = (r: number): number => Math.hypot(...[0, 1, 2].map((i) => t.positions[r * ts.cols * 3 + i]! - t.positions[(r * ts.cols + ts.cols - 1) * 3 + i]!));
  const rowRidge = (r: number): number => {
    const mid = (ts.cols - 1) / 2;
    return Math.hypot(...[0, 1, 2].map((i) => t.positions[(r * ts.cols + mid) * 3 + i]! - (t.positions[r * ts.cols * 3 + i]! + t.positions[(r * ts.cols + ts.cols - 1) * 3 + i]!) / 2));
  };
  const widths = Array.from({ length: ts.rows }, (_, r) => rowWidth(r));
  const tipRatio = widths[Math.round(0.88 * (ts.rows - 1))]! / Math.max(...widths);
  console.log(`# tail wedge tip width / widest ${tipRatio.toFixed(3)}, ridge at 30% ${(rowRidge(Math.round(0.3 * (ts.rows - 1))) / sIn).toFixed(3)} units`);
  assert.ok(tipRatio <= 0.45, `tapers: ${tipRatio}`);
  assert.ok(widths.indexOf(Math.max(...widths)) <= ts.rows * 0.5, 'widest in the first half');
  assert.ok(rowRidge(Math.round(0.3 * (ts.rows - 1))) / sIn >= 0.02, 'a ridge down the middle, not a flat plate');
});
