// Brown bear (Ursus), structure stage: a horizontal quadruped built as ONE surface. The torso, the shoulder hump, the stocky neck, the head and the
// muzzle are a single sweep along the body (rings in planes across it, from the rump to the nose); the four legs (bear-limbs.ts) are swept tubes
// buried in that torso with lofted, grounded paws. One vertex buffer, one material: the head colour, the lighter lip and chin and the darker lower
// legs are vertex colour weights, so there is no colour seam anywhere. Pure TypeScript: no three.js, no DOM, no clock, no randomness.
//
// Units: u = withers (hump) height = 1. Raw body frame: x across (+x = the bear's left), y up, z from the rump (z = 0) to the nose. The scene frame
// is the raw frame with z centred on the body (BEAR_Z_MID), scaled by the world scale s. The default view turns the bear by BEAR_YAW (renderer rig).

import { bearCatmull, bearLegGrids } from './bear-limbs.ts';

export type V3 = [number, number, number];

// ---- body profile (raw frame) ----
// Rows: z, top line T, under line U, half width a, cross-section exponent p (superellipse, 2 = ellipse; a little squarer through the torso).
export const BEAR_BODY_ROWS: readonly (readonly [number, number, number, number, number])[] = [
  [0.0, 0.62, 0.62, 0.0, 2.0], // rump pole
  [0.012, 0.7, 0.52, 0.09, 2.2],
  [0.05, 0.76, 0.46, 0.17, 2.3],
  [0.12, 0.8, 0.44, 0.22, 2.4],
  [0.24, 0.8, 0.435, 0.25, 2.4], // rump top 0.80
  [0.38, 0.805, 0.44, 0.252, 2.4],
  [0.56, 0.825, 0.42, 0.255, 2.4], // flank: the under line rises toward the hind legs
  [0.74, 0.875, 0.385, 0.268, 2.4],
  [0.92, 0.94, 0.355, 0.28, 2.4],
  [1.06, 0.985, 0.345, 0.288, 2.4],
  [1.18, 1.0, 0.345, 0.29, 2.4], // withers hump (1.0) over the fore legs, brisket the lowest under line
  [1.26, 0.97, 0.365, 0.28, 2.3],
  [1.32, 0.915, 0.425, 0.255, 2.2], // the neck begins: short and stocky
  [1.38, 0.87, 0.48, 0.23, 2.1],
  [1.44, 0.845, 0.51, 0.21, 2.0], // occiput
  [1.52, 0.835, 0.52, 0.205, 2.0], // cranium and cheeks, widest
  [1.6, 0.825, 0.52, 0.198, 2.0],
  [1.67, 0.8, 0.52, 0.185, 2.0], // forehead
  [1.72, 0.76, 0.52, 0.165, 2.0], // brow: the forehead drops
  [1.76, 0.725, 0.515, 0.155, 2.0], // stop: a clear step down to a broad muzzle
  [1.81, 0.7, 0.51, 0.15, 2.1], // muzzle: short, deep and wide
  [1.85, 0.68, 0.51, 0.14, 2.2],
  [1.88, 0.66, 0.515, 0.122, 2.2],
  [1.9, 0.64, 0.52, 0.1, 2.1], // the end rounds off (a blunt, wide nose, not a point)
  [1.915, 0.615, 0.53, 0.07, 2.0],
  [1.923, 0.585, 0.54, 0.035, 2.0],
  [1.926, 0.565, 0.555, 0.0, 2.0], // nose pole
];
export const BEAR_BODY_SUB = 3; // rings per row segment
export const BEAR_BODY_SIDES = 36;
export const BEAR_Z_MID = 0.73; // the scene frame is centred on the footprint of the four soles (raw z 0.165 to 1.29), so the contact shadow sits under them
export const BEAR_PIVOT_Z = 1.32; // raw z of the head group pivot (the neck base at the shoulder front); the head turns about it
export const BEAR_DROOP_FROM = 1.18; // the droop bends the neck between here and the pivot; everything ahead of the pivot turns rigidly
export const BEAR_YAW = (-25 * Math.PI) / 180; // default view: the nose turns 25 degrees, so the default camera (37 degrees) sees a 3/4 profile
export const BEAR_WEATHER_RESPONSE = 0.5; // share of (bulk x posture width - 1) that reaches the torso width and belly depth
export const BEAR_LEAN_RESPONSE = 0.5; // share of the posture tilt that leans the body sideways (the paws stay put)
export const BEAR_TARGET_FRAMING = 2.8978; // world framing height of the neutral bear (the L57 bear's), so the world scale of the stage is unchanged
export const BEAR_FIT_FRACTION = 0.99; // every point of the bear stays inside this share of the stage half size, at every orbit angle

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const spow = (v: number, e: number): number => Math.sign(v) * Math.pow(Math.abs(v), e);

// ---- shape parameters: weather and posture lean ----
export interface BearShape {
  s: number; // world units per bear unit
  fullness: number; // weather factor of the torso width and belly depth (the head, the legs and the back line keep their size)
  lean: number; // posture tilt, radians (positive = the same sign as the old body rotation about z)
}
export const bearShapeOf = (p: Record<string, number>): BearShape => ({ s: p.s ?? bearScale(), fullness: p.fullness ?? 1, lean: p.lean ?? 0 });
export const bearShapeParams = (sh: BearShape): Record<string, number> => ({ s: sh.s, fullness: sh.fullness, lean: sh.lean });
export const bearTorsoWeight = (z: number): number => smooth(0.05, 0.3, z) * (1 - smooth(1.2, 1.38, z));

// One ring of the body: raw z, centre height, half height, half width, exponent.
export interface BearRing {
  z: number;
  cy: number;
  h: number;
  a: number;
  p: number;
}
function ringOf(row: readonly number[], fullness: number): BearRing {
  const [z, T, U, a, p] = row as [number, number, number, number, number];
  const f = 1 + (fullness - 1) * bearTorsoWeight(z);
  const u = T - (T - U) * f; // a fuller belly hangs lower; the back line stays
  return { z, cy: (T + u) / 2, h: (T - u) / 2, a: a * f, p };
}
// Dense rings (BEAR_BODY_SUB per row segment), poles first and last.
export function bearRings(fullness = 1): BearRing[] {
  return bearCatmull(BEAR_BODY_ROWS, (BEAR_BODY_ROWS.length - 1) * BEAR_BODY_SUB).map((r) => ringOf(r, fullness));
}
// Ring at any raw z (linear between the dense rings).
export function bearRingAt(fullness: number, z: number): BearRing {
  const rs = bearRings(fullness);
  if (z <= rs[0]!.z) return rs[0]!;
  for (let i = 0; i + 1 < rs.length; i++) {
    const a = rs[i]!;
    const b = rs[i + 1]!;
    if (z <= b.z) {
      const t = (z - a.z) / (b.z - a.z || 1);
      return { z, cy: a.cy + (b.cy - a.cy) * t, h: a.h + (b.h - a.h) * t, a: a.a + (b.a - a.a) * t, p: a.p + (b.p - a.p) * t };
    }
  }
  return rs[rs.length - 1]!;
}
// Point of a ring at angle theta (0 = the bear's left side, pi / 2 = top, -pi / 2 = underside), raw frame.
export const bearRingPoint = (r: BearRing, theta: number): V3 => [r.a * spow(Math.cos(theta), 2 / r.p), r.cy + r.h * spow(Math.sin(theta), 2 / r.p), r.z];

// The neck-base pivot (raw frame, rest): the centre of the ring at BEAR_PIVOT_Z.
export function bearPivotRaw(fullness = 1): V3 {
  const r = bearRingAt(fullness, BEAR_PIVOT_Z);
  return [0, r.cy, BEAR_PIVOT_Z];
}

// Lean: a sideways shear that grows with height and is constant over the head (so the head moves as one piece); the paws stay where they are.
function leanDx(sh: BearShape, y: number, z: number, pivotY: number): number {
  const k = -Math.tan(sh.lean * BEAR_LEAN_RESPONSE);
  const wz = smooth(BEAR_PIVOT_Z - 0.2, BEAR_PIVOT_Z, z);
  return k * ((1 - wz) * y * smooth(0.05, 0.45, y) + wz * pivotY);
}
// Rest point (raw frame) -> scene unit frame (centred z, lean applied), and the droop: rings ahead of the neck turn about the pivot.
function place(sh: BearShape, p: V3, pivotY: number, theta: number, droop: boolean): V3 {
  const x = p[0] + leanDx(sh, p[1], p[2], pivotY);
  let y = p[1];
  let z = p[2];
  if (droop && theta !== 0) {
    const a = theta * smooth(BEAR_DROOP_FROM, BEAR_PIVOT_Z, p[2]);
    const dy = y - pivotY;
    const dz = z - BEAR_PIVOT_Z;
    // Rx(a): a positive head angle turns the nose (+z) down
    y = pivotY + dy * Math.cos(a) - dz * Math.sin(a);
    z = BEAR_PIVOT_Z + dy * Math.sin(a) + dz * Math.cos(a);
  }
  return [x, y, z - BEAR_Z_MID];
}

// The neck-base pivot in the scene unit frame (lean applied) and in world units: the head group origin.
export function bearPivotScene(sh: BearShape): V3 {
  const p = bearPivotRaw(sh.fullness);
  return place(sh, p, p[1], 0, false);
}
export function bearHeadPivot(sh: BearShape): V3 {
  const p = bearPivotScene(sh);
  return [p[0] * sh.s, p[1] * sh.s, p[2] * sh.s];
}

// Surface point and outward normal at raw z and ring angle theta (scene unit frame, rest pose): for placing the face parts.
export function bearSurfaceAt(sh: BearShape, z: number, theta: number): { p: V3; n: V3 } {
  const py = bearPivotRaw(sh.fullness)[1];
  const at = (zz: number, th: number): V3 => place(sh, bearRingPoint(bearRingAt(sh.fullness, zz), th), py, 0, false);
  const p = at(z, theta);
  const e = 1e-3;
  const a = at(z, theta + e);
  const b = at(z, theta - e);
  const c = at(z + e, theta);
  const d = at(z - e, theta);
  const u: V3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v: V3 = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
  let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const r = bearRingAt(sh.fullness, z);
  const out: V3 = [p[0] - place(sh, [0, r.cy, z], py, 0, false)[0], p[1] - r.cy, 0];
  if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return { p, n: [n[0] / l, n[1] / l, n[2] / l] };
}

// ---- the one surface: body sweep + four legs, buffers allocated once and rewritten in place on a head bend ----
interface Grid {
  base: number; // first ring vertex
  rings: number;
  sides: number;
  bottom: number; // pole vertex indices
  top: number;
}

export class BearSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
  // vertex colour weights (0 = the body colour): the head colour over the neck and head, the light lip and chin, the darker lower legs
  readonly headW: Float32Array;
  readonly muzzleW: Float32Array;
  readonly lowerW: Float32Array;
  readonly shape: BearShape;
  private readonly rest: Float64Array; // raw-frame rest positions
  private readonly droops: Uint8Array; // 1 = the vertex follows the head bend (the neck and head rings)
  private readonly legs: Uint8Array; // 1 = a leg vertex
  private readonly grids: Grid[];
  private readonly k: [number, number, number];
  private readonly pivotY: number;
  private drawn = Number.NaN;

  // k: the mesh is scaled by k in the scene (world = k x local, per axis); positions are written in local units.
  constructor(shape: BearShape, k: number | readonly number[]) {
    this.shape = shape;
    this.k = typeof k === 'number' ? [k, k, k] : [k[0]!, k[1]!, k[2]!];
    this.pivotY = bearPivotRaw(shape.fullness)[1];
    const pts: V3[] = [];
    const droop: number[] = [];
    const leg: number[] = [];
    const hw: number[] = [];
    const mw: number[] = [];
    const lw: number[] = [];
    const grids: Grid[] = [];
    const tri: number[] = [];
    // body sweep
    const rings = bearRings(shape.fullness);
    const S = BEAR_BODY_SIDES;
    const R = rings.length - 2;
    const bottom = pts.length;
    pts.push([0, rings[0]!.cy, rings[0]!.z]);
    const meta = (z: number, hd: number, mz: number): void => {
      droop.push(z > BEAR_DROOP_FROM ? 1 : 0); // only the neck and the head follow the head angle
      leg.push(0);
      hw.push(hd);
      mw.push(mz);
      lw.push(0);
    };
    meta(rings[0]!.z, 0, 0);
    const base = pts.length;
    for (let r = 1; r <= R; r++) {
      const ring = rings[r]!;
      for (let j = 0; j < S; j++) {
        const th = (2 * Math.PI * j) / S;
        pts.push(bearRingPoint(ring, th));
        meta(ring.z, smooth(1.26, 1.42, ring.z), smooth(1.76, 1.84, ring.z) * smooth(-0.05, -0.55, Math.sin(th)));
      }
    }
    const top = pts.length;
    const last = rings[rings.length - 1]!;
    pts.push([0, last.cy, last.z]);
    meta(last.z, 1, 0);
    grids.push({ base, rings: R, sides: S, bottom, top });
    // legs
    for (const lg of bearLegGrids()) {
      const lb = pts.length;
      pts.push(lg.bottom);
      droop.push(0);
      leg.push(1);
      hw.push(0);
      mw.push(0);
      lw.push(1);
      const lbase = pts.length;
      for (const ring of lg.rings) {
        for (const q of ring) {
          pts.push(q);
          droop.push(0);
          leg.push(1);
          hw.push(0);
          mw.push(0);
          lw.push(smooth(0.34, 0.2, q[1]));
        }
      }
      const lt = pts.length;
      pts.push(lg.top);
      droop.push(0);
      leg.push(1);
      hw.push(0);
      mw.push(0);
      lw.push(0);
      grids.push({ base: lbase, rings: lg.rings.length, sides: lg.rings[0]!.length, bottom: lb, top: lt });
    }
    this.grids = grids;
    this.vertexCount = pts.length;
    this.rest = new Float64Array(pts.length * 3);
    pts.forEach((p, i) => this.rest.set(p, i * 3));
    this.droops = Uint8Array.from(droop);
    this.legs = Uint8Array.from(leg);
    this.headW = Float32Array.from(hw);
    this.muzzleW = Float32Array.from(mw);
    this.lowerW = Float32Array.from(lw);
    this.positions = new Float32Array(pts.length * 3);
    this.normals = new Float32Array(pts.length * 3);
    // triangles: per grid, the winding is chosen once so the faces look outward (checked on the rest pose)
    this.writePositions(0);
    for (const g of grids) {
      const at = (r: number, j: number): number => g.base + r * g.sides + ((j + g.sides) % g.sides);
      const local: number[] = [];
      for (let j = 0; j < g.sides; j++) {
        local.push(g.bottom, at(0, j + 1), at(0, j));
        local.push(g.top, at(g.rings - 1, j), at(g.rings - 1, j + 1));
      }
      for (let r = 0; r + 1 < g.rings; r++) {
        for (let j = 0; j < g.sides; j++) local.push(at(r, j), at(r, j + 1), at(r + 1, j), at(r, j + 1), at(r + 1, j + 1), at(r + 1, j));
      }
      if (!this.outward(local, g)) {
        for (let i = 0; i < local.length; i += 3) {
          const t = local[i + 1]!;
          local[i + 1] = local[i + 2]!;
          local[i + 2] = t;
        }
      }
      tri.push(...local);
    }
    this.indices = this.vertexCount < 65536 ? Uint16Array.from(tri) : Uint32Array.from(tri);
    this.triangleCount = tri.length / 3;
    this.update(0);
  }

  // World position of the neck-base pivot (the head group origin), rest: the droop turns the head about it, so it does not move.
  get pivot(): V3 {
    return bearHeadPivot(this.shape);
  }

  // theta: head angle (forward, about x). Rewrites positions and normals in place; returns false when nothing changed.
  update(theta: number): boolean {
    if (theta === this.drawn) return false;
    const first = Number.isNaN(this.drawn);
    this.drawn = theta;
    // after the first write only the neck and head rings follow the head angle; the torso and the legs never move
    this.writePositions(theta, !first);
    this.computeNormals(!first);
    return true;
  }

  private writePositions(theta: number, bodyOnly = false): void {
    const s = this.shape.s;
    const [kx, ky, kz] = this.k;
    for (let i = 0; i < this.vertexCount; i++) {
      if (bodyOnly && this.droops[i] === 0) continue;
      const o = i * 3;
      const q = place(this.shape, [this.rest[o]!, this.rest[o + 1]!, this.rest[o + 2]!], this.pivotY, theta, this.droops[i] === 1);
      this.positions[o] = (q[0] * s) / kx;
      this.positions[o + 1] = (q[1] * s) / ky;
      this.positions[o + 2] = (q[2] * s) / kz;
    }
  }

  // Does the first side quad of the middle ring of grid g face away from the ring centre?
  private outward(tri: readonly number[], g: Grid): boolean {
    const P = this.positions;
    const v = (i: number): V3 => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
    const mid = Math.floor(g.rings / 2);
    const first = 6 * g.sides + mid * g.sides * 6; // the first quad of row `mid` (after the two cap fans)
    const [a, b, c] = [v(tri[first]!), v(tri[first + 1]!), v(tri[first + 2]!)];
    const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    const ctr = [0, 0, 0];
    for (let j = 0; j < g.sides; j++) for (let k = 0; k < 3; k++) ctr[k] = ctr[k]! + P[(g.base + mid * g.sides + j) * 3 + k]! / g.sides;
    return n[0]! * (a[0] - ctr[0]!) + n[1]! * (a[1] - ctr[1]!) + n[2]! * (a[2] - ctr[2]!) > 0;
  }

  // Grid normals by central differences (rings x sides), oriented away from each ring's centre; the poles point away from the next ring. The
  // normals are written for the local (k-scaled) mesh, so the renderer's normal matrix turns them back into the world normals.
  private computeNormals(bodyOnly = false): void {
    const P = this.positions;
    const N = this.normals;
    const [kx, ky, kz] = this.k;
    const w = (i: number): V3 => [P[i * 3]! * kx, P[i * 3 + 1]! * ky, P[i * 3 + 2]! * kz];
    const put = (i: number, n: V3): void => {
      const m: V3 = [n[0] * kx, n[1] * ky, n[2] * kz];
      const l = Math.hypot(m[0], m[1], m[2]) || 1;
      N[i * 3] = m[0] / l;
      N[i * 3 + 1] = m[1] / l;
      N[i * 3 + 2] = m[2] / l;
    };
    for (const g of bodyOnly ? this.grids.slice(0, 1) : this.grids) {
      const S = g.sides;
      const idx = (r: number, j: number): number => (r < 0 ? g.bottom : r >= g.rings ? g.top : g.base + r * S + ((j + S) % S));
      // on a head bend only the rings that moved (and the ring behind them) get new normals
      let r0 = 0;
      if (bodyOnly) while (r0 < g.rings && this.droops[g.base + r0 * S] === 0) r0++;
      for (let r = Math.max(0, r0 - 1); r < g.rings; r++) {
        const c: V3 = [0, 0, 0];
        for (let j = 0; j < S; j++) {
          const q = w(idx(r, j));
          c[0] += q[0] / S;
          c[1] += q[1] / S;
          c[2] += q[2] / S;
        }
        for (let j = 0; j < S; j++) {
          const up = w(idx(r + 1, j));
          const dn = w(idx(r - 1, j));
          const rt = w(idx(r, j + 1));
          const lf = w(idx(r, j - 1));
          const u: V3 = [up[0] - dn[0], up[1] - dn[1], up[2] - dn[2]];
          const v: V3 = [rt[0] - lf[0], rt[1] - lf[1], rt[2] - lf[2]];
          let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          const p = w(idx(r, j));
          if (n[0] * (p[0] - c[0]) + n[1] * (p[1] - c[1]) + n[2] * (p[2] - c[2]) < 0) n = [-n[0], -n[1], -n[2]];
          const l = Math.hypot(n[0], n[1], n[2]) || 1;
          put(idx(r, j), [n[0] / l, n[1] / l, n[2] / l]);
        }
      }
      for (const [pole, row] of [[g.bottom, 0], [g.top, g.rings - 1]] as const) {
        const c: V3 = [0, 0, 0];
        for (let j = 0; j < S; j++) {
          const q = w(idx(row, j));
          c[0] += q[0] / S;
          c[1] += q[1] / S;
          c[2] += q[2] / S;
        }
        const p = w(pole);
        put(pole, [p[0] - c[0], p[1] - c[1], p[2] - c[2]]);
      }
      if (this.legs[g.bottom] === 1) put(g.bottom, [0, -1, 0]); // a leg's sole points straight down: it rests on the ground
    }
  }

  // World positions (rest or bent), for measurements.
  world(): V3[] {
    const [kx, ky, kz] = this.k;
    const out: V3[] = [];
    for (let i = 0; i < this.vertexCount; i++) out.push([this.positions[i * 3]! * kx, this.positions[i * 3 + 1]! * ky, this.positions[i * 3 + 2]! * kz]);
    return out;
  }
  isLeg(i: number): boolean {
    return this.legs[i] === 1;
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
  const surf = new BearSurface(sh, 1);
  const pts = surf.world();
  // Per view (24 azimuths x 6 polar angles from 20 to 75 degrees): a point fits when |h| <= f H and |(y - H / 2) sin(polar) - d cos(polar)| <= f H,
  // with f = BEAR_FIT_FRACTION / 1.6 (h across the view, d toward the camera). Each bound is linear in H, so the smallest H is a maximum of ratios.
  const f = BEAR_FIT_FRACTION / 1.6;
  let H = 0;
  for (const p of pts) H = Math.max(H, p[1]);
  // (every vertex of the body, every fourth of the legs: the legs are smooth tubes and their rims are covered by the paw rings)
  const sample = pts.filter((_, i) => !surf.isLeg(i) || i % 4 === 0);
  for (let ai = 0; ai < 24; ai++) {
    const az = (ai / 24) * 2 * Math.PI;
    const [ca, sa] = [Math.cos(az), Math.sin(az)];
    for (let pi = 0; pi < 6; pi++) {
      const polar = POLAR_MIN + ((POLAR_MAX - POLAR_MIN) * pi) / 5;
      const [cp, sp] = [Math.cos(polar), Math.sin(polar)];
      let maxH = 0;
      let maxV = -Infinity;
      let minV = Infinity;
      for (const p of sample) {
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
// Half extents (world x, z) of the four soles after the default yaw: the contact shadow ellipse is sized from them. The soles are the leg rings at
// the ground; the legs are not moved by the weather or the lean there, so this needs no mesh.
let FOOT: V3[] | null = null;
export function bearFootprint(sh: BearShape, yaw = BEAR_YAW): [number, number] {
  if (FOOT === null) {
    FOOT = [];
    for (const g of bearLegGrids()) for (const ring of g.rings.slice(-2)) for (const q of ring) FOOT.push(q);
  }
  let mx = 0;
  let mz = 0;
  const [c, si] = [Math.cos(yaw), Math.sin(yaw)];
  for (const q of FOOT) {
    if (q[1] > 0.02) continue;
    const x = q[0] * sh.s;
    const z = (q[2] - BEAR_Z_MID) * sh.s;
    mx = Math.max(mx, Math.abs(x * c + z * si));
    mz = Math.max(mz, Math.abs(-x * si + z * c));
  }
  return [mx, mz];
}

// ---- face landmarks (raw z, ring angle; sizes in u) ----
export const BEAR_EYE = { z: 1.66, theta: (42 * Math.PI) / 180, r: 0.03 } as const; // dark, seated eyes just behind the stop
export const BEAR_BROW = { z: 1.705, theta: (64 * Math.PI) / 180, r: [0.075, 0.022, 0.034] as V3, slant: 0.32, sink: 0.012 } as const; // brow ridge: a raised bar of fur over each eye
export const BEAR_CHEEK = { z: 1.55, theta: (-14 * Math.PI) / 180, r: [0.07, 0.06, 0.05] as V3, sink: 0.022 } as const; // cheek ruff on each side of the jaw
export const BEAR_EAR = { z: 1.455, theta: (56 * Math.PI) / 180, r: [0.075, 0.07, 0.03] as V3, sink: 0.014 } as const; // round ears on the rear skull
export const BEAR_INNER_EAR = { r: 0.046, thick: 0.01 } as const;
export const BEAR_NOSE = { z: 1.905, r: [0.054, 0.034, 0.038] as V3, pitch: -0.12 } as const; // a broad pad on the rounded muzzle end
export const BEAR_CHIN = { z: 1.805, theta: -Math.PI / 2, r: [0.07, 0.03, 0.09] as V3, sink: 0.012 } as const; // the lower jaw under the muzzle (part 'muzzle')
export const BEAR_MOUTH = { front: 1.9, back: 1.77, spread: (62 * Math.PI) / 180, radius: 0.008 } as const; // lip line, and a short philtrum under the nose
export const BEAR_TAIL = { z: 0.07, theta: Math.PI / 2 - 0.5, r: 0.045 } as const; // high on the rump, on the centre line seen from behind
