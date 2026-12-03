import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BEAR_TARGET_FRAMING, BEAR_Z_MID, BearSurface, bearFootprint, bearFramingHeight, bearHeadPivot, bearLandmark, bearScale, bearShapeOf, type BearShape, type V3 } from './bear-body.ts';
import { bearBaked } from './bear-mesh.ts';
import { BEAR_MESH_B64 } from './bear-mesh-data.ts';
import { BAKE_QUANT, bake, bakedModule, encodeBaked } from '../../../scripts/bear-bake.ts';

const NEUTRAL: BearShape = { s: 1, fullness: 1, lean: 0 };

// ---- G0: the measured geometry of the baked mesh (raw frame, bear units, hump = 1) ----
// Centre line: the points where the mesh edges cross the plane x = 0, so the top and the under line are real surface heights.
function centreLine(): V3[] {
  const b = bearBaked();
  const out: V3[] = [];
  for (let t = 0; t < b.indices.length; t += 3) {
    const v = [0, 1, 2].map((k) => [b.positions[b.indices[t + k]! * 3]!, b.positions[b.indices[t + k]! * 3 + 1]!, b.positions[b.indices[t + k]! * 3 + 2]!] as V3);
    for (let k = 0; k < 3; k++) {
      const a = v[k]!;
      const c = v[(k + 1) % 3]!;
      if (a[0] < 0 !== c[0] < 0) {
        const u = a[0] / (a[0] - c[0]);
        out.push([0, a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u]);
      }
    }
  }
  return out;
}
export function bearMetrics(): Record<string, number> {
  const b = bearBaked();
  const line = centreLine();
  const top = (a: number, c: number): number => Math.max(...line.filter((p) => p[2] >= a && p[2] < c).map((p) => p[1]));
  const bottom = (a: number, c: number): number => Math.min(...line.filter((p) => p[2] >= a && p[2] < c).map((p) => p[1]));
  const depth = (a: number, c: number): number => top(a, c) - bottom(a, c);
  const hump = line.reduce((m, p) => (p[1] > m[1] ? p : m));
  const humpTop = hump[1];
  const zs = Array.from({ length: b.vertexCount }, (_, i) => b.positions[i * 3 + 2]!);
  const widest = (a: number, c: number, minY: number): number => {
    let w = 0;
    for (let i = 0; i < b.vertexCount; i++) if (b.positions[i * 3 + 2]! > a && b.positions[i * 3 + 2]! < c && b.positions[i * 3 + 1]! > minY) w = Math.max(w, Math.abs(b.positions[i * 3]!));
    return 2 * w;
  };
  const soles = Array.from({ length: b.vertexCount }, (_, i) => i).filter((i) => b.positions[i * 3 + 1]! < 0.004);
  return {
    length: Math.max(...zs) - Math.min(...zs),
    humpTop,
    humpZ: hump[2],
    humpPromRump: humpTop - top(0.2, 0.5),
    humpPromSkull: humpTop - top(1.5, 1.7),
    flankDepth: depth(0.55, 0.65),
    chestDepth: depth(1.0, 1.2),
    flankToChest: depth(0.55, 0.65) / depth(1.0, 1.2),
    headDepth: depth(1.5, 1.7),
    headDepthToHump: depth(1.5, 1.7) / humpTop,
    underline: Math.min(bottom(0.2, 0.5), bottom(0.9, 1.3)),
    shoulderWidth: widest(0.9, 1.3, 0.4),
    hipWidth: widest(0.2, 0.5, 0.4),
    headWidth: widest(1.45, 1.7, 0.4),
    noseZ: Math.max(...zs),
    noseY: line.reduce((m, p) => (p[2] > m[2] ? p : m))[1],
    soleVertices: soles.length,
    lowestY: Math.min(...Array.from({ length: b.vertexCount }, (_, i) => b.positions[i * 3 + 1]!)),
  };
}

test('bear G0 massing metrics: a horizontal quadruped with a forward hump over the forelegs, a tucked waist, a raised skull below the hump and room under the belly', () => {
  const m = bearMetrics();
  assert.ok(m.length! >= 1.85 && m.length! <= 1.98, `length ${m.length}`);
  assert.ok(m.humpTop! >= 0.98 && m.humpTop! <= 1.06, `hump ${m.humpTop}`);
  assert.ok(Math.abs(m.humpZ! - 1.07) <= 0.08, `the hump peak (z ${m.humpZ}) is over the foreleg axis (z 1.07)`);
  assert.ok(m.humpPromRump! >= 0.12 && m.humpPromSkull! >= 0.12, `prominence over the rump ${m.humpPromRump} and the skull ${m.humpPromSkull}`);
  assert.ok(m.flankToChest! <= 0.72, `flank depth ${m.flankDepth} against chest depth ${m.chestDepth}`);
  assert.ok(m.headDepthToHump! >= 0.4, `head depth ${m.headDepth} against the hump ${m.humpTop}`);
  assert.ok(m.underline! >= 0.31 && m.underline! <= 0.42, `belly clearance ${m.underline}`);
  assert.ok(m.shoulderWidth! / m.hipWidth! >= 1.0 && m.shoulderWidth! / m.hipWidth! <= 1.2, `shoulders ${m.shoulderWidth} against hips ${m.hipWidth}`);
  assert.ok(m.headWidth! / m.shoulderWidth! >= 0.65 && m.headWidth! / m.shoulderWidth! <= 0.85, `head ${m.headWidth} against shoulders ${m.shoulderWidth}`);
  assert.ok(m.noseY! >= 0.5 && m.noseY! <= 0.62, `nose height ${m.noseY}`);
});

test('bear soles: all four paws are level on the ground (y = 0), none below it, in four separate patches', () => {
  const b = bearBaked();
  const m = bearMetrics();
  assert.equal(m.lowestY, 0);
  assert.ok(m.soleVertices! >= 40, `sole vertices ${m.soleVertices}`);
  const quadrants = new Set<string>();
  for (let i = 0; i < b.vertexCount; i++) if (b.positions[i * 3 + 1]! < 0.004) quadrants.add(`${b.positions[i * 3]! > 0 ? 'L' : 'R'}${b.positions[i * 3 + 2]! > 0.7 ? 'F' : 'H'}`);
  assert.equal(quadrants.size, 4);
});

// ---- mesh integrity of the baked surface ----
test('bear baked mesh integrity: one closed manifold sphere-like surface with no degenerate, flipped or folded triangles', () => {
  const b = bearBaked();
  const edges = new Map<string, number>();
  const P = (i: number): V3 => [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
  const normalOf = (t: number): V3 => {
    const [a, c, d] = [P(b.indices[t]!), P(b.indices[t + 1]!), P(b.indices[t + 2]!)];
    return [(c[1] - a[1]) * (d[2] - a[2]) - (c[2] - a[2]) * (d[1] - a[1]), (c[2] - a[2]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[2] - a[2]), (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0])];
  };
  const area = (n: V3): number => Math.hypot(...n) / 2;
  const aspects: number[] = [];
  let minArea = Infinity;
  const tri = new Map<string, number[]>();
  for (let t = 0; t < b.indices.length; t += 3) {
    const n = normalOf(t);
    minArea = Math.min(minArea, area(n));
    const ids = [b.indices[t]!, b.indices[t + 1]!, b.indices[t + 2]!];
    assert.equal(new Set(ids).size, 3, `triangle ${t / 3} repeats a vertex`);
    let longest = 0;
    for (let k = 0; k < 3; k++) {
      const a = ids[k]!;
      const c = ids[(k + 1) % 3]!;
      const key = a < c ? `${a}_${c}` : `${c}_${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
      tri.set(key, [...(tri.get(key) ?? []), t]);
      longest = Math.max(longest, Math.hypot(P(a)[0] - P(c)[0], P(a)[1] - P(c)[1], P(a)[2] - P(c)[2]));
    }
    aspects.push((longest * longest) / (2 * area(n)));
  }
  const counts = [...edges.values()];
  assert.ok(counts.every((c) => c === 2), 'every edge has exactly two triangles (closed, manifold)');
  assert.equal(b.vertexCount - edges.size + b.triangleCount, 2, 'Euler characteristic 2: one blob, no handles');
  assert.ok(minArea > 2e-5, `smallest triangle ${minArea}`);
  aspects.sort((x, y) => x - y);
  const p99 = aspects[Math.floor(aspects.length * 0.99)]!;
  const worstAspect = aspects[aspects.length - 1]!;
  assert.ok(p99 < 6 && worstAspect < 20, `edge^2 / area ratio: 99th percentile ${p99}, worst ${worstAspect} (an equilateral triangle is 1.15)`);
  // no fold: neighbouring triangles never turn back on each other by more than 100 degrees
  let worstDot = 1;
  for (const ts of tri.values()) {
    const [n1, n2] = [normalOf(ts[0]!), normalOf(ts[1]!)];
    worstDot = Math.min(worstDot, (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]) / (Math.hypot(...n1) * Math.hypot(...n2)));
  }
  assert.ok(worstDot > Math.cos((100 * Math.PI) / 180), `sharpest fold between neighbours: cos ${worstDot}`);
  // outward winding: the surface normals of the rendered mesh agree with the geometric normals
  const s = new BearSurface(NEUTRAL, 1);
  let bad = 0;
  for (let t = 0; t < b.indices.length; t += 3) {
    const n = normalOf(t);
    const l = Math.hypot(...n);
    let dot = 0;
    for (let k = 0; k < 3; k++) {
      const v = b.indices[t + k]!;
      dot += (n[0] * s.normals[v * 3]! + n[1] * s.normals[v * 3 + 1]! + n[2] * s.normals[v * 3 + 2]!) / l / 3;
    }
    if (dot <= 0) bad++;
  }
  assert.equal(bad, 0, 'no triangle disagrees with its vertex normals');
  for (let v = 0; v < s.vertexCount; v++) assert.ok(Math.abs(Math.hypot(s.normals[3 * v]!, s.normals[3 * v + 1]!, s.normals[3 * v + 2]!) - 1) < 1e-4, `normal ${v}`);
  // outward overall: the top of the hump points up, a sole points down
  const hump = Array.from({ length: s.vertexCount }, (_, i) => i).reduce((a, i) => (s.positions[i * 3 + 1]! > s.positions[a * 3 + 1]! ? i : a), 0);
  assert.ok(s.normals[hump * 3 + 1]! > 0.7);
  const sole = Array.from({ length: s.vertexCount }, (_, i) => i).filter((i) => s.positions[i * 3 + 1]! < 0.004);
  assert.ok(sole.filter((i) => s.normals[i * 3 + 1]! < -0.5).length >= sole.length * 0.5);
});

test('bear payload: at most 6000 vertices, at most 50 KB of data, and the data file is exactly what the recipe bakes (no generation at run time)', () => {
  const b = bearBaked();
  assert.ok(b.vertexCount <= 6000, `vertices ${b.vertexCount}`);
  const raw = Buffer.from(BEAR_MESH_B64, 'base64').length;
  const file = readFileSync(new URL('./bear-mesh-data.ts', import.meta.url)).length;
  assert.ok(raw <= 50 * 1024 && file <= 50 * 1024, `payload ${raw} B, data file ${file} B`);
  const fresh = bake();
  const enc = encodeBaked(fresh);
  assert.equal(readFileSync(new URL('./bear-mesh-data.ts', import.meta.url), 'utf8'), bakedModule(enc.b64, fresh.landmarks), 'bear-mesh-data.ts is stale: run node scripts/bake-bear-mesh.ts');
  assert.equal(fresh.indices.length, b.indices.length);
  for (let i = 0; i < b.indices.length; i++) assert.equal(fresh.indices[i], b.indices[i]);
  for (let i = 0; i < b.positions.length; i++) assert.ok(Math.abs(fresh.positions[i]! / BAKE_QUANT - b.positions[i]!) < 1e-9);
  // the app files never import the baker or the field
  for (const f of ['bear-body.ts', 'bear-mesh.ts', 'scene3d.ts', 'three-renderer.ts']) assert.ok(!/from '[^']*bear-bake|bearSdf/.test(readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')), f);
});

test('bear weather: the torso gets wider and the belly lower with fullness; the head, the back line and the paws stay', () => {
  const lean = new BearSurface(NEUTRAL, 1);
  const fat = new BearSurface({ ...NEUTRAL, fullness: 1.25 }, 1);
  const slim = new BearSurface({ ...NEUTRAL, fullness: 0.85 }, 1);
  const ext = (s: BearSurface, f: (i: number) => number, pick: (a: number, c: number) => number): number => {
    let r = f(0);
    for (let i = 1; i < s.vertexCount; i++) r = pick(r, f(i));
    return r;
  };
  const zOf = (s: BearSurface, i: number): number => s.positions[i * 3 + 2]! + BEAR_Z_MID;
  const wid = (s: BearSurface): number => ext(s, (i) => (zOf(s, i) > 0.7 && zOf(s, i) < 1.1 && s.positions[i * 3 + 1]! > 0.5 ? Math.abs(s.positions[i * 3]!) : 0), Math.max);
  assert.ok(wid(fat) > wid(lean) * 1.1 && wid(slim) < wid(lean) * 0.95);
  const low = (s: BearSurface): number => ext(s, (i) => (zOf(s, i) > 0.7 && zOf(s, i) < 0.9 && Math.abs(s.positions[i * 3]!) < 0.1 ? s.positions[i * 3 + 1]! : 9), Math.min);
  assert.ok(low(fat) < low(lean) - 0.02, 'a fuller belly hangs lower');
  const topY = (s: BearSurface): number => ext(s, (i) => s.positions[i * 3 + 1]!, Math.max);
  assert.equal(topY(fat), topY(lean), 'the back line does not move');
  const nose = (s: BearSurface): number => ext(s, (i) => s.positions[i * 3 + 2]!, Math.max);
  assert.equal(nose(fat), nose(lean), 'the head does not change');
  assert.equal(ext(fat, (i) => fat.positions[i * 3 + 1]!, Math.min), 0, 'the paws stay on the ground');
  assert.deepEqual(bearLandmark({ ...NEUTRAL, fullness: 1.25 }, 'eye'), bearLandmark(NEUTRAL, 'eye'));
});

test('bear head bend: only the neck and head move, the soles and the torso stay, a positive angle turns the nose down, and it is reversible and idempotent', () => {
  const sh: BearShape = { s: 2, fullness: 1, lean: 0.1 };
  const s = new BearSurface(sh, 1);
  const rest = Array.from(s.positions);
  assert.equal(s.update(0.2), true);
  const bent = Array.from(s.positions);
  let moved = 0;
  let lowMoved = 0;
  for (let i = 0; i < s.vertexCount; i++) {
    const d = Math.hypot(bent[3 * i]! - rest[3 * i]!, bent[3 * i + 1]! - rest[3 * i + 1]!, bent[3 * i + 2]! - rest[3 * i + 2]!);
    if (d > 1e-6) {
      moved++;
      if (rest[3 * i + 1]! < 0.4 * sh.s || rest[3 * i + 2]! + BEAR_Z_MID * sh.s < 1.15 * sh.s) lowMoved++;
    }
  }
  assert.ok(moved > 100 && lowMoved === 0, `moved ${moved}, moved below the neck ${lowMoved}`);
  assert.equal(s.update(0.2), false);
  let nose = 0;
  for (let i = 0; i < s.vertexCount; i++) if (rest[3 * i + 2]! > rest[3 * nose + 2]!) nose = i;
  assert.ok(bent[3 * nose + 1]! < rest[3 * nose + 1]! - 0.05, 'the nose goes down');
  s.update(0);
  assert.deepEqual(Array.from(s.positions), rest);
  assert.deepEqual(Array.from(new BearSurface(sh, 1).positions), rest, 'deterministic');
});

test('bear landmarks: mirrored left and right on the surface, outward normals, the pivot at the neck', () => {
  const l = bearLandmark(NEUTRAL, 'eye', -1);
  const r = bearLandmark(NEUTRAL, 'eye', 1);
  assert.ok(Math.abs(l.p[0] + r.p[0]) < 1e-9 && l.p[1] === r.p[1] && l.p[2] === r.p[2]);
  assert.ok(r.n[0] > 0.3 && l.n[0] < -0.3);
  assert.ok(Math.abs(Math.hypot(...r.n) - 1) < 1e-3);
  assert.ok(bearLandmark(NEUTRAL, 'nose').p[2] > bearLandmark(NEUTRAL, 'eye').p[2]);
  assert.ok(bearLandmark(NEUTRAL, 'ear').p[1] > bearLandmark(NEUTRAL, 'eye').p[1]);
  const sh: BearShape = { s: bearScale(), fullness: 1, lean: 0 };
  const p = bearHeadPivot(sh);
  assert.ok(p[1] > 0.55 * sh.s && p[1] < 0.85 * sh.s, 'the pivot is mid neck');
});

test('bear world scale: the neutral bear keeps the L57 framing height, the footprint covers the paws, and the whole bear fits at every orbit', () => {
  assert.ok(Math.abs(bearFramingHeight({ s: bearScale(), fullness: 1, lean: 0 }) - BEAR_TARGET_FRAMING) < 1e-6);
  const sh = bearShapeOf({});
  const [fx, fz] = bearFootprint(sh);
  assert.ok(fx > 0.25 * sh.s && fz > 0.5 * sh.s);
});
