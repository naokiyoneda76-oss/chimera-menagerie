// Fukuoka owl: one continuous upright body with the head embedded in it, surface decals (eye layers, lid) that follow that surface, and the weather / droop /
// head-roll deformation of it. Pure TypeScript: no three.js, no DOM, no clock, no randomness.
//
// Massing round (design stage 4a): the body is NOT a surface of revolution any more. A neutral profile (`OWL_TORSO`: half width, half depth and the ring
// centre offset over the height) gives a slender perched torso (chest about 0.48 of the height wide, head about 0.73 of the chest, a waist above the feet),
// and each ring section is then shaped by lobes: a folded wing mass on each flank that runs from the shoulder to the rump, thigh lobes at the lower front,
// and two shallow eye sockets. The wings carry a second vertex colour (the tone weight). Lengths in the "unit" space below are #84 units (ground y = 0, the crown
// at 2.64, the old tuft reference at 3.02). The world scale is `OWL_SCALE`.

export type V3 = [number, number, number];

// ---- constants (unit space) ----
export const OWL_YB = 1.72; // ring at the head group origin (the neck): nothing above it bends, so the head above is rigid
export const OWL_ROLL_Y = 2.2; // #85: centre of the head tilt
export const OWL_ROLL_FROM = 1.65; // #85: head tilt weight smoothstep(1.65, 2.64, y)
export const OWL_ROLL_TO = 2.64;
export const OWL_FRAMING_TIP = { y: 2.92, r: 0.1 } as const; // the tip of the original #84 outer tuft (end point y, end radius): the owl's stage framing keeps this reference height
export const OWL_TUFT_TIP_TOP = OWL_FRAMING_TIP.y + OWL_FRAMING_TIP.r; // highest point of the original long tuft. Only the scale reference now: the polished tufts are shorter and end below it
export const OWL_NEUTRAL_HEIGHT = 3.1616; // world height of the L58 owl at bulk 1 / neutral posture (its framing.height), so the stage framing is unchanged
export const OWL_SCALE = OWL_NEUTRAL_HEIGHT / OWL_TUFT_TIP_TOP; // world units per #84 unit (matched scale; unchanged by the tuft polish, so the body keeps its size)
export const OWL_BELLY_FROM = 1.15; // posture height and wilt width apply to the belly: full below this, none above BELLY_TO (the head keeps the #84 shape)
export const OWL_BELLY_TO = 1.6;
export const OWL_WEATHER_RESPONSE = 0.5; // share of (bulk x posture width - 1) that reaches the mid-spine radii
export const OWL_LEAN_FROM = 0.08;
export const OWL_LEAN_PEAK = 0.72;
export const OWL_LEAN_BACK = 0.9; // the lean is straightened again between here and OWL_YB, so the head is translated and not turned
export const OWL_DROOP_FROM = 0.7;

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

// Neutral torso (unit space): half width rx, half depth rz and, below, the ring centre offset (owlChestZ). Control points joined by a monotone cubic (no overshoot):
// a waist above the feet, the chest widest at y 1.1, a sloping shoulder, a faint neck at y 1.75 and a head about 0.73 of the chest wide with a round crown at 2.64.
export const OWL_TORSO = {
  y: [0.02, 0.12, 0.28, 0.5, 0.8, 1.1, 1.35, 1.6, 1.75, 1.95, 2.15, 2.3, 2.45, 2.57, 2.64],
  rx: [0, 0.2, 0.31, 0.39, 0.55, 0.67, 0.66, 0.58, 0.5, 0.49, 0.5, 0.49, 0.41, 0.25, 0],
  rz: [0, 0.17, 0.25, 0.32, 0.44, 0.53, 0.53, 0.48, 0.42, 0.42, 0.45, 0.44, 0.37, 0.22, 0],
} as const;
function pchip(xs: readonly number[], ys: readonly number[], x: number): number {
  const n = xs.length;
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs[n - 1]!) return ys[n - 1]!;
  let i = 0;
  while (i + 2 < n && xs[i + 1]! <= x) i++;
  const d = (k: number): number => (ys[k + 1]! - ys[k]!) / (xs[k + 1]! - xs[k]!);
  const slope = (k: number): number => {
    if (k === 0 || k === n - 1) return k === 0 ? d(0) : d(n - 2);
    const a = d(k - 1);
    const b = d(k);
    if (a * b <= 0) return 0;
    const h0 = xs[k]! - xs[k - 1]!;
    const h1 = xs[k + 1]! - xs[k]!;
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  const h = xs[i + 1]! - xs[i]!;
  const t = (x - xs[i]!) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ys[i]! + (t3 - 2 * t2 + t) * h * slope(i) + (-2 * t3 + 3 * t2) * ys[i + 1]! + (t3 - t2) * h * slope(i + 1);
}
export const owlTorsoRx = (y: number): number => Math.max(0, pchip(OWL_TORSO.y, OWL_TORSO.rx, y));
export const owlTorsoRz = (y: number): number => Math.max(0, pchip(OWL_TORSO.y, OWL_TORSO.rz, y));

function table(): Table {
  if (TABLE !== null) return TABLE;
  const yBottom = OWL_TORSO.y[0]!;
  const yTop = OWL_TORSO.y[OWL_TORSO.y.length - 1]!;
  const ys: number[] = [];
  for (let i = 0; i < TABLE_COSINE_SAMPLES; i++) ys.push(yBottom + ((yTop - yBottom) * (1 - Math.cos((Math.PI * i) / (TABLE_COSINE_SAMPLES - 1)))) / 2);
  for (const extra of [OWL_YB, OWL_ROLL_Y]) if (!ys.some((v) => Math.abs(v - extra) < 1e-9)) ys.push(extra);
  ys.sort((a, b) => a - b);
  const n = ys.length;
  const y = Float64Array.from(ys);
  const u = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const rx = owlTorsoRx(y[i]!);
    const rz = owlTorsoRz(y[i]!);
    u[i] = rx * rx;
    w[i] = rz * rz;
  }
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
// Forward offset of the ring centres (unit space): the breast sits a little ahead of the head line, back to 0 at the head-group origin ring so the head is not moved.
export const OWL_CHEST_Z = { amp: 0.04, y: 0.95, sigma: 0.4 } as const;
const bell = (y: number, c: number, sg: number): number => Math.exp(-0.5 * ((y - c) / sg) ** 2);
export const owlChestZ = (y: number): number => OWL_CHEST_Z.amp * bell(y, OWL_CHEST_Z.y, OWL_CHEST_Z.sigma) * (1 - smooth(1.0, OWL_YB, y));
export const owlRadiusFactor = (sh: OwlShape, y: number): number => (1 + (sh.fullness - 1) * owlMidWeight(y)) * (1 + (sh.mx - 1) * owlBellyWeight(y));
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
  readonly dz: Float64Array; // forward offset of each ring centre (world units)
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
    this.dz = new Float64Array(t.n);
    for (let i = 0; i < t.n; i++) {
      const y = t.y[i]!;
      const f = owlRadiusFactor(shape, y);
      this.wy[i] = owlMapY(shape, y);
      this.rx[i] = shape.s * Math.sqrt(Math.max(0, t.u[i]!)) * f;
      this.rz[i] = shape.s * Math.sqrt(Math.max(0, t.w[i]!)) * f;
      this.phi[i] = owlLeanAt(shape, y);
      this.dw[i] = owlDroopWeight(y);
      this.rw[i] = owlRollWeight(y);
      this.dz[i] = shape.s * owlChestZ(y);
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
    for (let i = 0; i < this.n; i++) this.cz[i] = this.cz[i]! + this.dz[i]!; // the perched chest sits forward of the head line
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

// The owl's stage framing keeps the numbers of the earlier rounds exactly: its reference top is the old tuft tip (OWL_FRAMING_TIP) carried by the old spine, whose head ring
// sat at y 1.25 with the lean straightened over 0.8 to 1.25. This is that pivot height, integrated numerically (the massing round moved the real head ring to 1.72).
export function owlLegacyPivotY(sh: OwlShape): number {
  const y0 = 0.02;
  const y1 = 1.25;
  const n = 6000;
  let cy = owlMapY(sh, y0);
  for (let i = 0; i < n; i++) {
    const a = y0 + ((y1 - y0) * i) / n;
    const b = y0 + ((y1 - y0) * (i + 1)) / n;
    const m = (a + b) / 2;
    const phi = sh.lean * smooth(OWL_LEAN_FROM, OWL_LEAN_PEAK, m) * (1 - smooth(0.8, 1.25, m));
    cy += (owlMapY(sh, b) - owlMapY(sh, a)) * Math.cos(phi);
  }
  return cy;
}

// Spine facts for the scene description (pivot of the head group at head angle theta, top of the body).
export function owlSpineFacts(sh: OwlShape, theta: number): { pivot: V3; top: number; restPivotY: number } {
  const sp = new OwlSpine(sh);
  sp.integrate(theta);
  return { pivot: sp.pivot(), top: sp.top(), restPivotY: sp.wy[sp.iPivot]! };
}

// ---- ring sections: wing masses, thighs and eye sockets (massing round) ----
// A section is the neutral ellipse (rx, rz) scaled per angle psi (0 = +x side, pi / 2 = front, negative = back) by `scale`, so everything below is a smooth lobe in
// one continuous surface, not a separate part. `wing` is the tone weight of the folded wing mass (0 = body colour, 1 = wing tone).
export const OWL_WING_MASS = { top: 1.6, bottom: 0.26, amp: 0.1, psi0: 0.45, psi1: -1.0, sig0: 0.6, sig1: 0.3, drop: 1.0 } as const;
export const OWL_THIGH = { y: 0.32, sigY: 0.2, psi: 0.6, sigPsi: 0.5, amp: 0.2 } as const;
export const OWL_SOCKET = { depth: 0.035, sigma: 0.14 } as const; // unit space; the eye centres are OWL_EYE_84
const TAU = 2 * Math.PI;
const wrapPi = (a: number): number => {
  const t = (((a + Math.PI) % TAU) + TAU) % TAU;
  return t - Math.PI;
};
// Wing mass along the body: s = 0 at the shoulder (top), 1 at the rump (bottom). Amplitude and angular half width taper to the rump; the centre line sweeps from the
// side of the body to the back.
export function owlWingMass(y: number): { s: number; amp: number; psi: number; sig: number } {
  const W = OWL_WING_MASS;
  const s = (W.top - y) / (W.top - W.bottom);
  if (s <= 0 || s >= 1) return { s, amp: 0, psi: W.psi0, sig: W.sig0 };
  return {
    s,
    amp: W.amp * Math.sqrt(smooth(0, 0.12, s)) * Math.pow(1 - s, 0.8),
    psi: W.psi0 + (W.psi1 - W.psi0) * Math.pow(s, W.drop),
    sig: W.sig0 + (W.sig1 - W.sig0) * s,
  };
}
// Distance of the eye socket kernel at unit (x, y) (1 at the centre of an eye): used by the surface and by the decals that lie in the sockets.
export function owlSocketKernel(x: number, y: number): number {
  const ex = OWL_EYE_84.x;
  const dy = y - OWL_EYE_84.y;
  const dl = (x + ex) ** 2 + dy * dy;
  const dr = (x - ex) ** 2 + dy * dy;
  return Math.exp(-Math.min(dl, dr) / (2 * OWL_SOCKET.sigma ** 2));
}
// Surface offset (unit space, negative = into the head) at the front-view point (x, y): the shallow socket. Eye layers add their own small offsets on top.
export const owlFaceHeight = (x: number, y: number): number => -OWL_SOCKET.depth * owlSocketKernel(x, y);
// rxu, rzu: the section half axes in unit space at this ring (for the socket depth in relative terms).
export function owlSection(y: number, psi: number, rxu: number, rzu: number): { scale: number; wing: number } {
  let scale = 1;
  let wing = 0;
  const m = owlWingMass(y);
  if (m.amp > 0) {
    const g = Math.max(Math.exp(-0.5 * (wrapPi(psi - m.psi) / m.sig) ** 2), Math.exp(-0.5 * (wrapPi(Math.PI - psi - m.psi) / m.sig) ** 2));
    scale += m.amp * g;
    wing = Math.min(1, (g * m.amp) / (OWL_WING_MASS.amp * 0.35));
  }
  const T = OWL_THIGH;
  const ty = Math.exp(-0.5 * ((y - T.y) / T.sigY) ** 2);
  if (ty > 1e-3) {
    const g = Math.max(Math.exp(-0.5 * (wrapPi(psi - (Math.PI / 2 - T.psi)) / T.sigPsi) ** 2), Math.exp(-0.5 * (wrapPi(psi - (Math.PI / 2 + T.psi)) / T.sigPsi) ** 2));
    scale += T.amp * ty * g;
  }
  if (y > 1.8 && Math.sin(psi) > 0) {
    const x = rxu * Math.cos(psi);
    const k = owlSocketKernel(x, y) * smooth(0, 0.3, Math.sin(psi));
    const rl = Math.hypot(x, rzu * Math.sin(psi)) || 1;
    scale -= (OWL_SOCKET.depth * k) / rl;
  }
  return { scale, wing };
}

// ---- the continuous surface mesh (the only tessellated owl surface; buffers are allocated once and rewritten in place) ----
export interface OwlTessellation {
  rings: number; // including the two pole rings
  sides: number;
}
// Chosen by measurement (see owl-body.test.ts): 48 rings (46 full rings and two poles) x 48 sides = 2210 vertices, 4416 triangles; the wing lobes and eye sockets need
// the extra sides and the head and shoulders the extra rings.
export const OWL_TESSELLATION: OwlTessellation = { rings: 48, sides: 48 };

// Greedy chord refinement on the neutral outline (both half widths): returns dense indices, poles first and last.
export function owlRingIndices(count: number): number[] {
  const t = table();
  const rx = new Float64Array(t.n);
  const rzF = new Float64Array(t.n); // front and back of the ring on the z axis (the chest is offset forward)
  const rzB = new Float64Array(t.n);
  for (let i = 0; i < t.n; i++) {
    const dz = owlChestZ(t.y[i]!);
    rx[i] = Math.sqrt(Math.max(0, t.u[i]!));
    const rz = Math.sqrt(Math.max(0, t.w[i]!));
    rzF[i] = rz + dz;
    rzB[i] = -rz + dz;
  }
  // The lobes (wing masses, thighs, sockets) change the section radius at other angles too: refine on a fan of angles as well.
  const fan: Float64Array[] = [];
  for (const psi of [0.3, 0.7, 1.1, -0.4, -0.9, -1.3, Math.PI - 0.7, Math.PI + 0.9]) {
    const col = new Float64Array(t.n);
    for (let i = 0; i < t.n; i++) {
      const a = Math.sqrt(Math.max(0, t.u[i]!));
      const b = Math.sqrt(Math.max(0, t.w[i]!));
      col[i] = (owlSection(t.y[i]!, psi, a, b).scale * 1) / Math.sqrt((Math.cos(psi) / (a || 1e-9)) ** 2 + (Math.sin(psi) / (b || 1e-9)) ** 2);
    }
    fan.push(col);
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
        let e = Math.max(dev(rx, i, idx[a]!, idx[a + 1]!), dev(rzF, i, idx[a]!, idx[a + 1]!), dev(rzB, i, idx[a]!, idx[a + 1]!));
        for (const c of fan) e = Math.max(e, dev(c, i, idx[a]!, idx[a + 1]!));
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
  private readonly sect: Float32Array; // per vertex section scale (wing masses, thighs, sockets)
  readonly fade: Float32Array; // per vertex colour weight: 1 = the part colour (body), 0 = the edge colour (the wing tone)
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
    this.sect = new Float32Array(R * S).fill(1);
    this.fade = new Float32Array(this.vertexCount).fill(1);
    for (let r = 0; r < R; r++) {
      const i = this.ring[r + 1]!;
      const y = this.spine.uy[i]!;
      const f = owlRadiusFactor(shape, y);
      const rxu = (Math.sqrt(Math.max(0, table().u[i]!)) * f) || 0;
      const rzu = (Math.sqrt(Math.max(0, table().w[i]!)) * f) || 0;
      for (let j = 0; j < S; j++) {
        const sec = owlSection(y, (2 * Math.PI * j) / S, rxu, rzu);
        this.sect[r * S + j] = sec.scale;
        this.fade[1 + r * S + j] = 1 - sec.wing;
      }
    }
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
        const sc = this.sect[r * S + j]!;
        const a = rx * this.cs[j]! * sc;
        const b = rz * this.sn[j]! * sc;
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
// (x, y, z, radius) control points of the right tuft (left mirrors x). Massing round: ONE low feather tuft per side, a single closed plume (OwlPlume) that sinks into the
// crown and leans about 6 degrees outward, ending in a round tip of radius 0.10; it rises 0.06 above the crown (0.02 of the height). No cap spheres, no second plume.
export const OWL_TUFT_CONTROL: readonly (readonly (readonly [number, number, number, number])[])[] = [
  [[0.28, 2.34, -0.02, 0.17], [0.305, 2.46, -0.01, 0.155], [0.32, 2.58, 0.0, 0.11]],
];
export const OWL_TUFT_FLAT = 0.4; // z squash of a tuft
export const OWL_TUFT_SAMPLES = 16;
export function owlTuft(plume: number): { points: V3[]; radius: number[] } {
  const samples = owlSpline(OWL_TUFT_CONTROL[plume]!.map((c) => [c[0], c[1], c[2], c[3]]), OWL_TUFT_SAMPLES);
  return { points: samples.map((p) => [p[0]!, p[1]!, p[2]!] as V3), radius: samples.map((p) => Math.max(0.001, p[3]!)) };
}

// ---- beak and eyes (unit space; the massing round scales them to the slender head, whose half width is about 0.46) ----
// A hooked, laterally narrowed bill. Its root is sunk 0.04 into the face (no cone seat), it runs forward and curves down to a rounded tip.
// `length`: path scale, `drop`: how far the hook falls (share of the length), `radius`: the root radius.
export const OWL_BEAK_84 = { x: 0, y: 2.1, radius: 0.09, length: 0.3, drop: 0.55, off: -0.04, narrow: 0.6 } as const;
export const OWL_EYE_84 = { x: 0.2, y: 2.27, r: 0.16, irisR: 0.08, pupilR: 0.076 } as const;
const sstepK = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * t * (t * (6 * t - 15) + 10);
};
// Radius of a soft two-ellipse (heart) outline along the angle t, from the centre between them (bisection; the centre is inside).
export function owlHeartRadius(t: number, rx: number, ry: number, hx: number, soft: number): number {
  const cu = Math.cos(t);
  const cv = Math.sin(t);
  const f = (r: number): number => {
    const e = (c: number): number => ((r * cu - c) / rx) ** 2 + ((r * cv) / ry) ** 2 - 1;
    return -soft * Math.log(Math.exp(-e(-hx) / soft) + Math.exp(-e(hx) / soft));
  };
  let lo = 0;
  let hi = 3;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (f(m) < 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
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
  return { p: [x, y, z + owlChestZ(y)], n: surfaceGrad(sh, x, y, z) };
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
  heart: number; // > 0: one smooth heart outline, the soft union of two ellipses (rx, ry) whose centres are +-heart apart (the single face plane); 0 = an ellipse
  soft: number; // smoothing of that union (unit space)
  plateau: number; // 1 = a raised plane whose height eases to 0 at the outline (smootherstep over the outer 60%): no rim, no edge step
  fadeFrom: number; // vertex colour fades to the edge colour from this share of the radius to the outline; 2 = no fade
  clipRx: number; // > 0: the outline is the part of the ellipse (clipRx, clipRy) centred `clipDy` below the decal centre that lies above the line `clipLow` (a lid: it follows the eye outline exactly)
  clipRy: number;
  clipDy: number;
  clipLow: number;
  faceFollow: number; // 1: the height is owlFaceHeight at each vertex (plus base and lift as an offset above the face plane)
  dish: number; // 0 = a convex felt patch (highest in the middle); 1 = a dish (floor at `base`, a raised rim of `lift` at 80% of the radius, back to `base` at the outline)
}
export const OWL_DECAL_DEFAULT: OwlDecalSpec = { cx: 0, cy: 0, rx: 0.1, ry: 0.1, rot: 0, lobes: 0, lobeDepth: 0, base: 0.004, lift: 0.02, shiftX: 0, shiftY: 0, rings: 6, segs: 36, skin: 0, heart: 0, soft: 0.12, plateau: 0, fadeFrom: 2, clipRx: 0, clipRy: 0, clipDy: 0, clipLow: 0, faceFollow: 0, dish: 0 };
export const owlDecalSpecOf = (p: Record<string, number>): OwlDecalSpec => {
  const d = OWL_DECAL_DEFAULT;
  return {
    cx: p.cx ?? d.cx, cy: p.cy ?? d.cy, rx: p.rx ?? d.rx, ry: p.ry ?? d.ry, rot: p.rot ?? d.rot, lobes: p.lobes ?? d.lobes, lobeDepth: p.lobeDepth ?? d.lobeDepth,
    base: p.base ?? d.base, lift: p.lift ?? d.lift, shiftX: p.shiftX ?? d.shiftX, shiftY: p.shiftY ?? d.shiftY, rings: p.rings ?? d.rings, segs: p.segs ?? d.segs, skin: p.skin ?? d.skin, heart: p.heart ?? d.heart, soft: p.soft ?? d.soft, plateau: p.plateau ?? d.plateau, fadeFrom: p.fadeFrom ?? d.fadeFrom, clipRx: p.clipRx ?? d.clipRx, clipRy: p.clipRy ?? d.clipRy, clipDy: p.clipDy ?? d.clipDy, clipLow: p.clipLow ?? d.clipLow, faceFollow: p.faceFollow ?? d.faceFollow, dish: p.dish ?? d.dish,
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
  readonly fade: Float32Array; // per vertex colour weight: 1 = the part colour, 0 = the edge colour (owl-only vertex colours)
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
    this.fade = new Float32Array(count).fill(1);
    this.positions = new Float32Array(count * 3);
    this.normals = new Float32Array(count * 3);
    const pivotY = owlMapY(sh, OWL_YB);
    const place = (v: number, u: number, w: number, h: number): void => {
      const c = Math.cos(d.rot);
      const s = Math.sin(d.rot);
      const uu = u * c - w * s + d.shiftX;
      const vv = u * s + w * c + d.shiftY;
      // The face plane is laid out in the front view (x, y read straight off the surface), so its outline and owlFaceHeight use the same coordinates; every other
      // decal is laid out in the tangent plane at its centre and projected onto the surface.
      const q = d.heart > 0 ? owlFront(sh, d.cx + uu, d.cy + vv).p : project(sh, [front.p[0] + t1[0] * uu + t2[0] * vv, front.p[1] + t1[1] * uu + t2[1] * vv, front.p[2] + t1[2] * uu + t2[2] * vv]);
      const g = surfaceGrad(sh, q[0], q[1], q[2] - (d.heart > 0 ? owlChestZ(q[1]) : 0));
      const hh = h + (d.faceFollow !== 0 ? owlFaceHeight(q[0], q[1]) : 0);
      const wp = owlWorld(sh, [q[0] + g[0] * hh, q[1] + g[1] * hh, q[2] + g[2] * hh]);
      this.rest[v * 3] = wp[0];
      this.rest[v * 3 + 1] = wp[1] - pivotY;
      this.rest[v * 3 + 2] = wp[2];
      this.rest_n[v * 3] = g[0];
      this.rest_n[v * 3 + 1] = g[1];
      this.rest_n[v * 3 + 2] = g[2];
      this.rw[v] = owlRollWeight(q[1]);
    };
    const sstep = sstepK;
    const heartR = (t: number): number => owlHeartRadius(t, d.rx, d.ry, d.heart, d.soft);
    // Clipped-ellipse outline (a lid): exit distance of the ray from the decal centre, the nearer of the ellipse and the cut line.
    const clipR = (t: number): number => {
      const cu = Math.cos(t);
      const cv = Math.sin(t);
      const a = (cu / d.clipRx) ** 2 + (cv / d.clipRy) ** 2;
      const b = (2 * cv * d.clipDy) / d.clipRy ** 2;
      const c = (d.clipDy / d.clipRy) ** 2 - 1;
      let r = (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
      if (cv < -1e-9) r = Math.min(r, d.clipLow / cv);
      return r;
    };
    const profile = (rho: number): number => {
      if (d.plateau > 0) return 1 - sstep(0.4, 1, rho);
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
        const v = 1 + (r - 1) * d.segs + s;
        if (d.heart > 0) place(v, Math.cos(t) * heartR(t) * rho, Math.sin(t) * heartR(t) * rho, h);
        else if (d.clipRx > 0) place(v, Math.cos(t) * clipR(t) * rho, Math.sin(t) * clipR(t) * rho, h);
        else {
          const g = 1 + d.lobeDepth * Math.cos(d.lobes * t);
          place(v, Math.cos(t) * g * d.rx * rho, Math.sin(t) * g * d.ry * rho, h);
        }
        this.fade[v] = d.fadeFrom < 1 ? 1 - sstep(d.fadeFrom, 1, rho) : 1;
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
    if (d.dish > 0 || d.plateau > 0 || d.faceFollow !== 0) {
      // A dished or plateau patch must be lit by its own slope (not the body normal), or the rim and the floor would read flat: area-weighted face normals of the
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
  lens: number; // 1 = symmetric lens (patches), 2 = rounded-end plate (a tail), 0 = wing teardrop
  edgePow: number; // exponent of the across-width height profile (1 - u^2)^edgePow: 0.65 = blunt edge, 1.5 = edge tangent to the body (a root that blends in)
  rootLen: number; // share of the length over which the outline opens from the root point (0.16 = quick, 0.3 = a long slender root that blends in)
  thickPow: number; // exponent of the height against the outline width d(s): small = thick quickly, 1 = grows linearly out of the root
  reach: number; // extra height at the bottom end (unit space, grows as s^reachPow): a wing tip running out past the body into the tail
  reachPow: number;
}
export const OWL_WING: OwlLoftSpec = { top: 1.28, bottom: 0.4, rows: 18, cols: 13, half: 0.82, axis0: -0.1, axis1: -0.95, thick: 0.22, sink: 0.012, lift: 0, round: 0.7, lens: 0, edgePow: 0.65, rootLen: 0.16, thickPow: 0.55, reach: 0, reachPow: 2 };
export const owlLoftSpecOf = (p: Record<string, number>): OwlLoftSpec => {
  const d = OWL_WING;
  return {
    top: p.top ?? d.top, bottom: p.bottom ?? d.bottom, rows: p.rows ?? d.rows, cols: p.cols ?? d.cols, half: p.half ?? d.half, axis0: p.axis0 ?? d.axis0, axis1: p.axis1 ?? d.axis1,
    thick: p.thick ?? d.thick, sink: p.sink ?? d.sink, lift: p.lift ?? d.lift, round: p.round ?? d.round, lens: p.lens ?? d.lens, edgePow: p.edgePow ?? d.edgePow, rootLen: p.rootLen ?? d.rootLen, thickPow: p.thickPow ?? d.thickPow, reach: p.reach ?? d.reach, reachPow: p.reachPow ?? d.reachPow,
  };
};
export const owlLoftParams = (sp: Partial<OwlLoftSpec>): Record<string, number> => ({ ...owlLoftSpecOf({}), ...sp } as unknown as Record<string, number>);
const loftShape = (s: number, sp: OwlLoftSpec): number =>
  sp.lens === 3
    ? Math.sqrt(smooth(0, sp.rootLen, s)) * (1 - 0.93 * Math.pow(s, 1.1)) * Math.sqrt(1 - smooth(0.9, 1, s)) // a feather wedge: widest at the root, tapering to a narrow rounded tip
    : sp.lens === 2
    ? Math.sqrt(smooth(0, 0.2, s)) * Math.sqrt(1 - smooth(0.78, 1, s)) // rounded at both ends, widest in the middle and toward the end
    : sp.lens !== 0 ? Math.pow(Math.sin(Math.PI * s), 0.6) : Math.pow(1 - s, sp.round) * Math.sqrt(smooth(0, sp.rootLen, s)); // d(s): 0 at both ends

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
      const T = W.thick * shape.s * Math.pow(d, W.thickPow) * (W.lens === 1 || W.lens === 2 ? 1 : 1 - 0.4 * s);
      const reach = W.reach * shape.s * Math.pow(s, W.reachPow);
      for (let c = 0; c < C; c++) {
        const u = (2 * c) / (C - 1) - 1;
        const psi = axis + u * W.half * d;
        const h = (-W.sink + W.lift) * shape.s + reach + T * Math.pow(Math.max(0, 1 - u * u), W.edgePow);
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

// ---- ear plumes (structure round): one closed, flattened, tapering ribbon per plume; no tube ends and no cap spheres ----
// A closed mesh along a spine (head-group coordinates, world units): the cross-section is an ellipse `radius` wide in the plane of the plume and `flat` times
// that thick; both ends are closed by quarter-ellipse caps, so the root can sink into the head and the tip is round, not a horn point or a ball.
export class OwlPlume {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;

  constructor(points: readonly V3[], radii: readonly number[], flat: number, sides = 14) {
    const caps = 3;
    const rings: { c: V3; r: number; t: V3 }[] = [];
    const n = points.length;
    const tangent = (i: number): V3 => {
      const a = points[Math.max(0, i - 1)]!;
      const b = points[Math.min(n - 1, i + 1)]!;
      const t: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l = Math.hypot(...t) || 1;
      return [t[0] / l, t[1] / l, t[2] / l];
    };
    const t0 = tangent(0);
    const tN = tangent(n - 1);
    for (let k = caps; k >= 1; k--) {
      const a = (k / (caps + 1)) * (Math.PI / 2);
      const back = radii[0]! * Math.sin(a) * 0.9;
      rings.push({ c: [points[0]![0] - t0[0] * back, points[0]![1] - t0[1] * back, points[0]![2] - t0[2] * back], r: radii[0]! * Math.cos(a), t: t0 });
    }
    for (let i = 0; i < n; i++) rings.push({ c: points[i]!, r: radii[i]!, t: tangent(i) });
    for (let k = 1; k <= caps; k++) {
      const a = (k / (caps + 1)) * (Math.PI / 2);
      const fwd = radii[n - 1]! * Math.sin(a) * 0.9;
      rings.push({ c: [points[n - 1]![0] + tN[0] * fwd, points[n - 1]![1] + tN[1] * fwd, points[n - 1]![2] + tN[2] * fwd], r: radii[n - 1]! * Math.cos(a), t: tN });
    }
    const R = rings.length;
    this.vertexCount = R * sides + 2;
    this.positions = new Float32Array(this.vertexCount * 3);
    this.normals = new Float32Array(this.vertexCount * 3);
    const P = this.positions;
    rings.forEach((g, i) => {
      let px = -g.t[1];
      let py = g.t[0];
      const pl = Math.hypot(px, py) || 1;
      px /= pl;
      py /= pl;
      for (let j = 0; j < sides; j++) {
        const ph = (2 * Math.PI * j) / sides;
        const o = (i * sides + j) * 3;
        P[o] = g.c[0] + g.r * Math.cos(ph) * px;
        P[o + 1] = g.c[1] + g.r * Math.cos(ph) * py;
        P[o + 2] = g.c[2] + g.r * flat * Math.sin(ph);
      }
    });
    const first = rings[0]!;
    const last = rings[R - 1]!;
    const po = R * sides * 3;
    P.set([first.c[0] - first.t[0] * 1e-4, first.c[1] - first.t[1] * 1e-4, first.c[2] - first.t[2] * 1e-4], po);
    P.set([last.c[0] + last.t[0] * 1e-4, last.c[1] + last.t[1] * 1e-4, last.c[2] + last.t[2] * 1e-4], po + 3);
    const tri: number[] = [];
    for (let i = 0; i + 1 < R; i++) {
      for (let j = 0; j < sides; j++) {
        const j2 = (j + 1) % sides;
        const a = i * sides + j;
        const b = (i + 1) * sides + j;
        const c = i * sides + j2;
        const d = (i + 1) * sides + j2;
        tri.push(a, b, c, c, b, d);
      }
    }
    for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides;
      tri.push(R * sides, j2, j);
      tri.push(R * sides + 1, (R - 1) * sides + j, (R - 1) * sides + j2);
    }
    // Orient outward: the first ring's cap side must point away from the spine.
    const probe = (0 * sides + 0) * 3;
    const [a0, b0, c0] = [tri[0]! * 3, tri[1]! * 3, tri[2]! * 3];
    const ux = P[b0]! - P[a0]!, uy = P[b0 + 1]! - P[a0 + 1]!, uz = P[b0 + 2]! - P[a0 + 2]!;
    const vx = P[c0]! - P[a0]!, vy = P[c0 + 1]! - P[a0 + 1]!, vz = P[c0 + 2]! - P[a0 + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const out = (P[probe]! - rings[0]!.c[0]) * nx + (P[probe + 1]! - rings[0]!.c[1]) * ny + (P[probe + 2]! - rings[0]!.c[2]) * nz;
    if (out < 0) for (let t = 0; t < tri.length; t += 3) [tri[t + 1], tri[t + 2]] = [tri[t + 2]!, tri[t + 1]!];
    this.indices = Uint16Array.from(tri);
    const N = this.normals;
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t]! * 3, b = tri[t + 1]! * 3, c = tri[t + 2]! * 3;
      const ax = P[b]! - P[a]!, ay = P[b + 1]! - P[a + 1]!, az = P[b + 2]! - P[a + 2]!;
      const bx = P[c]! - P[a]!, by = P[c + 1]! - P[a + 1]!, bz = P[c + 2]! - P[a + 2]!;
      const fx = ay * bz - az * by, fy = az * bx - ax * bz, fz = ax * by - ay * bx;
      for (const o of [a, b, c]) {
        N[o] = N[o]! + fx;
        N[o + 1] = N[o + 1]! + fy;
        N[o + 2] = N[o + 2]! + fz;
      }
    }
    for (let v = 0; v < this.vertexCount; v++) {
      const o = v * 3;
      const l = Math.hypot(N[o]!, N[o + 1]!, N[o + 2]!) || 1;
      N[o] = N[o]! / l;
      N[o + 1] = N[o + 1]! / l;
      N[o + 2] = N[o + 2]! / l;
    }
  }
}

// ---- feet (massing round): ONE foot volume per side, a feathered palm with three toes merged into it, flat on the ground ----
// A dome over a star-shaped outline (world units): the palm of radius r0 with three toe lobes of length `len` fanned `spread` radians either side of the forward
// direction. The height eases to 0 at the rim, so the foot rests on y = 0 and its toes are lobes of the same surface, not separate beads.
export interface OwlFootSpec {
  cx: number; // palm centre (world units)
  cz: number;
  r0: number; // palm radius
  len: number; // toe lobe length beyond the palm
  spread: number; // angle of the outer toes from straight ahead (radians)
  hgt: number; // height of the dome
}
export const owlFootSpecOf = (p: Record<string, number>): OwlFootSpec => ({ cx: p.cx ?? 0, cz: p.cz ?? 0, r0: p.r0 ?? 0.09, len: p.len ?? 0.17, spread: p.spread ?? 0.38, hgt: p.hgt ?? 0.07 });
// Outline radius at the angle th (0 = forward +z, positive toward +x).
export function owlFootRadius(sp: OwlFootSpec, th: number): number {
  let r = sp.r0;
  for (const c of [-sp.spread, 0, sp.spread]) r += sp.len * Math.exp(-0.5 * (wrapPi(th - c) / 0.17) ** 2);
  return r;
}
export class OwlFoot {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  constructor(sp: OwlFootSpec, rings = 7, segs = 72) {
    this.vertexCount = 1 + rings * segs;
    this.positions = new Float32Array(this.vertexCount * 3);
    this.normals = new Float32Array(this.vertexCount * 3);
    const P = this.positions;
    P.set([sp.cx, sp.hgt, sp.cz], 0);
    for (let r = 1; r <= rings; r++) {
      const rho = r / rings;
      for (let s = 0; s < segs; s++) {
        const th = -Math.PI + (2 * Math.PI * s) / segs;
        const R = owlFootRadius(sp, th);
        const infl = Math.min(1, Math.max(0, (R - sp.r0) / sp.len));
        const o = (1 + (r - 1) * segs + s) * 3;
        P[o] = sp.cx + R * rho * Math.sin(th);
        P[o + 1] = sp.hgt * (1 - 0.35 * infl * rho) * Math.pow(Math.max(0, 1 - rho * rho), 0.6);
        P[o + 2] = sp.cz + R * rho * Math.cos(th);
      }
    }
    const tri: number[] = [];
    for (let s = 0; s < segs; s++) tri.push(0, 1 + s, 1 + ((s + 1) % segs));
    for (let r = 1; r < rings; r++) {
      const a = 1 + (r - 1) * segs;
      const b = 1 + r * segs;
      for (let s = 0; s < segs; s++) {
        const s2 = (s + 1) % segs;
        tri.push(a + s, b + s, b + s2, a + s, b + s2, a + s2);
      }
    }
    // outward (up) orientation: flip when the first triangle's normal points down
    const n0y = (P[(tri[1]! * 3) + 2]! - P[tri[0]! * 3 + 2]!) * (P[tri[2]! * 3]! - P[tri[0]! * 3]!) - (P[tri[1]! * 3]! - P[tri[0]! * 3]!) * (P[tri[2]! * 3 + 2]! - P[tri[0]! * 3 + 2]!);
    if (n0y < 0) for (let t = 0; t < tri.length; t += 3) [tri[t + 1], tri[t + 2]] = [tri[t + 2]!, tri[t + 1]!];
    this.indices = Uint16Array.from(tri);
    const N = this.normals;
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t]! * 3, b = tri[t + 1]! * 3, c = tri[t + 2]! * 3;
      const ax = P[b]! - P[a]!, ay = P[b + 1]! - P[a + 1]!, az = P[b + 2]! - P[a + 2]!;
      const bx = P[c]! - P[a]!, by = P[c + 1]! - P[a + 1]!, bz = P[c + 2]! - P[a + 2]!;
      const fx = ay * bz - az * by, fy = az * bx - ax * bz, fz = ax * by - ay * bx;
      for (const o of [a, b, c]) {
        N[o] = N[o]! + fx;
        N[o + 1] = N[o + 1]! + fy;
        N[o + 2] = N[o + 2]! + fz;
      }
    }
    for (let v = 0; v < this.vertexCount; v++) {
      const o = v * 3;
      const l = Math.hypot(N[o]!, N[o + 1]!, N[o + 2]!) || 1;
      N[o] = N[o]! / l;
      N[o + 1] = N[o + 1]! / l;
      N[o + 2] = N[o + 2]! / l;
    }
  }
}
