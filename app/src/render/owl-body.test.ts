import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, owlBeakShade, headShade, lightPartTone, wiltColor, OWL_IRIS_COLOR, WILT_DROOP_DEG, WILT_LID_CLOSE, type ScenePart } from './scene3d.ts';
import {
  OWL_BEAK_84, OWL_TORSO, OWL_WING_MASS, OWL_NEUTRAL_HEIGHT, OWL_SCALE, OWL_EYE_84, OWL_TESSELLATION, OWL_TUFT_TIP_TOP, OWL_YB, OwlDecal, OwlFoot, OwlPlume, OwlSpine, OwlSurface, OwlWing,
  owlBodyRange, owlChestZ, owlDecalCentre, owlDecalSpecOf, owlFaceHeight, owlFootSpecOf, owlHalf, owlLoftSpecOf, owlMapY, owlNeutralHalf, owlSection, owlShapeOf, owlSpineFacts, owlTorsoRx,
  owlTuft, owlWingMass, type OwlShape,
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

test('owl torso: the neutral profile passes through its control points, stays inside their range (no overshoot), and spans the crown height 2.64', () => {
  const Y = OWL_TORSO.y;
  for (let i = 0; i < Y.length; i++) {
    near(owlTorsoRx(Y[i]!), OWL_TORSO.rx[i]!, 1e-12, `rx at ${Y[i]}`);
    const [x] = owlNeutralHalf(Y[i]!);
    near(x, OWL_TORSO.rx[i]!, 2e-4, `table at ${Y[i]}`); // the table interpolates rx squared between its own samples
  }
  for (let i = 0; i + 1 < Y.length; i++) {
    const lo = Math.min(OWL_TORSO.rx[i]!, OWL_TORSO.rx[i + 1]!) - 1e-9;
    const hi = Math.max(OWL_TORSO.rx[i]!, OWL_TORSO.rx[i + 1]!) + 1e-9;
    for (let k = 1; k < 10; k++) {
      const v = owlTorsoRx(Y[i]! + ((Y[i + 1]! - Y[i]!) * k) / 10);
      assert.ok(v >= lo && v <= hi, `no overshoot between ${Y[i]} and ${Y[i + 1]}: ${v}`);
    }
  }
  const [lo, hi] = owlBodyRange();
  near(lo, 0.02, 1e-9);
  near(hi, 2.64, 1e-9);
  assert.ok(Math.max(...OWL_TORSO.rx.slice(Y.findIndex((v) => v >= 1.65))) / Math.max(...OWL_TORSO.rx) <= 0.75, 'the head is at most 0.75 of the chest');
});

test('owl matched scale: the old tuft tip reference 3.02 maps to the framing height 3.1616 (kept); neutral weather is the torso profile, scaled', () => {
  const t = owlTuft(0);
  assert.ok(t.points[t.points.length - 1]![1] + t.radius[t.radius.length - 1]! < OWL_TUFT_TIP_TOP - 0.15, 'the polished tuft is shorter than the #84 tuft');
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

test('owl is one continuous surface: no neck, no separate head, no face plane; one tuft per side, a beak, a tail and one foot volume per side', () => {
  const s = buildScene(owl(), 'fresh');
  const names = s.parts.map((p) => p.name);
  for (const gone of ['head', 'neck', 'chest-feather-0']) assert.ok(!names.includes(gone), gone);
  assert.equal(part(s.parts, 'body').kind, 'surface');
  assert.equal(s.parts.filter((p) => p.kind === 'surface').length, 1);
  for (const n of ['ear-tuft-left-0', 'ear-tuft-right-0', 'beak', 'tail', 'foot-left', 'foot-right']) assert.ok(names.includes(n), n);
  for (const gone of ['face', 'facial-disc-left', 'ear-tuft-left-1', 'wing-left-0']) assert.ok(!names.includes(gone), gone);
});

test('owl colours are app-derived only (palettes, wilt rule, the owl iris constant); none of the #84 demo colours', () => {
  const m = owl();
  const f = buildScene(m, 'fresh').parts;
  const w = buildScene(m, 'stale').parts;
  assert.equal(part(f, 'body').color, m.palettes.body.primary);
  assert.notEqual(part(f, 'body').edgeColor, m.palettes.body.primary, 'the wing masses carry a second tone, derived from the body and appendage colours');
  assert.ok(lightPartTone(m.palettes.head.primary) !== undefined);
  assert.notEqual(part(f, 'ear-tuft-left-0').color, headShade(m.palettes.head.primary), 'the plumes blend the head tone into the surface colour');
  assert.equal(part(f, 'eye-iris-left').color, OWL_IRIS_COLOR);
  for (const n of ['body', 'eye-iris-left', 'beak', 'tail', 'foot-left']) assert.equal(part(w, n).color, wiltColor(part(f, n).color), n);
  assert.equal(part(w, 'body').edgeColor, wiltColor(part(f, 'body').edgeColor!), 'the wing tone follows the wilt rule');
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

// Radial deviation of a point from the analytic section (ellipse x lobes x sockets) at its own height, for the neutral shape at scale 1.
function radialError(x: number, y: number, z: number): number {
  const dz = owlChestZ(y);
  const rx = owlNeutralHalf(y)[0];
  const rz = owlNeutralHalf(y)[1];
  const psi = Math.atan2(z - dz, x);
  const sec = owlSection(y, psi, rx, rz);
  const R = sec.scale / Math.sqrt((Math.cos(psi) / rx) ** 2 + (Math.sin(psi) / rz) ** 2);
  return Math.abs(Math.hypot(x, z - dz) - R);
}
const restError = (rings: number, sides: number): { max: number; vertices: number; triangles: number } => {
  const s = new OwlSurface(NEUTRAL, 1, { rings, sides });
  const P = s.positions;
  let max = 0;
  const chk = (x: number, y: number, z: number): void => {
    if (y < 0.12 || y > 2.55) return; // the poles are points; the radial measure is meaningless there
    max = Math.max(max, radialError(x, y, z));
  };
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [s.indices[t]! * 3, s.indices[t + 1]! * 3, s.indices[t + 2]! * 3];
    chk((P[a]! + P[b]! + P[c]!) / 3, (P[a + 1]! + P[b + 1]! + P[c + 1]!) / 3, (P[a + 2]! + P[b + 2]! + P[c + 2]!) / 3);
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) chk((P[u]! + P[v]!) / 2, (P[u + 1]! + P[v + 1]!) / 2, (P[u + 2]! + P[v + 2]!) / 2);
  }
  for (let v = 0; v < s.vertexCount; v++) chk(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!);
  return { max: max / OWL_TUFT_TIP_TOP, vertices: s.vertexCount, triangles: s.triangleCount };
};

test('owl tessellation: 48 rings x 48 sides = 2210 vertices, 4416 triangles; rest error to the analytic sections (wing masses, thighs, sockets) within 0.3% of the height; a coarse mesh fails', () => {
  assert.deepEqual(OWL_TESSELLATION, { rings: 48, sides: 48 });
  const r = restError(OWL_TESSELLATION.rings, OWL_TESSELLATION.sides);
  assert.equal(r.vertices, 2210);
  assert.equal(r.triangles, 4416);
  console.log(`# tessellation rest error ${(r.max * 100).toFixed(3)}% of the height`);
  assert.ok(r.max <= 0.003, `max error ${(r.max * 100).toFixed(3)}% of the height`);
  assert.ok(restError(16, 20).max > 0.003, 'a coarse mesh misses the budget');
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
    const dense = new OwlSurface(sh, 1, { rings: 200, sides: 240 });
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
