import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BEAR_HEIGHT_WORLD, BEAR_LEAN_RESPONSE, BearSurface, bearBendWeight, bearLandmark, bearRest, bearScale, bearShapeOf, bearSmile, bearTopWorld, type BearShape, type V3 } from './bear-body.ts';
import { bearBaked } from './bear-mesh.ts';
import { BEAR_MESH_B64 } from './bear-mesh-data.ts';
import { BAKE_QUANT, bake, bakedModule, encodeBaked } from '../../../scripts/bear-bake.ts';

const NEUTRAL: BearShape = { s: 1, fullness: 1, lean: 0, squash: [1, 1, 1] };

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
  const muzzle = ids.filter((i) => b.muzzle[i]! > 0.5);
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
  assert.ok(Math.abs(m.muzzleWidth! - 0.33) <= 0.05 && Math.abs(m.muzzleHeight! - 0.22) <= 0.05 && Math.abs(m.muzzleCentreY! - 0.64) <= 0.05, `muzzle ${m.muzzleWidth} x ${m.muzzleHeight} at ${m.muzzleCentreY}`);
  assert.ok(Math.abs(m.eyeSpacing! - 0.28) <= 0.03 && Math.abs(m.eyeHeight! - 0.74) <= 0.03, `eyes ${m.eyeSpacing} apart at ${m.eyeHeight}`);
  assert.ok(Math.abs(m.noseHeight! - 0.69) <= 0.05, `nose ${m.noseHeight}`);
  assert.ok(m.armAheadOfBelly! > 0.05 && m.armCount! > 60, `the arms reach ${m.armAheadOfBelly} ahead of the belly`);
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
  const sh: BearShape = { s: 2.9, fullness: 1.1, lean: 0.1, squash: [1.02, 0.95, 1.02] };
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
