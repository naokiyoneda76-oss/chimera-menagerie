import type { CreatureModel, HealthState } from '../types.ts';
import { tremorAmplitude } from './svg.ts';
import { fnv1a, mulberry32 } from '../creature/seed.ts';
import { LIGHT_PART_LIGHTNESS_DELTA, LIGHT_PART_SATURATION_DELTA } from '../creature/color-rules.ts';

// Pure, JSON-able description of the 3D creature. No three.js, no DOM, no clock,
// no randomness: the same model and health always give the same description.
// Units: ground plane is y = 0, +z faces the viewer, rotations are radians (XYZ).

export type Vec3 = [number, number, number];

export interface ScenePart {
  kind: 'sphere' | 'torus' | 'cylinder' | 'cone' | 'tube' | 'ring';
  name: string;
  // World position, or relative to headGroup.pivot when group === 'head'.
  position: Vec3;
  scale: Vec3;
  rotation: Vec3;
  color: string; // '#rrggbb'
  opacity: number;
  // Geometry extras: radius, tube, height, topTaper, innerRadius, outerRadius, ...
  params: Record<string, number>;
  // Present on head parts only. They are children of the head group.
  group?: 'head';
  // 'tube' only: centre line (3-4 points, headGroup-relative) for a Catmull-Rom curve.
  points?: Vec3[];
  // 'tube' only (L51, the one schema extension of v2.12): radius along the curve. t is the arc-length fraction
  // 0..1 (0 = first point); the renderer interpolates linearly between entries. Replaces radiusStart/radiusEnd when present.
  radiusProfile?: { t: number; radius: number }[];
}

export interface WiltDescription {
  saturationMult: number;
  lightnessDelta: number;
  lightnessFloor: number;
  headTilt: number; // radians, forward droop about the neck base
  bodyScale: Vec3; // factors applied after posture
}

export interface SceneDescription {
  wilted: boolean;
  // Pivot at the neck base (world). Head parts are positioned relative to it.
  // tilt is the wilt droop, a rotation about the x axis (positive = forward, toward the viewer).
  // baseTilt is the resting downward pitch of the head's long axis (radians), already baked into the head parts.
  headGroup: { pivot: Vec3; tilt: number; baseTilt: number };
  // null when fresh.
  wilt: WiltDescription | null;
  parts: ScenePart[];
  // axes: 'xyz' scales the body uniformly (fresh); 'xz' scales only the horizontal axes (wilted, L68: a lateral breath, the height stays).
  breathe: { periodSeconds: number; amplitude: number; axes: 'xyz' | 'xz' };
  tremorAmplitude: number;
  // Lighting parameters (consumed by three-renderer.ts). Key is the only shadow caster (PCFSoft).
  lighting: LightingDescription;
  // Fixed framing: nominal (unwilted, ripple-free) creature height. Identical for every health.
  framing: { height: number };
}

export interface LightingDescription {
  exposure: number; // renderer tone mapping exposure (L68)
  ambient: { sky: string; ground: string; intensity: number };
  key: { color: string; intensity: number; position: Vec3; shadow: 'PCF'; shadowRadius: number; shadowIntensity: number; shadowMapSize: number };
  fill: { color: string; intensity: number; position: Vec3 };
  rim: { color: string; intensity: number; position: Vec3 };
}

// L43: stronger frontal fill and ambient so dark creatures keep a readable face and a lit lower body.
// L45: ambient 1.25 to 1.35, key 1.9 to 1.7 and shadow radius 4 to 10 against hard shadows and a crushed lower body.
// L47: the "hat" seam on the octopus head was a lighting colour split (warm key over cool fill on a desaturated base),
// not a shape. All light colours are now near neutral, the shadow is weaker (intensity 0.55) and the key sits higher.
// L63 (v2.25): softer shadow (radius 10 to 14, intensity 0.55 to 0.45) and a lifted underside (hemisphere ground colour #2a3324 to #46513f,
// ambient intensity 1.0 to 1.1). Key, fill and rim are unchanged, so the wilted mood stays.
// L65 (v2.27): three 0.180 ignores shadow.radius for PCFSoftShadowMap on directional lights, so the radius 14 of L63 never took effect.
// The key light now uses PCFShadowMap (which honours radius), map 1024 to 2048 so the wider kernel does not band, radius 10, ambient 1.1 to 1.15.
// L67 (v2.28): hemisphere light (the scene's only ambient term) 1.15 to 1.3 (+0.15), shadow intensity 0.45 to 0.40, against a too-dark lower body.
// L68 (v2.29, Stage 1): the stage is now light, so the lights are re-set for it. Key #FFF1DC 2.0 (range 2.0 to 2.5; the lowest value, because the
// lighter hemisphere ground colour and the light ground already add much more light than before), hemisphere sky #F4FBFF / ground #A5C0AC 1.1
// (range 1.0 to 1.4; was 1.3 with ground #46513f), rim 0.5 (range 0.4 to 0.6; was 0.9), exposure 1.0 (range 1.0 to 1.1). Fill, positions and
// the shadow settings are unchanged. The values do not depend on health: a wilted creature is NOT lit darker.
// Positions are in units of (height / 3) relative to the creature centre.
export const LIGHTING: LightingDescription = {
  exposure: 1.0,
  ambient: { sky: '#f4fbff', ground: '#a5c0ac', intensity: 1.1 },
  key: { color: '#fff1dc', intensity: 2.0, position: [-2.5, 6.5, 3.5], shadow: 'PCF', shadowRadius: 10, shadowIntensity: 0.40, shadowMapSize: 2048 },
  fill: { color: '#e9e4d8', intensity: 1.25, position: [3, 1.5, 5] },
  rim: { color: '#d9e4d2', intensity: 0.5, position: [1, 3, -4] },
};

// L68 (v2.29): new wilted numbers. The old ones (saturation 0.45, lightness -0.10, droop 28 deg, body [1.06, 0.84, 1.04], breathing 4.5 s / 0.5%)
// read as dead; the new ones read as tired. Saturation x0.78 and lightness -4 points are uniform over the body; dark parts (pupil, nose, beak)
// still pass through the same floor as before (lightness never lowered below the floor), so they are not darkened.
export const WILT_SATURATION_MULT = 0.78;
export const WILT_LIGHTNESS_DELTA = 0.04;
export const WILT_LIGHTNESS_FLOOR = 0.45;
export type WiltSpecies = 'seahorse' | 'octopus' | 'owl' | 'raven' | 'koala' | 'butterfly' | 'bear';
export const WILT_DROOP_DEFAULT_DEG = 9;
// Forward head droop in degrees, per species (L68). Species without an entry use WILT_DROOP_DEFAULT_DEG.
export const WILT_DROOP_DEG: Readonly<Record<WiltSpecies, number>> = { seahorse: 7, octopus: 8, owl: 5, raven: 8, koala: 10, butterfly: 6, bear: 10 };
export const WILT_HEAD_TILT_RAD = (WILT_DROOP_DEFAULT_DEG * Math.PI) / 180; // the default droop, 9 degrees
export const WILT_LID_CLOSE_DEFAULT = 0.32;
// Share of the eye height covered by the lid when wilted, per species (L68): butterfly 25%, seahorse and raven 30%, the rest 35%, others 32%.
export const WILT_LID_CLOSE: Readonly<Record<WiltSpecies, number>> = { butterfly: 0.25, seahorse: 0.3, raven: 0.3, octopus: 0.35, owl: 0.35, koala: 0.35, bear: 0.35 };
// Gaze correction (L68): wilted pupils, irises and highlights move up on the eyeball by this angle, so the eyes do not look down with the head.
// Half of the droop, clamped to 3 to 6 degrees.
export const WILT_GAZE_MIN_DEG = 3;
export const WILT_GAZE_MAX_DEG = 6;
export const wiltGazeDeg = (droopDeg: number): number => Math.min(WILT_GAZE_MAX_DEG, Math.max(WILT_GAZE_MIN_DEG, droopDeg / 2));
// The wilted highlight keeps this share of the fresh highlight's contrast against the layer under it (L68; range 0.75 to 0.85).
export const WILT_HIGHLIGHT_STRENGTH = 0.8;
export const WILT_BODY_SCALE: Vec3 = [1.02, 0.95, 1.02];
export const WILT_EYE_SCALE_Y = 0.7; // L47: back from 0.5; the sleepy look comes from the lid part, not from squashing the eye
export const WILT_LID_RADIUS_MULT = 1.25; // lid sphere radius / eye radius (L63: 1.15 to 1.25 so the lid wraps the eye instead of reading as a separate ellipsoid)
export const WILT_LID_SCALE_Y = 0.4; // lid is squashed vertically
export const WILT_LID_EMBED = 0.3; // L67 (v2.28): share of the lid's thickness (its smaller extent, vertical or depth) sunk into the eyeball
// Sink distance toward the eye centre, in the same unit as the semi axes. The vertical position (and so the wilted coverage) is unchanged.
export const lidSink = (semiY: number, semiZ: number): number => WILT_LID_EMBED * 2 * Math.min(semiY, semiZ);
export const WILT_LID_OUT = 0.1; // lid centre outward of the eye centre, in eye radii
export const WILT_WARM_HUE_SHIFT_DEG = 15;
export const BREATHE_FRESH = { periodSeconds: 2.5, amplitude: 0.02, axes: 'xyz' } as const;
export const BREATHE_WILTED = { periodSeconds: 4.2, amplitude: 0.013, axes: 'xz' } as const; // L68: +-1.3% lateral, 4.2 s

// L68: which species a model is drawn as (same dispatch order as the head builders). null = the generic head.
export function wiltSpecies(model: CreatureModel): WiltSpecies | null {
  if (model.headFamily === 'Syngnathidae') return 'seahorse';
  if (isBear(model)) return 'bear';
  if (isKoala(model)) return 'koala';
  if (isOwl(model)) return 'owl';
  if (isRaven(model)) return 'raven';
  if (isButterfly(model)) return 'butterfly';
  if (model.headFamily === 'Octopodidae' || model.headFamily === 'Cephalopoda') return 'octopus';
  return null;
}
export const wiltDroopDeg = (model: CreatureModel): number => {
  const k = wiltSpecies(model);
  return k === null ? WILT_DROOP_DEFAULT_DEG : WILT_DROOP_DEG[k];
};
export const wiltLidClose = (model: CreatureModel): number => {
  const k = wiltSpecies(model);
  return k === null ? WILT_LID_CLOSE_DEFAULT : WILT_LID_CLOSE[k];
};

// Wilted lid placement (L68). The lid is an ellipsoid in front of (and partly sunk into) the eyeball. Along the eye's centre line the lid is
// in front where its front surface is ahead of the eyeball's; the lower edge of that region is the visible lid edge. `close` is the share of the
// eye height (top to bottom of the squashed eyeball) above that edge. Solves the lid centre height above the eye centre ("lift") for the edge,
// given: eye vertical and depth semi axes, lid vertical and depth semi axes, and the lid centre's depth offset from the eye centre (dz, usually
// negative: sunk). If the lid is too thin to reach the eyeball front at the edge, its depth semi axis is raised so the edge meets the lid at
// LID_EDGE_Q (a lid that merely grazes the eye would give a hair-thin, jagged edge). All values in one length unit.
const LID_EDGE_Q = 0.6; // sin of the lid surface angle at the edge: the lid's own half-height fraction there is sqrt(1 - v^2), with v = 0.8
export function lidSolve(close: number, eyeHy: number, eyeTz: number, lidHy: number, lidTz: number, dz: number): { lift: number; depth: number } {
  const yStar = eyeHy * (1 - 2 * close);
  const zb = eyeTz * Math.sqrt(Math.max(0, 1 - (yStar / eyeHy) ** 2));
  let depth = lidTz;
  let v = (zb - dz) / depth;
  const vMax = Math.sqrt(1 - LID_EDGE_Q * LID_EDGE_Q);
  if (v > vMax) {
    depth = (zb - dz) / vMax;
    v = vMax;
  }
  v = Math.max(-1, Math.min(1, v));
  return { lift: yStar + lidHy * Math.sqrt(1 - v * v), depth };
}

// ---- Seahorse: one continuous swept tube (fresh-seahorse port, design v2.32) ----
// The tail tip, tail coil, pear body, neck, head and tube snout are ONE variable-radius tube named 'body'. The spine control points are
// (x = facing, y = up, z = sideways, radius) in the units of the fresh-seahorse source; the scene frame is x = sideways, y = up, z = facing.
// Everything else (eyes, crown, mouth, spots, cheeks, smile, fin) is an accessory placed on that tube with the same surface function the
// renderer's tube follows, so details stay anchored when the spine leans, bends or is lifted.
export const SEAHORSE_HEIGHT_PER_BODY = 1.5715; // H / body height of a neutral seahorse (L50); the spine is scaled to this height
export const SEAHORSE_CROWN_SHADE = 0.92; // L53: crown lightness multiplier on top of headShade, so it blends into the skull
export const SEAHORSE_SPINE: readonly (readonly [number, number, number, number])[] = [
  // tail: tapering spiral curled under the body
  [0.30, -1.32, 0.05, 0.014], [0.43, -1.22, 0.05, 0.030], [0.62, -1.30, 0.04, 0.052], [0.66, -1.58, 0.03, 0.075],
  [0.32, -1.80, 0.02, 0.100], [-0.07, -1.69, 0.01, 0.130], [-0.17, -1.35, 0.0, 0.170],
  // pear body (widest low, narrowing upward)
  [-0.11, -1.09, 0.0, 0.420], [-0.05, -0.88, 0.0, 0.670], [0.0, -0.55, 0.0, 0.900], [0.0, -0.10, 0.0, 1.000], [0.0, 0.35, 0.0, 0.920], [-0.02, 0.80, 0.0, 0.720],
  // thick neck leaning back a little (index 13 is the neck base = the head group pivot)
  [-0.08, 1.20, 0.0, 0.540], [-0.17, 1.60, 0.0, 0.460], [-0.27, 2.00, 0.0, 0.420], [-0.28, 2.41, 0.0, 0.410],
  // neck rolls forward into the round head (index 17 on is the rigid head)
  [-0.09, 2.83, 0.0, 0.450], [0.19, 3.07, 0.0, 0.550], [0.54, 3.18, 0.0, 0.550], [1.04, 3.14, 0.0, 0.400],
  // tubular snout (the last three points are collinear)
  [1.30, 3.06, 0.0, 0.220], [1.55, 3.03, 0.0, 0.170], [1.80, 3.00, 0.0, 0.170], [2.00, 2.976, 0.0, 0.170],
];
const SPINE_N = SEAHORSE_SPINE.length - 1; // 24 intervals
export const SEAHORSE_LEAN_START = 7; // lean (posture) grows from here to the neck base; the tail stays on the ground
export const SEAHORSE_NECK_BASE = 13; // droop and head lift pivot
export const SEAHORSE_HEAD_START = 17; // from here on the head is rigid
export const SEAHORSE_FULLNESS_KNOTS: readonly [number, number, number, number] = [6, 9, 11, 14]; // fullness: 0 at 6, full from 9 to 11, 0 again at 14
export const SEAHORSE_SPINE_SEGMENTS = 192; // centre-line samples of the one profiled tube (8 per control interval); the renderer keeps its own ring count
const SEAHORSE_DEMO_BOTTOM = -1.9; // lowest point of the tail coil (centre y minus radius), source units
const SEAHORSE_DEMO_TOP = 3.95; // crown top, source units
export const SEAHORSE_DEMO_HEIGHT = SEAHORSE_DEMO_TOP - SEAHORSE_DEMO_BOTTOM;
export const SEAHORSE_EYE_INDEX = 19.3; // spine index of the eye centres
const SEAHORSE_EYE_THETA = (20 * Math.PI) / 180; // eye position around the head tube, from the face side
// The snout axis pitch of the rest spine (down), baked into the head: the description's headGroup.baseTilt.
export const SEAHORSE_SNOUT_PITCH_RAD = Math.atan2(SEAHORSE_SPINE[23]![1] - SEAHORSE_SPINE[24]![1], SEAHORSE_SPINE[24]![0] - SEAHORSE_SPINE[23]![0]);
// Tail sway region of the source motion (smoothstep from 1 at -1.48 to 0 at -0.94, source y).
const SEAHORSE_TAIL_SWAY_Y: readonly [number, number] = [-1.48, -0.94];

const sstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Monotone piecewise cubic Hermite interpolation (no overshoot between control radii).
function makePchip(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1]! - xs[i]!;
    d[i] = (ys[i + 1]! - ys[i]!) / h[i]!;
  }
  const edge = (h0: number, h1: number, d0: number, d1: number): number => {
    let s = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (Math.sign(s) !== Math.sign(d0)) s = 0;
    else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > 3 * Math.abs(d0)) s = 3 * d0;
    return s;
  };
  const m: number[] = new Array<number>(n).fill(0);
  m[0] = edge(h[0]!, h[1]!, d[0]!, d[1]!);
  m[n - 1] = edge(h[n - 2]!, h[n - 3]!, d[n - 2]!, d[n - 3]!);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1]! * d[i]! <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i]! + h[i - 1]!;
      const w2 = h[i]! + 2 * h[i - 1]!;
      m[i] = (w1 + w2) / (w1 / d[i - 1]! + w2 / d[i]!);
    }
  }
  return (x: number): number => {
    let k = 0;
    while (k < n - 2 && x > xs[k + 1]!) k++;
    const t = clamp01((x - xs[k]!) / h[k]!);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[k]! + (t3 - 2 * t2 + t) * h[k]! * m[k]! + (-2 * t3 + 3 * t2) * ys[k + 1]! + (t3 - t2) * h[k]! * m[k + 1]!;
  };
}
const spineRadius = makePchip(SEAHORSE_SPINE.map((_, i) => i / SPINE_N), SEAHORSE_SPINE.map((p) => p[3]));

const vsub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vadd = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const vdot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vnorm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
type Quat = [number, number, number, number]; // x, y, z, w
// Shortest rotation taking the unit vector a to the unit vector b.
function quatFromTo(a: Vec3, b: Vec3): Quat {
  let r = vdot(a, b) + 1;
  let q: Quat;
  if (r < 1e-6) {
    r = 0;
    q = Math.abs(a[0]) > Math.abs(a[2]) ? [-a[1], a[0], 0, r] : [0, -a[2], a[1], r];
  } else {
    const c = vcross(a, b);
    q = [c[0], c[1], c[2], r];
  }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
function rotateByQuat(q: Quat, v: Vec3): Vec3 {
  const u: Vec3 = [q[0], q[1], q[2]];
  const c = vcross(u, v);
  const t: Vec3 = [2 * c[0], 2 * c[1], 2 * c[2]];
  return vadd(vadd(v, t, q[3]), vcross(u, t));
}
// Euler angles in the order three.js uses for Mesh.rotation (XYZ).
function eulerFromQuat(q: Quat): Vec3 {
  const [x, y, z, w] = q;
  const m11 = 1 - 2 * (y * y + z * z);
  const m12 = 2 * (x * y - z * w);
  const m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z);
  const m23 = 2 * (y * z - x * w);
  const m32 = 2 * (y * z + x * w);
  const m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ey, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), ey, 0];
}

// The one coordinate change from the fresh-seahorse source (PR #83) to the scene: a proper rotation of -90 degrees about y (source +x, the
// snout, becomes scene +z, the facing direction; source +z becomes scene -x), one isotropic unit and a translation that puts the lowest
// point of the tail coil on the ground. Rotation + uniform scale + translation: the centripetal Catmull-Rom curve through the mapped knots is
// exactly the mapped source curve, and the radii scale by the same unit.
export const seahorseFromSource = (p: readonly number[], unit: number): Vec3 => [-p[2]! * unit, (p[1]! - SEAHORSE_DEMO_BOTTOM) * unit, p[0]! * unit];
// Arc-length divisions of three.js Curve (the renderer's CatmullRomCurve3 default), used to place the radius profile on the renderer's own map.
export const SEAHORSE_RENDER_ARC_DIVISIONS = 200;

export interface SeahorseSpineInput {
  unit: number; // scene units per source unit
  fullness: number; // weather body fullness: scales the middle radii (1 = the source radii), blended to the unchanged ends
  leanRad: number; // posture lean about z, grows from the body base to the neck base
  droopRad: number; // forward bend of the head-side spine about x through the neck base (0 fresh)
}
export interface SeahorseSpine {
  ctrl: Vec3[]; // control points in the scene frame
  pivot: Vec3; // the neck base
  radiusAt: (index: number) => number; // scene radius at a spine index (0 to 24)
  pointAt: (index: number) => Vec3;
  frameAt: (index: number) => { P: Vec3; T: Vec3; B: Vec3; N: Vec3; r: number };
  surface: (index: number, theta: number, lift?: number) => { pos: Vec3; normal: Vec3; T: Vec3 };
}

// Weather fullness response (visual correction): the source radii are the neutral baseline (a fullness of 1 is exactly the fresh-seahorse
// spine), and the weather only moves the middle radii 30% as far as the old body scale did, within a bounded deviation, so a full body stays
// a seahorse and does not turn into a pear. Monotonic in the input.
export const SEAHORSE_FULLNESS_RESPONSE = 0.3;
export const SEAHORSE_FULLNESS_DEVIATION: readonly [number, number] = [-0.3, 0.45]; // bounds of (input - 1) before the response factor
export const seahorseFullness = (input: number): number =>
  1 + SEAHORSE_FULLNESS_RESPONSE * Math.max(SEAHORSE_FULLNESS_DEVIATION[0], Math.min(SEAHORSE_FULLNESS_DEVIATION[1], input - 1));

// The fullness weight along the spine: 0 at the ends, 1 over the middle of the body.
export function seahorseFullnessWeight(index: number): number {
  const [a, b, c, d] = SEAHORSE_FULLNESS_KNOTS;
  return sstep(a, b, index) * (1 - sstep(c, d, index));
}

export function seahorseSpine(o: SeahorseSpineInput): SeahorseSpine {
  const s = o.unit;
  const ctrl: Vec3[] = SEAHORSE_SPINE.map(([x, y, z]): Vec3 => seahorseFromSource([x, y, z], s));
  // Posture lean: the segments of the spine above the body base are turned about z by an angle that grows smoothly with the index and then
  // stays (so the tangent angle itself ramps up to the posture angle, without overshoot); the tail below the body base stays on the ground.
  const rest = ctrl.map((p): Vec3 => [...p]);
  for (let i = SEAHORSE_LEAN_START + 1; i < ctrl.length; i++) {
    const a = o.leanRad * sstep(SEAHORSE_LEAN_START, SEAHORSE_NECK_BASE, i);
    const dx = rest[i]![0] - rest[i - 1]![0];
    const dy = rest[i]![1] - rest[i - 1]![1];
    const dz = rest[i]![2] - rest[i - 1]![2];
    ctrl[i] = [ctrl[i - 1]![0] + dx * Math.cos(a) - dy * Math.sin(a), ctrl[i - 1]![1] + dx * Math.sin(a) + dy * Math.cos(a), ctrl[i - 1]![2] + dz];
  }
  const pivot: Vec3 = [...ctrl[SEAHORSE_NECK_BASE]!];
  // Species droop: ONE smooth forward bend of the head-side spine about x from the neck base (positive = forward = nose down). The segment
  // angle grows from 0 at the neck base to the droop angle at the head, which then stays rigid; there is no second angle on the head group.
  const leaned = ctrl.map((p): Vec3 => [...p]);
  for (let i = SEAHORSE_NECK_BASE + 1; i < ctrl.length; i++) {
    const a = o.droopRad * sstep(SEAHORSE_NECK_BASE, SEAHORSE_HEAD_START, i);
    const dx = leaned[i]![0] - leaned[i - 1]![0];
    const dy = leaned[i]![1] - leaned[i - 1]![1];
    const dz = leaned[i]![2] - leaned[i - 1]![2];
    ctrl[i] = [ctrl[i - 1]![0] + dx, ctrl[i - 1]![1] + dy * Math.cos(a) - dz * Math.sin(a), ctrl[i - 1]![2] + dy * Math.sin(a) + dz * Math.cos(a)];
  }
  const pointAt = (index: number): Vec3 => crPoint(ctrl, Math.max(0, Math.min(SPINE_N, index)) / SPINE_N);
  const radiusAt = (index: number): number => spineRadius(Math.max(0, Math.min(SPINE_N, index)) / SPINE_N) * s * (1 + (o.fullness - 1) * seahorseFullnessWeight(index));
  const frameAt = (index: number): { P: Vec3; T: Vec3; B: Vec3; N: Vec3; r: number } => {
    const e = 0.02;
    const P = pointAt(index);
    const T = vnorm(vsub(pointAt(index + e), pointAt(index - e)));
    const L: Vec3 = [1, 0, 0];
    const B = vnorm(vadd(L, T, -vdot(T, L))); // sideways, toward +x
    const N = vcross(T, B); // toward the back and the top (the crest side)
    return { P, T, B, N, r: radiusAt(index) };
  };
  // Point and outward normal on the skin. theta 0: +x side (the face side), PI/2: crest (back/top), PI: -x side, -PI/2: throat/belly.
  const surface = (index: number, theta: number, lift = 0): { pos: Vec3; normal: Vec3; T: Vec3 } => {
    const f = frameAt(index);
    const e = 0.05;
    const ds = Math.hypot(...vsub(pointAt(index + e), pointAt(index - e))) || 1;
    const drds = (radiusAt(index + e) - radiusAt(index - e)) / ds;
    const radial = vadd([f.B[0] * Math.cos(theta), f.B[1] * Math.cos(theta), f.B[2] * Math.cos(theta)], f.N, Math.sin(theta));
    return { pos: vadd(f.P, radial, f.r + lift), normal: vnorm(vadd(radial, f.T, -drds)), T: f.T };
  };
  return { ctrl, pivot, radiusAt, pointAt, frameAt, surface };
}

// Scene scale of the spine from the posture (height) and the wilt squash; the weather bulk goes into the radii, not the height.
export function seahorseUnit(posture: CreatureModel['posture'], heightFactor: number): number {
  return (SEAHORSE_HEIGHT_PER_BODY * 2 * POSTURE_Y[posture] * heightFactor) / SEAHORSE_DEMO_HEIGHT;
}

interface SeahorseBuild {
  pivot: Vec3;
  maxBodyRadius: number; // widest scene radius of the body
  bodyCenterY: number; // scene height of the widest point
}

function buildSeahorse(
  add: AddPart, col: (hex: string) => string, model: CreatureModel,
  o: SeahorseSpineInput & { k: number; wilted: boolean; close: number; droopDeg: number },
): SeahorseBuild {
  const s = o.unit;
  const sp = seahorseSpine(o);
  const { pivot } = sp;
  const body = model.palettes.body;
  const head = model.palettes.head;
  const k = o.k;
  const head3 = { group: 'head' as const };
  const hp = (w: Vec3): Vec3 => [w[0] - pivot[0], w[1] - pivot[1], w[2] - pivot[2]]; // world point to head group coordinates
  const surf = col(body.primary); // one palette-derived colour for the continuous surface

  // --- The continuous tube. Its centre line is the 25 control knots themselves (the renderer's centripetal CatmullRomCurve3 through them IS the
  // source curve, not a second Catmull-Rom through resampled points). The radius profile is the source PCHIP evaluated at the curve parameter
  // of each of the renderer's 200 arc-length divisions, keyed by that division's arc-length fraction, so the renderer's getPointAt(f) and its
  // profile lookup at f refer to the same curve parameter. The mesh factor k (the old body horizontal scale, uniform) is divided out.
  const DIV = SEAHORSE_RENDER_ARC_DIVISIONS;
  const cum: number[] = [0];
  let prev = sp.pointAt(0);
  for (let j = 1; j <= DIV; j++) {
    const q = sp.pointAt((j / DIV) * SPINE_N);
    cum.push(cum[j - 1]! + Math.hypot(...vsub(q, prev)));
    prev = q;
  }
  const total = cum[DIV]!;
  const rad = cum.map((_, j) => sp.radiusAt((j / DIV) * SPINE_N));
  const maxR = Math.max(...rad);
  const bodyMaxR = Math.max(...Array.from({ length: 21 }, (_, i) => sp.radiusAt(7 + i * 0.25)));
  add({
    kind: 'tube', name: 'body', position: v3(0, 0, 0), scale: v3(k, k, k), rotation: v3(0, 0, 0), color: surf,
    params: {
      radius: r4(maxR / k),
      // Plain numbers for the renderer's idle motion and head lift (world units, before the factor k). No time state.
      spineUnit: Math.round(s * 1e9) / 1e9, // full precision: it is the one isotropic unit of the source mapping
      tailSwayY0: r4((SEAHORSE_TAIL_SWAY_Y[0] - SEAHORSE_DEMO_BOTTOM) * s), tailSwayY1: r4((SEAHORSE_TAIL_SWAY_Y[1] - SEAHORSE_DEMO_BOTTOM) * s),
      headRampY1: r4(sp.pointAt(SEAHORSE_HEAD_START - 1)[1]), demoBottom: SEAHORSE_DEMO_BOTTOM,
    },
    radiusProfile: rad.map((r, j) => ({ t: j === DIV ? 1 : Math.round((cum[j]! / total) * 1e6) / 1e6, radius: Math.round((r / k) * 1e6) / 1e6 })),
    points: sp.ctrl.map((p) => [Math.round((p[0] / k) * 1e6) / 1e6 + 0, Math.round((p[1] / k) * 1e6) / 1e6 + 0, Math.round((p[2] / k) * 1e6) / 1e6 + 0] as Vec3),
  });

  // --- Eyes: layered (eyeball, ring, iris, pupil, two highlights), on the skin at the eye index, normal turned a little toward the front.
  const eyeR = 0.21 * s;
  const eyeCenters: Vec3[] = [];
  const wy = o.wilted ? WILT_EYE_SCALE_Y : 1;
  const gaze = o.wilted ? (wiltGazeDeg(o.droopDeg) * Math.PI) / 180 : 0;
  for (const side of [-1, 1]) {
    const theta = side > 0 ? SEAHORSE_EYE_THETA : Math.PI - SEAHORSE_EYE_THETA;
    const sf = sp.surface(SEAHORSE_EYE_INDEX, theta, -0.045 * s);
    const n = vnorm(vadd(sf.normal, sf.T, 0.3));
    const q = quatFromTo([0, 0, 1], n);
    const rot = v3(...eulerFromQuat(q));
    const c = sf.pos;
    eyeCenters.push(c);
    const nm = side < 0 ? 'left' : 'right';
    const at = (lx: number, ly: number, lz: number): Vec3 => v3(...hp(vadd(c, rotateByQuat(q, [lx * s, ly * s, lz * s]))));
    const layer = (name: string, radius: number, sc: Vec3, off: Vec3, color: string): void => {
      add({ kind: 'sphere', name, position: at(off[0], off[1], off[2]), scale: v3(sc[0], sc[1] * wy, sc[2]), rotation: rot, color, params: { radius: r4(radius * s) }, ...head3 });
    };
    const iris = col(headShade(head.secondary));
    const ringTone = col(headShade(headShade(head.secondary)));
    const lift = Math.sin(gaze) * 0.21; // wilted: iris and pupil move up on the eyeball, along the eye's own up axis
    layer(`eye-${nm}`, 0.21, [1, 1, 0.62], [0, 0, 0], col(EYE_BALL_COLOR));
    layer(`eye-ring-${nm}`, 0.15, [0.97, 0.97, 0.42], [0, 0, 0.077], ringTone);
    layer(`eye-iris-${nm}`, 0.15, [0.82, 0.82, 0.47], [0, lift, 0.083], iris);
    layer(`eye-pupil-${nm}`, 0.083, [1, 1, 0.5], [0, lift, 0.1], col(EYE_COLOR));
    const hiTone = o.wilted ? mixHex(col(EYE_COLOR), EYE_HIGHLIGHT_COLOR, WILT_HIGHLIGHT_STRENGTH) : EYE_HIGHLIGHT_COLOR;
    layer(`eye-highlight-${nm}`, 0.036, [1, 1, 1], [0.055, o.wilted ? -0.02 : 0.065, 0.14], hiTone);
    layer(`eye-highlight-b-${nm}`, 0.02, [1, 1, 1], [-0.05, o.wilted ? -0.06 : -0.055, 0.135], hiTone);
    if (o.wilted) {
      // L68: lid height and depth from the closure target (lidSolve); lid on the eye's own axes (depth = the eye normal).
      const lidHy = WILT_LID_RADIUS_MULT * eyeR * WILT_LID_SCALE_Y;
      const lidOut = WILT_LID_OUT * eyeR - lidSink(lidHy, WILT_LID_RADIUS_MULT * 0.13 * s);
      const sol = lidSolve(o.close, eyeR * WILT_EYE_SCALE_Y, 0.13 * s, lidHy, 0.55 * WILT_LID_RADIUS_MULT * eyeR, lidOut);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: v3(...hp(vadd(c, rotateByQuat(q, [0, sol.lift, lidOut])))),
        scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * eyeR)), rotation: rot, color: surf,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
  }

  // --- Mouth: a rolled lip, a dark inner wall and a floor cap the open end of the snout tube.
  const end = sp.frameAt(SPINE_N);
  const R = end.r;
  const zq = quatFromTo([0, 0, 1], end.T);
  const yq = quatFromTo([0, 1, 0], end.T);
  const inner = col(mouthInnerColor(body.primary));
  add({
    kind: 'torus', name: 'snout-lip', position: v3(...hp(vadd(end.P, end.T, 0.005 * s))), scale: v3(1, 1, 1), rotation: v3(...eulerFromQuat(zq)),
    color: surf, params: { radius: r4(0.88 * R), tube: r4(0.14 * R) }, ...head3,
  });
  add({
    kind: 'tube', name: 'snout-inner', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: inner,
    params: { radius: r4(0.76 * R) }, radiusProfile: [{ t: 0, radius: r4(0.76 * R) }, { t: 1, radius: r4(0.7 * R) }],
    points: [hp(vadd(end.P, end.T, 0.003 * s)), hp(vadd(end.P, end.T, -0.35 * R)), hp(vadd(end.P, end.T, -0.7 * R))].map((p) => v3(p[0], p[1], p[2])), ...head3,
  });
  add({
    kind: 'cylinder', name: 'snout-floor', position: v3(...hp(vadd(end.P, end.T, -0.72 * R))), scale: v3(1, 1, 1), rotation: v3(...eulerFromQuat(yq)),
    color: inner, params: { radiusTop: r4(0.74 * R), radiusBottom: r4(0.74 * R), height: r4(0.04 * R) }, ...head3,
  });

  // --- Crown: five round-tipped knobs along the crest line and a low ridge.
  const shade = col(crownShade(body.primary));
  const knobs: readonly (readonly [number, number, number])[] = [[19.6, 0.125, 0.15], [19.0, 0.14, 0.2], [18.35, 0.13, 0.22], [17.65, 0.115, 0.2], [16.85, 0.1, 0.17]];
  knobs.forEach(([idx, size, len], i) => {
    const sf = sp.surface(idx, Math.PI / 2, -0.07 * s);
    const dir = vnorm(vadd(sf.normal, sf.T, -0.3));
    const tip = vadd(sf.pos, dir, len * s);
    const base = vadd(sf.pos, dir, -0.05 * s);
    const mid: Vec3 = [(base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2, (base[2] + tip[2]) / 2];
    add({
      kind: 'cylinder', name: `crest-stem-${i}`, position: v3(...hp(mid)), scale: v3(1, 1, 1), rotation: v3(...eulerFromQuat(quatFromTo([0, 1, 0], dir))),
      color: shade, params: { radiusTop: r4(size * 0.55 * s), radiusBottom: r4(size * 0.8 * s), height: r4((len + 0.05) * s) }, ...head3,
    });
    add({ kind: 'sphere', name: `crest-${i}`, position: v3(...hp(tip)), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: shade, params: { radius: r4(size * 0.85 * s) }, ...head3 });
  });
  const ridge: Vec3[] = [];
  for (let q = 0; q <= 8; q++) ridge.push(hp(sp.surface(20 - (20 - 16.5) * (q / 8), Math.PI / 2, -0.03 * s).pos));
  add({
    kind: 'tube', name: 'crest-ridge', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: shade,
    params: { radius: r4(0.05 * s) }, points: ridge.map((p) => v3(p[0], p[1], p[2])), ...head3,
  });

  // --- Smile (a thin tube on each cheek). No cheek blush: head.secondary can be any hue (lime for Tokyo) and read as a stain on the skin.
  const smileSpec: readonly (readonly [number, number])[] = [[21.3, -6], [20.6, -11], [20.0, -19], [19.55, -24], [19.2, -17]];
  for (const side of [-1, 1]) {
    const smile = smileSpec.map(([idx, deg]) => {
      const th = (deg * Math.PI) / 180;
      return v3(...hp(sp.surface(idx, side > 0 ? th : Math.PI - th, 0.004 * s).pos));
    });
    add({
      kind: 'tube', name: side < 0 ? 'smile-left' : 'smile-right', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(headShade(headShade(head.primary))),
      params: { radius: r4(0.02 * s) }, points: smile, ...head3,
    });
  }

  // --- Spots: pale dots on the body (world group) and on the head (head group), deterministic.
  const rnd = mulberry32(7);
  const spots: { pos: Vec3; rad: number }[] = [];
  const dot = col(lightPartTone(body.primary));
  const place = (count: number, i0: number, i1: number, r0: number, r1: number, grouped: boolean, tag: string): void => {
    let guard = 0;
    let made = 0;
    while (made < count && guard++ < 400) {
      const idx = i0 + (i1 - i0) * rnd();
      const theta = rnd() * Math.PI * 2;
      const rd = (r0 + (r1 - r0) * rnd()) * s;
      const sf = sp.surface(idx, theta);
      if (eyeCenters.some((c) => Math.hypot(...vsub(c, sf.pos)) < 0.42 * s)) continue;
      if (spots.some((p) => Math.hypot(...vsub(p.pos, sf.pos)) < (p.rad + rd) * 1.15)) continue;
      spots.push({ pos: sf.pos, rad: rd });
      add({
        kind: 'sphere', name: `spot-${tag}-${made}`, position: grouped ? v3(...hp(sf.pos)) : v3(...sf.pos), scale: v3(1, 1, 0.2),
        rotation: v3(...eulerFromQuat(quatFromTo([0, 0, 1], sf.normal))), color: dot, params: { radius: r4(rd) }, ...(grouped ? head3 : {}),
      });
      made++;
    }
  };
  place(14, 8.6, 12.0, 0.07, 0.17, false, 'body');
  place(6, 17.4, 19.2, 0.04, 0.075, true, 'head');

  return { pivot, maxBodyRadius: bodyMaxR, bodyCenterY: sp.pointAt(10)[1] };
}

// ---- Seahorse presentation helpers (pure, the time is an argument): used by three-renderer.ts, never by the description ----
// Idle motion of the fresh-seahorse source (breathing, sway, float, blink) and its rates. Nothing here is stored in the scene description.
export interface MotionRates { speed: number; amplitude: number }
export const MOTION_FRESH: MotionRates = { speed: 1, amplitude: 1 };
export const MOTION_WILTED: MotionRates = { speed: 0.55, amplitude: 0.35 };
export const motionRates = (wilted: boolean): MotionRates => ({ ...(wilted ? MOTION_WILTED : MOTION_FRESH) });
// Source-style limits: speed 0 to 3, amplitude 0 to 2 (0 under reduced motion).
export function clampMotion(next: Partial<MotionRates>, current: MotionRates, maxAmplitude = 2): MotionRates {
  const c = (x: number | undefined, hi: number, old: number): number => (x === undefined || !Number.isFinite(x) ? old : Math.max(0, Math.min(hi, x)));
  return { speed: c(next.speed, 3, current.speed), amplitude: c(next.amplitude, maxAmplitude, current.amplitude) };
}
// Advance the motion clock: a frame step is capped at 50 ms and scaled by the speed (so a speed change keeps the phase).
export const advanceMotionTime = (time: number, dtSeconds: number, speed: number): number => time + Math.max(0, Math.min(0.05, dtSeconds)) * speed;
export interface IdlePose { floatY: number; rotZ: number; rotX: number; breath: number; blink: number; shadow: number }
// All values are absolute functions of (time, amplitude): nothing accumulates. unit = scene units per source unit.
export function seahorseIdle(time: number, amplitude: number, unit: number): IdlePose {
  const lift = Math.sin(time * 1.12);
  const cycle = (time + 1.15) % 4.65;
  return {
    floatY: lift * 0.11 * unit * amplitude,
    rotZ: Math.sin(time * 0.91) * 0.018 * amplitude,
    rotX: Math.sin(time * 0.78) * 0.009 * amplitude,
    breath: Math.sin(time * 1.52) * 0.016 * amplitude,
    blink: Math.min(1, amplitude) * 0.985 * sstep(0, 0.095, cycle) * (1 - sstep(0.12, 0.27, cycle)),
    shadow: 1 - lift * 0.04 * amplitude,
  };
}
export interface SpineMotion {
  factor: number; // the mesh factor k (mesh positions are divided by it)
  unit: number; bottom: number; tailY0: number; tailY1: number;
  pivot: Vec3; rampY1: number;
}
// The deformation inputs of the continuous body tube, from the description (null when the body is not a swept spine).
export function spineMotionOf(body: ScenePart | undefined, pivot: Vec3): SpineMotion | null {
  if (body === undefined || body.kind !== 'tube' || body.params.spineUnit === undefined) return null;
  return {
    factor: body.scale[0], unit: body.params.spineUnit, bottom: body.params.demoBottom ?? SEAHORSE_DEMO_BOTTOM,
    tailY0: body.params.tailSwayY0 ?? 0, tailY1: body.params.tailSwayY1 ?? 0, pivot, rampY1: body.params.headRampY1 ?? pivot[1],
  };
}
// Deform the rest positions (mesh coordinates, x y z per vertex) into `out`: the tail sways with the source's travelling wave, and the
// head-side spine is rotated about the neck base by -headLift (the L70 head lift), weighted 0 at the neck base to 1 at the head, so
// the skin follows the head group's adornments. Pure and absolute: `out` depends only on (rest, time, amplitude, headLift).
export function deformSeahorseSpine(rest: ArrayLike<number>, out: { [i: number]: number }, m: SpineMotion, time: number, amplitude: number, headLift: number): void {
  const k = m.factor;
  for (let i = 0; i + 2 < rest.length; i += 3) {
    let x = rest[i]! * k;
    let y = rest[i + 1]! * k;
    let z = rest[i + 2]! * k;
    const tail = 1 - sstep(m.tailY0, m.tailY1, y);
    if (tail > 0 && amplitude !== 0) {
      const wave = time * 1.9 + (y / m.unit + m.bottom) * 2.9;
      x += amplitude * tail * 0.21 * m.unit * Math.sin(wave + z / m.unit);
      z += amplitude * tail * 0.035 * m.unit * Math.cos(wave);
    }
    const w = headLift === 0 ? 0 : sstep(m.pivot[1], m.rampY1, y);
    if (w > 0) {
      const ang = -headLift * w;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const dy = y - m.pivot[1];
      const dz = z - m.pivot[2];
      y = m.pivot[1] + dy * ca - dz * sa;
      z = m.pivot[2] + dy * sa + dz * ca;
    }
    out[i] = x / k;
    out[i + 1] = y / k;
    out[i + 2] = z / k;
  }
}
const EYE_BALL_COLOR = '#e9e6dc';

export const HEAD_WIDTH_RATIO = 0.4335; // head width / body width (L40: 0.51 x 0.85, skull radius 15% smaller)
export const NECK_RADIUS_RATIO = 0.1; // of body height
export const NECK_ROOT_SINK = 0.06; // neck base sits this fraction of body height inside the body top
export const EGG_TOP_TAPER = 0.14;
export const EGG_BOTTOM_FULL = 0.06;
export const EYE_RADIUS_RATIO = 0.04; // eye diameter 0.08 of body height (L40, target image)
export const EYE_HIGHLIGHT_RADIUS_RATIO = 0.3; // of the eye radius

interface HeadShape {
  stretch: number; // skull length / width
  tilt: number; // downward pitch of the skull long axis
  conn: readonly [number, number]; // neck connection (y, z) in skull-local head radii
  endY: number; // neck end height above neckLen, head radii
  endZ: number; // neck end forward offset, head radii
}
const DEFAULT_HEAD_SHAPE: HeadShape = { stretch: 1, tilt: 0, conn: [-0.7, 0], endY: 0.3, endZ: 0.03 };
const HEAD_SHAPES: Record<string, HeadShape> = {
  Mammalia: { stretch: 1.15, tilt: 0.12, conn: [-0.7, -0.2], endY: 0.3, endZ: 0.03 },
  Aves: { stretch: 1.12, tilt: 0.14, conn: [-0.7, -0.2], endY: 0.3, endZ: 0.03 },
};

// Ripple count by earthquake strength (aura.size, 0.3 to 1): below 0.35 none, then 1, 2, 3.
export const RIPPLE_BANDS: readonly number[] = [0.35, 0.5, 0.75];
const WILT_HUE_FADE_DEG = 15;
// The fixed stage shows height / STAGE_FILL / 2 on each side of the creature (see three-renderer.ts).
// Ripples are scaled down so the outermost ring stays within RIPPLE_STAGE_FRACTION of that.
export const STAGE_FILL = 0.8;
export const RIPPLE_STAGE_FRACTION = 0.9;
export const RIPPLE_LIGHTNESS_MULT = 1.15; // L45: ripples about 15% lighter for contrast with the background
const RIPPLE_COLD = '#8a7a3a';
const RIPPLE_HOT = '#d4aa4a';

const POSTURE_Y = { upright: 1.1, neutral: 1.0, hunched: 0.85 } as const;
const POSTURE_X = { upright: 1, neutral: 1, hunched: 1.07 } as const;
const EYE_COLOR = '#10161a';
const EYE_HIGHLIGHT_COLOR = '#ffffff';

const r4 = (x: number): number => Math.round(x * 10000) / 10000 + 0; // + 0: no negative zero (JSON turns it into 0)
const v3 = (x: number, y: number, z: number): Vec3 => [r4(x), r4(y), r4(z)];
// Same-hue darker shade of the head primary, for the crest knobs (secondary floats off the head).
export function headShade(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, l * HEAD_SHADE_LIGHTNESS);
}
const HEAD_SHADE_LIGHTNESS = 0.7;
// L53: the crown is headShade with lightness x0.92, so it blends into the skull.
export function crownShade(primary: string): string {
  const [h, s, l] = rgbToHsl(headShade(primary));
  return hslToRgb(h, s, l * SEAHORSE_CROWN_SHADE);
}
const HEAD_TINT_LIGHTNESS = 1.5; // octopus suckers: same hue, lighter (L47: 1.35 to 1.5)
export const LEG_FOOT_SCALE = 1.15; // L63: foot radius x1.15 (0.13 to 0.1495 x bulk) for a firmer ground contact
export const LEG_FOOT_SQUASH = 0.5; // L45: foot sphere y scale; it rests on the ground (centre at footR x squash)

// ---- Octopus head and arms, rebuilt (L55, design v2.16) ----
// Spec frame: H = full height of the creature (ground to crown top). X = left/right, Y = up, Z = front (+z faces the default camera,
// the same scene frame as everything else here), so spec (X, Y, Z) is scene (x, y, z). The head group is anchored at the neck base.
// The body (weather) is shared by all species and is NOT shrunk: H is derived from it, so the body top sits at OCTOPUS_BODY_TOP_PER_H of H.
export const OCTOPUS_BODY_TOP_PER_H = 0.6;
export const OCTOPUS_MANTLE = { c: [0, 0.79, 0], r: [0.235, 0.21, 0.2] } as const; // centre and semi-axes (X, Y, Z), in H
export const OCTOPUS_MANTLE_LOWER = { c: [0, 0.65, 0], r: [0.17, 0.085, 0.15] } as const; // same colour, widens the arm root
export const OCTOPUS_TILT_RAD = (3 * Math.PI) / 180; // nearly upright (allowed 0 to 5 degrees)
export const OCTOPUS_SIPHON = { x: 0.95, y: 0.1, z: -0.35, radius: 0.14, height: 0.4 } as const; // L45 siphon, in mantle X radii (unchanged proportions)
// Eyes: centre at +-x, y; z is on the mantle front surface. Layers are semi-axes (width, height, thickness) in H
// (the spec widths and diameters are full sizes: ball 0.085 x 0.075, iris D 0.055, pupil D 0.036, highlight D 0.010).
export const OCTOPUS_EYE = {
  x: 0.105, y: 0.755, yaw: (20 * Math.PI) / 180, // yaw: eye normal turned outward from the front (allowed 15 to 25 degrees)
  ball: [0.0425, 0.0375, 0.022], iris: [0.0275, 0.0275, 0.01], pupil: [0.018, 0.018, 0.008], highlight: 0.005,
} as const;
// Lid: a flat ellipsoid in the head colour over the eye. Lift = lid centre above the eye centre, in H. Fresh covers the top 10 to 15% of the
// eye; wilted: from the species closure target (L68, lidSolve).
export const OCTOPUS_LID = { semi: [0.051, 0.0435, 0.026], liftFresh: 0.0625 } as const; // L68: the wilted lift now comes from lidSolve
export type OctopusPair = 'A' | 'B' | 'C' | 'D';
// arm-0..7 in this order; even index = left (x < 0), odd = right. Four mirror pairs.
export const OCTOPUS_ARM_PAIRS: readonly OctopusPair[] = ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D'];
export const OCTOPUS_ARM_COUNT = 8;
// Centre-line control points of the right arm in H (the left arm mirrors x); belly = outward direction of the sucker side (right arm).
// A: out to the side, a slight dip, then the tip curls up. B: hangs at the front centre. C: hangs at the front outside, flaring out.
// D: from the back out to the side, hangs short of the A reach.
export const OCTOPUS_ARM_SPEC: Record<OctopusPair, { pts: readonly Vec3[]; belly: Vec3; suckers: number }> = {
  A: { pts: [[0.17, 0.65, 0.02], [0.28, 0.6, 0.03], [0.38, 0.63, 0.04], [0.42, 0.71, 0.05], [0.43, 0.8, 0.055]], belly: [-0.4, 0.9, 0.15], suckers: 5 },
  B: { pts: [[0.08, 0.64, 0.13], [0.12, 0.54, 0.19], [0.17, 0.43, 0.24], [0.18, 0.32, 0.25]], belly: [0.15, 0, 1], suckers: 7 },
  C: { pts: [[0.15, 0.65, 0.1], [0.23, 0.54, 0.16], [0.3, 0.44, 0.19], [0.33, 0.34, 0.17]], belly: [0.5, 0, 0.85], suckers: 7 },
  D: { pts: [[0.12, 0.65, -0.1], [0.22, 0.56, -0.15], [0.31, 0.49, -0.12], [0.36, 0.42, -0.06]], belly: [-0.4, -0.6, 0.5], suckers: 0 },
};
export const OCTOPUS_ARM_PROFILE: readonly { t: number; radius: number }[] = [{ t: 0, radius: 0.07 }, { t: 0.5, radius: 0.05 }, { t: 1, radius: 0.0175 }];
export const OCTOPUS_ROOT_OVERLAP = 0.035; // arm root sits this deep inside the lower mantle ellipsoid, in H (allowed 0.025 to 0.045)
// Suckers: one row on the belly side, three parts each (base disc, rim torus, recessed centre dish), sizes in H at the root end.
export const OCTOPUS_SUCKER = { base: 0.025, baseHeight: 0.006, rim: 0.017, rimTube: 0.008, dish: 0.01, dishHeight: 0.004 } as const;
export const OCTOPUS_SUCKER_SPACING: readonly [number, number] = [0.048, 0.06]; // along the arm
export const OCTOPUS_SUCKER_RANGE: readonly [number, number] = [0.15, 0.9]; // arc-length fraction of the arm
export const OCTOPUS_SUCKER_TIP_SHRINK = 0.6; // last sucker / first sucker size
// Belly strip: a thin tube along the belly, 60% of the local arm diameter, mostly embedded; suckers sit on it.
export const OCTOPUS_STRIP_WIDTH = 0.6;
export const OCTOPUS_STRIP_RANGE: readonly [number, number] = [0.1, 0.95]; // arc-length fraction of the arm

export function headTint(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, Math.min(0.88, l * HEAD_TINT_LIGHTNESS + 0.08));
}
// L69 (v2.30): light parts (owl facial disc and chest, bear and koala inner ear, bear muzzle) are the head primary with lightness
// +16 points and saturation -15 points (rule ranges: +12 to +20 and -10 to -20). The octopus suckers keep headTint (species exception).
export function lightPartTone(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, clamp01(s + LIGHT_PART_SATURATION_DELTA / 100), clamp01(l + LIGHT_PART_LIGHTNESS_DELTA / 100));
}
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

function channels(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function toHex(c: [number, number, number]): string {
  return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function rgbToHsl(hex: string): [number, number, number] {
  const [r, g, b] = channels(hex).map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const sector: [number, number, number][] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]];
  const [r1, g1, b1] = sector[Math.min(5, Math.floor(hp))] as [number, number, number];
  const m = l - c / 2;
  return toHex([(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255]);
}

// Wilt colour: HSL correction after the base colour. Saturation x0.78, lightness
// -4 points (L68; was x0.45 and -10) but never raised toward the 45% floor, hue kept. Warm hues (345..60 deg)
// shift toward yellow-green (75 deg) by at most 15 deg so they never turn brown.
export function wiltColor(hex: string): string {
  const [h, s, l] = rgbToHsl(hex);
  const hw = h >= 345 ? h - 360 : h;
  // Full shift in the middle of the warm range, fading linearly to zero at both edges (-15 and 60 deg)
  // so nearby base hues never wilt to visibly different hues.
  const fade = hw < 60 ? Math.max(0, Math.min(1, (hw + 15) / WILT_HUE_FADE_DEG, (60 - hw) / WILT_HUE_FADE_DEG)) : 0;
  const shift = Math.min(WILT_WARM_HUE_SHIFT_DEG, 75 - hw) * fade;
  const l2 = Math.max(l - WILT_LIGHTNESS_DELTA, Math.min(l, WILT_LIGHTNESS_FLOOR));
  return hslToRgb(hw + shift, s * WILT_SATURATION_MULT, l2);
}

function mixHex(a: string, b: string, t: number): string {
  const ca = channels(a);
  const cb = channels(b);
  return toHex([0, 1, 2].map((i) => (ca[i] as number) + ((cb[i] as number) - (ca[i] as number)) * t) as [number, number, number]);
}

function rippleBright(hex: string): string {
  const [h, s, l] = rgbToHsl(hex);
  return hslToRgb(h, s, Math.min(0.9, l * RIPPLE_LIGHTNESS_MULT));
}

function rippleCount(size: number): number {
  return RIPPLE_BANDS.filter((edge) => size >= edge).length;
}

// Uniform Catmull-Rom (end points doubled) through any number of points: position and tangent at t in [0, 1].
export function sampleCurve(pts: Vec3[], t: number): [Vec3, Vec3] {
  const n = pts.length - 1;
  const seg = Math.min(n - 1, Math.floor(t * n));
  const u = t * n - seg;
  const q = [pts[Math.max(0, seg - 1)], pts[seg], pts[seg + 1], pts[Math.min(n, seg + 2)]] as Vec3[];
  const f = (k: number, i: number): number => {
    const [a, b, c, d] = [q[0]![i]!, q[1]![i]!, q[2]![i]!, q[3]![i]!];
    return k === 0
      ? 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u ** 3)
      : 0.5 * ((-a + c) + 2 * (2 * a - 5 * b + 4 * c - d) * u + 3 * (-a + 3 * b - 3 * c + d) * u * u);
  };
  return [[f(0, 0), f(0, 1), f(0, 2)], [f(1, 0), f(1, 1), f(1, 2)]];
}

type AddPart = (p: Omit<ScenePart, 'opacity' | 'params'> & { opacity?: number; params?: Record<string, number> }) => void;

// Warm colour for the inside of the mouth: lightness midway between the head shade and that shade darkened once more (L52, was the darker one), hue pulled halfway toward orange.
export function mouthInnerColor(primary: string): string {
  const [h, s, l2] = rgbToHsl(headShade(headShade(primary)));
  const l = (l2 + rgbToHsl(headShade(primary))[2]) / 2; // L52: midway between the head shade and the old darker tone, so the opening is not a dark disc
  const d = ((20 - h + 540) % 360) - 180; // shortest signed hue distance toward 20 degrees
  return hslToRgb(h + d * 0.5, Math.max(s, 0.35), l);
}

function profileAt(profile: { t: number; radius: number }[], t: number): number {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (t <= b.t) return a.radius + ((b.radius - a.radius) * (t - a.t)) / (b.t - a.t || 1);
  }
  return profile[profile.length - 1]!.radius;
}

// Catmull-Rom curve exactly as three.js CatmullRomCurve3 (centripetal, mirrored end points) builds it, with an arc-length table, so
// suckers and the belly strip are placed on the curve the renderer actually draws.
function crPoint(pts: readonly Vec3[], u: number): Vec3 {
  const l = pts.length;
  const p = (l - 1) * u;
  let i = Math.floor(p);
  let w = p - i;
  if (w === 0 && i === l - 1) {
    i = l - 2;
    w = 1;
  }
  const p1 = pts[i]!;
  const p2 = pts[i + 1]!;
  const p0: Vec3 = i === 0 ? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], 2 * p1[2] - p2[2]] : pts[i - 1]!;
  const p3: Vec3 = i + 2 < l ? pts[i + 2]! : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], 2 * p2[2] - p1[2]];
  const d2 = (a: Vec3, b: Vec3): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  let dt1 = d2(p1, p2) ** 0.25;
  let dt0 = d2(p0, p1) ** 0.25;
  let dt2 = d2(p2, p3) ** 0.25;
  if (dt1 < 1e-4) dt1 = 1;
  if (dt0 < 1e-4) dt0 = dt1;
  if (dt2 < 1e-4) dt2 = dt1;
  const out = [0, 0, 0] as Vec3;
  for (let k = 0; k < 3; k++) {
    const x0 = p0[k]!, x1 = p1[k]!, x2 = p2[k]!, x3 = p3[k]!;
    const t1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
    const t2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
    out[k] = x1 + t1 * w + (-3 * x1 + 3 * x2 - 2 * t1 - t2) * w * w + (2 * x1 - 2 * x2 + t1 + t2) * w ** 3;
  }
  return out;
}

export interface ArcCurve {
  total: number;
  // Position and unit tangent at arc-length fraction f (0..1).
  at: (f: number) => { p: Vec3; tan: Vec3 };
}

export function arcCurve(pts: readonly Vec3[], n = 400): ArcCurve {
  const samples: Vec3[] = [];
  const len: number[] = [0];
  for (let i = 0; i <= n; i++) {
    samples.push(crPoint(pts, i / n));
    if (i > 0) {
      const a = samples[i - 1]!;
      const b = samples[i]!;
      len.push(len[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
  }
  const total = len[n]!;
  const uAt = (f: number): number => {
    const s = Math.max(0, Math.min(1, f)) * total;
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (len[mid]! < s) lo = mid;
      else hi = mid;
    }
    const span = len[hi]! - len[lo]!;
    return (lo + (span === 0 ? 0 : (s - len[lo]!) / span)) / n;
  };
  return {
    total,
    at: (f) => {
      const u = uAt(f);
      const e = 1 / n;
      const a = crPoint(pts, Math.max(0, u - e));
      const b = crPoint(pts, Math.min(1, u + e));
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
      return { p: crPoint(pts, u), tan: [(b[0] - a[0]) / tl, (b[1] - a[1]) / tl, (b[2] - a[2]) / tl] };
    },
  };
}

// XYZ Euler angles (three.js order) of the rotation whose local `axis` ('y' or 'z') maps to the unit vector n, with local x along the
// tangent t as far as possible. Used to stand discs and tori on the arm surface.
export function eulerForAxis(axis: 'y' | 'z', n: Vec3, t: Vec3): Vec3 {
  const d = t[0] * n[0] + t[1] * n[1] + t[2] * n[2];
  let u: Vec3 = [t[0] - d * n[0], t[1] - d * n[1], t[2] - d * n[2]];
  const ul = Math.hypot(...u);
  u = ul < 1e-6 ? (Math.abs(n[0]) < 0.9 ? [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]] : [-n[1] * n[0], 1 - n[1] * n[1], -n[1] * n[2]]) : u;
  const ul2 = Math.hypot(...u);
  u = [u[0] / ul2, u[1] / ul2, u[2] / ul2];
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // Columns of the rotation matrix = images of the local x, y, z axes.
  let cx: Vec3, cy: Vec3, cz: Vec3;
  if (axis === 'z') {
    cx = u;
    cy = cross(n, u);
    cz = n;
  } else {
    cx = u;
    cy = n;
    cz = cross(u, n);
  }
  const m13 = cz[0];
  const y = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-cz[1], cz[2]), y, Math.atan2(-cy[0], cx[0])];
  return [Math.atan2(cx[2], cy[2]), y, 0];
}

export interface OctopusContext {
  H: number; // full height of the creature (absolute units)
  pivotNominalY: number; // neck base height (absolute) that the spec Y values are measured against
  bt: number; // mantle pitch
  wilted: boolean;
  close: number; // L68: wilted lid closure (share of the eye height)
  // Wilt-aware clearance helpers (head frame <-> world), supplied by buildSceneInner.
  toWorld: (q: Vec3) => Vec3;
  fromWorld: (w: Vec3) => Vec3;
  bodyRAt: (yWorld: number) => number;
}

// Octopus head (mantle, eyes, siphon) and eight arms with suckers and belly strips (L55). Lengths in the spec are fractions of H.
function buildOctopusHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], c: OctopusContext): void {
  const { H, bt, wilted, close } = c;
  const head3 = { group: 'head' as const };
  const prim = col(head.primary);
  const loc = (X: number, Y: number, Z: number): Vec3 => v3(X * H, Y * H - c.pivotNominalY, Z * H);
  // Rotate a spec-frame point about the mantle centre by the mantle pitch (same convention as the generic head: forward end dips).
  const M = OCTOPUS_MANTLE;
  const cb = Math.cos(bt);
  const sb = Math.sin(bt);
  const pitch = (X: number, Y: number, Z: number): [number, number, number] => {
    const dy = Y - M.c[1];
    return [X, M.c[1] + dy * cb - Z * sb, Z * cb + dy * sb];
  };

  // --- Mantle: the main ellipsoid plus a lower one in the same colour that widens the arm roots (no step, no seam colour).
  const ellipsoid = (name: string, e: { c: readonly number[]; r: readonly number[] }, rotX: number): void => {
    const p = pitch(e.c[0]!, e.c[1]!, e.c[2]!);
    add({
      kind: 'sphere', name, position: loc(p[0], p[1], p[2]), scale: v3(1, e.r[1]! / e.r[0]!, e.r[2]! / e.r[0]!), rotation: v3(rotX, 0, 0),
      color: prim, params: { radius: r4(e.r[0]! * H) }, ...head3,
    });
  };
  ellipsoid('head', M, bt);
  ellipsoid('head-lower', OCTOPUS_MANTLE_LOWER, bt);

  // --- Siphon (unchanged from L45): small cone on the right side of the mantle, pointing back and outward.
  const S = OCTOPUS_SIPHON;
  const sp = pitch(S.x * M.r[0], M.c[1] + S.y * M.r[0], S.z * M.r[0]);
  add({
    kind: 'cone', name: 'siphon', position: loc(sp[0], sp[1], sp[2]), scale: v3(1, 1, 1), rotation: v3(bt, 0, -Math.PI / 2 + 0.3),
    color: prim, params: { radius: r4(S.radius * M.r[0] * H), height: r4(S.height * M.r[0] * H) }, ...head3,
  });

  // --- Eyes: layered (white, iris, pupil, highlight) on the front of the mantle, turned outward from the front. Lid in both states.
  const E = OCTOPUS_EYE;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  // Eye centre: the point on the pitched mantle surface at x = +-E.x and height E.y (so the spec X, Y hold after the pitch). Solve for z.
  const dyc = E.y - M.c[1];
  const qa = (sb / M.r[1]) ** 2 + (cb / M.r[2]) ** 2;
  const qb = 2 * dyc * cb * sb * (1 / M.r[1] ** 2 - 1 / M.r[2] ** 2);
  const qc = (E.x / M.r[0]) ** 2 + ((dyc * cb) / M.r[1]) ** 2 + ((dyc * sb) / M.r[2]) ** 2 - 1;
  const zs = (-qb + Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))) / (2 * qa);
  for (const side of [-1, 1]) {
    const nrm: [number, number] = [side * Math.sin(E.yaw), Math.cos(E.yaw)]; // outward normal (x, z), turned from the front
    const rot = v3(bt, side * E.yaw, 0);
    // Offsets along the eye normal and the eye's up axis, both pitched with the mantle.
    const at = (out: number, up: number): Vec3 =>
      loc(side * E.x + nrm[0] * out, E.y + (-nrm[1] * sb) * out + cb * up, zs + nrm[1] * cb * out + sb * up);
    const nm = side < 0 ? 'left' : 'right';
    const layer = (name: string, semi: readonly number[], pos: Vec3, color: string): void => {
      add({
        kind: 'sphere', name, position: pos, scale: v3(1, (semi[1]! / semi[0]!) * wy, semi[2]! / semi[0]!), rotation: rot, color,
        params: { radius: r4(semi[0]! * H) }, ...head3,
      });
    };
    layer(`eye-${nm}`, E.ball, at(0, 0), col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, E.iris, at(0.016, 0), col(headShade(head.secondary)));
    layer(`eye-pupil-${nm}`, E.pupil, at(0.022, 0), col(EYE_COLOR));
    const L = OCTOPUS_LID;
    // L68: wilted lid height and depth from the closure target; fresh keeps liftFresh and the fixed depth.
    const oLidOut = wilted ? -lidSink(L.semi[1], L.semi[2]) : 0;
    const oSol = wilted ? lidSolve(close, E.ball[1] * wy, E.ball[2], L.semi[1], L.semi[2], oLidOut) : { lift: L.liftFresh, depth: L.semi[2] };
    add({
      kind: 'sphere', name: `lid-${nm}`, position: at(oLidOut, oSol.lift),
      scale: v3(1, L.semi[1] / L.semi[0], oSol.depth / L.semi[0]), rotation: rot, color: prim, params: { radius: r4(L.semi[0] * H) }, ...head3,
    });
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(0.0285, (wilted ? -0.008 : 0.01) * wy),
      scale: v3(1, wy, 1), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(E.highlight * H) }, ...head3,
    });
  }

  // --- Arms: eight variable-radius tubes in four mirror pairs, each closed by a tip sphere, with a belly strip and suckers.
  const lowerM = OCTOPUS_MANTLE_LOWER;
  const tint = col(headTint(head.primary));
  const dishColor = headShade(headShade(head.primary));
  const dish = col(dishColor);
  const baseColor = col(mixHex(headTint(head.primary), dishColor, 0.5));
  const [sMin, sMax] = OCTOPUS_SUCKER_SPACING;
  const radiusAt = (t: number): number => profileAt(OCTOPUS_ARM_PROFILE as { t: number; radius: number }[], t);
  OCTOPUS_ARM_PAIRS.forEach((pair, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    const spec = OCTOPUS_ARM_SPEC[pair];
    // Root: pulled inward until it sits OCTOPUS_ROOT_OVERLAP deep inside the lower mantle ellipsoid.
    const p0 = spec.pts[0]!;
    const rel: Vec3 = [p0[0] - lowerM.c[0], p0[1] - lowerM.c[1], p0[2] - lowerM.c[2]];
    const rho = Math.sqrt((rel[0] / lowerM.r[0]) ** 2 + (rel[1] / lowerM.r[1]) ** 2 + (rel[2] / lowerM.r[2]) ** 2);
    const dist = Math.hypot(...rel);
    const k0 = (dist / rho - OCTOPUS_ROOT_OVERLAP) / dist;
    const rootN: Vec3 = [lowerM.c[0] + rel[0] * k0, lowerM.c[1] + rel[1] * k0, lowerM.c[2] + rel[2] * k0];
    const ctrl: Vec3[] = [rootN, ...spec.pts.slice(1)].map((q) => loc(side * q[0], q[1], q[2]));
    // Keep clear of the body and above the ground in world space, also when the head droops (the wilt droop swings the arms back).
    const n = ctrl.length;
    for (let k = 1; k < n; k++) {
      const rad = radiusAt(k / (n - 1)) * H;
      let w = c.toWorld(ctrl[k]!);
      const lift = rad * 1.15 - w[1];
      if (lift > 0) w = [w[0], w[1] + lift, w[2]];
      const need = c.bodyRAt(w[1]) + 0.8 * rad;
      const h = Math.hypot(w[0], w[2]);
      if (h < need) w = h < 1e-6 ? [need, w[1], w[2]] : [(w[0] * need) / h, w[1], (w[2] * need) / h];
      ctrl[k] = v3(...c.fromWorld(w));
    }
    const curve = arcCurve(ctrl);
    const armProfile = OCTOPUS_ARM_PROFILE.map(({ t, radius }) => ({ t, radius: r4(radius * H) }));
    add({
      kind: 'tube', name: `arm-${i}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: prim,
      params: { radius: r4(OCTOPUS_ARM_PROFILE[0]!.radius * H) }, radiusProfile: armProfile, points: ctrl, ...head3,
    });
    const tip = ctrl[n - 1]!;
    add({
      kind: 'sphere', name: `arm-tip-${i}`, position: tip, scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: prim,
      params: { radius: r4(OCTOPUS_ARM_PROFILE[OCTOPUS_ARM_PROFILE.length - 1]!.radius * H) }, ...head3,
    });

    // Outward belly direction at arc fraction f: the pair's belly direction made perpendicular to the tangent (x mirrored for the left arm).
    const bellyAt = (f: number): { p: Vec3; tan: Vec3; nrm: Vec3 } => {
      const { p, tan } = curve.at(f);
      const b: Vec3 = [side * spec.belly[0], spec.belly[1], spec.belly[2]];
      const d = b[0] * tan[0] + b[1] * tan[1] + b[2] * tan[2];
      const q: Vec3 = [b[0] - d * tan[0], b[1] - d * tan[1], b[2] - d * tan[2]];
      const ql = Math.hypot(...q) || 1;
      return { p, tan, nrm: [q[0] / ql, q[1] / ql, q[2] / ql] };
    };
    // Belly strip: 60% of the local diameter, centre at 0.64 of the arm radius so most of it is buried and the top stands 24% proud.
    const [f0, f1] = OCTOPUS_STRIP_RANGE;
    const stripN = 9;
    const stripPts: Vec3[] = [];
    const stripProfile: { t: number; radius: number }[] = [];
    for (let k = 0; k <= stripN; k++) {
      const f = f0 + ((f1 - f0) * k) / stripN;
      const r = radiusAt(f) * H;
      const b = bellyAt(f);
      const off = r * (1 - 0.6 * OCTOPUS_STRIP_WIDTH);
      stripPts.push(v3(b.p[0] + b.nrm[0] * off, b.p[1] + b.nrm[1] * off, b.p[2] + b.nrm[2] * off));
      stripProfile.push({ t: k / stripN, radius: r4(OCTOPUS_STRIP_WIDTH * r) });
    }
    add({
      kind: 'tube', name: `arm-strip-${i}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: tint,
      params: { radius: r4(Math.max(...stripProfile.map((q) => q.radius))) }, radiusProfile: stripProfile, points: stripPts, ...head3,
    });

    // Suckers: one row, 15 to 90% of the arc length, spacing 0.048 to 0.060H, shrinking to 60% toward the tip.
    const count = spec.suckers;
    if (count === 0) return;
    const L = curve.total;
    const spacing = Math.max(sMin * H, Math.min(sMax * H, ((OCTOPUS_SUCKER_RANGE[1] - OCTOPUS_SUCKER_RANGE[0]) * L) / (count - 1)));
    const U = OCTOPUS_SUCKER;
    for (let k = 0; k < count; k++) {
      const f = OCTOPUS_SUCKER_RANGE[0] + (k * spacing) / L;
      const sz = 1 - (1 - OCTOPUS_SUCKER_TIP_SHRINK) * (k / (count - 1));
      const b = bellyAt(f);
      const top = radiusAt(f) * H * (1 + 0.4 * OCTOPUS_STRIP_WIDTH); // top of the strip along the normal
      const sit = (along: number): Vec3 => v3(b.p[0] + b.nrm[0] * along, b.p[1] + b.nrm[1] * along, b.p[2] + b.nrm[2] * along);
      const rotY = v3(...eulerForAxis('y', b.nrm, b.tan));
      const rotZ = v3(...eulerForAxis('z', b.nrm, b.tan));
      const baseTop = top + (U.baseHeight / 2) * H * sz;
      add({
        kind: 'cylinder', name: `sucker-${i}-${k}-base`, position: sit(top), scale: v3(1, 1, 1), rotation: rotY, color: baseColor,
        params: { radiusTop: r4(U.base * H * sz), radiusBottom: r4(U.base * H * sz), height: r4(U.baseHeight * H * sz) }, ...head3,
      });
      add({
        kind: 'torus', name: `sucker-${i}-${k}-rim`, position: sit(baseTop), scale: v3(1, 1, 1), rotation: rotZ, color: tint,
        params: { radius: r4(U.rim * H * sz), tube: r4(U.rimTube * H * sz) }, ...head3,
      });
      add({
        kind: 'cylinder', name: `sucker-${i}-${k}-dish`, position: sit(baseTop), scale: v3(1, 1, 1), rotation: rotY, color: dish,
        params: { radiusTop: r4(U.dish * H * sz), radiusBottom: r4(U.dish * H * sz), height: r4(U.dishHeight * H * sz) }, ...head3,
      });
    }
  });
}

// ---- Brown bear (Ursus) head rebuilt (L57, design v2.18) ----
// H = full height of the creature (ground to the top of the ears). The body (weather) is shared and not shrunk, so H follows from it:
// the body top sits at BEAR_BODY_TOP_PER_H of H. Sizes below are full dimensions (width, height, depth) in H unless noted as semi-axes.
// Head-local frame: origin at the skull centre; x left/right, y up, z front (+z faces the default camera).
export const BEAR_BODY_TOP_PER_H = 0.685;
export const BEAR_SKULL = { semi: [0.3, 0.24, 0.26] } as const; // width 0.60H
export const BEAR_HEAD_OVERLAP = 0.195; // head bottom sinks this deep below the body top (allowed 0.175 to 0.215)
export const BEAR_EAR = { size: [0.2, 0.21, 0.1], x: 0.21, y: 0.165, z: -0.02 } as const; // ellipsoid width x height x thickness; centre on the skull surface, lower half buried
export const BEAR_INNER_EAR = { diameter: 0.12, thickness: 0.028, lift: 0.025, forward: 0.0 } as const; // flat ellipsoid on the ear front, head tint
export const BEAR_MUZZLE = { size: [0.27, 0.21, 0.18], y: -0.09, z: 0.26 } as const; // L57b (v2.19): centre moved 0.06H forward and 0.02H down; front at 0.35H vs skull front 0.26H
export const BEAR_NOSE = { size: [0.13, 0.09, 0.08], y: -0.04, z: 0.325 } as const; // L57b: separate part on the front of the upper half of the muzzle; front at 0.365H, ahead of the muzzle front 0.35H
export const BEAR_NOSE_LIGHTNESS = 0.3; // nose = darkest shade: head primary lightness x0.3 (cap 0.14)
export const BEAR_EYE = { x: 0.112, y: 0.06, ball: [0.085, 0.075, 0.04], iris: [0.056, 0.056, 0.016], pupil: [0.036, 0.036, 0.012], highlight: 0.012 } as const; // full sizes
export const BEAR_TAIL = { diameter: 0.11, y: -0.45 } as const; // sphere centred on the lower back surface (half buried); y = fraction of the body half-height from its centre
export function bearNoseShade(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, Math.min(0.14, l * BEAR_NOSE_LIGHTNESS));
}
export function isBear(model: CreatureModel): boolean {
  return model.headFamily === 'Mammalia' && model.genus === 'Ursus';
}

function buildBearHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], bodyHeight: number, wilted: boolean, close: number): void {
  const Hb = bodyHeight / BEAR_BODY_TOP_PER_H;
  const head3 = { group: 'head' as const };
  const S = BEAR_SKULL.semi;
  // Skull centre relative to the neck pivot (fresh: pivot is NECK_ROOT_SINK below the body top). No neck part: the head sits on the body.
  const cy = NECK_ROOT_SINK * bodyHeight - (BEAR_HEAD_OVERLAP - S[1]) * Hb;
  const loc = (x: number, y: number, z: number): Vec3 => v3(x * Hb, cy + y * Hb, z * Hb);
  const ell = (name: string, c: Vec3, size: readonly number[], color: string, rot: Vec3 = v3(0, 0, 0), semi = false): void => {
    const f = semi ? 1 : 0.5;
    add({
      kind: 'sphere', name, position: c, scale: v3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: rot, color,
      params: { radius: r4(size[0]! * f * Hb) }, ...head3,
    });
  };
  const prim = col(head.primary);
  ell('head', loc(0, 0, 0), S, prim, v3(0, 0, 0), true);

  // Ears: large round, lower half buried in the skull. Inner ear: flat ellipsoid on the ear front in a light head tint.
  const E = BEAR_EAR;
  const I = BEAR_INNER_EAR;
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    ell(`ear-${nm}`, loc(side * E.x, E.y, E.z), E.size, col(head.secondary));
    ell(`ear-inner-${nm}`, loc(side * E.x, E.y + I.lift, E.z + E.size[2] / 2 - I.thickness / 2 + I.forward), [I.diameter, I.diameter, I.thickness], col(lightPartTone(head.secondary)));
  }

  // Muzzle (about twice the old size) with a separate dark nose on the front of its upper half.
  const Z = BEAR_MUZZLE;
  ell('muzzle', loc(0, Z.y, Z.z), Z.size, col(lightPartTone(head.primary)));
  const N = BEAR_NOSE;
  ell('nose', loc(0, N.y, N.z), N.size, col(bearNoseShade(head.primary)));

  // Eyes: layered (white, iris, pupil, highlight) on the front of the skull; wilted = scaled eye + lid.
  const Ey = BEAR_EYE;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const zs = S[2] * Math.sqrt(Math.max(0, 1 - (Ey.x / S[0]) ** 2 - (Ey.y / S[1]) ** 2)); // skull surface z at the eye centre
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const at = (dx: number, dy: number, dz: number): Vec3 => loc(side * Ey.x + dx, Ey.y + dy * wy, zs + dz);
    const layer = (name: string, size: readonly number[], dz: number, color: string): void => {
      add({
        kind: 'sphere', name, position: at(0, 0, dz), scale: v3(1, (size[1]! / size[0]!) * wy, size[2]! / size[0]!), rotation: v3(0, 0, 0), color,
        params: { radius: r4(size[0]! * 0.5 * Hb) }, ...head3,
      });
    };
    layer(`eye-${nm}`, Ey.ball, -0.004, col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, Ey.iris, 0.006, col(headShade(head.secondary)));
    layer(`eye-pupil-${nm}`, Ey.pupil, 0.012, col(EYE_COLOR));
    if (wilted) {
      const eyeR = (Ey.ball[0] / 2) * Hb;
      // L68: lid height and depth from the closure target (lidSolve), world units.
      const lidHy = WILT_LID_RADIUS_MULT * eyeR * WILT_LID_SCALE_Y;
      const lidTz = (Ey.ball[2] / 2) * 1.3 * Hb;
      const lidDz = -lidSink(lidHy, lidTz);
      const sol = lidSolve(close, (Ey.ball[1] / 2) * Hb * WILT_EYE_SCALE_Y, (Ey.ball[2] / 2) * Hb, lidHy, lidTz, lidDz);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: v3(side * Ey.x * Hb + side * WILT_LID_OUT * eyeR, cy + Ey.y * Hb + sol.lift, (zs - 0.004) * Hb + lidDz),
        scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * eyeR)), rotation: v3(0, 0, 0), color: prim,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(side * 0.01, wilted ? -0.008 : 0.012, 0.016),
      scale: v3(1, wy, 1), rotation: v3(0, 0, 0), color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(Ey.highlight * 0.5 * Hb) }, ...head3,
    });
  }
}

// ---- Koala (Phascolarctos) head rebuilt (L60, design v2.23) ----
// H = full height of the creature (ground to the top of the ears). Sizes are full dimensions (width, height, depth) in H unless noted as semi-axes.
// Head-local frame as the bear: origin at the skull centre, x left/right, y up, z front. No tilt, no neck part, no muzzle.
export const KOALA_SKULL = { semi: [0.3, 0.275, 0.25] } as const; // width 0.60H, height 0.55H
export const KOALA_HEAD_OVERLAP = 0.22; // 40% of the head height sinks into the body, so no neck shows
export const KOALA_EAR = { size: [0.4, 0.42, 0.12], x: 0.28, y: 0.17, z: -0.02 } as const; // outer edges at +-0.48H: total width 0.96H
export const KOALA_INNER_EAR = { size: [0.23, 0.25, 0.03] } as const; // head tint, on the ear front
export const KOALA_FRINGE = { count: 8, diameter: 0.14, sink: 0.45, depthScale: 0.85 } as const; // L65: sink 0.25 to 0.45, each sphere flattened to 0.85 in depth. L63: sink = how far each sphere centre moves inward, in fringe radii, so the seam with the ear is buried.
// fluffy rim spheres; centres on the ear outline inset by one radius, so the width stays 0.96H
export const KOALA_NOSE = { size: [0.175, 0.215, 0.14], y: 0, z: 0.2 } as const; // front at 0.27H, ahead of the skull front 0.25H
export const KOALA_EYE = { x: 0.16, dy: 0.0538, ball: [0.09, 0.09, 0.04], iris: [0.06, 0.06, 0.016], pupil: [0.038, 0.038, 0.012], highlight: 0.013 } as const; // dy: centre of the nose's upper half (0.25 x nose height)
export const KOALA_BODY_TOP_PER_H = 1 - (0.055 + (KOALA_EAR.y + KOALA_EAR.size[1] / 2)); // body top: 0.565H, so the ear tops are at H
export function isKoala(model: CreatureModel): boolean {
  return model.headFamily === 'Mammalia' && model.genus === 'Phascolarctos';
}

function buildKoalaHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], bodyHeight: number, wilted: boolean, close: number): void {
  const Hk = bodyHeight / KOALA_BODY_TOP_PER_H;
  const head3 = { group: 'head' as const };
  const S = KOALA_SKULL.semi;
  const cy = NECK_ROOT_SINK * bodyHeight - (KOALA_HEAD_OVERLAP - S[1]) * Hk;
  const loc = (x: number, y: number, z: number): Vec3 => v3(x * Hk, cy + y * Hk, z * Hk);
  const ell = (name: string, c: Vec3, size: readonly number[], color: string, semi = false): void => {
    const f = semi ? 1 : 0.5;
    add({
      kind: 'sphere', name, position: c, scale: v3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: v3(0, 0, 0), color,
      params: { radius: r4(size[0]! * f * Hk) }, ...head3,
    });
  };
  const prim = col(head.primary);
  ell('head', loc(0, 0, 0), S, prim, true);

  // Ears: big round ellipsoids on the head sides, a light inner ear on the front, and eight small fluffy spheres around the rim.
  const E = KOALA_EAR;
  const I = KOALA_INNER_EAR;
  const fr = KOALA_FRINGE.diameter / 2;
  const fringeColor = col(mixHex(head.secondary, lightPartTone(head.secondary), 0.5));
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    ell(`ear-${nm}`, loc(side * E.x, E.y, E.z), E.size, col(head.secondary));
    ell(`ear-inner-${nm}`, loc(side * E.x, E.y, E.z + E.size[2] / 2 - I.size[2] / 2 + 0.004), I.size, col(lightPartTone(head.secondary)));
    for (let i = 0; i < KOALA_FRINGE.count; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / KOALA_FRINGE.count;
      ell(
        `ear-fringe-${nm}-${i}`,
        loc(side * (E.x + (E.size[0] / 2 - fr * (1 + KOALA_FRINGE.sink)) * Math.cos(a)), E.y + (E.size[1] / 2 - fr * (1 + KOALA_FRINGE.sink)) * Math.sin(a), E.z),
        [KOALA_FRINGE.diameter, KOALA_FRINGE.diameter, KOALA_FRINGE.diameter * KOALA_FRINGE.depthScale], fringeColor,
      );
    }
  }

  // Nose: one tall dark ellipsoid on the front centre of the head (no muzzle).
  const N = KOALA_NOSE;
  ell('nose', loc(0, N.y, N.z), N.size, col(bearNoseShade(head.primary)));

  // Eyes: forward, left and right of the nose at the height of its upper half. Layered like the seahorse and octopus; wilted = scaled eye + lid.
  const Ey = KOALA_EYE;
  const eyeY = N.y + Ey.dy;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const zs = S[2] * Math.sqrt(Math.max(0, 1 - (Ey.x / S[0]) ** 2 - (eyeY / S[1]) ** 2));
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const at = (dx: number, dy: number, dz: number): Vec3 => loc(side * Ey.x + dx, eyeY + dy * wy, zs + dz);
    const layer = (name: string, size: readonly number[], dz: number, color: string): void => {
      add({
        kind: 'sphere', name, position: at(0, 0, dz), scale: v3(1, (size[1]! / size[0]!) * wy, size[2]! / size[0]!), rotation: v3(0, 0, 0), color,
        params: { radius: r4(size[0]! * 0.5 * Hk) }, ...head3,
      });
    };
    layer(`eye-${nm}`, Ey.ball, -0.004, col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, Ey.iris, 0.006, col(headShade(head.secondary)));
    layer(`eye-pupil-${nm}`, Ey.pupil, 0.012, col(EYE_COLOR));
    if (wilted) {
      const eyeR = (Ey.ball[0] / 2) * Hk;
      // L68: lid height and depth from the closure target (lidSolve), world units.
      const lidHy = WILT_LID_RADIUS_MULT * eyeR * WILT_LID_SCALE_Y;
      const lidTz = (Ey.ball[2] / 2) * 1.3 * Hk;
      const lidDz = -lidSink(lidHy, lidTz);
      const sol = lidSolve(close, (Ey.ball[1] / 2) * Hk * WILT_EYE_SCALE_Y, (Ey.ball[2] / 2) * Hk, lidHy, lidTz, lidDz);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: v3(side * Ey.x * Hk + side * WILT_LID_OUT * eyeR, cy + eyeY * Hk + sol.lift, (zs - 0.004) * Hk + lidDz),
        scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * eyeR)), rotation: v3(0, 0, 0), color: prim,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(side * 0.01, wilted ? -0.008 : 0.012, 0.016),
      scale: v3(1, wy, 1), rotation: v3(0, 0, 0), color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(Ey.highlight * 0.5 * Hk) }, ...head3,
    });
  }
}

// Bear tail: a small round sphere on the lower back, centred on the body surface so half of it is buried. Body-side part (no head group).
function buildBearTail(add: AddPart, col: (hex: string) => string, body: CreatureModel['palettes']['body'], bodyHeight: number, bodyY: number, bodyScale: Vec3): void {
  const Hb = bodyHeight / BEAR_BODY_TOP_PER_H;
  const u = BEAR_TAIL.y;
  const ring = Math.sqrt(1 - u * u);
  add({
    kind: 'sphere', name: 'tail', position: v3(0, bodyY + u * bodyScale[1], -ring * bodyScale[2]), scale: v3(1, 1, 1), rotation: v3(0, 0, 0),
    color: col(headShade(body.secondary)), params: { radius: r4((BEAR_TAIL.diameter / 2) * Hb) },
  });
}

// ---- Eagle-owl (Bubo) head rebuilt (L58, design v2.20) ----
// H = full height scale of the owl. The shared weather body is not shrunk and its width is fixed by the weather, so H is derived from the
// body width: body width = OWL_BODY_WIDTH_PER_H x H, which puts the 0.70H head at 0.70 / 0.77 = about 91% of the body width (spec: 85 to 97%).
// Sizes are full dimensions (width, height, depth) in H unless noted as semi-axes. Head-local frame: origin at the skull centre, +z faces the camera.
export const OWL_BODY_WIDTH_PER_H = 0.77;
export const OWL_SKULL = { semi: [0.35, 0.21, 0.15] } as const; // width 0.70H, width / height 1.667, depth 0.30H (flat face); no pitch
export const OWL_HEAD_OVERLAP = 0.12; // head bottom sinks this deep below the body top, so no neck shows
export const OWL_DISC = { size: [0.32, 0.31, 0.13], x: 0.135, y: -0.01, z: 0.082 } as const; // two flat ellipsoids, deep in the skull; at the eye the front is about 0.008H ahead of it, the rims sink in
export const OWL_EYE = { x: 0.135, y: 0.02, rim: 0.156, iris: 0.142, pupil: 0.086, highlight: 0.03, thickness: 0.04 } as const; // diameters; flat discs facing +z (thickness: the rim)
// Per layer: centre offset from the facial disc front surface and full thickness (H), so each layer's front is ahead of the one below.
export const OWL_EYE_LAYER = { rim: { dz: -0.008, t: 0.04 }, iris: { dz: 0.002, t: 0.034 }, pupil: { dz: 0.012, t: 0.026 } } as const;
export const OWL_IRIS_COLOR = '#e8890c'; // species colour: orange iris, a constant like EYE_COLOR; wilt (col) still applies
export const OWL_TUFT_COUNT = 3; // per side
// Per tuft: root x on the skull top (H), tilt outward from vertical (deg, allowed 38 to 55), full size (width, length, thickness) in H.
export const OWL_TUFT_SPEC: readonly (readonly [number, number, number, number, number])[] = [
  [0.14, 40, 0.07, 0.26, 0.04],
  [0.19, 47, 0.065, 0.24, 0.04],
  [0.24, 54, 0.06, 0.22, 0.04],
];
export const OWL_TUFT_WIDTH_MULT = 1.25; // L67 (v2.28): tuft width x1.25 so the tufts stop reading as leaves; count, angle and root position unchanged
export const OWL_TUFT_BURY = 0.05; // the lower end of each tuft is this deep inside the skull, along its axis
export const OWL_BEAK = { radius: 0.048, height: 0.144, rootY: -0.045, rootZ: 0.145, pitch: 0.5 } as const; // L65: size x1.2, rootZ +0.01H. Cone tip points down; pitch = forward lean from straight down (rad)
export const OWL_CHEST = { count: 5, size: [0.18, 0.22, 0.06], fanY: -0.06, fanZ: 0.14, radius: 0.14, stepRad: (28 * Math.PI) / 180 } as const; // fan of flat feathers, head tint
export function owlBeakShade(primary: string): string {
  return bearNoseShade(primary); // the darkest shade of the head primary (lightness x0.3, capped at 0.14)
}
export function isOwl(model: CreatureModel): boolean {
  return model.headFamily === 'Aves' && model.genus === 'Bubo';
}

function buildOwlHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], bodyHeight: number, Ho: number, wilted: boolean, close: number): void {
  const head3 = { group: 'head' as const };
  const S = OWL_SKULL.semi;
  // Skull centre relative to the neck pivot (fresh: the pivot is NECK_ROOT_SINK below the body top). No neck part.
  const cy = NECK_ROOT_SINK * bodyHeight - (OWL_HEAD_OVERLAP - S[1]) * Ho;
  const loc = (x: number, y: number, z: number): Vec3 => v3(x * Ho, cy + y * Ho, z * Ho);
  // Ellipsoid from full sizes (semi = true: sizes are semi-axes).
  const ell = (name: string, c: Vec3, size: readonly number[], color: string, rot: Vec3 = v3(0, 0, 0), semi = false): void => {
    const f = semi ? 1 : 0.5;
    add({
      kind: 'sphere', name, position: c, scale: v3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: rot, color,
      params: { radius: r4(size[0]! * f * Ho) }, ...head3,
    });
  };
  const prim = col(head.primary);
  const tint = col(lightPartTone(head.primary));
  ell('head', loc(0, 0, 0), S, prim, v3(0, 0, 0), true);

  // Facial disc: two flat ellipsoids side by side, head tint; they overlap at the centre line into a heart-shaped base.
  const D = OWL_DISC;
  for (const side of [-1, 1]) ell(`facial-disc-${side < 0 ? 'left' : 'right'}`, loc(side * D.x, D.y, D.z), D.size, tint);

  // Eyes: front-facing flat discs (no yaw) stacked on the facial disc: dark rim, orange iris, pupil, highlight.
  const E = OWL_EYE;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const discFront = D.z + (D.size[2] / 2) * Math.sqrt(Math.max(0, 1 - (E.y - D.y) ** 2 / (D.size[1] / 2) ** 2)); // disc front surface at the eye centre height
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const layer = (name: string, dia: number, L: { dz: number; t: number }, color: string): void => {
      add({
        kind: 'sphere', name, position: loc(side * E.x, E.y, discFront + L.dz), scale: v3(1, wy, L.t / dia), rotation: v3(0, 0, 0), color,
        params: { radius: r4((dia / 2) * Ho) }, ...head3,
      });
    };
    layer(`eye-${nm}`, E.rim, OWL_EYE_LAYER.rim, col(EYE_COLOR));
    layer(`eye-iris-${nm}`, E.iris, OWL_EYE_LAYER.iris, col(OWL_IRIS_COLOR));
    layer(`eye-pupil-${nm}`, E.pupil, OWL_EYE_LAYER.pupil, col(EYE_COLOR));
    if (wilted) {
      // Lid in the disc tint, in front of the eye layers, over its upper part.
      const eyeR = (E.rim / 2) * Ho;
      // L68: lid height and depth from the closure target (lidSolve), world units; the eye centre is at discFront + OWL_EYE_LAYER.rim.dz.
      const lidHy = WILT_LID_RADIUS_MULT * eyeR * WILT_LID_SCALE_Y;
      const lidDz = (0.005 - OWL_EYE_LAYER.rim.dz) * Ho - lidSink(lidHy, 0.035 * Ho);
      const sol = lidSolve(close, eyeR * WILT_EYE_SCALE_Y, (OWL_EYE_LAYER.rim.t / 2) * Ho, lidHy, 0.035 * Ho, lidDz);
      add({
        kind: 'sphere', name: `lid-${nm}`,
        position: v3(side * E.x * Ho + side * WILT_LID_OUT * eyeR, cy + E.y * Ho + sol.lift, (discFront + OWL_EYE_LAYER.rim.dz) * Ho + lidDz),
        scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * eyeR)), rotation: v3(0, 0, 0), color: tint,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: loc(side * E.x + side * 0.022, E.y + (wilted ? -0.012 : 0.024) * wy, discFront + 0.026),
      scale: v3(1, wy, 1), rotation: v3(0, 0, 0), color: EYE_HIGHLIGHT_COLOR, params: { radius: r4((E.highlight / 2) * Ho) }, ...head3,
    });
  }

  // Ear tufts: three slim ellipsoids per side, fanned and tilted outward, lower end buried in the skull, head shade.
  const shade = col(headShade(head.primary));
  for (const side of [-1, 1]) {
    OWL_TUFT_SPEC.forEach(([xr, deg, w, len, th], i) => {
      const a = (deg * Math.PI) / 180;
      const base = [side * xr, S[1] * Math.sqrt(1 - (xr / S[0]) ** 2), -0.01] as const; // on the skull top surface
      const dir = [side * Math.sin(a), Math.cos(a)] as const; // axis direction, outward and up
      const d = len / 2 - OWL_TUFT_BURY; // centre ahead of the surface point along the axis
      ell(`ear-tuft-${side < 0 ? 'left' : 'right'}-${i}`, loc(base[0] + dir[0] * d, base[1] + dir[1] * d, base[2]), [w * OWL_TUFT_WIDTH_MULT, len, th], shade, v3(0, 0, -side * a));
    });
  }

  // Beak: small, darkest head shade, tip pointing down (and a little forward), at the centre line below the eyes.
  const B = OWL_BEAK;
  const dirY = -Math.cos(B.pitch);
  const dirZ = Math.sin(B.pitch);
  add({
    kind: 'cone', name: 'beak', position: loc(0, B.rootY + (dirY * B.height) / 2, B.rootZ + (dirZ * B.height) / 2), scale: v3(1, 1, 1),
    rotation: v3(Math.PI - B.pitch, 0, 0), color: col(owlBeakShade(head.primary)), params: { radius: r4(B.radius * Ho), height: r4(B.height * Ho) }, ...head3,
  });

  // Chest feathers: five flat ellipsoids fanned over the head-body seam, head tint.
  const C = OWL_CHEST;
  for (let i = 0; i < C.count; i++) {
    const phi = (i - (C.count - 1) / 2) * C.stepRad;
    ell(`chest-feather-${i}`, loc(Math.sin(phi) * C.radius, C.fanY - Math.cos(phi) * C.radius, C.fanZ), C.size, tint, v3(0, 0, phi));
  }
}

// ---- Raven (Corvus) head, throat hackles and folded wings, rebuilt (L59, design v2.21) ----
// H = raven scale, derived from the shared body width (the weather body is not shrunk): body width = CORVUS_BODY_WIDTH_PER_H x H.
// Head-local frame: origin at the skull centre, +z faces the camera. Sizes are full dimensions in H unless noted as semi-axes.
export const CORVUS_BODY_WIDTH_PER_H = 0.56;
export const CORVUS_SKULL = { semi: [0.22, 0.19, 0.21] } as const; // width 0.44H
export const CORVUS_HEAD_OVERLAP = 0.06; // head bottom sinks this deep below the body top
export const CORVUS_NECK_BASE = { c: [0, -0.16, 0.01], semi: [0.215, 0.14, 0.18] } as const; // connector: width 0.43H, overlaps skull and body
// Beak (L59b, v2.22): two variable-radius tubes (upper, lower), each closed by a tip sphere of the tip radius. Centre lines in H, head-local
// (x = 0, [y, z] pairs, tip last, curving gently down). A round section keeps width = height: a wedge, not a flat bill.
export const CORVUS_BEAK_UPPER = {
  centre: [[-0.03, 0.15], [-0.035, 0.24], [-0.055, 0.34], [-0.1, 0.435]],
  profile: [{ t: 0, radius: 0.1 }, { t: 0.5, radius: 0.065 }, { t: 0.8, radius: 0.038 }, { t: 1, radius: 0.015 }],
  length: 0.3, // approximate arc length of the centre line
} as const; // root buried about 0.057H in the skull
export const CORVUS_BEAK_LOWER = {
  centre: [[-0.085, 0.16], [-0.09, 0.23], [-0.097, 0.3], [-0.105, 0.355]],
  profile: [{ t: 0, radius: 0.06 }, { t: 1, radius: 0.012 }],
  lengthFraction: 0.65, // of the upper beak
} as const;
export const CORVUS_EYE = {
  x: 0.16, y: 0.04, ball: 0.11, ballT: 0.05, iris: 0.075, irisT: 0.04, pupil: 0.045, pupilT: 0.03, highlight: 0.016,
  sink: 0.012, irisDz: 0.012, pupilDz: 0.02, highlightDz: 0.03,
} as const; // diameters; centre x +-0.16H (spacing 0.32H); dz = centre offset along the eye normal from the ball centre
export const CORVUS_IRIS_LIGHTNESS = 0.55; // iris = head secondary shade, darker still
export const CORVUS_HACKLE_COUNT = { throatUpper: 8, throatLower: 8, cheekPerSide: 3, nape: 6 } as const; // total 28
export const CORVUS_HACKLE_SIZE = [0.085, 0.12, 0.03] as const; // base width, length, thickness; each feather varies about +-15% by its part seed
export const CORVUS_WING = { size: [0.07, 0.46, 0.22], xFrac: 0.93, dy: 0.03, z: -0.02, pitch: 1.3, lean: 0 } as const; // L59b: long axis lies nearly fore-aft (pitch about x, tip back and down), flat face along the body side; frontal area about half of v2.21
export function ravenBeakShade(primary: string): string {
  return bearNoseShade(primary); // the darkest shade of the head primary (lightness x0.3, capped at 0.14)
}
export function isRaven(model: CreatureModel): boolean {
  return model.headFamily === 'Aves' && model.genus === 'Corvus';
}
// Deterministic stream for one hackle group, from the species-seed palette (no Math.random).
function ravenStream(head: CreatureModel['palettes']['head'], group: string): () => number {
  return mulberry32(fnv1a(`corvus-hackle:${head.primary}${head.secondary}${head.accent}:${group}`));
}

function buildRavenHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], bodyHeight: number, Hc: number, sx: number, sy: number, wilted: boolean, close: number): void {
  const head3 = { group: 'head' as const };
  const S = CORVUS_SKULL.semi;
  const cy = NECK_ROOT_SINK * bodyHeight - (CORVUS_HEAD_OVERLAP - S[1]) * Hc; // skull centre relative to the neck pivot
  const loc = (x: number, y: number, z: number): Vec3 => v3(x * Hc, cy + y * Hc, z * Hc);
  const ell = (name: string, c: Vec3, size: readonly number[], color: string, rot: Vec3 = v3(0, 0, 0), semi = false): void => {
    const f = semi ? 1 : 0.5;
    add({
      kind: 'sphere', name, position: c, scale: v3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: rot, color,
      params: { radius: r4(size[0]! * f * Hc) }, ...head3,
    });
  };
  const prim = col(head.primary);
  const shadeHex = headShade(head.primary);
  const tintHex = headTint(head.primary);
  ell('head', loc(0, 0, 0), S, prim, v3(0, 0, 0), true);

  // Connector: a thick ellipsoid under the skull, overlapping both the skull and the body, so the head is not a free ball.
  const N = CORVUS_NECK_BASE;
  ell('neck-base', loc(N.c[0], N.c[1], N.c[2]), N.semi, prim, v3(0, 0, 0), true);

  // Beak (v2.22): two tapering tubes plus a tip sphere each, darkest head shade.
  const beakColor = col(ravenBeakShade(head.primary));
  for (const [nm, B] of [['upper', CORVUS_BEAK_UPPER], ['lower', CORVUS_BEAK_LOWER]] as const) {
    const profile = B.profile.map((q) => ({ t: q.t, radius: r4(q.radius * Hc) }));
    const pts = B.centre.map((q) => loc(0, q[0], q[1]));
    add({
      kind: 'tube', name: `beak-${nm}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: beakColor,
      params: { radius: r4(B.profile[0]!.radius * Hc) }, radiusProfile: profile, points: pts, ...head3,
    });
    const tipR = B.profile[B.profile.length - 1]!.radius;
    add({
      kind: 'sphere', name: `beak-${nm}-tip`, position: pts[pts.length - 1]!, scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: beakColor,
      params: { radius: r4(tipR * Hc) }, ...head3,
    });
  }

  // Eyes: layered (white, iris, pupil, highlight), on the skull side-front, normal turned outward from +z to follow the skull surface.
  const E = CORVUS_EYE;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const surfZ = S[2] * Math.sqrt(1 - (E.x / S[0]) ** 2 - (E.y / S[1]) ** 2);
  const yaw = Math.atan2(E.x / S[0] ** 2, surfZ / S[2] ** 2);
  const eyeR = (E.ball / 2) * Hc;
  const [ih, is, il] = rgbToHsl(head.secondary);
  const irisHex = hslToRgb(ih, is, il * CORVUS_IRIS_LIGHTNESS);
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const nrm = [side * Math.sin(yaw), Math.cos(yaw)] as const; // outward-forward normal (scene x, z)
    const rot = v3(0, side * yaw, 0);
    const c0: Vec3 = [side * E.x, E.y, surfZ - E.sink]; // eye ball centre (skull-local, H)
    const at = (dz: number, up: number): Vec3 => loc(c0[0] + nrm[0] * dz, c0[1] + up, c0[2] + nrm[1] * dz);
    const layer = (name: string, dia: number, t: number, dz: number, color: string): void => {
      add({
        kind: 'sphere', name, position: at(dz, 0), scale: v3(1, wy, t / dia), rotation: rot, color,
        params: { radius: r4((dia / 2) * Hc) }, ...head3,
      });
    };
    layer(`eye-${nm}`, E.ball, E.ballT, 0, col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, E.iris, E.irisT, E.irisDz, col(irisHex));
    layer(`eye-pupil-${nm}`, E.pupil, E.pupilT, E.pupilDz, col(EYE_COLOR));
    if (wilted) {
      // L68: lid height and depth from the closure target (lidSolve), in H units (the at() frame).
      const lidHy = WILT_LID_RADIUS_MULT * (E.ball / 2) * WILT_LID_SCALE_Y;
      const lidDz = 0.022 - lidSink(lidHy, 0.02);
      const sol = lidSolve(close, (E.ball / 2) * WILT_EYE_SCALE_Y, E.ballT / 2, lidHy, 0.02, lidDz);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: at(lidDz, sol.lift),
        scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * (E.ball / 2))), rotation: rot, color: prim,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(E.highlightDz, (wilted ? -0.012 : 0.02) * wy),
      scale: v3(1, wy, 1), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4((E.highlight / 2) * Hc) }, ...head3,
    });
  }

  // Hackles: flat ellipsoids in head shade / tint, size and angle varied by the part seed. Throat first (two rows), then cheeks, then nape.
  const [W, L, T] = CORVUS_HACKLE_SIZE;
  const bodyHalfH = sy / Hc;
  const bodyCy = -(S[1] - CORVUS_HEAD_OVERLAP) - bodyHalfH; // nominal body centre, skull-local
  const bodyFront = (y: number): number => 0.92 * (sx / Hc) * Math.sqrt(Math.max(0, 1 - ((y - bodyCy) / bodyHalfH) ** 2)); // 0.92: the egg body narrows at the top
  const connFront = (x: number, y: number): number =>
    N.c[2] + N.semi[2] * Math.sqrt(Math.max(0.05, 1 - (x / N.semi[0]) ** 2 - ((y - N.c[1]) / N.semi[1]) ** 2));
  const hackle = (name: string, rng: () => number, c: Vec3, rot: Vec3): void => {
    const k = (): number => 1 + (rng() - 0.5) * 0.3;
    const f = k();
    const color = col(rng() < 0.5 ? shadeHex : tintHex);
    ell(name, loc(c[0], c[1], c[2]), [W * f, L * k(), T * k()], color, v3(rot[0] + (rng() - 0.5) * 0.24, rot[1], rot[2] + (rng() - 0.5) * 0.2));
  };
  for (const [row, count, y0, xr, rx] of [['upper', CORVUS_HACKLE_COUNT.throatUpper, -0.17, 0.17, 0.25], ['lower', CORVUS_HACKLE_COUNT.throatLower, -0.255, 0.14, 0.45]] as const) {
    const rng = ravenStream(head, `throat-${row}`);
    for (let i = 0; i < count; i++) {
      const u = -1 + (2 * i) / (count - 1);
      const x = u * xr + (rng() - 0.5) * 0.016;
      const y = y0 + 0.03 * u * u + (rng() - 0.5) * 0.016;
      const z = Math.max(connFront(x, y), bodyFront(y)) + 0.012;
      hackle(`hackle-throat-${row}-${i}`, rng, [x, y, z], v3(rx, 0, 1.1 * x));
    }
  }
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const rng = ravenStream(head, `cheek-${nm}`);
    const ys = [-0.06, -0.1, -0.14];
    const zs = [0.07, 0.03, 0];
    for (let i = 0; i < CORVUS_HACKLE_COUNT.cheekPerSide; i++) {
      const y = ys[i]! + (rng() - 0.5) * 0.01;
      const z = zs[i]! + (rng() - 0.5) * 0.01;
      const x = side * S[0] * Math.sqrt(Math.max(0.05, 1 - (y / S[1]) ** 2 - (z / S[2]) ** 2));
      hackle(`hackle-cheek-${nm}-${i}`, rng, [x, y, z], v3(0, side * 1.2, 0));
    }
  }
  {
    const rng = ravenStream(head, 'nape');
    for (let i = 0; i < CORVUS_HACKLE_COUNT.nape; i++) {
      const x = ((i % 3) - 1) * 0.1 + (rng() - 0.5) * 0.012;
      const y = (i < 3 ? 0 : -0.08) + (rng() - 0.5) * 0.012;
      const z = -S[2] * Math.sqrt(Math.max(0.05, 1 - (x / S[0]) ** 2 - (y / S[1]) ** 2));
      hackle(`hackle-nape-${i}`, rng, [x, y, z], v3(-0.3, Math.PI, 0));
    }
  }
}

// Folded wings: one flat teardrop-like ellipsoid on each body side, long axis nearly fore-aft, tip behind and below the body centre. Not part of the head
// group and not a leg (legs come from the limbs). Colour: the species' dark blue-grey (head secondary, L69), not the weather colour.
function buildRavenWings(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], Hc: number, bodyScale: Vec3, bodyY: number): void {
  const W = CORVUS_WING;
  for (const side of [-1, 1]) {
    add({
      kind: 'sphere', name: side < 0 ? 'folded-wing-left' : 'folded-wing-right',
      position: v3(side * bodyScale[0] * W.xFrac, bodyY + W.dy * Hc, W.z * Hc),
      scale: v3(1, W.size[1] / W.size[0], W.size[2] / W.size[0]), rotation: v3(W.pitch, 0, -side * W.lean), color: col(head.secondary),
      params: { radius: r4((W.size[0] / 2) * Hc) },
    });
  }
}

// ---- Butterfly (Insecta) rebuilt: wings, a wide head fused with its cheeks, bowed antennae, large eyes (L61, design v2.24) ----
// H = full height of the butterfly (ground to the antenna club tops of the neutral posture), derived from the shared body width
// (the weather body is not shrunk): body width = BUTTERFLY_BODY_WIDTH_PER_H x H. Scene frame: x left/right, y up, +z front.
// Sizes are full dimensions (width, height, depth) in H unless noted as semi-axes.
export const BUTTERFLY_BODY_WIDTH_PER_H = 0.53;
export const BUTTERFLY_SKULL = { semi: [0.2875, 0.2, 0.23] } as const; // width 0.575H (about 2.5 x the pre-v2.24 head)
export const BUTTERFLY_HEAD_OVERLAP = 0.14; // the head bottom sinks this deep below the body top: no neck part
export const BUTTERFLY_CHEEK = { size: [0.3, 0.24, 0.34], x: 0.13, y: -0.07, z: 0.0 } as const; // sunk deep into the skull, same colour: no seam shows
// Antennae: centre line (x outward, y above the skull centre, z forward), bowed up and outward; the tip x is 1.7 x the head width / 2.
export const BUTTERFLY_ANTENNA = {
  radius: 0.014, club: 0.1, tipSpacingPerHeadWidth: 1.7,
  root: [0.08, 0.17, 0.06], mid1: [0.14, 0.27, 0.075], mid2: [0.3, 0.33, 0.09], tipY: 0.36, tipZ: 0.1,
} as const;
// Eyes: layered (white, iris, pupil, highlight), large and frontal. Diameters in H; dz = centre offset along the eye normal from the skull surface point.
export const BUTTERFLY_EYE = {
  x: 0.13, y: 0.02, yawRad: (14 * Math.PI) / 180, ball: [0.2, 0.21, 0.07], iris: [0.15, 0.158, 0.04], pupil: [0.09, 0.095, 0.03], highlight: 0.034,
  ballDz: 0, irisDz: 0.02, pupilDz: 0.034, highlightDz: 0.05,
} as const;
// Species characteristic colours (monarch, Danaus plexippus): fixed constants like EYE_COLOR and EYE_BALL_COLOR, not palette-derived.
// The wilt correction (col) still applies to them.
export const MONARCH_WING_BASE = '#3b2314'; // dark brown ground
export const MONARCH_WING_ORANGE = '#e8731a'; // orange patches
export const MONARCH_WING_CREAM = '#f3e7bd'; // cream edge dots
// Wings: four flat ellipsoids behind the head-body seam, in the world frame (body-side parts, not the head group: no droop).
// size = (width, height, thickness) in H; tiltRad is measured from vertical. Forewings sweep up and outward; hindwings sweep down and outward.
export const BUTTERFLY_WING = {
  fore: { size: [0.27, 0.45, 0.042], tiltRad: (38 * Math.PI) / 180, x: 0.27, dy: 0.1, z: -0.16, dir: 1 },
  hind: { size: [0.2, 0.28, 0.036], tiltRad: (35 * Math.PI) / 180, x: 0.27, dy: -0.13, z: -0.19, dir: -1 },
} as const;
// Pattern, in wing-local H units: (x outward, y along the wing, width, height). Cream dots are placed on the rim at a normalised radius.
export const BUTTERFLY_WING_PATTERN = {
  fore: {
    spots: [[-0.015, 0.05, 0.13, 0.17], [0.0, -0.11, 0.1, 0.11], [0.085, 0.03, 0.04, 0.06]],
    dotAngles: [25, 60, 100, 145], dotRim: 0.82, dotSize: 0.036,
  },
  hind: {
    spots: [[0.0, 0.03, 0.09, 0.11], [-0.02, -0.07, 0.06, 0.07]],
    dotAngles: [30, 80, 130], dotRim: 0.82, dotSize: 0.03,
  },
} as const;
export function isButterfly(model: CreatureModel): boolean {
  return model.headFamily === 'Insecta';
}

function buildButterflyHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], bodyHeight: number, Hb: number, wilted: boolean, close: number): void {
  const head3 = { group: 'head' as const };
  const S = BUTTERFLY_SKULL.semi;
  const cy = NECK_ROOT_SINK * bodyHeight - (BUTTERFLY_HEAD_OVERLAP - S[1]) * Hb; // skull centre relative to the neck pivot
  const loc = (x: number, y: number, z: number): Vec3 => v3(x * Hb, cy + y * Hb, z * Hb);
  const ell = (name: string, c: Vec3, size: readonly number[], color: string, semi = false): void => {
    const f = semi ? 1 : 0.5;
    add({
      kind: 'sphere', name, position: c, scale: v3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: v3(0, 0, 0), color,
      params: { radius: r4(size[0]! * f * Hb) }, ...head3,
    });
  };
  const prim = col(head.primary);
  ell('head', loc(0, 0, 0), S, prim, true);
  // Cheeks: two ellipsoids of the head colour, buried deep in the skull so the head reads as one mass.
  const C = BUTTERFLY_CHEEK;
  for (const side of [-1, 1]) ell(`cheek-${side < 0 ? 'left' : 'right'}`, loc(side * C.x, C.y, C.z), C.size, prim);

  // Antennae: one tube per side bowed up and outward, ending in a club sphere (head shade).
  const A = BUTTERFLY_ANTENNA;
  const tipX = (A.tipSpacingPerHeadWidth * 2 * S[0]) / 2; // tip spacing = 1.7 x head width
  const shadeColor = col(headShade(head.primary));
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const pts = [A.root, A.mid1, A.mid2, [tipX, A.tipY, A.tipZ]].map((q) => loc(side * q[0]!, q[1]!, q[2]!));
    add({
      kind: 'tube', name: `antenna-${nm}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: shadeColor,
      params: { radius: r4(A.radius * Hb) }, points: pts, ...head3,
    });
    add({
      kind: 'sphere', name: `antenna-club-${nm}`, position: pts[pts.length - 1]!, scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: shadeColor,
      params: { radius: r4((A.club / 2) * Hb) }, ...head3,
    });
  }

  // Eyes: large, near the front, normal turned slightly outward. Layers white, iris (head secondary shade), pupil, highlight.
  const E = BUTTERFLY_EYE;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const zs = S[2] * Math.sqrt(Math.max(0, 1 - (E.x / S[0]) ** 2 - (E.y / S[1]) ** 2));
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const nrm = [side * Math.sin(E.yawRad), Math.cos(E.yawRad)] as const;
    const rot = v3(0, side * E.yawRad, 0);
    const at = (dz: number, up: number): Vec3 => loc(side * E.x + nrm[0] * dz, E.y + up, zs + nrm[1] * dz);
    const layer = (name: string, size: readonly number[], dz: number, color: string): void => {
      add({
        kind: 'sphere', name, position: at(dz, 0), scale: v3(1, (size[1]! / size[0]!) * wy, size[2]! / size[0]!), rotation: rot, color,
        params: { radius: r4((size[0]! / 2) * Hb) }, ...head3,
      });
    };
    layer(`eye-${nm}`, E.ball, E.ballDz, col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, E.iris, E.irisDz, col(headShade(head.secondary)));
    layer(`eye-pupil-${nm}`, E.pupil, E.pupilDz, col(EYE_COLOR));
    if (wilted) {
      const eyeR = (E.ball[0] / 2) * Hb;
      // L68: lid height and depth from the closure target (lidSolve), in H units (the at() frame).
      const lidHy = WILT_LID_RADIUS_MULT * (E.ball[0] / 2) * WILT_LID_SCALE_Y;
      const lidDz = 0.02 - lidSink(lidHy, 0.02);
      const sol = lidSolve(close, (E.ball[1] / 2) * WILT_EYE_SCALE_Y, E.ball[2] / 2, lidHy, 0.02, lidDz);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: at(lidDz, sol.lift),
        scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * (E.ball[0] / 2))), rotation: rot, color: prim,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(E.highlightDz, (wilted ? -0.03 : 0.04) * wy),
      scale: v3(1, wy, 1), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4((E.highlight / 2) * Hb) }, ...head3,
    });
  }
}

// Wings: world-frame parts (no head group, so they do not follow the droop) behind the seam between head and body, each a flat ellipsoid
// whose broad face looks to the front. Orange patches and cream dots sit on the front face. Colours go through col (wilt) but are species constants.
function buildButterflyWings(add: AddPart, col: (hex: string) => string, Hb: number, seamY: number): void {
  for (const kind of ['fore', 'hind'] as const) {
    const W = BUTTERFLY_WING[kind];
    const P = BUTTERFLY_WING_PATTERN[kind];
    const [w, h, t] = W.size;
    const a = w / 2;
    const b = h / 2;
    for (const side of [-1, 1]) {
      const nm = side < 0 ? 'left' : 'right';
      const rz = -side * W.dir * W.tiltRad; // forewing: top leans outward; hindwing: bottom leans outward
      const c = Math.cos(rz);
      const sn = Math.sin(rz);
      const centre: Vec3 = [side * W.x * Hb, seamY + W.dy * Hb, W.z * Hb];
      add({
        kind: 'sphere', name: `${kind}wing-${nm}`, position: v3(...centre), scale: v3(1, h / w, t / w), rotation: v3(0, 0, rz),
        color: col(MONARCH_WING_BASE), params: { radius: r4(a * Hb) },
      });
      // A point on the wing front face (wing-local x outward, y along the wing), lifted by lift (H) above the surface.
      const onFace = (lx: number, ly: number, lift: number): Vec3 => {
        const surf = (t / 2) * Math.sqrt(Math.max(0.02, 1 - (lx / a) ** 2 - (ly / b) ** 2));
        const x = side * lx;
        return v3(centre[0] + (x * c - ly * sn) * Hb, centre[1] + (x * sn + ly * c) * Hb, centre[2] + (surf + lift) * Hb);
      };
      P.spots.forEach(([lx, ly, sw, sh], i) => {
        add({
          kind: 'sphere', name: `${kind}wing-spot-${nm}-${i}`, position: onFace(lx, ly, 0.004), scale: v3(1, sh / sw, 0.02 / sw), rotation: v3(0, 0, rz),
          color: col(MONARCH_WING_ORANGE), params: { radius: r4((sw / 2) * Hb) },
        });
      });
      P.dotAngles.forEach((deg, i) => {
        const phi = (deg * Math.PI) / 180;
        add({
          kind: 'sphere', name: `${kind}wing-dot-${nm}-${i}`, position: onFace(P.dotRim * a * Math.cos(phi), P.dotRim * b * Math.sin(phi), 0.004),
          scale: v3(1, 1, 0.4), rotation: v3(0, 0, rz), color: col(MONARCH_WING_CREAM), params: { radius: r4((P.dotSize / 2) * Hb) },
        });
      });
    }
  }
}

// L68: wilted eye corrections applied after the head is built, the same for every species (parts are matched by name).
// (1) Gaze: the iris and pupil move up on the eyeball by R sin(theta), R = the unsquashed eyeball half height and theta = wiltGazeDeg(droop),
//     measured along the eye's own up axis, so the head's forward droop does not turn the eyes down. (The generic head has no iris or pupil layer:
//     its eyeball is the pupil, so it is left alone.)
// (2) Highlight: colour = the layer under it (pupil, else eyeball) blended WILT_HIGHLIGHT_STRENGTH of the way to the fresh highlight colour,
//     so the wilted highlight keeps 80% of the fresh contrast.
function applyWiltEyes(parts: ScenePart[], droopDeg: number): void {
  const theta = (wiltGazeDeg(droopDeg) * Math.PI) / 180;
  const find = (name: string): ScenePart | undefined => parts.find((p) => p.name === name);
  for (const nm of ['left', 'right']) {
    const ball = find(`eye-${nm}`);
    if (ball === undefined) continue;
    const pupil = find(`eye-pupil-${nm}`);
    const R = (ball.params.radius ?? 0) * (ball.scale[1] / WILT_EYE_SCALE_Y);
    const a = ball.rotation[0];
    const d = R * Math.sin(theta);
    for (const layer of [find(`eye-iris-${nm}`), pupil]) {
      if (layer === undefined) continue;
      layer.position = v3(layer.position[0], layer.position[1] + d * Math.cos(a), layer.position[2] + d * Math.sin(a));
    }
    const hl = find(`eye-highlight-${nm}`);
    if (hl !== undefined) hl.color = mixHex((pupil ?? ball).color, EYE_HIGHLIGHT_COLOR, WILT_HIGHLIGHT_STRENGTH);
  }
}

// Geometry shared by the scene and the fixed framing, independent of health.
function layout(model: CreatureModel, wilted: boolean): { sx: number; sy: number; bodyHeight: number; hr: number; neckLen: number; pivotY: number } {
  const sx = model.bulk * POSTURE_X[model.posture];
  const sy = model.bulk * POSTURE_Y[model.posture];
  const bodyHeight = 2 * sy; // nominal (unwilted); head proportions use it
  const effTop = wilted ? 2 * sy * WILT_BODY_SCALE[1] : bodyHeight;
  const hr = HEAD_WIDTH_RATIO * sx; // head width = 0.51 x body width (2 sx)
  // The seahorse pivot (the neck base of its spine) is set by the spine itself; this value is not used for it.
  const pivotY = effTop - NECK_ROOT_SINK * bodyHeight;
  // Head bottom clears the body top by 0.2 head radii; only the neck root overlaps the body.
  const neckLen = NECK_ROOT_SINK * bodyHeight + 0.2 * hr;
  return { sx, sy, bodyHeight, hr, neckLen, pivotY };
}

// Highest world y of a part's bounds (fresh pose, head group untilted). Slightly conservative for rotations about z.
function partTop(p: ScenePart, pivotY: number): number {
  const y = p.position[1] + (p.group === 'head' ? pivotY : 0);
  const a = p.rotation[0];
  let half: number;
  if (p.kind === 'sphere') {
    const r = p.params.radius ?? 0;
    // Ellipsoid, XYZ Euler (R = Rx Rz here): vertical reach of its three scaled axes. With rotation z = 0 this is the old
    // pitched-about-x formula; the z terms (L58, tilted ear tufts) are exact instead of the conservative full length.
    const ca = Math.cos(a);
    half = r * Math.hypot(p.scale[0] * Math.sin(p.rotation[2]) * ca, p.scale[1] * Math.cos(p.rotation[2]) * ca, p.scale[2] * Math.sin(a));
  } else if (p.kind === 'cylinder' || p.kind === 'cone') {
    const r = Math.max(p.params.radiusTop ?? 0, p.params.radiusBottom ?? p.params.radius ?? 0);
    const h = p.params.height ?? 0;
    half = (h / 2) * Math.abs(Math.cos(a)) + r * Math.abs(Math.sin(a)) + (r + h / 2) * Math.abs(Math.sin(p.rotation[2]));
  } else if (p.kind === 'tube') {
    // The continuous seahorse spine is stored normalised by a uniform mesh factor: its own scale and position apply.
    if (p.params.spineUnit !== undefined) {
      // The continuous seahorse spine: the profile is keyed by arc-length fraction of the curve through its knots; its own scale applies.
      const c = arcCurve(p.points ?? []);
      return Math.max(...(p.radiusProfile ?? []).map((e) => c.at(e.t).p[1] + e.radius)) * p.scale[1] + p.position[1];
    }
    return Math.max(...(p.points ?? []).map((q) => q[1])) + pivotY + (p.params.radius ?? 0);
  } else return -Infinity;
  return y + half;
}

// Nominal (fresh, ripple-free) creature height: the top of the highest part, from the actual geometry
// of the family's head. Identical for every health, so the framing never changes with wilt.
function nominalHeight(model: CreatureModel): number {
  const s = buildSceneInner({ ...model, aura: null }, 'fresh', 0);
  const pivotY = s.headGroup.pivot[1];
  return Math.max(...s.parts.map((p) => partTop(p, pivotY)));
}

export function buildScene(model: CreatureModel, health: HealthState): SceneDescription {
  return buildSceneInner(model, health, nominalHeight(model));
}

function buildSceneInner(model: CreatureModel, health: HealthState, nominalTop: number): SceneDescription {
  const wilted = health !== 'fresh';
  const col = (hex: string): string => (wilted ? wiltColor(hex) : hex);
  const parts: ScenePart[] = [];
  const add = (p: Omit<ScenePart, 'opacity' | 'params'> & { opacity?: number; params?: Record<string, number> }): void => {
    parts.push({ ...p, opacity: p.opacity ?? 1, params: p.params ?? {} });
  };

  const body = model.palettes.body;
  const head = model.palettes.head;
  const { sx, sy, bodyHeight: H, hr, neckLen, pivotY } = layout(model, wilted);
  const tiltZ = (model.postureTiltDeg * Math.PI) / 180;
  const bs: Vec3 = wilted ? WILT_BODY_SCALE : [1, 1, 1];
  const bodyScale = v3(sx * bs[0], sy * bs[1], sx * bs[2]); // wilt factors apply after posture
  const bodyY = bodyScale[1]; // unit sphere sits on the ground
  const droopDeg = wiltDroopDeg(model);
  const tilt = wilted ? (droopDeg * Math.PI) / 180 : 0; // L68: per-species droop
  const close = wiltLidClose(model);
  // The posture tilt swings the body top about its centre; the neck base follows it.
  const pivot = v3(-Math.sin(tiltZ) * bodyY, pivotY + (Math.cos(tiltZ) - 1) * bodyY, 0);

  const seahorse = model.headFamily === 'Syngnathidae';
  // Egg-shaped body: the renderer narrows the top and fills the bottom (params). The seahorse body is its continuous spine tube instead.
  if (!seahorse) {
    add({
      kind: 'sphere', name: 'body', position: v3(0, bodyY, 0), scale: bodyScale, rotation: v3(0, 0, tiltZ),
      color: col(body.primary), params: { radius: 1, topTaper: EGG_TOP_TAPER, bottomFull: EGG_BOTTOM_FULL },
    });
  }
  // What the fins and legs hang on: half width, centre and half height of the body (the egg's own scale, or the seahorse body's actual radius).
  let limbBody = { w: bodyScale[0], cy: bodyY, hy: bodyScale[1] };

  // Head parts are relative to the neck base (headGroup.pivot). The head set (skull, snout, eyes, crest)
  // is built in a skull frame whose long axis is z, then tilted down by the family's base tilt about the
  // skull centre. The positions and rotations below already include that base tilt; the wilt droop is
  // applied on top of it by the head group.
  const shape = (Object.hasOwn(HEAD_SHAPES, model.headFamily) ? HEAD_SHAPES[model.headFamily] : undefined) ?? DEFAULT_HEAD_SHAPE;
  const octopus = model.headFamily === 'Octopodidae' || model.headFamily === 'Cephalopoda';
  const bear = isBear(model);
  const koala = isKoala(model);
  const bt = r4(seahorse ? SEAHORSE_SNOUT_PITCH_RAD : octopus ? OCTOPUS_TILT_RAD : bear || koala || isOwl(model) || isRaven(model) || isButterfly(model) ? 0 : shape.tilt); // rounded so the description and part rotations agree exactly
  if (seahorse) {
    // The continuous spine: weather bulk (times posture width and wilt) is the fullness of the middle radii, posture is the lean, the species
    // droop is one smooth forward bend of the head-side spine. The head group itself keeps rest tilt 0, so the droop is not applied twice.
    const unit = seahorseUnit(model.posture, bs[1]);
    const sh = buildSeahorse(add, col, model, { unit, fullness: seahorseFullness(bodyScale[0]), leanRad: tiltZ, droopRad: tilt, k: bodyScale[0], wilted, close, droopDeg });
    pivot[0] = r4(sh.pivot[0]);
    pivot[1] = r4(sh.pivot[1]);
    pivot[2] = r4(sh.pivot[2]);
    limbBody = { w: sh.maxBodyRadius, cy: sh.bodyCenterY, hy: 0.9 * unit };
  } else if (bear) {
    // L57 (v2.18): Ursus head rebuilt in units of H (full height); no neck part, the head sinks into the body.
    buildBearHead(add, col, head, H, wilted, close);
    buildBearTail(add, col, body, H, bodyY, bodyScale);
  } else if (koala) {
    // L60 (v2.23): Phascolarctos head rebuilt in units of H (full height); no neck part, no muzzle, the head sinks into the body.
    buildKoalaHead(add, col, head, H, wilted, close);
  } else if (isOwl(model)) {
    // L58 (v2.20): Bubo head rebuilt in units of H (derived from the body width); no neck part, the head sinks into the body.
    buildOwlHead(add, col, head, H, (2 * sx) / OWL_BODY_WIDTH_PER_H, wilted, close);
  } else if (isRaven(model)) {
    // L59 (v2.21): Corvus head rebuilt in units of H (derived from the body width); no neck tube, a thick connector bridges head and body.
    const Hc = (2 * sx) / CORVUS_BODY_WIDTH_PER_H;
    buildRavenHead(add, col, head, H, Hc, sx, sy, wilted, close);
    buildRavenWings(add, col, head, Hc, bodyScale, bodyY);
  } else if (isButterfly(model)) {
    // L61 (v2.24): Insecta rebuilt in units of H (derived from the body width): four wings, a wide head fused with its cheeks, no neck part.
    const Hb = (2 * sx) / BUTTERFLY_BODY_WIDTH_PER_H;
    buildButterflyHead(add, col, head, H, Hb, wilted, close);
    buildButterflyWings(add, col, Hb, bodyY + bodyScale[1] - 0.5 * BUTTERFLY_HEAD_OVERLAP * Hb);
  } else if (octopus) {
    // L55 (v2.16): the octopus head and arms are rebuilt in units of H, the full height. The body (weather) is not shrunk,
    // so H follows from it: the body top is at OCTOPUS_BODY_TOP_PER_H of H.
    // Octopodidae and Cephalopoda are the same family key ('Cephalopoda' is an alias for a record whose family is unknown).
    const bodyRAt = (yWorld: number): number => {
      const u = (yWorld - bodyY) / bodyScale[1]; // approximate body half-width at this world height, so the arms drape over the body
      return bodyScale[0] * Math.sqrt(Math.max(0, 1 - u * u));
    };
    const cT = Math.cos(tilt);
    const sT = Math.sin(tilt);
    buildOctopusHead(add, col, head, {
      H: H / OCTOPUS_BODY_TOP_PER_H, pivotNominalY: (1 - NECK_ROOT_SINK) * H, bt, wilted, close, bodyRAt,
      toWorld: (q) => [q[0], pivot[1] + q[1] * cT - q[2] * sT, pivot[2] + q[1] * sT + q[2] * cT],
      fromWorld: (w) => [w[0], (w[1] - pivot[1]) * cT + (w[2] - pivot[2]) * sT, -(w[1] - pivot[1]) * sT + (w[2] - pivot[2]) * cT],
    });
  } else {
    const cb = Math.cos(bt);
    const sb = Math.sin(bt);
    const stretch = shape.stretch;
    const endY = neckLen + shape.endY * hr;
    const endZ = shape.endZ * hr;
    // Skull centre: placed so the neck end (endY, endZ) coincides with the skull connection point.
    const hc: Vec3 = v3(0, endY - (shape.conn[0] * cb - shape.conn[1] * sb) * hr, endZ - (shape.conn[0] * sb + shape.conn[1] * cb) * hr);
    // Skull-local (x, y, z) in absolute units to the head-group frame (tilted about x).
    const at = (x: number, y: number, z: number): Vec3 => v3(hc[0] + x, hc[1] + y * cb - z * sb, hc[2] + y * sb + z * cb);
    const axis = [0, -sb, cb] as const; // skull long axis, pointing forward and down
    const along = (from: Vec3, d: number): Vec3 => v3(from[0], from[1] + axis[1] * d, from[2] + axis[2] * d);
    const skullRot = v3(bt, 0, 0);
    const axisRot = v3(Math.PI / 2 + bt, 0, 0); // cylinders and cones: their +y axis follows the skull axis
    const head3 = { group: 'head' as const };

    // Curved neck: four points, base at the pivot, rising and arcing forward (+z) and ending at the rear-lower skull.
    const neckPts: Vec3[] = [v3(0, 0, 0), v3(0, endY * 0.4, -0.1 * endZ), v3(0, endY * 0.75, 0.3 * endZ), v3(0, endY, endZ)];
    add({
      kind: 'tube', name: 'neck', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(head.primary),
      params: { radius: r4(NECK_RADIUS_RATIO * H) }, group: 'head',
      points: neckPts,
    });
    // L47: no segment rings on any neck; the neck is a smooth tube only.
    add({
      kind: 'sphere', name: 'head', position: hc, scale: v3(1, 1, stretch), rotation: skullRot,
      color: col(head.primary), params: { radius: r4(hr) }, ...head3,
    });

    // Eyes on the skull sides, near mid height and a little above the snout-root line, ahead of the skull centre.
    const eyeY = 0.15;
    const eyeZ = 0.25 * stretch;
    const eyeX = 0.97 * Math.sqrt(1 - eyeY ** 2 - (eyeZ / stretch) ** 2);
    for (const side of [-1, 1]) {
      const eyeR = EYE_RADIUS_RATIO * H;
      const eyeCx = side * eyeX * hr;
      add({
        kind: 'sphere', name: side < 0 ? 'eye-left' : 'eye-right', position: at(eyeCx, eyeY * hr, eyeZ * hr),
        scale: v3(1, wilted ? WILT_EYE_SCALE_Y : 1, 1), rotation: skullRot,
        color: col(EYE_COLOR), params: { radius: r4(eyeR) }, ...head3,
      });
      if (wilted) {
        // Eyelid: a flat sphere in the head colour over the upper half of the eye, so the eye reads as half-closed skin.
        // L68: lid height and depth from the closure target (lidSolve).
        const lidHy = WILT_LID_RADIUS_MULT * eyeR * WILT_LID_SCALE_Y;
        const lidDz = -lidSink(lidHy, WILT_LID_RADIUS_MULT * eyeR);
        const sol = lidSolve(close, eyeR * WILT_EYE_SCALE_Y, eyeR, lidHy, WILT_LID_RADIUS_MULT * eyeR, lidDz);
        add({
          kind: 'sphere', name: side < 0 ? 'lid-left' : 'lid-right',
          position: at(eyeCx + side * WILT_LID_OUT * eyeR, eyeY * hr + sol.lift, eyeZ * hr + lidDz),
          scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * eyeR)), rotation: skullRot, color: col(head.primary),
          params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
        });
      }
      // Small glossy highlight on the eye. Fresh: up, forward and outward. Wilted: in the lower, uncovered part of the eye.
      const d = 0.8 * eyeR;
      const off = (wilted ? [side * 0.45 * eyeR, -0.3 * eyeR, 0.75 * eyeR] : [side * 0.55, 0.6, 0.55].map((c) => (c * d) / 0.964)) as [number, number, number];
      add({
        kind: 'sphere', name: side < 0 ? 'eye-highlight-left' : 'eye-highlight-right',
        position: at(eyeCx + off[0], eyeY * hr + off[1], eyeZ * hr + off[2]),
        scale: v3(1, wilted ? WILT_EYE_SCALE_Y : 1, 1), rotation: skullRot, color: col(EYE_HIGHLIGHT_COLOR),
        params: { radius: r4(EYE_HIGHLIGHT_RADIUS_RATIO * eyeR) }, ...head3,
      });
    }

    switch (model.headFamily) {
      case 'Mammalia': {
        add({
          kind: 'sphere', name: 'muzzle', position: at(0, -0.2 * hr, (stretch - 0.2) * hr), scale: v3(1, 0.8, 1.2), rotation: skullRot,
          color: col(head.secondary), params: { radius: r4(0.4 * hr) }, ...head3,
        });
        for (const side of [-1, 1]) {
          add({
            kind: 'cone', name: side < 0 ? 'ear-left' : 'ear-right', position: at(side * 0.62 * hr, 0.86 * hr, -0.05 * hr), scale: v3(1, 1, 1),
            rotation: v3(bt, 0, -side * 0.35), color: col(head.secondary), params: { radius: r4(hr * 0.3), height: r4(hr * 0.6) }, ...head3,
          });
        }
        break;
      }
      case 'Aves': {
        // Beak along the tilted skull axis. (Corvus has its own builder since L59 and never reaches here.)
        const k = 1;
        const root = at(0, -0.05 * hr, (stretch - 0.1) * hr);
        add({
          kind: 'cone', name: 'beak', position: along(root, 0.3 * k * hr), scale: v3(1, 1, 1),
          rotation: axisRot, color: col(head.accent), params: { radius: r4(hr * 0.25 * k), height: r4(hr * 0.6 * k) }, ...head3,
        });
        break;
      }
      default:
        break; // generic head and eyes only
    }
  }

  // Limbs at body base (legs) or sides (sails, wings).
  const l = model.limbs;
  if (l.type === 'sails' || l.type === 'wings') {
    const c = Math.max(2, l.sailCount > 0 ? l.sailCount : l.count);
    const reach = l.type === 'wings' ? 0.8 : 0.65;
    for (let i = 0; i < c; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2);
      add({
        kind: 'cone', name: `${l.type === 'wings' ? 'wing' : 'sail'}-${i}`,
        position: v3(side * limbBody.w * 1.05, limbBody.cy + (0.3 - row * 0.37) * limbBody.hy, 0), scale: v3(1, 1, 0.25),
        rotation: v3(0, 0, -side * (wilted ? 2.2 : 1.2)), color: col(body.accent),
        params: { radius: r4(0.3 * model.bulk), height: r4(reach * model.bulk) },
      });
    }
  } else if (!seahorse) {
    // (The seahorse has no legs or feet: they read as rods at the foot of its coiled tail.)
    const c = Math.max(2, l.count);
    const h = (l.type === 'long' ? 0.9 : 0.35) * model.bulk;
    const footR = 0.13 * LEG_FOOT_SCALE * model.bulk;
    const cap = footR * LEG_FOOT_SQUASH; // L45: the leg ends in a squashed sphere instead of a flat cylinder end
    for (let i = 0; i < c; i++) {
      const x = c === 1 ? 0 : (-48 + (96 * i) / (c - 1)) / 70;
      const lx = x * limbBody.w * 0.7;
      const lz = x < 0 ? 0.15 * limbBody.w : -0.15 * limbBody.w;
      add({
        kind: 'cylinder', name: `leg-${i}`, position: v3(lx, (h + cap) / 2, lz), scale: v3(1, 1, 1),
        rotation: v3(0, 0, 0), color: col(body.secondary),
        params: { radiusTop: r4(0.1 * model.bulk), radiusBottom: r4(footR), height: r4(h - cap) },
      });
      add({
        kind: 'sphere', name: `foot-${i}`, position: v3(lx, cap, lz), scale: v3(1, LEG_FOOT_SQUASH, 1), rotation: v3(0, 0, 0),
        color: col(body.secondary), params: { radius: r4(footR) },
      });
    }
  }

  // Earthquake: flat ripples on the ground, none without aura or when wilted. No rings around the body.
  const a = model.aura;
  if (!wilted && a !== null) {
    const count = rippleCount(a.size);
    const color = rippleBright(mixHex(RIPPLE_COLD, RIPPLE_HOT, clamp01(a.colorHeat)));
    const rawOuter = (i: number): number => (1.25 + 0.9 * a.size) * (1 + 0.42 * i) * model.bulk;
    const maxOuter = (RIPPLE_STAGE_FRACTION * nominalTop) / STAGE_FILL / 2;
    const fit = count > 0 ? Math.min(1, maxOuter / rawOuter(count - 1)) : 1;
    for (let i = 0; i < count; i++) {
      const outer = rawOuter(i) * fit;
      const width = 0.06 * model.bulk * fit;
      add({
        kind: 'ring', name: `ripple-${i}`, position: v3(0, 0.01, 0), scale: v3(1, 1, 1), rotation: v3(-Math.PI / 2, 0, 0),
        color, opacity: r4((0.2 + 0.35 * clamp01(a.colorHeat)) * (1 - 0.28 * i)),
        params: { innerRadius: r4(outer - width), outerRadius: r4(outer) },
      });
    }
  }

  if (wilted && !seahorse) applyWiltEyes(parts, droopDeg); // the seahorse places its own wilted gaze

  return {
    wilted,
    headGroup: { pivot, tilt: seahorse ? 0 : tilt, baseTilt: r4(bt) }, // seahorse: the droop is baked into the spine and its head parts
    wilt: wilted
      ? {
          saturationMult: WILT_SATURATION_MULT, lightnessDelta: WILT_LIGHTNESS_DELTA, lightnessFloor: WILT_LIGHTNESS_FLOOR,
          headTilt: tilt, bodyScale: v3(...WILT_BODY_SCALE),
        }
      : null,
    parts,
    breathe: wilted ? { ...BREATHE_WILTED } : { ...BREATHE_FRESH },
    tremorAmplitude: tremorAmplitude(model, health),
    lighting: LIGHTING,
    framing: { height: r4(nominalTop) },
  };
}
