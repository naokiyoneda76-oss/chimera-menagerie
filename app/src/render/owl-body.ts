// Fukuoka owl (feather round): a round, wide-bellied eagle-owl built from the owner's felt reference. ONE continuous egg-shaped surface carries the body and the head
// (no neck part), two shallow facial discs and sockets sculpted into the head, and its tone (cream face, darker back and crown) as vertex colours. Everything else is
// a shaped solid that overlaps it: layered folded-wing feathers lofted along the body, recessed eyeballs with real upper and lower lids, a short hooked beak, three-
// feather ear tufts and short feet. Pure TypeScript: no three.js, no DOM, no clock, no randomness. Lengths in the "unit" space are #84 units (ground y = 0, the crown at
// 2.64, the old tuft reference at 3.02); the world scale is `OWL_SCALE`.

export type V3 = [number, number, number];

// ---- constants (unit space) ----
export const OWL_YB = 1.6; // ring at the head group origin: nothing above it bends, so the head above is rigid
export const OWL_ROLL_Y = 2.1; // #85: centre of the head tilt
export const OWL_ROLL_FROM = 1.5; // #85: head tilt weight smoothstep(1.5, 2.64, y)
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

// Neutral body (unit space): half width rx and half depth rz, control points joined by a monotone cubic (no overshoot). Feather round: ONE round egg, widest at 0.4 to
// 0.5 of the height (the belly), a smooth shoulder into the head, a round crown at 2.64: no waist and no neck, as in the felt reference (width about 0.88 of the height).
export const OWL_TORSO = {
  // heights 0.02, 0.03, 0.06, 0.1, 0.15, 0.2, 0.3 ... 0.9, 0.96, 0.99, 1.0 of the crown height 2.64; half width / height 0.432 at the widest; the folded wings add about 0.05 each side,
  // so the whole owl is about 0.96 of its height wide (the felt reference: about 0.97)
  y: [0.02, 0.079, 0.158, 0.264, 0.396, 0.528, 0.792, 1.056, 1.32, 1.584, 1.848, 2.112, 2.376, 2.534, 2.614, 2.64],
  rx: [0.0, 0.449, 0.66, 0.766, 0.884, 1.003, 1.096, 1.13, 1.14, 1.109, 1.043, 0.937, 0.7, 0.422, 0.185, 0.0],
  rz: [0.0, 0.417, 0.614, 0.712, 0.822, 0.933, 1.019, 1.051, 1.061, 1.031, 0.97, 0.872, 0.651, 0.393, 0.172, 0.0],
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

// ---- face and tone on the head (feather round) ----
// The face is sculpted into the same surface as the rest of the body: two shallow dished discs (cream, with a soft scalloped edge and a faint raised rim) that meet at the
// centre line, and a deeper round socket around each eye. All of it is a displacement of the ring radius plus two vertex-colour weights; nothing floats above the body.
// Coordinates are the front view in unit space: x across, y up.
export const OWL_FACE = {
  eyeX: 0.43, eyeY: 1.95, // eye centres (x mirrored)
  discX: 0.43, discY: 1.9, discRx: 0.48, discRy: 0.45, // disc centres and semi axes (feather round 2: 12% larger than 0.43 x 0.40; the eyes and the beak do not move)
  lobes: 8, scallop: 0.05, // shallow feather ripples on the LOWER half of the outline only (R8: 3 tips there, at -45, -90 and -135 deg, about 6.7 head vertices per tip so they do not alias; R2: 10 lobes, 4 tips); the upper half is a smooth arc
  // R8: ONE disc. The two lobes are joined by a smooth union of width `blend` (in rho), so the disc has no crease on the centre line, is fully cream through the beak root
  // and its outline has a shallow waist at the top centre and at the chin. The R2 raised rim (a symmetric ring) is replaced by a lip: the dish rises to `lip` just inside
  // the outline (at rho lipAt) and eases back to the head outside it over lipOut, so the outline reads as the soft edge of a feathered disc, not as a flat ring.
  blend: 0.2, dish: 0.03, lip: 0.016, lipAt: 0.96, lipIn: 0.34, lipOut: 0.22,
  creamFrom: 0.8, creamTo: 1.04, // the cream fades over this rho range: about 0.11 units, more than two vertex spacings of the head mesh, so the colour edge does not alias
  socket: 0.05, socketSigma: 0.23, // extra depth around the eye
} as const;
const sstep = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * t * (t * (6 * t - 15) + 10);
};
const TAU = 2 * Math.PI;
const wrapPi = (a: number): number => {
  const t = (((a + Math.PI) % TAU) + TAU) % TAU;
  return t - Math.PI;
};
// Normalised radius of one lobe (sx = -1 left, 1 right) at (x, y): 1 on its outline. The outline ripples only below the lobe centre: the ripple is weighted by how far the
// angle points down (sin th < 0), so the lower half reads as short feather tips and the upper half stays a smooth arc.
export function owlLobeRho(x: number, y: number, sx: number): number {
  const F = OWL_FACE;
  const u = (x - sx * F.discX) / F.discRx;
  const v = (y - F.discY) / F.discRy;
  const th = Math.atan2(v, u * sx);
  const lower = sstep(0, 0.5, -Math.sin(th));
  return Math.hypot(u, v) / (1 + F.scallop * lower * Math.cos(F.lobes * th));
}
// Normalised radius of the face disc at (x, y) (R8): the smooth union (log-sum-exp minimum, width blend) of the two lobes, symmetric in x and smooth everywhere.
export function owlDiscRho(x: number, y: number): number {
  const F = OWL_FACE;
  const a = owlLobeRho(x, y, -1);
  const b = owlLobeRho(x, y, 1);
  const m = Math.min(a, b);
  return m - F.blend * Math.log(Math.exp(-(a - m) / F.blend) + Math.exp(-(b - m) / F.blend));
}
// Displacement of the surface (unit space, negative = into the head) and the cream weight at the front-view point (x, y).
export function owlFaceField(x: number, y: number): { dh: number; cream: number } {
  const F = OWL_FACE;
  const rho = owlDiscRho(x, y);
  const dish = -F.dish * (1 - sstep(0.4, 1, rho));
  // the lip: rises over lipIn to its top at lipAt (as the dish ends), falls over lipOut beyond it (smooth on both sides: no ring, no step)
  const rim = F.lip * (rho < F.lipAt ? sstep(F.lipAt - F.lipIn, F.lipAt, rho) : 1 - sstep(F.lipAt, F.lipAt + F.lipOut, rho));
  const de = Math.min(Math.hypot(x - F.eyeX, y - F.eyeY), Math.hypot(x + F.eyeX, y - F.eyeY));
  const socket = -F.socket * Math.exp(-((de / F.socketSigma) ** 2));
  return { dh: dish + rim + socket, cream: 1 - sstep(F.creamFrom, F.creamTo, rho) };
}
export const owlFaceHeight = (x: number, y: number): number => owlFaceField(x, y).dh;
// R8: head-roll weight of a body vertex at unit height y and ring angle psi (rxu: the ring's half width in unit space; ringW: the ring's own weight owlRollWeight(y)).
// Within OWL_FACE_ROLL.core of an eye centre (front view, front half of the head) it is the eye's weight owlRollWeight(eyeY), easing back to the ring weight by
// OWL_FACE_ROLL.out; the beak root (0.46 from the eye centres) keeps its ring weight, like the beak part.
export const OWL_FACE_ROLL = { core: 0.34, out: 0.43 } as const;
export function owlFaceRollWeight(y: number, psi: number, rxu: number, ringW: number): number {
  const sinP = Math.sin(psi);
  if (sinP <= 0) return ringW;
  const x = rxu * Math.cos(psi);
  const F = OWL_FACE;
  const de = Math.min(Math.hypot(x - F.eyeX, y - F.eyeY), Math.hypot(x + F.eyeX, y - F.eyeY));
  const m = (1 - sstep(OWL_FACE_ROLL.core, OWL_FACE_ROLL.out, de)) * smooth(0.05, 0.3, sinP);
  return ringW + (owlRollWeight(F.eyeY) - ringW) * m;
}
// rxu, rzu: the section half axes in unit space at this ring. Returns the radial scale of the vertex at angle psi (0 = +x side, pi / 2 = front, negative = back), the
// cream weight (face discs) and the cape weight (the darker back, sides of the head and crown).
export function owlSection(y: number, psi: number, rxu: number, rzu: number): { scale: number; cream: number; cape: number } {
  let scale = 1;
  let cream = 0;
  const sinP = Math.sin(psi);
  if (y > 1.35 && y < 2.6 && sinP > 0) {
    const front = smooth(0.05, 0.4, sinP);
    const x = rxu * Math.cos(psi);
    const f = owlFaceField(x, y);
    const rl = Math.hypot(x, rzu * sinP) || 1;
    scale += (front * f.dh) / rl;
    cream = front * f.cream;
  }
  const back = smooth(0.0, 0.7, -sinP) * smooth(1.0, 1.5, y);
  const headSide = smooth(1.5, 1.9, y) * (1 - smooth(0.2, 0.8, sinP));
  const crown = smooth(2.2, 2.4, y);
  const cape = Math.max(back, headSide, crown) * (1 - cream);
  return { scale, cream, cape };
}

export interface OwlTessellation {
  rings: number; // including the two pole rings
  sides: number;
}
// Chosen by measurement (see owl-body.test.ts): 76 rings (74 full rings and two poles) x 128 sides = 9474 vertices, 18944 triangles; the face discs, their soft edge and the
// eye sockets need the fine head mesh (about 0.05 units between vertices).
export const OWL_TESSELLATION: OwlTessellation = { rings: 76, sides: 128 };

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
  // The face (discs, sockets) changes the section radius at other angles too: refine on a fan of angles as well.
  const fan: Float64Array[] = [];
  for (const psi of [0.4, 0.9, 1.3, Math.PI / 2, Math.PI - 1.3, Math.PI - 0.9, Math.PI - 0.4, -Math.PI / 2]) {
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
  // Seed the head and the face (y 1.4 to 2.56) with evenly spaced rings so the disc edges and sockets are resolved by the tessellation, then refine the rest greedily.
  const seed = new Set<number>([0, t.n - 1]);
  for (let y = 1.4; y <= 2.56; y += 0.04) {
    let i = 0;
    while (i + 1 < t.n && t.y[i + 1]! <= y) i++;
    seed.add(i);
  }
  const idx = [...seed].sort((p, q) => p - q).slice(0, count);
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
  private readonly sect: Float32Array; // per vertex section scale (face discs and sockets)
  readonly tone: Float32Array; // two colour weights per vertex: [cream face, darker cape]; 0 0 = the body colour
  private readonly rollW: Float32Array; // R8: head-roll weight per ring vertex (the ring weight, or the eye's weight around each eye)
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
    this.tone = new Float32Array(this.vertexCount * 2);
    for (let r = 0; r < R; r++) {
      const i = this.ring[r + 1]!;
      const y = this.spine.uy[i]!;
      const f = owlRadiusFactor(shape, y);
      const rxu = (Math.sqrt(Math.max(0, table().u[i]!)) * f) || 0;
      const rzu = (Math.sqrt(Math.max(0, table().w[i]!)) * f) || 0;
      for (let j = 0; j < S; j++) {
        const sec = owlSection(y, (2 * Math.PI * j) / S, rxu, rzu);
        this.sect[r * S + j] = sec.scale;
        this.tone[(1 + r * S + j) * 2] = sec.cream;
        this.tone[(1 + r * S + j) * 2 + 1] = sec.cape;
      }
    }
    // R8: around each eye the face rolls with the eyeball's own weight (it is one rigid part placed by its centre), fading back to the ring weight a little outside the ball,
    // so the head tilt no longer shears the face past the eye (owlFaceRollWeight)
    this.rollW = new Float32Array(R * S);
    for (let r = 0; r < R; r++) {
      const i = this.ring[r + 1]!;
      const y = this.spine.uy[i]!;
      const rxu = Math.sqrt(Math.max(0, table().u[i]!)) * owlRadiusFactor(shape, y);
      for (let j = 0; j < S; j++) this.rollW[r * S + j] = owlFaceRollWeight(y, (2 * Math.PI * j) / S, rxu, this.spine.rw[i]!);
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
      for (let j = 0; j < S; j++) {
        const psi = roll * this.rollW[r * S + j]!;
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
// Ear tuft (feather round): THREE short feathers per side fanned like the felt reference, rooted in the upper corner of the head and flowing outward about 30 degrees
// from vertical. Per feather: root (x, y, z), direction angle from vertical (radians, outward), length and half width (unit space); owlTuftFeather builds the spine.
export const OWL_TUFT = {
  root: [0.62, 2.28, -0.03] as V3,
  feathers: [
    { ang: 0.6, len: 0.5, w: 0.13, dz: -0.05 }, // the outer, lower feather
    { ang: 0.85, len: 0.6, w: 0.14, dz: 0 }, // the long middle feather
    { ang: 1.1, len: 0.46, w: 0.12, dz: 0.05 }, // the inner short feather, laid forward
  ],
} as const;
export const OWL_TUFT_FLAT = 0.4; // z squash of a tuft
// The spine and the radius profile of one tuft feather, mirrored by the caller: a leaf that is widest at 40% of its length and ends in a round tip.
export function owlTuftFeather(k: number): { points: V3[]; radius: number[] } {
  const T = OWL_TUFT;
  const f = T.feathers[k]!;
  const n = 9;
  const points: V3[] = [];
  const radius: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const bend = 0.18 * t * t; // the feather curves a little further outward toward its tip
    const a = f.ang + bend;
    points.push([T.root[0] + Math.sin(a) * f.len * t, T.root[1] + Math.cos(a) * f.len * t, T.root[2] + f.dz * t]);
    radius.push(f.w * Math.max(0.3, Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * Math.pow(t, 0.8))), 0.7)));
  }
  return { points, radius };
}

// ---- beak and eyes (unit space) ----
// Beak (feather round): short, central, curving down; its root sits ON the face (0.02 under the surface, not buried), it is 0.07 H long and ends in a fine point.
export const OWL_BEAK_84 = { x: 0, y: 1.78, radius: 0.12, length: 0.2, drop: 0.85, off: -0.02, narrow: 0.85 } as const;
// Eyes: a big recessed eyeball (radius r, sunk `sink` under the surface so about a third of it stands out), with an iris of angular radius `ia`, a pupil of `pa`.
export const OWL_LID_TUCK = 0.14; // R8, radians (at rest 0; Fresh rest 0.1 gives 0.07; gone from rest 0.2, so Wilted (0.35) is unchanged)
export const OWL_EYE = { x: 0.43, y: 1.95, r: 0.29, sink: 0.15, ia: 0.95, pa: 0.42 } as const;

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
  lens: number; // 1 = symmetric lens (patches), 2 = rounded-end plate, 3 = tapering wedge (a tail), 4 = feather, 0 = wing teardrop
  edgePow: number; // exponent of the across-width height profile (1 - u^2)^edgePow: 0.65 = blunt edge, 1.5 = edge tangent to the body (a root that blends in)
  rootLen: number; // share of the length over which the outline opens from the root point (0.16 = quick, 0.3 = a long slender root that blends in)
  thickPow: number; // exponent of the height against the outline width d(s): small = thick quickly, 1 = grows linearly out of the root
  reach: number; // extra height at the bottom end (unit space, grows as s^reachPow): a wing tip running out past the body into the tail
  reachPow: number;
  under?: readonly OwlLoftSpec[]; // lofts this one lies over: its edge starts on their surface (plus lift), so a feather rests ON the layer below and never floats above it
  bend?: number; // R4: the axis bows by bend x sin(pi s) (radians, positive = toward the front): a wing that curves out over the flank and back toward the tail
  pathTop?: number; // R4: the axis path is parametrised over [pathTop, pathBottom] (default the loft's own top and bottom), so the tiers of one wing share one path
  pathBottom?: number;
  hem?: OwlHem; // R5, lens 5 (a mantle): the lower edge, a curve across the width instead of a point
}
// The lower edge of a mantle (lens 5) at the across-width position u in [-1, 1]: base height at the centre, dropping by droop x u^2 toward the sides, with `lobes` shallow
// rounded feather tips of depth `depth` (an odd count puts one tip on the centre line, so the midline is a rounded end, never a notch or a point).
export interface OwlHem {
  base: number;
  droop: number;
  lobes: number;
  depth: number;
  crown: number; // the top edge: the loft's top at the centre, falling by crown x (1 - sqrt(1 - u^2)) toward the sides (a circular arc: flat over the nape, no peak)
  shoulder?: number; // R6: the outer half of the hem (|u| from 0.5 to 1) drops by this much more, so the outer tips run down onto the wing shoulders (0 = R5)
  slope?: number; // R9: the hem rises by slope x u toward the front (u > 0) and falls toward the back: a diagonal lower edge on the folded wing (0 = symmetric)
  soft?: boolean; // R9: rounded notches between the tips too (depth x cos^2 instead of |cos|: no cusp anywhere on the edge)
}
export const owlHemY = (h: OwlHem, u: number): number => {
  const c = Math.cos((Math.PI * h.lobes * u) / 2);
  return h.base - h.droop * u * u - (h.shoulder ?? 0) * sstep(0.5, 1, Math.abs(u)) - h.depth * (h.soft ? c * c : Math.abs(c)) + (h.slope ?? 0) * u;
};
// Shares of the loft length where the column at u starts (the top arc) and ends (the hem; 1 at its lowest point, which is the loft's bottom).
const hemStart = (W: OwlLoftSpec, u: number): number => (W.hem === undefined ? 0 : (W.hem.crown * (1 - Math.sqrt(Math.max(0, 1 - u * u)))) / (W.top - W.bottom));
const hemEnd = (W: OwlLoftSpec, u: number): number => (W.hem === undefined ? 1 : (W.top - owlHemY(W.hem, u)) / (W.top - W.bottom));
// Position along the column at u: 0 on the top arc, 1 on the hem.
const hemT = (W: OwlLoftSpec, s: number, u: number): number => (s - hemStart(W, u)) / (hemEnd(W, u) - hemStart(W, u));
// Axis angle of a loft at unit height y (R4: on its own path, bowed by bend). Without bend and path this is the earlier axis0 + (axis1 - axis0) s^1.15, bit for bit.
export function owlLoftAxis(W: OwlLoftSpec, y: number): number {
  const t0 = W.pathTop ?? W.top;
  const t1 = W.pathBottom ?? W.bottom;
  const sp = Math.max(0, Math.min(1, (t0 - y) / (t0 - t1)));
  const a = W.axis0 + (W.axis1 - W.axis0) * Math.pow(sp, 1.15);
  return W.bend === undefined ? a : a + W.bend * Math.sin(Math.PI * sp);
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
  sp.lens === 4
    ? Math.pow(Math.sin(Math.PI * Math.pow(s, sp.round)), 0.7) // a feather: widest at about 40% of its length, pointed (round < 1) or blunt (round near 1) at the tip
    : sp.lens === 6
    ? Math.sqrt(sstep(0, 0.2, s)) * (1 - 0.85 * Math.pow(s, 1.8)) * Math.sqrt(1 - sstep(0.9, 1, s)) // R7 wing mass: a round shoulder, full through the flank, tapering to the tip
    : sp.lens === 7
    ? Math.sqrt(sstep(0, 0.2, s)) * (1 - 0.45 * Math.pow(s, 1.4)) // R9 wing cover: a round shoulder narrowing toward the hem (its lower edge is the hem, not a point)
    : sp.lens === 5
    ? 0.8 + 0.2 * smooth(0, 0.7, s) // a mantle: nearly its full width from the nape down (its top edge is the crown arc, its lower edge the hem)
    : sp.lens === 3
    ? Math.sqrt(smooth(0, sp.rootLen, s)) * (1 - 0.93 * Math.pow(s, 1.1)) * Math.sqrt(1 - smooth(0.9, 1, s)) // a feather wedge: widest at the root, tapering to a narrow rounded tip
    : sp.lens === 2
    ? Math.sqrt(smooth(0, 0.2, s)) * Math.sqrt(1 - smooth(0.78, 1, s)) // rounded at both ends, widest in the middle and toward the end
    : sp.lens !== 0 ? Math.pow(Math.sin(Math.PI * s), 0.6) : Math.pow(1 - s, sp.round) * Math.sqrt(smooth(0, sp.rootLen, s)); // d(s): 0 at both ends

// The analytic height (world units) of a loft above the body surface at unit height y and ring angle psi: 0 outside its outline. The same formula as the vertices of OwlWing,
// so a loft that lies `under` another one can start its edge exactly on that surface. As a layer UNDER another loft (asUnder) the outline is widened by a short fall-off band
// (40% of the local half width plus 0.045 rad) in which the edge height eases to 0: the loft above then clears the real rim of the one below (whose mesh edge stands `lift`
// high) and rises over it in a smooth ramp instead of a stair, so the two meshes never cross.
// The height is a pure function of (spec, scale, y, psi, asUnder) and the specs are never mutated, so it is memoised per spec: every layer of a stack is asked for the same
// point by every layer above it, and without the memo that recursion grows exponentially with the number of layers (the R3 feather test spent 240 s in it).
const LOFT_HEIGHT_MEMO = new WeakMap<OwlLoftSpec, Map<string, number>>();
export function owlLoftHeight(W: OwlLoftSpec, scale: number, y: number, psi: number, asUnder = false): number {
  let memo = LOFT_HEIGHT_MEMO.get(W);
  if (memo === undefined) {
    memo = new Map();
    LOFT_HEIGHT_MEMO.set(W, memo);
  }
  const key = `${scale},${y},${psi},${asUnder ? 1 : 0}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const h = loftHeightAt(W, scale, y, psi, asUnder);
  memo.set(key, h);
  return h;
}
function loftHeightAt(W: OwlLoftSpec, scale: number, y: number, psi: number, asUnder: boolean): number {
  const s = (W.top - y) / (W.top - W.bottom);
  if (!(s > 0 && s < 1)) return 0;
  const d = loftShape(s, W);
  const axis = owlLoftAxis(W, y);
  const a = Math.abs(wrapPi(psi - axis));
  const edge = W.half * d;
  if (W.lens === 5) {
    // the mantle is the top layer (nothing lies on it), so it has no fall-off band; below its hem it is absent
    if (!(a < edge && d > 1e-6)) return 0;
    const t = hemT(W, s, a / edge);
    if (!(t > 0 && t < 1)) return 0;
    return Math.max(0, owlLoftOffset(W, scale, s, a / edge, d) + owlUnderHeight(W, scale, y, psi));
  }
  if (W.lens === 7) {
    // R9 wing cover: a signed position across (u > 0 toward the front: its hem slopes), cut at the hem. As a layer under the mantle it keeps a short fall-off band beyond
    // its outline and below its hem, so the mantle rises over its rim in a ramp, like over every other tier
    const us = wrapPi(psi - axis) / (edge || 1e-9);
    if (d > 1e-6 && a < edge) {
      const t = hemT(W, s, us);
      if (t > 0 && t < 1) return Math.max(0, owlLoftOffset(W, scale, s, us, d) + owlUnderHeight(W, scale, y, psi));
    }
    if (!asUnder || d <= 1e-6) return 0;
    const band = 0.4 * edge + 0.045;
    const fA = a < edge ? 1 : a < edge + band ? sstep(0, 1, (edge + band - a) / band) : 0;
    const below = owlHemY(W.hem!, Math.max(-1, Math.min(1, us))) - y;
    const fB = below <= 0 ? 1 : below < 0.06 ? sstep(0, 1, (0.06 - below) / 0.06) : 0;
    return Math.max(0, (-W.sink + W.lift) * scale * fA * fB);
  }
  if (a < edge && d > 1e-6) return Math.max(0, owlLoftOffset(W, scale, s, a / edge, d) + owlUnderHeight(W, scale, y, psi));
  if (!asUnder) return 0;
  const band = 0.4 * edge + 0.045;
  if (a >= edge + band) return 0;
  const f = sstep(0, 1, (edge + band - a) / band);
  return Math.max(0, ((-W.sink + W.lift) * scale + W.reach * scale * Math.pow(s, W.reachPow)) * f);
}
const owlUnderHeight = (W: OwlLoftSpec, scale: number, y: number, psi: number): number => {
  let m = 0;
  for (const u of W.under ?? []) m = Math.max(m, owlLoftHeight(u, scale, y, psi, true));
  return m;
};
const owlLoftOffset = (W: OwlLoftSpec, scale: number, s: number, u: number, d: number): number => {
  // the mantle (lens 5) grows out of the head along its top arc (0 there) and rolls down to the layer under it over the last 18% of each column (R6; R5 35%): the hem stays
  // closed (no open edge or gap) but its rounded tips now turn into shade like the ends of feathers lying over the wing
  const T =
    W.lens === 6
      ? // R7: rises out of the body at the very top, thickest just below (the upper root) and thinning down; the centre always stands at least the sink above the body, so
        // no part of the mass lies just under the body surface (no coincident surfaces down to the tip)
        (W.sink + (W.thick - W.sink) * sstep(0, W.rootLen, s) * Math.pow(1 - s, W.thickPow)) * scale
      : W.lens === 7
      ? // R9: grows out of the shoulder (0 at the top), thins toward the hem and rolls down onto the layer under it over the last 30% of each column, so the cover ends in
        // soft, shallow feather tips (no raised plate edge)
        W.thick * scale * sstep(0, W.rootLen, s) * (1 - 0.5 * hemT(W, s, u)) * Math.sqrt(Math.max(0, 1 - smooth(OWL_COVER_ROLL, 1, hemT(W, s, u))))
      : W.lens === 5
      ? W.thick * scale * smooth(0, W.rootLen, hemT(W, s, Math.abs(u))) * Math.sqrt(Math.max(0, 1 - smooth(OWL_MANTLE_HEM_ROLL, 1, hemT(W, s, Math.abs(u)))))
      : W.thick * scale * Math.pow(d, W.thickPow) * (W.lens === 1 || W.lens === 2 ? 1 : 1 - 0.4 * s);
  return (-W.sink + W.lift) * scale + W.reach * scale * Math.pow(s, W.reachPow) + T * Math.pow(Math.max(0, 1 - u * u), W.edgePow);
};

export class OwlWing {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  readonly spine: OwlSpine;
  readonly side: number;
  readonly spec: OwlLoftSpec;
  private readonly k: number;
  readonly fade: Float32Array; // per vertex: weight of the scene's fade colour (R6: the mantle's top arc; 0 elsewhere)
  private readonly ringOf: Int32Array; // dense spine index of each vertex (one per row, except the mantle whose columns end on the hem at different heights)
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
    this.ringOf = new Int32Array(this.vertexCount);
    this.fade = new Float32Array(this.vertexCount);
    this.ox = new Float64Array(this.vertexCount);
    this.oz = new Float64Array(this.vertexCount);
    const nearestRing = (y0: number): number => {
      let i = 0;
      while (i + 1 < sp.n && sp.uy[i + 1]! <= y0) i++;
      if (i + 1 < sp.n && sp.uy[i + 1]! - y0 < y0 - sp.uy[i]!) i++; // the nearest dense ring (spacing about 0.005)
      return i;
    };
    const place = (v: number, i: number, y: number, u: number): void => {
      // The vertex sits on ring i: its height, the outline and the layers under it are all evaluated at the ring height (y), so the surface has no row-to-row noise.
      const s = (W.top - y) / (W.top - W.bottom);
      const d = loftShape(s, W);
      const psi = owlLoftAxis(W, y) + u * W.half * d;
      const h = owlLoftOffset(W, shape.s, s, u, d) + owlUnderHeight(W, shape.s, y, psi);
      const a = sp.rx[i]!;
      const b = sp.rz[i]!;
      const ex = Math.cos(psi);
      const ez = Math.sin(psi);
      const nx = ex / a;
      const nz = ez / b;
      const nl = Math.hypot(nx, nz) || 1;
      this.ringOf[v] = i;
      this.ox[v] = this.side * (a * ex + (nx / nl) * h);
      this.oz[v] = b * ez + (nz / nl) * h;
    };
    for (let r = 0; r < R; r++) {
      const q = r / (R - 1);
      if (W.lens === 5 || W.lens === 7) {
        // the mantle and (R9) the wing cover: each column runs from the top arc to the hem at its own u (the end rows keep their exact heights, the others sit on the nearest ring)
        for (let c = 0; c < C; c++) {
          const u = (2 * c) / (C - 1) - 1;
          const s0 = hemStart(W, u);
          const y0 = W.top + (W.bottom - W.top) * (s0 + q * (hemEnd(W, u) - s0));
          const i = nearestRing(y0);
          place(r * C + c, i, r === 0 || r === R - 1 ? y0 : sp.uy[i]!, u);
          if (W.lens === 5) this.fade[r * C + c] = 1 - sstep(0, OWL_MANTLE_FADE, q);
        }
        continue;
      }
      const y0 = W.top + (W.bottom - W.top) * q;
      const i = nearestRing(y0);
      const y = r === 0 ? W.top : r === R - 1 ? W.bottom : sp.uy[i]!;
      for (let c = 0; c < C; c++) place(r * C + c, i, y, (2 * c) / (C - 1) - 1);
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

  // theta: head angle (forward droop); roll: the head tilt amplitude (about z, full weight), applied with the same per-ring weight and centre as the body surface, so the
  // feathers high on the back stay on the surface while the head tilts. Rewrites positions and normals in place.
  update(theta: number, roll = 0): void {
    const sp = this.spine;
    sp.integrate(theta);
    const C = this.spec.cols;
    const R = this.spec.rows;
    const P = this.positions;
    const rc = sp.rollCentre();
    let ring = -1;
    let f = sp.frame(this.ringOf[0]!, theta);
    let a = 0;
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const v = r * C + c;
        if (this.ringOf[v] !== ring) {
          ring = this.ringOf[v]!;
          f = sp.frame(ring, theta);
          a = roll * sp.rw[ring]!;
        }
        const x = this.ox[v]!;
        const z = this.oz[v]!;
        const px = f.centre[0] + f.x[0] * x + f.z[0] * z;
        const py = f.centre[1] + f.x[1] * x + f.z[1] * z;
        const pz = f.centre[2] + f.x[2] * x + f.z[2] * z;
        if (a === 0) {
          P[v * 3] = px / this.k;
          P[v * 3 + 1] = py / this.k;
          P[v * 3 + 2] = pz / this.k;
        } else rollAbout(P, v * 3, px, py, pz, rc, a, this.k);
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

// ---- folded wing and mantle (feather round 4) ----
// Each side has ONE folded wing mass: a lofted volume (group 2, the deep tone) that starts at the upper shoulder behind the side line, bows out over the flank and runs down
// and back to a point at the hip, beside the tail root. Three broad tiers lie on it, nested like the folded wing of the felt reference: the long primaries (dark) that
// cover nearly the whole wing and taper to its tip, the secondaries (tan) that end at mid flank with a rounded edge, and the coverts (dark) that cap the shoulder. All three
// follow the wing's own path (pathTop / pathBottom), so they read as one wing, not as copies of a feather placed around a sphere; their visible lower edges are the fold lines.
// Over the upper back one low mantle (R5) spreads from the nape to the shoulders and lies over both wing tops. Every tier and the mantle start their edges on
// the layers under it (OwlLoftSpec `under`, plus a shallow lift), so nothing floats and no two surfaces cross. The tiers are thin and their height falls off toward the
// outline (edgePow 1.6), so they soften outward instead of standing up like plates. `group` selects the tone (0 dark, 1 tan, 2 deep) so each group is one mesh with one
// colour. `spread` (0 or 1) lifts the tiers a little and flares the tips for a storm (the limb type `wings` or `sails`); the layout does not change.
// Angles are side-local: 0 = this side (+x for the right side), pi / 2 = the front, -pi / 2 = the back centre line.
export const OWL_WING_PATH = { top: 1.9, bottom: 0.3, axis0: -0.92, axis1: -1.15, bend: 1.0 } as const; // the shoulder at 0.72 of the height, the hip at 0.11
// R7: the wing mass is a lens-6 loft. It is thickest at the upper root (0.17 at about 16% of its length; R6 0.13 at about 30%), thins steadily to the tip, and its height
// meets the body tangentially across the width (edgePow 2) and at the top (it grows out of the shoulder from 0), so the root is filled and the body's roundness continues
// into it; there is no plate edge. Its edge is sunk 0.015, enough for a clean intersection with the body.
const OWL_VOLUME: OwlLoftSpec = { ...OWL_WING, ...OWL_WING_PATH, rows: 56, cols: 33, half: 0.7, thick: 0.2, sink: 0.08, lift: 0, round: 0.5, lens: 6, edgePow: 1.5, rootLen: 0.3, thickPow: 1.0, reach: 0, reachPow: 2 };
// The mantle (R5): ONE shallow surface over the upper back, centred on the back's centre line and built once (by the right side's mesh), so there is no seam at the
// midline. Its top edge is a circular arc over the nape (2.42 at the centre, 0.92 of the height, falling by 0.5 toward the sides), it keeps nearly its full width (half width
// 1.2 rad: it ends just behind each side line, on the wing tops) down to the shoulders, and only its lower edge is shaped: 5 shallow rounded feather tips (depth 0.06), the
// centre one on the midline, the hem dropping by 0.12 toward the sides into the wings. It is thin (0.035), grows out of the head along the top arc and eases back to the
// surface before the hem and toward the sides, so it lies low along the body. Dark tone (group 0), like the felt reference's darker back.
// R6: the outer tips run on down over the wing shoulders (shoulder 0.28, about 11% of the height) and the mantle reaches a little further toward each side line (half width
// 1.35 rad; R5 1.2), so the shoulder feathers lie back over the wing in the same direction as its tiers instead of stopping above it.
export const OWL_MANTLE_HEM: OwlHem = { base: 1.66, droop: 0.12, lobes: 5, depth: 0.06, crown: 0.5, shoulder: 0.28 };
export const OWL_MANTLE = { group: 0, top: 2.42, half: 1.35, thick: 0.035 } as const;
// R6: the mantle's colour fades from the body's back tone (the scene's edgeColor of the dark feathers) at its top arc to its own colour over the first 45% of each column,
// so its upper edge has no hard colour step; the hem keeps its contrast.
export const OWL_MANTLE_FADE = 0.45;
// R9: the wing cover's lower edge: at 0.8 on the wing's axis, 0.18 higher at its front edge and 0.18 lower at its back edge, 3 soft tips 0.07 deep; it rolls onto the
// layers under it from 70% of each column
export const OWL_COVER_HEM: OwlHem = { base: 0.8, droop: 0, lobes: 3, depth: 0.07, crown: 0, slope: 0.18, soft: true };
export const OWL_COVER_ROLL = 0.7;
export const OWL_MANTLE_HEM_ROLL = 0.72; // start of the hem's roll-off along each column (R9; R6 to R8 0.82, R5 0.65): the mantle eases onto the wing covers in a longer, softer edge
export function owlFeatherLayouts(spread: number, side = 1): { group: number; spec: OwlLoftSpec; mantle?: boolean }[] {
  const out: { group: number; spec: OwlLoftSpec; mantle?: boolean }[] = [];
  const base = { ...OWL_WING, cols: 21, sink: 0, thick: 0.03, edgePow: 1.6, thickPow: 0.8, rootLen: 0.3, lift: 0.007 + spread * 0.02, lens: 0, reach: 0, reachPow: 2.2 };
  const wing = { ...OWL_WING_PATH, pathTop: OWL_WING_PATH.top, pathBottom: OWL_WING_PATH.bottom };
  const stack: OwlLoftSpec[] = [OWL_VOLUME];
  const lay = (group: number, o: Partial<OwlLoftSpec>, extra: { mantle?: boolean } = {}): OwlLoftSpec => {
    const m: OwlLoftSpec = { ...base, under: [...stack], ...o };
    out.push({ group, spec: m, ...extra });
    stack.push(m);
    return m;
  };
  out.push({ group: 2, spec: OWL_VOLUME });
  // R7: four short flight feathers (dark) at the lower wing, each pointing down and back from the mid flank, fanned from the front to the back edge of the wing and laid
  // front to back so each lies over the one in front (only their tips step), then ONE rounded covert cap (tan) from the shoulder over their roots.
  // R9: three short, thin, blunt flight feathers (dark), fanned front to back and pointing down and back; their roots lie under the wing cover, so only their rounded tips
  // show below its hem (R7/R8: four longer blades starting under a cap that ended at y 1.15, which left a hard step and a second edge on the flank)
  const flight = [
    // da: the root's angle from the wing's own axis at the root height; tip: the tip's angle (side-local), fanned down and back but never past -1.08 (the tail root
    // keeps its clearance: no wing layer comes nearer than 0.43 rad to the back centre line, as in R4 to R8)
    { top: 1.05, bottom: 0.5, da: 0.26, tip: -0.62 },
    { top: 1.0, bottom: 0.41, da: 0.04, tip: -0.86 },
    { top: 0.95, bottom: 0.35, da: -0.18, tip: -1.08 },
  ];
  for (const f of flight) {
    const a0 = owlLoftAxis(OWL_VOLUME, f.top) + f.da;
    const a1 = f.tip;
    lay(0, { top: f.top, bottom: f.bottom, axis0: a0, axis1: a1, half: 0.24, lens: 4, round: 0.9, thick: 0.02, edgePow: 1.8, rows: 34, cols: 15, reach: spread * 0.12 });
  }
  // R9: ONE wing cover (tan) on the wing's own path, from the shoulder down over the flank: it narrows as it goes and ends on a lower edge that slants down toward the back
  // (OWL_COVER_HEM) with 3 soft rounded tips over the flight feathers' roots; it thins and rolls onto the layers under it before that edge
  let coverBottom = Infinity;
  for (let i = 0; i <= 400; i++) coverBottom = Math.min(coverBottom, owlHemY(OWL_COVER_HEM, -1 + i / 200));
  lay(1, { ...wing, top: 1.89, bottom: coverBottom, half: 0.52, lens: 7, thick: 0.03, edgePow: 1.8, rootLen: 0.25, rows: 44, cols: 31, hem: OWL_COVER_HEM });
  // The mantle: built by the right side only, in its coordinates (psi as seen from +x), over both wings (the left wing is the right one mirrored, psi -> pi - psi).
  if (side >= 0) {
    // psi -> pi - psi flips the axis path, its bow included
    const mirror = (sp: OwlLoftSpec): OwlLoftSpec => ({ ...sp, axis0: Math.PI - sp.axis0, axis1: Math.PI - sp.axis1, ...(sp.bend === undefined ? {} : { bend: -sp.bend }), under: sp.under?.map(mirror) });
    let bottom = Infinity;
    for (let i = 0; i <= 400; i++) bottom = Math.min(bottom, owlHemY(OWL_MANTLE_HEM, -1 + i / 200));
    const back = -Math.PI / 2;
    const m: OwlLoftSpec = {
      ...base, lens: 5, rows: 34, cols: 81, top: OWL_MANTLE.top, bottom, axis0: back, axis1: back, half: OWL_MANTLE.half, thick: OWL_MANTLE.thick, edgePow: 1.4, rootLen: 0.3,
      hem: OWL_MANTLE_HEM, under: [...stack, ...stack.map(mirror)],
    };
    out.push({ group: OWL_MANTLE.group, spec: m, mantle: true });
  }
  return out;
}
export const owlFeatherLayout = (group: number, spread: number, side = 1): OwlLoftSpec[] => owlFeatherLayouts(spread, side).filter((e) => e.group === group).map((e) => e.spec);
export class OwlFeathers {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  readonly fade: Float32Array; // per vertex, see OwlWing.fade
  private readonly wings: OwlWing[];
  private readonly offsets: number[] = [];

  constructor(shape: OwlShape, k: number, side: number, group: number, spread: number) {
    this.wings = owlFeatherLayout(group, spread, side).map((sp) => new OwlWing(shape, k, side, sp));
    let n = 0;
    let tris = 0;
    for (const w of this.wings) {
      this.offsets.push(n);
      n += w.vertexCount;
      tris += w.indices.length;
    }
    this.vertexCount = n;
    this.positions = new Float32Array(n * 3);
    this.normals = new Float32Array(n * 3);
    this.fade = new Float32Array(n);
    this.wings.forEach((w, i) => this.fade.set(w.fade, this.offsets[i]!));
    const idx = new Uint16Array(tris);
    let t = 0;
    this.wings.forEach((w, i) => {
      for (let q = 0; q < w.indices.length; q++) idx[t++] = w.indices[q]! + this.offsets[i]!;
    });
    this.indices = idx;
    this.update(0);
  }
  // theta: head angle (forward droop), roll: the head tilt: the feathers follow the bent and tilted spine exactly as the body surface does.
  update(theta: number, roll = 0): void {
    this.wings.forEach((w, i) => {
      w.update(theta, roll);
      this.positions.set(w.positions, this.offsets[i]! * 3);
      this.normals.set(w.normals, this.offsets[i]! * 3);
    });
  }
}

// ---- eyes (feather round): a recessed eyeball with real lids ----
// The eyeball is a spherical cap with vertex colours (slot 0 iris, 1 pupil, 2 dark rim, 3 highlight, 4 iris ring) so the iris, pupil and highlights are part of the ball:
// nothing floats over the head. It is built around its own centre; the part position places it.
export interface OwlEyeSpec {
  r: number; // ball radius (world units)
  ia: number; // iris angular radius (radians)
  pa: number; // pupil angular radius
  gaze: number; // iris and pupil turned up by this angle (the wilted gaze)
  fx: number; // forward direction of the eye (the surface normal)
  fy: number;
  fz: number;
  hlLow: number; // 1: the big highlight sits low (wilted), 0: high
}
export const owlEyeSpecOf = (p: Record<string, number>): OwlEyeSpec => ({ r: p.r ?? 0.24, ia: p.ia ?? 0.66, pa: p.pa ?? 0.3, gaze: p.gaze ?? 0, fx: p.fx ?? 0, fy: p.fy ?? 0, fz: p.fz ?? 1, hlLow: p.hlLow ?? 0 });
function eyeFrame(sp: { fx: number; fy: number; fz: number }): { f: V3; u: V3; r: V3 } {
  const l = Math.hypot(sp.fx, sp.fy, sp.fz) || 1;
  const f: V3 = [sp.fx / l, sp.fy / l, sp.fz / l];
  const d = f[1];
  let u: V3 = [-f[0] * d, 1 - f[1] * d, -f[2] * d];
  const ul = Math.hypot(...u) || 1;
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const r: V3 = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  return { f, u, r };
}
const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export class OwlEyeball {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly slot: Uint8Array;
  readonly vertexCount: number;
  constructor(sp: OwlEyeSpec, rings = 44, segs = 72) {
    const { f, u, r } = eyeFrame(sp);
    const thetaMax = 1.5;
    this.vertexCount = 1 + rings * segs;
    this.positions = new Float32Array(this.vertexCount * 3);
    this.normals = new Float32Array(this.vertexCount * 3);
    this.slot = new Uint8Array(this.vertexCount);
    const dirAt = (th: number, az: number): V3 => {
      const st = Math.sin(th);
      return [Math.cos(th) * f[0] + st * (Math.cos(az) * r[0] + Math.sin(az) * u[0]), Math.cos(th) * f[1] + st * (Math.cos(az) * r[1] + Math.sin(az) * u[1]), Math.cos(th) * f[2] + st * (Math.cos(az) * r[2] + Math.sin(az) * u[2])];
    };
    const p = dirAt(sp.gaze, Math.PI / 2); // the iris and pupil centre (turned up by the gaze)
    const frameP = { fx: p[0], fy: p[1], fz: p[2] };
    const fp = eyeFrame(frameP);
    const towards = (th: number, az: number): V3 => {
      const st = Math.sin(th);
      return [Math.cos(th) * p[0] + st * (Math.cos(az) * r[0] + Math.sin(az) * u[0]), Math.cos(th) * p[1] + st * (Math.cos(az) * r[1] + Math.sin(az) * u[1]), Math.cos(th) * p[2] + st * (Math.cos(az) * r[2] + Math.sin(az) * u[2])];
    };
    void fp;
    const h1 = towards(0.42 * sp.ia, sp.hlLow ? (235 * Math.PI) / 180 : (50 * Math.PI) / 180);
    const h2 = towards(0.62 * sp.ia, sp.hlLow ? (55 * Math.PI) / 180 : (230 * Math.PI) / 180);
    const slotOf = (d: V3): number => {
      if (Math.acos(Math.max(-1, Math.min(1, dot3(d, h1)))) < 0.17 * sp.ia) return 3;
      if (Math.acos(Math.max(-1, Math.min(1, dot3(d, h2)))) < 0.075 * sp.ia) return 3;
      const a = Math.acos(Math.max(-1, Math.min(1, dot3(d, p))));
      if (a < sp.pa) return 1;
      if (a < sp.ia * 0.78) return 0;
      if (a < sp.ia) return 4;
      return 2;
    };
    const P = this.positions;
    const N = this.normals;
    const put = (v: number, d: V3): void => {
      P[v * 3] = sp.r * d[0];
      P[v * 3 + 1] = sp.r * d[1];
      P[v * 3 + 2] = sp.r * d[2];
      N[v * 3] = d[0];
      N[v * 3 + 1] = d[1];
      N[v * 3 + 2] = d[2];
      this.slot[v] = slotOf(d);
    };
    put(0, f);
    for (let k = 1; k <= rings; k++) {
      const th = (thetaMax * k) / rings;
      for (let s = 0; s < segs; s++) put(1 + (k - 1) * segs + s, dirAt(th, (2 * Math.PI * s) / segs));
    }
    const tri: number[] = [];
    for (let s = 0; s < segs; s++) tri.push(0, 1 + s, 1 + ((s + 1) % segs));
    for (let k = 1; k < rings; k++) {
      const a = 1 + (k - 1) * segs;
      const b = 1 + k * segs;
      for (let s = 0; s < segs; s++) {
        const s2 = (s + 1) % segs;
        tri.push(a + s, b + s, b + s2, a + s, b + s2, a + s2);
      }
    }
    // orient outward: the first triangle's normal must agree with the vertex direction
    const [a0, b0, c0] = [tri[0]! * 3, tri[1]! * 3, tri[2]! * 3];
    const ux = P[b0]! - P[a0]!, uy = P[b0 + 1]! - P[a0 + 1]!, uz = P[b0 + 2]! - P[a0 + 2]!;
    const vx = P[c0]! - P[a0]!, vy = P[c0 + 1]! - P[a0 + 1]!, vz = P[c0 + 2]! - P[a0 + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * N[a0]! + ny * N[a0 + 1]! + nz * N[a0 + 2]! < 0) for (let t = 0; t < tri.length; t += 3) [tri[t + 1], tri[t + 2]] = [tri[t + 2]!, tri[t + 1]!];
    this.indices = Uint16Array.from(tri);
  }
}

// An eyelid: a thin shell hugging the eyeball (radius 1.07 r for the upper lid, 1.05 r for the lower), with a rolled edge, lofted in the eye's own angles (longitude lambda
// across the eye, latitude phi up from its middle). `update(c)` moves the edge for a closure c in 0..1: 0 is the rest (the fresh lid covers a sliver of the iris top, the
// wilted lid covers `rest` of the eye height), 1 is shut. The renderer calls it each frame with the combined wilt, idle blink and tap blink; no geometry is rebuilt.
export interface OwlLidSpec {
  r: number;
  ia: number;
  fx: number;
  fy: number;
  fz: number;
  upper: number; // 1 upper lid, 0 lower lid
  rest: number; // share of the eye height the upper lid covers at rest (0.1 fresh, the species lid closure when wilted)
}
export const owlLidSpecOf = (p: Record<string, number>): OwlLidSpec => ({ r: p.r ?? 0.24, ia: p.ia ?? 0.66, fx: p.fx ?? 0, fy: p.fy ?? 0, fz: p.fz ?? 1, upper: p.upper ?? 1, rest: p.rest ?? 0.1 });
export class OwlLid {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  readonly spec: OwlLidSpec;
  private readonly f: V3;
  private readonly u: V3;
  private readonly rr: V3;
  private readonly NI = 28;
  private readonly NJ = 10;
  private last = Number.NaN;

  constructor(sp: OwlLidSpec) {
    this.spec = sp;
    const fr = eyeFrame(sp);
    this.f = fr.f;
    this.u = fr.u;
    this.rr = fr.r;
    this.vertexCount = (this.NI + 1) * (this.NJ + 1);
    this.positions = new Float32Array(this.vertexCount * 3);
    this.normals = new Float32Array(this.vertexCount * 3);
    const tri: number[] = [];
    for (let j = 0; j < this.NJ; j++) {
      for (let i = 0; i < this.NI; i++) {
        const a = j * (this.NI + 1) + i;
        const b = a + 1;
        const c = a + this.NI + 1;
        const d = c + 1;
        tri.push(a, c, b, b, c, d);
      }
    }
    this.indices = Uint16Array.from(tri);
    this.update(0, true);
    // orient outward once (the winding does not depend on the closure)
    const P = this.positions;
    const N = this.normals;
    const [a0, b0, c0] = [tri[0]! * 3, tri[1]! * 3, tri[2]! * 3];
    const ux = P[b0]! - P[a0]!, uy = P[b0 + 1]! - P[a0 + 1]!, uz = P[b0 + 2]! - P[a0 + 2]!;
    const vx = P[c0]! - P[a0]!, vy = P[c0 + 1]! - P[a0 + 1]!, vz = P[c0 + 2]! - P[a0 + 2]!;
    if ((uy * vz - uz * vy) * N[a0]! + (uz * vx - ux * vz) * N[a0 + 1]! + (ux * vy - uy * vx) * N[a0 + 2]! < 0) {
      const flipped = this.indices;
      for (let t = 0; t < flipped.length; t += 3) {
        const q = flipped[t + 1]!;
        flipped[t + 1] = flipped[t + 2]!;
        flipped[t + 2] = q;
      }
    }
  }

  // Edge latitude (radians) of the lid at longitude lam for the closure c.
  edge(lam: number, c: number): number {
    const sp = this.spec;
    const ia = sp.ia;
    const mid = -0.1 * ia;
    const lm = ia * 1.5;
    const x2 = (lam / lm) ** 2;
    if (sp.upper) {
      const a0 = ia * (1 - 2 * sp.rest);
      const a = a0 + (mid - 0.03 * ia - a0) * c;
      return a + 0.25 * ia * x2 * (1 - c);
    }
    // R8: at rest the lower lid's edge lies OWL_LID_TUCK below where the eyeball enters the face (the Fresh edge used to fall exactly on that line, a coincident edge that
    // read as a thin gap under the eye); the tuck fades out as the rest closure grows (Wilted keeps its raised lower lid), and the blink still closes to the middle
    const b0 = -ia * (1 - 0.3 * sp.rest) - OWL_LID_TUCK * (1 - Math.min(1, sp.rest / 0.2));
    const b = b0 + (mid + 0.03 * ia - b0) * c;
    return b - 0.15 * ia * x2 * (1 - c);
  }

  // Returns true when the buffers were rewritten (false: the same closure as the last call).
  update(c: number, force = false): boolean {
    if (!force && c === this.last) return false;
    this.last = c;
    const sp = this.spec;
    const lm = sp.ia * 1.5;
    const P = this.positions;
    const N = this.normals;
    for (let j = 0; j <= this.NJ; j++) {
      const q = j / this.NJ;
      for (let i = 0; i <= this.NI; i++) {
        const lam = -lm + (2 * lm * i) / this.NI;
        const e = this.edge(lam, c);
        const phi = sp.upper ? e + (1.3 - e) * Math.pow(q, 1.2) : e - (e + 1.3) * Math.pow(q, 1.2);
        const rf = (sp.upper ? 1.07 : 1.05) * (1 + 0.04 * Math.exp(-j * 1.3));
        const cp = Math.cos(phi);
        const d: V3 = [
          cp * Math.cos(lam) * this.f[0] + cp * Math.sin(lam) * this.rr[0] + Math.sin(phi) * this.u[0],
          cp * Math.cos(lam) * this.f[1] + cp * Math.sin(lam) * this.rr[1] + Math.sin(phi) * this.u[1],
          cp * Math.cos(lam) * this.f[2] + cp * Math.sin(lam) * this.rr[2] + Math.sin(phi) * this.u[2],
        ];
        const o = (j * (this.NI + 1) + i) * 3;
        P[o] = sp.r * rf * d[0];
        P[o + 1] = sp.r * rf * d[1];
        P[o + 2] = sp.r * rf * d[2];
        N[o] = d[0];
        N[o + 1] = d[1];
        N[o + 2] = d[2];
      }
    }
    return true;
  }
}
