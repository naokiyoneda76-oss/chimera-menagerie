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

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface BearShape {
  s: number; // world units per bear unit
  fullness: number; // weather factor of the belly width and depth (the head, the ears, the face and the feet keep their size)
  lean: number; // posture tilt, radians (positive = the same sign as the old body rotation about z)
  squash: V3; // the Wilted body scale (x, y, z), about the ground: the old Wilted bear is a little shorter and wider (WILT_BODY_SCALE); [1, 1, 1] when fresh
}
export const bearScale = (): number => BEAR_HEIGHT_WORLD / bearTopRaw();
export const bearShapeOf = (p: Record<string, number>): BearShape => ({ s: p.s ?? bearScale(), fullness: p.fullness ?? 1, lean: p.lean ?? 0, squash: [p.wx ?? 1, p.wy ?? 1, p.wz ?? 1] });
export const bearShapeParams = (sh: BearShape): Record<string, number> => ({ s: sh.s, fullness: sh.fullness, lean: sh.lean, wx: sh.squash[0], wy: sh.squash[1], wz: sh.squash[2] });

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
const bellyWeight = (y: number): number => (1 - smooth(0.45, 0.7, y)) * smooth(0.1, 0.25, y);
function weather(sh: BearShape, p: V3): V3 {
  const f = 1 + (sh.fullness - 1) * bellyWeight(p[1]);
  return [p[0] * f, p[1], p[2] * f];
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
  private readonly rest: Float64Array; // scene unit frame rest positions (weather and lean applied)
  private readonly restN: Float64Array; // rest normals in the same frame
  private readonly bent: Float64Array; // positions after the bend, before the ear twitch
  private readonly earIds: [number[], number[]]; // ear vertices of the bear's right (-x) and left (+x) side
  private readonly k: [number, number, number];
  private drawn = Number.NaN;

  // k: the mesh is scaled by k in the scene (world = k x local, per axis); positions are written in local units.
  constructor(shape: BearShape, k: number | readonly number[]) {
    this.shape = shape;
    this.k = typeof k === 'number' ? [k, k, k] : [k[0]!, k[1]!, k[2]!];
    const b = bearBaked();
    const n = b.vertexCount;
    this.vertexCount = n;
    this.triangleCount = b.triangleCount;
    this.indices = b.indices;
    this.rest = new Float64Array(n * 3);
    this.restN = new Float64Array(n * 3);
    this.bent = new Float64Array(n * 3);
    this.headW = new Float32Array(n);
    this.earW = b.ear;
    this.innerW = b.inner;
    this.muzzleW = b.muzzle;
    this.earIds = [[], []];
    for (let i = 0; i < n; i++) {
      const raw: V3 = [b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!];
      const p = bearRest(shape, raw);
      this.rest.set(p, i * 3);
      // the weather and the lean are smooth maps of the surface: the baked normal follows by the inverse transpose of their (local) Jacobian
      const f = 1 + (shape.fullness - 1) * bellyWeight(raw[1]);
      const tn = -Math.tan(shape.lean * BEAR_LEAN_RESPONSE) * smooth(0.1, 0.5, raw[1]);
      const ax = b.normals[i * 3]! / f;
      const az = b.normals[i * 3 + 2]! / f;
      const ay = b.normals[i * 3 + 1]! - tn * ax;
      const nx = ax / shape.squash[0];
      const ny = ay / shape.squash[1];
      const nz = az / shape.squash[2];
      const l = Math.hypot(nx, ny, nz) || 1;
      this.restN.set([nx / l, ny / l, nz / l], i * 3);
      this.headW[i] = smooth(BEAR_HEAD_FROM, BEAR_HEAD_TO, raw[1]);
      if (b.ear[i]! > 0.01) this.earIds[raw[0] < 0 ? 0 : 1].push(i);
    }
    this.positions = new Float32Array(n * 3);
    this.normals = new Float32Array(n * 3);
    this.update(0);
  }

  // theta: the head angle (forward, about x): the Wilted droop minus the tap's head lift. Rewrites positions and normals in place; false when unchanged.
  update(theta: number): boolean {
    if (theta === this.drawn) return false;
    this.drawn = theta;
    const s = this.shape.s;
    const [kx, ky, kz] = this.k;
    for (let i = 0; i < this.vertexCount; i++) {
      const o = i * 3;
      const y0 = this.rest[o + 1]!;
      const a = theta * bearBendWeight(y0);
      const [c, sn] = [Math.cos(a), Math.sin(a)];
      const [x, y, z] = [this.rest[o]!, y0, this.rest[o + 2]!];
      const qy = y * c - z * sn;
      const qz = y * sn + z * c;
      this.bent[o] = x;
      this.bent[o + 1] = qy;
      this.bent[o + 2] = qz;
      this.positions[o] = (x * s) / kx;
      this.positions[o + 1] = (qy * s) / ky;
      this.positions[o + 2] = (qz * s) / kz;
      // the normal turns with the surface; the local (k-scaled) mesh needs (n x k) renormalised, the renderer's normal matrix undoes it
      const [nx, ny, nz] = [this.restN[o]!, this.restN[o + 1]!, this.restN[o + 2]!];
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

// ---- face parts (sizes in u): small parts at the baked landmarks ----
export const BEAR_EYE = { r: 0.045 } as const; // eye ball radius: a little larger than the drawing's (0.036), a calm, round eye seated in its bowl
export const BEAR_NOSE = { r: [0.052, 0.036, 0.04] as V3, stand: 0.012 } as const; // a broad pad on the muzzle
export const BEAR_SMILE = { radius: 0.0036, lift: 0.0015, profile: [[0, 0.18], [0.15, 0.6], [0.5, 1], [0.85, 0.6], [1, 0.18]] as [number, number][] } as const; // a thin line on the muzzle, fading out at both ends
// The contact shadow ellipse (1.25 x the part scale in x and z) must cover the body and the feet.
export const BEAR_FOOTPRINT = { x: 0.4, z: 0.34 } as const;
