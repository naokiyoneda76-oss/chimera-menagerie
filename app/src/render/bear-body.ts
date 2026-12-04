// Brown bear (Ursus), plush form: ONE round baked surface (bear-mesh.ts) for the head, the body, the two short arms bent forward, the two short feet and
// the two round ears, so every root is a real fillet and nothing is a part laid on top. The app decodes that mesh once; per bear it applies the weather
// (the belly's width and depth), the posture lean and the Wilted bend to a copy of the vertices. The eyes, the nose and the smile are small parts at baked
// landmarks. Pure TypeScript: no three.js, no DOM, no clock, no randomness.
//
// Units: u = the height of the bear (ground to the ear tops) = 1; x across (+x = the bear's left), y up, z forward. The scene frame is this frame times the
// world scale s. The Wilted bend is root-fixed: it turns the surface about the x axis through the ground origin by an angle that grows from 0 at the feet
// (y <= 0.10) to the full angle from y = 0.50 upward, so the soles stay on the ground, the body never leaves the feet and nothing sinks into the stage.
import { bearBaked, bearLandmarksRaw } from './bear-mesh.ts';

export type V3 = [number, number, number];

export const BEAR_HEIGHT_WORLD = 2.8978; // world height of the neutral bear (the L57 bear's framing height), so the stage framing is unchanged
export const BEAR_BEND_FROM = 0.1; // below this height the surface does not bend (the soles)
export const BEAR_BEND_FULL = 0.5; // from this height up the surface turns rigidly (the head and the face parts)
export const BEAR_LEAN_RESPONSE = 0.5; // the old bear turned its body about its centre by the tilt (its top moved by sin(tilt) x half its height); with the feet fixed the same top shift is tan(tilt / 2) x its height
export const BEAR_HEAD_FROM = 0.5; // the head colour fades in between these heights (one round volume, no colour seam)
export const BEAR_HEAD_TO = 0.7;
export const BEAR_LID_SOFT = 0.2; // the lid edge is a soft rim: it rises over this much (in eye radii) around the edge height
export const BEAR_LID_LIFT = 0.1; // the lid's skin stands this far (in eye radii) in front of the eyeball's front, so it clears it
export const BEAR_LID_CLEAR = 0.15; // the lid clears the iris, the pupil and the highlight as if they were this much (eye radii) wider
export const BEAR_LID_NORMAL_PASSES = 2; // the lid's change of the normals is averaged over the neighbours this many times
export const BEAR_LID_EDGE_SHIFT = 0.1; // the lid edge is set a little lower than the nominal closure, so the closure measured on the soft edge is the nominal one
export const BEAR_EYE_CENTRE = -0.53; // the eyeball's centre, sunk this far (in eye radii) behind the skin level at the eye (along the eye's axis)
export const BEAR_EYE_DEPTH = 0.5; // and its half depth: its front is 0.03 eye radii behind the skin level, so the eye sits in the face and does not stand out of it
export const BEAR_EYE_WIDE = 1.15; // the eye is a little wider than high (its layers and the lid's model of it are this much wider across)
// Eye layers: [name, radius factor of BEAR_EYE.r, depth semi axis factor, offset along the eye's facing direction in BEAR_EYE.r]. All layers share one
// centre line, each front a little ahead of the one below, and the ball is sunk into the recess of the surface, so the eye is seated, not a decal.
export const BEAR_EYE_LAYERS = [
  ['eye', 1, BEAR_EYE_DEPTH, BEAR_EYE_CENTRE], // sunk in its bowl: its front is just in front of the skin level
  ['eye-iris', 0.95, 0.3, -0.28], // the iris fills the ball; moved a little toward the nose it leaves only a thin white edge on the outer side
  ['eye-pupil', 0.6, 0.2, -0.16],
] as const;
export const BEAR_GAZE = 0.05; // the iris and pupil sit this far (in eye radii, times BEAR_EYE_WIDE across) toward the nose: the eyes look in a little
// The highlight, in the eye's frame (eye radii): across (times the side), up (times the eye's height scale), forward; its radius and its depth scale.
export const bearHighlight = (wilted: boolean): { a: number; b: number; d: number; r: number; zs: number } => ({ a: 0.32, b: wilted ? -0.25 : 0.3, d: 0.02, r: 0.09, zs: 0.5 }); // a small, round glint, set into the eye

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface BearShape {
  s: number; // world units per bear unit
  fullness: number; // weather factor of the belly width and depth (the head, the ears, the face and the feet keep their size)
  lean: number; // posture tilt, radians (positive = the same sign as the old body rotation about z)
  squash: V3; // the Wilted body scale (x, y, z), about the ground: the old Wilted bear is a little shorter and wider (WILT_BODY_SCALE); [1, 1, 1] when fresh
  lid: number; // the share of the eyeball's height the upper lid covers at rest (the Wilted closure, 0.35; 0 when fresh)
  eyeWy: number; // the eyeball's height scale (the Wilted squash of the eye, 0.7; 1 when fresh)
  irisUp: number; // how far (in eye radii) the Wilted gaze moves the iris and the pupil up on the eyeball (applyWiltEyes: sin of the gaze angle; 0 when fresh)
}
export const bearScale = (): number => BEAR_HEIGHT_WORLD / bearTopRaw();
export const bearShapeOf = (p: Record<string, number>): BearShape => ({ s: p.s ?? bearScale(), fullness: p.fullness ?? 1, lean: p.lean ?? 0, squash: [p.wx ?? 1, p.wy ?? 1, p.wz ?? 1], lid: p.lid ?? 0, eyeWy: p.eyeWy ?? 1, irisUp: p.irisUp ?? 0 });
export const bearShapeParams = (sh: BearShape): Record<string, number> => ({ s: sh.s, fullness: sh.fullness, lean: sh.lean, wx: sh.squash[0], wy: sh.squash[1], wz: sh.squash[2], lid: sh.lid, eyeWy: sh.eyeWy, irisUp: sh.irisUp });

let TOP: number | null = null;
export function bearTopRaw(): number {
  if (TOP === null) {
    const b = bearBaked();
    TOP = 0;
    for (let i = 0; i < b.vertexCount; i++) TOP = Math.max(TOP, b.positions[i * 3 + 1]!);
  }
  return TOP;
}
// Highest point of the bear in world units (the ear tops; the weather and the bend do not raise it).
export const bearTopWorld = (sh: BearShape): number => sh.s * bearTopRaw();

// Weather: a fuller belly is wider and deeper (the head, the ears and the feet do not change); only between the feet and the face.
// The width follows a broad, smooth bell over the body (full over the lower belly, easing in from the feet and out through the chest to below the face), so a
// fuller bear is a wider egg, not a belly flaring out under a narrow chest; the depth eases out a little lower, so the muzzle does not grow forward.
export const BEAR_BELLY_BAND = { from: [0.04, 0.26], widthOut: [0.42, 0.7], depthOut: [0.4, 0.58] } as const;
const bellyWeight = (y: number, out: readonly [number, number]): number => (1 - smooth(out[0], out[1], y)) * smooth(BEAR_BELLY_BAND.from[0], BEAR_BELLY_BAND.from[1], y);
// The bear's own response of the width to a fuller belly (owner-approved, R9): of the weather's widening (the posture's width to height above 1, the cold,
// hunched bear) the bear takes this share, so the cold bear is clearly rounder than the neutral one but stays an upright egg; the depth keeps the full
// response, a narrower posture (below 1) keeps its full narrowing, and a fullness of 1 (neutral) is exactly the shape without any response.
export const BEAR_WIDTH_RESPONSE = 0.6;
export const bearWidthFullness = (fullness: number): number => (fullness > 1 ? 1 + (fullness - 1) * BEAR_WIDTH_RESPONSE : fullness);
function weather(sh: BearShape, p: V3): V3 {
  const fx = 1 + (bearWidthFullness(sh.fullness) - 1) * bellyWeight(p[1], BEAR_BELLY_BAND.widthOut);
  const fz = 1 + (sh.fullness - 1) * bellyWeight(p[1], BEAR_BELLY_BAND.depthOut);
  return [p[0] * fx, p[1], p[2] * fz];
}
// Lean: a sideways shear that grows with height; the feet stay where they are.
const leanDx = (sh: BearShape, y: number): number => -Math.tan(sh.lean * BEAR_LEAN_RESPONSE) * y * smooth(0.1, 0.5, y);
// Raw rest point -> scene unit frame (weather, lean and the Wilted body scale applied).
export function bearRest(sh: BearShape, raw: V3): V3 {
  const p = weather(sh, raw);
  return [(p[0] + leanDx(sh, p[1])) * sh.squash[0], p[1] * sh.squash[1], p[2] * sh.squash[2]];
}
export const bearBendWeight = (y: number): number => smooth(BEAR_BEND_FROM, BEAR_BEND_FULL, y);
// A point of the rest surface bent by the head angle theta (forward, about x): the angle grows with height from the feet.
export function bearBent(p: V3, theta: number): V3 {
  const a = theta * bearBendWeight(p[1]);
  if (a === 0) return p;
  return [p[0], p[1] * Math.cos(a) - p[2] * Math.sin(a), p[1] * Math.sin(a) + p[2] * Math.cos(a)];
}

// A landmark of the baked surface in the scene unit frame (rest pose): point and outward normal. side = +1 (the bear's left) or -1.
export function bearLandmark(sh: BearShape, name: 'eye' | 'nose' | 'ear', side = 1): { p: V3; n: V3 } {
  const l = bearLandmarksRaw[name];
  return { p: bearRest(sh, [l.p[0] * side, l.p[1], l.p[2]]), n: [l.n[0] * side, l.n[1], l.n[2]] };
}
// The frame of an eye in the scene unit frame: the point on the surface, the direction it faces (mostly forward, a little outward and up: the surface
// normal with its up part reduced and a forward part added), the Euler angles that turn the eye's z axis to it (R = Rx(pitch) Ry(yaw)) and its right and up
// axes. The eye parts and the lid fold are both built on this one frame.
// The eye's facing rule (the baker cuts each eye's bowl along the same axis, scripts/bear-bake.ts eyeAxis): of the surface normal at the eye, keep this share of
// its outward and up parts and add this forward part, so the eyes look nearly straight ahead, mirrored.
export const BEAR_EYE_AXIS = { out: 0.45, up: 0.35, forward: 0.35 } as const;
export interface BearEyeFrame {
  p: V3;
  n: V3;
  yaw: number;
  pitch: number;
  right: V3;
  up: V3;
}
export function bearEyeFrame(sh: BearShape, side: number): BearEyeFrame {
  const f = bearLandmark(sh, 'eye', side);
  const v: V3 = [f.n[0] * BEAR_EYE_AXIS.out, f.n[1] * BEAR_EYE_AXIS.up, f.n[2] + BEAR_EYE_AXIS.forward];
  const nl = Math.hypot(v[0], v[1], v[2]) || 1;
  const n: V3 = [v[0] / nl, v[1] / nl, v[2] / nl];
  const yaw = Math.asin(Math.max(-1, Math.min(1, n[0])));
  const pitch = Math.asin(Math.max(-1, Math.min(1, -n[1] / Math.cos(yaw))));
  const local = (x: number, y: number, z: number): V3 => {
    const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
    const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
    return [x1, y * Math.cos(pitch) - z1 * Math.sin(pitch), y * Math.sin(pitch) + z1 * Math.cos(pitch)];
  };
  return { p: f.p, n, yaw, pitch, right: local(1, 0, 0), up: local(0, 1, 0) };
}
// The brow of one side (side = +1, the bear's left, or -1): the baked arc on the forehead, points and surface normals in the scene unit frame (rest pose).
export function bearBrow(sh: BearShape, side: number): { p: V3; n: V3 }[] {
  return bearLandmarksRaw.brow.map((l) => ({ p: bearRest(sh, [l.p[0] * side, l.p[1], l.p[2]]), n: [l.n[0] * side, l.n[1], l.n[2]] as V3 }));
}
export function bearSmile(sh: BearShape): V3[] {
  return bearLandmarksRaw.smile.map((q) => bearRest(sh, [q[0], q[1], q[2]]));
}

// ---- the surface: the baked mesh with the weather, the lean, the bend and the ear twitch; buffers allocated once and rewritten in place ----
export class BearSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
  // vertex colour weights (0 = the body colour): the head colour, the ear, the inner ear dish and the muzzle
  readonly headW: Float32Array;
  readonly earW: Float32Array;
  readonly innerW: Float32Array;
  readonly muzzleW: Float32Array;
  readonly shape: BearShape;
  private readonly cur: Float64Array; // scene unit frame positions before the bend: the rest surface, plus the lid fold around the eyes
  private readonly curN: Float64Array; // their normals
  private readonly rest: Float64Array; // the rest surface (weather, lean and the Wilted body scale applied), which the lid always starts from, so nothing accumulates
  private readonly restN: Float64Array; // rest normals (weather and lean applied)
  private readonly bent: Float64Array; // positions after the bend, before the ear twitch
  private readonly earIds: [number[], number[]]; // ear vertices of the bear's right (-x) and left (+x) side
  private readonly eyeLay: EyeLayer[][]; // the eye's front parts per eye (fixed for the shape), which the lid has to clear
  private readonly eyes: { ids: number[]; a: number[]; b: number[]; dep: number[]; axis: V3; geomRest: number[]; tris: number[][]; ring: number[][] }[]; // the vertices the lid moves, per eye (ring: neighbours as local indices, -1 outside)
  private readonly k: [number, number, number];
  private theta = 0;
  private drawn = Number.NaN;
  private lidNow = Number.NaN;

  // k: the mesh is scaled by k in the scene (world = k x local, per axis); positions are written in local units.
  constructor(shape: BearShape, k: number | readonly number[]) {
    this.shape = shape;
    this.k = typeof k === 'number' ? [k, k, k] : [k[0]!, k[1]!, k[2]!];
    const b = bearBaked();
    const n = b.vertexCount;
    this.vertexCount = n;
    this.triangleCount = b.triangleCount;
    this.indices = b.indices;
    this.cur = new Float64Array(n * 3);
    this.rest = new Float64Array(n * 3);
    this.restN = new Float64Array(n * 3);
    this.curN = new Float64Array(n * 3);
    this.bent = new Float64Array(n * 3);
    this.headW = new Float32Array(n);
    this.earW = b.ear;
    this.innerW = b.inner;
    this.muzzleW = b.muzzle;
    this.earIds = [[], []];
    for (let i = 0; i < n; i++) {
      const raw: V3 = [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
      const p = bearRest(shape, raw);
      this.cur.set(p, i * 3);
      // the weather and the lean are smooth maps of the surface: the baked normal follows by the inverse transpose of their (local) Jacobian, including how
      // the width and the depth change with the height (so the slopes above and below the fuller belly shade as slopes)
      const kx = bearWidthFullness(shape.fullness) - 1;
      const kz = shape.fullness - 1;
      const fx = 1 + kx * bellyWeight(raw[1], BEAR_BELLY_BAND.widthOut);
      const fz = 1 + kz * bellyWeight(raw[1], BEAR_BELLY_BAND.depthOut);
      const e = 1e-4;
      const dfx = (kx * (bellyWeight(raw[1] + e, BEAR_BELLY_BAND.widthOut) - bellyWeight(raw[1] - e, BEAR_BELLY_BAND.widthOut))) / (2 * e);
      const dfz = (kz * (bellyWeight(raw[1] + e, BEAR_BELLY_BAND.depthOut) - bellyWeight(raw[1] - e, BEAR_BELLY_BAND.depthOut))) / (2 * e);
      const tn = -Math.tan(shape.lean * BEAR_LEAN_RESPONSE) * smooth(0.1, 0.5, raw[1]);
      const [n0, n1, n2] = [b.normals[i * 3]!, b.normals[i * 3 + 1]!, b.normals[i * 3 + 2]!];
      const ax = n0 / fx;
      const az = n2 / fz;
      const ay = n1 - (raw[0] * dfx * n0) / fx - (raw[2] * dfz * n2) / fz - tn * ax;
      const nx = ax / shape.squash[0];
      const ny = ay / shape.squash[1];
      const nz = az / shape.squash[2];
      const l = Math.hypot(nx, ny, nz) || 1;
      this.restN.set([nx / l, ny / l, nz / l], i * 3);
      this.headW[i] = smooth(BEAR_HEAD_FROM, BEAR_HEAD_TO, raw[1]);
      if (b.ear[i]! > 0.01) this.earIds[raw[0] < 0 ? 0 : 1].push(i);
    }
    this.curN.set(this.restN);
    this.rest.set(this.cur);
    // the lid fold: the vertices within 2.6 eye radii of each eye, with their place in the eye's own frame (in eye radii), and the triangles around them
    this.eyes = [];
    this.eyeLay = [eyeLayersIn(shape, -1), eyeLayersIn(shape, 1)];
    const tris: number[][] = Array.from({ length: n }, () => []);
    for (let t = 0; t < b.triangleCount; t++) for (let k2 = 0; k2 < 3; k2++) tris[b.indices[t * 3 + k2]!]!.push(t);
    for (const side of [-1, 1]) {
      const fr = bearEyeFrame(shape, side);
      const e = { ids: [] as number[], a: [] as number[], b: [] as number[], dep: [] as number[], axis: fr.n, geomRest: [] as number[], tris: [] as number[][], ring: [] as number[][] };
      for (let i = 0; i < n; i++) {
        const d: V3 = [this.cur[i * 3]! - fr.p[0], this.cur[i * 3 + 1]! - fr.p[1], this.cur[i * 3 + 2]! - fr.p[2]];
        if (Math.hypot(...d) > 2.6 * BEAR_EYE.r) continue;
        e.ids.push(i);
        e.a.push((d[0] * fr.right[0] + d[1] * fr.right[1] + d[2] * fr.right[2]) / BEAR_EYE.r);
        e.b.push((d[0] * fr.up[0] + d[1] * fr.up[1] + d[2] * fr.up[2]) / BEAR_EYE.r);
        e.dep.push((d[0] * fr.n[0] + d[1] * fr.n[1] + d[2] * fr.n[2]) / BEAR_EYE.r);
        e.tris.push(tris[i]!);
      }
      for (let j = 0; j < e.ids.length; j++) e.geomRest.push(...this.areaNormal(e.tris[j]!));
      const local = new Map(e.ids.map((i, j) => [i, j] as const));
      for (let j = 0; j < e.ids.length; j++) {
        const nb = new Set<number>();
        for (const t of e.tris[j]!) for (let k2 = 0; k2 < 3; k2++) nb.add(b.indices[t * 3 + k2]!);
        nb.delete(e.ids[j]!);
        e.ring.push([...nb].map((v) => local.get(v) ?? -1));
      }
      this.eyes.push(e);
    }
    this.positions = new Float32Array(n * 3);
    this.normals = new Float32Array(n * 3);
    this.update(0);
    this.setLids(shape.lid);
  }

  // The area-weighted normal (not normalised) of the triangles around a vertex, from the current (pre-bend) positions.
  private areaNormal(ts: number[]): number[] {
    const I = this.indices;
    const P = this.cur;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (const t of ts) {
      const [a, c, d] = [I[t * 3]! * 3, I[t * 3 + 1]! * 3, I[t * 3 + 2]! * 3];
      const [ux, uy, uz] = [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
      const [vx, vy, vz] = [P[d]! - P[a]!, P[d + 1]! - P[a + 1]!, P[d + 2]! - P[a + 2]!];
      nx += uy * vz - uz * vy;
      ny += uz * vx - ux * vz;
      nz += ux * vy - uy * vx;
    }
    return [nx, ny, nz];
  }

  // Writes one vertex (bent position and normal) from the current pre-bend position and normal.
  private writeVertex(i: number, theta: number): void {
    const s = this.shape.s;
    const [kx, ky, kz] = this.k;
    const o = i * 3;
    const y0 = this.cur[o + 1]!;
    const a = theta * bearBendWeight(y0);
    const [c, sn] = [Math.cos(a), Math.sin(a)];
    const [x, y, z] = [this.cur[o]!, y0, this.cur[o + 2]!];
    const qy = y * c - z * sn;
    const qz = y * sn + z * c;
    this.bent[o] = x;
    this.bent[o + 1] = qy;
    this.bent[o + 2] = qz;
    this.positions[o] = (x * s) / kx;
    this.positions[o + 1] = (qy * s) / ky;
    this.positions[o + 2] = (qz * s) / kz;
    // the normal turns with the surface; the local (k-scaled) mesh needs (n x k) renormalised, the renderer's normal matrix undoes it
    const [nx, ny, nz] = [this.curN[o]!, this.curN[o + 1]!, this.curN[o + 2]!];
    const my = ny * c - nz * sn;
    const mz = ny * sn + nz * c;
    const lx = nx * kx;
    const ly = my * ky;
    const lz = mz * kz;
    const l = Math.hypot(lx, ly, lz) || 1;
    this.normals[o] = lx / l;
    this.normals[o + 1] = ly / l;
    this.normals[o + 2] = lz / l;
  }

  // theta: the head angle (forward, about x): the Wilted droop minus the tap's head lift. Rewrites positions and normals in place; false when unchanged.
  update(theta: number): boolean {
    if (theta === this.drawn) return false;
    this.drawn = theta;
    this.theta = theta;
    for (let i = 0; i < this.vertexCount; i++) this.writeVertex(i, theta);
    return true;
  }

  // The upper lid, as a fold of the face: closure is the share of the eyeball's height the lid covers (0 = open). In the eye's frame the skin above the lid
  // edge is moved forward along the eye's axis until it clears the front of the eyeball (which sits sunk in its bowl) by a small lift, with a soft edge and a fade
  // to the cheek and the brow, so the lid is continuous with the face and has no outline of its own; below the edge the bowl and the eyeball stay open.
  // Returns false when unchanged.
  setLids(closure: number): boolean {
    const c = Math.max(0, Math.min(1, closure));
    if (c === this.lidNow) return false;
    this.lidNow = c;
    const sh = this.shape;
    const edge = sh.eyeWy * (1 - 2 * c) - BEAR_LID_EDGE_SHIFT; // the lid edge height on the eye (in eye radii; the ball is squashed to eyeWy when Wilted)
    const amount = smooth(0, 0.06, c);
    const R = BEAR_EYE.r;
    for (let side = 0; side < 2; side++) {
      const e = this.eyes[side]!;
      const lay = this.eyeLay[side]!;
      for (let j = 0; j < e.ids.length; j++) {
        const i = e.ids[j]!;
        const [a, b2] = [e.a[j]!, e.b[j]!];
        const rho2 = (a / BEAR_EYE_WIDE) ** 2 + (b2 / sh.eyeWy) ** 2; // the place on the eyeball's face (1 = its rim)
        const ra = (a / (1.55 * BEAR_EYE_WIDE)) ** 2 + ((b2 - 0.45) / 2.0) ** 2;
        const w = amount * smooth(edge - BEAR_LID_SOFT, edge + BEAR_LID_SOFT, b2) * (1 - smooth(0.45, 1, ra));
        // the depth (along the eye's axis, in eye radii) the lid's skin has to reach here: the eyeball's front plus the lift; outside the eyeball's face the skin
        // only has to keep the level of the lift above the ball's centre plane, so it joins the face smoothly
        const need = Math.max(BEAR_EYE_CENTRE + BEAR_EYE_DEPTH * Math.sqrt(Math.max(0, 1 - rho2)), frontOf(lay, a, b2)) + BEAR_LID_LIFT;
        const d = w * Math.max(0, need - e.dep[j]!) * R;
        for (let k2 = 0; k2 < 3; k2++) this.cur[i * 3 + k2] = this.rest[i * 3 + k2]! + e.axis[k2]! * d;
      }
      // normals: the baked normal plus the change of the area normal of the displaced surface (so the baked smoothness stays and the fold shades as a fold);
      // the change is averaged over the neighbours twice, so the lid edge shades as a soft rim and not as a crease
      const n = e.ids.length;
      let delta = new Float64Array(n * 3);
      for (let j = 0; j < n; j++) {
        const g = this.areaNormal(e.tris[j]!);
        const r0: V3 = [e.geomRest[j * 3]!, e.geomRest[j * 3 + 1]!, e.geomRest[j * 3 + 2]!];
        const lr = Math.hypot(...r0) || 1;
        const lg = Math.hypot(g[0]!, g[1]!, g[2]!) || 1;
        for (let k2 = 0; k2 < 3; k2++) delta[j * 3 + k2] = g[k2]! / lg - r0[k2]! / lr;
      }
      for (let pass = 0; pass < BEAR_LID_NORMAL_PASSES; pass++) {
        const next = new Float64Array(n * 3);
        for (let j = 0; j < n; j++) {
          const ring = e.ring[j]!;
          let cnt = 1;
          for (let k2 = 0; k2 < 3; k2++) next[j * 3 + k2] = delta[j * 3 + k2]!;
          for (const q of ring) {
            cnt++;
            if (q >= 0) for (let k2 = 0; k2 < 3; k2++) next[j * 3 + k2] = next[j * 3 + k2]! + delta[q * 3 + k2]!; // a neighbour outside the eye region has no change
          }
          for (let k2 = 0; k2 < 3; k2++) next[j * 3 + k2] = next[j * 3 + k2]! / cnt;
        }
        delta = next;
      }
      for (let j = 0; j < n; j++) {
        const i = e.ids[j]!;
        const nx = this.restN[i * 3]! + delta[j * 3]!;
        const ny = this.restN[i * 3 + 1]! + delta[j * 3 + 1]!;
        const nz = this.restN[i * 3 + 2]! + delta[j * 3 + 2]!;
        const l = Math.hypot(nx, ny, nz) || 1;
        this.curN.set([nx / l, ny / l, nz / l], i * 3);
      }
      for (const i of e.ids) this.writeVertex(i, this.theta);
    }
    return true;
  }

  // The ear twitch: moves the ear vertices of one side by d (bear units, scene frame) times their ear weight, on top of the bent surface. Only the ears.
  twitch(side: number, d: V3): void {
    const s = this.shape.s;
    const [kx, ky, kz] = this.k;
    for (const i of this.earIds[side < 0 ? 0 : 1]) {
      const o = i * 3;
      const w = this.earW[i]!;
      this.positions[o] = ((this.bent[o]! + d[0] * w) * s) / kx;
      this.positions[o + 1] = ((this.bent[o + 1]! + d[1] * w) * s) / ky;
      this.positions[o + 2] = ((this.bent[o + 2]! + d[2] * w) * s) / kz;
    }
  }

  // World positions (rest or bent), for measurements.
  world(): V3[] {
    const [kx, ky, kz] = this.k;
    const out: V3[] = [];
    for (let i = 0; i < this.vertexCount; i++) out.push([this.positions[i * 3]! * kx, this.positions[i * 3 + 1]! * ky, this.positions[i * 3 + 2]! * kz]);
    return out;
  }
}
// The front parts of the eye (the iris, the pupil, the highlight) as ellipsoids in the eye's frame (eye radii): the centre (across, up, forward) and the
// semi axes. The Wilted gaze moves the iris and the pupil up in the scene (applyWiltEyes: along (0, cos pitch, sin pitch)), written here in the eye's frame.
type EyeLayer = { c: V3; r: V3 };
function eyeLayersIn(sh: BearShape, side: number): EyeLayer[] {
  const fr = bearEyeFrame(sh, side);
  const pitch = fr.pitch;
  const g: V3 = [0, Math.cos(pitch) * sh.irisUp, Math.sin(pitch) * sh.irisUp];
  const dot = (u: V3, v: V3): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const gaze: V3 = [dot(g, fr.right), dot(g, fr.up), dot(g, fr.n)];
  const out: EyeLayer[] = [];
  for (const [name, rf, zf, df] of BEAR_EYE_LAYERS) {
    if (name === 'eye') continue;
    out.push({ c: [-side * BEAR_GAZE * BEAR_EYE_WIDE + gaze[0], gaze[1], df + gaze[2]], r: [rf * BEAR_EYE_WIDE, rf * sh.eyeWy, zf] });
  }
  const h = bearHighlight(sh.eyeWy < 1); // Wilted: the eye is squashed and its highlight sits low
  out.push({ c: [side * h.a, h.b * sh.eyeWy, h.d], r: [h.r, h.r * sh.eyeWy, h.r * h.zs] });
  return out;
}
// The frontmost depth of the eye's front parts at (a, b) in the eye's frame (-Infinity where none is).
function frontOf(lay: EyeLayer[], a: number, b: number): number {
  let best = -Infinity;
  for (const L of lay) {
    // widened by BEAR_LID_CLEAR across the eye: the skin is flat between its vertices, so it has to clear a part's steep rim from a little outside it
    const q = 1 - ((a - L.c[0]) / (L.r[0] + BEAR_LID_CLEAR)) ** 2 - ((b - L.c[1]) / (L.r[1] + BEAR_LID_CLEAR)) ** 2;
    if (q > 0) best = Math.max(best, L.c[2] + L.r[2] * Math.sqrt(q));
  }
  return best;
}
// ---- face parts (sizes in u): small parts at the baked landmarks ----
export const BEAR_EYE = { r: 0.046 } as const; // eye ball radius (its height; BEAR_EYE_WIDE across): a small, dark, slightly wide eye seated in its bowl
export const BEAR_EYE_ROUGHNESS = 0.6; // the eye material: a soft sheen (the other species' eyes: 0.3), so the long ball does not shine as a capsule; the highlight is the glint
export const BEAR_NOSE = { r: [0.0625, 0.039, 0.045] as V3, stand: 0.016 } as const; // a broad (25% wider than before), round pad standing out of the muzzle (sunk in it at its back, so it grows out of it)
// The brows: a thin tube along the arc on the forehead, its axis sunk into the skin (sink x the radius), so only a shallow ridge shows, thinning to round ends.
export const BEAR_BROW = { radius: 0.0055, sink: 0.55, profile: [[0, 0.12], [0.12, 0.6], [0.3, 0.92], [0.5, 1], [0.7, 0.92], [0.88, 0.6], [1, 0.12]] as [number, number][] } as const;
export const BEAR_SMILE = { radius: 0.0036, lift: 0.0015, profile: [[0, 0.18], [0.15, 0.6], [0.5, 1], [0.85, 0.6], [1, 0.18]] as [number, number][] } as const; // a thin line on the muzzle, fading out at both ends
// The contact shadow ellipse (1.25 x the part scale in x and z) must cover the body and the feet.
export const BEAR_FOOTPRINT = { x: 0.4, z: 0.34 } as const;
