// Raven (Corvus) silhouette geometry, raven-local and pure (no three.js, no DOM, no scene3d import).
// Everything here comes out as plain triangle meshes (MeshData, the same shape the koala accessories use), so the scene description stays JSON and
// the renderer needs nothing new: the generic 'mesh' part already exists. Sizes are in H (the raven scale: body width = 0.56 H) unless a name says
// world. Head-group parts (neck, beak) are in the head frame: origin at the neck pivot, +y up, +z facing the viewer. Body-side parts (wings, tail,
// legs, toes) are in world units, built from the actual weather body (half extents, centre, lean).
//
// Targets (the approved proportions, pinned in raven-form.test.ts): a skull about 0.36 of the body width on a tapered neck that is visibly
// thinner than the chest; a wedge beak about 0.85 of the head length with a clean point, a slight upper curve and a gape line; folded wings that
// run along the flank and cross over the tail base; a long wedge tail; two thin legs ending in four distinct toes lying on the ground.
import type { MeshData } from './koala-extras.ts';

export type V3 = [number, number, number];

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4 + 0; // + 0 turns -0 into 0 so the description round-trips through JSON
const smooth = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

// ---- Proportions (H) ----
export const RAVEN_BODY_LENGTH_RATIO = 1.3; // body half depth / half width: a horizontal teardrop, longer than it is wide
export const RAVEN_LIFT = 0.075; // the body is raised by this much so the legs show; the egg no longer sits on the ground
// Head frame (origin at the neck pivot). The skull centre, its semi axes, and the neck knots.
export const RAVEN_SKULL_CENTRE: Readonly<V3> = [0, 0.28, 0.215];
export const RAVEN_SKULL_SEMI: Readonly<V3> = [0.1, 0.095, 0.125]; // width 0.2 (0.36 of the body width), length 0.25
// Neck knots: x, y, z, half width, half depth (fore-aft). The waist is the thinnest part, 0.7 of the head width; the base is buried in the chest.
export const RAVEN_NECK: readonly (readonly number[])[] = [
  [0, -0.09, 0.03, 0.165, 0.165],
  [0, 0.02, 0.085, 0.118, 0.125],
  [0, 0.11, 0.15, 0.07, 0.082],
  [0, 0.2, 0.19, 0.082, 0.092],
  [0, 0.26, 0.2, 0.078, 0.088],
];
export const RAVEN_NECK_WAIST = 2;
// Beak knots: x, y, z, half width, half height above the centre line, half height below. z is head frame; the skull front is at z = 0.34.
export const RAVEN_BEAK_UPPER: readonly (readonly number[])[] = [
  [0, 0.262, 0.285, 0.056, 0.066, 0.046],
  [0, 0.266, 0.34, 0.052, 0.062, 0.042],
  [0, 0.263, 0.41, 0.04, 0.05, 0.032],
  [0, 0.249, 0.48, 0.026, 0.03, 0.02],
  [0, 0.226, 0.5525, 0.0045, 0.005, 0.0045],
];
export const RAVEN_BEAK_LOWER: readonly (readonly number[])[] = [
  // z, half width, half height above, half height below (the centre line is computed from the upper mandible's underside)
  [0.29, 0.046, 0.022, 0.034],
  [0.34, 0.044, 0.02, 0.03],
  [0.41, 0.034, 0.016, 0.022],
  [0.47, 0.02, 0.011, 0.012],
  [0.5105, 0.0045, 0.005, 0.0045],
];
export const RAVEN_BEAK_TIP_Z = 0.5525;
export const RAVEN_SKULL_FRONT_Z = RAVEN_SKULL_CENTRE[2] + RAVEN_SKULL_SEMI[2];
export const RAVEN_BEAK_OVERLAP = 0.4; // the lower mandible rises into the upper by this share of its own upper half height (that is the gape groove)
export const RAVEN_GAPE_RADIUS = 0.0034;

// ---- Mesh machinery ----
export interface Station { c: V3; ra: number; rt: number; rb: number }
interface Frame { a: V3; b: V3; t: V3 } // a x b = t; the ring is c + a cos q ra + b sin q (rt above, rb below)
type CapKind = 'none' | 'cap';

// Uniform Catmull-Rom through numeric knots (clamped ends), every channel at once; perSeg samples per interval, end point included.
export function catmull(knots: readonly (readonly number[])[], perSeg: number): number[][] {
  const n = knots.length;
  const out: number[][] = [];
  const at = (i: number): readonly number[] => knots[Math.max(0, Math.min(n - 1, i))]!;
  for (let s = 0; s < n - 1; s++) {
    const [p0, p1, p2, p3] = [at(s - 1), at(s), at(s + 1), at(s + 2)];
    for (let k = 0; k < perSeg; k++) {
      const t = k / perSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push(p1.map((_, d) => 0.5 * (2 * p1[d]! + (-p0[d]! + p2[d]!) * t + (2 * p0[d]! - 5 * p1[d]! + 4 * p2[d]! - p3[d]!) * t2 + (-p0[d]! + 3 * p1[d]! - 3 * p2[d]! + p3[d]!) * t3)));
    }
  }
  out.push([...at(n - 1)]);
  return out;
}

class MeshBuilder {
  positions: number[] = [];
  normals: number[] = [];
  indices: number[] = [];
  private acc: number[] = [];
  private vert(p: V3): number {
    this.positions.push(p[0], p[1], p[2]);
    this.acc.push(0, 0, 0);
    return this.positions.length / 3 - 1;
  }
  private tri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
    const P = (i: number): V3 => [this.positions[3 * i]!, this.positions[3 * i + 1]!, this.positions[3 * i + 2]!];
    const n = cross(sub(P(b), P(a)), sub(P(c), P(a))); // area weighted
    for (const i of [a, b, c]) {
      this.acc[3 * i]! += n[0];
      this.acc[3 * i + 1]! += n[1];
      this.acc[3 * i + 2]! += n[2];
    }
  }
  // One tube along stations. Closed at the ends with a short cone of length capLen x the end radius (0 = flat), or open.
  loft(st: readonly Station[], fr: readonly Frame[], radial: number, start: CapKind, end: CapKind, capLen = 0.6): void {
    const base = this.positions.length / 3;
    for (let i = 0; i < st.length; i++) {
      const { c, ra, rt, rb } = st[i]!;
      const { a, b } = fr[i]!;
      for (let j = 0; j < radial; j++) {
        const q = (2 * Math.PI * j) / radial;
        const s = Math.sin(q);
        this.vert(add(c, add(mul(a, Math.cos(q) * ra), mul(b, s * (s >= 0 ? rt : rb)))));
      }
    }
    const V = (i: number, j: number): number => base + i * radial + (j % radial);
    for (let i = 0; i < st.length - 1; i++) {
      for (let j = 0; j < radial; j++) {
        this.tri(V(i, j), V(i, j + 1), V(i + 1, j));
        this.tri(V(i, j + 1), V(i + 1, j + 1), V(i + 1, j));
      }
    }
    const last = st.length - 1;
    if (start === 'cap') {
      const a0 = this.vert(sub(st[0]!.c, mul(fr[0]!.t, capLen * Math.max(st[0]!.ra, st[0]!.rt))));
      for (let j = 0; j < radial; j++) this.tri(a0, V(0, j + 1), V(0, j));
    }
    if (end === 'cap') {
      const a1 = this.vert(add(st[last]!.c, mul(fr[last]!.t, capLen * Math.max(st[last]!.ra, st[last]!.rt))));
      for (let j = 0; j < radial; j++) this.tri(V(last, j), V(last, j + 1), a1);
    }
  }
  mesh(scale: number): MeshData {
    const normals: number[] = [];
    for (let i = 0; i < this.acc.length; i += 3) {
      const n = unit([this.acc[i]!, this.acc[i + 1]!, this.acc[i + 2]!]);
      normals.push(r4(n[0]), r4(n[1]), r4(n[2]));
    }
    return { positions: this.positions.map((x) => r4(x * scale)), normals, indices: [...this.indices] };
  }
}

// Frame along a path: a = hint x t (the width axis), b = t x a. A right-handed ring about the tangent, whatever the sign conventions.
function pathFrames(pts: readonly V3[], hint: V3): Frame[] {
  return pts.map((_, i) => {
    const t = unit(sub(pts[Math.min(pts.length - 1, i + 1)]!, pts[Math.max(0, i - 1)]!));
    const a = unit(cross(hint, t));
    return { a, b: cross(t, a), t };
  });
}
const toStations = (rows: readonly number[][], at = 0): Station[] =>
  rows.map((r) => ({ c: [r[at]!, r[at + 1]!, r[at + 2]!], ra: r[at + 3]!, rt: r[at + 4]!, rb: r[at + 5] ?? r[at + 4]! }));

// ---- Head frame: neck ----
const NECK_RADIAL = 22;
const NECK_PER_SEG = 6;
export function ravenNeckStations(): Station[] {
  return toStations(catmull(RAVEN_NECK, NECK_PER_SEG));
}
export function ravenNeck(Hc: number): MeshData {
  const st = ravenNeckStations();
  const m = new MeshBuilder();
  // A neck ring: a is the width (x), b the fore-aft axis.
  m.loft(st, pathFrames(st.map((s) => s.c), [0, 0, 1]), NECK_RADIAL, 'cap', 'cap', 0.3);
  return m.mesh(Hc);
}
// The neck ring whose centre is nearest to height y (head frame, H): its centre depth, half width and half depth, for seating the throat feathers.
export function ravenNeckAt(y: number): { cz: number; cy: number; halfWidth: number; halfDepth: number } {
  const st = ravenNeckStations();
  let best = st[0]!;
  for (const q of st) if (Math.abs(q.c[1] - y) < Math.abs(best.c[1] - y)) best = q;
  return { cz: best.c[2], cy: best.c[1], halfWidth: best.ra, halfDepth: best.rt };
}

// ---- Head frame: beak ----
const BEAK_RADIAL = 20;
const BEAK_PER_SEG = 6;
export interface RavenBeak { upper: MeshData; lower: MeshData; gape: MeshData }
export function ravenBeak(Hc: number): RavenBeak {
  const up = toStations(catmull(RAVEN_BEAK_UPPER, BEAK_PER_SEG)); // knots are [x, y, z, ra, rt, rb]
  const upFr = pathFrames(up.map((s) => s.c), [0, 1, 0]);
  const mu = new MeshBuilder();
  mu.loft(up, upFr, BEAK_RADIAL, 'cap', 'cap', 0.9);

  // Underside of the upper mandible by z (linear between its own stations).
  const underside = (z: number): number => {
    for (let i = 0; i < up.length - 1; i++) {
      const [p, q] = [up[i]!, up[i + 1]!];
      if (z >= p.c[2] && z <= q.c[2]) {
        const u = (z - p.c[2]) / (q.c[2] - p.c[2] || 1);
        return p.c[1] - p.rb + (q.c[1] - q.rb - (p.c[1] - p.rb)) * u;
      }
    }
    return up[up.length - 1]!.c[1] - up[up.length - 1]!.rb;
  };
  const lowKnots = catmull(RAVEN_BEAK_LOWER.map((k) => [k[0]!, k[1]!, k[2]!, k[3]!]), BEAK_PER_SEG);
  const lo: Station[] = lowKnots.map(([z, ra, rt, rb]) => {
    const top = underside(z!) + RAVEN_BEAK_OVERLAP * rt!; // rises into the upper mandible
    return { c: [0, top - rt!, z!] as V3, ra: ra!, rt: rt!, rb: rb! };
  });
  const ml = new MeshBuilder();
  ml.loft(lo, pathFrames(lo.map((s) => s.c), [0, 1, 0]), BEAK_RADIAL, 'cap', 'cap', 0.9);

  // The gape: where the two mandible outlines cross, on each side, as one thin dark tube following the groove.
  const mg = new MeshBuilder();
  for (const side of [-1, 1]) {
    const pts: V3[] = [];
    const rows: Station[] = [];
    for (const s of lo) {
      if (s.ra < 0.012) continue; // the last stretch is the closed tip
      const u = up.reduce((best, q) => (Math.abs(q.c[2] - s.c[2]) < Math.abs(best.c[2] - s.c[2]) ? q : best), up[0]!);
      // Point on the lower ellipse's top half whose height equals the upper mandible's underside plus the overlap: the groove line.
      const y = u.c[1] - u.rb + RAVEN_BEAK_OVERLAP * s.rt * 0.5;
      const dy = (y - s.c[1]) / (y >= s.c[1] ? s.rt : s.rb);
      const x = s.ra * Math.sqrt(Math.max(0, 1 - Math.min(1, dy * dy)));
      pts.push([side * Math.max(x, 0.004), y, s.c[2]]);
    }
    const g = pathFrames(pts, [0, 1, 0]);
    for (const p of pts) rows.push({ c: p, ra: RAVEN_GAPE_RADIUS, rt: RAVEN_GAPE_RADIUS, rb: RAVEN_GAPE_RADIUS });
    mg.loft(rows, g, 6, 'cap', 'cap', 0.8);
  }
  return { upper: mu.mesh(Hc), lower: ml.mesh(Hc), gape: mg.mesh(Hc) };
}

// ---- World frame: wings, tail, legs and toes ----
export interface RavenBody {
  Hc: number; // raven scale in world units
  half: V3; // body half extents (x, y, z): z already includes the length ratio
  centre: V3; // body centre in the world, lift included
  lean: number; // posture lean about z (radians), the body's own rotation
  sag: number; // 0 fresh, 1 wilted: the wing tips and the tail end hang lower
}
const EGG_TOP = 0.14;
const EGG_BOTTOM = 0.06;
// Egg half width at (relative height y1 = (y - cy) / half y, z) in the body frame: the renderer's egg (narrower toward the top, fuller toward the bottom).
export function eggHalfWidth(b: RavenBody, y1: number, z: number): number {
  const f = y1 > 0 ? 1 - EGG_TOP * y1 : 1 - EGG_BOTTOM * y1;
  const zz = z / (b.half[2] * f);
  return b.half[0] * f * Math.sqrt(Math.max(0, 1 - y1 * y1 - zz * zz));
}
// Body-frame point (x, y, z with y relative to the body centre) to the world: the lean is the body's own rotation about its centre.
function toWorld(b: RavenBody, p: V3): V3 {
  const [c, s] = [Math.cos(b.lean), Math.sin(b.lean)];
  return [p[0] * c - p[1] * s + b.centre[0], p[0] * s + p[1] * c + b.centre[1], p[2] + b.centre[2]];
}
const rotLean = (b: RavenBody, v: V3): V3 => {
  const [c, s] = [Math.cos(b.lean), Math.sin(b.lean)];
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
};

// Wing centre line on the flank: (relative height y1, relative depth z1, half width in H, half thickness in H, floor on x as a share of half width).
export const RAVEN_WING: readonly (readonly number[])[] = [
  [0.6, 0.5, 0.05, 0.017, 0],
  [0.42, 0.22, 0.112, 0.018, 0],
  [0.2, -0.15, 0.135, 0.017, 0],
  [0.0, -0.62, 0.11, 0.015, 0.2],
  [-0.15, -1.05, 0.062, 0.012, 0.3],
  [-0.3, -1.4, 0.008, 0.008, 0.14],
];
const WING_SAG = 0.05; // H, the tip hangs this much lower when wilted (ramps in over the rear half)
const WING_RADIAL = 16;
const WING_PER_SEG = 7;

function wingPath(b: RavenBody, side: number): { st: Station[]; fr: Frame[]; centre: V3[] } {
  const rows = catmull(RAVEN_WING, WING_PER_SEG);
  const n = rows.length;
  const centre: V3[] = [];
  const st: Station[] = [];
  const nrm: V3[] = [];
  rows.forEach((r, i) => {
    const [y1, z1, ra, rt, xFloor] = [r[0]!, r[1]!, r[2]! * b.Hc, r[3]! * b.Hc, r[4]!];
    const y = y1 * b.half[1];
    const z = z1 * b.half[2];
    const sag = b.sag * WING_SAG * b.Hc * smooth(0.35, 1, i / (n - 1));
    const surf = eggHalfWidth(b, Math.max(-1, Math.min(1, y1)), z);
    const x = Math.max(surf, xFloor * b.half[0] * 1.4) + 0.5 * rt;
    centre.push([side * x, y - sag, z]);
    // outward normal of the egg at this point (gradient), kept sideways even where the body ends
    const g: V3 = unit([side * Math.max(surf, 0.2 * b.half[0]) / (b.half[0] ** 2), y1 / b.half[1], z / (b.half[2] ** 2) * 0.6]);
    nrm.push(g);
    st.push({ c: [0, 0, 0], ra, rt, rb: rt });
  });
  const fr: Frame[] = centre.map((_, i) => {
    const t = unit(sub(centre[Math.min(n - 1, i + 1)]!, centre[Math.max(0, i - 1)]!));
    const bb = unit(sub(nrm[i]!, mul(t, dot(nrm[i]!, t))));
    return { a: cross(bb, t), b: bb, t };
  });
  return { st, fr, centre };
}
export function ravenWing(b: RavenBody, side: number): { wing: MeshData; sheen: MeshData } {
  const { st, fr, centre } = wingPath(b, side);
  const world = (p: V3): V3 => toWorld(b, p);
  const wFr: Frame[] = fr.map((f) => ({ a: rotLean(b, f.a), b: rotLean(b, f.b), t: rotLean(b, f.t) }));
  const wSt: Station[] = st.map((s, i) => ({ ...s, c: world(centre[i]!) }));
  const m = new MeshBuilder();
  m.loft(wSt, wFr, WING_RADIAL, 'cap', 'cap', 0.8);
  // A narrow sheen stripe along the upper half of the outer face (a thin slab lying on the surface).
  const k0 = Math.round(wSt.length * 0.06);
  const k1 = Math.round(wSt.length * 0.7);
  const sh = new MeshBuilder();
  const sSt: Station[] = [];
  const sFr: Frame[] = [];
  for (let i = k0; i <= k1; i++) {
    const s = st[i]!;
    const f = wFr[i]!;
    const lift = s.rt * 0.92; // the slab's centre sits on the wing's outer face
    const u = (i - k0) / (k1 - k0);
    const w = s.ra * 0.34 * (1 - 0.35 * u);
    sSt.push({ c: add(add(wSt[i]!.c, mul(f.b, lift)), mul(f.a, s.ra * 0.32)), ra: w, rt: 0.0045 * b.Hc, rb: 0.0045 * b.Hc });
    sFr.push(f);
  }
  sh.loft(sSt, sFr, 10, 'cap', 'cap', 0.8);
  return { wing: m.mesh(1), sheen: sh.mesh(1) };
}

// Tail: a flat wedge. Knots: z1 (relative depth), relative height, half width (share of the body half width), half thickness (H).
export const RAVEN_TAIL: readonly (readonly number[])[] = [
  [-0.66, -0.18, 0.5, 0.016],
  [-1.05, -0.3, 0.46, 0.0145],
  [-1.5, -0.44, 0.32, 0.013],
  [-1.95, -0.56, 0.17, 0.0115],
  [-2.2, -0.62, 0.075, 0.01],
];
const TAIL_SAG = 0.045;
const TAIL_RADIAL = 16;
const TAIL_PER_SEG = 7;
export function ravenTail(b: RavenBody): MeshData {
  const rows = catmull(RAVEN_TAIL, TAIL_PER_SEG);
  const n = rows.length;
  const pts: V3[] = rows.map((r, i) => [0, r[1]! * b.half[1] - b.sag * TAIL_SAG * b.Hc * smooth(0.2, 1, i / (n - 1)), r[0]! * b.half[2]]);
  const st: Station[] = rows.map((r) => ({ c: [0, 0, 0] as V3, ra: r[2]! * b.half[0], rt: r[3]! * b.Hc, rb: r[3]! * b.Hc }));
  const fr = pathFrames(pts, [0, 1, 0]).map((f) => ({ a: rotLean(b, f.a), b: rotLean(b, f.b), t: rotLean(b, f.t) }));
  const wst = st.map((s, i) => ({ ...s, c: toWorld(b, pts[i]!) }));
  const m = new MeshBuilder();
  m.loft(wst, fr, TAIL_RADIAL, 'cap', 'cap', 0.35);
  return m.mesh(1);
}

// Legs: thin, from inside the belly to the ankle. Toes: three forward, one back, lying on the ground and fanned out.
export const RAVEN_LEG = { x: 0.3, z: 0.05, top: 0.1, radiusTop: 0.026, radiusAnkle: 0.019, ankle: 0.034 } as const; // x share of the half width, z share of the half depth, top = how far inside the body (share of half height) the leg starts, radii and ankle height in H
export const RAVEN_TOES: readonly { yaw: number; length: number }[] = [
  { yaw: -0.58, length: 0.095 },
  { yaw: 0, length: 0.115 },
  { yaw: 0.58, length: 0.095 },
  { yaw: Math.PI, length: 0.06 },
];
export const RAVEN_TOE_RADIUS = { root: 0.0185, tip: 0.0105 } as const;
export function ravenLeg(b: RavenBody, side: number): { leg: MeshData; foot: MeshData; ground: V3 } {
  const L = RAVEN_LEG;
  const x = side * L.x * b.half[0];
  const z = L.z * b.half[2];
  const top = b.centre[1] - L.top * b.half[1];
  const ankle = L.ankle * b.Hc;
  const pts: V3[] = [[x, top, z], [x, (top + ankle) / 2, z], [x, ankle, z]];
  const st: Station[] = [L.radiusTop, (L.radiusTop + L.radiusAnkle) / 2, L.radiusAnkle].map((r) => ({ c: [0, 0, 0] as V3, ra: r * b.Hc, rt: r * b.Hc, rb: r * b.Hc }));
  const lst = st.map((s, i) => ({ ...s, c: pts[i]! }));
  const m = new MeshBuilder();
  m.loft(lst, pathFrames(pts, [0, 0, 1]), 12, 'none', 'cap', 0.7);
  const f = new MeshBuilder();
  for (const toe of RAVEN_TOES) {
    const dir: V3 = [Math.sin(toe.yaw) * side, 0, Math.cos(toe.yaw)]; // the fan opens outward on both feet
    const steps = 5;
    const tp: V3[] = [];
    const ts: Station[] = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const r = (RAVEN_TOE_RADIUS.root + (RAVEN_TOE_RADIUS.tip - RAVEN_TOE_RADIUS.root) * u) * b.Hc;
      // the toe lies on the ground: its lowest point is y = 0, so the centre line rides at its own radius
      const p: V3 = [x + dir[0] * toe.length * b.Hc * u, r, z + dir[2] * toe.length * b.Hc * u];
      tp.push(p);
      ts.push({ c: p, ra: r, rt: r, rb: r });
    }
    f.loft(ts, pathFrames(tp, [0, 1, 0]), 10, 'cap', 'cap', 0.8);
  }
  return { leg: m.mesh(1), foot: f.mesh(1), ground: [x, 0, z] };
}

// ---- Measurements used by the tests and the review tooling ----
export function meshBounds(m: MeshData): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, m.positions[i + k]!);
      max[k] = Math.max(max[k]!, m.positions[i + k]!);
    }
  }
  return { min, max };
}
// Signed volume of a closed mesh: positive when the triangles face outward (counter-clockwise from outside).
export function meshVolume(m: MeshData): number {
  let v = 0;
  const P = (i: number): V3 => [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!];
  for (let i = 0; i < m.indices.length; i += 3) v += dot(P(m.indices[i]!), cross(P(m.indices[i + 1]!), P(m.indices[i + 2]!))) / 6;
  return v;
}
