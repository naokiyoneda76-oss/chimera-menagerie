// Fukuoka owl: one continuous rounded body with the head embedded in it, surface decals (face discs, eye layers) that follow that surface,
// and the weather / droop / head-roll deformation of it. Pure TypeScript: no three.js, no DOM, no clock, no randomness.
//
// Source of the shape (read only, nothing merged or copied as code): the fresh-owl of #84 (pichon/fresh-zoo, bfc539e). Its body is the exponential
// smooth union (k = 17) of two ellipsoids, a belly (centre y 1.24, semi axes 1.22 / 1.22 / 1.08) and a head dome (centre y 1.62, semi axes
// 1.05 / 1.02 / 0.93). That field is ported below (`owlEggField`) and the effective cross-section is its zero level set, found by bisection, not
// the ellipsoid semi axes. Ring half widths are measured along x and z; at every other angle the section is an ellipse to 2e-5 of the height.
// Lengths in the "unit" space below are #84 units (ground y = 0, the ear tuft tip tops out at 3.02). The world scale is `OWL_SCALE`.

export type V3 = [number, number, number];

// ---- #84 body field (ported, pure) ----
const FIELD_K = 17;
const FIELD_MARGIN = 7.5 / FIELD_K;
const EGG: readonly { c: V3; r: V3 }[] = [
  { c: [0, 1.24, 0], r: [1.22, 1.22, 1.08] },
  { c: [0, 1.62, 0], r: [1.05, 1.02, 0.93] },
];

function ellipsoidDist(e: { c: V3; r: V3 }, x: number, y: number, z: number): number {
  const px = x - e.c[0];
  const py = y - e.c[1];
  const pz = z - e.c[2];
  const [a, b, d] = e.r;
  const k0 = Math.hypot(px / a, py / b, pz / d);
  const k1 = Math.hypot(px / (a * a), py / (b * b), pz / (d * d));
  if (k1 < 1e-9) return -Math.min(a, b, d);
  return (k0 * (k0 - 1)) / k1;
}

// Smooth-union field value: negative inside, zero on the surface. Same bounding-box rule as #84 (a point outside a primitive's box, grown by the
// field margin, gets no contribution from it).
export function owlEggField(x: number, y: number, z: number): number {
  let sum = 0;
  for (const e of EGG) {
    const m = Math.max(...e.r) + FIELD_MARGIN;
    if (Math.abs(x - e.c[0]) > m || Math.abs(y - e.c[1]) > m || Math.abs(z - e.c[2]) > m) continue;
    sum += Math.exp(-FIELD_K * ellipsoidDist(e, x, y, z));
  }
  return sum > 0 ? Math.min(FIELD_MARGIN, -Math.log(sum) / FIELD_K) : FIELD_MARGIN;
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
export const OWL_YB = 1.25; // ring at the head group origin: nothing above it bends, so the head above is rigid
export const OWL_ROLL_Y = 1.69; // #85: centre of the head tilt
export const OWL_ROLL_FROM = 1.32; // #85: head tilt weight smoothstep(1.32, 2.27, y)
export const OWL_ROLL_TO = 2.27;
export const OWL_FRAMING_TIP = { y: 2.92, r: 0.1 } as const; // the tip of the original #84 outer tuft (end point y, end radius): the owl's stage framing keeps this reference height
export const OWL_TUFT_TIP_TOP = OWL_FRAMING_TIP.y + OWL_FRAMING_TIP.r; // highest point of the original long tuft. Only the scale reference now: the polished tufts are shorter and end below it
export const OWL_NEUTRAL_HEIGHT = 3.1616; // world height of the L58 owl at bulk 1 / neutral posture (its framing.height), so the stage framing is unchanged
export const OWL_SCALE = OWL_NEUTRAL_HEIGHT / OWL_TUFT_TIP_TOP; // world units per #84 unit (matched scale; unchanged by the tuft polish, so the body keeps its size)
export const OWL_BELLY_FROM = 1.15; // posture height and wilt width apply to the belly: full below this, none above BELLY_TO (the head keeps the #84 shape)
export const OWL_BELLY_TO = 1.6;
export const OWL_WEATHER_RESPONSE = 0.5; // share of (bulk x posture width - 1) that reaches the mid-spine radii
export const OWL_LEAN_FROM = 0.08;
export const OWL_LEAN_PEAK = 0.72;
export const OWL_LEAN_BACK = 0.8; // the lean is straightened again between here and OWL_YB, so the head is translated and not turned
export const OWL_DROOP_FROM = 0.65;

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
  const yBottom = bisect((m) => owlEggField(0, m, 0) < 0, 1.24, -1);
  const yTop = bisect((m) => owlEggField(0, m, 0) < 0, 1.62, 3);
  const ys: number[] = [];
  for (let i = 0; i < TABLE_COSINE_SAMPLES; i++) ys.push(yBottom + ((yTop - yBottom) * (1 - Math.cos((Math.PI * i) / (TABLE_COSINE_SAMPLES - 1)))) / 2);
  for (const extra of [OWL_YB, OWL_ROLL_Y]) if (!ys.some((v) => Math.abs(v - extra) < 1e-9)) ys.push(extra);
  ys.sort((a, b) => a - b);
  const n = ys.length;
  const y = Float64Array.from(ys);
  const u = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const yy = y[i]!;
    const rx = bisect((m) => owlEggField(m, yy, 0) < 0, 0, 3);
    const rz = bisect((m) => owlEggField(0, yy, m) < 0, 0, 3);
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

// Neutral effective half widths (x, z) of the #84 body at unit height y.
export function owlNeutralHalf(y: number): [number, number] {
  const t = table();
  return [Math.sqrt(Math.max(0, hermite(t, t.u, t.su, y))), Math.sqrt(Math.max(0, hermite(t, t.w, t.sw, y)))];
}
export const owlBodyRange = (): [number, number] => [table().yBottom, table().yTop];

// ---- shape parameters: weather, posture, wilt, lean ----
export interface OwlShape {
  s: number; // world units per unit (matched scale)
  my: number; // belly height factor: posture height x wilt squash
  fullness: number; // weather factor of the mid-spine radii
  mx: number; // wilt width factor of the belly
  lean: number; // posture tilt, radians (positive = the same sign as the old body rotation about z)
}
export const owlShapeOf = (p: Record<string, number>): OwlShape => ({ s: p.s ?? OWL_SCALE, my: p.my ?? 1, fullness: p.fullness ?? 1, mx: p.mx ?? 1, lean: p.lean ?? 0 });
export const owlShapeParams = (sh: OwlShape): Record<string, number> => ({ s: sh.s, my: sh.my, fullness: sh.fullness, mx: sh.mx, lean: sh.lean });

// Mid-spine weight: 0 at the base, 1 over the belly, 0 again at the head.
export const owlMidWeight = (y: number): number => smooth(0.3, 0.8, y) * (1 - smooth(1.1, 1.6, y));
export const owlBellyWeight = (y: number): number => 1 - smooth(OWL_BELLY_FROM, OWL_BELLY_TO, y);
// Polish round 1, neck read: a shallow waist where the head dome meets the trunk (a contour break, 8% of the radius, with a 2.5% fuller shoulder just below
// it), so the head no longer fuses with the body. A smooth bell, not a ring or a joint; every consumer (surface, decals, wings) uses it through owlHalf.
export const OWL_NECK = { y: 1.42, sigma: 0.13, depth: 0.08, shoulderY: 1.1, shoulderSigma: 0.2, shoulder: 0.025 } as const;
export const owlNeckFactor = (y: number): number =>
  1 - OWL_NECK.depth * Math.exp(-0.5 * ((y - OWL_NECK.y) / OWL_NECK.sigma) ** 2) + OWL_NECK.shoulder * Math.exp(-0.5 * ((y - OWL_NECK.shoulderY) / OWL_NECK.shoulderSigma) ** 2);
export const owlRadiusFactor = (sh: OwlShape, y: number): number => (1 + (sh.fullness - 1) * owlMidWeight(y)) * (1 + (sh.mx - 1) * owlBellyWeight(y)) * owlNeckFactor(y);
// Half widths (x, z) of the weathered body, unit space.
export function owlHalf(sh: OwlShape, y: number): [number, number] {
  const [a, b] = owlNeutralHalf(y);
  const f = owlRadiusFactor(sh, y);
  return [a * f, b * f];
}

// World height of unit height y: the belly (below OWL_BELLY_FROM) is stretched by `my`, the head is only translated.
export function owlMapY(sh: OwlShape, y: number): number {
  const a = OWL_BELLY_FROM;
  const b = OWL_BELLY_TO;
  let integral: number; // integral of smoothstep(a, b, .) from 0 to y
  if (y <= a) integral = 0;
  else if (y >= b) integral = (b - a) / 2 + (y - b);
  else {
    const t = (y - a) / (b - a);
    integral = (b - a) * (t ** 3 - t ** 4 / 2);
  }
  return sh.s * (y + (sh.my - 1) * (y - integral));
}
export const owlWorld = (sh: OwlShape, p: V3): V3 => [sh.s * p[0], owlMapY(sh, p[1]), sh.s * p[2]];

// Spine angle weights (unit height y).
export const owlLeanAt = (sh: OwlShape, y: number): number => sh.lean * smooth(OWL_LEAN_FROM, OWL_LEAN_PEAK, y) * (1 - smooth(OWL_LEAN_BACK, OWL_YB, y));
export const owlDroopWeight = (y: number): number => smooth(OWL_DROOP_FROM, OWL_YB, y);
export const owlRollWeight = (y: number): number => smooth(OWL_ROLL_FROM, OWL_ROLL_TO, y);

// ---- dense spine: ring centres under lean and droop, arc length preserved ----
export interface OwlSpineRing {
  centre: V3;
  x: V3; // ring axes (unit vectors): x across, y along the spine, z front to back
  y: V3;
  z: V3;
}
export class OwlSpine {
  readonly n: number;
  readonly uy: Float64Array; // unit heights of the dense samples
  readonly wy: Float64Array; // rest world heights
  readonly rx: Float64Array; // world half widths
  readonly rz: Float64Array;
  readonly phi: Float64Array; // lean angle (about z) per sample
  readonly dw: Float64Array; // droop weight per sample
  readonly rw: Float64Array; // head roll weight per sample
  readonly iPivot: number;
  readonly iRoll: number;
  readonly cx: Float64Array;
  readonly cy: Float64Array;
  readonly cz: Float64Array;
  readonly shape: OwlShape;
  private cachedTheta = Number.NaN;

  constructor(shape: OwlShape) {
    this.shape = shape;
    const t = table();
    this.n = t.n;
    this.uy = t.y;
    this.wy = new Float64Array(t.n);
    this.rx = new Float64Array(t.n);
    this.rz = new Float64Array(t.n);
    this.phi = new Float64Array(t.n);
    this.dw = new Float64Array(t.n);
    this.rw = new Float64Array(t.n);
    this.cx = new Float64Array(t.n);
    this.cy = new Float64Array(t.n);
    this.cz = new Float64Array(t.n);
    for (let i = 0; i < t.n; i++) {
      const y = t.y[i]!;
      const f = owlRadiusFactor(shape, y);
      this.wy[i] = owlMapY(shape, y);
      this.rx[i] = shape.s * Math.sqrt(Math.max(0, t.u[i]!)) * f;
      this.rz[i] = shape.s * Math.sqrt(Math.max(0, t.w[i]!)) * f;
      this.phi[i] = owlLeanAt(shape, y);
      this.dw[i] = owlDroopWeight(y);
      this.rw[i] = owlRollWeight(y);
    }
    this.iPivot = t.y.findIndex((v) => Math.abs(v - OWL_YB) < 1e-9);
    this.iRoll = t.y.findIndex((v) => Math.abs(v - OWL_ROLL_Y) < 1e-9);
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
  frame(i: number, theta: number): OwlSpineRing {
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
  rollCentre(): V3 {
    return [this.cx[this.iRoll]!, this.cy[this.iRoll]!, this.cz[this.iRoll]!];
  }
  // Highest y of the rest or bent body (ring centres; the poles are points).
  top(): number {
    return this.cy[this.n - 1]!;
  }
}

// Spine facts for the scene description (pivot of the head group at head angle theta, top of the body).
export function owlSpineFacts(sh: OwlShape, theta: number): { pivot: V3; top: number; restPivotY: number } {
  const sp = new OwlSpine(sh);
  sp.integrate(theta);
  return { pivot: sp.pivot(), top: sp.top(), restPivotY: sp.wy[sp.iPivot]! };
}

// ---- the continuous surface mesh (the only tessellated owl surface; buffers are allocated once and rewritten in place) ----
export interface OwlTessellation {
  rings: number; // including the two pole rings
  sides: number;
}
// Chosen by measurement (see owl-body.test.ts): 24 rings (22 full rings and two poles) x 30 sides = 662 vertices, 1320 triangles.
export const OWL_TESSELLATION: OwlTessellation = { rings: 24, sides: 30 };

// Greedy chord refinement on the neutral outline (both half widths): returns dense indices, poles first and last.
export function owlRingIndices(count: number): number[] {
  const t = table();
  const rx = new Float64Array(t.n);
  const rz = new Float64Array(t.n);
  for (let i = 0; i < t.n; i++) {
    const f = owlNeckFactor(t.y[i]!); // the waist is part of the neutral outline the rings must resolve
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

// Rotation of p about the z axis through c.
function rollAbout(out: Float32Array | number[], o: number, px: number, py: number, pz: number, c: V3, a: number, k: number): void {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const dx = px - c[0];
  const dy = py - c[1];
  out[o] = (c[0] + ca * dx - sa * dy) / k;
  out[o + 1] = (c[1] + sa * dx + ca * dy) / k;
  out[o + 2] = pz / k;
}

export class OwlSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly spine: OwlSpine;
  private readonly ring: number[]; // dense indices of the rings
  private readonly sides: number;
  private readonly cs: Float64Array;
  private readonly sn: Float64Array;
  private readonly push: number;
  private readonly k: number;
  private worldPivot: V3 = [0, 0, 0];

  // k: the mesh is scaled by k in the scene (world = k x local); positions are written in local units.
  constructor(shape: OwlShape, k: number, tess: OwlTessellation = OWL_TESSELLATION) {
    this.k = k;
    this.spine = new OwlSpine(shape);
    this.ring = owlRingIndices(tess.rings);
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
    this.update(0, 0);
  }

  get pivot(): V3 {
    return this.worldPivot;
  }

  // theta: head angle (forward, about x); roll: head tilt amplitude (about z, full weight). Rewrites positions and normals in place.
  update(theta: number, roll: number): void {
    const sp = this.spine;
    sp.integrate(theta);
    this.worldPivot = sp.pivot();
    const S = this.sides;
    const P = this.positions;
    const rc = sp.rollCentre();
    const k = this.k;
    const R = this.ring.length - 2;
    const put = (o: number, x: number, y: number, z: number, psi: number): void => {
      if (psi === 0) {
        P[o] = x / k;
        P[o + 1] = y / k;
        P[o + 2] = z / k;
      } else rollAbout(P, o, x, y, z, rc, psi, k);
    };
    const c0 = sp.frame(this.ring[0]!, theta).centre;
    put(0, c0[0], c0[1], c0[2], roll * sp.rw[this.ring[0]!]!);
    for (let r = 0; r < R; r++) {
      const i = this.ring[r + 1]!;
      const f = sp.frame(i, theta);
      const rx = sp.rx[i]! * this.push;
      const rz = sp.rz[i]! * this.push;
      const psi = roll * sp.rw[i]!;
      for (let j = 0; j < S; j++) {
        const a = rx * this.cs[j]!;
        const b = rz * this.sn[j]!;
        put(
          (1 + r * S + j) * 3,
          f.centre[0] + f.x[0] * a + f.z[0] * b,
          f.centre[1] + f.x[1] * a + f.z[1] * b,
          f.centre[2] + f.x[2] * a + f.z[2] * b,
          psi,
        );
      }
    }
    const iT = this.ring[this.ring.length - 1]!;
    const cT = sp.frame(iT, theta).centre;
    put((this.vertexCount - 1) * 3, cT[0], cT[1], cT[2], roll * sp.rw[iT]!);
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

// ---- tufts (#84: two flat tapered tubes per side, a Catmull-Rom spine with per-point radius) ----
// Uniform Catmull-Rom with clamped ends, as #84's spline(); a curve through the control points sampled at `samples` + 1 positions.
export function owlSpline(ctrl: readonly (readonly number[])[], samples: number): number[][] {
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
// (x, y, z, radius) control points of the right tuft (left mirrors x). Outer plume, then inner plume.
// Polish round 1: the #84 tufts ran out to a thin point at 45 degrees (demon horns). These are short, close to upright (about 28 degrees outward) feather
// plumes: broad, the outer one ends in a rounded tip of radius 0.2 and the shorter inner one, in front of it, in a rounded tip of radius 0.1.
export const OWL_TUFT_CONTROL: readonly (readonly (readonly [number, number, number, number])[])[] = [
  [[0.44, 2.36, -0.05, 0.27], [0.53, 2.5, -0.02, 0.26], [0.6, 2.62, 0.0, 0.2]],
  [[0.5, 2.4, 0.14, 0.13], [0.57, 2.5, 0.17, 0.12], [0.62, 2.58, 0.18, 0.1]],
];
export const OWL_TUFT_FLAT = 0.4; // z squash of a tuft
export const OWL_TUFT_SAMPLES = 16;
export function owlTuft(plume: number): { points: V3[]; radius: number[] } {
  const samples = owlSpline(OWL_TUFT_CONTROL[plume]!.map((c) => [c[0], c[1], c[2], c[3]]), OWL_TUFT_SAMPLES);
  return { points: samples.map((p) => [p[0]!, p[1]!, p[2]!] as V3), radius: samples.map((p) => Math.max(0.001, p[3]!)) };
}

// ---- #84 beak and eyes (unit space) ----
// Round 2 beak: a hooked, laterally narrowed bill. Its root is sunk 0.06 into the face (no cone seat), it runs forward and curves down to a rounded tip.
// `length`: path scale, `drop`: how far the hook falls (share of the length), `radius`: the root radius.
export const OWL_BEAK_84 = { x: 0, y: 1.66, radius: 0.15, length: 0.44, drop: 0.62, off: -0.06, narrow: 0.82 } as const;
export const OWL_EYE_84 = { x: 0.37, y: 1.92, r: 0.3, irisR: 0.145, pupilR: 0.14 } as const;
// Polish round 1 face disc: two dished lobes (the floor sits on the surface, a raised feathered rim rises 0.045 around it and falls back to the surface at the
// outline), each with a darker ruff ring under it that is 9% wider; the bridge stays a soft patch. `dish` 1 = fully concave profile (owl-body.ts OwlDecal).
export const OWL_DISC_84 = { x: 0.4, y: 1.9, rx: 0.56, ry: 0.58, lobes: 9, lobeDepth: 0.05, rot: 0.3, base: 0.004, lift: 0.045, dish: 1, bridgeY: 1.78, bridgeRx: 0.28, bridgeRy: 0.4, bridgeLift: 0.014, ruff: 1.09, ruffLift: 0.012, eyeRaise: 0.032 } as const; // eyeRaise: the eye layers sit this much higher than in #84, clear of the rim inside the dish

// ---- analytic surface of the weathered body, for placement and projection of surface details ----
function surfaceF(sh: OwlShape, x: number, y: number, z: number): number {
  const [hx, hz] = owlHalf(sh, y);
  if (hx <= 1e-9) return 1e3;
  return (x / hx) ** 2 + (z / hz) ** 2 - 1;
}
function surfaceGrad(sh: OwlShape, x: number, y: number, z: number): V3 {
  const e = 1e-4;
  const g: V3 = [
    surfaceF(sh, x + e, y, z) - surfaceF(sh, x - e, y, z),
    surfaceF(sh, x, y + e, z) - surfaceF(sh, x, y - e, z),
    surfaceF(sh, x, y, z + e) - surfaceF(sh, x, y, z - e),
  ];
  const l = Math.hypot(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
}
// Front point (+z) of the weathered body seen along -z through (x, y), unit space, and its outward unit normal.
export function owlFront(sh: OwlShape, x: number, y: number): { p: V3; n: V3 } {
  const [hx, hz] = owlHalf(sh, y);
  const q = 1 - (x / hx) ** 2;
  const z = hz * Math.sqrt(Math.max(0, q));
  return { p: [x, y, z], n: surfaceGrad(sh, x, y, z) };
}
function project(sh: OwlShape, p: V3): V3 {
  let [x, y, z] = p;
  for (let i = 0; i < 6; i++) {
    const f = surfaceF(sh, x, y, z);
    const e = 1e-4;
    const gx = (surfaceF(sh, x + e, y, z) - surfaceF(sh, x - e, y, z)) / (2 * e);
    const gy = (surfaceF(sh, x, y + e, z) - surfaceF(sh, x, y - e, z)) / (2 * e);
    const gz = (surfaceF(sh, x, y, z + e) - surfaceF(sh, x, y, z - e)) / (2 * e);
    const g2 = gx * gx + gy * gy + gz * gz || 1;
    x -= (f * gx) / g2;
    y -= (f * gy) / g2;
    z -= (f * gz) / g2;
  }
  return [x, y, z];
}

// ---- surface decals: a puffy felt patch that follows the body (the #84 decal construction) ----
export interface OwlDecalSpec {
  cx: number; // centre on the front surface, unit space
  cy: number;
  rx: number;
  ry: number;
  rot: number; // in-plane rotation
  lobes: number; // scalloped outline: number of lobes (0 = ellipse) and their relative depth
  lobeDepth: number;
  base: number; // lift above the surface at the rim, and the extra puffiness at the centre
  lift: number;
  shiftX: number; // in-plane shift of the whole outline (eye gaze)
  shiftY: number;
  rings: number;
  segs: number;
  skin: number; // 1 = follows the head tilt per vertex (face discs); 0 = rigid (eye layers)
  dish: number; // 0 = a convex felt patch (highest in the middle); 1 = a dish (floor at `base`, a raised rim of `lift` at 80% of the radius, back to `base` at the outline)
}
export const OWL_DECAL_DEFAULT: OwlDecalSpec = { cx: 0, cy: 0, rx: 0.1, ry: 0.1, rot: 0, lobes: 0, lobeDepth: 0, base: 0.004, lift: 0.02, shiftX: 0, shiftY: 0, rings: 6, segs: 36, skin: 0, dish: 0 };
export const owlDecalSpecOf = (p: Record<string, number>): OwlDecalSpec => {
  const d = OWL_DECAL_DEFAULT;
  return {
    cx: p.cx ?? d.cx, cy: p.cy ?? d.cy, rx: p.rx ?? d.rx, ry: p.ry ?? d.ry, rot: p.rot ?? d.rot, lobes: p.lobes ?? d.lobes, lobeDepth: p.lobeDepth ?? d.lobeDepth,
    base: p.base ?? d.base, lift: p.lift ?? d.lift, shiftX: p.shiftX ?? d.shiftX, shiftY: p.shiftY ?? d.shiftY, rings: p.rings ?? d.rings, segs: p.segs ?? d.segs, skin: p.skin ?? d.skin, dish: p.dish ?? d.dish,
  };
};

// Centre of a decal in head-group coordinates (world units, relative to the rest pivot): where the part is positioned.
export function owlDecalCentre(sh: OwlShape, d: OwlDecalSpec): V3 {
  const f = owlFront(sh, d.cx, d.cy);
  const n = f.n;
  const h = d.base + d.lift;
  const w = owlWorld(sh, [f.p[0] + n[0] * h, f.p[1] + n[1] * h, f.p[2] + n[2] * h]);
  return [w[0], w[1] - owlMapY(sh, OWL_YB), w[2]];
}

export class OwlDecal {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  readonly centre: V3;
  readonly shape: OwlShape;
  readonly spec: OwlDecalSpec;
  private readonly rest: Float32Array; // head-group coordinates, world units
  private readonly rw: Float32Array; // roll weight per vertex
  private readonly rest_n: Float32Array;
  private readonly skin: boolean;
  private readonly rc: V3;

  constructor(shape: OwlShape, spec: OwlDecalSpec) {
    this.shape = shape;
    this.spec = spec;
    const sh = shape;
    const d = spec;
    const front = owlFront(sh, d.cx, d.cy);
    const nn = front.n;
    let upx = 0;
    let upy = 1;
    let upz = 0;
    const dd = upx * nn[0] + upy * nn[1] + upz * nn[2];
    upx -= nn[0] * dd;
    upy -= nn[1] * dd;
    upz -= nn[2] * dd;
    const ul = Math.hypot(upx, upy, upz) || 1;
    const t2: V3 = [upx / ul, upy / ul, upz / ul];
    const t1: V3 = [t2[1] * nn[2] - t2[2] * nn[1], t2[2] * nn[0] - t2[0] * nn[2], t2[0] * nn[1] - t2[1] * nn[0]];
    const count = 1 + d.rings * d.segs;
    this.vertexCount = count;
    this.rest = new Float32Array(count * 3);
    this.rest_n = new Float32Array(count * 3);
    this.rw = new Float32Array(count);
    this.positions = new Float32Array(count * 3);
    this.normals = new Float32Array(count * 3);
    const pivotY = owlMapY(sh, OWL_YB);
    const place = (v: number, u: number, w: number, h: number): void => {
      const c = Math.cos(d.rot);
      const s = Math.sin(d.rot);
      const uu = u * c - w * s + d.shiftX;
      const vv = u * s + w * c + d.shiftY;
      const q = project(sh, [front.p[0] + t1[0] * uu + t2[0] * vv, front.p[1] + t1[1] * uu + t2[1] * vv, front.p[2] + t1[2] * uu + t2[2] * vv]);
      const g = surfaceGrad(sh, q[0], q[1], q[2]);
      const wp = owlWorld(sh, [q[0] + g[0] * h, q[1] + g[1] * h, q[2] + g[2] * h]);
      this.rest[v * 3] = wp[0];
      this.rest[v * 3 + 1] = wp[1] - pivotY;
      this.rest[v * 3 + 2] = wp[2];
      this.rest_n[v * 3] = g[0];
      this.rest_n[v * 3 + 1] = g[1];
      this.rest_n[v * 3 + 2] = g[2];
      this.rw[v] = owlRollWeight(q[1]);
    };
    const profile = (rho: number): number => {
      const puff = Math.pow(Math.max(0, 1 - rho * rho * rho), 0.45);
      const rim = smooth(0, 0.8, rho) * (1 - smooth(0.8, 1, rho));
      return (1 - d.dish) * puff + d.dish * rim;
    };
    place(0, 0, 0, d.base + d.lift * profile(0));
    for (let r = 1; r <= d.rings; r++) {
      const rho = r / d.rings;
      const h = d.base + d.lift * profile(rho);
      for (let s = 0; s < d.segs; s++) {
        const t = (s / d.segs) * Math.PI * 2;
        const g = 1 + d.lobeDepth * Math.cos(d.lobes * t);
        place(1 + (r - 1) * d.segs + s, Math.cos(t) * g * d.rx * rho, Math.sin(t) * g * d.ry * rho, h);
      }
    }
    const tri: number[] = [];
    for (let s = 0; s < d.segs; s++) tri.push(0, 1 + s, 1 + ((s + 1) % d.segs));
    for (let r = 1; r < d.rings; r++) {
      const a = 1 + (r - 1) * d.segs;
      const b = 1 + r * d.segs;
      for (let s = 0; s < d.segs; s++) {
        const s2 = (s + 1) % d.segs;
        tri.push(a + s, b + s, b + s2, a + s, b + s2, a + s2);
      }
    }
    this.indices = Uint16Array.from(tri);
    if (d.dish > 0) {
      // A dished patch must be lit by its own slope (not the body normal), or the rim and the floor would read flat: area-weighted face normals of the
      // rest mesh, turned to the side of the surface normal.
      const acc = new Float64Array(count * 3);
      for (let t = 0; t < tri.length; t += 3) {
        const a = tri[t]! * 3;
        const b = tri[t + 1]! * 3;
        const c = tri[t + 2]! * 3;
        const ux = this.rest[b]! - this.rest[a]!, uy = this.rest[b + 1]! - this.rest[a + 1]!, uz = this.rest[b + 2]! - this.rest[a + 2]!;
        const vx = this.rest[c]! - this.rest[a]!, vy = this.rest[c + 1]! - this.rest[a + 1]!, vz = this.rest[c + 2]! - this.rest[a + 2]!;
        const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
        for (const o of [a, b, c]) {
          acc[o] = acc[o]! + fx;
          acc[o + 1] = acc[o + 1]! + fy;
          acc[o + 2] = acc[o + 2]! + fz;
        }
      }
      for (let v = 0; v < count; v++) {
        const o = v * 3;
        let nx = acc[o]!, ny = acc[o + 1]!, nz = acc[o + 2]!;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        const sgn = nx * this.rest_n[o]! + ny * this.rest_n[o + 1]! + nz * this.rest_n[o + 2]! < 0 ? -1 : 1;
        this.rest_n[o] = nx * sgn;
        this.rest_n[o + 1] = ny * sgn;
        this.rest_n[o + 2] = nz * sgn;
      }
    }
    this.centre = owlDecalCentre(sh, d);
    this.skin = d.skin !== 0;
    this.rc = [0, owlMapY(sh, OWL_ROLL_Y) - pivotY, 0];
    this.update(0);
  }

  // Positions relative to the part (whose position is `centre`). roll = head tilt amplitude; only skinned decals follow it.
  update(roll: number): void {
    const c = this.centre;
    for (let v = 0; v < this.vertexCount; v++) {
      const o = v * 3;
      const a = this.skin ? roll * this.rw[v]! : 0;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const dx = this.rest[o]! - this.rc[0];
      const dy = this.rest[o + 1]! - this.rc[1];
      this.positions[o] = this.rc[0] + ca * dx - sa * dy - c[0];
      this.positions[o + 1] = this.rc[1] + sa * dx + ca * dy - c[1];
      this.positions[o + 2] = this.rest[o + 2]! - c[2];
      const nx = this.rest_n[o]!;
      const ny = this.rest_n[o + 1]!;
      this.normals[o] = ca * nx - sa * ny;
      this.normals[o + 1] = sa * nx + ca * ny;
      this.normals[o + 2] = this.rest_n[o + 2]!;
    }
  }
}

// ---- lofts on the spine: folded wing tiers, chest bib and throat ruff (owl only) ----
// A loft is a thick lens-like form lofted on the same ring frames as the body surface, so it follows the weather, the posture lean and the wilt droop bend
// and needs no joint. Its outline is an angular band around the body (centre angle `axis0` at `top`, `axis1` at `bottom`, half width `half` x d(s), with d = 0 at
// both ends); its height above the surface grows with the width, and its edge ends `sink` below the surface plus `lift`, so a tier can rest on the tier under it
// and a plain loft (lift 0) grows out of the body with no seam or stick-on rim. Angles: 0 = the body side (+x), pi / 2 = the front, negative = toward the back.
export interface OwlLoftSpec {
  top: number; // unit space heights
  bottom: number;
  rows: number;
  cols: number;
  half: number; // angular half width at the widest, radians
  axis0: number; // angle of the axis at the top and at the bottom
  axis1: number;
  thick: number; // largest height above the edge (unit space)
  sink: number;
  lift: number; // height of the edge above the body surface (a tier resting on the one below)
  round: number; // taper exponent toward the bottom of a wing (lens 0): small = blunt, large = pointed
  lens: number; // 1 = symmetric lens (patches), 0 = wing teardrop
}
export const OWL_WING: OwlLoftSpec = { top: 1.28, bottom: 0.4, rows: 18, cols: 13, half: 0.82, axis0: -0.1, axis1: -0.95, thick: 0.22, sink: 0.012, lift: 0, round: 0.7, lens: 0 };
export const owlLoftSpecOf = (p: Record<string, number>): OwlLoftSpec => {
  const d = OWL_WING;
  return {
    top: p.top ?? d.top, bottom: p.bottom ?? d.bottom, rows: p.rows ?? d.rows, cols: p.cols ?? d.cols, half: p.half ?? d.half, axis0: p.axis0 ?? d.axis0, axis1: p.axis1 ?? d.axis1,
    thick: p.thick ?? d.thick, sink: p.sink ?? d.sink, lift: p.lift ?? d.lift, round: p.round ?? d.round, lens: p.lens ?? d.lens,
  };
};
export const owlLoftParams = (sp: Partial<OwlLoftSpec>): Record<string, number> => ({ ...owlLoftSpecOf({}), ...sp } as unknown as Record<string, number>);
const loftShape = (s: number, sp: OwlLoftSpec): number => (sp.lens !== 0 ? Math.pow(Math.sin(Math.PI * s), 0.6) : Math.pow(1 - s, sp.round) * Math.sqrt(smooth(0, 0.16, s))); // d(s): 0 at both ends

export class OwlWing {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  readonly spine: OwlSpine;
  readonly side: number;
  readonly spec: OwlLoftSpec;
  private readonly k: number;
  private readonly rowIndex: number[]; // dense spine index of each row
  private readonly ox: Float64Array; // per vertex: offset in the ring frame (world units): across (x, already mirrored) and front to back (z)
  private readonly oz: Float64Array;

  constructor(shape: OwlShape, k: number, side: number, spec: OwlLoftSpec = OWL_WING) {
    const W = spec;
    this.spec = spec;
    this.k = k;
    this.side = side < 0 ? -1 : 1;
    this.spine = new OwlSpine(shape);
    const sp = this.spine;
    const R = W.rows;
    const C = W.cols;
    this.vertexCount = R * C;
    this.positions = new Float32Array(this.vertexCount * 3);
    this.normals = new Float32Array(this.vertexCount * 3);
    this.rowIndex = [];
    this.ox = new Float64Array(this.vertexCount);
    this.oz = new Float64Array(this.vertexCount);
    for (let r = 0; r < R; r++) {
      const s = r / (R - 1);
      const y = W.top + (W.bottom - W.top) * s;
      let i = 0;
      while (i + 1 < sp.n && sp.uy[i + 1]! <= y) i++; // the last ring at or below y (the table is small and this runs once)
      this.rowIndex.push(i);
      const d = loftShape(s, W);
      const axis = W.axis0 + (W.axis1 - W.axis0) * Math.pow(s, 1.15);
      const T = W.thick * shape.s * Math.pow(d, 0.55) * (W.lens !== 0 ? 1 : 1 - 0.4 * s);
      for (let c = 0; c < C; c++) {
        const u = (2 * c) / (C - 1) - 1;
        const psi = axis + u * W.half * d;
        const h = (-W.sink + W.lift) * shape.s + T * Math.pow(Math.max(0, 1 - u * u), 0.65);
        const a = sp.rx[i]!;
        const b = sp.rz[i]!;
        const ex = Math.cos(psi);
        const ez = Math.sin(psi);
        const nx = ex / a;
        const nz = ez / b;
        const nl = Math.hypot(nx, nz) || 1;
        this.ox[r * C + c] = this.side * (a * ex + (nx / nl) * h);
        this.oz[r * C + c] = b * ez + (nz / nl) * h;
      }
    }
    const tri: number[] = [];
    for (let r = 0; r + 1 < R; r++) {
      for (let c = 0; c + 1 < C; c++) {
        const a = r * C + c;
        const cc = a + 1;
        const b = a + C;
        const dd = b + 1;
        if (this.side > 0) tri.push(a, cc, b, cc, dd, b);
        else tri.push(a, b, cc, cc, b, dd);
      }
    }
    this.indices = Uint16Array.from(tri);
    this.update(0);
  }

  // theta: head angle (forward droop). Rewrites positions and normals in place.
  update(theta: number): void {
    const sp = this.spine;
    sp.integrate(theta);
    const C = this.spec.cols;
    const R = this.spec.rows;
    const P = this.positions;
    for (let r = 0; r < R; r++) {
      const f = sp.frame(this.rowIndex[r]!, theta);
      for (let c = 0; c < C; c++) {
        const v = r * C + c;
        const x = this.ox[v]!;
        const z = this.oz[v]!;
        P[v * 3] = (f.centre[0] + f.x[0] * x + f.z[0] * z) / this.k;
        P[v * 3 + 1] = (f.centre[1] + f.x[1] * x + f.z[1] * z) / this.k;
        P[v * 3 + 2] = (f.centre[2] + f.x[2] * x + f.z[2] * z) / this.k;
      }
    }
    // Area-weighted face normals (robust at the two collapsed end rows).
    const N = this.normals;
    N.fill(0);
    const I = this.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t]! * 3;
      const b = I[t + 1]! * 3;
      const c = I[t + 2]! * 3;
      const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!;
      const vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, vz = P[c + 2]! - P[a + 2]!;
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      for (const o of [a, b, c]) {
        N[o] = N[o]! + fx;
        N[o + 1] = N[o + 1]! + fy;
        N[o + 2] = N[o + 2]! + fz;
      }
    }
    for (let v = 0; v < this.vertexCount; v++) {
      const row = Math.floor(v / C);
      // The two end rows are points (no area): take the normal of the neighbouring row at the same column.
      const from = row === 0 ? v + C : row === R - 1 ? v - C : v;
      const o = from * 3;
      const l = Math.hypot(N[o]!, N[o + 1]!, N[o + 2]!) || 1;
      this.normals[v * 3] = N[o]! / l;
      this.normals[v * 3 + 1] = N[o + 1]! / l;
      this.normals[v * 3 + 2] = N[o + 2]! / l;
    }
  }
}

// A point on the rest body at unit height y and ring angle psi (0 = +x, pi / 2 = front, -pi / 2 = back), pushed out along the ring by `out` (unit space,
// negative = inside). World units, rest pose (no droop), plus the ring frame's axes (used for the tail and the feet).
export function owlRingPoint(sh: OwlShape, y: number, psi: number, out = 0): V3 {
  const sp = new OwlSpine(sh);
  let i = 0;
  while (i + 1 < sp.n && sp.uy[i + 1]! <= y) i++;
  const f = sp.frame(i, 0);
  const a = sp.rx[i]! + out * sh.s;
  const b = sp.rz[i]! + out * sh.s;
  const x = a * Math.cos(psi);
  const z = b * Math.sin(psi);
  return [f.centre[0] + f.x[0] * x + f.z[0] * z, f.centre[1] + f.x[1] * x + f.z[1] * z, f.centre[2] + f.x[2] * x + f.z[2] * z];
}
