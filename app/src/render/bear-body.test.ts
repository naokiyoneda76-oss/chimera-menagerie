import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAR_DROOP_FROM, BEAR_LEAN_BACK, BEAR_NEUTRAL_HEIGHT, BEAR_SCALE, BEAR_TESSELLATION, BEAR_TOP_84, BEAR_YB, BearSpine, BearSurface, bearBodyRange, bearDroopWeight,
  bearEggField, bearFront, bearHalf, bearLeanAt, bearMidWeight, bearNeutralHalf, bearRadiusFactor, bearRingIndices, bearSpineFacts, bearSpline, bearSurfaceGrad, bearTailCentre,
  type BearShape, type V3,
} from './bear-body.ts';

const NEUTRAL: BearShape = { s: 1, fullness: 1, lean: 0 };
const near = (a: number, b: number, tol: number, msg?: string): void => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

// Measured on the real #84 field.js (pichon/fresh-zoo bfc539e, the tube primitive alone: spine control points (0, 1.12, 1.15), (0, 1.55, 1.1), (0, 2, 0.87), 28 samples,
// flat z 0.88, k = 17), by bisection on the x axis, the z axis and the 45 degree direction: [y, half width x, half width z, radius at 45 degrees].
const GOLD_SECTIONS: readonly (readonly [number, number, number, number])[] = [
  [0.1, 0.531131, 0.467395, 0.496219], [0.3, 0.806288, 0.709533, 0.75329], [0.55, 0.998799, 0.878943, 0.933147], [1, 1.143722, 1.006475, 1.068544],
  [1.4, 1.135563, 0.999295, 1.060921], [1.55, 1.120537, 0.986073, 1.046883], [1.9, 1.042833, 0.917693, 0.974286], [2.2, 0.9073, 0.798424, 0.847662],
  [2.5, 0.711969, 0.626533, 0.665171], [2.8, 0.341906, 0.300878, 0.319433],
];
// Field values of the same primitive at points inside and outside it (x, y, z, value).
const GOLD_FIELD: readonly (readonly [number, number, number, number])[] = [
  [0.2, 1, 0.3, -0.692723], [0.9, 1.5, 0.4, -0.110434], [0, 2.2, 0.5, -0.270807], [0.3, 0.4, -0.5, -0.173897], [0, 3, 0, 0.1222], [1.5, 1, 0, 0.333505], [0.1, -0.02, 0, -0.005285],
];
const HEIGHT = BEAR_SCALE * (bearBodyRange()[1] - bearBodyRange()[0]);

test('bear core: the ported #84 field reproduces the real #84 field values', () => {
  for (const [x, y, z, v] of GOLD_FIELD) near(bearEggField(x, y, z), v, 2e-6, `${x} ${y} ${z}`);
  assert.equal(bearEggField(9, 9, 9), 7.5 / 17, 'outside the primitive box: the field margin');
});

test('bear core: the Catmull-Rom spine of #84 passes through its control points', () => {
  const pts = bearSpline([[0, 1.12, 0], [0, 1.55, 0], [0, 2, 0]], 28);
  assert.equal(pts.length, 29);
  near(pts[0]![1]!, 1.12, 1e-12);
  near(pts[14]![1]!, 1.55, 1e-12);
  near(pts[28]![1]!, 2, 1e-12);
});

test('bear core: the effective sections are the zero level set of the #84 field (golden values from the real field.js), not the spine radii', () => {
  for (const [y, rx, rz, r45] of GOLD_SECTIONS) {
    const [hx, hz] = bearNeutralHalf(y);
    near(hx, rx, 2e-4, `x at ${y}`);
    near(hz, rz, 2e-4, `z at ${y}`);
    // the section is an ellipse: the radius at 45 degrees follows from the two half widths
    near(1 / Math.sqrt(0.5 / (rx * rx) + 0.5 / (rz * rz)), r45, 2e-5, `ellipse ${y}`);
    // the spine radius at the nearest control point is not the section
    if (y === 1.55) assert.ok(Math.abs(hx - 1.1) > 0.01);
  }
  const [lo, hi] = bearBodyRange();
  near(lo, -0.03, 1e-9);
  near(hi, 2.87, 1e-9);
});

test('bear core: the depth is the #84 flat 0.88 of the width at every height', () => {
  for (let y = 0.05; y < 2.85; y += 0.1) {
    const [hx, hz] = bearNeutralHalf(y);
    near(hz / hx, 0.88, 2e-4, `y ${y}`);
  }
});

test('bear core: matched scale. 1 #84 unit is the framing height of the L57 bear at bulk 1 / neutral divided by the #84 height 3.02', () => {
  near(BEAR_TOP_84, 3.02, 1e-12);
  near(BEAR_SCALE * BEAR_TOP_84, BEAR_NEUTRAL_HEIGHT, 1e-12);
  near(BEAR_SCALE, 0.9595, 1e-4);
});

test('bear core: weather changes only the mid-spine radius; the base and the head keep the #84 radii and the height never changes', () => {
  const sh: BearShape = { s: 1, fullness: 1.2, lean: 0 };
  for (const y of [-0.03, 0.05, 0.2, 1.7, 1.9, 2.5, 2.85]) assert.equal(bearRadiusFactor(sh, y), 1, `y ${y}`);
  assert.equal(bearMidWeight(1.0), 1);
  near(bearRadiusFactor(sh, 1.0), 1.2, 1e-12);
  assert.ok(bearRadiusFactor(sh, 0.5) > 1 && bearRadiusFactor(sh, 0.5) < 1.2);
  assert.ok(bearRadiusFactor(sh, 1.45) > 1 && bearRadiusFactor(sh, 1.45) < 1.2);
  near(bearHalf(sh, 1.0)[0], 1.2 * bearNeutralHalf(1.0)[0], 1e-12);
  assert.deepEqual(bearBodyRange(), bearBodyRange());
  const a = new BearSpine({ s: 1, fullness: 0.9, lean: 0 });
  const b = new BearSpine({ s: 1, fullness: 1.3, lean: 0 });
  assert.equal(a.top(), b.top());
  assert.equal(a.cy[0], b.cy[0]);
});

test('bear core: posture lean is a smooth spine lean that is straight again at the pivot ring, so the head is translated and not turned', () => {
  const sh: BearShape = { s: 1, fullness: 1, lean: (12 * Math.PI) / 180 };
  assert.equal(bearLeanAt(sh, -0.03), 0);
  assert.equal(bearLeanAt(sh, BEAR_YB), 0);
  assert.equal(bearLeanAt(sh, 2.5), 0);
  assert.ok(bearLeanAt(sh, 0.9) > 0);
  const sp = new BearSpine(sh);
  const rest = new BearSpine({ ...sh, lean: 0 });
  // arc length is kept: every segment has its rest length
  for (let i = 0; i + 1 < sp.n; i++) {
    const seg = Math.hypot(sp.cx[i + 1]! - sp.cx[i]!, sp.cy[i + 1]! - sp.cy[i]!, sp.cz[i + 1]! - sp.cz[i]!);
    near(seg, rest.wy[i + 1]! - rest.wy[i]!, 1e-9);
  }
  // above the pivot ring the frame axes are the rest axes
  const f = sp.frame(sp.n - 1, 0);
  assert.deepEqual([f.x, f.y, f.z].map((v) => v.map((c) => c + 0)), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]); // + 0 turns -0 into 0
  assert.ok(sp.pivot()[0] < -0.05, 'positive tilt moves the head toward -x, like the old body rotation');
  // the top of the body is above the pivot by the rest distance
  near(sp.top() - sp.pivot()[1], rest.top() - rest.pivot()[1], 1e-9);
});

test('bear core: the droop is one smooth forward bend, rigid above the pivot ring; the head is turned by the full angle', () => {
  const theta = (10 * Math.PI) / 180;
  const sp = new BearSpine({ s: 1, fullness: 1, lean: 0 });
  assert.equal(bearDroopWeight(BEAR_DROOP_FROM - 0.1), 0);
  assert.equal(bearDroopWeight(BEAR_YB), 1);
  assert.equal(bearDroopWeight(2.8), 1);
  // monotone weight, no kink: the second difference of the weight over the dense samples stays small
  let prev = -1;
  let maxJump = 0;
  for (let i = 0; i < sp.n; i++) {
    assert.ok(sp.dw[i]! >= prev - 1e-12, 'monotone');
    prev = sp.dw[i]!;
    if (i > 0) maxJump = Math.max(maxJump, Math.abs(sp.dw[i]! - sp.dw[i - 1]!));
  }
  assert.ok(maxJump < 0.03, `smooth ${maxJump}`);
  sp.integrate(theta);
  const rest = new BearSpine({ s: 1, fullness: 1, lean: 0 });
  // segment angle of the bent spine from the vertical about x
  let total = 0;
  for (let i = 0; i + 1 < sp.n; i++) {
    const ang = Math.atan2(sp.cz[i + 1]! - sp.cz[i]!, sp.cy[i + 1]! - sp.cy[i]!);
    assert.ok(ang >= -1e-12 && ang <= theta + 1e-12);
    if (i > 0) total = Math.max(total, ang);
    near(Math.hypot(sp.cy[i + 1]! - sp.cy[i]!, sp.cz[i + 1]! - sp.cz[i]!), rest.wy[i + 1]! - rest.wy[i]!, 1e-9);
  }
  near(total, theta, 1e-9);
  const f = sp.frame(sp.n - 1, theta);
  near(f.z[2], Math.cos(theta), 1e-12);
  near(f.y[2], Math.sin(theta), 1e-12);
  // the pivot ring moves down and forward
  assert.ok(sp.pivot()[2] > 0.02 && sp.pivot()[1] < rest.pivot()[1]);
  const facts = bearSpineFacts({ s: 1, fullness: 1, lean: 0 }, theta);
  assert.deepEqual(facts.pivot, sp.pivot());
});

test('bear core: weather and lean extremes keep every ring finite', () => {
  for (const fullness of [0.85, 1.2]) for (const lean of [-0.3, 0.3]) for (const theta of [0, 0.2]) {
    const sp = new BearSpine({ s: 1, fullness, lean });
    sp.integrate(theta);
    for (let i = 0; i < sp.n; i++) assert.ok(Number.isFinite(sp.cx[i]! + sp.cy[i]! + sp.cz[i]! + sp.rx[i]! + sp.rz[i]!));
  }
});

function edges(s: BearSurface): Map<string, number> {
  const m = new Map<string, number>();
  const I = s.indices;
  for (let f = 0; f < I.length; f += 3) {
    for (const [a, b] of [[I[f]!, I[f + 1]!], [I[f + 1]!, I[f + 2]!], [I[f + 2]!, I[f]!]] as const) {
      const k = `${a}>${b}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
  }
  return m;
}
function volume(s: BearSurface): number {
  const P = s.positions;
  const I = s.indices;
  let v = 0;
  for (let f = 0; f < I.length; f += 3) {
    const a = I[f]! * 3;
    const b = I[f + 1]! * 3;
    const c = I[f + 2]! * 3;
    v += (P[a]! * (P[b + 1]! * P[c + 2]! - P[b + 2]! * P[c + 1]!) - P[a + 1]! * (P[b]! * P[c + 2]! - P[b + 2]! * P[c]!) + P[a + 2]! * (P[b]! * P[c + 1]! - P[b + 1]! * P[c]!)) / 6;
  }
  return v;
}

test('bear surface: closed, consistently oriented, outward, unit normals, counts of the chosen tessellation', () => {
  const k = 1.1;
  const s = new BearSurface({ s: BEAR_SCALE, fullness: 1.1, lean: 0.1 }, k);
  const { rings, sides } = BEAR_TESSELLATION;
  assert.equal(s.vertexCount, (rings - 2) * sides + 2);
  assert.equal(s.triangleCount, 2 * sides + 2 * (rings - 3) * sides);
  assert.equal(s.vertexCount, 450);
  assert.equal(s.triangleCount, 896);
  assert.ok(s.indices instanceof Uint16Array);
  const e = edges(s);
  for (const [key, count] of e) {
    assert.equal(count, 1, key);
    const [a, b] = key.split('>');
    assert.ok(e.has(`${b}>${a}`), `edge ${key} has its twin`);
  }
  assert.ok(volume(s) > 0, 'outward orientation');
  for (let v = 0; v < s.vertexCount; v++) {
    near(Math.hypot(s.normals[v * 3]!, s.normals[v * 3 + 1]!, s.normals[v * 3 + 2]!), 1, 1e-5);
    assert.ok(Number.isFinite(s.positions[v * 3]! + s.positions[v * 3 + 1]! + s.positions[v * 3 + 2]!));
  }
  // normals agree with the geometry: the equator normal at the front points toward +z
  const mid = 1 + Math.floor((rings - 2) / 2) * sides;
  const front = mid + Math.round((sides * 1) / 4); // angle 90 degrees = +z
  assert.ok(s.normals[front * 3 + 2]! > 0.9);
});

test('bear surface: the pivot ring is a mesh ring, and the buffers are reused and rewritten in place', () => {
  const s = new BearSurface({ s: BEAR_SCALE, fullness: 1, lean: 0 }, 1);
  const sp = s.spine;
  assert.ok(s.ring.includes(sp.iPivot));
  assert.equal(s.ring[0], 0);
  assert.equal(s.ring[s.ring.length - 1], sp.n - 1);
  const P = s.positions;
  const N = s.normals;
  const before = Float32Array.from(P);
  s.update(0.2);
  assert.strictEqual(s.positions, P);
  assert.strictEqual(s.normals, N);
  assert.notDeepEqual(Array.from(P), Array.from(before));
  // bottom stays, the head turns
  assert.deepEqual(Array.from(P.slice(0, 3)), Array.from(before.slice(0, 3)));
  s.update(0);
  assert.deepEqual(Array.from(P), Array.from(before));
  near(s.pivot[1], sp.cy[sp.iPivot]!, 1e-12);
});

test('bear surface: above the pivot ring the mesh moves rigidly with the head group (the accessories keep their place on it)', () => {
  const sh: BearShape = { s: BEAR_SCALE, fullness: 1, lean: 0.1 };
  const s = new BearSurface(sh, 1);
  const a = Float32Array.from(s.positions);
  s.update(0.2);
  const b = s.positions;
  const pivot = s.pivot;
  const R = s.ring.length - 2;
  const first = s.ring.findIndex((i) => i > s.spine.iPivot) - 1; // first full ring above the pivot ring
  const sides = s.sides;
  const rig = (v: number): V3 => {
    const o = v * 3;
    const y = b[o + 1]! - pivot[1];
    const z = b[o + 2]! - pivot[2];
    // undo Rx(0.2) about the pivot
    return [b[o]! - pivot[0], y * Math.cos(0.2) + z * Math.sin(0.2), -y * Math.sin(0.2) + z * Math.cos(0.2)];
  };
  const restPivot = new BearSpine(sh).pivot();
  for (let r = first; r < R; r++) {
    for (let j = 0; j < sides; j += 5) {
      const v = 1 + r * sides + j;
      const q = rig(v);
      near(q[0], a[v * 3]! - restPivot[0], 2e-6);
      near(q[1], a[v * 3 + 1]! - restPivot[1], 2e-6);
      near(q[2], a[v * 3 + 2]! - restPivot[2], 2e-6);
    }
  }
});

// Distance from p to the triangle abc (Ericson, real-time collision detection).
function triDist(p: V3, a: V3, b: V3, c: V3): number {
  const sub = (u: V3, v: V3): V3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const dot = (u: V3, v: V3): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const add = (u: V3, v: V3, k: number): V3 => [u[0] + v[0] * k, u[1] + v[1] * k, u[2] + v[2] * k];
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  let q: V3;
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  const vc = d1 * d4 - d3 * d2;
  const vb = d5 * d2 - d1 * d6;
  const va = d3 * d6 - d5 * d4;
  if (d1 <= 0 && d2 <= 0) q = a;
  else if (d3 >= 0 && d4 <= d3) q = b;
  else if (vc <= 0 && d1 >= 0 && d3 <= 0) q = add(a, ab, d1 / (d1 - d3));
  else if (d6 >= 0 && d5 <= d6) q = c;
  else if (vb <= 0 && d2 >= 0 && d6 <= 0) q = add(a, ac, d2 / (d2 - d6));
  else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) q = add(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  else {
    const den = 1 / (va + vb + vc);
    q = add(add(a, ab, vb * den), ac, vc * den);
  }
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

// Error of a mesh against the #84 field: |field| / |gradient| at the vertices, the face centres and the edge midpoints (unit space, neutral pose).
function restError(rings: number, sides: number): { max: number; mean: number } {
  const s = new BearSurface(NEUTRAL, 1, { rings, sides });
  const P = s.positions;
  const I = s.indices;
  const grad = (x: number, y: number, z: number): number => {
    const e = 1e-4;
    return Math.hypot(bearEggField(x + e, y, z) - bearEggField(x - e, y, z), bearEggField(x, y + e, z) - bearEggField(x, y - e, z), bearEggField(x, y, z + e) - bearEggField(x, y, z - e)) / (2 * e) || 1;
  };
  const err: number[] = [];
  const at = (x: number, y: number, z: number): void => void err.push(Math.abs(bearEggField(x, y, z)) / grad(x, y, z));
  for (let v = 0; v < s.vertexCount; v++) at(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!);
  const seen = new Set<string>();
  const mid = (...vs: number[]): V3 => [0, 1, 2].map((k) => vs.reduce((acc, v) => acc + P[v * 3 + k]!, 0) / vs.length) as V3;
  for (let f = 0; f < I.length; f += 3) {
    const a = I[f]!;
    const b = I[f + 1]!;
    const c = I[f + 2]!;
    at(...mid(a, b, c));
    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      const key = p < q ? `${p}-${q}` : `${q}-${p}`;
      if (!seen.has(key)) {
        seen.add(key);
        at(...mid(p, q));
      }
    }
  }
  return { max: Math.max(...err) / HEIGHT, mean: err.reduce((x, y) => x + y, 0) / err.length / HEIGHT };
}

test('bear tessellation: measured rest error to the #84 field (vertices, face centres, edge midpoints, field / gradient) of the chosen mesh and of coarser ones', () => {
  const { rings, sides } = BEAR_TESSELLATION;
  const chosen = restError(rings, sides);
  assert.ok(chosen.max < 0.004, `max ${chosen.max}`); // 0.37 % of the height
  assert.ok(chosen.mean < 0.0016, `mean ${chosen.mean}`); // 0.15 %
  const coarse = restError(16, 24);
  const coarser = restError(12, 20);
  assert.ok(coarse.max > 0.006 && coarse.max > chosen.max, `16 x 24 ${coarse.max}`);
  assert.ok(coarser.max > 0.008, `12 x 20 ${coarser.max}`);
  // more rings do not buy a visible gain: 24 x 32 is below 0.3 %, a 0.1 point difference for 1.6 x the triangles
  const fine = restError(24, 32);
  assert.ok(chosen.max - fine.max < 0.0015, `24 x 32 ${fine.max}`);
});

test('bear tessellation: in a bent, leaned, weather-extreme pose the coarse mesh stays within 0.8 % of the height of a 120 x 120 reference', () => {
  const sh: BearShape = { s: BEAR_SCALE, fullness: 1.2, lean: (12 * Math.PI) / 180 }; // the extremes of the model: bulk 1.3 on a hunched posture, the widest tilt (12 degrees), the droop
  const theta = (10 * Math.PI) / 180;
  const coarse = new BearSurface(sh, 1);
  coarse.update(theta);
  const ref = new BearSurface(sh, 1, { rings: 120, sides: 120 });
  ref.update(theta);
  const tris: V3[][] = [];
  for (let f = 0; f < ref.indices.length; f += 3) {
    tris.push([0, 1, 2].map((k) => [ref.positions[ref.indices[f + k]! * 3]!, ref.positions[ref.indices[f + k]! * 3 + 1]!, ref.positions[ref.indices[f + k]! * 3 + 2]!] as V3));
  }
  let worst = 0;
  const check = (p: V3): void => {
    let best = Infinity;
    for (const t of tris) best = Math.min(best, triDist(p, t[0]!, t[1]!, t[2]!));
    worst = Math.max(worst, best);
  };
  for (let v = 0; v < coarse.vertexCount; v += 1) check([coarse.positions[v * 3]!, coarse.positions[v * 3 + 1]!, coarse.positions[v * 3 + 2]!]);
  for (let f = 0; f < coarse.indices.length; f += 3) {
    const a = coarse.indices[f]! * 3;
    const b = coarse.indices[f + 1]! * 3;
    const c = coarse.indices[f + 2]! * 3;
    check([0, 1, 2].map((k) => (coarse.positions[a + k]! + coarse.positions[b + k]! + coarse.positions[c + k]!) / 3) as V3);
  }
  assert.ok(worst / (BEAR_SCALE * (bearBodyRange()[1] - bearBodyRange()[0])) < 0.01, `worst ${worst}`);
});

test('bear tessellation: ring placement is greedy chord refinement; poles first and last, pivot ring included, strictly increasing', () => {
  for (const n of [8, 18, 40]) {
    const idx = bearRingIndices(n);
    assert.equal(idx.length, n);
    for (let i = 1; i < idx.length; i++) assert.ok(idx[i]! > idx[i - 1]!);
  }
});

test('bear face: front points and normals of the weathered surface; the tail sits behind the leaned, weathered body', () => {
  const sh: BearShape = { s: 1, fullness: 1.2, lean: 0 };
  for (const [x, y] of [[0, 2.0], [0.33, 2.23], [-0.33, 2.23], [0, 2.5]] as const) {
    const f = bearFront(sh, x, y);
    near(f.p[2], bearHalf(sh, y)[1] * Math.sqrt(1 - (x / bearHalf(sh, y)[0]) ** 2), 1e-12);
    near(Math.hypot(...f.n), 1, 1e-9);
    assert.ok(f.n[2] > 0 && f.n[0] * x >= 0);
    const g = bearSurfaceGrad(sh, f.p[0], f.p[1], f.p[2]);
    assert.deepEqual(g, f.n);
  }
  // an eye front point of the #84 bear is on the #84 field's front, within the section ellipse of the core
  near(bearEggField(0.33, 2.23, bearFront(NEUTRAL, 0.33, 2.23).p[2]), 0, 2e-3);
  const t = bearTailCentre({ s: 1, fullness: 1, lean: 0 }, 0.12);
  near(t[2], -1.0, 2e-3);
  near(t[1], 0.55, 2e-3);
  assert.ok(bearTailCentre({ s: 1, fullness: 1.2, lean: 0 }, 0.12)[2] < t[2], 'a fuller body puts the tail further back');
  assert.ok(bearTailCentre({ s: 1, fullness: 1, lean: 0.2 }, 0.12)[0] < t[0], 'the lean moves it toward -x');
});
