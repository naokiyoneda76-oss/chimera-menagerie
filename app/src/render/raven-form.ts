// Raven (Corvus) silhouette geometry, raven-local and pure (no three.js, no DOM, no scene3d import).
// Everything comes out as plain triangle meshes (MeshData), so the scene description stays JSON and the renderer needs nothing beyond its generic
// 'mesh' part. Sizes are in H (the raven scale: body width = 0.56 H) unless a name says world.
//
// R2 structure: an upright, rounded, compact raven.
//  - torso: ONE egg-shaped loft in unit space whose long axis is vertical (tilted forward by RAVEN_PITCH), used as the part 'body' with the egg's own
//    contract (scale = half extents, centre, rotation), so breathing, wilt scale, the contact shadow and the framing keep working. The belly is under
//    the neck, the breast is rounded, the weather colour shows as the broad lower breast and flanks.
//  - head: a full rounded head on a short thick neck, one swept loft; a broad hooked bill with the tip turned down, a short lower mandible.
//  - hood (R4): the head, the neck and the feathers over the shoulders and the upper chest are ONE mesh, so there is no seam between the cheek and
//    the neck or between the neck and the chest; its only edge lies on the breast as a few short rounded feather tips.
//  - wings: three broad layers, built as shells ON the torso surface; the top layer carries the shoulder volume and every layer thins downward.
//  - tail: five short plates recessed behind the lower body, hanging steeply.
//  - legs: short, thick, with rounded solid toes lying on the ground.
export type V3 = [number, number, number];

// A ready triangle mesh: positions and normals (x y z per vertex) and triangle indices. Plain JSON, so the scene description stays JSON.
export interface MeshData {
  positions: number[];
  normals: number[];
  indices: number[];
  // Raven hood only (R6): per vertex, how far it follows the head group's tap lift (1 = with the head, like the eyes and the bill; 0 = stays with the
  // body and the wings). The renderer turns each vertex back by headLift x (1 - follow) about the neck pivot's x axis (ravenFollowPose).
  follow?: number[];
}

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
export const RAVEN_BODY_HEIGHT_RATIO = 1.5; // torso half height / the shared posture half height: tall, an upright egg
export const RAVEN_BODY_DEPTH_RATIO = 0.92; // torso half depth (front to back) / half width: nearly round in section
export const RAVEN_PITCH = 14 * DEG; // the torso axis leans forward by this much: the breast is forward, the tail low and behind
export const RAVEN_LIFT = 0.085; // H: the belly is lifted this much so the short legs show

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
// Position along the body s: 0 = the bottom, 1 = the shoulders; phi around the section: 0 = the right flank, pi/2 = the breast (front, +z),
// pi = the left flank, 3 pi / 2 = the back.
const peak = (s: number, a: number, b: number): number => {
  const sp = a / (a + b);
  return (Math.pow(s, a) * Math.pow(1 - s, b)) / (Math.pow(sp, a) * Math.pow(1 - sp, b));
};
function torsoRaw(s: number, phi: number): V3 {
  const w = peak(s, 0.62, 0.62) * (1 + 0.05 * Math.sin(Math.PI * s)); // an egg: full in the lower middle, round at the bottom, shouldered at the top
  const [cs, sn] = [Math.cos(phi), Math.sin(phi)];
  // the breast bulges forward (front radius 1.0) and the back is flatter (0.86): a rounded compact breast
  return [w * cs, 2 * s - 1, w * sn * (sn >= 0 ? 1 : 0.86)];
}
const TORSO_BOX = ((): { xMax: number; zMax: number; zMin: number } => {
  let [xMax, zMax, zMin] = [0, 0, 0];
  for (let i = 0; i <= 80; i++) {
    for (let j = 0; j < 72; j++) {
      const p = torsoRaw(i / 80, (2 * Math.PI * j) / 72);
      xMax = Math.max(xMax, Math.abs(p[0]));
      zMax = Math.max(zMax, p[2]);
      zMin = Math.min(zMin, p[2]);
    }
  }
  return { xMax, zMax, zMin };
})();
// Unit space: x in [-1, 1], y in [-1, 1] (the long axis), z in [-1, 1] after centring the front-to-back range.
const Z_MID = (TORSO_BOX.zMax + TORSO_BOX.zMin) / 2;
const Z_HALF = (TORSO_BOX.zMax - TORSO_BOX.zMin) / 2;
export function torsoUnit(s: number, phi: number): V3 {
  const p = torsoRaw(s, phi);
  return [p[0] / TORSO_BOX.xMax, p[1], (p[2] - Z_MID) / Z_HALF];
}
const TORSO_RINGS = 36;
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
  m.rings(rings, 0.04, 0.04); // round at both ends
  torsoCache = m.mesh(1);
  return torsoCache;
}

export interface RavenBody {
  Hc: number; // raven scale in world units
  half: V3; // torso half extents (x width, y long axis, z depth), the part 'body' scale
  centre: V3; // torso centre in the world, lift included
  lean: number; // posture lean about z (radians), the body's own rotation
  pitch: number; // forward pitch about x (radians): RAVEN_PITCH
  sag: number; // 0 fresh, 1 wilted: the tail hangs lower
}
// Body-local scaled -> world: the same Euler order as the part (XYZ: z first, then x), then the centre.
const rotZ = (v: V3, a: number): V3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
const rotX = (v: V3, a: number): V3 => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
export const bodyRot = (b: RavenBody, v: V3): V3 => rotX(rotZ(v, b.lean), b.pitch);
export const bodyUnrot = (b: RavenBody, v: V3): V3 => rotZ(rotX(v, -b.pitch), -b.lean);
const toWorld = (b: RavenBody, p: V3): V3 => add(bodyRot(b, p), b.centre);
const scaled = (b: RavenBody, u: V3): V3 => [u[0] * b.half[0], u[1] * b.half[1], u[2] * b.half[2]];
// A point on the torso surface in body-local scaled coordinates (before the rotation), and its outward normal.
export function torsoSurface(b: RavenBody, s: number, phi: number): { p: V3; n: V3 } {
  const e = 1e-3;
  const P = (ss: number, pp: number): V3 => scaled(b, torsoUnit(ss, pp));
  const ds = sub(P(Math.min(0.999, s + e), phi), P(Math.max(0.001, s - e), phi));
  const dp = sub(P(s, phi + e), P(s, phi - e));
  const p = P(s, phi);
  let n = unit(cross(ds, dp));
  if (dot(n, [p[0], 0, p[2]]) < 0) n = mul(n, -1); // outward from the long axis
  return { p, n };
}
// The height of the torso centre that rests the lowest point of the (rotated) torso at the given height.
export function ravenCentreY(b: RavenBody, lowest: number): number {
  let minY = Infinity;
  for (let i = 0; i <= 60; i++) for (let j = 0; j < 72; j++) minY = Math.min(minY, bodyRot(b, scaled(b, torsoUnit(i / 60, (2 * Math.PI * j) / 72)))[1]);
  return lowest - minY;
}
// The neck base: on the top of the torso, a little below the shoulder line so the head sits on the shoulders.
export const RAVEN_NECK_S = 0.93;
export function ravenPivot(b: RavenBody): V3 {
  return toWorld(b, scaled(b, [0, 2 * RAVEN_NECK_S - 1, 0]));
}

// ---- Head frame (origin at the neck pivot, +y up, +z forward): head, bill ----
// Knots: x, y, z, half width, half height above (here: front), half height below (back). A full rounded head on a short thick neck.
export const RAVEN_HEAD_KNOTS: readonly (readonly number[])[] = [
  [0, -0.07, 0.0, 0.118, 0.118, 0.118], // buried in the shoulders
  [0, 0.0, 0.01, 0.1, 0.1, 0.1], // the short neck
  [0, 0.06, 0.02, 0.108, 0.11, 0.104],
  [0, 0.12, 0.03, 0.14, 0.145, 0.13], // jaw and cheek
  [0, 0.2, 0.035, 0.15, 0.155, 0.14], // the head at its fullest
  [0, 0.268, 0.032, 0.137, 0.152, 0.128], // the forehead is fuller in front (the centre line stays put; only the front radius grows), so it
  [0, 0.305, 0.032, 0.112, 0.13, 0.104], //   slopes down to the bill instead of falling straight
  [0, 0.327, 0.032, 0.078, 0.09, 0.074],
  [0, 0.34, 0.032, 0.036, 0.042, 0.034], // the crown: a little lower than R4 (0.352), so the head is less of a round ball
];
export const RAVEN_HEAD_PER_SEG = 6;
export const RAVEN_HEAD_WIDTH = 0.3; // full head width at its fullest (2 x 0.15)
// The bill path: x, y, z, half width, half height above, half height below. Medium length, broad at the base, curved, the tip hooked down.
export const RAVEN_BILL_KNOTS: readonly (readonly number[])[] = [
  [0, 0.2, 0.11, 0.05, 0.082, 0.052], // inside the face; its top rises to meet the forehead, narrower than tall (a wedge from the front)
  [0, 0.205, 0.19, 0.045, 0.063, 0.044],
  [0, 0.201, 0.26, 0.034, 0.046, 0.032],
  [0, 0.192, 0.32, 0.022, 0.031, 0.021],
  [0, 0.18, 0.37, 0.011, 0.016, 0.011],
  [0, 0.168, 0.398, 0.0045, 0.006, 0.0045], // a long tapering corvid bill: a shallow hook at the point, no curl
];
export const RAVEN_BILL_PER_SEG = 7;
// Lower mandible: z, y of its centre line, half width, half height above, half height below. Short, tucked under the bill.
export const RAVEN_LOWER_KNOTS: readonly (readonly number[])[] = [
  [0.15, 0.172, 0.044, 0.016, 0.02],
  [0.23, 0.172, 0.036, 0.013, 0.017],
  [0.3, 0.17, 0.024, 0.009, 0.012],
  [0.356, 0.166, 0.0045, 0.005, 0.0045],
];
export function ravenHeadStations(): Station[] {
  return stationsOf(catmull(RAVEN_HEAD_KNOTS, RAVEN_HEAD_PER_SEG));
}
export function ravenBillStations(): Station[] {
  return stationsOf(catmull(RAVEN_BILL_KNOTS, RAVEN_BILL_PER_SEG));
}
// The bill (the head itself is part of the hood, ravenHood).
export interface RavenHead { upper: MeshData; lower: MeshData }
export function ravenHead(Hc: number): RavenHead {
  const bs = ravenBillStations();
  const mu = new MeshBuilder();
  mu.loft(bs, pathFrames(bs.map((s) => s.c), [0, 1, 0]), 20, 0.4, 0.7);
  const lo = catmull(RAVEN_LOWER_KNOTS, 6).map(([z, y, ra, rt, rb]): Station => ({ c: [0, y!, z!], ra: ra!, rt: rt!, rb: rb! }));
  const ml = new MeshBuilder();
  ml.loft(lo, pathFrames(lo.map((s) => s.c), [0, 1, 0]), 16, 0.4, 0.7);
  return { upper: mu.mesh(Hc), lower: ml.mesh(Hc) };
}
// A point and its outward normal on the head surface at height y (head frame, H), at the angle q from the width axis (+x side): q = 90 degrees is the front.
export function ravenHeadSurface(y: number, q: number): { p: V3; n: V3 } {
  const st = ravenHeadStations();
  const fr = pathFrames(st.map((s) => s.c), [0, 0, 1]);
  let k = 0;
  for (let i = 0; i < st.length; i++) if (Math.abs(st[i]!.c[1] - y) < Math.abs(st[k]!.c[1] - y)) k = i;
  const [s, f] = [st[k]!, fr[k]!];
  const [c, sn] = [Math.cos(q), Math.sin(q)];
  const r = sn >= 0 ? s.rt : s.rb;
  const p = add(s.c, add(mul(f.a, c * s.ra), mul(f.b, sn * r)));
  const n = unit(add(mul(f.a, c / s.ra), mul(f.b, sn / r)));
  // the frame's width axis may point either way: return the +x side
  return p[0] >= 0 ? { p, n } : { p: [-p[0], p[1], p[2]], n: [-n[0], n[1], n[2]] };
}

// ---- Shells on the torso: mantle layers and wings ----
const plateau = (v: number): number => Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(v), 3))); // a rounded cross-section: the edge of a shell falls away softly
// A shell on the torso: columns of (s, phi centre, half angle, thickness in H). Each column is a ring around a thin lens that follows the surface:
// the lower face a hair inside the torso, the upper face rounded.
interface Col { s: number; phi: number; dphi: number; t: number }
const SHELL_ACROSS = 11;
const SHELL_IN = 0.005; // H, how far the lower face sinks into the torso
function shellColumn(b: RavenBody, c: Col, side: number, across = SHELL_ACROSS): V3[] {
  const top: V3[] = [];
  const bot: V3[] = [];
  for (let k = 0; k <= across; k++) {
    const v = (2 * k) / across - 1;
    const ph = side > 0 ? c.phi + v * c.dphi : Math.PI - (c.phi + v * c.dphi);
    const { p, n } = torsoSurface(b, c.s, ph);
    top.push(toWorld(b, add(p, mul(n, (-SHELL_IN + (c.t + SHELL_IN) * plateau(v)) * b.Hc))));
    bot.push(toWorld(b, add(p, mul(n, -(SHELL_IN + 0.0015) * b.Hc))));
  }
  return [...top, ...bot.reverse()];
}
const colsOf = (rows: readonly (readonly number[])[], perSeg: number): Col[] =>
  catmull(rows, perSeg).map((r) => ({ s: r[0]!, phi: r[1]! * DEG, dphi: r[2]! * DEG, t: r[3]! }));

// Hood (R4): the head, the neck and the feathers over the shoulders and the upper chest as ONE closed mesh in the head group, so there is no
// intersection line between the cheek and the neck or between the neck and the chest. From the bottom up its rings are:
//  - on the torso: from the lower edge (sunk RAVEN_HOOD.sink under the torso surface) up the torso, rising slowly to RAVEN_HOOD.t above it; the
//    edge carries a few short rounded feather tips on the breast instead of a closed line;
//  - a blend from the torso rings into the head rings (both followed up together, so the surface turns smoothly from the shoulder into the cheek);
//  - the head's own rings, from the jaw to the crown (the same stations the eyes and the bill are placed on).
// The torso-side rings are placed for the head's resting tilt (0 fresh, the droop when wilted) and turned back into the head frame, so at rest they
// lie on the torso; the sink covers the short tap lift (6 degrees), which moves the front edge outward by up to about 0.02 H.
export const RAVEN_HOOD = {
  front: 0.8, back: 0.27, // edge height (torso s) at the breast and on the back
  sink: 0.028, edgeRise: 0.045, t0: 0.006, // the edge: sunk this far (H), rising within edgeRise (s) of the actual edge to t0 (H)
  t: 0.014, rise: 0.2, // then a slow rise to t (H) over rise (s), measured from the smooth base line, so every column follows the same profile
  tips: 5, tipSpan: 160, tipDepth: 0.07, // feather tips: count, the angular span they cover on the breast (deg), their length (in s)
  blendFrom: 0.8, sEnd: 0.94, yFrom: 0.02, yJoin: 0.14, // the torso rings run up to sEnd (clear of the pole); the head rings are followed from yFrom to yJoin
  rings: [18, 12], radial: 80,
} as const;
// The smooth base line of the edge at angle phi (0 = the right flank, pi/2 = the breast, 3 pi / 2 = the back): lowest on the back, highest at the breast.
export const hoodBase = (phi: number): number => (RAVEN_HOOD.front + RAVEN_HOOD.back) / 2 + ((RAVEN_HOOD.front - RAVEN_HOOD.back) / 2) * Math.sin(phi);
// The actual edge: the base line with a row of rounded tips on the breast (each a half circle, so the tips are round and the notches between them short).
export function hoodEdge(phi: number): number {
  const R = RAVEN_HOOD;
  const base = hoodBase(phi);
  const d = ((phi - Math.PI / 2 + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; // angle from the breast, -pi..pi
  const span = (R.tipSpan * Math.PI) / 180;
  if (Math.abs(d) >= span / 2) return base;
  const w = span / R.tips;
  const u = ((d + span / 2) % w) / w * 2 - 1; // -1..1 inside one tip
  const fade = Math.cos((d / span) * Math.PI) ** 0.5; // the outer tips are shorter
  return base - R.tipDepth * fade * Math.sqrt(Math.max(0, 1 - u * u));
}
const smooth = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
// Offset above the torso surface (H) at height s and angle phi: a short rise from the actual edge (sunk) to t0 that draws the feather tips, plus a
// slow rise to t that is measured from the smooth base line, so the thickness varies the same way in every column (no vertical ridges above the tips).
export function hoodOffset(s: number, phi: number): number {
  const R = RAVEN_HOOD;
  const edge = -R.sink + (R.t0 + R.sink) * smooth(0, R.edgeRise, s - hoodEdge(phi));
  return edge + (R.t - R.t0) * smooth(hoodBase(phi) - R.tipDepth, hoodBase(phi) + R.rise, s);
}
const HOOD_PHIS = Array.from({ length: RAVEN_HOOD.radial }, (_, j) => (2 * Math.PI * j) / RAVEN_HOOD.radial);
// A point of the head surface at height y (head frame, H) at the torso angle phi: the head ring's angle q = pi - phi puts x = cos(phi), z = sin(phi).
function headRingPoint(st: readonly Station[], fr: readonly Frame[], y: number, phi: number): V3 {
  let k = 0;
  while (k < st.length - 2 && st[k + 1]!.c[1] < y) k++;
  const [s0, s1] = [st[k]!, st[k + 1]!];
  const f = Math.min(1, Math.max(0, (y - s0.c[1]) / (s1.c[1] - s0.c[1] || 1)));
  const at = (q: Station, frm: Frame): V3 => {
    const ang = Math.PI - phi;
    const sn = Math.sin(ang);
    return add(q.c, add(mul(frm.a, Math.cos(ang) * q.ra), mul(frm.b, sn * (sn >= 0 ? q.rt : q.rb))));
  };
  return add(mul(at(s0, fr[k]!), 1 - f), mul(at(s1, fr[k + 1]!), f));
}
// R6: the follow weight along the blend rings (v = 0 where they leave the torso, 1 where they join the head). Zero over the first part, so the rings
// that still lie on the shoulders stay put, then a smooth rise to 1.
export const RAVEN_HOOD_FOLLOW = { from: 0.2, to: 1 } as const;
export const hoodFollow = (v: number): number => smooth(RAVEN_HOOD_FOLLOW.from, RAVEN_HOOD_FOLLOW.to, v);
// R6: the hood's pose during a tap lift, written into out (positions and normals, x y z per vertex): each vertex turns back about the head group's x
// axis by lift x (1 - follow), which undoes that share of the head group's own rotation (rotations about one axis add): the vertex ends up turned by
// the resting tilt minus lift x follow. lift = 0 gives the rest pose exactly.
export function ravenFollowPose(rest: ArrayLike<number>, restNormals: ArrayLike<number>, follow: ArrayLike<number>, lift: number, out: { [i: number]: number }, outNormals: { [i: number]: number }): void {
  for (let i = 0, n = follow.length; i < n; i++) {
    const a = lift * (1 - follow[i]!);
    const q = 3 * i;
    if (a === 0) {
      out[q] = rest[q]!; out[q + 1] = rest[q + 1]!; out[q + 2] = rest[q + 2]!;
      outNormals[q] = restNormals[q]!; outNormals[q + 1] = restNormals[q + 1]!; outNormals[q + 2] = restNormals[q + 2]!;
      continue;
    }
    const [c, sn] = [Math.cos(a), Math.sin(a)];
    out[q] = rest[q]!;
    out[q + 1] = rest[q + 1]! * c - rest[q + 2]! * sn;
    out[q + 2] = rest[q + 1]! * sn + rest[q + 2]! * c;
    outNormals[q] = restNormals[q]!;
    outNormals[q + 1] = restNormals[q + 1]! * c - restNormals[q + 2]! * sn;
    outNormals[q + 2] = restNormals[q + 1]! * sn + restNormals[q + 2]! * c;
  }
}
// The hood in the head frame (world units relative to the neck pivot, before the head group's tilt).
export function ravenHood(b: RavenBody, tilt = 0): MeshData {
  const R = RAVEN_HOOD;
  const pivot = ravenPivot(b);
  const st = ravenHeadStations();
  const fr = pathFrames(st.map((q) => q.c), [0, 0, 1]);
  const onTorso = (s: number, phi: number): V3 => {
    const { p, n } = torsoSurface(b, s, phi);
    return rotX(sub(toWorld(b, add(p, mul(n, hoodOffset(s, phi) * b.Hc))), pivot), -tilt); // world units, head frame
  };
  const head = (y: number, phi: number): V3 => mul(headRingPoint(st, fr, y, phi), b.Hc);
  const edges = HOOD_PHIS.map(hoodEdge);
  const rings: V3[][] = [];
  const [K1, K2] = R.rings;
  // the torso part, from the edge up to blendFrom
  for (let k = 0; k <= K1; k++) {
    const u = k / K1;
    // denser near the edge, where the feather tips are drawn
    const w = u * u * (3 - 2 * u) * 0.5 + u * 0.5;
    rings.push(HOOD_PHIS.map((phi, j) => onTorso(edges[j]! + (R.blendFrom - edges[j]!) * w, phi)));
  }
  // the blend: the torso followed on up to sEnd while the head is followed from yFrom to yJoin; the weight moves from the torso to the head
  for (let k = 1; k <= K2; k++) {
    const v = k / K2;
    const e = smooth(0, 1, v);
    rings.push(HOOD_PHIS.map((phi) => {
      const t = onTorso(R.blendFrom + (R.sEnd - R.blendFrom) * v, phi);
      const h = head(R.yFrom + (R.yJoin - R.yFrom) * v, phi);
      return add(mul(t, 1 - e), mul(h, e));
    }));
  }
  // the head's own rings above the join, to the crown
  // (every other station: the head is smooth enough, and the crown station is always kept)
  st.forEach((q, i) => { if (q.c[1] > R.yJoin + 1e-6 && (i % 2 === 0 || i === st.length - 1)) rings.push(HOOD_PHIS.map((phi) => head(q.c[1], phi))); });
  const m = new MeshBuilder();
  m.rings(rings, 0.2, 0.3); // the lower cap lies inside the torso; the upper one closes the crown
  // R6: how far each ring follows the head's tap lift: 0 on the torso rings (they stay on the torso, the shoulders and under the wing tops), rising
  // smoothly through the blend rings to 1 on the head's own rings, so the neck spreads the lift instead of the whole hood turning as one piece.
  const ringFollow = rings.map((_, k) => (k <= K1 ? 0 : k <= K1 + K2 ? hoodFollow((k - K1) / K2) : 1));
  const follow = ringFollow.flatMap((w) => HOOD_PHIS.map(() => w));
  follow.push(0, 1); // the cap apexes: inside the torso, and the crown
  return { ...m.mesh(1), follow };
}

// Wing (R7), right side; the left mirrors. Rows: s, phi centre (deg, 0 = the flank, negative = toward the back), half angle (deg), thickness (H).
// One folded wing that sweeps from the rounded shoulder diagonally back and down along the flank (the centre line runs from phi -22 at the shoulder
// to -60 at the tip), in three pieces that share the same sweep:
//  - the shoulder (coverts): a rounded volume of small feathers under the hood edge; its lower end thins into the main wing, so there is no plate edge;
//  - the folded wing (the secondaries' slot): the continuous wing surface, thick at the shoulder and thinning along the body toward the tail;
//  - the flight feathers (primaries): RAVEN_FLIGHT_FEATHERS strips with rounded ends, fanned and staggered along the sweep, lying on the wing, so the
//    diagonal direction reads at the tips.
// The first two rows of the shoulder are R6's, so the wing still starts under the hood exactly where it did (the tap fix of R6 depends on it).
export const RAVEN_WING_COVERTS: readonly (readonly number[])[] = [[0.84, -26, 18, 0.006], [0.78, -26, 36, 0.02], [0.7, -28, 44, 0.036], [0.6, -31, 40, 0.036], [0.5, -35, 30, 0.024], [0.43, -38, 16, 0.011], [0.4, -39, 7, 0.004]];
export const RAVEN_WING_SECONDARIES: readonly (readonly number[])[] = [[0.8, -24, 14, 0.005], [0.7, -28, 30, 0.024], [0.58, -34, 33, 0.027], [0.44, -41, 31, 0.022], [0.34, -46, 27, 0.015], [0.27, -50, 20, 0.009], [0.23, -52, 9, 0.004]];
// Flight feathers: each strip is rows of (s, phi centre, half angle, thickness). They start thin and hidden under the folded wing, thicken as the wing
// ends, and stand out past its end as rounded feather tips (the front, upper strip is the shortest and lies on top).
export const RAVEN_FLIGHT_FEATHERS: readonly (readonly (readonly number[])[])[] = [
  [[0.4, -44, 6, 0.004], [0.32, -47, 11, 0.008], [0.24, -52, 11, 0.012], [0.2, -54, 10, 0.011], [0.17, -56, 7, 0.007], [0.155, -57, 4, 0.003]],
  [[0.38, -49, 6, 0.004], [0.3, -52, 11, 0.008], [0.22, -55, 11, 0.012], [0.17, -58, 10, 0.01], [0.14, -60, 7, 0.006], [0.125, -61, 4, 0.003]],
  [[0.36, -52, 6, 0.004], [0.28, -54, 11, 0.008], [0.2, -58, 11, 0.011], [0.15, -61, 10, 0.009], [0.12, -63, 7, 0.005], [0.105, -64, 4, 0.003]],
  [[0.34, -55, 6, 0.004], [0.26, -58, 11, 0.007], [0.18, -61, 11, 0.01], [0.13, -64, 10, 0.008], [0.1, -66, 7, 0.004], [0.085, -67, 4, 0.002]],
];
export interface RavenWings { coverts: MeshData; secondaries: MeshData; primaries: MeshData }
export function ravenWing(b: RavenBody, side: number): RavenWings {
  const shell = (rows: readonly (readonly number[])[], perSeg: number, across: number): MeshData => {
    const m = new MeshBuilder();
    m.rings(colsOf(rows, perSeg).map((c) => shellColumn(b, c, side, across)), 0.9, 0.9); // rounded ends, not points
    return m.mesh(1);
  };
  // the flight feathers: separate strips, each its own closed shell, merged into one mesh
  const fm = new MeshBuilder();
  for (const rows of RAVEN_FLIGHT_FEATHERS) fm.rings(colsOf(rows, 4).map((c) => shellColumn(b, c, side, 6)), 0.9, 0.9);
  return { coverts: shell(RAVEN_WING_COVERTS, 6, 10), secondaries: shell(RAVEN_WING_SECONDARIES, 6, 10), primaries: fm.mesh(1) };
}

// ---- Tail: five short plates recessed behind the lower body, hanging steeply ----
export const RAVEN_TAIL_ROOT_S = 0.24;
export const RAVEN_TAIL_PLATES = [-2, -1, 0, 1, 2] as const;
const TAIL_LENGTH = 0.2; // H, the centre plate from its root
const TAIL_LENGTH_SHARE = [0.84, 0.93, 1, 0.93, 0.84];
const TAIL_DROOP = 18 * DEG; // body-local: from the downward body axis toward the back
const TAIL_SAG = 8 * DEG; // wilted: the tail hangs closer to vertical, so its end is lower
const TAIL_FAN = 0.2; // rad between neighbouring plates
const TAIL_THICK = 0.03; // H, half thickness of a plate
const TAIL_HALF_WIDTH: readonly (readonly number[])[] = [[0, 0.05], [0.35, 0.074], [0.75, 0.07], [1, 0.045]]; // u, half width (H)
const interp = (tab: readonly (readonly number[])[], u: number): number => {
  for (let i = 0; i < tab.length - 1; i++) {
    if (u <= tab[i + 1]![0]!) return tab[i]![1]! + ((tab[i + 1]![1]! - tab[i]![1]!) * (u - tab[i]![0]!)) / (tab[i + 1]![0]! - tab[i]![0]!);
  }
  return tab[tab.length - 1]![1]!;
};
export function ravenTail(b: RavenBody): MeshData[] {
  const root = torsoSurface(b, RAVEN_TAIL_ROOT_S, (3 * Math.PI) / 2).p; // the lower back
  const droop = TAIL_DROOP - b.sag * TAIL_SAG;
  const hint = bodyRot(b, [0, 0, 1]);
  return RAVEN_TAIL_PLATES.map((i, k) => {
    const th = i * TAIL_FAN;
    const dir: V3 = unit([Math.sin(th), -Math.cos(droop) * Math.cos(th), -Math.sin(droop) * Math.cos(th)]);
    const L = TAIL_LENGTH * TAIL_LENGTH_SHARE[k]! * b.Hc;
    const start = add(root, [i * 0.03 * b.Hc, 0, -0.006 * (2 - Math.abs(i)) * b.Hc]); // the centre plate lies outermost
    const us = [0, 0.2, 0.45, 0.7, 0.9, 1];
    const pts = us.map((u) => toWorld(b, add(start, mul(dir, -0.05 * b.Hc + u * (L + 0.05 * b.Hc)))));
    const st: Station[] = us.map((u, n) => ({ c: pts[n]!, ra: interp(TAIL_HALF_WIDTH, u) * b.Hc, rt: TAIL_THICK * b.Hc, rb: TAIL_THICK * b.Hc }));
    const m = new MeshBuilder();
    m.loft(st, pathFrames(pts, hint), 14, null, 0.2);
    return m.mesh(1);
  });
}

// ---- Legs: short, thick, rounded solid toes ----
export const RAVEN_LEG = { x: 0.34, forward: 0.06, radiusTop: 0.036, radiusAnkle: 0.03, ankle: 0.05, thigh: 0.062 } as const; // x: share of the half width; forward: world shift (H) of the foot under the body; radii and heights in H
export const RAVEN_TOES: readonly { yaw: number; length: number }[] = [
  { yaw: -0.55, length: 0.09 },
  { yaw: 0, length: 0.11 },
  { yaw: 0.55, length: 0.09 },
  { yaw: Math.PI, length: 0.055 },
];
export const RAVEN_TOE_RADIUS = { root: 0.027, tip: 0.02 } as const;
// The lowest point of the torso at the given x share of its half width (body-local scaled), on the bottom of the egg.
function underside(b: RavenBody, xShare: number): V3 {
  let best = torsoSurface(b, 0.01, 0).p;
  for (let i = 1; i <= 120; i++) {
    const p = torsoSurface(b, 0.002 + (0.3 * i) / 120, xShare >= 0 ? 0 : Math.PI).p;
    if (Math.abs(p[0] / b.half[0] - xShare) < Math.abs(best[0] / b.half[0] - xShare)) best = p;
  }
  return best;
}
export function ravenLeg(b: RavenBody, side: number): { leg: MeshData; thigh: MeshData; foot: MeshData } {
  const L = RAVEN_LEG;
  const u = underside(b, side * L.x);
  const hip = toWorld(b, [u[0], u[1] + 0.07 * b.Hc, u[2]]);
  const x = hip[0];
  const z = hip[2] + L.forward * b.Hc;
  const ankle = L.ankle * b.Hc;
  const pts: V3[] = [[x, hip[1], z], [x, (hip[1] + ankle) / 2, z], [x, ankle, z]];
  const r = [L.radiusTop, (L.radiusTop + L.radiusAnkle) / 2, L.radiusAnkle].map((q) => q * b.Hc);
  const m = new MeshBuilder();
  m.loft(pts.map((c, i) => ({ c, ra: r[i]!, rt: r[i]!, rb: r[i]! })), pathFrames(pts, [0, 0, 1]), 12, null, 0.7);
  // thigh: a feathered bulge around the top of the leg, half sunk into the belly
  const tp: V3[] = [-0.08, -0.045, 0, 0.045, 0.08].map((dy) => [x, hip[1] + dy * b.Hc, z] as V3);
  const tr = [0.024, 0.048, L.thigh, 0.045, 0.02].map((q) => q * b.Hc);
  const th = new MeshBuilder();
  th.loft(tp.map((c, i) => ({ c, ra: tr[i]!, rt: tr[i]! * 1.1, rb: tr[i]! * 1.1 })), pathFrames(tp, [0, 0, 1]), 14, 0.3, 0.3);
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
    f.loft(ts, pathFrames(tpts, [0, 1, 0]), 10, 0.9, 0.9); // rounded ends
  }
  return { leg: m.mesh(1), thigh: th.mesh(1), foot: f.mesh(1) };
}

// ---- Measurements used by the tests and the review tooling ----
// Signed distance of a world point from the torso surface (outside positive), in world units: the nearest of a dense patch of surface samples around the
// point's own section, signed by that sample's outward normal.
export function torsoGap(b: RavenBody, world: V3): number {
  const l = bodyUnrot(b, sub(world, b.centre));
  const s0 = (l[1] / b.half[1] + 1) / 2;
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
// R6: the radial gap of a world point from the torso in the horizontal section of the torso at the point's own height (body frame), in world units:
// outside positive. Unlike torsoGap it has no nearest-point search, so it stays stable near the neck, where the torso narrows to its pole.
// Returns null above or below the torso (no section there).
export function torsoRadialGap(b: RavenBody, world: V3): number | null {
  const l = bodyUnrot(b, sub(world, b.centre));
  const y = l[1] / b.half[1];
  if (y <= -0.995 || y >= 0.995) return null;
  const s = (y + 1) / 2;
  // the section in raw unit space: X = w cos(phi), Z = w sin(phi) k (k = 1 in front, 0.86 behind); the point in the same space
  const X = (l[0] / b.half[0]) * TORSO_BOX.xMax;
  const Z = (l[2] / b.half[2]) * Z_HALF + Z_MID;
  const w = torsoRaw(s, 0)[0];
  const rho = Math.hypot(X, Z / (Z >= 0 ? 1 : 0.86)) / w; // 1 on the surface
  const phi = Math.atan2(Z / (Z >= 0 ? 1 : 0.86), X);
  const onSurface = scaled(b, torsoUnit(s, phi));
  const centre = scaled(b, [0, 2 * s - 1, -Z_MID / Z_HALF]);
  return (rho - 1) * Math.hypot(onSurface[0] - centre[0], onSurface[2] - centre[2]);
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
