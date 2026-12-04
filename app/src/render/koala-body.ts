// Koala body and head as one continuous swept surface (Phascolarctos). Pure functions and constants only
// (no 'three', no DOM, no clock), so node tests cover them. The renderer only wraps the typed arrays in a BufferGeometry.
//
// Source of the shape: the clean-room koala of PR #84 (branch pichon/fresh-zoo at bfc539e, fresh-koala/koala.js). Its body and head are
// one tapered tube on a short, thick, vertical Catmull-Rom backbone (three control points with radii), squashed front to back by 0.9.
// This file ports that backbone data and the way its tube distance field defines the surface, then samples the effective cross-section
// (the true half-width of the zero level set, not the control radius) into a ring table. Nothing else of #84 is used: its ears, nose,
// eyes, legs, voxel contouring and colours are not ported.

export type V3 = [number, number, number];

// ---- #84 data (units of that demo; its ground is not y = 0) ----
export const KOALA_SPINE_CTRL: readonly (readonly [number, number, number, number])[] = [
  [0, 1.1, 0, 1.07], // x, y, z, radius
  [0, 1.55, 0, 1.0], // the mid-spine control point: the weather scales this radius
  [0, 1.98, 0, 0.74],
];
export const KOALA_SPINE_SAMPLES = 28; // #84 samples the spline into 29 points joined by linear segments
export const KOALA_FLAT_Z = 0.9; // #84 flattens the cross-section along z by this factor
// Extent of the whole #84 koala (body, ears, nose, feet), measured on its field by bisection (no voxel error): lowest foot point and ear top.
export const KOALA_REF_GROUND = -0.0413;
export const KOALA_REF_TOP = 3.0679;
export const KOALA_REF_HEIGHT = KOALA_REF_TOP - KOALA_REF_GROUND; // 3.1092: the matched-scale reference height (H)
// #84 accessory placement that this port reuses (nose ellipsoid centre, eye decal centre x and y).
export const KOALA_REF_NOSE_CENTER: V3 = [0.01, 2.06, 0.8];
export const KOALA_REF_EYE_XY: readonly [number, number] = [0.44, 2.08];

// Matched scale: world units per #84 unit, so that the #84 height equals the app's koala height H (ground to ear top).
export const koalaUnit = (heightH: number): number => heightH / KOALA_REF_HEIGHT;

// ---- Catmull-Rom spine and tube distance (the zero set of #84's field.tube, without the flatten, which does not change z = 0) ----
export function spline(pts: readonly (readonly number[])[], samples: number): number[][] {
  const n = pts.length;
  const get = (i: number): readonly number[] => pts[Math.max(0, Math.min(n - 1, i))]!;
  const out: number[][] = [];
  const segs = n - 1;
  for (let s = 0; s <= samples; s++) {
    const u = (s / samples) * segs;
    const i = Math.min(segs - 1, Math.floor(u));
    const t = u - i;
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    out.push([0, 1, 2].map((a) => {
      const t2 = t * t;
      const t3 = t2 * t;
      return 0.5 * (2 * p1[a]! + (-p0[a]! + p2[a]!) * t + (2 * p0[a]! - 5 * p1[a]! + 4 * p2[a]! - p3[a]!) * t2 + (-p0[a]! + 3 * p1[a]! - 3 * p2[a]! + p3[a]!) * t3);
    }));
  }
  return out;
}

export interface KoalaSpine {
  pts: number[][];
  rad: number[];
}

// The sampled backbone. midScale multiplies the radius of the middle control point (1 = #84 exactly).
export function koalaSpine(midScale = 1): KoalaSpine {
  const ctrl = KOALA_SPINE_CTRL.map((c, i) => [c[0], c[1], c[2], i === 1 ? c[3] * midScale : c[3]]);
  return {
    pts: spline(ctrl.map((c) => [c[0]!, c[1]!, c[2]!]), KOALA_SPINE_SAMPLES),
    rad: spline(ctrl.map((c) => [c[3]!, 0, 0]), KOALA_SPINE_SAMPLES).map((p) => Math.max(0.001, p[0]!)),
  };
}

function tubeDistance(s: KoalaSpine, x: number, y: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i < s.pts.length - 1; i++) {
    const a = s.pts[i]!;
    const b = s.pts[i + 1]!;
    const ab = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const l2 = ab[0]! ** 2 + ab[1]! ** 2 + ab[2]! ** 2 || 1e-12;
    const px = x - a[0]!;
    const py = y - a[1]!;
    const pz = z - a[2]!;
    const t = Math.min(1, Math.max(0, (px * ab[0]! + py * ab[1]! + pz * ab[2]!) / l2));
    const d = Math.hypot(px - ab[0]! * t, py - ab[1]! * t, pz - ab[2]! * t) - (s.rad[i]! + (s.rad[i + 1]! - s.rad[i]!) * t);
    if (d < best) best = d;
  }
  return best;
}

export interface KoalaProfile {
  bottom: number; // lowest y of the surface, #84 units
  top: number; // highest y
  halfWidth(y: number): number; // effective x half-width at height y (z half-width is KOALA_FLAT_Z times this)
}

// Effective cross-section: the zero level set of the tube distance, found by bisection (40 steps, error below 1e-12).
export function koalaProfile(midScale = 1): KoalaProfile {
  const s = koalaSpine(midScale);
  const first = s.pts[0]!;
  const last = s.pts[s.pts.length - 1]!;
  const pole = (from: number, to: number): number => {
    let inside = from; // on the axis, inside
    let outside = to;
    for (let i = 0; i < 50; i++) {
      const m = (inside + outside) / 2;
      if (tubeDistance(s, first[0]!, m, 0) < 0) inside = m;
      else outside = m;
    }
    return inside;
  };
  const bottom = pole(first[1]!, first[1]! - s.rad[0]! - 0.1);
  const top = pole(last[1]!, last[1]! + s.rad[s.rad.length - 1]! + 0.1);
  const rmax = Math.max(...s.rad) + 0.05;
  return {
    bottom,
    top,
    halfWidth(y: number): number {
      if (y <= bottom || y >= top) return 0;
      let lo = 0;
      let hi = rmax;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        if (tubeDistance(s, m, y, 0) < 0) lo = m;
        else hi = m;
      }
      return lo;
    },
  };
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

// Weather profile: the mid-spine control radius is scaled (the belly gets thicker or slimmer). Its effect fades out headward, from the
// mid control height to the crown control height, so the head keeps the #84 shape that the ears, nose and eyes are fitted to.
// Polish round 1 (the only departure from the #84 outline): the head is trimmed narrower than the trunk. Below y0 (the shoulder line,
// the mid-spine control height) nothing changes, so the trunk, the arms and the belly patch keep the #84 / #88 surface. Between y0 and y1 the
// half-width eases down (smoothstep) by `depth` at most, which gives a gradual shoulder and neck flow instead of a step. The factor is 1 at
// the trunk and 1 - depth from y1 up; the poles stay closed because the half-width itself goes to 0 there.
export const KOALA_HEAD_TRIM = { y0: 1.55, y1: 2.3, depth: 0.2 } as const;
// Reference build 2: on top of the head trim, a slightly narrower neck (a shallow dip at the shoulder line) and high cheeks (a soft bump at the eye
// line), as smooth Gaussian bumps. The head then reads as its own rounded form, still one smooth surface with the torso.
export const KOALA_NECK = { y: 1.75, width: 0.26, dip: 0.04 } as const;
export const KOALA_CHEEK = { y: 2.1, width: 0.32, bump: 0.15 } as const; // round 6: fuller cheeks, from the nose line up past the eyes, so the head is wide beside the nose and eyes
const bump = (y: number, c: number, w: number): number => Math.exp(-(((y - c) / w) ** 2));
// Round 7: a low, wide, round crown. The upper head is filled out (a soft bump below the crown pole, so the dome is blunt instead of pointed between the ears).
export const KOALA_DOME = { y: 2.5, width: 0.22, bump: 0.16 } as const;
export const koalaHeadTrim = (y84: number): number =>
  1 - KOALA_HEAD_TRIM.depth * smoothstep(KOALA_HEAD_TRIM.y0, KOALA_HEAD_TRIM.y1, y84) - KOALA_NECK.dip * bump(y84, KOALA_NECK.y, KOALA_NECK.width) + KOALA_CHEEK.bump * bump(y84, KOALA_CHEEK.y, KOALA_CHEEK.width) + KOALA_DOME.bump * bump(y84, KOALA_DOME.y, KOALA_DOME.width);

export function koalaWeatherProfile(midScale: number): KoalaProfile {
  const base = koalaProfile(1);
  const weather = midScale === 1 ? base : koalaProfile(midScale);
  const yMid = KOALA_SPINE_CTRL[1]![1];
  const yTop = KOALA_SPINE_CTRL[2]![1];
  return {
    bottom: base.bottom,
    top: base.top,
    halfWidth: (y: number): number => {
      const r1 = base.halfWidth(y);
      return (r1 + (weather.halfWidth(y) - r1) * (1 - smoothstep(yMid, yTop, y))) * koalaHeadTrim(y);
    },
  };
}

// ---- The ring table (what the scene description carries) ----
export interface SweepRing {
  y: number; // world height
  cx: number; // centre x (the spine lean)
  rx: number; // x half-width; 0 at the two poles
  rz: number; // z half-width (front to back)
}

export interface SweepSpec {
  rings: SweepRing[]; // rest pose, first = bottom pole, last = crown pole
  radial: number; // vertices per ring
  unit: number; // world length of 1 in the mesh buffers (the largest ring half-width); the part scale equals it
  heightUnit: number; // H of the creature this body belongs to (ground to ear top)
  scale: number; // world units per #84 unit
  ground: number; // #84 y that sits on the ground at rest, so y84 = y / scale + ground
  // The headward forward bend (the wilt droop and the tap head lift): every ring turns about the x axis through (pivotY, 0) by
  // angle * smoothstep(y0, y1, ring y). Above y1 the crown turns rigidly with the head group; below y0 nothing moves.
  bend: { pivotY: number; y0: number; y1: number };
}

// Ring and vertex budget. Chosen from measured approximation error (see koala-body.test.ts and the PR description), not by eye.
export const KOALA_SWEEP_RINGS = 30; // ring intervals along the backbone (cosine spaced, denser at both poles)
export const KOALA_SWEEP_RADIAL = 26; // vertices around each ring

// Ring heights, #84 units: n + 1 levels chosen so the polyline of rings follows the outline (y, half-width) as closely as possible.
// Greedy refinement on a dense sample of the true outline: start with the two poles and keep adding the sample that is farthest from the
// current chords (Douglas-Peucker). Rings land where the outline bends (both poles, the widest part, the shoulder where the weather fades).
const ringCache = new Map<string, number[]>();
export function ringHeights(prof: KoalaProfile, n: number, key = ''): number[] {
  const hit = key === '' ? undefined : ringCache.get(`${key}/${n}`);
  if (hit !== undefined) return hit;
  const D = 480; // dense samples, cosine spaced so that the steep poles are resolved
  const ys: number[] = [];
  const rs: number[] = [];
  for (let i = 0; i <= D; i++) {
    const y = prof.bottom + ((prof.top - prof.bottom) * (1 - Math.cos((Math.PI * i) / D))) / 2;
    ys.push(y);
    rs.push(i === 0 || i === D ? 0 : prof.halfWidth(y));
  }
  const dev = (i: number, j: number): [number, number] => { // farthest sample between i and j from the chord, and its index
    const dy = ys[j]! - ys[i]!;
    const dr = rs[j]! - rs[i]!;
    const len = Math.hypot(dy, dr) || 1;
    let best = -1;
    let at = i;
    for (let m = i + 1; m < j; m++) {
      const d = Math.abs((ys[m]! - ys[i]!) * dr - (rs[m]! - rs[i]!) * dy) / len;
      if (d > best) { best = d; at = m; }
    }
    return [best, at];
  };
  const picked = [0, D];
  while (picked.length < n + 1) {
    let worst = -1;
    let split = -1;
    for (let q = 0; q < picked.length - 1; q++) {
      if (picked[q + 1]! - picked[q]! < 2) continue;
      const [d, at] = dev(picked[q]!, picked[q + 1]!);
      if (d > worst) { worst = d; split = at; }
    }
    if (split < 0) break;
    picked.push(split);
    picked.sort((a, b) => a - b);
  }
  const out = picked.map((i) => ys[i]!);
  if (key !== '') ringCache.set(`${key}/${n}`, out);
  return out;
}

export interface KoalaBodyInput {
  heightUnit: number; // H: world height of the neutral creature (ground to ear top)
  midScale: number; // weather: factor on the mid-spine radius
  pivotFresh: number; // world height of the neck pivot with no wilt
  pivot: number; // world height of the neck pivot now (lower when wilted)
  leanX: number; // weather: x offset of the head above the pivot; the spine leans smoothly from 0 at the ground
  widen: number; // wilt: factor on the x and z radii (1 when fresh)
  rings?: number;
  radial?: number;
}

export const r5 = (x: number): number => Math.round(x * 1e5) / 1e5 + 0; // + 0 turns -0 into 0 so the description round-trips through JSON
export const r4 = (x: number): number => Math.round(x * 1e4) / 1e4 + 0;

// #84 height -> world height. Below the pivot the body is squashed with the wilt; above it the head only moves down with the pivot.
export function koalaToWorld(input: KoalaBodyInput): (y84: number) => number {
  const scale = koalaUnit(input.heightUnit);
  return (y84: number): number => {
    const y = (y84 - KOALA_REF_GROUND) * scale;
    return y <= input.pivotFresh ? y * (input.pivot / input.pivotFresh) : y - (input.pivotFresh - input.pivot);
  };
}

// Spine lean (x of the ring centres) at world height y.
export const koalaLean = (input: KoalaBodyInput, y: number): number => input.leanX * smoothstep(0, input.pivot, y);

export function buildKoalaSweep(input: KoalaBodyInput): SweepSpec {
  const n = input.rings ?? KOALA_SWEEP_RINGS;
  const radial = input.radial ?? KOALA_SWEEP_RADIAL;
  const scale = koalaUnit(input.heightUnit);
  const prof = koalaWeatherProfile(input.midScale);
  const toWorld = koalaToWorld(input);
  const rings: SweepRing[] = [];
  for (const y84 of ringHeights(prof, n, String(input.midScale))) {
    const k = rings.length;
    const y = toWorld(y84);
    const rx = k === 0 || k === n ? 0 : prof.halfWidth(y84) * scale * input.widen;
    rings.push({ y: r5(y), cx: r5(koalaLean(input, y)), rx: r5(rx), rz: r5(rx * KOALA_FLAT_Z) });
  }
  const unit = Math.max(...rings.map((r) => r.rx));
  const y1 = toWorld(KOALA_SPINE_CTRL[KOALA_SPINE_CTRL.length - 1]![1]);
  return {
    rings, radial, unit: r4(unit), heightUnit: input.heightUnit, scale: r5(scale), ground: KOALA_REF_GROUND,
    bend: { pivotY: r5(input.pivot), y0: r5(input.pivot), y1: r5(y1) },
  };
}

// Front surface z at x (relative to the ring centre) and world height y, on the rest-pose polygon (rings joined linearly).
export function sweepFront(spec: SweepSpec, x: number, y: number): number {
  const R = spec.rings;
  let k = 0;
  while (k < R.length - 2 && y > R[k + 1]!.y) k++;
  const a = R[k]!;
  const b = R[k + 1]!;
  const t = Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y || 1)));
  const rx = a.rx + (b.rx - a.rx) * t;
  const rz = a.rz + (b.rz - a.rz) * t;
  return rx > 0 ? rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2)) : 0;
}

export function sweepTop(spec: SweepSpec): number {
  return spec.rings[spec.rings.length - 1]!.y;
}

// Mesh vertices of a polygon inscribed in the ellipse sit inside it. Pushing them out by the mean of 1 and 1 / cos(pi / M) splits the
// error evenly inside and outside (+-(1 - cos) / 2 of the radius instead of 1 - cos inside).
export const ringVertexScale = (radial: number): number => (1 + 1 / Math.cos(Math.PI / radial)) / 2;

// ---- Mesh buffers, allocated once and rewritten in place ----
export class SweepMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  private readonly rest: Float64Array; // x, y, z per vertex in mesh units, unbent
  private readonly ringOf: Uint16Array; // ring index per vertex
  private readonly weight: Float64Array; // bend weight per ring
  private angle = Number.NaN;
  readonly spec: SweepSpec;

  constructor(spec: SweepSpec) {
    this.spec = spec;
    const M = spec.radial;
    const N = spec.rings.length - 1;
    const V = 2 + (N - 1) * M;
    this.positions = new Float32Array(V * 3);
    this.normals = new Float32Array(V * 3);
    this.rest = new Float64Array(V * 3);
    this.ringOf = new Uint16Array(V);
    this.weight = new Float64Array(N + 1);
    const vs = ringVertexScale(M);
    const u = spec.unit || 1;
    let v = 0;
    const put = (x: number, y: number, z: number, ring: number): void => {
      this.rest.set([x / u, y / u, z / u], v * 3);
      this.ringOf[v] = ring;
      v++;
    };
    put(spec.rings[0]!.cx, spec.rings[0]!.y, 0, 0);
    for (let k = 1; k < N; k++) {
      const r = spec.rings[k]!;
      for (let j = 0; j < M; j++) {
        const a = (2 * Math.PI * j) / M;
        put(r.cx + r.rx * vs * Math.cos(a), r.y, r.rz * vs * Math.sin(a), k);
      }
    }
    put(spec.rings[N]!.cx, spec.rings[N]!.y, 0, N);
    spec.rings.forEach((r, k) => { this.weight[k] = smoothstep(spec.bend.y0, spec.bend.y1, r.y); });
    // faces: outward, counter-clockwise seen from outside
    const idx: number[] = [];
    const ring = (k: number, j: number): number => 1 + (k - 1) * M + (j % M);
    for (let j = 0; j < M; j++) idx.push(0, ring(1, j), ring(1, j + 1));
    for (let k = 1; k < N - 1; k++) {
      for (let j = 0; j < M; j++) {
        idx.push(ring(k, j), ring(k + 1, j), ring(k, j + 1), ring(k, j + 1), ring(k + 1, j), ring(k + 1, j + 1));
      }
    }
    for (let j = 0; j < M; j++) idx.push(ring(N - 1, j), V - 1, ring(N - 1, j + 1));
    this.indices = new Uint16Array(idx);
    this.setBend(0);
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  get triangleCount(): number {
    return this.indices.length / 3;
  }

  // Bend by `angle` radians (forward = positive, like the head group's x rotation). Returns false when nothing changed.
  setBend(angle: number): boolean {
    if (angle === this.angle) return false;
    this.angle = angle;
    const { pivotY } = this.spec.bend;
    const py = pivotY / (this.spec.unit || 1);
    const P = this.positions;
    for (let v = 0; v < this.vertexCount; v++) {
      const a = angle * this.weight[this.ringOf[v]!]!;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const y = this.rest[v * 3 + 1]! - py;
      const z = this.rest[v * 3 + 2]!;
      P[v * 3] = this.rest[v * 3]!;
      P[v * 3 + 1] = py + y * c - z * s;
      P[v * 3 + 2] = y * s + z * c;
    }
    this.computeNormals();
    return true;
  }

  private computeNormals(): void {
    const P = this.positions;
    const Nn = this.normals;
    Nn.fill(0);
    const I = this.indices;
    for (let f = 0; f < I.length; f += 3) {
      const a = I[f]! * 3;
      const b = I[f + 1]! * 3;
      const c = I[f + 2]! * 3;
      const ux = P[b]! - P[a]!;
      const uy = P[b + 1]! - P[a + 1]!;
      const uz = P[b + 2]! - P[a + 2]!;
      const wx = P[c]! - P[a]!;
      const wy = P[c + 1]! - P[a + 1]!;
      const wz = P[c + 2]! - P[a + 2]!;
      const nx = uy * wz - uz * wy;
      const ny = uz * wx - ux * wz;
      const nz = ux * wy - uy * wx;
      for (const i of [a, b, c]) {
        Nn[i] = Nn[i]! + nx;
        Nn[i + 1] = Nn[i + 1]! + ny;
        Nn[i + 2] = Nn[i + 2]! + nz;
      }
    }
    for (let i = 0; i < Nn.length; i += 3) {
      const l = Math.hypot(Nn[i]!, Nn[i + 1]!, Nn[i + 2]!) || 1;
      Nn[i] = Nn[i]! / l;
      Nn[i + 1] = Nn[i + 1]! / l;
      Nn[i + 2] = Nn[i + 2]! / l;
    }
  }
}
