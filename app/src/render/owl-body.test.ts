import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, headShade, lightPartTone, wiltColor, OWL_IRIS_COLOR, WILT_DROOP_DEG, WILT_LID_CLOSE, type ScenePart } from './scene3d.ts';
import {
  OWL_NEUTRAL_HEIGHT, OWL_SCALE, OWL_TESSELLATION, OWL_TUFT_TIP_TOP, OWL_YB, OwlDecal, OwlSpine, OwlSurface, owlBodyRange, owlDecalSpecOf, owlEggField, owlHalf,
  owlMapY, owlNeutralHalf, owlShapeOf, owlSpineFacts, owlTuft, type OwlShape,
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

test('owl matched scale: #84 tuft tip top 3.02 maps to the old framing height 3.1616; neutral weather is the #84 body, scaled', () => {
  const t = owlTuft(0);
  near(t.points[t.points.length - 1]![1] + t.radius[t.radius.length - 1]!, OWL_TUFT_TIP_TOP, 1e-12);
  near(OWL_SCALE * OWL_TUFT_TIP_TOP, OWL_NEUTRAL_HEIGHT, 1e-12);
  const s = buildScene(neutralOwl(), 'fresh');
  assert.equal(s.framing.height, 3.1616);
  const sp = new OwlSpine(owlShapeOf({}));
  for (const i of [0, 40, 130, 256, 380, 500]) {
    const [x, z] = owlNeutralHalf(sp.uy[i]!);
    near(sp.rx[i]!, OWL_SCALE * x, 1e-12);
    near(sp.rz[i]!, OWL_SCALE * z, 1e-12);
    near(sp.wy[i]!, OWL_SCALE * sp.uy[i]!, 1e-12);
  }
});

test('owl is one continuous surface: no neck, no separate head, face discs and ear tufts present', () => {
  const s = buildScene(owl(), 'fresh');
  const names = s.parts.map((p) => p.name);
  for (const gone of ['head', 'neck', 'chest-feather-0']) assert.ok(!names.includes(gone), gone);
  assert.equal(part(s.parts, 'body').kind, 'surface');
  assert.equal(s.parts.filter((p) => p.kind === 'surface').length, 1);
  for (const n of ['facial-disc-left', 'facial-disc-right', 'facial-disc-bridge', 'ear-tuft-left-0', 'ear-tuft-right-1', 'beak']) assert.ok(names.includes(n), n);
});

test('owl colours are app-derived only (palettes, wilt rule, the owl iris constant); none of the #84 demo colours', () => {
  const m = owl();
  const f = buildScene(m, 'fresh').parts;
  const w = buildScene(m, 'stale').parts;
  assert.equal(part(f, 'body').color, m.palettes.body.primary);
  assert.equal(part(f, 'facial-disc-left').color, lightPartTone(m.palettes.head.primary));
  assert.equal(part(f, 'ear-tuft-left-0').color, headShade(m.palettes.head.primary));
  assert.equal(part(f, 'ear-tuft-left-1').color, m.palettes.head.primary);
  assert.equal(part(f, 'eye-iris-left').color, OWL_IRIS_COLOR);
  for (const n of ['body', 'facial-disc-left', 'ear-tuft-left-0', 'eye-iris-left', 'beak']) assert.equal(part(w, n).color, wiltColor(part(f, n).color), n);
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
  for (let i = 0; i + 1 < b.n; i++) near(Math.hypot(b.cx[i + 1]! - b.cx[i]!, b.cy[i + 1]! - b.cy[i]!, b.cz[i + 1]! - b.cz[i]!), b.wy[i + 1]! - b.wy[i]!, 1e-12);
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
  for (let i = 0; i + 1 < sp.n; i++) near(Math.hypot(sp.cx[i + 1]! - sp.cx[i]!, sp.cy[i + 1]! - sp.cy[i]!, sp.cz[i + 1]! - sp.cz[i]!), sp.wy[i + 1]! - sp.wy[i]!, 1e-12);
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
    const lowEdge = lid.params.cy! - lid.params.ry!;
    const halfH = eyeW.params.ry!;
    near((eyeW.params.cy! + halfH - lowEdge) / (2 * halfH), WILT_LID_CLOSE.owl, 1e-9, 'lid closure');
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

function fieldDistance(x: number, y: number, z: number): number {
  const e = 1e-4;
  const g = Math.hypot(owlEggField(x + e, y, z) - owlEggField(x - e, y, z), owlEggField(x, y + e, z) - owlEggField(x, y - e, z), owlEggField(x, y, z + e) - owlEggField(x, y, z - e)) / (2 * e) || 1;
  return Math.abs(owlEggField(x, y, z)) / g;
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

test('owl tessellation: 24 rings x 30 sides = 662 vertices, 1320 triangles; rest error to the #84 field within 0.3% of the height; a coarse mesh fails', () => {
  assert.deepEqual(OWL_TESSELLATION, { rings: 24, sides: 30 });
  const r = restError(OWL_TESSELLATION.rings, OWL_TESSELLATION.sides);
  assert.equal(r.vertices, 662);
  assert.equal(r.triangles, 1320);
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
  assert.ok(src.includes('const tubular = profile !== undefined ? 48 : 24;') && src.includes('const radial = 14;') && src.includes('new SphereGeometry(p.radius ?? 1, 32, 24)'));
  assert.ok(src.includes('const living = isOwl ? new Group() : group;'));
  assert.ok(src.includes('if (part.name === \'body\' && !isOwl)'), 'the generic body breathing is not used for the owl');
});

test('owl description is pure: JSON round trip, deterministic, no time or speed in it', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const a = buildScene(owl(), h);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
    assert.deepEqual(buildScene(owl(), h), a);
    assert.ok(!/speed|amplitude|time/i.test(JSON.stringify(a.parts.map((p) => Object.keys(p.params)))));
  }
});
