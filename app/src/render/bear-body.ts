// Brown bear (Ursus), massing stage: a horizontal quadruped that is ONE baked surface (bear-mesh.ts: torso with the shoulder hump and a tucked waist, the
// ham, a stocky neck, a raised domed skull with a dished face, a short broad muzzle with a deep underjaw, and four legs with grounded paws, joined by
// smooth unions with real fillets). The app only decodes that mesh once; per bear it applies the weather (torso width and belly depth), the posture
// lean and the head droop to a copy of the vertices, and the vertex colour weights. Pure TypeScript: no three.js, no DOM, no clock, no randomness.
//
// Units: u = withers (hump) height = 1. Raw frame: x across (+x = the bear's left), y up, z from the rump (z = 0) to the nose. The scene frame is the
// raw frame with z centred on the four soles (BEAR_Z_MID), scaled by the world scale s. The default view turns the bear by BEAR_YAW (renderer rig).
import { bearBaked, bearLandmarkRaw, type BearLandmarkName } from './bear-mesh.ts';

export type V3 = [number, number, number];

export const BEAR_Z_MID = 0.73; // the scene frame is centred on the footprint of the four soles (raw z 0.17 to 1.3), so the contact shadow sits under them
export const BEAR_PIVOT_Z = 1.34; // raw z of the head group pivot (the neck); the head turns about it
export const BEAR_DROOP_FROM = 1.2; // the droop bends the neck between here and the pivot; everything ahead of the pivot turns rigidly
export const BEAR_YAW = (-25 * Math.PI) / 180; // default view: the nose turns 25 degrees, so the default camera (37 degrees) sees a 3/4 profile
export const BEAR_WEATHER_RESPONSE = 0.5; // share of (bulk x posture width - 1) that reaches the torso width and belly depth
export const BEAR_LEAN_RESPONSE = 0.5; // share of the posture tilt that leans the body sideways (the paws stay put)
export const BEAR_TARGET_FRAMING = 2.8978; // world framing height of the neutral bear (the L57 bear's), so the world scale of the stage is unchanged
export const BEAR_FIT_FRACTION = 0.99; // every point of the bear stays inside this share of the stage half size, at every orbit angle
export const BEAR_BELLY_Y = 0.66; // the belly depth follows the weather below this height

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- shape parameters: weather and posture lean ----
export interface BearShape {
  s: number; // world units per bear unit
  fullness: number; // weather factor of the torso width and belly depth (the head, the back line and the paws keep their size)
  lean: number; // posture tilt, radians (positive = the same sign as the old body rotation about z)
}
export const bearShapeOf = (p: Record<string, number>): BearShape => ({ s: p.s ?? bearScale(), fullness: p.fullness ?? 1, lean: p.lean ?? 0 });
export const bearShapeParams = (sh: BearShape): Record<string, number> => ({ s: sh.s, fullness: sh.fullness, lean: sh.lean });
export const bearTorsoWeight = (z: number): number => smooth(0.05, 0.3, z) * (1 - smooth(1.2, 1.38, z));

// Weather: the torso gets wider and the belly lower with the fullness (never the back line, the head or the paws); only above the paws (y > 0.3).
function weather(sh: BearShape, p: V3): V3 {
  const f = 1 + (sh.fullness - 1) * bearTorsoWeight(p[2]) * smooth(0.3, 0.5, p[1]);
  const belly = p[1] < BEAR_BELLY_Y ? BEAR_BELLY_Y - (BEAR_BELLY_Y - p[1]) * (1 + (f - 1) * 0.8) : p[1];
  return [p[0] * f, belly, p[2]];
}
let PIVOT_Y: number | null = null;
// Height of the neck-base pivot (raw, rest): the middle of the neck at BEAR_PIVOT_Z.
export function bearPivotRawY(): number {
  if (PIVOT_Y === null) {
    const b = bearBaked();
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < b.vertexCount; i++) {
      const [x, y, z] = [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
      if (Math.abs(z - BEAR_PIVOT_Z) < 0.03 && Math.abs(x) < 0.12 && y > 0.3) {
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    }
    PIVOT_Y = (lo + hi) / 2;
  }
  return PIVOT_Y;
}
// Lean: a sideways shear that grows with height and is constant over the head (so the head moves as one piece); the paws stay where they are.
function leanDx(sh: BearShape, y: number, z: number): number {
  const k = -Math.tan(sh.lean * BEAR_LEAN_RESPONSE);
  const wz = smooth(BEAR_PIVOT_Z - 0.2, BEAR_PIVOT_Z, z);
  return k * ((1 - wz) * y * smooth(0.05, 0.45, y) + wz * bearPivotRawY());
}
// Raw rest point -> scene unit frame (weather and lean applied, z centred).
function place(sh: BearShape, raw: V3, weathered = true): V3 {
  const p = weathered ? weather(sh, raw) : raw;
  return [p[0] + leanDx(sh, p[1], p[2]), p[1], p[2] - BEAR_Z_MID];
}
// The head bend: rings ahead of the neck turn about the neck pivot (scene unit frame), by theta x the vertex's droop weight.
export const bearDroopWeight = (y: number, z: number): number => smooth(BEAR_DROOP_FROM, BEAR_PIVOT_Z, z) * smooth(0.45, 0.62, y);
function bend(sh: BearShape, p: V3, w: number, theta: number): V3 {
  if (w === 0 || theta === 0) return p;
  const pv = bearPivotScene(sh);
  const a = theta * w;
  const dy = p[1] - pv[1];
  const dz = p[2] - pv[2];
  // Rx(a): a positive head angle turns the nose (+z) down
  return [p[0], pv[1] + dy * Math.cos(a) - dz * Math.sin(a), pv[2] + dy * Math.sin(a) + dz * Math.cos(a)];
}

// The neck-base pivot in the scene unit frame (lean applied) and in world units: the head group origin.
export function bearPivotScene(sh: BearShape): V3 {
  return place(sh, [0, bearPivotRawY(), BEAR_PIVOT_Z], false);
}
export function bearHeadPivot(sh: BearShape): V3 {
  const p = bearPivotScene(sh);
  return [p[0] * sh.s, p[1] * sh.s, p[2] * sh.s];
}
// A landmark of the baked surface in the scene unit frame (rest pose): point and outward normal. side = +1 (the bear's left) or -1.
export function bearLandmark(sh: BearShape, name: BearLandmarkName, side = 1): { p: V3; n: V3 } {
  const l = bearLandmarkRaw(name);
  const m = (v: V3): V3 => [v[0] * side, v[1], v[2]];
  return { p: place(sh, m(l.p)), n: m(l.n) };
}

// ---- the surface: the baked mesh with the weather, the lean, the head bend and the vertex colour weights; buffers allocated once ----
export class BearSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
  // vertex colour weights (0 = the body colour): the head colour over the neck and head, the light lower jaw, the darker paws
  readonly headW: Float32Array;
  readonly muzzleW: Float32Array;
  readonly lowerW: Float32Array;
  readonly shape: BearShape;
  private readonly rest: Float64Array; // scene unit frame rest positions (weather and lean applied)
  private readonly bendW: Float32Array;
  private readonly k: [number, number, number];
  private drawn = Number.NaN;

  // k: the mesh is scaled by k in the scene (world = k x local, per axis); positions are written in local units.
  constructor(shape: BearShape, k: number | readonly number[]) {
    this.shape = shape;
    this.k = typeof k === 'number' ? [k, k, k] : [k[0]!, k[1]!, k[2]!];
    const b = bearBaked();
    this.vertexCount = b.vertexCount;
    this.triangleCount = b.triangleCount;
    this.indices = b.indices;
    this.rest = new Float64Array(b.vertexCount * 3);
    this.bendW = new Float32Array(b.vertexCount);
    this.headW = new Float32Array(b.vertexCount);
    this.muzzleW = new Float32Array(b.vertexCount);
    this.lowerW = new Float32Array(b.vertexCount);
    for (let i = 0; i < b.vertexCount; i++) {
      const raw: V3 = [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
      this.rest.set(place(shape, raw), i * 3);
      this.bendW[i] = bearDroopWeight(raw[1], raw[2]);
      this.headW[i] = smooth(1.3, 1.44, raw[2]) * smooth(0.42, 0.55, raw[1]);
      this.muzzleW[i] = smooth(1.66, 1.76, raw[2]) * smooth(0.54, 0.46, raw[1]);
      this.lowerW[i] = smooth(0.17, 0.05, raw[1]);
    }
    this.positions = new Float32Array(b.vertexCount * 3);
    this.normals = new Float32Array(b.vertexCount * 3);
    this.update(0);
  }

  // World position of the neck-base pivot (the head group origin), rest: the head bend turns the head about it, so it does not move.
  get pivot(): V3 {
    return bearHeadPivot(this.shape);
  }

  // theta: head angle (forward, about x). Rewrites positions and normals in place; returns false when nothing changed.
  update(theta: number): boolean {
    if (theta === this.drawn) return false;
    this.drawn = theta;
    const s = this.shape.s;
    const [kx, ky, kz] = this.k;
    for (let i = 0; i < this.vertexCount; i++) {
      const o = i * 3;
      const q = bend(this.shape, [this.rest[o]!, this.rest[o + 1]!, this.rest[o + 2]!], this.bendW[i]!, theta);
      this.positions[o] = (q[0] * s) / kx;
      this.positions[o + 1] = (q[1] * s) / ky;
      this.positions[o + 2] = (q[2] * s) / kz;
    }
    this.computeNormals();
    return true;
  }

  // Area-weighted vertex normals, for the local (k-scaled) mesh: the renderer's normal matrix turns them back into the world normals.
  private computeNormals(): void {
    const P = this.positions;
    const N = this.normals;
    N.fill(0);
    const I = this.indices;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t]! * 3, I[t + 1]! * 3, I[t + 2]! * 3];
      const ux = P[b]! - P[a]!;
      const uy = P[b + 1]! - P[a + 1]!;
      const uz = P[b + 2]! - P[a + 2]!;
      const vx = P[c]! - P[a]!;
      const vy = P[c + 1]! - P[a + 1]!;
      const vz = P[c + 2]! - P[a + 2]!;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const o of [a, b, c]) {
        N[o] = N[o]! + nx;
        N[o + 1] = N[o + 1]! + ny;
        N[o + 2] = N[o + 2]! + nz;
      }
    }
    for (let i = 0; i < this.vertexCount; i++) {
      const o = i * 3;
      const l = Math.hypot(N[o]!, N[o + 1]!, N[o + 2]!) || 1;
      N[o] = N[o]! / l;
      N[o + 1] = N[o + 1]! / l;
      N[o + 2] = N[o + 2]! / l;
    }
  }

  // World positions (rest or bent), for measurements.
  world(): V3[] {
    const [kx, ky, kz] = this.k;
    const out: V3[] = [];
    for (let i = 0; i < this.vertexCount; i++) out.push([this.positions[i * 3]! * kx, this.positions[i * 3 + 1]! * ky, this.positions[i * 3 + 2]! * kz]);
    return out;
  }
  // A leg or paw vertex: below the belly under line (the legs and paws are the only surface down there).
  isLeg(i: number): boolean {
    return this.lowerW[i]! > 0 || this.rest[i * 3 + 1]! < 0.3;
  }
}

// ---- framing and footprint (cached per shape: pure functions of it) ----
const POLAR_MIN = (20 * Math.PI) / 180;
const POLAR_MAX = (75 * Math.PI) / 180;
const framingCache = new Map<string, number>();
// Framing height in world units: the smallest height H for which the whole bear (at its default yaw, any orbit azimuth and any allowed polar angle)
// fits inside the orthographic stage (half size H / 0.8 / 2 about the target (0, H / 2, 0)) inside BEAR_FIT_FRACTION of it. The stage is square and
// the bear is long, so this is more than the bear's height.
export function bearFramingHeight(sh: BearShape): number {
  const key = `${sh.s}|${sh.fullness}|${sh.lean}`;
  const hit = framingCache.get(key);
  if (hit !== undefined) return hit;
  const pts = new BearSurface(sh, 1).world();
  // Per view (24 azimuths x 6 polar angles from 20 to 75 degrees): a point fits when |h| <= f H and |(y - H / 2) sin(polar) - d cos(polar)| <= f H,
  // with f = BEAR_FIT_FRACTION / 1.6 (h across the view, d toward the camera). Each bound is linear in H, so the smallest H is a maximum of ratios.
  const f = BEAR_FIT_FRACTION / 1.6;
  let H = 0;
  for (const p of pts) H = Math.max(H, p[1]);
  for (let ai = 0; ai < 24; ai++) {
    const az = (ai / 24) * 2 * Math.PI;
    const [ca, sa] = [Math.cos(az), Math.sin(az)];
    for (let pi = 0; pi < 6; pi++) {
      const polar = POLAR_MIN + ((POLAR_MAX - POLAR_MIN) * pi) / 5;
      const [cp, sp] = [Math.cos(polar), Math.sin(polar)];
      let maxH = 0;
      let maxV = -Infinity;
      let minV = Infinity;
      for (const p of pts) {
        maxH = Math.max(maxH, Math.abs(p[0] * ca - p[2] * sa));
        const v = p[1] * sp - (p[0] * sa + p[2] * ca) * cp;
        maxV = Math.max(maxV, v);
        minV = Math.min(minV, v);
      }
      H = Math.max(H, maxH / f, maxV / (f + sp / 2), -minV / (f - sp / 2));
    }
  }
  framingCache.set(key, H);
  return H;
}
let SCALE: number | null = null;
// World units per bear unit: chosen so that the neutral bear has the target framing height.
export function bearScale(): number {
  if (SCALE === null) SCALE = BEAR_TARGET_FRAMING / bearFramingHeight({ s: 1, fullness: 1, lean: 0 });
  return SCALE;
}
// Half extents (world x, z) of the four soles after the default yaw: the contact shadow ellipse is sized from them. The soles are the baked vertices at
// the ground; the weather and the lean do not move them.
export function bearFootprint(sh: BearShape, yaw = BEAR_YAW): [number, number] {
  const b = bearBaked();
  let mx = 0;
  let mz = 0;
  const [c, si] = [Math.cos(yaw), Math.sin(yaw)];
  for (let i = 0; i < b.vertexCount; i++) {
    if (b.positions[i * 3 + 1]! > 0.02) continue;
    const x = b.positions[i * 3]! * sh.s;
    const z = (b.positions[i * 3 + 2]! - BEAR_Z_MID) * sh.s;
    mx = Math.max(mx, Math.abs(x * c + z * si));
    mz = Math.max(mz, Math.abs(-x * si + z * c));
  }
  return [mx, mz];
}

// ---- face landmarks (sizes in u): small parts on the baked surface at the baked landmark points ----
export const BEAR_EYE = { r: 0.03 } as const; // dark, seated eyes at the side of the skull behind the stop
export const BEAR_EAR = { r: [0.082, 0.078, 0.034] as V3, sink: 0.022, turn: 0.4 } as const; // round ears at the upper corners of the skull
export const BEAR_INNER_EAR = { r: 0.05, thick: 0.01 } as const;
export const BEAR_NOSE = { r: [0.06, 0.04, 0.045] as V3, stand: 0.012 } as const; // a broad pad on the blunt muzzle end
export const BEAR_CHIN = { r: [0.07, 0.024, 0.085] as V3, sink: 0.018 } as const; // the light lens on the underjaw (part 'muzzle')
export const BEAR_TAIL = { r: 0.045 } as const;
