// Raven (Corvus) silhouette geometry, raven-local and pure (no three.js, no DOM, no scene3d import).
// Everything comes out as plain triangle meshes (MeshData, the shape the koala accessories use), so the scene description stays JSON and the renderer
// needs nothing new: the generic 'mesh' part already exists. Sizes are in H (the raven scale: body width = 0.56 H) unless a name says world.
//
// Structure (stage 4):
//  - torso: ONE long, shallow loft in unit space, used as the part 'body' with the egg's own contract (scale = half extents, centre, lean about z),
//    so breathing, wilt scale, the contact shadow and the framing keep working. Widest at the chest, a flat belly, a back line that runs into the tail.
//  - head: one swept loft (neck, skull, forehead) that leans forward out of the chest; the upper beak continues the same swept path from the very
//    same ring (no seam); a slim lower mandible rises into it. The mouth is the groove between them, no mask, no extra gape part.
//  - wings: three stepped tiers (coverts, secondaries, primaries) built as shells ON the torso surface (a patch in the torso's own surface
//    parameters), so they are flush at every posture and lean; the primaries run on past the rump and lie on the tail.
//  - tail: five overlapping plates fanned from the rump into a wedge, the centre plate longest and highest.
//  - bib: a partial shell on the upper chest and shoulders from the neck, with a soft fringe under it. The flank and the lower breast stay bare.
//  - legs: a thigh bulge, a thin leg, four distinct toes lying on the ground.

// A ready triangle mesh: positions and normals (x y z per vertex) and triangle indices. Plain JSON, so the scene description stays JSON.
export interface MeshData {
  positions: number[];
  normals: number[];
  indices: number[];
}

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
const DEG = Math.PI / 180;

// ---- Proportions ----
export const RAVEN_BODY_LENGTH_RATIO = 1.7; // body half depth / half width (the egg was 1.0): a long teardrop
export const RAVEN_BODY_HEIGHT_RATIO = 0.72; // torso half height / the shared posture half height: shallower than the egg
export const RAVEN_LIFT = 0.1; // H: the belly is lifted this much so the legs show
// Head frame (origin at the neck base pivot on the upper chest, +y up, +z forward). Knots: x, y, z, half width, half height above, half height below.
export const RAVEN_HEAD_KNOTS: readonly (readonly number[])[] = [
  [0, -0.045, -0.02, 0.13, 0.125, 0.125], // buried base, wider than the neck so the neck grows out of the chest
  [0, 0.015, 0.04, 0.105, 0.1, 0.1],
  [0, 0.07, 0.095, 0.08, 0.082, 0.082], // waist: about 0.7 of the head width
  [0, 0.12, 0.155, 0.09, 0.094, 0.09],
  [0, 0.17, 0.225, 0.102, 0.102, 0.094], // back of the skull
  [0, 0.2, 0.3, 0.106, 0.1, 0.092], // crown: the widest and highest point of the head
  [0, 0.205, 0.38, 0.09, 0.078, 0.08], // brow and cheek: the top line has already begun to fall, the width to thin
  [0, 0.2, 0.46, 0.058, 0.06, 0.048], // bill base: the head loft ends here and the upper bill starts from this very ring
  [0, 0.19, 0.55, 0.04, 0.042, 0.032],
  [0, 0.178, 0.64, 0.024, 0.026, 0.018],
  [0, 0.16, 0.72, 0.0045, 0.005, 0.0045], // the point
];
// One silhouette from the crown through the bill: the top line (y + half height above) falls steadily and the width thins steadily, with no shelf and no ball.
export const RAVEN_BEAK_ROOT = 7; // knot index of the shared ring
export const RAVEN_HEAD_BACK_Z = 0.18; // back of the skull (head frame)
export const RAVEN_HEAD_FRONT_Z = 0.46; // skull front = bill base
export const RAVEN_BEAK_TIP_Z = 0.72;
export const RAVEN_HEAD_PER_SEG = 7;
export const RAVEN_HEAD_RADIAL = 24;
// Lower mandible knots: z, half width, half height above, half height below (the top of it rises into the upper beak).
export const RAVEN_LOWER_KNOTS: readonly (readonly number[])[] = [
  [0.46, 0.05, 0.014, 0.022], // starts at the bill base, and its underside continues the cheek line: no chin lip
  [0.5, 0.04, 0.012, 0.02],
  [0.58, 0.03, 0.01, 0.016],
  [0.65, 0.016, 0.007, 0.01],
  [0.692, 0.0045, 0.005, 0.0045],
];
export const RAVEN_LOWER_OVERLAP = 0.45; // share of its own upper half height by which the lower mandible rises into the upper beak

// ---- Mesh machinery ----
export interface Station { c: V3; ra: number; rt: number; rb: number }
interface Frame { a: V3; b: V3; t: V3 } // a x b = t; the ring is c + a cos q ra + b sin q (rt above, rb below)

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
  private P(i: number): V3 {
    return [this.positions[3 * i]!, this.positions[3 * i + 1]!, this.positions[3 * i + 2]!];
  }
  // Closed tube through rings of equal point count. An end may be left open (null) or closed by a cone apex at the given length along the end's axis.
  // Winding is fixed up afterwards so the faces look outward whatever the ring order was. Cap faces do not shade the ring (the ring keeps its side normals).
  rings(rings: readonly (readonly V3[])[], startCap: number | null, endCap: number | null): void {
    const n = rings[0]!.length;
    const base = this.positions.length / 3;
    const first = this.indices.length;
    const ids = rings.map((r) => r.map((p) => this.vert(p)));
    const tris: number[] = [];
    for (let i = 0; i < ids.length - 1; i++) {
      for (let j = 0; j < n; j++) {
        const [a, b, c, d] = [ids[i]![j]!, ids[i]![(j + 1) % n]!, ids[i + 1]![(j + 1) % n]!, ids[i + 1]![j]!];
        tris.push(a, b, d, b, c, d);
      }
    }
    const centroid = (r: readonly V3[]): V3 => mul(r.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / r.length);
    const radius = (r: readonly V3[], c: V3): number => r.reduce((s, p) => s + len(sub(p, c)), 0) / r.length;
    const capTris: number[] = [];
    const apex = (ring: readonly V3[], ringIds: readonly number[], nextRing: readonly V3[], length: number, start: boolean): void => {
      const c = centroid(ring);
      const dir = unit(sub(c, centroid(nextRing)));
      const a = this.vert(add(c, mul(dir, length * radius(ring, c))));
      for (let j = 0; j < n; j++) capTris.push(...(start ? [a, ringIds[(j + 1) % n]!, ringIds[j]!] : [ringIds[j]!, ringIds[(j + 1) % n]!, a]));
      this.acc[3 * a] = dir[0];
      this.acc[3 * a + 1] = dir[1];
      this.acc[3 * a + 2] = dir[2];
    };
    const last = rings.length - 1;
    if (startCap !== null) apex(rings[0]!, ids[0]!, rings[1]!, startCap, true);
    if (endCap !== null) apex(rings[last]!, ids[last]!, rings[last - 1]!, endCap, false);
    // fix the winding from the signed volume of the closed shape (side faces and caps together), then shade from the side faces only
    let vol = 0;
    const all = [...tris, ...capTris];
    for (let i = 0; i < all.length; i += 3) vol += dot(this.P(all[i]!), cross(this.P(all[i + 1]!), this.P(all[i + 2]!))) / 6;
    const flip = (t: number[]): number[] => {
      const o: number[] = [];
      for (let i = 0; i < t.length; i += 3) o.push(t[i]!, t[i + 2]!, t[i + 1]!);
      return o;
    };
    const side = vol < 0 ? flip(tris) : tris;
    const caps = vol < 0 ? flip(capTris) : capTris;
    for (let i = 0; i < side.length; i += 3) {
      const [a, b, c] = [side[i]!, side[i + 1]!, side[i + 2]!];
      const nn = cross(sub(this.P(b), this.P(a)), sub(this.P(c), this.P(a))); // area weighted
      for (const k of [a, b, c]) {
        this.acc[3 * k]! += nn[0];
        this.acc[3 * k + 1]! += nn[1];
        this.acc[3 * k + 2]! += nn[2];
      }
    }
    this.indices.push(...side, ...caps);
    void base;
    void first;
  }
  loft(st: readonly Station[], fr: readonly Frame[], radial: number, startCap: number | null, endCap: number | null): void {
    this.rings(st.map((s, i) => ringPoints(s, fr[i]!, radial)), startCap, endCap);
  }
  mesh(scale = 1): MeshData {
    const normals: number[] = [];
    for (let i = 0; i < this.acc.length; i += 3) {
      const n = unit([this.acc[i]!, this.acc[i + 1]!, this.acc[i + 2]!]);
      normals.push(r4(n[0]), r4(n[1]), r4(n[2]));
    }
    return { positions: this.positions.map((x) => r4(x * scale)), normals, indices: [...this.indices] };
  }
}

function ringPoints(s: Station, f: Frame, radial: number): V3[] {
  const out: V3[] = [];
  for (let j = 0; j < radial; j++) {
    const q = (2 * Math.PI * j) / radial;
    const sn = Math.sin(q);
    out.push(add(s.c, add(mul(f.a, Math.cos(q) * s.ra), mul(f.b, sn * (sn >= 0 ? s.rt : s.rb)))));
  }
  return out;
}
// Frame along a path: a = hint x t (the width axis), b = t x a.
function pathFrames(pts: readonly V3[], hint: V3): Frame[] {
  return pts.map((_, i) => {
    const t = unit(sub(pts[Math.min(pts.length - 1, i + 1)]!, pts[Math.max(0, i - 1)]!));
    const a = unit(cross(hint, t));
    return { a, b: cross(t, a), t };
  });
}
const stationsOf = (rows: readonly number[][]): Station[] => rows.map((r) => ({ c: [r[0]!, r[1]!, r[2]!], ra: r[3]!, rt: r[4]!, rb: r[5]! }));

// ---- Torso (unit space) ----
// Position along the body s: 0 = the rump, 1 = the chest front; phi around the section: 0 = right side, pi/2 = the back, pi = left side, 3 pi / 2 = the belly.
const peak = (s: number, a: number, b: number): number => {
  const sp = a / (a + b);
  return (Math.pow(s, a) * Math.pow(1 - s, b)) / (Math.pow(sp, a) * Math.pow(1 - sp, b));
};
const spow = (v: number, e: number): number => Math.sign(v) * Math.pow(Math.abs(v), e);
function torsoRaw(s: number, phi: number): V3 {
  const w = peak(s, 0.85, 0.42); // widest forward of the middle, pointed at the rump, round at the chest
  const h = peak(s, 0.7, 0.45);
  const c = 0.3 * (1 - s); // the axis rises toward the rump: the belly sweeps up into the tail, the back stays level
  const [cs, sn] = [Math.cos(phi), Math.sin(phi)];
  return [w * spow(cs, 2 / 2.4), c + h * spow(sn, sn >= 0 ? 1 : 2 / 3.2), 2 * s - 1]; // rounder back, flatter belly
}
const TORSO_BOX = ((): { xMax: number; yMid: number; yHalf: number } => {
  let [xMax, yMin, yMax] = [0, Infinity, -Infinity];
  for (let i = 0; i <= 80; i++) {
    for (let j = 0; j < 72; j++) {
      const p = torsoRaw(i / 80, (2 * Math.PI * j) / 72);
      xMax = Math.max(xMax, Math.abs(p[0]));
      yMin = Math.min(yMin, p[1]);
      yMax = Math.max(yMax, p[1]);
    }
  }
  return { xMax, yMid: (yMin + yMax) / 2, yHalf: (yMax - yMin) / 2 };
})();
// Unit space: x, y in [-1, 1] over the torso, z = 2 s - 1 (rump -1, chest front +1).
export function torsoUnit(s: number, phi: number): V3 {
  const p = torsoRaw(s, phi);
  return [p[0] / TORSO_BOX.xMax, (p[1] - TORSO_BOX.yMid) / TORSO_BOX.yHalf, p[2]];
}
const TORSO_RINGS = 34;
const TORSO_RADIAL = 40;
let torsoCache: MeshData | null = null;
export function ravenTorsoUnit(): MeshData {
  if (torsoCache !== null) return torsoCache;
  const rings: V3[][] = [];
  for (let k = 0; k <= TORSO_RINGS; k++) {
    const s = 0.003 + 0.994 * (0.5 - 0.5 * Math.cos((Math.PI * k) / TORSO_RINGS)); // denser at both poles
    const ring: V3[] = [];
    for (let j = 0; j < TORSO_RADIAL; j++) ring.push(torsoUnit(s, (2 * Math.PI * j) / TORSO_RADIAL));
    rings.push(ring);
  }
  const m = new MeshBuilder();
  m.rings(rings, 0.2, 0.03); // the chest end is blunt (vertical tangent), the rump is pointed
  torsoCache = m.mesh(1);
  return torsoCache;
}

export interface RavenBody {
  Hc: number; // raven scale in world units
  half: V3; // torso half extents (x, y, z), the part 'body' scale
  centre: V3; // torso centre in the world, lift included
  lean: number; // posture lean about z (radians), the body's own rotation
  sag: number; // 0 fresh, 1 wilted: wing tips and the tail hang lower
}
const rotZ = (v: V3, a: number): V3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
const toWorld = (b: RavenBody, p: V3): V3 => add(rotZ(p, b.lean), b.centre);
const scaled = (b: RavenBody, u: V3): V3 => [u[0] * b.half[0], u[1] * b.half[1], u[2] * b.half[2]];
// A point on the torso surface in body-local scaled coordinates (before the lean), and its outward normal.
export function torsoSurface(b: RavenBody, s: number, phi: number): { p: V3; n: V3 } {
  const e = 1e-3;
  const P = (ss: number, pp: number): V3 => scaled(b, torsoUnit(ss, pp));
  const ds = sub(P(Math.min(0.999, s + e), phi), P(Math.max(0.001, s - e), phi));
  const dp = sub(P(s, phi + e), P(s, phi - e));
  return { p: P(s, phi), n: unit(cross(dp, ds)) };
}
// The neck base: on the upper chest, sunk below the surface so the neck grows out of the chest.
export const RAVEN_NECK_S = 0.72;
export const RAVEN_NECK_SINK = 0.04; // H
export function ravenPivot(b: RavenBody): V3 {
  const { p, n } = torsoSurface(b, RAVEN_NECK_S, Math.PI / 2);
  return toWorld(b, sub(p, mul(n, RAVEN_NECK_SINK * b.Hc)));
}

// ---- Head frame: head, upper beak and lower mandible ----
export function ravenHeadStations(): Station[] {
  return stationsOf(catmull(RAVEN_HEAD_KNOTS, RAVEN_HEAD_PER_SEG));
}
export interface RavenHead { head: MeshData; upper: MeshData; lower: MeshData }
export function ravenHead(Hc: number): RavenHead {
  const st = ravenHeadStations();
  const fr = pathFrames(st.map((s) => s.c), [0, 1, 0]);
  const cut = RAVEN_BEAK_ROOT * RAVEN_HEAD_PER_SEG; // the shared ring
  const mh = new MeshBuilder();
  mh.loft(st.slice(0, cut + 1), fr.slice(0, cut + 1), RAVEN_HEAD_RADIAL, 0.2, null);
  const mu = new MeshBuilder();
  mu.loft(st.slice(cut), fr.slice(cut), RAVEN_HEAD_RADIAL, null, 0.9);
  // lower mandible: its top rises into the underside of the upper beak
  const up = st.slice(cut);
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
  const lo = catmull(RAVEN_LOWER_KNOTS, 6).map(([z, ra, rt, rb]): Station => ({ c: [0, underside(z!) + RAVEN_LOWER_OVERLAP * rt! - rt!, z!], ra: ra!, rt: rt!, rb: rb! }));
  const ml = new MeshBuilder();
  ml.loft(lo, pathFrames(lo.map((s) => s.c), [0, 1, 0]), 18, 0.5, 0.9);
  return { head: mh.mesh(Hc), upper: mu.mesh(Hc), lower: ml.mesh(Hc) };
}
// A point and its outward normal on the head surface at path height z (head frame, H), at the angle q above the width axis (+x side).
export function ravenHeadSurface(z: number, q: number): { p: V3; n: V3 } {
  const st = ravenHeadStations();
  const fr = pathFrames(st.map((s) => s.c), [0, 1, 0]);
  let k = 0;
  for (let i = 0; i < st.length; i++) if (Math.abs(st[i]!.c[2] - z) < Math.abs(st[k]!.c[2] - z)) k = i;
  const [s, f] = [st[k]!, fr[k]!];
  const [c, sn] = [Math.cos(q), Math.sin(q)];
  const r = sn >= 0 ? s.rt : s.rb;
  const p = add(s.c, add(mul(f.a, c * s.ra), mul(f.b, sn * r)));
  return { p, n: unit(add(mul(f.a, c / s.ra), mul(f.b, sn / r))) };
}

// ---- World frame: tail, wings, bib ----
const plateau = (v: number): number => Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(v), 3))); // a rounded cross-section: the edge of a shell falls away softly, no plate rim
const TAIL_PITCH = 10 * DEG;
const TAIL_SAG = 6 * DEG;
export const RAVEN_TAIL_ROOT_S = 0.12;
export const RAVEN_TAIL_PLATES = [-2, -1, 0, 1, 2] as const;
const TAIL_LENGTH = 0.74; // H, the centre plate from the root
const TAIL_LENGTH_SHARE = [0.84, 0.93, 1, 0.93, 0.84];
const TAIL_FAN = 0.085; // rad between neighbouring plates
const TAIL_THICK = 0.012; // H, half thickness of a plate
const TAIL_HALF_WIDTH: readonly (readonly number[])[] = [[0, 0.06], [0.35, 0.088], [0.7, 0.08], [0.92, 0.062], [1, 0.04]]; // u, half width (H)
const interp = (tab: readonly (readonly number[])[], u: number): number => {
  for (let i = 0; i < tab.length - 1; i++) {
    if (u <= tab[i + 1]![0]!) return tab[i]![1]! + ((tab[i + 1]![1]! - tab[i]![1]!) * (u - tab[i]![0]!)) / (tab[i + 1]![0]! - tab[i]![0]!);
  }
  return tab[tab.length - 1]![1]!;
};
interface TailFrame { root: V3; dir: V3 } // body-local scaled
function tailFrame(b: RavenBody): TailFrame {
  const [top, bottom] = [torsoSurface(b, RAVEN_TAIL_ROOT_S, Math.PI / 2).p, torsoSurface(b, RAVEN_TAIL_ROOT_S, (3 * Math.PI) / 2).p];
  const pitch = TAIL_PITCH + b.sag * TAIL_SAG;
  return { root: mul(add(top, bottom), 0.5), dir: [0, -Math.sin(pitch), -Math.cos(pitch)] };
}
// The centre line of tail plate i (i = -2 .. 2), body-local scaled coordinates.
function platePoint(b: RavenBody, tf: TailFrame, i: number, dist: number): V3 {
  const th = i * TAIL_FAN;
  const pitch = TAIL_PITCH + b.sag * TAIL_SAG;
  const d: V3 = [Math.sin(th) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(th) * Math.cos(pitch)];
  const layer = 0.0035 * (2 - Math.abs(i)) * b.Hc; // the centre plate lies highest
  return add(add(tf.root, [i * 0.02 * b.Hc, layer, 0]), mul(d, dist));
}
export function ravenTail(b: RavenBody): MeshData[] {
  const tf = tailFrame(b);
  return RAVEN_TAIL_PLATES.map((i, k) => {
    const L = TAIL_LENGTH * TAIL_LENGTH_SHARE[k]! * b.Hc;
    const us = [0, 0.18, 0.4, 0.62, 0.82, 1];
    const pts = us.map((u) => platePoint(b, tf, i, -0.05 * b.Hc + u * (L + 0.05 * b.Hc)));
    const st: Station[] = us.map((u, n) => {
      const hw = interp(TAIL_HALF_WIDTH, u) * b.Hc;
      return { c: toWorld(b, pts[n]!), ra: hw, rt: TAIL_THICK * b.Hc, rb: TAIL_THICK * b.Hc };
    });
    const wp = st.map((s) => s.c);
    const m = new MeshBuilder();
    m.loft(st, pathFrames(wp, rotZ([0, 1, 0], b.lean)), 14, null, 0.2); // the plates lean with the body
    return m.mesh(1);
  });
}

// A shell on the torso: columns of (s, phi centre, half angle, thickness in H). Each column is a ring around a thin lens that follows the
// surface: the lower face a hair inside the torso, the upper face plateau-shaped (flat top, rounded edge), so the edge of the patch is soft.
interface Col { s: number; phi: number; dphi: number; t: number }
const SHELL_ACROSS = 9;
const SHELL_IN = 0.005; // H, how far the lower face sinks into the torso
function shellColumn(b: RavenBody, c: Col, side: number): V3[] {
  const top: V3[] = [];
  const bot: V3[] = [];
  for (let k = 0; k <= SHELL_ACROSS; k++) {
    const v = (2 * k) / SHELL_ACROSS - 1;
    const ph = side > 0 ? c.phi + v * c.dphi : Math.PI - (c.phi + v * c.dphi);
    const { p, n } = torsoSurface(b, c.s, ph);
    top.push(toWorld(b, add(p, mul(n, (-SHELL_IN + (c.t + SHELL_IN) * plateau(v)) * b.Hc))));
    bot.push(toWorld(b, add(p, mul(n, -(SHELL_IN + 0.0015) * b.Hc))));
  }
  return [...top, ...bot.reverse()];
}
// A column lying on the tail (free of the torso): a flat ribbon at tail-plate height, centre c, half width w, thickness t, local x-axis across.
function tailColumn(b: RavenBody, c: V3, w: number, t: number, side: number): V3[] {
  void side;
  const top: V3[] = [];
  const bot: V3[] = [];
  for (let k = 0; k <= SHELL_ACROSS; k++) {
    const v = (2 * k) / SHELL_ACROSS - 1;
    top.push(toWorld(b, [c[0] + v * w, c[1] + (-SHELL_IN + (t + SHELL_IN) * plateau(v)) * b.Hc, c[2]]));
    bot.push(toWorld(b, [c[0] + v * w, c[1] - SHELL_IN * b.Hc, c[2]]));
  }
  return [...top, ...bot.reverse()];
}
const colsOf = (rows: readonly (readonly number[])[], perSeg: number): Col[] =>
  catmull(rows, perSeg).map((r) => ({ s: r[0]!, phi: r[1]! * DEG, dphi: r[2]! * DEG, t: r[3]! }));

// Wing tiers: s, phi centre (deg), half angle (deg), thickness (H). Coverts lie highest on the back and shoulder, secondaries below them,
// primaries lowest and longest; each is pointed behind, and the primaries run on over the rump onto the tail.
export const RAVEN_WING_COVERTS: readonly (readonly number[])[] = [[0.88, 66, 8, 0.006], [0.78, 64, 15, 0.012], [0.64, 62, 20, 0.017], [0.48, 60, 17, 0.016], [0.34, 58, 9, 0.01], [0.26, 57, 2, 0.004]];
export const RAVEN_WING_SECONDARIES: readonly (readonly number[])[] = [[0.84, 44, 8, 0.005], [0.74, 40, 14, 0.01], [0.56, 36, 19, 0.014], [0.36, 33, 16, 0.013], [0.2, 32, 9, 0.009], [0.1, 32, 2, 0.004]];
export const RAVEN_WING_PRIMARIES: readonly (readonly number[])[] = [[0.8, 24, 7, 0.005], [0.68, 21, 12, 0.009], [0.48, 19, 15, 0.011], [0.28, 20, 12, 0.01], [0.12, 24, 7, 0.008]];
// Where the primaries leave the body: distance along the centre tail plate (H), lateral offset (H), half width (H), thickness (H).
export const RAVEN_WING_TAIL_RUN: readonly (readonly number[])[] = [[0.03, 0.05, 0.05, 0.01], [0.12, 0.06, 0.04, 0.009], [0.23, 0.055, 0.022, 0.006]];
export interface RavenWings { coverts: MeshData; secondaries: MeshData; primaries: MeshData }
export function ravenWing(b: RavenBody, side: number): RavenWings {
  const shell = (rows: readonly (readonly number[])[], tail = false): MeshData => {
    const cols = colsOf(rows, 5);
    const rings = cols.map((c) => shellColumn(b, c, side));
    if (tail) {
      const tf = tailFrame(b);
      const centreOf = (d: number): V3 => platePoint(b, tf, 0, d * b.Hc);
      for (const [d, lat, w, t] of RAVEN_WING_TAIL_RUN) {
        const c = centreOf(d!);
        rings.push(tailColumn(b, [side * lat! * b.Hc, c[1] + 0.012 * b.Hc, c[2]], w! * b.Hc, t!, side));
      }
    }
    const m = new MeshBuilder();
    m.rings(rings, 0.9, tail ? 0.3 : 0.9);
    return m.mesh(1);
  };
  return { coverts: shell(RAVEN_WING_COVERTS), secondaries: shell(RAVEN_WING_SECONDARIES), primaries: shell(RAVEN_WING_PRIMARIES, true) };
}

// Bib: a partial shell over the upper chest and shoulders from the neck. Half angle about the back line. Its rounded edge is the only transition to the
// weather-coloured breast: no fringe, no painted band.
export const RAVEN_BIB: readonly (readonly number[])[] = [[0.58, 90, 24, 0.008], [0.66, 90, 38, 0.012], [0.78, 90, 52, 0.014], [0.9, 90, 62, 0.014], [0.975, 90, 62, 0.01], [0.994, 90, 40, 0.004]];
export function ravenBib(b: RavenBody): MeshData {
  const m = new MeshBuilder();
  m.rings(catmull(RAVEN_BIB, 4).map((r) => shellColumn(b, { s: r[0]!, phi: r[1]! * DEG, dphi: r[2]! * DEG, t: r[3]! }, 1)), 0.15, 0.1);
  return m.mesh(1);
}

// ---- Legs ----
export const RAVEN_LEG = { x: 0.3, s: 0.58, radiusTop: 0.032, radiusAnkle: 0.025, ankle: 0.04, thigh: 0.052 } as const; // x: share of the half width; s: along the torso; radii and heights in H
export const RAVEN_TOES: readonly { yaw: number; length: number }[] = [
  { yaw: -0.62, length: 0.11 },
  { yaw: 0, length: 0.135 },
  { yaw: 0.62, length: 0.11 },
  { yaw: Math.PI, length: 0.07 },
];
export const RAVEN_TOE_RADIUS = { root: 0.021, tip: 0.014 } as const;
// The point on the underside of the torso at section s whose x is the given share of the half width (body-local scaled coordinates).
function underside(b: RavenBody, s: number, xShare: number): V3 {
  let best = torsoSurface(b, s, 3 * Math.PI / 2).p;
  for (let d = 200; d <= 340; d++) {
    const p = torsoSurface(b, s, d * DEG).p;
    if (Math.abs(p[0] / b.half[0] - xShare) < Math.abs(best[0] / b.half[0] - xShare)) best = p;
  }
  return best;
}
export function ravenLeg(b: RavenBody, side: number): { leg: MeshData; thigh: MeshData; foot: MeshData } {
  const L = RAVEN_LEG;
  const u = underside(b, L.s, side * L.x);
  const hip = toWorld(b, [u[0], u[1] + 0.075 * b.Hc, u[2]]);
  const [x, z] = [hip[0], hip[2]];
  const ankle = L.ankle * b.Hc;
  const pts: V3[] = [[x, hip[1], z], [x, (hip[1] + ankle) / 2, z], [x, ankle, z]];
  const r = [L.radiusTop, (L.radiusTop + L.radiusAnkle) / 2, L.radiusAnkle].map((q) => q * b.Hc);
  const m = new MeshBuilder();
  m.loft(pts.map((c, i) => ({ c, ra: r[i]!, rt: r[i]!, rb: r[i]! })), pathFrames(pts, [0, 0, 1]), 12, null, 0.7);
  // thigh: a feathered bulge around the top of the leg, half sunk into the belly
  const tp: V3[] = [-0.075, -0.04, 0, 0.04, 0.075].map((dy) => [x, hip[1] + dy * b.Hc, z] as V3);
  const tr = [0.02, 0.038, 0.046, 0.036, 0.016].map((q) => q * b.Hc);
  const th = new MeshBuilder();
  th.loft(tp.map((c, i) => ({ c, ra: tr[i]!, rt: tr[i]! * 1.15, rb: tr[i]! * 1.15 })), pathFrames(tp, [0, 0, 1]), 14, 0.3, 0.3);
  const f = new MeshBuilder();
  for (const toe of RAVEN_TOES) {
    const dir: V3 = [Math.sin(toe.yaw) * side, 0, Math.cos(toe.yaw)]; // the fan opens outward on both feet
    const steps = 5;
    const tpts: V3[] = [];
    const ts: Station[] = [];
    for (let i = 0; i <= steps; i++) {
      const q = i / steps;
      const rad = (RAVEN_TOE_RADIUS.root + (RAVEN_TOE_RADIUS.tip - RAVEN_TOE_RADIUS.root) * q) * b.Hc;
      const p: V3 = [x + dir[0] * toe.length * b.Hc * q, rad, z + dir[2] * toe.length * b.Hc * q]; // lies on the ground: the lowest point is y = 0
      tpts.push(p);
      ts.push({ c: p, ra: rad, rt: rad, rb: rad });
    }
    f.loft(ts, pathFrames(tpts, [0, 1, 0]), 10, 0.8, 0.8);
  }
  return { leg: m.mesh(1), thigh: th.mesh(1), foot: f.mesh(1) };
}

// ---- Measurements used by the tests and the review tooling ----
// Signed distance of a world point from the torso surface (outside positive), in world units: the nearest of a dense patch of surface samples around the
// point's own section, signed by that sample's outward normal. Only meaningful along the torso (not past the rump).
export function torsoGap(b: RavenBody, world: V3): number {
  const l = rotZ(sub(world, b.centre), -b.lean);
  const s0 = (l[2] / b.half[2] + 1) / 2;
  let best = Infinity;
  let signed = 0;
  for (let ds = -4; ds <= 4; ds++) {
    const s = Math.min(0.998, Math.max(0.002, s0 + ds * 0.006));
    for (let j = 0; j < 120; j++) {
      const phi = (2 * Math.PI * j) / 120;
      const p = scaled(b, torsoUnit(s, phi));
      const d = len(sub(l, p));
      if (d < best) {
        best = d;
        signed = dot(sub(l, p), torsoSurface(b, s, phi).n);
      }
    }
  }
  return signed >= 0 ? best : -best;
}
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
