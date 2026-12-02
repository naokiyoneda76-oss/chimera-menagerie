// Brown bear limbs: four long, tapered legs as swept elliptical tubes with a broad, flat-bottomed paw, as plain triangle meshes in world units.
// Pure functions only (no three.js, no DOM). Each limb starts deep inside the body with its widest radius and only gets thinner down to the wrist,
// so there is no ball at the root; the paw then widens a little and its bottom is a flattened cap that rests on the ground (y = 0).
import { BearSpine, bearRadiusFactor, bearSpline, type BearShape } from './bear-body.ts';

export interface BearMeshData {
  positions: number[];
  normals: number[];
  indices: number[];
}

// Control rows of the +x side: x, y, z, half width, half depth (unit space, the same space as bear-body.ts). The -x side mirrors x.
// Fore limbs sit under the shoulders and reach forward to the paw; hind limbs sit behind the belly, partly hidden from the front.
export const BEAR_FORE_LIMB: readonly (readonly [number, number, number, number, number])[] = [
  [0.55, 1.35, 0.15, 0.4, 0.4], // buried in the shoulder mass
  [0.62, 0.95, 0.05, 0.34, 0.31], // elbow: a little behind the shoulder line
  [0.6, 0.62, 0.2, 0.29, 0.26], // forearm: straight column, tapering
  [0.6, 0.38, 0.28, 0.26, 0.23], // wrist: the thinnest point
  [0.6, 0.26, 0.3, 0.29, 0.29], // pastern, straight above the paw
  [0.6, 0.17, 0.4, 0.38, 0.5], // paw: large supporting foot, longer front to back, centre one paw height above the ground
];
// Hind limb: heavy thigh at the hip, knee forward, hock kicked back, short shin, long flat foot.
export const BEAR_HIND_LIMB: readonly (readonly [number, number, number, number, number])[] = [
  [0.62, 1.2, -0.45, 0.42, 0.45], // hip, buried
  [0.7, 0.88, -0.3, 0.36, 0.36], // thigh and knee
  [0.68, 0.56, -0.5, 0.27, 0.26], // hock
  [0.66, 0.38, -0.44, 0.25, 0.24], // shin and ankle
  [0.66, 0.26, -0.4, 0.28, 0.28], // pastern, straight above the foot
  [0.66, 0.17, -0.3, 0.35, 0.5], // foot
];
export const BEAR_LIMB_PATH_SAMPLES = 30;
export const BEAR_LIMB_RADIAL = 24;
export const BEAR_PAW_RINGS = 9;
export const BEAR_LIMB_CAP_POWER = 4; // paw bottom: radius (1 - t^p)^(1/p) over the paw height; p > 2 is flatter than an ellipsoid

type U = [number, number, number];
const sub = (a: U, b: U): U => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: U, b: U): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: U, b: U): U => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: U): U => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// Area-weighted vertex normals of an indexed triangle mesh.
export function bearMeshNormals(positions: readonly number[], indices: readonly number[]): number[] {
  const n = new Array<number>(positions.length).fill(0);
  const p = (i: number): U => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
  for (let f = 0; f < indices.length; f += 3) {
    const [a, b, c] = [indices[f]!, indices[f + 1]!, indices[f + 2]!];
    const f3 = cross(sub(p(b), p(a)), sub(p(c), p(a)));
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[i * 3 + k] = n[i * 3 + k]! + f3[k]!;
  }
  for (let i = 0; i < n.length; i += 3) {
    const v = unit([n[i]!, n[i + 1]!, n[i + 2]!]);
    n[i] = v[0];
    n[i + 1] = v[1];
    n[i + 2] = v[2];
  }
  return n;
}

// Sweep one limb: rings of ellipses (half width along the body's x axis, half depth along z) perpendicular to the path, a closed buried top, and
// the flattened paw cap. `rows` are world-space [x, y, z, rx, rz].
export function sweepBearLimb(rows: readonly (readonly number[])[]): BearMeshData {
  // The tube follows every row but the last (the paw); the paw is lofted from the last tube ring down to the ground below.
  const paw = rows[rows.length - 1]!;
  const path = bearSpline(rows.slice(0, -1).map((r) => [r[0]!, r[1]!, r[2]!, r[3]!, r[4]!]), BEAR_LIMB_PATH_SAMPLES);
  const R = BEAR_LIMB_RADIAL;
  const positions: number[] = [];
  const indices: number[] = [];
  const tangent = (i: number): U => {
    const a = path[Math.max(0, i - 1)]!;
    const b = path[Math.min(path.length - 1, i + 1)]!;
    const t = unit([b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!]);
    // the last rings turn level (the paw rings lie flat), so the paw underside is horizontal and rests on the ground
    const w = Math.max(0, Math.min(1, (i - (path.length - 7)) / 5));
    return unit([t[0] * (1 - w), t[1] * (1 - w) + w, t[2] * (1 - w)]);
  };
  const ringAt = (c: U, t: U, rx: number, rz: number, lift: number, scale: number): void => {
    // u: across (the x axis made perpendicular to the path), v: front (the path's right-handed partner).
    const x: U = [1, 0, 0];
    const u = unit(sub(x, [t[0] * dot(x, t), t[1] * dot(x, t), t[2] * dot(x, t)]));
    const v = cross(u, t);
    for (let j = 0; j < R; j++) {
      const th = (2 * Math.PI * j) / R;
      const a = rx * scale * Math.cos(th);
      const b = rz * scale * Math.sin(th);
      positions.push(c[0] + u[0] * a + v[0] * b, c[1] + lift + u[1] * a + v[1] * b, c[2] + u[2] * a + v[2] * b);
    }
  };
  const rings: number[] = [];
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    rings.push(positions.length / 3);
    ringAt([p[0]!, p[1]!, p[2]!], tangent(i), p[3]!, p[4]!, 0, 1);
  }
  // Paw loft: horizontal rings stacked down from the last tube ring to the ground. The half width and depth flare out smoothly to the paw size (the ring
  // centre moves forward with them), then the underside rounds off with a flat-bottomed profile (1 - u^p)^(1/p), so the sole is level at y = 0 and the
  // surface never folds (every ring is lower than the one above it).
  const last = path[path.length - 1]!;
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let k = 1; k <= BEAR_PAW_RINGS; k++) {
    const t = k / (BEAR_PAW_RINGS + 1);
    const flare = sm(0, 0.6, t);
    const u = Math.max(0, (t - 0.7) / 0.3);
    const round = Math.pow(1 - Math.pow(u, BEAR_LIMB_CAP_POWER), 1 / BEAR_LIMB_CAP_POWER);
    rings.push(positions.length / 3);
    ringAt(
      [last[0]! + (paw[0]! - last[0]!) * flare, last[1]! * (1 - t), last[2]! + (paw[2]! - last[2]!) * flare], [0, 1, 0],
      (last[3]! + (paw[3]! - last[3]!) * flare) * round, (last[4]! + (paw[4]! - last[4]!) * flare) * round, 0, 1,
    );
  }
  const bottom = positions.length / 3;
  positions.push(paw[0]!, 0, paw[2]!); // the lowest point: y = 0
  const top = bottom + 1;
  positions.push(path[0]![0]!, path[0]![1]!, path[0]![2]!);
  const quad = (a: number, b: number, c: number, d: number): void => {
    indices.push(a, b, c, c, b, d);
  };
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let j = 0; j < R; j++) {
      const j2 = (j + 1) % R;
      quad(rings[r]! + j, rings[r + 1]! + j, rings[r]! + j2, rings[r + 1]! + j2);
    }
  }
  const tri = (a: number, b: number, c: number): void => {
    indices.push(a, b, c);
  };
  for (let j = 0; j < R; j++) {
    const j2 = (j + 1) % R;
    tri(bottom, rings[rings.length - 1]! + j2, rings[rings.length - 1]! + j);
    tri(top, rings[0]! + j, rings[0]! + j2);
  }
  // Orient: the sweep is built for the +x side; check the winding on the first quad against the outward direction and flip once if needed.
  const n = bearMeshNormals(positions, indices);
  const mid = rings[Math.floor(rings.length / 2)]!;
  const out: U = [positions[mid * 3]! - path[Math.floor(path.length / 2)]![0]!, 0, positions[mid * 3 + 2]! - path[Math.floor(path.length / 2)]![2]!];
  if (n[mid * 3]! * out[0] + n[mid * 3 + 2]! * out[2] < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const t = indices[i + 1]!;
      indices[i + 1] = indices[i + 2]!;
      indices[i + 2] = t;
    }
    return { positions, normals: bearMeshNormals(positions, indices), indices };
  }
  return { positions, normals: n, indices };
}

export interface BearLimb {
  name: string;
  mesh: BearMeshData;
}

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

// The four legs for a shape and head angle: control rows are moved with the body (lean, the weather's fullness at their height and the droop at
// the root), then scaled to world units. leg-0 / leg-1: fore left and right; leg-2 / leg-3: hind left and right.
export function bearLimbs(sh: BearShape, theta: number): BearLimb[] {
  const sp = new BearSpine(sh);
  sp.integrate(theta);
  const s = sh.s;
  const out: BearLimb[] = [];
  const limbs: [string, readonly (readonly number[])[], number][] = [
    ['leg-0', BEAR_FORE_LIMB, -1], ['leg-1', BEAR_FORE_LIMB, 1], ['leg-2', BEAR_HIND_LIMB, -1], ['leg-3', BEAR_HIND_LIMB, 1],
  ];
  for (const [name, ctrl, side] of limbs) {
    const rows = ctrl.map((c) => {
      const i = sp.indexAt(c[1]!);
      const f = bearRadiusFactor(sh, c[1]!);
      // the body spine moves by (cx, cz - rest cz): lean sideways, droop forward; the leg root follows it, the paw (weight 0 at the ground) does not
      const x = side * c[0]! * f + sp.cx[i]! / s;
      const z = c[2]! + sp.cz[i]! / s; // the rest cz of the axis is 0
      return [s * x, s * c[1]!, s * z, s * c[3]!, s * c[4]!];
    });
    const m = sweepBearLimb(rows);
    out.push({ name, mesh: { positions: m.positions.map(r4), normals: m.normals.map(r4), indices: m.indices } });
  }
  return out;
}
