// Koala belly patch and the two small forward arms, from the PR #84 koala (pichon/fresh-zoo at bfc539e, fresh-koala/koala.js).
// Pure functions only. Both come out as plain triangle meshes (MeshData) in world units, so the scene description stays JSON and the
// renderer needs one generic 'mesh' case. Neither mesh changes shape at runtime: they sit below the neck pivot, where the headward bend
// does not reach, and they hang from the same group as the body, so the idle breathing moves them with it.
import {
  KOALA_FLAT_Z, SweepMesh, koalaLean, koalaProfile, koalaToWorld, koalaUnit, koalaWeatherProfile, r4, ringVertexScale, spline,
  type KoalaBodyInput, type SweepSpec,
} from './koala-body.ts';

export interface MeshData {
  positions: number[];
  normals: number[];
  indices: number[];
}

// ---- #84 data ----
// Arm control points of the +x side: x, y, z, radius. The -x arm mirrors x. In #84 each arm is a field tube joined to the body
// (same grey as the body), sampled with 20 segments.
export const KOALA_REF_ARM_84: readonly (readonly [number, number, number, number])[] = [[0.95, 1.5, 0.45, 0.19], [0.78, 1.28, 0.8, 0.21], [0.58, 1.06, 0.95, 0.2]];
// Polish round 1: the same three-point arm with a little more reach (the paw ends further forward and lower) and a taper. The shoulder end is
// thicker (0.28) and sunk into the chest (its z is behind the surface), so the arm grows out of the body instead of starting as a ball; the
// radius falls to a small paw (0.15). Same x / y layout as #84, so the belly patch notch and the idle motion are unaffected.
export const KOALA_REF_ARM: readonly (readonly [number, number, number, number])[] = [[0.74, 1.5, 0.45, 0.27], [0.78, 1.26, 0.74, 0.2], [0.58, 0.92, 0.93, 0.15]];
export const KOALA_REF_ARM_SAMPLES = 20;
// The cream patch of #84's colorize(): on the front (z >= 0.1), inside the ellipse hypot(x / 0.77, (y - 0.95) / 0.57) < 1, and not within
// 1.1 to 1.3 arm radii of an arm point (smoothstep feather, so 1.2 is its middle).
export const KOALA_REF_PATCH = { cx: 0, cy: 0.95, rx: 0.77, ry: 0.57, zMin: 0.1, armCut: 1.2 } as const;

// Budget: patch ring count x segments; arm radial vertices, cap rings. Chosen with the measured errors in koala-extras.test.ts.
export const KOALA_PATCH_RINGS = 10;
export const KOALA_PATCH_SEGMENTS = 48;
export const KOALA_PATCH_LIFT = 0.0046; // of H: patch vertices sit this far above the body surface (over the body mesh's own 0.275% facet error)
export const KOALA_ARM_RADIAL = 16;
export const KOALA_ARM_CAP_RINGS = 5;

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// Area-weighted vertex normals of an indexed triangle mesh.
export function meshNormals(positions: readonly number[], indices: readonly number[]): number[] {
  const n = new Array<number>(positions.length).fill(0);
  for (let f = 0; f < indices.length; f += 3) {
    const [a, b, c] = [indices[f]! * 3, indices[f + 1]! * 3, indices[f + 2]! * 3];
    const u = sub([positions[b]!, positions[b + 1]!, positions[b + 2]!], [positions[a]!, positions[a + 1]!, positions[a + 2]!]);
    const w = sub([positions[c]!, positions[c + 1]!, positions[c + 2]!], [positions[a]!, positions[a + 1]!, positions[a + 2]!]);
    const f3 = cross(u, w);
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[i + k] = n[i + k]! + f3[k]!;
  }
  for (let i = 0; i < n.length; i += 3) {
    const v = norm([n[i]!, n[i + 1]!, n[i + 2]!]);
    n[i] = v[0];
    n[i + 1] = v[1];
    n[i + 2] = v[2];
  }
  return n;
}

// ---- arms ----
export interface ArmControl {
  points: [number, number, number][]; // world
  radii: number[]; // world
}

// World control points of one arm. x, y follow the body frame (scale, wilt widening and squash, spine lean). The depth keeps the #84
// offset from the front surface of the neutral body (z minus the neutral surface z at that x, y), added to the surface of the body that is
// actually there, so the arm stays attached when the weather makes the belly fatter or slimmer.
export function koalaArmControl(input: KoalaBodyInput, side: -1 | 1): ArmControl {
  const scale = koalaUnit(input.heightUnit);
  const toWorld = koalaToWorld(input);
  const neutral = koalaProfile(1);
  const weather = koalaWeatherProfile(input.midScale);
  const points: [number, number, number][] = [];
  const radii: number[] = [];
  for (const [x, y, z, r] of KOALA_REF_ARM) {
    const yw = toWorld(y);
    const surface = (half: number): number => KOALA_FLAT_Z * Math.sqrt(Math.max(0, half * half - x * x));
    const dz = z - surface(neutral.halfWidth(y));
    points.push([koalaLean(input, yw) + side * x * scale * input.widen, yw, (surface(weather.halfWidth(y)) * input.widen + dz) * scale]);
    radii.push(r * scale);
  }
  return { points, radii };
}

// Tube mesh along a sampled path with per-sample radius and a hemisphere cap at each end (#84's field tube is a chain of spheres).
export function tubeMesh(path: readonly V[], radii: readonly number[], radial: number, capRings: number): MeshData {
  const n = path.length;
  const tan: V[] = path.map((_, k) => norm(sub(path[Math.min(n - 1, k + 1)]!, path[Math.max(0, k - 1)]!)));
  const up: V[] = [];
  let u: V = Math.abs(tan[0]![1]) < 0.9 ? norm(cross(tan[0]!, [0, 1, 0])) : norm(cross(tan[0]!, [1, 0, 0]));
  for (let k = 0; k < n; k++) { // parallel transport
    const t = tan[k]!;
    const d = dot(u, t);
    u = norm([u[0] - t[0] * d, u[1] - t[1] * d, u[2] - t[2] * d]);
    up.push(u);
  }
  const vs = ringVertexScale(radial);
  const positions: number[] = [];
  const poleAt = (c: V, t: V, r: number, dir: number): void => { positions.push(c[0] + t[0] * r * dir, c[1] + t[1] * r * dir, c[2] + t[2] * r * dir); };
  const ringAt = (k: number, c: V, r: number, along: number): void => {
    const t = tan[k]!;
    const a = up[k]!;
    const b = cross(t, a);
    for (let j = 0; j < radial; j++) {
      const th = (2 * Math.PI * j) / radial;
      for (let i = 0; i < 3; i++) positions.push(c[i]! + t[i]! * along + (a[i]! * Math.cos(th) + b[i]! * Math.sin(th)) * r * vs);
    }
  };
  const rings: number[] = []; // first vertex index of each ring
  const addRing = (k: number, c: V, r: number, along: number): void => { rings.push(positions.length / 3); ringAt(k, c, r, along); };
  poleAt(path[0]!, tan[0]!, radii[0]!, -1);
  for (let j = capRings; j >= 1; j--) {
    const phi = (j / (capRings + 1)) * (Math.PI / 2);
    addRing(0, path[0]!, radii[0]! * Math.cos(phi), -radii[0]! * Math.sin(phi));
  }
  for (let k = 0; k < n; k++) addRing(k, path[k]!, radii[k]!, 0);
  for (let j = 1; j <= capRings; j++) {
    const phi = (j / (capRings + 1)) * (Math.PI / 2);
    addRing(n - 1, path[n - 1]!, radii[n - 1]! * Math.cos(phi), radii[n - 1]! * Math.sin(phi));
  }
  const last = positions.length / 3;
  poleAt(path[n - 1]!, tan[n - 1]!, radii[n - 1]!, 1);
  const idx: number[] = [];
  for (let j = 0; j < radial; j++) idx.push(0, rings[0]! + ((j + 1) % radial), rings[0]! + j);
  for (let q = 0; q + 1 < rings.length; q++) {
    for (let j = 0; j < radial; j++) {
      const [a, b, c, d] = [rings[q]! + j, rings[q]! + ((j + 1) % radial), rings[q + 1]! + j, rings[q + 1]! + ((j + 1) % radial)];
      idx.push(a, b, c, b, d, c);
    }
  }
  for (let j = 0; j < radial; j++) idx.push(last, rings[rings.length - 1]! + j, rings[rings.length - 1]! + ((j + 1) % radial));
  return finish(positions, idx);
}

// Rounds, fixes the winding so that the triangles face outward (signed volume > 0) and adds normals.
function finish(positions: number[], idx: number[]): MeshData {
  let vol = 0;
  for (let f = 0; f < idx.length; f += 3) {
    const p = (i: number): V => [positions[idx[f + i]! * 3]!, positions[idx[f + i]! * 3 + 1]!, positions[idx[f + i]! * 3 + 2]!];
    vol += dot(p(0), cross(p(1), p(2)));
  }
  const indices = vol < 0 ? idx.map((_, i) => idx[i - (i % 3) + ((3 - (i % 3)) % 3)]!) : idx;
  const rounded = positions.map(r4);
  return { positions: rounded, normals: meshNormals(rounded, indices).map(r4), indices };
}

export function koalaArmMesh(input: KoalaBodyInput, side: -1 | 1): MeshData {
  const c = koalaArmControl(input, side);
  const pts = spline(c.points, KOALA_REF_ARM_SAMPLES) as V[];
  const rad = spline(c.radii.map((r) => [r, 0, 0]), KOALA_REF_ARM_SAMPLES).map((p) => Math.max(1e-3, p[0]!));
  return tubeMesh(pts, rad, KOALA_ARM_RADIAL, KOALA_ARM_CAP_RINGS);
}

// ---- belly patch ----
// Finds the front of the body mesh at (x, y): the triangle (seen from +z) with the largest z, its position and interpolated normal.
export class FrontCaster {
  private readonly P: Float64Array;
  private readonly N: Float64Array;
  private readonly I: Uint16Array;

  constructor(spec: SweepSpec, bend = 0) {
    const mesh = new SweepMesh(spec);
    mesh.setBend(bend);
    this.P = Float64Array.from(mesh.positions, (v) => v * spec.unit);
    this.N = Float64Array.from(mesh.normals);
    this.I = mesh.indices;
  }

  hit(x: number, y: number): { p: V; n: V; z: number } | null {
    const { P, N, I } = this;
    let best: { p: V; n: V; z: number } | null = null;
    for (let f = 0; f < I.length; f += 3) {
      const a = I[f]! * 3;
      const b = I[f + 1]! * 3;
      const c = I[f + 2]! * 3;
      const d = (P[b + 1]! - P[c + 1]!) * (P[a]! - P[c]!) + (P[c]! - P[b]!) * (P[a + 1]! - P[c + 1]!);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((P[b + 1]! - P[c + 1]!) * (x - P[c]!) + (P[c]! - P[b]!) * (y - P[c + 1]!)) / d;
      const l2 = ((P[c + 1]! - P[a + 1]!) * (x - P[c]!) + (P[a]! - P[c]!) * (y - P[c + 1]!)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
      const z = l1 * P[a + 2]! + l2 * P[b + 2]! + l3 * P[c + 2]!;
      if (best === null || z > best.z) {
        best = { p: [x, y, z], n: norm([l1 * N[a]! + l2 * N[b]! + l3 * N[c]!, l1 * N[a + 1]! + l2 * N[b + 1]! + l3 * N[c + 1]!, l1 * N[a + 2]! + l2 * N[b + 2]! + l3 * N[c + 2]!]), z };
      }
    }
    return best;
  }
}

// The patch: the #84 ellipse (in #84 x, y, mapped through the same frame as the body) with a notch around each arm, as a grid of polar
// rings. Every vertex is put on the body mesh itself (ray along z) and lifted along its normal by KOALA_PATCH_LIFT * H, so the patch
// follows the final curved, bent-free belly surface instead of floating on it.
export function koalaPatchMesh(spec: SweepSpec, input: KoalaBodyInput, arms: readonly ArmControl[]): MeshData {
  const P = KOALA_REF_PATCH;
  const scale = koalaUnit(input.heightUnit);
  const toWorld = koalaToWorld(input);
  const weather = koalaWeatherProfile(input.midScale);
  const caster = new FrontCaster(spec);
  const lift = KOALA_PATCH_LIFT * input.heightUnit;
  const S = KOALA_PATCH_SEGMENTS;
  const R = KOALA_PATCH_RINGS;
  const world = (x84: number, y84: number): [number, number] => { const yw = toWorld(y84); return [koalaLean(input, yw) + x84 * scale * input.widen, yw]; };
  // distance to the arms, in arm radii, of the body surface point under (x84, y84)
  const armDistance = (x84: number, y84: number): number => {
    const [xw, yw] = world(x84, y84);
    const zw = KOALA_FLAT_Z * Math.sqrt(Math.max(0, weather.halfWidth(y84) ** 2 - x84 * x84)) * scale * input.widen;
    let best = Infinity;
    for (const a of arms) {
      const path = spline(a.points, KOALA_REF_ARM_SAMPLES);
      const rad = spline(a.radii.map((r) => [r, 0, 0]), KOALA_REF_ARM_SAMPLES);
      path.forEach((q, i) => { best = Math.min(best, Math.hypot(xw - q[0]!, yw - q[1]!, zw - q[2]!) / Math.max(1e-3, rad[i]![0]!)); });
    }
    return best;
  };
  const extent: number[] = [];
  for (let s = 0; s < S; s++) {
    const a = (2 * Math.PI * s) / S;
    let rho = 1;
    for (let q = 1; q <= 40; q++) {
      const t = q / 40;
      if (armDistance(P.cx + P.rx * t * Math.cos(a), P.cy + P.ry * t * Math.sin(a)) < P.armCut) { rho = (q - 1) / 40; break; }
    }
    extent.push(rho);
  }
  // Smooth the notch outline (erode by one ray, then two box blurs) so neighbouring rays do not end at very different radii: that would
  // leave thin spikes of patch along the arm edge.
  const wrap = (a: number[], s: number): number => a[(s + S) % S]!;
  let ext = extent.map((_, s) => Math.min(wrap(extent, s - 1), wrap(extent, s), wrap(extent, s + 1)));
  for (let pass = 0; pass < 2; pass++) { const e = ext; ext = e.map((_, s) => (wrap(e, s - 1) + 2 * wrap(e, s) + wrap(e, s + 1)) / 4); }
  const positions: number[] = [];
  const normals: number[] = [];
  const put = (x84: number, y84: number): void => {
    const [xw, yw] = world(x84, y84);
    const h = caster.hit(xw, yw);
    if (h === null) throw new Error('belly patch is off the body');
    positions.push(h.p[0] + h.n[0] * lift, h.p[1] + h.n[1] * lift, h.p[2] + h.n[2] * lift);
    normals.push(...h.n);
  };
  put(P.cx, P.cy);
  for (let i = 1; i <= R; i++) {
    for (let s = 0; s < S; s++) {
      const a = (2 * Math.PI * s) / S;
      const rho = (ext[s]! * i) / R;
      put(P.cx + P.rx * rho * Math.cos(a), P.cy + P.ry * rho * Math.sin(a));
    }
  }
  const idx: number[] = [];
  for (let s = 0; s < S; s++) idx.push(0, 1 + s, 1 + ((s + 1) % S)); // counter-clockwise seen from +z (x right, y up)
  for (let i = 1; i < R; i++) {
    const a = 1 + (i - 1) * S;
    const b = 1 + i * S;
    for (let s = 0; s < S; s++) {
      const s2 = (s + 1) % S;
      idx.push(a + s, b + s, b + s2, a + s, b + s2, a + s2);
    }
  }
  return { positions: positions.map(r4), normals: normals.map(r4), indices: idx };
}

// ---- legs (polish round 1) ----
// Replaces the generic cylinder and squashed-ball leg pair of the koala only. One tapered tube per side, from a hip buried in the body down and
// slightly forward to a small foot that rests on the ground, so the hip blends into the body instead of ending in a ball. Units of H (the
// creature height): x, y, z, radius of each control point, +x side. The last two points are ground contacts (centre height = radius), so the foot lies flat on the ground.
export const KOALA_LEG: readonly (readonly [number, number, number, number])[] = [[0.13, 0.2, -0.02, 0.1], [0.145, 0.11, 0.04, 0.076], [0.153, 0.058, 0.1, 0.058], [0.157, 0.05, 0.145, 0.05]];
export const KOALA_LEG_SAMPLES = 16;
export const KOALA_LEG_RADIAL = 14;
export const KOALA_LEG_CAP_RINGS = 4;

// The leg of one side in world units. The wilt squash lowers the hip and knee with the body (pivot / pivotFresh), the widening moves them out;
// the foot keeps its radius above the ground.
export function koalaLegControl(input: KoalaBodyInput, side: -1 | 1): ArmControl {
  const H = input.heightUnit;
  const squash = input.pivot / input.pivotFresh;
  const last = KOALA_LEG.length - 1;
  const points: [number, number, number][] = [];
  const radii: number[] = [];
  KOALA_LEG.forEach(([x, y, z, r], i) => {
    const rw = r * H * input.widen;
    points.push([side * x * H * input.widen, i >= last - 1 ? rw : y * H * squash, z * H]);
    radii.push(rw);
  });
  return { points, radii };
}

export function koalaLegMesh(input: KoalaBodyInput, side: -1 | 1): MeshData {
  const c = koalaLegControl(input, side);
  const pts = spline(c.points, KOALA_LEG_SAMPLES) as V[];
  const rad = spline(c.radii.map((r) => [r, 0, 0]), KOALA_LEG_SAMPLES).map((p) => Math.max(1e-3, p[0]!));
  return tubeMesh(pts, rad, KOALA_LEG_RADIAL, KOALA_LEG_CAP_RINGS);
}

export interface KoalaExtras {
  patch: MeshData;
  armLeft: MeshData;
  armRight: MeshData;
  legLeft: MeshData;
  legRight: MeshData;
}

export function buildKoalaExtras(spec: SweepSpec, input: KoalaBodyInput): KoalaExtras {
  const arms = [koalaArmControl(input, -1), koalaArmControl(input, 1)];
  return {
    patch: koalaPatchMesh(spec, input, arms), armLeft: koalaArmMesh(input, -1), armRight: koalaArmMesh(input, 1),
    legLeft: koalaLegMesh(input, -1), legRight: koalaLegMesh(input, 1),
  };
}

