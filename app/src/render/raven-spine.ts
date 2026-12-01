// Raven (Corvus) spine mesh, pure and without three.js or the DOM. Imported by scene3d.ts (data) and three-renderer.ts (buffers).
//
// The control data is the raven of the fresh-zoo demo (PR #84, raven.js), in its own "fresh units": one Catmull-Rom spine from the chest up through
// the head and out along the upper mandible, with the radius running from the head (0.7) down to the beak tip (0.035). The beak is the narrow terminal
// tube of that same spine (control points 3 to 6), so head and beak share one ring at the join. The lower mandible, the wings and the tail are further
// tubes. scene3d.ts maps these numbers into the app's frame and colours them from the model's palettes; this file only knows geometry.
// The motion numbers (breathe, sway, blink, head bob) are the raven's from PR #85 (fresh-common/motion.js).

export type V3 = [number, number, number];

export const RAVEN_BELLY = { c: [0, 0.97, -0.05], r: [0.96, 0.88, 0.92] } as const; // fresh units: the demo's belly ellipsoid (the app body takes its place)
export const RAVEN_SINK = 0.12; // app anchor: the spine sits this much lower than the demo's belly top, so the chest root (r 0.62) is buried in the egg body (it narrows at the top)
export const RAVEN_BELLY_TOP = 1.85; // belly top (y) in fresh units: the app body top
// x, y, z, radius. Chest, neck, head centre, head front / beak root (index 3), upper mandible, tip.
export const RAVEN_SPINE: readonly (readonly [number, number, number, number])[] = [
  [0, 1.55, 0.0, 0.62],
  [0, 1.95, 0.1, 0.78],
  [0, 2.36, 0.1, 0.7],
  [0, 2.4, 0.5, 0.32],
  [0, 2.32, 0.98, 0.25],
  [0, 2.14, 1.42, 0.14],
  [0, 1.86, 1.68, 0.035],
];
export const RAVEN_BEAK_ROOT = 3; // control index where the head tube ends and the beak tube begins (same ring)
export const RAVEN_HEAD_CENTRE = 2; // control index of the head centre: the droop bend has reached its full angle here
export const RAVEN_MID_WEIGHT: readonly number[] = [0, 1, 1, 0, 0, 0, 0]; // weather girth acts on these sections only (neck and head); chest root and beak keep theirs
export const RAVEN_HEAD_BACK = { c: [0, 2.4, -0.1], r: [0.8, 0.58, 0.62] } as const; // back of the head, an ellipsoid fused into the spine
export const RAVEN_MANDIBLE: readonly (readonly [number, number, number, number])[] = [
  [0, 2.12, 0.35, 0.17],
  [0, 2.0, 0.8, 0.14],
  [0, 1.9, 1.3, 0.06],
];
// Wings (right side; the left mirrors x): flat tubes squashed to FLAT.wing of their thickness about the plane x = +-1.0.
export const RAVEN_WING: readonly (readonly [number, number, number, number])[] = [
  [0.9, 1.55, 0.05, 0.24],
  [1.02, 1.0, -0.15, 0.29],
  [0.9, 0.45, -0.4, 0.2],
  [0.72, 0.15, -0.62, 0.1],
];
export const RAVEN_WING_PLANE_X = 1.0;
export const RAVEN_TAIL: readonly (readonly [number, number, number, number])[] = [
  [0, 0.8, -0.8, 0.32],
  [0, 0.5, -1.05, 0.22],
  [0, 0.32, -1.15, 0.12],
];
export const RAVEN_FLAT = { wing: 0.5, tail: 0.45 } as const;
// Eyes (placement target, in the L59 head frame of scene3d.ts) look at the head at the demo's azimuth 0.95 rad; the head-front hit supplies the depth.

// Motion (PR #85): speed scales renderer time, amplitude scales travel. Fresh 1 / 1, wilted 0.55 / 0.35.
export const RAVEN_MOTION_FRESH = { speed: 1, amplitude: 1 } as const;
export const RAVEN_MOTION_WILTED = { speed: 0.55, amplitude: 0.35 } as const;
export const RAVEN_BOB = { y: 0.09, z: 0.048, rate: 2.65, phase: 0.82, from: 1.44, to: 2.32 } as const; // fresh units; weight = smoothstep(from, to, y)
export const RAVEN_FLOAT = 0.032; // fresh units

export const smoothstep01 = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export interface RavenMotionSetting {
  speed: number;
  amplitude: number;
}

// ---- Tube mesh ----

export interface TubeMeshSpec {
  points: V3[]; // control centre line in the part frame (head group frame for head parts)
  radii: number[]; // one radius per control point
  perSegment: number[]; // rings per control segment over the whole line (length points.length - 1); the window below takes a slice of them
  window: [number, number]; // integer control range that is meshed; the head tube and the beak tube share index RAVEN_BEAK_ROOT, so they share a ring
  radial: number; // vertices around a ring (the seam vertex is duplicated)
  capStart: boolean;
  capEnd: boolean;
  capRings: number; // hemispherical cap rings, excluding the pole ring
  ref: V3; // starting direction for the parallel-transport frame
  flat?: { axis: 0; centre: number; scale: number }; // squash along x about x = centre
  bend?: { angle: number; headT: number }; // droop: ring at control parameter t is turned about x by angle x (smoothstep(0, headT, t) - 1)
  bobBand?: [number, number]; // head bob weight by ring centre height: smoothstep(band[0], band[1], y)
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-12 ? [0, 1, 0] : [a[0] / l, a[1] / l, a[2] / l];
};

// Uniform Catmull-Rom with doubled end points, as the demo's spline(). Position (and derivative) at t in [0, n - 1].
function crScalar(v: readonly number[], t: number, d: boolean): number {
  const n = v.length;
  const i = Math.min(n - 2, Math.max(0, Math.floor(t)));
  const u = t - i;
  const a = v[Math.max(0, i - 1)]!;
  const b = v[i]!;
  const c = v[i + 1]!;
  const e = v[Math.min(n - 1, i + 2)]!;
  return d
    ? 0.5 * (-a + c + 2 * (2 * a - 5 * b + 4 * c - e) * u + 3 * (-a + 3 * b - 3 * c + e) * u * u)
    : 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - e) * u * u + (-a + 3 * b - 3 * c + e) * u ** 3);
}
export function splinePoint(pts: readonly V3[], t: number): V3 {
  return [0, 1, 2].map((k) => crScalar(pts.map((p) => p[k]!), t, false)) as V3;
}
export function splineTangent(pts: readonly V3[], t: number): V3 {
  return unit([0, 1, 2].map((k) => crScalar(pts.map((p) => p[k]!), t, true)) as V3);
}
export function splineSpeed(pts: readonly V3[], t: number): number {
  return Math.hypot(...([0, 1, 2].map((k) => crScalar(pts.map((p) => p[k]!), t, true)) as V3));
}
export const splineRadiusSlope = (radii: readonly number[], t: number): number => crScalar(radii, t, true);
export const splineRadius = (radii: readonly number[], t: number): number => Math.max(0.001 * Math.abs(radii[0] ?? 1), crScalar(radii, t, false));

function ringParams(spec: TubeMeshSpec): number[] {
  const out: number[] = [];
  for (let i = spec.window[0]; i < spec.window[1]; i++) {
    const m = spec.perSegment[i]!;
    for (let j = 0; j < m; j++) out.push(i + j / m);
  }
  out.push(spec.window[1]);
  return out;
}

export interface TubeMeshCounts {
  rings: number; // including cap rings and pole rings
  vertices: number;
  triangles: number;
}
export function tubeMeshCounts(spec: TubeMeshSpec): TubeMeshCounts {
  const n = ringParams(spec).length + (spec.capStart ? spec.capRings + 1 : 0) + (spec.capEnd ? spec.capRings + 1 : 0);
  const poles = (spec.capStart ? 1 : 0) + (spec.capEnd ? 1 : 0);
  return { rings: n, vertices: n * (spec.radial + 1), triangles: (n - 1) * spec.radial * 2 - poles * spec.radial };
}

// Highest point of the meshed window (y of the centre line plus the radius), in the part frame. Used for the fixed framing; ignores bend and squash.
export function tubeMeshTop(spec: TubeMeshSpec): number {
  let top = -Infinity;
  for (const t of ringParams(spec)) top = Math.max(top, splinePoint(spec.points, t)[1] + splineRadius(spec.radii, t));
  return top;
}

export interface TubeMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  counts: TubeMeshCounts;
  // Rewrite positions and normals in place for a head bob offset (fresh bob = 0). Returns the same arrays every time.
  update(bobY: number, bobZ: number): void;
  ringCentres: Float64Array; // rest centre of every ring (xyz), after bend and squash: used by the surface and the tests
  ringRadii: Float64Array;
  ringT: Float64Array; // control parameter of every ring (cap rings repeat the end value)
  poleRings: number[];
}

// Builds one tube mesh with all buffers allocated once. update() reuses them.
export function createTubeMesh(spec: TubeMeshSpec): TubeMesh {
  const counts = tubeMeshCounts(spec);
  const R = spec.radial + 1;
  const nRings = counts.rings;
  const positions = new Float32Array(counts.vertices * 3);
  const normals = new Float32Array(counts.vertices * 3);
  const rest = new Float64Array(counts.vertices * 3);
  const ringCentres = new Float64Array(nRings * 3);
  const ringRadii = new Float64Array(nRings);
  const ringT = new Float64Array(nRings);
  const ringWeight = new Float64Array(nRings); // head bob weight
  const poleRings: number[] = [];
  const ringBend = new Float64Array(nRings); // bend angle of every ring
  const ringSlope = new Float64Array(nRings); // dr/ds along the line
  const ringFrame = new Float64Array(nRings * 6); // N, B (rest, before bend)

  // Frames over the whole line at the window rings plus, for continuity, transported from control parameter 0 through every ring.
  const all: number[] = [];
  const full: TubeMeshSpec = { ...spec, window: [0, spec.points.length - 1] };
  for (const t of ringParams(full)) all.push(t);
  const frameN: V3[] = [];
  let prev: V3 = [0, 0, 0];
  all.forEach((t, i) => {
    const T = splineTangent(spec.points, t);
    let N: V3;
    if (i === 0) {
      const d = dot(spec.ref, T);
      N = unit([spec.ref[0] - d * T[0], spec.ref[1] - d * T[1], spec.ref[2] - d * T[2]]);
    } else {
      const d = dot(prev, T);
      N = unit([prev[0] - d * T[0], prev[1] - d * T[1], prev[2] - d * T[2]]);
    }
    prev = N;
    frameN.push(N);
  });
  const params = ringParams(spec);
  const first = all.findIndex((t) => Math.abs(t - spec.window[0]) < 1e-9);

  // Ring list: start cap (pole first), window rings, end cap (pole last).
  interface Ring { c: V3; r: number; N: V3; B: V3; T: V3; t: number; pole: boolean }
  const rings: Ring[] = [];
  const mk = (t: number, N: V3): { c: V3; r: number; T: V3; N: V3; B: V3 } => {
    const T = splineTangent(spec.points, t);
    return { c: splinePoint(spec.points, t), r: splineRadius(spec.radii, t), T, N, B: cross(T, N) };
  };
  const capRing = (tip: ReturnType<typeof mk>, m: number, dir: 1 | -1, t: number): Ring => {
    const ph = (Math.PI / 2) * (m / (spec.capRings + 1)); // m = capRings + 1 is the pole
    const s = Math.sin(ph) * tip.r * dir;
    return { ...tip, c: [tip.c[0] + tip.T[0] * s, tip.c[1] + tip.T[1] * s, tip.c[2] + tip.T[2] * s], r: m === spec.capRings + 1 ? 0 : Math.cos(ph) * tip.r, t, pole: m === spec.capRings + 1 };
  };
  const tipA = mk(params[0]!, frameN[first]!);
  if (spec.capStart) for (let m = spec.capRings + 1; m >= 1; m--) rings.push(capRing(tipA, m, -1, params[0]!));
  params.forEach((t, i) => rings.push({ ...mk(t, frameN[first + i]!), t, pole: false }));
  const last = params.length - 1;
  const tipB = mk(params[last]!, frameN[first + last]!);
  if (spec.capEnd) for (let m = 1; m <= spec.capRings + 1; m++) rings.push(capRing(tipB, m, 1, params[last]!));

  const bendOf = (t: number): number => (spec.bend === undefined ? 0 : spec.bend.angle * (smoothstep01(0, spec.bend.headT, t) - 1));
  const rotX = (p: V3, a: number): V3 => (a === 0 ? p : [p[0], p[1] * Math.cos(a) - p[2] * Math.sin(a), p[1] * Math.sin(a) + p[2] * Math.cos(a)]);
  const squash = (p: V3): V3 => (spec.flat === undefined ? p : [spec.flat.centre + (p[0] - spec.flat.centre) * spec.flat.scale, p[1], p[2]]);

  rings.forEach((ring, i) => {
    if (ring.pole) poleRings.push(i);
    const a = bendOf(ring.t);
    for (let k = 0; k < R; k++) {
      const th = (2 * Math.PI * k) / spec.radial;
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      const p: V3 = [
        ring.c[0] + ring.r * (cs * ring.N[0] + sn * ring.B[0]),
        ring.c[1] + ring.r * (cs * ring.N[1] + sn * ring.B[1]),
        ring.c[2] + ring.r * (cs * ring.N[2] + sn * ring.B[2]),
      ];
      const q = squash(rotX(p, a));
      const o = (i * R + k) * 3;
      rest[o] = q[0]; rest[o + 1] = q[1]; rest[o + 2] = q[2];
    }
    const cc = squash(rotX(ring.c, a));
    ringCentres.set(cc, i * 3);
    ringRadii[i] = ring.r;
    ringT[i] = ring.t;
    ringBend[i] = a;
    ringSlope[i] = ring.pole ? 0 : splineRadiusSlope(spec.radii, ring.t) / (splineSpeed(spec.points, ring.t) || 1);
    ringFrame.set([...ring.N, ...ring.B], i * 6);
    ringWeight[i] = spec.bobBand === undefined ? 0 : smoothstep01(spec.bobBand[0], spec.bobBand[1], cc[1]);
  });

  // Indices: front faces outward (see the winding derivation in the tests: dtheta x dring points out). Pole rings contribute one triangle per quad.
  const indices = new Uint32Array(counts.triangles * 3);
  let n = 0;
  for (let i = 0; i < nRings - 1; i++) {
    const poleA = rings[i]!.pole;
    const poleB = rings[i + 1]!.pole;
    for (let k = 0; k < spec.radial; k++) {
      const a = i * R + k;
      const b = a + 1;
      const c = (i + 1) * R + k;
      const d = c + 1;
      if (!poleA) { indices[n++] = a; indices[n++] = b; indices[n++] = c; }
      if (!poleB) { indices[n++] = b; indices[n++] = d; indices[n++] = c; }
    }
  }

  const px = (i: number, k: number): number => (i * R + k) * 3;
  const writeNormals = (): void => {
    for (let i = 0; i < nRings; i++) {
      if (rings[i]!.pole) {
        const j = i === 0 ? 1 : nRings - 2;
        // pole normal: along the line, outward from the neighbouring ring
        let tx = positions[px(i, 0)]! - positions[px(j, 0)]!;
        let ty = positions[px(i, 0) + 1]! - positions[px(j, 0) + 1]!;
        let tz = positions[px(i, 0) + 2]! - positions[px(j, 0) + 2]!;
        const l = Math.hypot(tx, ty, tz) || 1;
        tx /= l; ty /= l; tz /= l;
        for (let k = 0; k < R; k++) { const o = px(i, k); normals[o] = tx; normals[o + 1] = ty; normals[o + 2] = tz; }
        continue;
      }
      const openEnd = spec.flat === undefined && ((i === 0 && !spec.capStart) || (i === nRings - 1 && !spec.capEnd));
      if (openEnd) {
        // An open end that continues in another mesh (the head tube into the beak tube): the exact tube normal from the spline, so both meshes agree there.
        const T = splineTangent(spec.points, ringT[i]!);
        const a = ringBend[i]!;
        for (let k = 0; k < R; k++) {
          const th = (2 * Math.PI * k) / spec.radial;
          const cs = Math.cos(th);
          const sn = Math.sin(th);
          const d = [0, 1, 2].map((c) => cs * ringFrame[i * 6 + c]! + sn * ringFrame[i * 6 + 3 + c]! - ringSlope[i]! * T[c]!) as V3;
          const nn = unit(d);
          const o = px(i, k);
          normals[o] = nn[0];
          normals[o + 1] = nn[1] * Math.cos(a) - nn[2] * Math.sin(a);
          normals[o + 2] = nn[1] * Math.sin(a) + nn[2] * Math.cos(a);
        }
        continue;
      }
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(nRings - 1, i + 1);
      for (let k = 0; k < R; k++) {
        const kp = k === spec.radial ? 1 : k + 1;
        const km = k === 0 ? spec.radial - 1 : k - 1;
        const o = px(i, k);
        const dtx = positions[px(i, kp)]! - positions[px(i, km)]!;
        const dty = positions[px(i, kp) + 1]! - positions[px(i, km) + 1]!;
        const dtz = positions[px(i, kp) + 2]! - positions[px(i, km) + 2]!;
        const drx = positions[px(i1, k)]! - positions[px(i0, k)]!;
        const dry = positions[px(i1, k) + 1]! - positions[px(i0, k) + 1]!;
        const drz = positions[px(i1, k) + 2]! - positions[px(i0, k) + 2]!;
        let nx = dty * drz - dtz * dry;
        let ny = dtz * drx - dtx * drz;
        let nz = dtx * dry - dty * drx;
        let l = Math.hypot(nx, ny, nz);
        if (l < 1e-14) { // degenerate (pole neighbour on a closed edge): fall back to the radial direction
          nx = positions[o]! - ringCentres[i * 3]!; ny = positions[o + 1]! - ringCentres[i * 3 + 1]!; nz = positions[o + 2]! - ringCentres[i * 3 + 2]!;
          l = Math.hypot(nx, ny, nz) || 1;
        }
        normals[o] = nx / l; normals[o + 1] = ny / l; normals[o + 2] = nz / l;
      }
    }
  };

  const update = (bobY: number, bobZ: number): void => {
    for (let i = 0; i < nRings; i++) {
      const w = ringWeight[i]!;
      const dy = bobY * w;
      const dz = bobZ * w;
      for (let k = 0; k < R; k++) {
        const o = (i * R + k) * 3;
        positions[o] = rest[o]!;
        positions[o + 1] = rest[o + 1]! + dy;
        positions[o + 2] = rest[o + 2]! + dz;
      }
    }
    writeNormals();
  };
  update(0, 0);
  return { positions, normals, indices, counts, update, ringCentres, ringRadii, ringT, poleRings };
}

// ---- Surface queries (rest pose, no bend and no bob): where the eyes and the hackles sit ----

export interface RavenSurface {
  sdf(p: V3): number;
  // First surface hit along the ray (origin outside), or null. normal is the unit gradient.
  hit(origin: V3, dir: V3, maxT?: number): { p: V3; n: V3 } | null;
}

// The union of the spine tube (spheres along the rest rings) and the back-of-head ellipsoid. All in the part (head group) frame.
export function createRavenSurface(tube: TubeMesh, ellipsoid: { c: V3; r: V3 }): RavenSurface {
  const n = tube.ringRadii.length;
  const sdf = (p: V3): number => {
    let d = Infinity;
    for (let i = 0; i < n; i++) {
      const r = tube.ringRadii[i]!;
      if (r <= 0) continue;
      const e = Math.hypot(p[0] - tube.ringCentres[i * 3]!, p[1] - tube.ringCentres[i * 3 + 1]!, p[2] - tube.ringCentres[i * 3 + 2]!) - r;
      if (e < d) d = e;
    }
    const q = Math.hypot((p[0] - ellipsoid.c[0]) / ellipsoid.r[0], (p[1] - ellipsoid.c[1]) / ellipsoid.r[1], (p[2] - ellipsoid.c[2]) / ellipsoid.r[2]);
    return Math.min(d, (q - 1) * Math.min(ellipsoid.r[0], ellipsoid.r[1], ellipsoid.r[2]));
  };
  const grad = (p: V3): V3 => {
    const h = 1e-4;
    return unit([
      sdf([p[0] + h, p[1], p[2]]) - sdf([p[0] - h, p[1], p[2]]),
      sdf([p[0], p[1] + h, p[2]]) - sdf([p[0], p[1] - h, p[2]]),
      sdf([p[0], p[1], p[2] + h]) - sdf([p[0], p[1], p[2] - h]),
    ]);
  };
  const hit = (origin: V3, dir: V3, maxT = 100): { p: V3; n: V3 } | null => {
    const d = unit(dir);
    let t = 0;
    let prevT = 0;
    for (let s = 0; s < 400 && t < maxT; s++) {
      const p: V3 = [origin[0] + d[0] * t, origin[1] + d[1] * t, origin[2] + d[2] * t];
      const f = sdf(p);
      if (f < 1e-6) {
        // refine between prevT (outside) and t
        let lo = prevT;
        let hi = t;
        for (let b = 0; b < 30; b++) {
          const m = (lo + hi) / 2;
          const fm = sdf([origin[0] + d[0] * m, origin[1] + d[1] * m, origin[2] + d[2] * m]);
          if (fm > 0) lo = m; else hi = m;
        }
        const q: V3 = [origin[0] + d[0] * hi, origin[1] + d[1] * hi, origin[2] + d[2] * hi];
        return { p: q, n: grad(q) };
      }
      prevT = t;
      t += Math.max(f * 0.9, 1e-4);
    }
    return null;
  };
  return { sdf, hit };
}

// ---- Motion (PR #85), pure: the renderer owns the clock ----

export interface RavenPose {
  lift: number; // sin(1.28 t), for the contact shadow
  float: number; // height of the whole bird, in fresh units x amplitude
  rotZ: number;
  rotX: number;
  breath: number; // scale factor of x and z is 1 + breath, of y 1 + 0.32 breath
  blink: number; // 0 open .. 0.985 closed
  bobY: number; // fresh units
  bobZ: number;
  shadow: number; // contact shadow scale factor
}
export function ravenPose(t: number, amplitude: number): RavenPose {
  const a = amplitude;
  const lift = Math.sin(t * 1.28);
  const cycle = (t + 1.15) % 4.65;
  return {
    lift,
    float: (0.5 + 0.5 * lift) * RAVEN_FLOAT * a,
    rotZ: Math.sin(t * 0.91) * 0.018 * a,
    rotX: Math.sin(t * 0.78) * 0.009 * a,
    breath: Math.sin(t * 1.52) * 0.016 * a,
    blink: Math.min(1, a) * 0.985 * smoothstep01(0, 0.095, cycle) * (1 - smoothstep01(0.12, 0.27, cycle)),
    bobY: a * RAVEN_BOB.y * Math.sin(t * RAVEN_BOB.rate),
    bobZ: a * RAVEN_BOB.z * Math.sin(t * RAVEN_BOB.rate + RAVEN_BOB.phase),
    shadow: 1 - lift * 0.04 * a,
  };
}
// Renderer clock: accumulates elapsed time x speed in steps of at most 50 ms, so a changed speed never jumps the phase (as in PR #85).
export function advanceRavenTime(time: number, lastMs: number | null, nowMs: number, speed: number): number {
  return lastMs === null ? time : time + Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000)) * speed;
}
