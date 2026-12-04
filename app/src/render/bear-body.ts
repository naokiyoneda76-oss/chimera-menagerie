// Brown bear (Ursus): one continuous rounded core (belly, shoulders and head are the same surface, no neck and no head ellipsoid), and the weather,
// posture-lean and droop deformation of it. Pure TypeScript: no three.js, no DOM, no clock, no randomness.
//
// Source of the shape (read only, nothing merged or copied as code): the fresh-bear of #84 (pichon/fresh-zoo, bfc539e). Its core is "one egg spine":
// a single tapered tube on the vertical Catmull-Rom spine (0, 1.12, r 1.15) - (0, 1.55, r 1.10) - (0, 2.00, r 0.87), 28 samples, squashed front to back
// by 0.88, wrapped in the field's exponential smooth union (k = 17). That field is ported below (`bearEggField`) and the cross-section is its zero
// level set, found by bisection; it is not read off the spine radii. Ears, muzzle, nose, arms, legs and tail of #84 are other field primitives: here
// the ears, muzzle, nose, eyes, brows and mouth are separate accessory parts (scene3d.ts), the legs are the app's own legs and the arms are not ported.
// Lengths in the "unit" space below are #84 units (ground y = 0, the ear tops are the highest point, 3.02). The world scale is `BEAR_SCALE`.

export type V3 = [number, number, number];

// ---- #84 core field (ported, pure) ----
const FIELD_K = 17;
const FIELD_MARGIN = 7.5 / FIELD_K;
export const BEAR_FLAT = 0.88; // #84 flat: { n: [0, 0, 1], c: [0, 0, 0], s: 0.88 }
export const BEAR_SPINE_CONTROL: readonly (readonly [number, number, number, number])[] = [[0, 1.12, 0, 1.15], [0, 1.55, 0, 1.1], [0, 2.0, 0, 0.87]];
export const BEAR_SPINE_SAMPLES = 28;

// Uniform Catmull-Rom with clamped ends, as #84's spline(): the curve through the control points, sampled at samples + 1 positions.
export function bearSpline(ctrl: readonly (readonly number[])[], samples: number): number[][] {
  const n = ctrl.length;
  const get = (i: number): readonly number[] => ctrl[Math.max(0, Math.min(n - 1, i))]!;
  const out: number[][] = [];
  const segs = n - 1;
  for (let s = 0; s <= samples; s++) {
    const u = (s / samples) * segs;
    const i = Math.min(segs - 1, Math.floor(u));
    const t = u - i;
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    out.push(
      p1.map((_, a) => {
        const t2 = t * t;
        const t3 = t2 * t;
        return 0.5 * (2 * p1[a]! + (-p0[a]! + p2[a]!) * t + (2 * p0[a]! - 5 * p1[a]! + 4 * p2[a]! - p3[a]!) * t2 + (-p0[a]! + 3 * p1[a]! - 3 * p2[a]! + p3[a]!) * t3);
      }),
    );
  }
  return out;
}

interface Egg {
  pts: V3[];
  rad: number[];
  lo: V3;
  hi: V3;
}
let EGG: Egg | null = null;
function egg(): Egg {
  if (EGG !== null) return EGG;
  const pts = bearSpline(BEAR_SPINE_CONTROL.map((c) => [c[0], c[1], c[2]]), BEAR_SPINE_SAMPLES).map((p) => [p[0]!, p[1]!, p[2]!] as V3);
  const rad = bearSpline(BEAR_SPINE_CONTROL.map((c) => [c[3], 0, 0]), BEAR_SPINE_SAMPLES).map((p) => Math.max(0.001, p[0]!));
  const rm = Math.max(...rad);
  const e = rm * (1 / BEAR_FLAT + 0.2) + FIELD_MARGIN; // #84 bounding box: the points' box grown by the flat-tube extent, then by the field margin
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, p[a]!);
      hi[a] = Math.max(hi[a]!, p[a]!);
    }
  }
  EGG = { pts, rad, lo: [lo[0] - e, lo[1] - e, lo[2] - e], hi: [hi[0] + e, hi[1] + e, hi[2] + e] };
  return EGG;
}

// Field value of the core (the #84 tube primitive): negative inside, zero on the surface, capped at the field margin outside the primitive's box.
export function bearEggField(x: number, y: number, z: number): number {
  const e = egg();
  if (x < e.lo[0] || x > e.hi[0] || y < e.lo[1] || y > e.hi[1] || z < e.lo[2] || z > e.hi[2]) return FIELD_MARGIN;
  const zf = z * (1 / BEAR_FLAT); // z + (1 / s - 1) z
  let best = 1e9;
  for (let i = 0; i + 1 < e.pts.length; i++) {
    const a = e.pts[i]!;
    const b = e.pts[i + 1]!;
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const l2 = abx * abx + aby * aby + abz * abz || 1e-12;
    const px = x - a[0];
    const py = y - a[1];
    const pz = zf - a[2];
    let t = (px * abx + py * aby + pz * abz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - abx * t;
    const dy = py - aby * t;
    const dz = pz - abz * t;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (e.rad[i]! + (e.rad[i + 1]! - e.rad[i]!) * t);
    if (d < best) best = d;
  }
  return Math.min(FIELD_MARGIN, best * ((1 + BEAR_FLAT) / 2));
}

function bisect(inside: (t: number) => boolean, lo: number, hi: number): number {
  for (let i = 0; i < 55; i++) {
    const m = (lo + hi) / 2;
    if (inside(m)) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

// ---- constants (unit space) ----
export const BEAR_YB = 1.55; // ring at the head group origin (the middle spine control point): nothing above it bends, so the head above is rigid
export const BEAR_TOP_84 = 2.72 + 0.3; // #84: highest point, the ear top (centre y + semi axis)
export const BEAR_NEUTRAL_HEIGHT = 2.8978; // world height of the L57 bear at bulk 1 / neutral posture (its framing.height), so the stage framing is unchanged
export const BEAR_SCALE = BEAR_NEUTRAL_HEIGHT / BEAR_TOP_84; // world units per #84 unit (matched scale)
export const BEAR_WEATHER_RESPONSE = 0.5; // share of (bulk x posture width - 1) that reaches the mid-spine radii
export const BEAR_MID_FROM = 0.3; // mid-spine weight: 0 at the base, 1 over the belly, 0 again at the head
export const BEAR_MID_FULL = 0.8;
export const BEAR_MID_OUT_FROM = 1.2;
export const BEAR_MID_OUT_TO = 1.7;
export const BEAR_LEAN_FROM = 0.08;
export const BEAR_LEAN_PEAK = 0.72;
export const BEAR_LEAN_BACK = 0.9; // the lean is straightened again between here and BEAR_YB, so the head is translated and not turned
export const BEAR_DROOP_FROM = 0.65; // the forward droop is one smooth bend between here and BEAR_YB
export const BEAR_TAIL_Y = 0.55; // #84 tail nub height

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- neutral profile table (module level, computed once) ----
interface Table {
  n: number;
  y: Float64Array;
  u: Float64Array; // rx squared
  w: Float64Array; // rz squared
  su: Float64Array; // slopes for the cubic Hermite interpolation
  sw: Float64Array;
  yBottom: number;
  yTop: number;
}
let TABLE: Table | null = null;
const TABLE_COSINE_SAMPLES = 513;

function slopes(y: Float64Array, v: Float64Array): Float64Array {
  const n = y.length;
  const s = new Float64Array(n);
  s[0] = (v[1]! - v[0]!) / (y[1]! - y[0]!);
  s[n - 1] = (v[n - 1]! - v[n - 2]!) / (y[n - 1]! - y[n - 2]!);
  for (let i = 1; i < n - 1; i++) s[i] = (v[i + 1]! - v[i - 1]!) / (y[i + 1]! - y[i - 1]!);
  return s;
}

function table(): Table {
  if (TABLE !== null) return TABLE;
  const yBottom = bisect((m) => bearEggField(0, m, 0) < 0, 1.12, -1);
  const yTop = bisect((m) => bearEggField(0, m, 0) < 0, 1.12, 3);
  const ys: number[] = [];
  for (let i = 0; i < TABLE_COSINE_SAMPLES; i++) ys.push(yBottom + ((yTop - yBottom) * (1 - Math.cos((Math.PI * i) / (TABLE_COSINE_SAMPLES - 1)))) / 2);
  for (const extra of [BEAR_YB, BEAR_TAIL_Y]) if (!ys.some((v) => Math.abs(v - extra) < 1e-9)) ys.push(extra);
  ys.sort((a, b) => a - b);
  const n = ys.length;
  const y = Float64Array.from(ys);
  const u = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const yy = y[i]!;
    const rx = bisect((m) => bearEggField(m, yy, 0) < 0, 0, 3);
    const rz = bisect((m) => bearEggField(0, yy, m) < 0, 0, 3);
    u[i] = rx * rx;
    w[i] = rz * rz;
  }
  y[0] = yBottom;
  y[n - 1] = yTop;
  TABLE = { n, y, u, w, su: slopes(y, u), sw: slopes(y, w), yBottom, yTop };
  return TABLE;
}

function hermite(t: Table, v: Float64Array, s: Float64Array, y: number): number {
  if (y <= t.y[0]!) return v[0]!;
  if (y >= t.y[t.n - 1]!) return v[t.n - 1]!;
  let lo = 0;
  let hi = t.n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t.y[mid]! <= y) lo = mid;
    else hi = mid;
  }
  const h = t.y[hi]! - t.y[lo]!;
  const x = (y - t.y[lo]!) / h;
  const x2 = x * x;
  const x3 = x2 * x;
  return (2 * x3 - 3 * x2 + 1) * v[lo]! + (x3 - 2 * x2 + x) * h * s[lo]! + (-2 * x3 + 3 * x2) * v[hi]! + (x3 - x2) * h * s[hi]!;
}

// Neutral effective half widths (x, z) of the #84 core at unit height y.
export function bearNeutralHalf(y: number): [number, number] {
  const t = table();
  return [Math.sqrt(Math.max(0, hermite(t, t.u, t.su, y))), Math.sqrt(Math.max(0, hermite(t, t.w, t.sw, y)))];
}
export const bearBodyRange = (): [number, number] => [table().yBottom, table().yTop];

// ---- shape parameters: weather and posture lean ----
export interface BearShape {
  s: number; // world units per unit (matched scale)
  fullness: number; // weather factor of the mid-spine radii only (the head and the base keep the #84 radii)
  lean: number; // posture tilt, radians (positive = the same sign as the old body rotation about z)
}
export const bearShapeOf = (p: Record<string, number>): BearShape => ({ s: p.s ?? BEAR_SCALE, fullness: p.fullness ?? 1, lean: p.lean ?? 0 });
export const bearShapeParams = (sh: BearShape): Record<string, number> => ({ s: sh.s, fullness: sh.fullness, lean: sh.lean });

export const bearMidWeight = (y: number): number => smooth(BEAR_MID_FROM, BEAR_MID_FULL, y) * (1 - smooth(BEAR_MID_OUT_FROM, BEAR_MID_OUT_TO, y));
export const bearRadiusFactor = (sh: BearShape, y: number): number => 1 + (sh.fullness - 1) * bearMidWeight(y);
// Half widths (x, z) of the weathered core, unit space.
export function bearHalf(sh: BearShape, y: number): [number, number] {
  const [a, b] = bearNeutralHalf(y);
  const f = bearRadiusFactor(sh, y);
  return [a * f, b * f];
}
export const bearWorld = (sh: BearShape, p: readonly number[]): V3 => [sh.s * p[0]!, sh.s * p[1]!, sh.s * p[2]!];

// Spine angle weights (unit height y).
export const bearLeanAt = (sh: BearShape, y: number): number => sh.lean * smooth(BEAR_LEAN_FROM, BEAR_LEAN_PEAK, y) * (1 - smooth(BEAR_LEAN_BACK, BEAR_YB, y));
export const bearDroopWeight = (y: number): number => smooth(BEAR_DROOP_FROM, BEAR_YB, y);

// ---- dense spine: ring centres under lean and droop, arc length preserved ----
export interface BearSpineRing {
  centre: V3;
  x: V3; // ring axes (unit vectors): x across, y along the spine, z front to back
  y: V3;
  z: V3;
}
export class BearSpine {
  readonly n: number;
  readonly uy: Float64Array; // unit heights of the dense samples
  readonly wy: Float64Array; // rest world heights
  readonly rx: Float64Array; // world half widths
  readonly rz: Float64Array;
  readonly phi: Float64Array; // lean angle (about z) per sample
  readonly dw: Float64Array; // droop weight per sample
  readonly iPivot: number;
  readonly cx: Float64Array;
  readonly cy: Float64Array;
  readonly cz: Float64Array;
  readonly shape: BearShape;
  private cachedTheta = Number.NaN;

  constructor(shape: BearShape) {
    this.shape = shape;
    const t = table();
    this.n = t.n;
    this.uy = t.y;
    this.wy = new Float64Array(t.n);
    this.rx = new Float64Array(t.n);
    this.rz = new Float64Array(t.n);
    this.phi = new Float64Array(t.n);
    this.dw = new Float64Array(t.n);
    this.cx = new Float64Array(t.n);
    this.cy = new Float64Array(t.n);
    this.cz = new Float64Array(t.n);
    for (let i = 0; i < t.n; i++) {
      const y = t.y[i]!;
      const f = bearRadiusFactor(shape, y);
      this.wy[i] = shape.s * y;
      this.rx[i] = shape.s * Math.sqrt(Math.max(0, t.u[i]!)) * f;
      this.rz[i] = shape.s * Math.sqrt(Math.max(0, t.w[i]!)) * f;
      this.phi[i] = bearLeanAt(shape, y);
      this.dw[i] = bearDroopWeight(y);
    }
    this.iPivot = t.y.findIndex((v) => Math.abs(v - BEAR_YB) < 1e-9);
    this.integrate(0);
  }

  // Integrate the centre line for a head angle theta (forward droop about x, radians). Each segment keeps its rest length.
  integrate(theta: number): void {
    if (theta === this.cachedTheta) return;
    this.cachedTheta = theta;
    this.cx[0] = 0;
    this.cy[0] = this.wy[0]!;
    this.cz[0] = 0;
    for (let i = 0; i + 1 < this.n; i++) {
      const ds = this.wy[i + 1]! - this.wy[i]!;
      const phi = (this.phi[i]! + this.phi[i + 1]!) / 2;
      const th = (theta * (this.dw[i]! + this.dw[i + 1]!)) / 2;
      this.cx[i + 1] = this.cx[i]! - ds * Math.sin(phi);
      this.cy[i + 1] = this.cy[i]! + ds * Math.cos(phi) * Math.cos(th);
      this.cz[i + 1] = this.cz[i]! + ds * Math.cos(phi) * Math.sin(th);
    }
  }

  // Frame of the ring at dense index i for head angle theta: R = Rx(theta w) Rz(phi).
  frame(i: number, theta: number): BearSpineRing {
    const phi = this.phi[i]!;
    const th = theta * this.dw[i]!;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    const ct = Math.cos(th);
    const st = Math.sin(th);
    return {
      centre: [this.cx[i]!, this.cy[i]!, this.cz[i]!],
      x: [cp, sp * ct, sp * st],
      y: [-sp, cp * ct, cp * st],
      z: [0, -st, ct],
    };
  }

  pivot(): V3 {
    return [this.cx[this.iPivot]!, this.cy[this.iPivot]!, this.cz[this.iPivot]!];
  }
  // Index of the dense sample nearest to the unit height y.
  indexAt(y: number): number {
    let lo = 0;
    let hi = this.n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.uy[mid]! <= y) lo = mid;
      else hi = mid;
    }
    return Math.abs(this.uy[lo]! - y) <= Math.abs(this.uy[hi]! - y) ? lo : hi;
  }
  // Highest y of the rest or bent body (ring centres; the poles are points).
  top(): number {
    return this.cy[this.n - 1]!;
  }
}

// Spine facts for the scene description (pivot of the head group at head angle theta, top of the body).
export function bearSpineFacts(sh: BearShape, theta: number): { pivot: V3; top: number } {
  const sp = new BearSpine(sh);
  sp.integrate(theta);
  return { pivot: sp.pivot(), top: sp.top() };
}

// Position of the #84 tail nub: on the back of the weathered, leaned body at unit height BEAR_TAIL_Y, `out` unit lengths behind the surface.
export function bearTailCentre(sh: BearShape, out: number): V3 {
  const sp = new BearSpine(sh);
  const i = sp.indexAt(BEAR_TAIL_Y);
  const f = sp.frame(i, 0);
  const back = sp.rz[i]! + out * sh.s;
  return [f.centre[0] - f.z[0] * back, f.centre[1] - f.z[1] * back, f.centre[2] - f.z[2] * back];
}

// ---- the continuous surface mesh (the only tessellated bear surface; buffers are allocated once and rewritten in place) ----
export interface BearTessellation {
  rings: number; // including the two pole rings
  sides: number;
}
// Chosen by measurement (see bear-body.test.ts): the least mesh that keeps the rest error to the #84 field small.
export const BEAR_TESSELLATION: BearTessellation = { rings: 18, sides: 28 };

// Greedy chord refinement on the outline of the weathered core (both half widths; the neutral one without a shape): returns dense indices, poles first
// and last. The weather moves the mid-spine radius, so the rings are placed on the weathered outline of the shape that is drawn.
export function bearRingIndices(count: number, shape: BearShape = { s: 1, fullness: 1, lean: 0 }): number[] {
  const t = table();
  const rx = new Float64Array(t.n);
  const rz = new Float64Array(t.n);
  for (let i = 0; i < t.n; i++) {
    const f = bearRadiusFactor(shape, t.y[i]!);
    rx[i] = Math.sqrt(Math.max(0, t.u[i]!)) * f;
    rz[i] = Math.sqrt(Math.max(0, t.w[i]!)) * f;
  }
  const dev = (r: Float64Array, i: number, a: number, b: number): number => {
    const ax = t.y[a]!;
    const ay = r[a]!;
    const dx = t.y[b]! - ax;
    const dy = r[b]! - ay;
    const L = Math.hypot(dx, dy) || 1e-12;
    return Math.abs((t.y[i]! - ax) * dy - (r[i]! - ay) * dx) / L;
  };
  const idx = [0, t.n - 1];
  // the pivot ring is always a mesh ring so the rigid head and the bent body meet on a ring
  const forced = [t.y.findIndex((v) => Math.abs(v - BEAR_YB) < 1e-9)];
  for (const f of forced) idx.push(f);
  idx.sort((p, q) => p - q);
  while (idx.length < count) {
    let worst = -1;
    let wi = -1;
    for (let a = 0; a + 1 < idx.length; a++) {
      for (let i = idx[a]! + 1; i < idx[a + 1]!; i++) {
        const e = Math.max(dev(rx, i, idx[a]!, idx[a + 1]!), dev(rz, i, idx[a]!, idx[a + 1]!));
        if (e > worst) {
          worst = e;
          wi = i;
        }
      }
    }
    idx.push(wi);
    idx.sort((p, q) => p - q);
  }
  return idx;
}

export class BearSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly spine: BearSpine;
  readonly ring: number[]; // dense indices of the rings
  readonly sides: number;
  private readonly cs: Float64Array;
  private readonly sn: Float64Array;
  private readonly push: number;
  private readonly k: number;
  private worldPivot: V3 = [0, 0, 0];

  // k: the mesh is scaled by k in the scene (world = k x local); positions are written in local units.
  constructor(shape: BearShape, k: number, tess: BearTessellation = BEAR_TESSELLATION) {
    this.k = k;
    this.spine = new BearSpine(shape);
    this.ring = bearRingIndices(tess.rings, shape);
    this.sides = tess.sides;
    const S = tess.sides;
    this.cs = new Float64Array(S);
    this.sn = new Float64Array(S);
    for (let j = 0; j < S; j++) {
      this.cs[j] = Math.cos((2 * Math.PI * j) / S);
      this.sn[j] = Math.sin((2 * Math.PI * j) / S);
    }
    this.push = (1 + 1 / Math.cos(Math.PI / S)) / 2; // the polygon error is split between inside and outside
    const R = tess.rings - 2;
    this.vertexCount = R * S + 2;
    this.positions = new Float32Array(this.vertexCount * 3);
    this.normals = new Float32Array(this.vertexCount * 3);
    const tri: number[] = [];
    const top = this.vertexCount - 1;
    for (let j = 0; j < S; j++) {
      const j2 = (j + 1) % S;
      tri.push(0, 1 + j, 1 + j2); // bottom cap
      tri.push(top, 1 + (R - 1) * S + j2, 1 + (R - 1) * S + j); // top cap
    }
    for (let r = 0; r + 1 < R; r++) {
      for (let j = 0; j < S; j++) {
        const j2 = (j + 1) % S;
        const a = 1 + r * S + j;
        const b = 1 + (r + 1) * S + j;
        const c = 1 + r * S + j2;
        const d = 1 + (r + 1) * S + j2;
        tri.push(a, b, c, c, b, d);
      }
    }
    this.indices = this.vertexCount < 65536 ? Uint16Array.from(tri) : Uint32Array.from(tri);
    this.triangleCount = tri.length / 3;
    this.update(0);
  }

  get pivot(): V3 {
    return this.worldPivot;
  }

  // theta: head angle (forward, about x). Rewrites positions and normals in place.
  update(theta: number): void {
    const sp = this.spine;
    sp.integrate(theta);
    this.worldPivot = sp.pivot();
    const S = this.sides;
    const P = this.positions;
    const k = this.k;
    const R = this.ring.length - 2;
    const c0 = sp.frame(this.ring[0]!, theta).centre;
    P[0] = c0[0] / k;
    P[1] = c0[1] / k;
    P[2] = c0[2] / k;
    for (let r = 0; r < R; r++) {
      const i = this.ring[r + 1]!;
      const f = sp.frame(i, theta);
      const rx = sp.rx[i]! * this.push;
      const rz = sp.rz[i]! * this.push;
      for (let j = 0; j < S; j++) {
        const a = rx * this.cs[j]!;
        const b = rz * this.sn[j]!;
        const o = (1 + r * S + j) * 3;
        P[o] = (f.centre[0] + f.x[0] * a + f.z[0] * b) / k;
        P[o + 1] = (f.centre[1] + f.x[1] * a + f.z[1] * b) / k;
        P[o + 2] = (f.centre[2] + f.x[2] * a + f.z[2] * b) / k;
      }
    }
    const iT = this.ring[this.ring.length - 1]!;
    const cT = sp.frame(iT, theta).centre;
    const o = (this.vertexCount - 1) * 3;
    P[o] = cT[0] / k;
    P[o + 1] = cT[1] / k;
    P[o + 2] = cT[2] / k;
    this.computeNormals();
  }

  // Central differences on the vertex grid (rows = rings, columns = sides); the poles use the mean of the neighbouring ring.
  private computeNormals(): void {
    const S = this.sides;
    const R = this.ring.length - 2;
    const P = this.positions;
    const N = this.normals;
    const at = (r: number, j: number): number => (r < 0 ? 0 : r >= R ? this.vertexCount - 1 : 1 + r * S + ((j + S) % S)) * 3;
    for (let r = 0; r < R; r++) {
      for (let j = 0; j < S; j++) {
        const up = at(r + 1, j);
        const dn = at(r - 1, j);
        const rt = at(r, j + 1);
        const lf = at(r, j - 1);
        const ux = P[up]! - P[dn]!;
        const uy = P[up + 1]! - P[dn + 1]!;
        const uz = P[up + 2]! - P[dn + 2]!;
        const vx = P[rt]! - P[lf]!;
        const vy = P[rt + 1]! - P[lf + 1]!;
        const vz = P[rt + 2]! - P[lf + 2]!;
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        const o = (1 + r * S + j) * 3;
        N[o] = nx;
        N[o + 1] = ny;
        N[o + 2] = nz;
      }
    }
    // poles: away from the mean of the adjacent ring
    for (const [pole, row] of [[0, 0], [this.vertexCount - 1, R - 1]] as const) {
      let mx = 0;
      let my = 0;
      let mz = 0;
      for (let j = 0; j < S; j++) {
        const o = (1 + row * S + j) * 3;
        mx += P[o]!;
        my += P[o + 1]!;
        mz += P[o + 2]!;
      }
      const o = pole * 3;
      const dx = P[o]! - mx / S;
      const dy = P[o + 1]! - my / S;
      const dz = P[o + 2]! - mz / S;
      const l = Math.hypot(dx, dy, dz) || 1;
      N[o] = dx / l;
      N[o + 1] = dy / l;
      N[o + 2] = dz / l;
    }
  }
}

// ---- analytic surface of the weathered core, for placing the face parts on it ----
function surfaceF(sh: BearShape, x: number, y: number, z: number): number {
  const [hx, hz] = bearHalf(sh, y);
  if (hx <= 1e-9) return 1e3;
  return (x / hx) ** 2 + (z / hz) ** 2 - 1;
}
export function bearSurfaceGrad(sh: BearShape, x: number, y: number, z: number): V3 {
  const e = 1e-4;
  const g: V3 = [
    surfaceF(sh, x + e, y, z) - surfaceF(sh, x - e, y, z),
    surfaceF(sh, x, y + e, z) - surfaceF(sh, x, y - e, z),
    surfaceF(sh, x, y, z + e) - surfaceF(sh, x, y, z - e),
  ];
  const l = Math.hypot(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
}
// Front point (+z) of the weathered core seen along -z through (x, y), unit space, and its outward unit normal.
export function bearFront(sh: BearShape, x: number, y: number): { p: V3; n: V3 } {
  const [hx, hz] = bearHalf(sh, y);
  const q = 1 - (x / hx) ** 2;
  const z = hz * Math.sqrt(Math.max(0, q));
  return { p: [x, y, z], n: bearSurfaceGrad(sh, x, y, z) };
}

// ---- #84 face data (unit space) ----
export const BEAR_EAR_84 = { x: 0.66, y: 2.72, z: -0.08, r: [0.3, 0.3, 0.15] as V3, tilt: 0.35 } as const; // right ear; the left mirrors x and the tilt
export const BEAR_INNER_EAR_84 = { x: 0.62, y: 2.7, r: 0.17, lift: 0.014, thick: 0.02 } as const; // felt patch on the ear front (rx 0.17, lift 0.014)
export const BEAR_MUZZLE_84 = { c: [0, 1.95, 0.66] as V3, r: [0.44, 0.35, 0.28] as V3 } as const;
// In #84 the muzzle is blended into the core by the smooth union (k = 17), which raises the visible bump well above the bare ellipsoid (on the centre line
// the field front is 1.05 to 1.10 where the bare ellipsoid reaches 0.94). Here the muzzle is a separate part, so its ellipsoid was fitted (coordinate
// descent, 5 parameters) so that max(core, muzzle, nose) matches the front of the real #84 field (core + muzzle + nose) on a 13 x 15 grid
// (x 0 to 0.6, y 1.6 to 2.3): rms 0.017, max 0.078 units, against rms 0.037, max 0.152 with the raw #84 numbers.
export const BEAR_MUZZLE = { c: [0, 1.962, 0.637] as V3, r: [0.476, 0.379, 0.376] as V3 } as const;
export const BEAR_NOSE_84 = { c: [0, 2.07, 0.97] as V3, r: [0.19, 0.13, 0.12] as V3 } as const;
export const BEAR_EYE_84 = { x: 0.33, y: 2.23, r: 0.11, irisR: 0.088, pupilR: 0.045, look: 0.1 } as const;
export const BEAR_TAIL_84 = { y: 0.55, z: -1.0, r: 0.17 } as const;
// Brow and mouth strokes (#84 addFrontStroke polylines on the front surface, radius 0.017 / 0.012), right brow mirrored from the left one.
export const BEAR_BROWS_84: readonly (readonly (readonly [number, number])[])[] = [[[-0.48, 2.47], [-0.36, 2.53], [-0.24, 2.55]], [[0.3, 2.5], [0.4, 2.48], [0.5, 2.42]]];
export const BEAR_BROW_RADIUS_84 = 0.017;
export const BEAR_MOUTH_84 = [[-0.15, 1.9], [-0.06, 1.84], [0.05, 1.84], [0.15, 1.9]] as const;
export const BEAR_MOUTH_RADIUS_84 = 0.012;
