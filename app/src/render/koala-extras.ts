// Koala belly patch and the two small forward arms, from the PR #84 koala (pichon/fresh-zoo at bfc539e, fresh-koala/koala.js).
// Pure functions only. Both come out as plain triangle meshes (MeshData) in world units, so the scene description stays JSON and the
// renderer needs one generic 'mesh' case. Neither mesh changes shape at runtime: they sit below the neck pivot, where the headward bend
// does not reach, and they hang from the same group as the body, so the idle breathing moves them with it.
import {
  KOALA_FLAT_Z, SweepMesh, koalaLean, koalaToWorld, koalaUnit, koalaWeatherProfile, r4, ringVertexScale, smoothstep, spline,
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
// Reference build, round 3: five points, so the thickness runs as one continuous taper from the chest root through the shoulder and elbow to the paw
// (0.34, 0.31, 0.26, 0.21, 0.17; it only falls). The root is recessed in the chest, the upper arm leaves the flank at the shoulder, and the forearm turns
// forward and in toward the belly and ends in a small paw that lies on the patch. The overall length is about the same as round 2.
export const KOALA_REF_ARM: readonly (readonly [number, number, number, number])[] = [[0.55, 1.5, 0.1, 0.34], [0.76, 1.42, 0.3, 0.31], [0.8, 1.26, 0.6, 0.26], [0.68, 1.1, 0.86, 0.21], [0.5, 1.0, 0.98, 0.17]];
export const KOALA_REF_ARM_SAMPLES = 20;
// The cream patch of #84's colorize(): on the front (z >= 0.1), inside the ellipse hypot(x / 0.77, (y - 0.95) / 0.57) < 1, and not within
// 1.1 to 1.3 arm radii of an arm point (smoothstep feather, so 1.2 is its middle).
export const KOALA_REF_PATCH = { cx: 0, cy: 0.95, rx: 0.77, ry: 0.57, zMin: 0.1, armCut: 1.2 } as const;

// Budget: patch ring count x segments; arm radial vertices, cap rings. Chosen with the measured errors in koala-extras.test.ts.
export const KOALA_PATCH_RINGS = 12;
export const KOALA_PATCH_SEGMENTS = 64;
export const KOALA_PATCH_LIFT = 0.0046; // of H: patch vertices sit this far above the body surface (over the body mesh's own 0.275% facet error)
export const KOALA_ARM_RADIAL = 18;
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
  const neutral = koalaWeatherProfile(1); // the neutral body as it is drawn (head trim included), so the #84 offset holds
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

// The patch (reference build): the #84 ellipse in the body frame, drawn as polar rings with no arm notch (the forearms simply lie over it). The upper
// half is narrowed so the outline is an egg that follows the torso, and the lift above the body falls toward the rim, so the edge sinks into the
// surface and reads as a soft shape, not a sticker. Every vertex is put on the body mesh (ray along z) and lifted along its normal.
export const KOALA_PATCH_UPPER_NARROW = 0.2;
export const KOALA_PATCH_EDGE_LIFT = 0.7;
export function koalaPatchMesh(spec: SweepSpec, input: KoalaBodyInput): MeshData {
  const P = KOALA_REF_PATCH;
  const scale = koalaUnit(input.heightUnit);
  const toWorld = koalaToWorld(input);
  const caster = new FrontCaster(spec);
  const lift = KOALA_PATCH_LIFT * input.heightUnit;
  const S = KOALA_PATCH_SEGMENTS;
  const R = KOALA_PATCH_RINGS;
  const world = (x84: number, y84: number): [number, number] => { const yw = toWorld(y84); return [koalaLean(input, yw) + x84 * scale * input.widen, yw]; };
  const liftAt = (f: number): number => lift * (1 - (1 - KOALA_PATCH_EDGE_LIFT) * smoothstep(0.7, 1, f));
  const positions: number[] = [];
  const normals: number[] = [];
  const put = (x84: number, y84: number, f: number): void => {
    const [xw, yw] = world(x84, y84);
    const h = caster.hit(xw, yw);
    if (h === null) throw new Error('belly patch is off the body');
    const l = liftAt(f);
    positions.push(h.p[0] + h.n[0] * l, h.p[1] + h.n[1] * l, h.p[2] + h.n[2] * l);
    normals.push(...h.n);
  };
  put(P.cx, P.cy, 0);
  for (let i = 1; i <= R; i++) {
    for (let s = 0; s < S; s++) {
      const a = (2 * Math.PI * s) / S;
      const rho = i / R;
      const narrow = 1 - KOALA_PATCH_UPPER_NARROW * Math.max(0, Math.sin(a));
      put(P.cx + P.rx * rho * Math.cos(a) * narrow, P.cy + P.ry * rho * Math.sin(a), rho);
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
export const KOALA_LEG: readonly (readonly [number, number, number, number])[] = [[0.15, 0.2, -0.03, 0.13], [0.18, 0.12, 0.04, 0.105], [0.175, 0.075, 0.13, 0.078], [0.165, 0.066, 0.2, 0.066]];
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

// ---- ears (round 4) ----
// One ear is a real cup, a closed mesh in the ear's own frame (x across, y up, z the facing direction, units of H, scaled by the caller): the outline is the
// round-3 ellipse (0.44H x 0.36H), the back is a thick rounded shell, and the front is an ellipsoid-like face with a shallow wide dish pressed into it and a
// rounded ridge (the rim) around the dish. A broad skirt lets the inner side of the back run on into the skull, so no separate root lump is needed. The
// light interior is a thin patch that lies on the dish surface itself (it follows its curve and fades at the edge), not a disc stuck on the face.
export const KOALA_EAR_CUP = {
  a: 0.2, b: 0.16, thickness: 0.055, // half axes of the outline, half thickness of the shell (the front face reaches 0.1 before the dish is cut)
  dish: 0.016, dishR: 0.75, // dish depth and its radius as a fraction of the outline radius (round 5: wider and shallower)
  ridge: 0.006, ridgeAt: 0.85, ridgeW: 0.14, // the rounded rim around the dish (round 5: lower, wider, further out)
  skirt: 0.12, // how far the inner back runs on into the head (round 5: thicker root)
  squash2: 0.035, squash3: 0.02, // outline irregularity: the radius is pulled in by up to this fraction at the sides (2nd and 3rd harmonic); it is 1 at the top
  rootGain: 0.15, // the lower inner part of the outline is pushed out by up to this fraction, so the ear root is broad and sinks into the cheek
  innerR: 0.5, innerShift: 0.14, innerEgg: 0.3, innerLift: 0.0028, innerEdgeLift: 0.0006, // the light interior: its radius (fraction) and its lift above the dish (centre, edge), in H
  rings: 14, segs: 40, innerRings: 6,
} as const;

const earFront = (rho: number): number => {
  const C = KOALA_EAR_CUP;
  const base = C.thickness * Math.max(0, 1 - rho * rho) ** 0.35; // a flatter face with a rounded edge, so the dish and the rim read as a wide shallow bowl
  const g = rho < C.dishR ? (1 - (rho / C.dishR) ** 2) ** 2 : 0;
  const rim = C.ridge * Math.exp(-(((rho - C.ridgeAt) / C.ridgeW) ** 2)) * Math.sqrt(Math.max(0, 1 - rho * rho));
  return base - C.dish * g + rim;
};
const earBack = (rho: number, inward: number): number => {
  const C = KOALA_EAR_CUP;
  const shell = -C.thickness * Math.sqrt(Math.max(0, 1 - rho * rho));
  return shell - C.skirt * smoothstep(0, 0.9, inward / C.a) * (1 - rho ** 4);
};

export interface KoalaEarMeshes {
  cup: MeshData; // closed, in the ear frame, positions in world units (H x heightUnit)
  inner: MeshData; // the light interior patch on the dish, same frame
}

// side -1 / +1. The mirror image for the right ear is made by negating x, and the winding is fixed afterwards. The ring of vertices is rotated so
// that one vertex sits exactly on the highest point of the outline once the ear is tilted, which keeps the ear top (and so the framing) exact.
export function koalaEarMeshes(heightUnit: number, side: -1 | 1, tilt: number): KoalaEarMeshes {
  const C = KOALA_EAR_CUP;
  const H = heightUnit;
  const S = C.segs;
  const theta0 = Math.atan2(C.b * Math.cos(tilt), C.a * Math.sin(tilt)); // outline angle of the highest point of the tilted ear (in the inward frame)
  const rho = (i: number): number => Math.sin((Math.PI / 2) * (i / C.rings));
  // Outline scale around the ear (round 5): not a perfect ellipse. Pulled in a little at the sides, exactly 1 at the highest point (so the ear top and the
  // framing are unchanged), and pushed out in the lower inner quarter, where the broad root sinks into the cheek. The root weight is 0 at the top.
  const outline = (t: number): number => {
    const d = t - theta0;
    const irregular = 1 - (C.squash2 * (1 - Math.cos(2 * d))) / 2 - (C.squash3 * (1 - Math.cos(3 * d))) / 2;
    const root = smoothstep(0, 1, Math.cos(t)) * smoothstep(0.35, -0.45, Math.sin(t));
    return irregular * (1 + C.rootGain * root);
  };
  const xy = (r: number, s: number): [number, number, number] => { // inward u, up v, and the u / a measure
    const t = theta0 + (2 * Math.PI * s) / S;
    const m = outline(t);
    return [C.a * r * m * Math.cos(t), C.b * r * m * Math.sin(t), r * m * Math.cos(t)];
  };
  const mx = side < 0 ? 1 : -1; // inward is +x for the left ear, -x for the right ear (matches the part rotations)
  const positions: number[] = [];
  const idx: number[] = [];
  const push = (u: number, v: number, z: number): number => { positions.push(mx * u * H, v * H, z * H); return positions.length / 3 - 1; };
  const front: number[][] = [];
  const back: number[][] = [];
  const fc = push(0, 0, earFront(0));
  for (let i = 1; i <= C.rings; i++) {
    const r = rho(i);
    const row: number[] = [];
    for (let s = 0; s < S; s++) { const [u, v] = xy(r, s); row.push(push(u, v, earFront(r))); }
    front.push(row);
  }
  const bc = push(0, 0, earBack(0, 0));
  for (let i = 1; i < C.rings; i++) {
    const r = rho(i);
    const row: number[] = [];
    for (let s = 0; s < S; s++) { const [u, v, un] = xy(r, s); row.push(push(u, v, earBack(r, un * C.a))); }
    back.push(row);
  }
  back.push(front[C.rings - 1]!); // the rim ring is shared
  for (let s = 0; s < S; s++) idx.push(fc, front[0]![s]!, front[0]![(s + 1) % S]!);
  for (let i = 0; i + 1 < C.rings; i++) for (let s = 0; s < S; s++) {
    const [a, b, c, d] = [front[i]![s]!, front[i]![(s + 1) % S]!, front[i + 1]![s]!, front[i + 1]![(s + 1) % S]!];
    idx.push(a, c, d, a, d, b);
  }
  for (let s = 0; s < S; s++) idx.push(bc, back[0]![(s + 1) % S]!, back[0]![s]!);
  for (let i = 0; i + 1 < back.length; i++) for (let s = 0; s < S; s++) {
    const [a, b, c, d] = [back[i]![s]!, back[i]![(s + 1) % S]!, back[i + 1]![s]!, back[i + 1]![(s + 1) % S]!];
    idx.push(a, d, c, a, b, d);
  }
  const cup = finish(positions, idx);
  // the light interior: rings on the dish, lifted along z (the dish faces forward), the lift fading toward its edge
  const ip: number[] = [];
  const ii: number[] = [];
  const M = C.innerRings;
  const lift = (f: number): number => C.innerLift + (C.innerEdgeLift - C.innerLift) * smoothstep(0, 1, f);
  // The interior is egg-shaped, not a circle: its centre sits toward the root (inward) and it is fuller on the root side, so it reads as the hollow of the
  // ear and not as a disc laid on it. It follows the cup surface (z from the same face function) and ends on it (the edge lift is nearly 0).
  const shift = C.innerShift * C.a;
  const surf = (u: number, v: number): number => earFront(Math.min(0.97, Math.hypot(u / C.a, v / C.b)));
  const ic = ((): number => { ip.push(mx * shift * H, 0, (surf(shift, 0) + lift(0)) * H); return 0; })();
  const irows: number[][] = [];
  for (let j = 1; j <= M; j++) {
    const f = j / M;
    const r = C.innerR * f;
    const row: number[] = [];
    for (let s = 0; s < S; s++) {
      const t = theta0 + (2 * Math.PI * s) / S;
      const [u0, v0] = xy(r, s);
      const u = shift + u0 * (1 + C.innerEgg * Math.max(0, Math.cos(t)));
      ip.push(mx * u * H, v0 * H, (surf(u, v0) + lift(f)) * H);
      row.push(ip.length / 3 - 1);
    }
    irows.push(row);
  }
  for (let s = 0; s < S; s++) ii.push(ic, irows[0]![s]!, irows[0]![(s + 1) % S]!);
  for (let j = 0; j + 1 < M; j++) for (let s = 0; s < S; s++) {
    const [a, b, c, d] = [irows[j]![s]!, irows[j]![(s + 1) % S]!, irows[j + 1]![s]!, irows[j + 1]![(s + 1) % S]!];
    ii.push(a, c, d, a, d, b);
  }
  const iindices = side < 0 ? ii : ii.map((_, i) => ii[i - (i % 3) + ((3 - (i % 3)) % 3)]!); // the mirror flips the winding
  const ipos = ip.map(r4);
  return { cup, inner: { positions: ipos, normals: meshNormals(ipos, iindices).map(r4), indices: iindices } };
}

export interface KoalaExtras {
  patch: MeshData;
  armLeft: MeshData;
  armRight: MeshData;
  legLeft: MeshData;
  legRight: MeshData;
}

export function buildKoalaExtras(spec: SweepSpec, input: KoalaBodyInput): KoalaExtras {
  return {
    patch: koalaPatchMesh(spec, input), armLeft: koalaArmMesh(input, -1), armRight: koalaArmMesh(input, 1),
    legLeft: koalaLegMesh(input, -1), legRight: koalaLegMesh(input, 1),
  };
}
