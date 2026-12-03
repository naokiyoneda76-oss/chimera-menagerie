// Raven (Corvus) silhouette geometry, raven-local and pure (no three.js, no DOM, no scene3d import).
// Everything comes out as plain triangle meshes (MeshData), so the scene description stays JSON and the renderer needs nothing beyond its generic
// 'mesh' part. Sizes are in H (the raven scale: body width = 0.56 H) unless a name says world.
//
// R2 structure: an upright, rounded, compact raven.
//  - torso: ONE egg-shaped loft in unit space whose long axis is vertical (tilted forward by RAVEN_PITCH), used as the part 'body' with the egg's own
//    contract (scale = half extents, centre, rotation), so breathing, wilt scale, the contact shadow and the framing keep working. The belly is under
//    the neck, the breast is rounded, the weather colour shows as the broad lower breast and flanks.
//  - head: a full rounded head on a short thick neck, one swept loft; a broad hooked bill with the tip turned down, a short lower mandible.
//  - ruff (R3): one continuous soft feather surface from the cheeks over the shoulders onto the upper chest; it starts at zero thickness sunk in
//    the torso (a scalloped edge, no band) and ends inside the head, so head, neck and chest read as one form.
//  - wings: three broad layers, built as shells ON the torso surface; the top layer carries the shoulder volume and every layer thins downward.
//  - tail: five short plates recessed behind the lower body, hanging steeply.
//  - legs: short, thick, with rounded solid toes lying on the ground.
export type V3 = [number, number, number];

// A ready triangle mesh: positions and normals (x y z per vertex) and triangle indices. Plain JSON, so the scene description stays JSON.
export interface MeshData {
  positions: number[];
  normals: number[];
  indices: number[];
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
  [0, 0.27, 0.035, 0.137, 0.14, 0.128],
  [0, 0.318, 0.032, 0.108, 0.11, 0.1],
  [0, 0.342, 0.032, 0.07, 0.072, 0.066],
  [0, 0.352, 0.032, 0.03, 0.031, 0.029], // the crown
];
export const RAVEN_HEAD_PER_SEG = 6;
export const RAVEN_HEAD_RADIAL = 40;
export const RAVEN_HEAD_WIDTH = 0.3; // full head width at its fullest (2 x 0.15)
// The bill path: x, y, z, half width, half height above, half height below. Medium length, broad at the base, curved, the tip hooked down.
export const RAVEN_BILL_KNOTS: readonly (readonly number[])[] = [
  [0, 0.196, 0.12, 0.048, 0.066, 0.052], // inside the face; much narrower than tall, so from the front it reads as a wedge, not a disc
  [0, 0.198, 0.19, 0.042, 0.058, 0.046],
  [0, 0.194, 0.25, 0.031, 0.044, 0.034],
  [0, 0.184, 0.3, 0.021, 0.029, 0.021],
  [0, 0.168, 0.335, 0.011, 0.015, 0.01],
  [0, 0.15, 0.35, 0.0045, 0.005, 0.0045], // a moderate hook: the point turns down without curling
];
export const RAVEN_BILL_PER_SEG = 7;
// Lower mandible: z, y of its centre line, half width, half height above, half height below. Short, tucked under the bill.
export const RAVEN_LOWER_KNOTS: readonly (readonly number[])[] = [
  [0.15, 0.17, 0.046, 0.016, 0.02],
  [0.21, 0.168, 0.038, 0.013, 0.017],
  [0.26, 0.165, 0.026, 0.009, 0.012],
  [0.3, 0.16, 0.0045, 0.005, 0.0045],
];
export function ravenHeadStations(): Station[] {
  return stationsOf(catmull(RAVEN_HEAD_KNOTS, RAVEN_HEAD_PER_SEG));
}
export function ravenBillStations(): Station[] {
  return stationsOf(catmull(RAVEN_BILL_KNOTS, RAVEN_BILL_PER_SEG));
}
export interface RavenHead { head: MeshData; upper: MeshData; lower: MeshData }
export function ravenHead(Hc: number): RavenHead {
  const st = ravenHeadStations();
  const mh = new MeshBuilder();
  mh.loft(st, pathFrames(st.map((s) => s.c), [0, 0, 1]), RAVEN_HEAD_RADIAL, 0.2, 0.3);
  const bs = ravenBillStations();
  const mu = new MeshBuilder();
  mu.loft(bs, pathFrames(bs.map((s) => s.c), [0, 1, 0]), 20, 0.4, 0.7);
  const lo = catmull(RAVEN_LOWER_KNOTS, 6).map(([z, y, ra, rt, rb]): Station => ({ c: [0, y!, z!], ra: ra!, rt: rt!, rb: rb! }));
  const ml = new MeshBuilder();
  ml.loft(lo, pathFrames(lo.map((s) => s.c), [0, 1, 0]), 16, 0.4, 0.7);
  return { head: mh.mesh(Hc), upper: mu.mesh(Hc), lower: ml.mesh(Hc) };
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
const colsOf = (rows: readonly (readonly number[])[], perSeg: number): Col[] =>
  catmull(rows, perSeg).map((r) => ({ s: r[0]!, phi: r[1]! * DEG, dphi: r[2]! * DEG, t: r[3]! }));

// Ruff and cheek: one continuous feather surface from the cheeks over the shoulders onto the upper chest, built as two overlapping pieces of the
// same head colour, so the head can droop or lift on a tap without opening a gap or pushing an edge out.
//  - ruff (body side): rings on the torso from a scalloped edge (lowest on the back, highest at the breast) up to sTop, offset outward from zero
//    thickness (sunk) to t, so its lower edge has no ledge;
//  - cheek (head group): a loft from just inside the ruff at sCheek up into the head, ending well inside the head's widest ring (headY x
//    headInset), so the head surface emerges from it below the jaw at a clear angle (no near-tangent flicker); its profile narrows monotonically.
// The ruff reaches its full thickness within `rise` (in s) of its edge, so the visible edge is where the table puts it on every side.
export const RAVEN_RUFF = { sTop: 0.93, sCheek: 0.88, front: 0.79, back: 0.32, scallop: 0.02, lobes: 9, t: 0.018, sink: 0.006, rise: 0.08, cheekIn: 0.012, cheekFront: 0.01, headY: 0.2, headInset: 0.9, rings: [18, 14], radial: 54 } as const;
export const ruffEdge = (phi: number): number => {
  const R = RAVEN_RUFF;
  return (R.front + R.back) / 2 + ((R.front - R.back) / 2) * Math.sin(phi) - R.scallop * (0.5 + 0.5 * Math.cos(R.lobes * phi));
};
const smooth = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const ruffOffset = (s: number, phi: number): number => {
  const R = RAVEN_RUFF;
  return -R.sink + (R.t + R.sink) * smooth(0, R.rise, s - ruffEdge(phi)); // H
};
const RUFF_PHIS = Array.from({ length: RAVEN_RUFF.radial }, (_, j) => (2 * Math.PI * j) / RAVEN_RUFF.radial);
export function ravenRuff(b: RavenBody): MeshData {
  const R = RAVEN_RUFF;
  const rings: V3[][] = [];
  for (let k = 0; k <= R.rings[0]; k++) {
    const u = k / R.rings[0];
    rings.push(RUFF_PHIS.map((phi) => {
      const s = ruffEdge(phi) + (R.sTop - ruffEdge(phi)) * u;
      const { p, n } = torsoSurface(b, s, phi);
      return toWorld(b, add(p, mul(n, ruffOffset(s, phi) * b.Hc)));
    }));
  }
  const m = new MeshBuilder();
  m.rings(rings, 0.2, 0.4); // the lower cap lies inside the torso, the upper one under the cheek
  return m.mesh(1);
}
// The cheek, in the head frame (world units relative to the neck pivot, before the head group's tilt): it moves with the head group. Its lower ring
// is placed on the body for the given resting tilt (0 fresh, the droop when wilted) and turned back into the head frame, so at rest it always sits
// under the ruff; only the short tap lift moves it, and its sink covers that.
export function ravenCheek(b: RavenBody, tilt = 0): MeshData {
  const R = RAVEN_RUFF;
  const pivot = ravenPivot(b);
  const st = ravenHeadStations();
  const fr = pathFrames(st.map((q) => q.c), [0, 0, 1]);
  let k0 = 0;
  for (let i = 0; i < st.length; i++) if (Math.abs(st[i]!.c[1] - R.headY) < Math.abs(st[k0]!.c[1] - R.headY)) k0 = i;
  const [hs, hf] = [st[k0]!, fr[k0]!];
  const headPoint = (phi: number): V3 => {
    // the head ring's angle q = pi - phi puts x = cos(phi), z = sin(phi) (the torso's own convention)
    const q = Math.PI - phi;
    const sn = Math.sin(q);
    const r = sn >= 0 ? hs.rt : hs.rb;
    return mul(add(hs.c, mul(add(mul(hf.a, Math.cos(q) * hs.ra), mul(hf.b, sn * r)), R.headInset)), b.Hc);
  };
  const base = (phi: number): V3 => {
    const { p, n } = torsoSurface(b, R.sCheek, phi);
    // sunk under the ruff, deeper at the front, where a tap lift (the head turning back about the pivot) moves the lower edge outward
    const sink = R.cheekIn + R.cheekFront * Math.max(0, Math.sin(phi));
    const w = sub(toWorld(b, add(p, mul(n, (ruffOffset(R.sCheek, phi) - sink) * b.Hc))), pivot);
    return rotX(w, -tilt); // undo the head group's resting tilt
  };
  const rings: V3[][] = [];
  for (let k = 0; k <= R.rings[1]; k++) {
    const e = smooth(0, 1, k / R.rings[1]);
    rings.push(RUFF_PHIS.map((phi) => add(mul(base(phi), 1 - e), mul(headPoint(phi), e))));
  }
  const m = new MeshBuilder();
  m.rings(rings, 0.2, 0.2); // the lower cap lies inside the torso, the upper one inside the head
  return m.mesh(1);
}

// Wing tiers (right side; the left mirrors): s, phi centre (deg, 0 = the flank, negative = toward the back), half angle (deg), thickness (H).
// Three broad layers. The coverts carry the shoulder volume right under the ruff edge and thin downward; the secondaries and the primaries lie lower
// and thinner, so the wing narrows and flattens toward its tip. Every lower end keeps a broad rounded edge.
export const RAVEN_WING_COVERTS: readonly (readonly number[])[] = [[0.84, -26, 18, 0.006], [0.78, -26, 36, 0.02], [0.7, -27, 46, 0.038], [0.6, -29, 48, 0.04], [0.5, -31, 42, 0.028], [0.42, -32, 28, 0.013], [0.38, -32, 12, 0.005]];
export const RAVEN_WING_SECONDARIES: readonly (readonly number[])[] = [[0.7, -30, 18, 0.005], [0.62, -31, 36, 0.015], [0.48, -33, 44, 0.02], [0.34, -35, 38, 0.017], [0.24, -36, 26, 0.01], [0.19, -36, 12, 0.004]];
export const RAVEN_WING_PRIMARIES: readonly (readonly number[])[] = [[0.6, -34, 16, 0.005], [0.5, -35, 30, 0.01], [0.34, -38, 36, 0.013], [0.18, -41, 28, 0.011], [0.1, -43, 18, 0.007], [0.07, -43, 8, 0.003]];
export interface RavenWings { coverts: MeshData; secondaries: MeshData; primaries: MeshData }
export function ravenWing(b: RavenBody, side: number): RavenWings {
  const shell = (rows: readonly (readonly number[])[]): MeshData => {
    const m = new MeshBuilder();
    m.rings(colsOf(rows, 8).map((c) => shellColumn(b, c, side)), 0.9, 0.25); // a rounded lower end, not a point
    return m.mesh(1);
  };
  return { coverts: shell(RAVEN_WING_COVERTS), secondaries: shell(RAVEN_WING_SECONDARIES), primaries: shell(RAVEN_WING_PRIMARIES) };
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
