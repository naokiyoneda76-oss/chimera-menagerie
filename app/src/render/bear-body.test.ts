import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BEAR_BROW, BEAR_EYE, BEAR_EYE_WIDE, BEAR_EYE_CENTRE, BEAR_EYE_DEPTH, BEAR_WIDTH_RESPONSE, bearWidthFullness, BEAR_EYE_AXIS, BEAR_EYE_LAYERS, BEAR_GAZE, bearBrow, BEAR_HEIGHT_WORLD, BEAR_LEAN_RESPONSE, BearSurface, bearBendWeight, bearEyeFrame, bearLandmark, bearRest, bearScale, bearShapeOf, bearSmile, bearTopWorld, type BearShape, type V3 } from './bear-body.ts';
import { bearBaked, bearLandmarksRaw } from './bear-mesh.ts';
import { BEAR_MESH_B64 } from './bear-mesh-data.ts';
import { BAKE_QUANT, EYE_AXIS, bake, bakedModule, encodeBaked, eyeAxis } from '../../../scripts/bear-bake.ts';

const NEUTRAL: BearShape = { s: 1, fullness: 1, lean: 0, squash: [1, 1, 1], lid: 0, eyeWy: 1, irisUp: 0 };

// ---- G0: measured proportions of the baked mesh against the reference drawing (u = the height of the bear; the drawing's values are read off the picture,
// good to about +-0.03) ----
export function bearMetrics(): Record<string, number> {
  const b = bearBaked();
  const ids = Array.from({ length: b.vertexCount }, (_, i) => i);
  const P = (i: number): V3 => [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
  const span = (sel: number[], a: number): [number, number] => [Math.min(...sel.map((i) => P(i)[a]!)), Math.max(...sel.map((i) => P(i)[a]!))];
  const W = 2 * Math.max(...ids.map((i) => Math.abs(P(i)[0]!)));
  const H = Math.max(...ids.map((i) => P(i)[1]!));
  const ear = ids.filter((i) => b.ear[i]! > 0.5 && P(i)[0]! > 0);
  const eyeP = bearLandmark(NEUTRAL, 'eye').p;
  // the muzzle: the light patch away from the eyes (the same light tone also draws a thin rim round each eye)
  const muzzle = ids.filter((i) => b.muzzle[i]! > 0.5 && Math.hypot(Math.abs(P(i)[0]!) - eyeP[0], P(i)[1]! - eyeP[1], P(i)[2]! - eyeP[2]) > 0.09);
  const sole = ids.filter((i) => P(i)[1]! < 0.004);
  const solesL = sole.filter((i) => P(i)[0]! > 0);
  const centreTop = Math.max(...ids.filter((i) => Math.abs(P(i)[0]!) < 0.03).map((i) => P(i)[1]!));
  const arm = ids.filter((i) => P(i)[1]! > 0.3 && P(i)[1]! < 0.55 && Math.abs(P(i)[0]!) > 0.1 && P(i)[2]! > 0.25);
  const bellyFront = Math.max(...ids.filter((i) => Math.abs(P(i)[1]! - 0.45) < 0.02 && Math.abs(P(i)[0]!) < 0.05).map((i) => P(i)[2]!));
  const eye = bearLandmark(NEUTRAL, 'eye');
  const nose = bearLandmark(NEUTRAL, 'nose');
  const cx = ear.reduce((a, i) => a + P(i)[0]!, 0) / ear.length;
  const cy = ear.reduce((a, i) => a + P(i)[1]!, 0) / ear.length;
  const [mx0, mx1] = span(muzzle, 0);
  const [my0, my1] = span(muzzle, 1);
  return {
    height: H,
    widthToHeight: W / H,
    earCentreX: cx / W,
    earCentreY: cy / H,
    earAboveHead: H - centreTop,
    muzzleWidth: (mx1 - mx0) / W,
    muzzleHeight: (my1 - my0) / H,
    muzzleCentreY: (my0 + my1) / 2 / H,
    eyeSpacing: (2 * eye.p[0]) / W,
    eyeHeight: eye.p[1] / H,
    noseHeight: nose.p[1] / H,
    soleWidthPerFoot: (span(solesL, 0)[1] - span(solesL, 0)[0]) / W,
    soleVertices: sole.length,
    lowestY: Math.min(...ids.map((i) => P(i)[1]!)),
    armAheadOfBelly: Math.max(...arm.map((i) => P(i)[2]!)) - bellyFront,
    armCount: arm.length,
  };
}

test('bear G0 form: one round plush body, ears at the sides of the crown, a short round muzzle, eyes and nose at the drawing\'s positions, short feet, arms bent forward', () => {
  const m = bearMetrics();
  assert.ok(Math.abs(m.widthToHeight! - 0.8) <= 0.05, `width / height ${m.widthToHeight}`);
  assert.ok(Math.abs(m.earCentreX! - 0.27) <= 0.05 && Math.abs(m.earCentreY! - 0.9) <= 0.05, `ear centre ${m.earCentreX}, ${m.earCentreY}`);
  assert.ok(m.earAboveHead! >= 0.04 && m.earAboveHead! <= 0.09, `the ears stand ${m.earAboveHead} above the head top`);
  // the mouth area: 10 to 15% wider than 747e045's 0.36 of the width (the comparison with the reference), into the cheeks
  assert.ok(Math.abs(m.muzzleWidth! - 0.405) <= 0.02 && Math.abs(m.muzzleHeight! - 0.22) <= 0.05 && Math.abs(m.muzzleCentreY! - 0.64) <= 0.05, `muzzle ${m.muzzleWidth} x ${m.muzzleHeight} at ${m.muzzleCentreY}`);
  assert.ok(Math.abs(m.eyeSpacing! - 0.28) <= 0.03 && Math.abs(m.eyeHeight! - 0.74) <= 0.03, `eyes ${m.eyeSpacing} apart at ${m.eyeHeight}`);
  assert.ok(Math.abs(m.noseHeight! - 0.69) <= 0.05, `nose ${m.noseHeight}`);
  // the hands rest on the front of the belly (bent forward onto it, not beyond it: the arms stay inside the body's front and inside the stage)
  assert.ok(m.armAheadOfBelly! > -0.01 && m.armAheadOfBelly! < 0.03 && m.armCount! > 60, `the arms reach ${m.armAheadOfBelly} ahead of the belly`);
  assert.ok(m.soleWidthPerFoot! >= 0.12 && m.soleWidthPerFoot! <= 0.3, `foot width ${m.soleWidthPerFoot}`);
});

test('bear soles: both feet are level on the ground (y = 0), none of the surface is below it, in two separate patches', () => {
  const b = bearBaked();
  const m = bearMetrics();
  assert.equal(m.lowestY, 0);
  assert.ok(m.soleVertices! >= 30, `sole vertices ${m.soleVertices}`);
  const sides = new Set<number>();
  for (let i = 0; i < b.vertexCount; i++) if (b.positions[i * 3 + 1]! < 0.004) sides.add(Math.sign(b.positions[i * 3]!));
  assert.deepEqual([...sides].sort(), [-1, 1]);
});

// ---- mesh integrity of the baked surface ----
test('bear baked mesh integrity: one closed manifold sphere-like surface with no degenerate, flipped or folded triangles', () => {
  const b = bearBaked();
  const edges = new Map<string, number[]>();
  const P = (i: number): V3 => [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
  const normalOf = (t: number): V3 => {
    const [a, c, d] = [P(b.indices[t]!), P(b.indices[t + 1]!), P(b.indices[t + 2]!)];
    return [(c[1] - a[1]) * (d[2] - a[2]) - (c[2] - a[2]) * (d[1] - a[1]), (c[2] - a[2]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[2] - a[2]), (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0])];
  };
  const aspects: number[] = [];
  let minArea = Infinity;
  for (let t = 0; t < b.indices.length; t += 3) {
    const n = normalOf(t);
    const area = Math.hypot(...n) / 2;
    minArea = Math.min(minArea, area);
    const ids = [b.indices[t]!, b.indices[t + 1]!, b.indices[t + 2]!];
    assert.equal(new Set(ids).size, 3, `triangle ${t / 3} repeats a vertex`);
    let longest = 0;
    for (let k = 0; k < 3; k++) {
      const [a, c] = [ids[k]!, ids[(k + 1) % 3]!];
      const key = a < c ? `${a}_${c}` : `${c}_${a}`;
      edges.set(key, [...(edges.get(key) ?? []), t]);
      longest = Math.max(longest, Math.hypot(P(a)[0] - P(c)[0], P(a)[1] - P(c)[1], P(a)[2] - P(c)[2]));
    }
    aspects.push((longest * longest) / (2 * area));
  }
  assert.ok([...edges.values()].every((v) => v.length === 2), 'every edge has exactly two triangles (closed, manifold)');
  assert.equal(b.vertexCount - edges.size + b.triangleCount, 2, 'Euler characteristic 2: one blob, no handles, no loose parts');
  assert.ok(minArea > 5e-6, `smallest triangle ${minArea}`);
  aspects.sort((x, y) => x - y);
  const p99 = aspects[Math.floor(aspects.length * 0.99)]!;
  assert.ok(p99 < 6 && aspects[aspects.length - 1]! < 25, `edge^2 / area: 99th percentile ${p99}, worst ${aspects[aspects.length - 1]} (an equilateral triangle is 1.15)`);
  let worstDot = 1;
  for (const ts of edges.values()) {
    const [n1, n2] = [normalOf(ts[0]!), normalOf(ts[1]!)];
    worstDot = Math.min(worstDot, (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]) / (Math.hypot(...n1) * Math.hypot(...n2)));
  }
  assert.ok(worstDot > Math.cos((100 * Math.PI) / 180), `sharpest fold between neighbours: cos ${worstDot}`);
  // the baked smooth normals agree with the winding: outward everywhere
  let bad = 0;
  for (let t = 0; t < b.indices.length; t += 3) {
    const n = normalOf(t);
    const l = Math.hypot(...n);
    let dot = 0;
    for (let k = 0; k < 3; k++) {
      const v = b.indices[t + k]!;
      dot += (n[0] * b.normals[v * 3]! + n[1] * b.normals[v * 3 + 1]! + n[2] * b.normals[v * 3 + 2]!) / l / 3;
    }
    if (dot <= 0) bad++;
  }
  assert.equal(bad, 0, 'no triangle disagrees with its vertex normals');
  for (let v = 0; v < b.vertexCount; v++) assert.ok(Math.abs(Math.hypot(b.normals[3 * v]!, b.normals[3 * v + 1]!, b.normals[3 * v + 2]!) - 1) < 0.02, `normal ${v}`);
  for (const w of [b.ear, b.inner, b.muzzle]) assert.ok(w.every((x) => x >= 0 && x <= 1));
});

test('bear payload: at most 6000 vertices, a payload of at most 50 KB (the data file at most 70 KB), and the data file is exactly what the recipe bakes', () => {
  const b = bearBaked();
  assert.ok(b.vertexCount <= 6000, `vertices ${b.vertexCount}`);
  const raw = Buffer.from(BEAR_MESH_B64, 'base64').length;
  const file = readFileSync(new URL('./bear-mesh-data.ts', import.meta.url)).length;
  assert.ok(raw <= 50 * 1024 && file <= 70 * 1024, `payload ${raw} B, data file ${file} B`);
  const fresh = bake();
  const enc = encodeBaked(fresh);
  assert.equal(readFileSync(new URL('./bear-mesh-data.ts', import.meta.url), 'utf8'), bakedModule(enc.b64, fresh.landmarks), 'bear-mesh-data.ts is stale: run node scripts/bake-bear-mesh.ts');
  assert.equal(fresh.indices.length, b.indices.length);
  for (let i = 0; i < b.indices.length; i++) assert.equal(fresh.indices[i], b.indices[i]);
  for (let i = 0; i < b.positions.length; i++) assert.ok(Math.abs(fresh.positions[i]! / BAKE_QUANT - b.positions[i]!) < 1e-9);
  // the app files never import the baker or the field: nothing is extracted or generated at run time
  for (const f of ['bear-body.ts', 'bear-mesh.ts', 'bear-motion.ts', 'scene3d.ts', 'three-renderer.ts']) assert.ok(!/from '[^']*bear-bake|bearSdf|surface nets/i.test(readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')), f);
});

// ---- the Wilted bend and the weather ----
test('bear bend: root-fixed. The feet never move, the surface never goes below the ground (-6 to +10 degrees), the angle grows smoothly with height, the head turns rigidly', () => {
  assert.equal(bearBendWeight(0), 0);
  assert.equal(bearBendWeight(0.1), 0);
  assert.equal(bearBendWeight(0.5), 1);
  assert.equal(bearBendWeight(0.9), 1);
  let prev = 0;
  for (let y = 0; y <= 1; y += 0.01) {
    const w = bearBendWeight(y);
    assert.ok(w >= prev - 1e-12 && w - prev < 0.06, `smooth at ${y}`);
    prev = w;
  }
  const sh: BearShape = { s: 2.9, fullness: 1.1, lean: 0.1, squash: [1.02, 0.95, 1.02], lid: 0.35, eyeWy: 0.7, irisUp: 0.087 };
  const s = new BearSurface(sh, [1, 1, 1]);
  const rest = Array.from(s.positions);
  for (const deg of [-6, -3, 3, 6, 10]) {
    s.update((deg * Math.PI) / 180);
    let lowest = Infinity;
    let feetMoved = 0;
    let movedDown = 0;
    for (let i = 0; i < s.vertexCount; i++) {
      lowest = Math.min(lowest, s.positions[i * 3 + 1]!);
      if (rest[i * 3 + 1]! <= 0.1 * sh.s * 0.95 + 1e-9) feetMoved += Math.hypot(s.positions[i * 3]! - rest[i * 3]!, s.positions[i * 3 + 1]! - rest[i * 3 + 1]!, s.positions[i * 3 + 2]! - rest[i * 3 + 2]!);
      if (s.positions[i * 3 + 1]! < rest[i * 3 + 1]! - 0.3 * sh.s) movedDown++;
    }
    assert.ok(lowest >= -1e-6, `${deg} degrees: lowest vertex ${lowest}`);
    assert.ok(feetMoved < 1e-6, `${deg} degrees: the feet moved ${feetMoved}`);
    assert.equal(movedDown, 0);
  }
  // from the full-weight height up the surface is a rigid turn of the rest surface about the ground origin by the angle
  const th = (10 * Math.PI) / 180;
  s.update(th);
  const q = (arr: number[] | Float32Array, i: number): V3 => [arr[i * 3]!, arr[i * 3 + 1]!, arr[i * 3 + 2]!];
  let worst = 0;
  for (let i = 0; i < s.vertexCount; i++) {
    const r = q(rest, i);
    if (r[1] < 0.55 * sh.s * 0.95) continue;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    const e: V3 = [r[0], r[1] * c - r[2] * sn, r[1] * sn + r[2] * c];
    const a = q(s.positions, i);
    worst = Math.max(worst, Math.hypot(a[0] - e[0], a[1] - e[1], a[2] - e[2]));
  }
  assert.ok(worst < 1e-5, `the head turns rigidly: worst deviation ${worst}`);
  s.update(0);
  assert.deepEqual(Array.from(s.positions), rest, 'reversible');
  assert.equal(s.update(0), false, 'idempotent');
  assert.deepEqual(Array.from(new BearSurface(sh, [1, 1, 1]).positions), rest, 'deterministic');
});

test('bear weather: a fuller belly is wider and deeper; the head, the ears, the face and the feet keep their size; the lean moves the body, not the feet', () => {
  const lean = new BearSurface(NEUTRAL, 1);
  const fat = new BearSurface({ ...NEUTRAL, fullness: 1.25 }, 1);
  const slim = new BearSurface({ ...NEUTRAL, fullness: 0.85 }, 1);
  const ext = (s: BearSurface, f: (i: number) => number, pick: (a: number, c: number) => number): number => {
    let r = f(0);
    for (let i = 1; i < s.vertexCount; i++) r = pick(r, f(i));
    return r;
  };
  const wid = (s: BearSurface): number => ext(s, (i) => (s.positions[i * 3 + 1]! > 0.3 && s.positions[i * 3 + 1]! < 0.5 ? Math.abs(s.positions[i * 3]!) : 0), Math.max);
  assert.ok(wid(fat) > wid(lean) * 1.08 && wid(slim) < wid(lean) * 0.96);
  const front = (s: BearSurface): number => ext(s, (i) => (s.positions[i * 3 + 1]! > 0.25 && s.positions[i * 3 + 1]! < 0.5 ? s.positions[i * 3 + 2]! : -9), Math.max);
  assert.ok(front(fat) > front(lean) + 0.01, 'a fuller belly is deeper');
  const same = (g: (s: BearSurface) => number): void => assert.equal(g(fat), g(lean));
  same((s) => ext(s, (i) => s.positions[i * 3 + 1]!, Math.max)); // the ear tops
  same((s) => ext(s, (i) => (s.positions[i * 3 + 1]! > 0.8 ? Math.abs(s.positions[i * 3]!) : 0), Math.max)); // the ears and the crown
  same((s) => ext(s, (i) => (s.positions[i * 3 + 1]! < 0.004 ? Math.abs(s.positions[i * 3]!) : 0), Math.max)); // the soles
  assert.deepEqual(bearLandmark({ ...NEUTRAL, fullness: 1.25 }, 'eye'), bearLandmark(NEUTRAL, 'eye'));
  const tilted = new BearSurface({ ...NEUTRAL, lean: 0.2 }, 1);
  const k = Math.tan(0.2 * BEAR_LEAN_RESPONSE);
  let feet = 0;
  let head = 0;
  for (let i = 0; i < tilted.vertexCount; i++) {
    const d = tilted.positions[i * 3]! - lean.positions[i * 3]!;
    if (lean.positions[i * 3 + 1]! < 0.004) feet = Math.max(feet, Math.abs(d));
    if (Math.abs(lean.positions[i * 3 + 1]! - 0.9) < 0.02) head = Math.max(head, Math.abs(d + k * lean.positions[i * 3 + 1]!));
  }
  assert.ok(feet < 1e-9, 'the feet do not move with the lean');
  assert.ok(head < 0.02, 'the head is shifted by the lean');
});

test('bear landmarks: eyes mirror each other on the surface, the nose is on the muzzle, the smile runs across it; the squash and the lean move them with the surface', () => {
  const l = bearLandmark(NEUTRAL, 'eye', -1);
  const r = bearLandmark(NEUTRAL, 'eye', 1);
  assert.ok(Math.abs(l.p[0] + r.p[0]) < 1e-9 && l.p[1] === r.p[1] && l.p[2] === r.p[2]);
  assert.ok(r.n[0] > 0.2 && l.n[0] < -0.2 && Math.abs(Math.hypot(...r.n) - 1) < 2e-3);
  assert.ok(bearLandmark(NEUTRAL, 'nose').p[2] > bearLandmark(NEUTRAL, 'eye').p[2]);
  const smile = bearSmile(NEUTRAL);
  assert.equal(smile.length, 9);
  assert.ok(smile[0]![1] > smile[4]![1] && smile[8]![1] > smile[4]![1] && smile[4]![1] < bearLandmark(NEUTRAL, 'nose').p[1]);
  const sq: BearShape = { ...NEUTRAL, squash: [1.02, 0.95, 1.02] };
  assert.ok(Math.abs(bearLandmark(sq, 'eye').p[1] - bearLandmark(NEUTRAL, 'eye').p[1] * 0.95) < 1e-12);
  const rs = bearRest(sq, [0.1, 0, 0.2]);
  assert.ok(Math.abs(rs[0] - 0.102) < 1e-12 && rs[1] === 0 && Math.abs(rs[2] - 0.204) < 1e-12);
});

test('bear world scale: the neutral bear keeps the L57 framing height; the ear twitch moves only ear vertices and not the root', () => {
  const sh = bearShapeOf({});
  assert.ok(Math.abs(bearTopWorld(sh) - BEAR_HEIGHT_WORLD) < 1e-9 && Math.abs(bearScale() * 1 - sh.s) < 1e-12);
  const s = new BearSurface(sh, [1, 1, 1]);
  const base = Array.from(s.positions);
  s.twitch(1, [0.05, 0.02, 0.05]);
  let moved = 0;
  let nonEar = 0;
  let maxMove = 0;
  for (let i = 0; i < s.vertexCount; i++) {
    const d = Math.hypot(s.positions[i * 3]! - base[i * 3]!, s.positions[i * 3 + 1]! - base[i * 3 + 1]!, s.positions[i * 3 + 2]! - base[i * 3 + 2]!);
    if (d > 1e-9) {
      moved++;
      if (s.earW[i]! <= 0) nonEar++;
      maxMove = Math.max(maxMove, d);
    }
  }
  assert.ok(moved > 20 && nonEar === 0 && maxMove <= Math.hypot(0.05, 0.02, 0.05) * sh.s + 1e-6, `moved ${moved}`);
  s.twitch(1, [0, 0, 0]);
  assert.deepEqual(Array.from(s.positions), base);
});

// ---- the lid: a fold of the face ----
// Ray cast against the surface (Moller-Trumbore): the distance to the first triangle hit, or Infinity.
function rayHit(s: BearSurface, o: V3, d: V3): number {
  let best = Infinity;
  const [kx, ky, kz] = [1, 1, 1];
  const P = (i: number): V3 => [s.positions[i * 3]! * kx, s.positions[i * 3 + 1]! * ky, s.positions[i * 3 + 2]! * kz];
  for (let t = 0; t < s.triangleCount; t++) {
    const [a, b2, c] = [P(s.indices[t * 3]!), P(s.indices[t * 3 + 1]!), P(s.indices[t * 3 + 2]!)];
    const e1: V3 = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]];
    const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const pv: V3 = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2];
    if (Math.abs(det) < 1e-12) continue;
    const tv: V3 = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
    const u = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) / det;
    if (u < 0 || u > 1) continue;
    const qv: V3 = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
    const v = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const dist = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det;
    if (dist > 0 && dist < best) best = dist;
  }
  return best;
}
// Which rows of the eyeball (top down, along its centre line) the surface covers: the eyeball front is sampled at every height, and a point is covered when
// the surface passes in front of it (by 0.01 eye radii or more).
function lidRows(shape: BearShape, closure: number): boolean[] {
  const s = new BearSurface({ ...shape, lid: closure }, 1);
  s.update(0);
  const fr = bearEyeFrame(shape, 1);
  const R = BEAR_EYE.r;
  const hb = R * shape.eyeWy;
  const centre: V3 = [fr.p[0] + fr.n[0] * BEAR_EYE_CENTRE * R, fr.p[1] + fr.n[1] * BEAR_EYE_CENTRE * R, fr.p[2] + fr.n[2] * BEAR_EYE_CENTRE * R];
  const covered: boolean[] = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const b2 = hb - (2 * hb * i) / N; // from the top of the ball down
    const depth = BEAR_EYE_DEPTH * R * Math.sqrt(Math.max(0, 1 - (b2 / hb) ** 2));
    const front: V3 = [centre[0] + fr.up[0] * b2 + fr.n[0] * depth, centre[1] + fr.up[1] * b2 + fr.n[1] * depth, centre[2] + fr.up[2] * b2 + fr.n[2] * depth];
    const h = 0.2;
    const o: V3 = [front[0] + fr.n[0] * h, front[1] + fr.n[1] * h, front[2] + fr.n[2] * h];
    const t = rayHit(s, o, [-fr.n[0], -fr.n[1], -fr.n[2]]);
    covered.push(h - t > 0.01 * R); // the surface at (h - t) along the normal is in front of the ball point
  }
  return covered;
}
function lidCoverage(shape: BearShape, closure: number): { share: number; open: boolean } {
  const covered = lidRows(shape, closure);
  const rest = lidRows(shape, 0);
  const N = covered.length - 1;
  let n = 0;
  while (n < covered.length && covered[n]) n++; // contiguous from the top
  // below the lid edge the eye must stay as open as it is with no lid at all (the lower rim of the bowl covers the ball's very bottom edge in both)
  const below = covered.slice(n).some((x, i) => x && !rest[n + i]);
  return { share: Math.max(0, n - 0.5) / N * (n === 0 ? 0 : 1), open: !below };
}

test('bear lid is a fold of the surface: it covers 35% of the eyeball when Wilted, nothing when open, all when shut, from the top down, and it leaves nothing open below its edge', () => {
  const wilted: BearShape = { ...NEUTRAL, s: 1, lid: 0.35, eyeWy: 0.7, irisUp: 0.087 };
  const fresh: BearShape = { ...NEUTRAL, lid: 0, eyeWy: 1, irisUp: 0 };
  const w = lidCoverage(wilted, 0.35);
  assert.ok(Math.abs(w.share - 0.35) <= 0.07 && w.open, `Wilted closure measured ${w.share}`);
  // a Fresh eye is open: the bowl's rim (concentric with the eye) only reaches over the ball's very edge, the same at the top and at the bottom (at most 2 of
  // the 40 rows, 5%), and nothing else covers it
  const rest = lidRows(fresh, 0);
  const top = rest.indexOf(false);
  const bottom = [...rest].reverse().indexOf(false);
  assert.ok(top <= 2 && top === bottom, `a Fresh eye is open: the rim covers ${top} rows at the top and ${bottom} at the bottom`);
  assert.ok(rest.slice(top, rest.length - bottom).every((x) => !x), 'nothing covers the open eye between its rims');
  for (const c of [0.15, 0.5, 0.75]) {
    const m = lidCoverage(fresh, c);
    assert.ok(Math.abs(m.share - c) <= 0.08 && m.open, `closure ${c} measured ${m.share}`);
  }
  assert.ok(lidCoverage(fresh, 1).share >= 0.93, 'a blink ends fully shut');
});

test('bear lid fold is local, bounded and reversible: only the eye regions move, by at most the bowl depth and the lift, and opening restores the rest surface exactly', () => {
  const sh: BearShape = { ...NEUTRAL, s: 2.9, lid: 0, eyeWy: 0.7 };
  const s = new BearSurface(sh, [1, 1, 1]);
  const rest = Array.from(s.positions);
  const restN = Array.from(s.normals);
  assert.equal(s.setLids(0.35), true);
  assert.equal(s.setLids(0.35), false);
  const fr = [bearEyeFrame(sh, -1), bearEyeFrame(sh, 1)];
  let moved = 0;
  let maxMove = 0;
  for (let i = 0; i < s.vertexCount; i++) {
    const d = Math.hypot(s.positions[i * 3]! - rest[i * 3]!, s.positions[i * 3 + 1]! - rest[i * 3 + 1]!, s.positions[i * 3 + 2]! - rest[i * 3 + 2]!) / sh.s;
    if (d > 1e-9) {
      moved++;
      maxMove = Math.max(maxMove, d);
      const near = fr.some((f) => Math.hypot(rest[i * 3]! / sh.s - f.p[0], rest[i * 3 + 1]! / sh.s - f.p[1], rest[i * 3 + 2]! / sh.s - f.p[2]) < 2.6 * BEAR_EYE.r);
      assert.ok(near, `vertex ${i} moved away from the eyes`);
    }
  }
  assert.ok(moved > 30 && moved < 400, `moved ${moved}`);
  assert.ok(maxMove <= 0.048, `largest displacement ${maxMove}`); // the bowl is 0.024 deep, the highlight stands 0.011 in front of the skin, the lift is 0.005, plus the clearance around the parts
  // the shading follows: the normals of the moved vertices are unit and stay within 60 degrees of the baked ones (a fold, not a spike)
  for (let i = 0; i < s.vertexCount; i++) {
    const l = Math.hypot(s.normals[i * 3]!, s.normals[i * 3 + 1]!, s.normals[i * 3 + 2]!);
    assert.ok(Math.abs(l - 1) < 1e-6);
    assert.ok(s.normals[i * 3]! * restN[i * 3]! + s.normals[i * 3 + 1]! * restN[i * 3 + 1]! + s.normals[i * 3 + 2]! * restN[i * 3 + 2]! > Math.cos((60 * Math.PI) / 180), `normal ${i}`);
  }
  s.setLids(0);
  assert.deepEqual(Array.from(s.positions), rest);
  // the bend and the lid compose: the lid moves with the head
  s.setLids(0.35);
  s.update(0.15);
  const bentLid = Array.from(s.positions);
  const t = new BearSurface({ ...sh, lid: 0.35 }, [1, 1, 1]);
  t.update(0.15);
  assert.deepEqual(Array.from(t.positions), bentLid);
});

test('bear face shapes are smooth: the surface normals of the muzzle, the nose area and the inner ear change gently from one vertex to the next', () => {
  const b = bearBaked();
  const N = (i: number): V3 => [b.normals[i * 3]!, b.normals[i * 3 + 1]!, b.normals[i * 3 + 2]!];
  const P = (i: number): V3 => [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
  const regions: [string, V3, number, number][] = [['muzzle and nose', [0, 0.62, 0.36], 0.12, 40], ['inner ear', [0.19, 0.88, 0.03], 0.07, 45], ['hand', [0.14, 0.42, 0.3], 0.09, 45]];
  const seen = new Set<string>();
  for (const [name, c, r, limit] of regions) {
    let worst = 0;
    let count = 0;
    for (let t = 0; t < b.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const [a, d] = [b.indices[t + k]!, b.indices[t + (k + 1) % 3]!];
        const key = `${name}${Math.min(a, d)}_${Math.max(a, d)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const mid: V3 = [(P(a)[0] + P(d)[0]) / 2, (P(a)[1] + P(d)[1]) / 2, (P(a)[2] + P(d)[2]) / 2];
        const mirrored: V3 = [Math.abs(mid[0]), mid[1], mid[2]];
        if (Math.hypot(mirrored[0] - c[0], mirrored[1] - c[1], mirrored[2] - c[2]) > r) continue;
        const dot = N(a)[0] * N(d)[0] + N(a)[1] * N(d)[1] + N(a)[2] * N(d)[2];
        worst = Math.max(worst, (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI);
        count++;
      }
    }
    assert.ok(count > 40, `${name}: ${count} edges`);
    assert.ok(worst <= limit, `${name}: the normals turn by ${worst.toFixed(1)} degrees across one edge (limit ${limit})`);
  }
});

test('bear arms are short and stay inside the body outline seen from the front, bent in toward the middle', () => {
  const b = bearBaked();
  let handX = 0;
  let bodyX = 0;
  for (let i = 0; i < b.vertexCount; i++) {
    const [x, y, z] = [Math.abs(b.positions[i * 3]!), b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
    if (y > 0.3 && y < 0.6) bodyX = Math.max(bodyX, x);
    if (y > 0.3 && y < 0.5 && z > 0.3) handX = Math.max(handX, x);
  }
  assert.ok(handX < 0.85 * bodyX, `the hands reach x = ${handX} of the body's ${bodyX}`);
});

// The front depth (largest z) of the baked surface at (x, y), in u; -Infinity where the ray from the front misses it.
function frontZ(x: number, y: number): number {
  const b = bearBaked();
  const P = (i: number): V3 => [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
  let best = -Infinity;
  for (let t = 0; t < b.indices.length; t += 3) {
    const [A, B, C] = [P(b.indices[t]!), P(b.indices[t + 1]!), P(b.indices[t + 2]!)];
    const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / d;
    const l2 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < 0 || l2 < 0 || l3 < 0) continue;
    best = Math.max(best, l1 * A[2] + l2 * B[2] + l3 * C[2]);
  }
  return best;
}

test('bear eyes: each bowl is cut along its eyeball\'s own axis (concentric rim), the two eyes are mirrored and look nearly straight ahead', () => {
  assert.deepEqual({ ...BEAR_EYE_AXIS }, { ...EYE_AXIS }, 'the app and the baker use one facing rule');
  const raw = bearLandmarksRaw.eye.n;
  const baked = eyeAxis([raw[0], raw[1], raw[2]]);
  const unit: BearShape = { ...NEUTRAL, s: 1 };
  const [l, r] = [bearEyeFrame(unit, -1), bearEyeFrame(unit, 1)];
  const angle = (u: V3, v: V3): number => (Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])) * 180) / Math.PI;
  assert.ok(angle(r.n, baked) < 0.5, `the bowl axis is ${angle(r.n, baked).toFixed(2)} degrees off the eye's axis`);
  const D = 180 / Math.PI;
  assert.ok(Math.abs(l.yaw + r.yaw) < 1e-9 && Math.abs(l.pitch - r.pitch) < 1e-9, 'mirrored');
  assert.ok(r.yaw * D > 5 && r.yaw * D < 11, `each eye turns ${(r.yaw * D).toFixed(1)} degrees outward`);
  assert.ok(Math.abs(r.pitch * D) < 5, `each eye looks ${(-r.pitch * D).toFixed(1)} degrees up`);
});

test('bear paws and feet read as parts: the paw stands off the belly beside it with a crease, the feet have wide flat soles', () => {
  // across the hand's height (0.41, the reference's hand centre): from the belly's middle out to the hand the surface dips (the crease) and rises to the hand
  const xs = Array.from({ length: 31 }, (_, i) => i * 0.01);
  const z = xs.map((x) => frontZ(x, 0.41));
  const peak = z.reduce((a, v, i) => (v > z[a]! ? i : a), 0);
  const valley = Math.min(...z.slice(0, peak));
  assert.ok(xs[peak]! > 0.1 && xs[peak]! < 0.18, `the paw is at x = ${xs[peak]}`);
  assert.ok(z[peak]! - valley >= 0.015, `the paw stands ${(z[peak]! - valley).toFixed(3)} off the belly beside it`);
  assert.ok(z[peak]! - frontZ(0, 0.41) < 0.03, 'and only a little ahead of the belly front');
  // the soles: each a wide, long flat patch
  const b = bearBaked();
  const sx: number[] = [];
  const sz: number[] = [];
  for (let i = 0; i < b.vertexCount; i++) if (b.positions[i * 3 + 1] === 0 && b.positions[i * 3]! > 0) {
    sx.push(b.positions[i * 3]!);
    sz.push(b.positions[i * 3 + 2]!);
  }
  const [w, d] = [Math.max(...sx) - Math.min(...sx), Math.max(...sz) - Math.min(...sz)];
  assert.ok(w >= 0.15 && d >= 0.22, `a sole is ${w.toFixed(3)} wide and ${d.toFixed(3)} long`);
});

test('bear eyes and brows: a small white crescent on the outer side of each eye only (the eyes look in), an iris apart from its pupil, short brows laid along the forehead with thin round ends, sunk into the skin', () => {
  // the eye in its own frame, seen from the front (eye radii): the ball is the unit disc, the iris a disc moved toward the nose
  const iris = BEAR_EYE_LAYERS.find((l) => l[0] === 'eye-iris')!;
  const pupil = BEAR_EYE_LAYERS.find((l) => l[0] === 'eye-pupil')!;
  const [ri, g] = [iris[1], BEAR_GAZE];
  const outer = BEAR_EYE_WIDE * (1 - (ri - g)); // the white on the outer side, from the iris edge to the ball edge (across, in eye radii)
  const inner = BEAR_EYE_WIDE * (1 - (ri + g)); // and on the nose side
  // R14: only a thin white edge shows (the dark eye fills its bowl), still a crescent on the outer side only
  assert.ok(outer >= 0.06 && outer <= 0.15, `the white crescent on the outer side is ${outer.toFixed(3)} eye radii wide`);
  assert.ok(inner <= 0.03, `on the nose side only ${inner.toFixed(3)} eye radii of white show`);
  assert.ok(pupil[1] / ri > 0.55 && pupil[1] / ri < 0.75, 'the pupil sits inside the iris with a ring of iris round it');
  // the white stays inside the bowl: the ball's front is behind the iris's, and only just in front of the skin level (no white standing out of the face)
  const ball = BEAR_EYE_LAYERS.find((l) => l[0] === 'eye')!;
  assert.ok(ball[3] + ball[2] <= 0.06 && ball[3] + ball[2] < iris[3] + iris[2], 'the ball front is at most 0.06 eye radii in front of the skin level');
  // no light rim is painted on the skin round the eye any more (the muzzle patch keeps away from the eyes)
  const b = bearBaked();
  const P = (i: number): V3 => [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
  const eye = bearLandmark(NEUTRAL, 'eye').p;
  for (let i = 0; i < b.vertexCount; i++) {
    const d = Math.hypot(Math.abs(P(i)[0]) - eye[0], P(i)[1] - eye[1], P(i)[2] - eye[2]);
    if (d < 0.055 && P(i)[1] > eye[1] - 0.02) assert.ok(b.muzzle[i]! < 0.25, `a light patch at the eye (${d.toFixed(3)} from it)`);
  }
  // the brows: short arcs above and a little outside each eye, laid along the forehead: every point on the skin, the tube's axis sunk under it, the ends thin
  for (const side of [-1, 1]) {
    const br = bearBrow(NEUTRAL, side);
    const len = br.slice(1).reduce((a, q, i) => a + Math.hypot(q.p[0] - br[i]!.p[0], q.p[1] - br[i]!.p[1], q.p[2] - br[i]!.p[2]), 0);
    assert.ok(len > 0.06 && len < 0.11, `a brow is ${len.toFixed(3)} long`);
    const mid = br[Math.floor(br.length / 2)]!;
    assert.ok(mid.p[1] > eye[1] + 0.07 && mid.p[1] < eye[1] + 0.12 && Math.abs(mid.p[0]) > eye[0], 'above the eye and a little outside it');
    assert.ok(mid.p[1] > br[0]!.p[1] && mid.p[1] > br[br.length - 1]!.p[1], 'an arc: its middle is higher than its ends');
    for (const q of br) assert.ok(q.n[2] > 0.3, 'on the front of the head');
  }
  assert.ok(BEAR_BROW.sink >= 0.3 && BEAR_BROW.sink <= 0.6, 'the tube axis is under the skin: a shallow ridge, not a piece laid on top');
  const ends = [BEAR_BROW.profile[0]![1], BEAR_BROW.profile[BEAR_BROW.profile.length - 1]![1]];
  assert.ok(ends.every((k) => k <= 0.4) && BEAR_BROW.radius < 0.012, 'thin, with thin round ends');
});

test('bear front outline follows the reference (bear.jpeg, widths over the full height from the ear tips to the soles): an upright egg, its weight in the lower belly', () => {
  const b = bearBaked();
  const P = (i: number): V3 => [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
  const H = Math.max(...Array.from({ length: b.vertexCount }, (_, i) => P(i)[1]));
  // the width of the front outline at a height: where the triangle edges cross that height
  const widthAt = (y: number): number => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let t = 0; t < b.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const [a, c] = [P(b.indices[t + k]!), P(b.indices[t + (k + 1) % 3]!)];
        if ((a[1] - y) * (c[1] - y) > 0 || a[1] === c[1]) continue;
        const x = a[0] + ((c[0] - a[0]) * (y - a[1])) / (c[1] - a[1]);
        [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
      }
    }
    return (hi - lo) / H;
  };
  // the reference's widths (read from the image, about +-0.02)
  const reference: [number, number][] = [[0.15, 0.7], [0.25, 0.78], [0.36, 0.817], [0.45, 0.8], [0.56, 0.76], [0.65, 0.72], [0.73, 0.66], [0.815, 0.567]];
  // within 0.035; at 0.15 within 0.075: there the body rounds off above the short feet a little higher than the reference's (the feet stay visible below it)
  for (const [f, w] of reference) {
    const tol = f < 0.2 ? 0.075 : 0.035;
    assert.ok(Math.abs(widthAt(f * H) - w) <= tol, `at ${f} of the height the outline is ${widthAt(f * H).toFixed(3)} wide (reference ${w})`);
  }
  let [best, at] = [0, 0];
  for (let f = 0.1; f < 0.9; f += 0.01) if (widthAt(f * H) > best) [best, at] = [widthAt(f * H), f];
  assert.ok(at >= 0.3 && at <= 0.42, `the widest point is at ${at.toFixed(2)} of the height`);
});

test('bear fuller belly (the weather): a wider egg, not a flare under a narrow chest; the face and the soles stay as they are', () => {
  const widthAt = (s: BearSurface, y: number): number => {
    const W = s.world();
    let [lo, hi] = [Infinity, -Infinity];
    for (let t = 0; t < s.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const [a, c] = [W[s.indices[t + k]!]!, W[s.indices[t + (k + 1) % 3]!]!];
        if ((a[1] - y) * (c[1] - y) > 0 || a[1] === c[1]) continue;
        const x = a[0] + ((c[0] - a[0]) * (y - a[1])) / (c[1] - a[1]);
        [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
      }
    }
    return hi - lo;
  };
  const base = new BearSurface(NEUTRAL, 1);
  const full = new BearSurface({ ...NEUTRAL, fullness: 1.26 }, 1); // the hunched posture's width to height
  const gain = (y: number): number => widthAt(full, y) / widthAt(base, y) - 1;
  // the widening is shared by the chest: at half the height at least 70% of the belly's
  assert.ok(gain(0.5) >= 0.7 * gain(0.36), `the chest widens by ${gain(0.5).toFixed(3)}, the belly by ${gain(0.36).toFixed(3)}`);
  // the width takes the bear's share of the widening (owner-approved, R9): clearly rounder than neutral, about 60% of the full widening
  const expect = 0.26 * BEAR_WIDTH_RESPONSE;
  assert.ok(Math.abs(gain(0.36) - expect) <= 0.15 * expect && gain(0.36) > 0.1, `the belly widens by ${gain(0.36).toFixed(3)} (expected ${expect.toFixed(3)})`);
  // the face does not grow forward or wider, and the soles stay
  assert.deepEqual(bearLandmark({ ...NEUTRAL, fullness: 1.26 }, 'nose'), bearLandmark(NEUTRAL, 'nose'));
  assert.ok(Math.abs(gain(0.73)) < 1e-9, 'the height of the eyes is untouched');
});

test('bear width response (R9): neutral is exactly the baked shape, a cold fuller belly widens by the bear\'s share and deepens in full, a narrower posture keeps its full narrowing', () => {
  // neutral: a fullness of 1 is the baked surface itself, point for point
  const b = bearBaked();
  const n = new BearSurface(NEUTRAL, 1);
  for (let i = 0; i < b.positions.length; i++) assert.ok(Math.abs(n.positions[i]! - b.positions[i]!) < 1e-6, `vertex coordinate ${i}`);
  assert.equal(bearWidthFullness(1), 1);
  // the share: non-zero, not the full widening, continuous in the fullness
  assert.ok(BEAR_WIDTH_RESPONSE > 0.4 && BEAR_WIDTH_RESPONSE < 0.75);
  for (const f of [1.05, 1.15, 1.26]) assert.ok(Math.abs(bearWidthFullness(f) - (1 + (f - 1) * BEAR_WIDTH_RESPONSE)) < 1e-12);
  assert.ok(Math.abs(bearWidthFullness(1 + 1e-9) - 1) < 1e-8, 'no step at neutral');
  for (const f of [0.85, 0.91]) assert.equal(bearWidthFullness(f), f);
  // the depth keeps the full response: the belly front of the cold bear is as deep as before R9
  const full = new BearSurface({ ...NEUTRAL, fullness: 1.26 }, 1);
  const frontOf = (s: BearSurface): number => {
    let z = -9;
    for (let i = 0; i < s.vertexCount; i++) if (s.positions[i * 3 + 1]! > 0.3 && s.positions[i * 3 + 1]! < 0.42 && Math.abs(s.positions[i * 3]!) < 0.03) z = Math.max(z, s.positions[i * 3 + 2]!);
    return z;
  };
  assert.ok(frontOf(full) / frontOf(n) > 1.2, `the cold belly is ${(frontOf(full) / frontOf(n)).toFixed(3)} times as deep`);
});
