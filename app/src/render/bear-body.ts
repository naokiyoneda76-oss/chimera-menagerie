// Brown bear (Ursus): one continuous sculpted core (belly, shoulder mass, hump, neck, head and snout are the same surface, no neck part and no head
// ellipsoid), and the weather, posture-lean and droop deformation of it. Pure TypeScript: no three.js, no DOM, no clock, no randomness.
//
// Bear polish round 1 (blind feedback): the core is no longer the single tapered #84 egg tube. It is a hand-sculpted profile (BEAR_PROFILE_KNOTS): a
// tapered belly, a broad shoulder mass with a back hump behind a smaller head, a cheek ruff, and a snout lobe that is part of the surface. The idle motion
// numbers of #85 and the eye / ear / nose / mouth accessories are unchanged in spirit; their placement is derived from this surface.
// Lengths in the "unit" space below: ground y = 0, the ear tops are the highest point (BEAR_TOP). The world scale is `BEAR_SCALE`.

export type V3 = [number, number, number];

// ---- sculpted profile (unit space) ----
// Knots: height y, half width rx, front z at the centre line (zF), back z at the centre line (zB). A parametric uniform Catmull-Rom through them
// gives the dense profile (the knots are not evenly spaced in y, so the curve, not a function of y, is sampled).
export const BEAR_PROFILE_KNOTS: readonly (readonly [number, number, number, number])[] = [
  [0.44, 0.0, 0.1, 0.1], // belly pole (hidden between the legs)
  [0.47, 0.2, 0.22, -0.26],
  [0.56, 0.42, 0.46, -0.5],
  [0.78, 0.7, 0.72, -0.8], // slim, tapered belly (round 2: no barrel)
  [1.05, 0.86, 0.82, -0.96],
  [1.35, 0.97, 0.88, -1.06],
  [1.62, 1.1, 0.9, -1.12], // widest: the shoulder mass, above the belly
  [1.85, 0.98, 0.88, -1.14], // top of the shoulders, hump behind
  [2.0, 0.72, 0.84, -0.86], // the neck is clearly narrower than the shoulders
  [2.14, 0.68, 0.86, -0.58],
  [2.28, 0.73, 0.88, -0.46], // cheek ruff, the head's widest
  [2.45, 0.66, 0.84, -0.4],
  [2.62, 0.5, 0.72, -0.36],
  [2.74, 0.3, 0.54, -0.3],
  [2.81, 0.14, 0.34, -0.2],
  [2.84, 0.0, 0.1, 0.1], // crown pole
];
export const BEAR_PROFILE_SAMPLES = 480;
// Snout lobe: a bump of the front of the head that blends into the surface (no separate muzzle ellipsoid under the skin).
export const BEAR_SNOUT = { y0: 1.8, y1: 2.46, peak: 0.38, sigma: 0.55 } as const; // sigma: angular width (rad) of the lobe about the centre line
export const BEAR_TOP = 2.9; // highest point: the ear tops (see BEAR_EAR)
export const BEAR_NEUTRAL_HEIGHT = 2.8978; // world height of the L57 bear at bulk 1 / neutral posture (its framing.height), so the stage framing is unchanged
export const BEAR_SCALE = BEAR_NEUTRAL_HEIGHT / BEAR_TOP; // world units per unit
export const BEAR_YB = 1.75; // ring at the head group origin (the shoulder top): nothing above it bends, so the head above is rigid
export const BEAR_WEATHER_RESPONSE = 0.5; // share of (bulk x posture width - 1) that reaches the belly and shoulder radii
export const BEAR_MID_FROM = 0.5; // weather weight: 0 at the base, 1 over the belly, 0 again at the head
export const BEAR_MID_FULL = 1.0;
export const BEAR_MID_OUT_FROM = 1.4;
export const BEAR_MID_OUT_TO = 1.95;
export const BEAR_LEAN_FROM = 0.08;
export const BEAR_LEAN_PEAK = 0.72;
export const BEAR_LEAN_BACK = 0.95; // the lean is straightened again between here and BEAR_YB, so the head is translated and not turned
export const BEAR_DROOP_FROM = 1.0; // the forward droop is one smooth bend between here and BEAR_YB (the belly and the leg roots stay put)
export const BEAR_TAIL_Y = 0.85; // tail nub height

// Uniform Catmull-Rom with clamped ends: the curve through the control points, sampled at samples + 1 positions.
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

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Snout lobe height at unit height y (0 outside its range) and its angular falloff about the front centre line (theta = pi / 2).
export function bearSnoutAt(y: number): number {
  const S = BEAR_SNOUT;
  if (y <= S.y0 || y >= S.y1) return 0;
  const u = Math.sin((Math.PI * (y - S.y0)) / (S.y1 - S.y0));
  return S.peak * u * u;
}
const lobe = (theta: number): number => (Math.sin(theta) > 0 ? Math.exp(-0.5 * ((theta - Math.PI / 2) / BEAR_SNOUT.sigma) ** 2) : 0);

// ---- neutral dense profile table (module level, computed once) ----
interface Table {
  n: number;
  y: Float64Array;
  rx: Float64Array; // half width
  zc: Float64Array; // ring centre offset along z (front)
  d: Float64Array; // half depth
  m: Float64Array; // snout lobe height
  yBottom: number;
  yTop: number;
}
let TABLE: Table | null = null;

function table(): Table {
  if (TABLE !== null) return TABLE;
  const dense = bearSpline(BEAR_PROFILE_KNOTS, BEAR_PROFILE_SAMPLES);
  // The parametric curve may overshoot y a hair at the ends; keep the strictly increasing run so lookups by y are well defined.
  const rows: number[][] = [];
  for (const p of dense) {
    if (rows.length === 0 || p[0]! > rows[rows.length - 1]![0]! + 1e-6) rows.push(p);
  }
  const at = (y: number): number[] => {
    let lo = 0;
    let hi = rows.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rows[mid]![0]! <= y) lo = mid;
      else hi = mid;
    }
    const a = rows[lo]!;
    const b = rows[hi]!;
    const t = (y - a[0]!) / (b[0]! - a[0]! || 1);
    return a.map((v, k) => v + (b[k]! - v) * t);
  };
  for (const extra of [BEAR_YB, BEAR_TAIL_Y]) {
    if (!rows.some((r) => Math.abs(r[0]! - extra) < 1e-9)) rows.push(at(extra).map((v, k) => (k === 0 ? extra : v)));
    rows.sort((p, q) => p[0]! - q[0]!);
  }
  const n = rows.length;
  const t: Table = {
    n, y: new Float64Array(n), rx: new Float64Array(n), zc: new Float64Array(n), d: new Float64Array(n), m: new Float64Array(n),
    yBottom: rows[0]![0]!, yTop: rows[n - 1]![0]!,
  };
  for (let i = 0; i < n; i++) {
    const r = rows[i]!;
    t.y[i] = r[0]!;
    t.rx[i] = Math.max(0, r[1]!);
    t.zc[i] = (r[2]! + r[3]!) / 2;
    t.d[i] = Math.max(0, (r[2]! - r[3]!) / 2);
    t.m[i] = i === 0 || i === n - 1 ? 0 : bearSnoutAt(r[0]!);
  }
  TABLE = t;
  return t;
}

function lookup(y: number): { rx: number; zc: number; d: number; m: number } {
  const t = table();
  if (y <= t.y[0]!) return { rx: 0, zc: t.zc[0]!, d: 0, m: 0 };
  if (y >= t.y[t.n - 1]!) return { rx: 0, zc: t.zc[t.n - 1]!, d: 0, m: 0 };
  let lo = 0;
  let hi = t.n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t.y[mid]! <= y) lo = mid;
    else hi = mid;
  }
  const f = (y - t.y[lo]!) / (t.y[hi]! - t.y[lo]!);
  const mix = (a: Float64Array): number => a[lo]! + (a[hi]! - a[lo]!) * f;
  return { rx: mix(t.rx), zc: mix(t.zc), d: mix(t.d), m: bearSnoutAt(y) };
}

// Neutral half widths (x, z) at unit height y (z: the half depth of the ring, without the snout lobe).
export function bearNeutralHalf(y: number): [number, number] {
  const r = lookup(y);
  return [r.rx, r.d];
}
export const bearBodyRange = (): [number, number] => [table().yBottom, table().yTop];

// ---- shape parameters: weather and posture lean ----
export interface BearShape {
  s: number; // world units per unit (matched scale)
  fullness: number; // weather factor of the belly and shoulder radii only (the head keeps its size)
  lean: number; // posture tilt, radians (positive = the same sign as the old body rotation about z)
}
export const bearShapeOf = (p: Record<string, number>): BearShape => ({ s: p.s ?? BEAR_SCALE, fullness: p.fullness ?? 1, lean: p.lean ?? 0 });
export const bearShapeParams = (sh: BearShape): Record<string, number> => ({ s: sh.s, fullness: sh.fullness, lean: sh.lean });

export const bearMidWeight = (y: number): number => smooth(BEAR_MID_FROM, BEAR_MID_FULL, y) * (1 - smooth(BEAR_MID_OUT_FROM, BEAR_MID_OUT_TO, y));
export const bearRadiusFactor = (sh: BearShape, y: number): number => 1 + (sh.fullness - 1) * bearMidWeight(y);
// Ring of the weathered core at unit height y: half width, centre offset, half depth, snout lobe.
export function bearRing(sh: BearShape, y: number): { rx: number; zc: number; d: number; m: number } {
  const r = lookup(y);
  const f = bearRadiusFactor(sh, y);
  return { rx: r.rx * f, zc: r.zc, d: r.d * f, m: r.m };
}
export const bearHalf = (sh: BearShape, y: number): [number, number] => {
  const r = bearRing(sh, y);
  return [r.rx, r.d];
};
export const bearWorld = (sh: BearShape, p: readonly number[]): V3 => [sh.s * p[0]!, sh.s * p[1]!, sh.s * p[2]!];

// Spine angle weights (unit height y).
export const bearLeanAt = (sh: BearShape, y: number): number => sh.lean * smooth(BEAR_LEAN_FROM, BEAR_LEAN_PEAK, y) * (1 - smooth(BEAR_LEAN_BACK, BEAR_YB, y));
export const bearDroopWeight = (y: number): number => smooth(BEAR_DROOP_FROM, BEAR_YB, y);

// Point of a ring at angle theta (x = rx cos, z = zc + d sin, plus the snout lobe on the front half), unit space, in the ring's own frame.
export function bearRingPoint(r: { rx: number; zc: number; d: number; m: number }, theta: number): [number, number] {
  return [r.rx * Math.cos(theta), r.zc + r.d * Math.sin(theta) + r.m * lobe(theta)];
}

// ---- dense spine: ring axis points under lean and droop, arc length preserved ----
export interface BearSpineRing {
  centre: V3; // the spine axis point
  x: V3; // ring axes (unit vectors): x across, y along the spine, z front to back
  y: V3;
  z: V3;
}
export class BearSpine {
  readonly n: number;
  readonly uy: Float64Array; // unit heights of the dense samples
  readonly wy: Float64Array; // rest world heights
  readonly rx: Float64Array; // world half widths
  readonly zc: Float64Array; // world ring centre offsets
  readonly rz: Float64Array; // world half depths
  readonly sm: Float64Array; // world snout lobe heights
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
    this.zc = new Float64Array(t.n);
    this.rz = new Float64Array(t.n);
    this.sm = new Float64Array(t.n);
    this.phi = new Float64Array(t.n);
    this.dw = new Float64Array(t.n);
    this.cx = new Float64Array(t.n);
    this.cy = new Float64Array(t.n);
    this.cz = new Float64Array(t.n);
    for (let i = 0; i < t.n; i++) {
      const y = t.y[i]!;
      const f = bearRadiusFactor(shape, y);
      this.wy[i] = shape.s * y;
      this.rx[i] = shape.s * t.rx[i]! * f;
      this.zc[i] = shape.s * t.zc[i]!;
      this.rz[i] = shape.s * t.d[i]! * f;
      this.sm[i] = shape.s * t.m[i]!;
      this.phi[i] = bearLeanAt(shape, y);
      this.dw[i] = bearDroopWeight(y);
    }
    this.iPivot = t.y.findIndex((v) => Math.abs(v - BEAR_YB) < 1e-9);
    this.integrate(0);
  }

  // Integrate the axis for a head angle theta (forward droop about x, radians). Each segment keeps its rest length.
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
  // Highest y of the rest or bent body (the crown pole, with its ring offset).
  top(): number {
    const i = this.n - 1;
    const f = this.frame(i, this.cachedTheta === this.cachedTheta ? this.cachedTheta : 0);
    return f.centre[1] + f.z[1] * this.zc[i]!;
  }
}

// Spine facts for the scene description (pivot of the head group at head angle theta, top of the body).
export function bearSpineFacts(sh: BearShape, theta: number): { pivot: V3; top: number } {
  const sp = new BearSpine(sh);
  sp.integrate(theta);
  return { pivot: sp.pivot(), top: sp.top() };
}

// Position of the tail nub: on the back of the weathered, leaned body at unit height BEAR_TAIL_Y, `out` units behind the surface.
export function bearTailCentre(sh: BearShape, out: number): V3 {
  const sp = new BearSpine(sh);
  const i = sp.indexAt(BEAR_TAIL_Y);
  const f = sp.frame(i, 0);
  const back = sp.rz[i]! - sp.zc[i]! + out * sh.s; // distance behind the axis along the ring z
  return [f.centre[0] - f.z[0] * back, f.centre[1] - f.z[1] * back, f.centre[2] - f.z[2] * back];
}

// ---- the continuous surface mesh (the only tessellated bear surface; buffers are allocated once and rewritten in place) ----
export interface BearTessellation {
  rings: number; // including the two pole rings
  sides: number; // a multiple of 4, so a vertex sits on the front centre line (the snout lobe)
}
// Chosen by measurement (see bear-body.test.ts): the least mesh that keeps the polygon error of the profile small.
export const BEAR_TESSELLATION: BearTessellation = { rings: 54, sides: 48 };

// Greedy chord refinement on the outline of the weathered core (the half width, the front and back extents and the lobe): returns dense indices,
// poles first and last. The weather moves the radii, so the rings are placed on the weathered outline of the shape that is drawn.
export function bearRingIndices(count: number, shape: BearShape = { s: 1, fullness: 1, lean: 0 }): number[] {
  const t = table();
  const arrays: Float64Array[] = [new Float64Array(t.n), new Float64Array(t.n), new Float64Array(t.n), new Float64Array(t.n)];
  for (let i = 0; i < t.n; i++) {
    const f = bearRadiusFactor(shape, t.y[i]!);
    arrays[0]![i] = t.rx[i]! * f;
    arrays[1]![i] = t.zc[i]! + t.d[i]! * f + t.m[i]!;
    arrays[2]![i] = t.zc[i]! - t.d[i]! * f;
    arrays[3]![i] = t.m[i]! * 2;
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
  idx.push(t.y.findIndex((v) => Math.abs(v - BEAR_YB) < 1e-9));
  idx.sort((p, q) => p - q);
  while (idx.length < count) {
    let worst = -1;
    let wi = -1;
    for (let a = 0; a + 1 < idx.length; a++) {
      for (let i = idx[a]! + 1; i < idx[a + 1]!; i++) {
        let e = 0;
        for (const r of arrays) e = Math.max(e, dev(r, i, idx[a]!, idx[a + 1]!));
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
  private readonly th: Float64Array;
  private readonly lb: Float64Array;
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
    this.th = new Float64Array(S);
    this.lb = new Float64Array(S);
    this.cs = new Float64Array(S);
    this.sn = new Float64Array(S);
    for (let j = 0; j < S; j++) {
      this.th[j] = (2 * Math.PI * j) / S;
      this.lb[j] = lobe(this.th[j]!);
      this.cs[j] = Math.cos(this.th[j]!);
      this.sn[j] = Math.sin(this.th[j]!);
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
    const pole = (o: number, i: number): void => {
      const f = sp.frame(i, theta);
      const z = sp.zc[i]!;
      P[o] = (f.centre[0] + f.z[0] * z) / k;
      P[o + 1] = (f.centre[1] + f.z[1] * z) / k;
      P[o + 2] = (f.centre[2] + f.z[2] * z) / k;
    };
    pole(0, this.ring[0]!);
    for (let r = 0; r < R; r++) {
      const i = this.ring[r + 1]!;
      const f = sp.frame(i, theta);
      const rx = sp.rx[i]! * this.push;
      const rz = sp.rz[i]! * this.push;
      const zc = sp.zc[i]!;
      const m = sp.sm[i]!;
      for (let j = 0; j < S; j++) {
        const a = rx * this.cs[j]!;
        const b = zc + rz * this.sn[j]! + m * this.lb[j]!;
        const o = (1 + r * S + j) * 3;
        P[o] = (f.centre[0] + f.x[0] * a + f.z[0] * b) / k;
        P[o + 1] = (f.centre[1] + f.x[1] * a + f.z[1] * b) / k;
        P[o + 2] = (f.centre[2] + f.x[2] * a + f.z[2] * b) / k;
      }
    }
    pole((this.vertexCount - 1) * 3, this.ring[this.ring.length - 1]!);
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
// Front surface z at (x, y): the ring point whose x matches (theta from the cosine), unit space.
export function bearFrontZ(sh: BearShape, x: number, y: number): number {
  const r = bearRing(sh, y);
  if (r.rx <= 1e-9) return r.zc;
  const theta = Math.acos(Math.max(-1, Math.min(1, x / r.rx)));
  return bearRingPoint(r, theta)[1];
}
// Front point (+z) of the weathered core seen along -z through (x, y), unit space, and its outward unit normal (from the gradient of z(x, y)).
export function bearFront(sh: BearShape, x: number, y: number): { p: V3; n: V3 } {
  const e = 1e-3;
  const dzdx = (bearFrontZ(sh, x + e, y) - bearFrontZ(sh, x - e, y)) / (2 * e);
  const dzdy = (bearFrontZ(sh, x, y + e) - bearFrontZ(sh, x, y - e)) / (2 * e);
  const l = Math.hypot(dzdx, dzdy, 1);
  return { p: [x, y, bearFrontZ(sh, x, y)], n: [-dzdx / l, -dzdy / l, 1 / l] };
}

// ---- face data (unit space, rest pose) ----
// Ears: short, rounded, set at the upper corners of the head so the outer edge stays inside the shoulder line, and tilted only a little outward.
export const BEAR_EAR = { x: 0.47, y: 2.66, z: -0.1, r: [0.2, 0.19, 0.1] as V3, tilt: 0.3 } as const; // right ear; the left mirrors x and the tilt
export const BEAR_INNER_EAR = { x: 0.45, y: 2.65, r: 0.115, lift: 0.012, thick: 0.02 } as const; // felt patch on the ear front
// Muzzle: a lighter patch that follows the snout lobe, a shallow cap lying on it (not an ellipsoid under the skin).
export const BEAR_MUZZLE = { y: 2.08, r: [0.44, 0.32, 0.2] as V3, lift: 0.02 } as const;
// Nose (downsized) on the snout top, mouth crease (philtrum and two smile curves) a short step below it.
export const BEAR_NOSE = { y: 2.26, r: [0.13, 0.085, 0.1] as V3, stand: 0.055 } as const;
export const BEAR_MOUTH = { top: 2.2, y: 2.0, halfWidth: 0.2, curl: 0.04, radius: 0.016 } as const;
export const BEAR_EYE = { x: 0.3, y: 2.46, r: 0.128, irisR: 0.1, pupilR: 0.052, look: 0 } as const;
export const BEAR_SOCKET = { radiusMult: 1.32, depth: 0.03, dark: 0.16 } as const; // fur-tone recess ring around each eye (a darker shade of the body colour)
export const BEAR_TAIL = { z: 0.14, r: 0.17 } as const; // nub radius; z: how far the centre sits behind the back surface
