import type { CreatureModel, HealthState } from '../types.ts';
import { tremorAmplitude } from './svg.ts';
import { fnv1a, mulberry32 } from '../creature/seed.ts';
import { LIGHT_PART_LIGHTNESS_DELTA, LIGHT_PART_SATURATION_DELTA } from '../creature/color-rules.ts';
import { buildKoalaExtras, type MeshData } from './koala-extras.ts';
import { buildKoalaSweep, sweepFront, sweepTop, type SweepSpec } from './koala-body.ts';
import {
  OWL_BEAK_84, OWL_DECAL_DEFAULT, OWL_DISC_84, OWL_EYE_84, OWL_ROLL_TO, OWL_ROLL_Y, OWL_SCALE, OWL_TUFT_FLAT, OWL_WEATHER_RESPONSE, OWL_YB,
  owlDecalCentre, owlFront, owlHalf, owlMapY, owlRollWeight, owlShapeParams, owlSpineFacts, owlTuft, owlWorld,
  type OwlDecalSpec, type OwlShape,
} from './owl-body.ts';
import {
  bearShapeOf, BEAR_BROW_RADIUS_84, BEAR_BROWS_84, BEAR_EAR_84, BEAR_EYE_84, BEAR_INNER_EAR_84, BEAR_MOUTH_84, BEAR_MOUTH_RADIUS_84, BEAR_MUZZLE, BEAR_NOSE_84, BEAR_SCALE,
  BEAR_TAIL_84, BEAR_WEATHER_RESPONSE, BEAR_YB, bearFront, bearHalf, bearNeutralHalf, bearShapeParams, bearSpineFacts, bearTailCentre,
  type BearShape, type V3,
} from './bear-body.ts';
import {
  RAVEN_BEAK_ROOT, RAVEN_BELLY, RAVEN_SINK, RAVEN_BELLY_TOP, RAVEN_BOB, RAVEN_FLAT, RAVEN_HEAD_BACK, RAVEN_HEAD_CENTRE, RAVEN_MANDIBLE, RAVEN_MID_WEIGHT, RAVEN_MOTION_FRESH,
  RAVEN_MOTION_WILTED, RAVEN_SPINE, RAVEN_TAIL, RAVEN_WING, RAVEN_WING_PLANE_X, createRavenSurface, createTubeMesh, smoothstep01, tubeMeshTop,
  type RavenMotionSetting, type TubeMeshSpec,
} from './raven-spine.ts';

// Pure, JSON-able description of the 3D creature. No three.js, no DOM, no clock,
// no randomness: the same model and health always give the same description.
// Units: ground plane is y = 0, +z faces the viewer, rotations are radians (XYZ).

export type Vec3 = [number, number, number];

export interface ScenePart {
  // 'surface' (owl and bear): one continuous swept body, described by params (owl-body.ts: scale, posture height, weather fullness, wilt width, lean;
  // bear-body.ts: scale, weather fullness, lean); the renderer tessellates it. 'decal' (owl only): a felt patch that follows the surface, described by params (owl-body.ts OwlDecalSpec).
  kind: 'sphere' | 'torus' | 'cylinder' | 'cone' | 'tube' | 'ring' | 'sweep' | 'mesh' | 'surface' | 'decal' | 'spine' | 'ribbon';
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
  // 'sweep' only (koala body and head as one surface): ring table in world units, rebuilt into mesh buffers by koala-body.ts.
  sweep?: SweepSpec;
  // 'mesh' only (koala belly patch and arms): a ready triangle mesh in world units (MeshData).
  // Raven only (design v2.32): on a 'tube' part, a spec meshed by raven-spine.ts instead of the generic TubeGeometry (TubeMeshSpec); points are its control points.
  mesh?: MeshData | TubeMeshSpec;
  // Raven only: head bob weight 0..1 of a plain head part (a mesh part carries its weights per ring in its spec).
  bob?: number;
  // 'spine' (butterfly body and head, one swept tube, points = 8 centre-line control points / the part scale, radiusProfile as for 'tube') and
  // 'ribbon' (butterfly wing mid surface grid, points[i * (rows + 1) + j]; see butterflyRibbonMesh). The renderer builds their meshes.
  // 'spine' blends from color to color2 between the arc fractions params.blendFrom and params.blendTo.
  color2?: string;
  // Wing parts only: the part swings with its side's wing about the vertical axis through pivot (world position of the hinge).
  flap?: { side: 1 | -1; pivot: Vec3 };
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
  // roll (raven only): the posture tilt about the z axis, turning the head with the body.
  headGroup: { pivot: Vec3; tilt: number; baseTilt: number; roll?: number };
  // null when fresh.
  wilt: WiltDescription | null;
  parts: ScenePart[];
  // axes: 'xyz' scales the body uniformly (fresh); 'xz' scales only the horizontal axes (wilted, L68: a lateral breath, the height stays).
  breathe: { periodSeconds: number; amplitude: number; axes: 'xyz' | 'xz' };
  tremorAmplitude: number;
  // Lighting parameters (consumed by three-renderer.ts). Key is the only shadow caster (PCFSoft).
  lighting: LightingDescription;
  // Raven only: renderer-side idle motion (PR #85 breathe, sway, blink, head bob). speed scales the renderer's clock, amplitude scales the travel, unit is the
  // length of one demo unit in scene units. Absent for every other species.
  raven?: { motion: RavenMotionSetting; unit: number };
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

// ---- Octopus (fresh-octopus integration, from #84 fresh-octopus and #85 motion): one central sweep (belly, neck and mantle dome on one spine)
// plus exactly eight independently swept arms. All reference values below are the #84 numbers, in #84 units ("u"); the scene unit per u is the
// posture height factor (POSTURE_Y: 1 at neutral, so a neutral fresh octopus reproduces the #84 rest coordinates exactly).
// Hub: the smooth union (exponential smooth minimum, k = 18) of three ellipsoids, solved once into the radius profile of the central sweep.
export const OCTOPUS_REF = {
  k: 18,
  mantle: { c: [-0.04, 2.52, 0], r: [0.68, 0.62, 0.62] },
  neck: { c: [0.0, 1.96, 0.02], r: [0.52, 0.3, 0.48] },
  belly: { c: [0.0, 1.02, 0.0], r: [0.87, 0.78, 0.76] },
} as const;
export const OCTOPUS_SPINE_SEGMENTS = 200; // samples of the central spine, cosine-spaced in rest height so the steep poles of the hub are resolved
// The circular sweep carries the hub's front width; its depth is the mesh z factor below (least-squares rz / rx over the hub, max error 0.019 u).
export const OCTOPUS_DEPTH_RATIO = 0.8886;
export const OCTOPUS_NECK_Y = 1.96; // u: the neck centre. Head pivot, start of the droop bend and of the tap head lift, and the arms' anchor
export const OCTOPUS_MANTLE_Y = 2.52; // u: the droop bend is complete at the mantle centre; the dome above it is rigid
export const OCTOPUS_LIFT_RAMP = 0.15; // u: the tap head lift grows from 0 at the neck to full over this height (so the eyes, brows and mouth lift rigidly)
export const OCTOPUS_LEAN_START = 0.5; // u: the posture lean grows from here to the neck; the belly base stays on the ground
export const OCTOPUS_FULLNESS_KNOTS: readonly [number, number, number, number] = [0.3, 0.6, 1.4, 1.75]; // u: weather fullness weight 0 -> 1 -> 1 -> 0 (belly only)
// The eight arms of #84 in its order: [x, y, z, radius] control points (u), `face` = rough direction of the cream underside, curl = closed spiral.
export const OCTOPUS_ARMS: readonly { name: string; face: Vec3; curl?: boolean; ctrl: readonly (readonly [number, number, number, number])[] }[] = [
  { name: 'front-left-outer', face: [0.95, 0, 0.1], ctrl: [[-0.4, 2.0, 0.25, 0.24], [-0.62, 1.72, 0.5, 0.21], [-0.82, 1.38, 0.66, 0.18], [-0.98, 1.05, 0.66, 0.135], [-1.06, 0.85, 0.58, 0.09], [-1.08, 0.72, 0.5, 0.052]] },
  { name: 'front-left-inner', face: [0.95, 0, 0.15], ctrl: [[-0.2, 1.98, 0.45, 0.24], [-0.3, 1.62, 0.82, 0.2], [-0.42, 1.28, 0.95, 0.17], [-0.52, 1.0, 0.9, 0.125], [-0.58, 0.82, 0.8, 0.085], [-0.6, 0.72, 0.72, 0.052]] },
  { name: 'front-right-inner', face: [-0.95, 0, 0.15], ctrl: [[0.2, 1.98, 0.45, 0.24], [0.32, 1.62, 0.82, 0.2], [0.46, 1.28, 0.95, 0.17], [0.58, 1.02, 0.9, 0.125], [0.64, 0.86, 0.8, 0.085], [0.66, 0.78, 0.72, 0.052]] },
  { name: 'front-right-outer', face: [-0.95, 0, 0.1], ctrl: [[0.4, 2.0, 0.25, 0.24], [0.66, 1.74, 0.5, 0.21], [0.95, 1.52, 0.58, 0.18], [1.2, 1.3, 0.5, 0.15], [1.28, 1.08, 0.4, 0.105], [1.22, 0.92, 0.34, 0.065], [1.12, 0.84, 0.3, 0.05]] },
  { name: 'curl-left', curl: true, face: [0.0, -0.5, 0.85], ctrl: [[-0.3, 2.1, 0.0, 0.22], [-0.7, 2.0, 0.05, 0.2], [-1.05, 2.0, 0.05, 0.17], [-1.28, 2.14, 0.05, 0.14], [-1.3, 2.3, 0.05, 0.11], [-1.15, 2.42, 0.05, 0.085], [-0.97, 2.37, 0.05, 0.066], [-0.92, 2.22, 0.05, 0.052], [-1.02, 2.14, 0.05, 0.046]] },
  { name: 'curl-right', curl: true, face: [0.0, -0.5, 0.85], ctrl: [[0.3, 2.1, 0.0, 0.22], [0.7, 2.05, 0.05, 0.2], [1.05, 2.1, 0.05, 0.17], [1.3, 2.28, 0.05, 0.14], [1.35, 2.45, 0.05, 0.1], [1.2, 2.58, 0.05, 0.08], [1.03, 2.53, 0.05, 0.062], [0.98, 2.4, 0.05, 0.05], [1.08, 2.32, 0.05, 0.045]] },
  { name: 'rear-left', face: [0.85, 0, -0.2], ctrl: [[-0.35, 1.95, -0.2, 0.22], [-0.8, 1.78, -0.45, 0.2], [-1.12, 1.52, -0.5, 0.17], [-1.27, 1.25, -0.4, 0.13], [-1.28, 1.05, -0.3, 0.085], [-1.22, 0.95, -0.22, 0.052]] },
  { name: 'rear-right', face: [-0.85, 0, -0.2], ctrl: [[0.35, 1.95, -0.2, 0.22], [0.8, 1.78, -0.45, 0.2], [1.15, 1.55, -0.5, 0.17], [1.38, 1.3, -0.45, 0.13], [1.42, 1.05, -0.35, 0.085], [1.36, 0.92, -0.27, 0.052]] },
];
export const OCTOPUS_ARM_COUNT = 8;
export const OCTOPUS_ARM_SAMPLES = { straight: 48, curl: 64 } as const; // #84 armFrames sample counts (the spine of each field tube)
// #85: wave phases follow adjacent roots around the mantle, not the source order: arm OCTOPUS_WAVE_ORDER[n] gets phase -n x 2 pi / 8.
export const OCTOPUS_WAVE_ORDER: readonly number[] = [2, 3, 5, 7, 6, 4, 0, 1];
// #84 face details, (x, y) on the front of the field (u). Eyes: half width / height, iris and pupil radius, gaze shift (in eye radii).
export const OCTOPUS_EYES: readonly { x: number; y: number; look: readonly [number, number] }[] = [{ x: -0.12, y: 2.26, look: [0.18, -0.05] }, { x: 0.43, y: 2.35, look: [0.2, -0.04] }];
export const OCTOPUS_EYE = { rx: 0.12, ry: 0.125, depth: 0.03, irisR: 0.092, pupilR: 0.052, irisOut: 0.026, pupilOut: 0.036, highlightOut: 0.043, rimScale: 1.12 } as const;
// App lid (health expression) in eye-size ratios of the L55 lid: semi-axes x1.2 / x1.16 / x1.18 of the eyeball, fresh lift x1.667 of its half height.
export const OCTOPUS_LID = { semi: [0.144, 0.145, 0.0355], liftFresh: 0.2083 } as const;
export const OCTOPUS_BROWS: readonly (readonly (readonly [number, number])[])[] = [[[-0.29, 2.42], [-0.21, 2.5], [-0.12, 2.54]], [[0.34, 2.6], [0.43, 2.64], [0.52, 2.59]]];
export const OCTOPUS_BROW = { radius: 0.014, lift: 0.012 } as const;
export const OCTOPUS_MOUTH = { x: 0.2, y: 2.15, rx: 0.085, ry: 0.06, tongue: { rx: 0.045, ry: 0.028, shiftY: -0.02 } } as const;
// Suckers (#84): from 0.06 u past the fifth spine sample to 0.05 u before the tip, rho = max(0.028, r / 2), step 2.55 rho + 0.012; ring and dimple.
export const OCTOPUS_SUCKER = { start: 0.06, end: 0.05, rhoMin: 0.028, step: 2.55, gap: 0.012, ring: 0.74, tube: 0.34, dimple: 0.62, dimpleOut: 0.12, lift: 0.1, flat: 0.85 } as const;
// Cream underside (#84 colours the band dot(radial, inner) >= 0.66..0.8 from spine sample 4 on): a thin tube in the head tint along the inner side.
export const OCTOPUS_STRIP = { from: 4, radius: 0.68, offset: 0.35 } as const;
// Tessellation (renderer). Budget rule: the rendered surface may deviate from the reference by at most half a device pixel at a 400 px CSS stage
// with DPR 2 (800 px; the creature's nominal height fills 80% of it), i.e. 1 / 1280 of the nominal height. Counts from tests/octopus budget.
export const OCTOPUS_PIXEL_TOLERANCE = 1 / 1280;
// Smallest counts that keep every octopus tube within the tolerance over the weather range (bulk 0.8 to 1.3, all postures, lean 0 to 12 degrees,
// fresh and wilted). Rings: chord sag of the centre line plus radius interpolation error between rings; sides: r_max (1 - cos(pi / sides)).
// The sweep uses silhouette-spaced rings (meridianRings); with uniform rings it would need more than 4000. Total: 23 561 tube vertices per
// creature (main: 14 235 for the arm, strip, mantle and body meshes it replaces). octopus.test.ts pins the budget and the error.
export const OCTOPUS_TESSELLATION = {
  body: { tubular: 134, radial: 51 },
  mantle: { tubular: 104, radial: 38 },
  arms: [22, 18, 20, 30, 60, 60, 26, 26] as readonly number[],
  strips: [28, 22, 32, 30, 64, 64, 32, 34] as readonly number[],
  armRadial: 23,
  stripRadial: 18,
} as const;
export const OCTOPUS_TUBE_VERTEX_BUDGET = 24000; // per creature (all octopus tubes), about 1.7x the old meshes it replaces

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

// ---- Octopus spine, central sweep, face and arms ----
const r6 = (x: number): number => Math.round(x * 1e6) / 1e6;
const v6 = (p: Vec3): Vec3 => [r6(p[0]), r6(p[1]), r6(p[2])];

// #84 field value of the hub (exponential smooth minimum of the three ellipsoid distances; negative inside).
export function octopusHubField(x: number, y: number, z: number): number {
  const R = OCTOPUS_REF;
  let s = 0;
  for (const e of [R.mantle, R.neck, R.belly]) {
    const px = x - e.c[0], py = y - e.c[1], pz = z - e.c[2];
    const k0 = Math.hypot(px / e.r[0], py / e.r[1], pz / e.r[2]);
    const k1 = Math.hypot(px / e.r[0] ** 2, py / e.r[1] ** 2, pz / e.r[2] ** 2);
    const d = k1 < 1e-9 ? -Math.min(...e.r) : (k0 * (k0 - 1)) / k1;
    s += Math.exp(-R.k * d);
  }
  return -Math.log(s) / R.k;
}
const bisect = (g: (t: number) => number, inside: number, outside: number): number => {
  let a = inside;
  let b = outside;
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2;
    if (g(m) < 0) a = m;
    else b = m;
  }
  return (a + b) / 2;
};
export interface OctopusHubProfile { y: number[]; cx: number[]; cz: number[]; r: number[] }
let hubCache: OctopusHubProfile | null = null;
// Rest profile of the central sweep (u): for each sample height, the centre and the front half width of the hub section. Pure and cached.
export function octopusHubProfile(): OctopusHubProfile {
  if (hubCache !== null) return hubCache;
  const f = octopusHubField;
  const bottom = bisect((t) => f(0, t, 0), OCTOPUS_REF.belly.c[1], 0);
  const top = bisect((t) => f(OCTOPUS_REF.mantle.c[0], t, 0), OCTOPUS_REF.mantle.c[1], 4);
  const out: OctopusHubProfile = { y: [], cx: [], cz: [], r: [] };
  const N = OCTOPUS_SPINE_SEGMENTS;
  for (let j = 0; j <= N; j++) {
    const y = bottom + ((top - bottom) * (1 - Math.cos((Math.PI * j) / N))) / 2;
    let cx = 0;
    let cz = 0;
    let r = 0;
    if (j > 0 && j < N) {
      const x0 = out.cx[j - 1]!; // the previous section's centre is inside (the mantle centre is off the axis near the top)
      const xp = x0 + bisect((t) => f(x0 + t, y, 0), 0, 2);
      const xm = x0 - bisect((t) => f(x0 - t, y, 0), 0, 2);
      cx = (xp + xm) / 2;
      r = (xp - xm) / 2;
      const zp = bisect((t) => f(cx, y, t), 0, 2);
      const zm = bisect((t) => f(cx, y, -t), 0, 2);
      cz = (zp - zm) / 2;
    } else cx = j === N ? OCTOPUS_REF.mantle.c[0] : 0;
    out.y.push(y);
    out.cx.push(cx);
    out.cz.push(cz);
    out.r.push(r);
  }
  hubCache = out;
  return out;
}

// Weather fullness weight at rest height y (u): 1 over the middle of the belly, 0 at the base and from the neck up.
export function octopusFullnessWeight(y: number): number {
  const [a, b, c, d] = OCTOPUS_FULLNESS_KNOTS;
  return sstep(a, b, y) * (1 - sstep(c, d, y));
}

export interface OctopusSpineInput {
  unit: number; // scene units per u (the posture height factor)
  fullness: number; // weather fullness of the belly radii (1 = #84)
  leanRad: number; // posture lean about z, grows from OCTOPUS_LEAN_START to the neck and then stays
  droopRad: number; // forward bend about x from the neck to the mantle centre (0 fresh)
  squash: number; // wilt height factor below the neck (1 fresh)
}
export interface OctopusSpine {
  pts: Vec3[]; // spine samples (scene)
  rad: number[]; // front half width per sample (scene)
  yRest: number[]; // rest height of each sample (u)
  pivot: Vec3; // the neck point
  restPivot: Vec3; // the neck point before lean, squash and droop (scene)
  // Interpolated frame at rest height y (u): P, tangent T, sideways B (+x), forward N (+z), half width r.
  frameAt: (y: number) => { P: Vec3; T: Vec3; B: Vec3; N: Vec3; r: number; dr: number };
  // Point and outward normal on the elliptical section at rest height y and front offset x (scene, from the spine centre), front side.
  front: (y: number, x: number) => { pos: Vec3; normal: Vec3; T: Vec3 };
  restCx: (y: number) => number; // rest centre x of the section at rest height y (u)
}

export function octopusSpine(o: OctopusSpineInput): OctopusSpine {
  const hub = octopusHubProfile();
  const s = o.unit;
  const N = hub.y.length - 1;
  const rest: Vec3[] = hub.y.map((y, j): Vec3 => [hub.cx[j]! * s, y * s, hub.cz[j]! * s]);
  const pts: Vec3[] = [rest[0]!];
  for (let j = 1; j <= N; j++) {
    const ym = (hub.y[j]! + hub.y[j - 1]!) / 2;
    let d = vsub(rest[j]!, rest[j - 1]!);
    if (ym <= OCTOPUS_NECK_Y) d = [d[0], d[1] * o.squash, d[2]];
    const a = o.leanRad * sstep(OCTOPUS_LEAN_START, OCTOPUS_NECK_Y, ym);
    d = [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a), d[2]];
    // Species droop: ONE smooth forward bend of the head side (positive = forward); no second angle on the head group.
    const b = o.droopRad * sstep(OCTOPUS_NECK_Y, OCTOPUS_MANTLE_Y, ym);
    d = [d[0], d[1] * Math.cos(b) - d[2] * Math.sin(b), d[1] * Math.sin(b) + d[2] * Math.cos(b)];
    pts.push(vadd(pts[j - 1]!, d));
  }
  const rad = hub.r.map((r, j) => r * s * (1 + (o.fullness - 1) * octopusFullnessWeight(hub.y[j]!)));
  // Fractional sample index of rest height y (the samples are cosine-spaced, so invert the spacing).
  const idx = (y: number): number => {
    const q = Math.max(-1, Math.min(1, 1 - (2 * (y - hub.y[0]!)) / (hub.y[N]! - hub.y[0]!)));
    return (Math.acos(q) / Math.PI) * N;
  };
  const lerpAt = <T extends number | Vec3>(arr: T[], y: number): T => {
    const f = idx(y);
    const i = Math.min(N - 1, Math.floor(f));
    const w = f - i;
    const a = arr[i]!;
    const b = arr[i + 1]!;
    if (typeof a === 'number') return (a + ((b as number) - a) * w) as T;
    return [0, 1, 2].map((c) => (a as Vec3)[c]! + ((b as Vec3)[c]! - (a as Vec3)[c]!) * w) as T;
  };
  const frameAt = (y: number): { P: Vec3; T: Vec3; B: Vec3; N: Vec3; r: number; dr: number } => {
    const e = 0.005; // u
    const pa = lerpAt(pts, y - e);
    const pb = lerpAt(pts, y + e);
    const T = vnorm(vsub(pb, pa));
    const B = vnorm(vadd([1, 0, 0], T, -T[0]));
    const ds = Math.hypot(...vsub(pb, pa)) || 1;
    return { P: lerpAt(pts, y), T, B, N: vcross(B, T), r: lerpAt(rad, y), dr: (lerpAt(rad, y + e) - lerpAt(rad, y - e)) / ds };
  };
  const front = (y: number, x: number): { pos: Vec3; normal: Vec3; T: Vec3 } => {
    const f = frameAt(y);
    const sphi = Math.max(-1, Math.min(1, x / f.r));
    const cphi = Math.sqrt(1 - sphi * sphi);
    const Z = OCTOPUS_DEPTH_RATIO;
    const pos = vadd(vadd(f.P, f.B, f.r * sphi), f.N, Z * f.r * cphi);
    const normal = vnorm(vadd(vadd([f.B[0] * sphi, f.B[1] * sphi, f.B[2] * sphi], f.N, cphi / Z), f.T, -f.dr));
    return { pos, normal, T: f.T };
  };
  const neck = (y: number): Vec3 => lerpAt(rest, y);
  return { pts, rad, yRest: hub.y, pivot: lerpAt(pts, OCTOPUS_NECK_Y), restPivot: neck(OCTOPUS_NECK_Y), frameAt, front, restCx: (y) => lerpAt(hub.cx, y) };
}

// #84 surface.js spline (uniform Catmull-Rom with clamped end points) and the armFrames of fresh-octopus, unchanged.
function refSpline(pts: readonly (readonly number[])[], samples: number): number[][] {
  const n = pts.length;
  const get = (i: number): readonly number[] => pts[Math.max(0, Math.min(n - 1, i))]!;
  const out: number[][] = [];
  const segs = n - 1;
  for (let s = 0; s <= samples; s++) {
    const u = (s / samples) * segs;
    const i = Math.min(segs - 1, Math.floor(u));
    const t = u - i;
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    out.push([0, 1, 2].map((a) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * p1[a]! + (-p0[a]! + p2[a]!) * t + (2 * p0[a]! - 5 * p1[a]! + 4 * p2[a]! - p3[a]!) * t2 + (-p0[a]! + 3 * p1[a]! - 3 * p2[a]! + p3[a]!) * t3);
    }));
  }
  return out;
}
export interface OctopusArmFrame { p: Vec3; r: number; T: Vec3; inner: Vec3; s: number }
export function octopusArmFrames(i: number): OctopusArmFrame[] {
  const arm = OCTOPUS_ARMS[i]!;
  const samples = arm.curl === true ? OCTOPUS_ARM_SAMPLES.curl : OCTOPUS_ARM_SAMPLES.straight;
  const pts = refSpline(arm.ctrl.map((c) => [c[0], c[1], c[2]]), samples) as Vec3[];
  const rad = refSpline(arm.ctrl.map((c) => [c[3], 0, 0]), samples).map((p) => Math.max(0.001, p[0]!));
  const n = pts.length;
  const out: OctopusArmFrame[] = [];
  let len = 0;
  for (let k = 0; k < n; k++) {
    const T = vnorm(vsub(pts[Math.min(n - 1, k + 1)]!, pts[Math.max(0, k - 1)]!));
    const d = vdot(arm.face, T);
    let inner = vnorm(vadd(arm.face, T, -d));
    if (arm.curl === true) {
      const p0 = pts[Math.max(0, k - 2)]!, p1 = pts[k]!, p2 = pts[Math.min(n - 1, k + 2)]!;
      const c: Vec3 = [p0[0] - 2 * p1[0] + p2[0], p0[1] - 2 * p1[1] + p2[1], p0[2] - 2 * p1[2] + p2[2]];
      const cp = vadd(c, T, -vdot(c, T));
      if (Math.hypot(...cp) > 1e-4) {
        const w = sstep(0.35, 0.6, k / (n - 1));
        const cn = vnorm(cp);
        inner = vnorm([0, 1, 2].map((q) => inner[q]! * (1 - w) + cn[q]! * w) as Vec3);
      }
    }
    if (k > 0) len += Math.hypot(...vsub(pts[k]!, pts[k - 1]!));
    out.push({ p: pts[k]!, r: rad[k]!, T, inner, s: len });
  }
  return out;
}
export const octopusWavePhase = (i: number): number => (-OCTOPUS_WAVE_ORDER.indexOf(i) * 2 * Math.PI) / OCTOPUS_ARM_COUNT;

export interface OctopusBuildInput extends OctopusSpineInput {
  k: number; // the old horizontal body scale: the mesh factor of the sweep (x, y; z also x OCTOPUS_DEPTH_RATIO), divided out of its points and radii
  wilted: boolean;
  close: number; // L68 wilted lid closure
}
// Index of the narrowest hub section between the belly and the neck: the colour seam between the body (weather) and the mantle (head) sweeps.
export function octopusWaistIndex(): number {
  const hub = octopusHubProfile();
  let best = -1;
  hub.y.forEach((y, j) => {
    if (y > OCTOPUS_REF.belly.c[1] && y < OCTOPUS_NECK_Y && (best < 0 || hub.r[j]! < hub.r[best]!)) best = j;
  });
  return best;
}

// Builds the central sweep ('body' below the waist in the weather colour, 'mantle' above it in the head colour; one spine, one profile, a shared
// seam ring), the face and the eight arms. Returns the head pivot (the neck point on the spine).
function buildOctopus(add: AddPart, col: (hex: string) => string, model: CreatureModel, o: OctopusBuildInput): Vec3 {
  const s = o.unit;
  const { wilted, close, k } = o;
  const sp = octopusSpine(o);
  const pivot = sp.pivot;
  const head = model.palettes.head;
  const skin = col(head.primary); // mantle, arms, lids (#84 green parts); the belly keeps the weather body colour
  const head3 = { group: 'head' as const };
  const hp = (w: Vec3): Vec3 => v3(w[0] - pivot[0], w[1] - pivot[1], w[2] - pivot[2]);
  const Z = OCTOPUS_DEPTH_RATIO;
  const TS = OCTOPUS_TESSELLATION;

  // --- The central sweep, split at the waist into two tubes on the same spine.
  const waist = octopusWaistIndex();
  const sweep = (name: string, from: number, to: number, color: string, extra: Record<string, number>, tess: { tubular: number; radial: number }): void => {
    const pts = sp.pts.slice(from, to + 1);
    const rad = sp.rad.slice(from, to + 1);
    const cum: number[] = [0];
    for (let j = 1; j < pts.length; j++) cum.push(cum[j - 1]! + Math.hypot(...vsub(pts[j]!, pts[j - 1]!)));
    const total = cum[cum.length - 1]!;
    add({
      kind: 'tube', name, position: v3(0, 0, 0), scale: v3(k, k, k * Z), rotation: v3(0, 0, 0), color,
      params: { radius: r4(Math.max(...rad) / k), tubularSegments: tess.tubular, radialSegments: tess.radial, meridianRings: 1, ...extra },
      radiusProfile: rad.map((r, j) => ({ t: r6(cum[j]! / total), radius: r6(r / k) })),
      points: pts.map((p): Vec3 => [r6(p[0] / k), r6(p[1] / k), r6(p[2] / (k * Z))]),
    });
  };
  sweep('body', 0, waist, col(model.palettes.body.primary), {}, TS.body);
  // Plain numbers for the renderer's tap head lift and idle motion (scene units). No time state.
  sweep('mantle', waist, sp.pts.length - 1, skin, {
    liftPivotY: r6(pivot[1]), liftPivotZ: r6(pivot[2]), liftRamp: r6(OCTOPUS_LIFT_RAMP * s), refUnit: r6(s),
  }, TS.mantle);

  // --- Eyes (#84 positions and sizes) as app layers: dark rim, eyeball, iris, pupil, highlight, glint; the lid in both states (health expression).
  const E = OCTOPUS_EYE;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const rimColor = col(headShade(headShade(head.primary)));
  OCTOPUS_EYES.forEach((eye, ei) => {
    const nm = ei === 0 ? 'left' : 'right';
    const sf = sp.front(eye.y, (eye.x - sp.restCx(eye.y)) * s); // #84 frontAt(x, y): the front surface point at that x and height
    const n = sf.normal;
    const pitch = Math.atan2(-n[1], n[2]);
    const yaw = Math.atan2(n[0], Math.hypot(n[1], n[2]));
    const rot = v3(pitch, yaw, 0);
    const right: Vec3 = [Math.cos(yaw), Math.sin(yaw) * Math.sin(pitch), -Math.sin(yaw) * Math.cos(pitch)];
    const up: Vec3 = [0, Math.cos(pitch), Math.sin(pitch)];
    const at = (out: number, dx: number, dy: number): Vec3 => hp(vadd(vadd(vadd(sf.pos, n, out * s), right, dx * s), up, dy * s));
    const sh: [number, number] = [eye.look[0] * E.rx, eye.look[1] * E.ry];
    const layer = (name: string, semi: readonly [number, number, number], pos: Vec3, color: string, sy = wy): void => {
      add({
        kind: 'sphere', name, position: pos, scale: v3(1, (semi[1] / semi[0]) * sy, semi[2] / semi[0]), rotation: rot, color,
        params: { radius: r4(semi[0] * s) }, ...head3,
      });
    };
    layer(`eye-rim-${nm}`, [E.rx * E.rimScale, E.ry * E.rimScale, E.depth * 0.8], at(-0.006, 0, 0), rimColor);
    layer(`eye-${nm}`, [E.rx, E.ry, E.depth], at(0, 0, 0), col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, [E.irisR, E.irisR, 0.012], at(E.irisOut - 0.012, sh[0], sh[1]), col(headShade(head.secondary)));
    layer(`eye-pupil-${nm}`, [E.pupilR, E.pupilR, 0.008], at(E.pupilOut - 0.008, sh[0], sh[1]), col(EYE_COLOR));
    const L = OCTOPUS_LID;
    const lidOut = wilted ? -lidSink(L.semi[1], L.semi[2]) : 0;
    const sol = wilted ? lidSolve(close, E.ry * wy, E.depth, L.semi[1], L.semi[2], lidOut) : { lift: L.liftFresh, depth: L.semi[2] };
    add({
      kind: 'sphere', name: `lid-${nm}`, position: at(lidOut, 0, sol.lift), scale: v3(1, L.semi[1] / L.semi[0], sol.depth / L.semi[0]), rotation: rot,
      color: skin, params: { radius: r4(L.semi[0] * s) }, ...head3,
    });
    const hr = E.pupilR * 0.42;
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(E.highlightOut, sh[0] + E.irisR * 0.28, (wilted ? -E.irisR * 0.3 : sh[1] + E.irisR * 0.3) * wy),
      scale: v3(1, wy, 0.3), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(hr * s) }, ...head3,
    });
    if (!wilted) {
      add({
        kind: 'sphere', name: `eye-glint-${nm}`, position: at(E.highlightOut, sh[0] - E.irisR * 0.22, sh[1] - E.irisR * 0.28),
        scale: v3(1, 1, 0.3), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(E.pupilR * 0.2 * s) }, ...head3,
      });
    }
  });
  // Brows and mouth (#84 reference details), in colours derived from the head palette.
  OCTOPUS_BROWS.forEach((brow, bi) => {
    const pts = brow.map(([x, y]) => {
      const f = sp.front(y, (x - sp.restCx(y)) * s);
      return hp(vadd(f.pos, f.normal, OCTOPUS_BROW.lift * s));
    });
    add({
      kind: 'tube', name: `brow-${bi === 0 ? 'left' : 'right'}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: rimColor,
      params: { radius: r4(OCTOPUS_BROW.radius * s) }, points: pts, ...head3,
    });
  });
  {
    const M = OCTOPUS_MOUTH;
    const f = sp.front(M.y, (M.x - sp.restCx(M.y)) * s);
    const n = f.normal;
    const pitch = Math.atan2(-n[1], n[2]);
    const yaw = Math.atan2(n[0], Math.hypot(n[1], n[2]));
    const up: Vec3 = [0, Math.cos(pitch), Math.sin(pitch)];
    add({
      kind: 'sphere', name: 'mouth', position: hp(vadd(f.pos, n, 0.004 * s)), scale: v3(1, M.ry / M.rx, 0.15), rotation: v3(pitch, yaw, 0),
      color: col(mouthInnerColor(head.primary)), params: { radius: r4(M.rx * s) }, ...head3,
    });
    add({
      kind: 'sphere', name: 'mouth-tongue', position: hp(vadd(vadd(f.pos, n, 0.01 * s), up, M.tongue.shiftY * s)), scale: v3(1, M.tongue.ry / M.tongue.rx, 0.2),
      rotation: v3(pitch, yaw, 0), color: col(headTint(mouthInnerColor(head.primary))), params: { radius: r4(M.tongue.rx * s) }, ...head3,
    });
  }

  // --- Arms: the #84 frames, scaled by the unit, turned with the posture lean about the neck and carried with the neck (squash, lean).
  const tint = col(headTint(head.primary));
  const dimple = col(mixHex(headTint(head.primary), headShade(headShade(head.primary)), 0.5));
  const cl = Math.cos(o.leanRad);
  const sl = Math.sin(o.leanRad);
  const rz = (v: Vec3): Vec3 => [v[0] * cl - v[1] * sl, v[0] * sl + v[1] * cl, v[2]];
  const place = (q: Vec3): Vec3 => vadd(pivot, rz(vsub([q[0] * s, q[1] * s, q[2] * s], sp.restPivot)));
  for (let i = 0; i < OCTOPUS_ARM_COUNT; i++) {
    const fr = octopusArmFrames(i);
    const n = fr.length;
    const side = Math.sign(fr[0]!.p[0]);
    const meta = (u0: number, u1: number): Record<string, number> => ({
      armIndex: i, waveSide: side, wavePhase: r6(octopusWavePhase(i)), waveUnit: r6(s), u0: r6(u0), u1: r6(u1),
    });
    const P = fr.map((f) => place(f.p));
    const total = fr[n - 1]!.s;
    const tess = TS.arms[i]!;
    add({
      kind: 'tube', name: `arm-${i}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: skin,
      params: { radius: r4(fr[0]!.r * s), tubularSegments: tess, radialSegments: TS.armRadial, ...meta(0, 1) },
      radiusProfile: fr.map((f) => ({ t: r6(f.s / total), radius: r6(f.r * s) })), points: P.map(v6),
    });
    add({
      kind: 'sphere', name: `arm-tip-${i}`, position: v6(P[n - 1]!), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: skin,
      params: { radius: r6(fr[n - 1]!.r * s), ...meta(1, 1) },
    });
    // Cream underside: a thin tube along the inner side from spine sample 4 (every second sample, so u stays linear in the point index).
    const S = OCTOPUS_STRIP;
    const idx: number[] = [];
    for (let q = S.from; q < n; q += 2) idx.push(q);
    if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
    const stripPts = idx.map((q) => place(vadd(fr[q]!.p, fr[q]!.inner, fr[q]!.r * S.offset)));
    const scum: number[] = [0];
    for (let q = 1; q < stripPts.length; q++) scum.push(scum[q - 1]! + Math.hypot(...vsub(stripPts[q]!, stripPts[q - 1]!)));
    add({
      kind: 'tube', name: `arm-strip-${i}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: tint,
      params: { radius: r4(S.radius * fr[S.from]!.r * s), tubularSegments: TS.strips[i]!, radialSegments: TS.stripRadial, ...meta(S.from / (n - 1), 1), uStep: 2 / (n - 1) },
      radiusProfile: idx.map((q, j) => ({ t: r6(scum[j]! / scum[scum.length - 1]!), radius: r6(S.radius * fr[q]!.r * s * Math.max(0.15, sstep(3, 8, q))) })),
      points: stripPts.map(v6),
    });
    // Suckers (#84 placement and sizes): a flattened ring and a dimple disc on the inner side.
    const U = OCTOPUS_SUCKER;
    let at = fr[4]!.s + U.start;
    let kk = 0;
    while (at < total - U.end) {
      const q = fr.findIndex((f) => f.s >= at);
      if (q < 0) break;
      const f = fr[q]!;
      const rho = Math.max(U.rhoMin, f.r * 0.5);
      const nrm = vnorm(rz(f.inner));
      const tan = vnorm(rz(f.T));
      const base = place(vadd(f.p, f.inner, f.r));
      const pos = (out: number): Vec3 => v6(vadd(base, nrm, out * s));
      const weight = (out: number): Record<string, number> => ({ waveWeight: r6(1 - sstep(1, 2.8, ((f.r + out) / f.r) ** 2)) }); // #85 falloff off the spine
      add({
        kind: 'torus', name: `sucker-${i}-${kk}-rim`, position: pos(rho * U.lift), scale: v3(1, 1, U.flat), rotation: v3(...eulerForAxis('z', nrm, tan)), color: tint,
        params: { radius: r6(rho * U.ring * s), tube: r6(rho * U.tube * s), ...meta(q / (n - 1), q / (n - 1)), ...weight(rho * U.lift) },
      });
      add({
        kind: 'cylinder', name: `sucker-${i}-${kk}-dish`, position: pos(rho * (U.lift + U.dimpleOut * U.flat)), scale: v3(1, 1, 1), rotation: v3(...eulerForAxis('y', nrm, tan)),
        color: dimple, params: { radiusTop: r6(rho * U.dimple * s), radiusBottom: r6(rho * U.dimple * s), height: r6(0.004 * s), ...meta(q / (n - 1), q / (n - 1)), ...weight(rho * (U.lift + U.dimpleOut * U.flat)) },
      });
      at += rho * U.step + U.gap;
      kk++;
    }
  }
  return v3(...pivot);
}

// Tube ring placement for parts that set params.meridianRings (the octopus sweep): ring i of N sits at the arc fraction where the silhouette
// curve (arc length along the centre line, radius) has covered i / N of its own length, so the steep poles of the hub get as many rings as
// the flanks. Pure; the renderer applies it. profile = the part's radiusProfile, length = arc length of the centre line.
export function meridianRingParams(profile: readonly { t: number; radius: number }[], length: number, N: number): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    cum.push(cum[i - 1]! + Math.hypot((b.t - a.t) * length, b.radius - a.radius));
  }
  const total = cum[cum.length - 1]!;
  const out: number[] = [];
  let j = 1;
  for (let i = 0; i <= N; i++) {
    const m = (total * i) / N;
    while (j < profile.length - 1 && cum[j]! < m) j++;
    const a = profile[j - 1]!;
    const b = profile[j]!;
    const span = cum[j]! - cum[j - 1]!;
    out.push(i === N ? 1 : i === 0 ? 0 : a.t + ((b.t - a.t) * (m - cum[j - 1]!)) / (span || 1));
  }
  return out;
}

// ---- Octopus idle motion (#85 fresh-common/motion.js, octopus branch): pure functions of an explicit time; nothing is stored in the description ----
export interface MotionRates { speed: number; amplitude: number }
export const OCTOPUS_MOTION_FRESH: MotionRates = { speed: 1, amplitude: 1 };
export const OCTOPUS_MOTION_WILTED: MotionRates = { speed: 0.55, amplitude: 0.35 };
export const octopusMotionRates = (wilted: boolean): MotionRates => ({ ...(wilted ? OCTOPUS_MOTION_WILTED : OCTOPUS_MOTION_FRESH) });
// #85 clock: the motion time advances by the frame step, clamped to 0.05 s, times the speed (so a hidden tab does not jump the phase).
export const octopusAdvanceTime = (time: number, dtSeconds: number, speed: number): number => time + Math.max(0, Math.min(0.05, dtSeconds)) * speed;

export interface OctopusIdlePose { floatY: number; rotZ: number; rotX: number; breath: number; blink: number; shadow: number }
// #85: float 0.032 u (raised sine at 1.28 rad/s), roll 0.018 at 0.91, pitch 0.009 at 0.78, breath 1.6% at 1.52 (height x0.32), an eased blink
// pulse every 4.65 s, and the contact shadow shrinking 4% with the float. `unit` = scene units per u.
export function octopusIdle(time: number, amplitude: number, unit: number): OctopusIdlePose {
  const a = amplitude;
  const cycle = (time + 1.15) % 4.65;
  const lift = Math.sin(time * 1.28);
  return {
    floatY: (0.5 + 0.5 * lift) * 0.032 * a * unit,
    rotZ: Math.sin(time * 0.91) * 0.018 * a,
    rotX: Math.sin(time * 0.78) * 0.009 * a,
    breath: Math.sin(time * 1.52) * 0.016 * a,
    blink: Math.min(1, a) * 0.985 * sstep(0, 0.095, cycle) * (1 - sstep(0.12, 0.27, cycle)),
    shadow: 1 - lift * 0.04 * a,
  };
}

// #85 arm wave at spine parameter u (0 root .. 1 tip) of an arm: zero up to u 0.13, full from 0.64; phase staggered between the arms and along
// the arm (-4.2 u). The same offset moves the arm, its strip, its tip and its suckers, so the suckers stay on the arm in every pose.
export function octopusArmWave(time: number, amplitude: number, u: number, phase: number, side: number, unit: number, weight = 1): Vec3 {
  const w = sstep(0.13, 0.64, u) * amplitude * unit * weight;
  const arg = time * 2.05 + phase - 4.2 * u;
  const sn = Math.sin(arg);
  return [side * 0.03 * w * sn, 0.086 * w * sn, -0.075 * w * Math.cos(arg)];
}
export const OCTOPUS_WAVE_REACH = Math.hypot(0.03, 0.086, 0.075); // largest wave offset per u at amplitude 1

export interface OctopusArmBinding { armIndex: number; waveSide: number; wavePhase: number; waveUnit: number; u0: number; u1: number; weight: number }
export function octopusArmOf(part: ScenePart): OctopusArmBinding | null {
  const p = part.params;
  if (p.armIndex === undefined || p.waveSide === undefined || p.wavePhase === undefined || p.waveUnit === undefined || p.u0 === undefined || p.u1 === undefined) return null;
  return { armIndex: p.armIndex, waveSide: p.waveSide, wavePhase: p.wavePhase, waveUnit: p.waveUnit, u0: p.u0, u1: p.u1, weight: p.waveWeight ?? 1 };
}
// Spine parameter of each ring of an arm tube: #85 takes u from the nearest spine sample; the tube's points are those samples (u0..u1 linear).
export function octopusRingParams(points: readonly Vec3[], u0: number, u1: number, ringCentres: readonly Vec3[]): number[] {
  const m = points.length - 1;
  return ringCentres.map((c) => {
    let best = 0;
    let bd = Infinity;
    points.forEach((p, j) => {
      const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
      if (d < bd) {
        bd = d;
        best = j;
      }
    });
    return u0 + ((u1 - u0) * best) / (m || 1);
  });
}

export interface OctopusLift { kx: number; ky: number; kz: number; pivotY: number; pivotZ: number; ramp: number; unit: number }
export function octopusLiftOf(part: ScenePart | undefined): OctopusLift | null {
  if (part === undefined || part.name !== 'mantle' || part.kind !== 'tube') return null;
  const p = part.params;
  if (p.liftPivotY === undefined || p.liftPivotZ === undefined || p.liftRamp === undefined || p.refUnit === undefined) return null;
  return { kx: part.scale[0], ky: part.scale[1], kz: part.scale[2], pivotY: p.liftPivotY, pivotZ: p.liftPivotZ, ramp: p.liftRamp, unit: p.refUnit };
}
// Absolute tap head lift of the mantle sweep: each vertex turns about the x axis through the neck by -headLift x a smooth weight that is 0 at the
// neck and 1 from liftRamp above it (the head group turns by the same angle). Computed from the cached rest vertices, so nothing accumulates.
export function liftOctopusBody(rest: ArrayLike<number>, out: { [i: number]: number }, m: OctopusLift, headLift: number): void {
  for (let i = 0; i + 2 < rest.length; i += 3) {
    const y = rest[i + 1]! * m.ky;
    const z = rest[i + 2]! * m.kz;
    const th = -headLift * sstep(m.pivotY, m.pivotY + m.ramp, y);
    const dy = y - m.pivotY;
    const dz = z - m.pivotZ;
    out[i] = rest[i]!;
    out[i + 1] = (m.pivotY + dy * Math.cos(th) - dz * Math.sin(th)) / m.ky;
    out[i + 2] = (m.pivotZ + dy * Math.sin(th) + dz * Math.cos(th)) / m.kz;
  }
}

// ---- Brown bear (Ursus): one continuous core with the head embedded in it (design v2.32, integrated from the #84 fresh bear) ----
// Belly, shoulders and head are one surface (bear-body.ts): no neck, no head ellipsoid. Its shape data are the #84 field and its zero level set, at a
// matched scale (BEAR_SCALE). Ears, inner ears, muzzle, nose, eyes, brows and mouth are separate accessories placed on that surface with the #84 numbers.
// All of them but the body and the tail are children of the head group; their positions are relative to the rest pivot (the ring at BEAR_YB), so the
// head turns as one piece with the forward droop while the surface above that ring turns with it (bear-body.ts bends the spine below it).
export const BEAR_NOSE_LIGHTNESS = 0.3; // nose = darkest shade: head primary lightness x0.3 (cap 0.14)
export const BEAR_EYE_Z = 0.05; // eye ball depth semi axis (unit space); its centre is on the surface, so about half of it shows
// Eye layers: [name, radius factor of BEAR_EYE_84.r, depth semi axis, offset along the surface normal] (unit space), each front ahead of the one below.
const BEAR_EYE_LAYERS = [
  ['eye', 1, 0.05, 0],
  ['eye-iris', 0.8, 0.03, 0.028],
  ['eye-pupil', 0.41, 0.02, 0.043],
] as const;
export function bearNoseShade(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, Math.min(0.14, l * BEAR_NOSE_LIGHTNESS));
}
export function isBear(model: CreatureModel): boolean {
  return model.headFamily === 'Mammalia' && model.genus === 'Ursus';
}

// Shape of the bear for a model: matched scale, mid-spine radii from the weather (bulk and posture width), spine lean from the posture tilt.
// The height does not follow the weather, and the wilt body scale is not applied to the core (the legs keep it).
function bearShapeFor(model: CreatureModel): BearShape {
  return {
    s: BEAR_SCALE,
    fullness: 1 + BEAR_WEATHER_RESPONSE * (model.bulk * POSTURE_X[model.posture] - 1),
    lean: (model.postureTiltDeg * Math.PI) / 180,
  };
}
// Half width of the weathered core at its belly (unit 1.0), world units: the part scale of the surface, so the contact shadow and the tap sizes keep their meaning.
const bearBellyHalf = (sh: BearShape): number => sh.s * bearHalf(sh, 1.0)[0];

function buildBear(add: AddPart, col: (hex: string) => string, body: CreatureModel['palettes']['body'], head: CreatureModel['palettes']['head'], sh: BearShape, wilted: boolean, close: number): void {
  const head3 = { group: 'head' as const };
  const s = sh.s;
  const pivotY = s * BEAR_YB;
  const toHead = (p: readonly number[]): Vec3 => v3(s * p[0]!, s * p[1]! - pivotY, s * p[2]!);
  const Z0 = v3(0, 0, 0);
  const ONE = v3(1, 1, 1);
  const k = bearBellyHalf(sh);
  add({ kind: 'surface', name: 'body', position: Z0, scale: v3(k, k, k), rotation: Z0, color: col(body.primary), params: bearShapeParams(sh) });

  // Ears (#84: two flat-backed ellipsoids on the upper head, tilted outward) in the head secondary colour, with a lighter felt patch on the front of each.
  const E = BEAR_EAR_84;
  const I = BEAR_INNER_EAR_84;
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const rho = -side * E.tilt;
    const twitch = { earSide: side, earX: r4(side * E.x), earY: E.y, earZ: E.z };
    const ec: V3 = [side * E.x, E.y, E.z];
    add({
      kind: 'sphere', name: `ear-${nm}`, position: toHead(ec), scale: v3(1, E.r[1] / E.r[0], E.r[2] / E.r[0]), rotation: v3(0, 0, rho), color: col(head.secondary),
      params: { radius: r4(E.r[0] * s), ...twitch }, ...head3,
    });
    // Inner ear: a lens on the ear front. Its offset in the ear frame gives the ear front depth there; the lens rim sits 0.014 above the ear surface.
    const dx = side * I.x - ec[0];
    const dy = I.y - ec[1];
    const lx = Math.cos(-rho) * dx - Math.sin(-rho) * dy;
    const ly = Math.sin(-rho) * dx + Math.cos(-rho) * dy;
    const front = E.z + E.r[2] * Math.sqrt(Math.max(0, 1 - (lx / E.r[0]) ** 2 - (ly / E.r[1]) ** 2));
    add({
      kind: 'sphere', name: `ear-inner-${nm}`, position: toHead([side * I.x, I.y, front - I.thick + I.lift]), scale: v3(1, 1, I.thick / I.r), rotation: v3(0, 0, rho),
      color: col(lightPartTone(head.secondary)), params: { radius: r4(I.r * s), ...twitch }, ...head3,
    });
  }

  // Muzzle (#84 ellipsoid, the distinguishing snout) in the light head tone, and the dark nose on its front.
  const M = BEAR_MUZZLE;
  const N = BEAR_NOSE_84;
  add({ kind: 'sphere', name: 'muzzle', position: toHead(M.c), scale: v3(1, M.r[1] / M.r[0], M.r[2] / M.r[0]), rotation: Z0, color: col(lightPartTone(head.primary)), params: { radius: r4(M.r[0] * s) }, ...head3 });
  add({ kind: 'sphere', name: 'nose', position: toHead(N.c), scale: v3(1, N.r[1] / N.r[0], N.r[2] / N.r[0]), rotation: Z0, color: col(bearNoseShade(head.primary)), params: { radius: r4(N.r[0] * s) }, ...head3 });

  // Eyes (#84: cream ball, dark iris and pupil looking a little toward the centre line) on the front of the surface, facing its normal. Wilted: the eye is
  // squashed (WILT_EYE_SCALE_Y), the iris and pupil move up on the eyeball (applyWiltEyes), the highlight sits in the lower, uncovered part and a lid in the
  // body colour covers the top share `close`. Every eye layer carries the eye centre (bcy, bcz) for the idle blink.
  const Ey = BEAR_EYE_84;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const iris = col(headShade(head.secondary));
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const fr = bearFront(sh, side * Ey.x, Ey.y);
    const n = fr.n;
    const yaw = Math.asin(Math.max(-1, Math.min(1, n[0])));
    const pitch = Math.asin(Math.max(-1, Math.min(1, -n[1] / Math.cos(yaw))));
    const rot = v3(pitch, yaw, 0);
    // local eye axes -> unit space: R = Rx(pitch) Ry(yaw)
    const local = (x: number, y: number, z: number): V3 => {
      const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
      const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
      return [x1, y * Math.cos(pitch) - z1 * Math.sin(pitch), y * Math.sin(pitch) + z1 * Math.cos(pitch)];
    };
    const place = (lx: number, ly: number, lz: number, along: number): V3 => {
      const d = local(lx, ly, lz);
      return [fr.p[0] + n[0] * along + d[0], fr.p[1] + n[1] * along + d[1], fr.p[2] + n[2] * along + d[2]];
    };
    const centre = toHead(place(0, 0, 0, 0));
    const blink = { bcy: centre[1], bcz: centre[2] };
    const layer = (name: string, color: string, r: number, zs: number, along: number, shift: [number, number] = [0, 0]): void => {
      add({
        kind: 'sphere', name, position: toHead(place(shift[0], shift[1] * wy, 0, along)), scale: v3(1, wy, zs / r), rotation: rot, color,
        params: { radius: r4(r * s), ...blink }, ...head3,
      });
    };
    const R = Ey.r;
    const look = -side * Ey.look * R; // #84: the iris and pupil look a little toward the centre line
    layer(`eye-${nm}`, col(EYE_BALL_COLOR), R, BEAR_EYE_LAYERS[0][2], BEAR_EYE_LAYERS[0][3]);
    layer(`eye-iris-${nm}`, iris, R * BEAR_EYE_LAYERS[1][1], BEAR_EYE_LAYERS[1][2], BEAR_EYE_LAYERS[1][3], [look, 0]);
    layer(`eye-pupil-${nm}`, col(EYE_COLOR), R * BEAR_EYE_LAYERS[2][1], BEAR_EYE_LAYERS[2][2], BEAR_EYE_LAYERS[2][3], [look, 0]);
    if (wilted) {
      const eyeR = R * s;
      // L68: lid height and depth from the closure target (lidSolve), world units; the lid centre is offset from the eye centre in the eye's own axes.
      const lidHy = WILT_LID_RADIUS_MULT * eyeR * WILT_LID_SCALE_Y;
      const lidTz = BEAR_EYE_Z * s * 1.3;
      const lidDz = -lidSink(lidHy, lidTz);
      const sol = lidSolve(close, eyeR * WILT_EYE_SCALE_Y, BEAR_EYE_Z * s, lidHy, lidTz, lidDz);
      const o = local(side * WILT_LID_OUT * R, sol.lift / s, lidDz / s);
      const c = toHead([fr.p[0] + o[0], fr.p[1] + o[1], fr.p[2] + o[2]]);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: c, scale: v3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * eyeR)), rotation: rot, color: col(body.primary),
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: toHead(place(side * 0.235 * R, (wilted ? -0.21 : 0.32) * R * wy, 0, 0.052)), scale: v3(1, wy, 1), rotation: rot,
      color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(0.18 * R * s), ...blink }, ...head3,
    });
  }

  // Brows (#84 strokes on the front surface) in the darker head shade, and the mouth line on the muzzle in the nose shade; tubes half sunk in the surface.
  const stroke = (name: string, color: string, pts: readonly (readonly [number, number])[], radius: number, onMuzzle: boolean): void => {
    const q = pts.map(([x, y]): V3 => {
      if (onMuzzle) {
        const dx = (x - M.c[0]) / M.r[0];
        const dy = (y - M.c[1]) / M.r[1];
        const zm = M.c[2] + M.r[2] * Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
        const z = Math.max(zm, bearFront(sh, x, y).p[2]); // the stroke lies on the muzzle where it is ahead of the core
        const g: V3 = [dx / M.r[0], dy / M.r[1], (z - M.c[2]) / (M.r[2] * M.r[2])];
        const l = Math.hypot(...g) || 1;
        return toHead([x + (g[0] / l) * radius * 0.5, y + (g[1] / l) * radius * 0.5, z + (g[2] / l) * radius * 0.5]);
      }
      const f = bearFront(sh, x, y);
      return toHead([f.p[0] + f.n[0] * radius * 0.5, f.p[1] + f.n[1] * radius * 0.5, f.p[2] + f.n[2] * radius * 0.5]);
    });
    add({ kind: 'tube', name, position: Z0, scale: ONE, rotation: Z0, color, params: { radius: r4(radius * s) }, points: q, ...head3 });
  };
  const brow = col(headShade(head.primary));
  stroke('brow-left', brow, BEAR_BROWS_84[0]!, BEAR_BROW_RADIUS_84, false);
  stroke('brow-right', brow, BEAR_BROWS_84[1]!, BEAR_BROW_RADIUS_84, false);
  stroke('mouth', col(bearNoseShade(head.primary)), BEAR_MOUTH_84, BEAR_MOUTH_RADIUS_84, true);

  // Tail (#84 nub, same colour rule as before): on the back of the weathered, leaned body. Body-side part (no head group).
  const tc = bearTailCentre(sh, -BEAR_TAIL_84.z - bearNeutralHalf(BEAR_TAIL_84.y)[1]); // #84: centre z -1.0, the core surface there is behind it by this much
  add({ kind: 'sphere', name: 'tail', position: v3(...tc), scale: ONE, rotation: Z0, color: col(headShade(body.secondary)), params: { radius: r4(BEAR_TAIL_84.r * s) } });
}

// ---- Koala (Phascolarctos) head rebuilt (L60, design v2.23) ----
// H = full height of the creature (ground to the top of the ears). Sizes are full dimensions (width, height, depth) in H unless noted as semi-axes.
// Head-local frame as the bear: origin at the skull centre, x left/right, y up, z front. No tilt, no neck part, no muzzle.
export const KOALA_SKULL = { semi: [0.3, 0.275, 0.25] } as const; // width 0.60H, height 0.55H
export const KOALA_HEAD_OVERLAP = 0.22; // 40% of the head height sinks into the body, so no neck shows
export const KOALA_EAR = { size: [0.4, 0.4, 0.12], x: 0.32, y: 0.18, z: -0.02 } as const; // polish round 1: round 0.40H ears moved out to the head sides (centres +-0.32H, outer edges +-0.52H); the top stays at H (0.18 + 0.20 = 0.38 above the frame origin)
export const KOALA_INNER_EAR = { size: [0.23, 0.25, 0.03] } as const; // head tint, on the ear front
export const KOALA_FRINGE = { count: 8, diameter: 0.14, sink: 0.45, depthScale: 0.85 } as const; // L65: sink 0.25 to 0.45, each sphere flattened to 0.85 in depth. L63: sink = how far each sphere centre moves inward, in fringe radii, so the seam with the ear is buried.
// fluffy rim spheres; centres on the ear outline inset by one radius, so the width stays 0.96H
export const KOALA_BODY_TOP_PER_H = 1 - (0.055 + (KOALA_EAR.y + KOALA_EAR.size[1] / 2)); // body top: 0.565H, so the ear tops are at H
// Polish round 1 face layout. Heights are in H above the ground (the head frame origin is KOALA_SKULL_CENTRE_H); the head frame is local, so the
// same numbers hold when the wilt lowers the neck pivot. The nose is a short, broad, near-black pad; a small separate muzzle pad and a thin mouth
// sit below it with a gap of bare skin between them; both eyes are raised on one level above the nose and share one x and one depth rule.
const KOALA_SKULL_CENTRE_H = KOALA_BODY_TOP_PER_H + 0.055; // the head frame origin (the former skull centre) in H above the ground, 0.62H
export const KOALA_NOSE = { size: [0.2, 0.11, 0.12], y: 0.66 - KOALA_SKULL_CENTRE_H, front: 0.07 } as const; // front: how far the nose front stands out of the head surface (H)
export const KOALA_MUZZLE = { size: [0.12, 0.062, 0.06], y: 0.555 - KOALA_SKULL_CENTRE_H, front: 0.03 } as const; // small light pad under the nose, clear of it
export const KOALA_MOUTH = { size: [0.075, 0.014, 0.03], y: 0.55 - KOALA_SKULL_CENTRE_H } as const; // thin dark mouth line on the muzzle pad
export const KOALA_EYE = { x: 0.13, dy: 0.725 - 0.66, ball: [0.09, 0.09, 0.04], iris: [0.06, 0.06, 0.016], pupil: [0.038, 0.038, 0.012], highlight: 0.013 } as const; // dy: above the nose centre (eyes at 0.725H, 0.065H above the nose)
// Near-black nose: the head hue at lightness 0.07 and saturation at most 0.25, so it stays dark against any head and ear colour.
export function koalaNoseShade(primary: string): string {
  const [h, s] = rgbToHsl(primary);
  return hslToRgb(h, Math.min(0.25, s), 0.07);
}
export function isKoala(model: CreatureModel): boolean {
  return model.headFamily === 'Mammalia' && model.genus === 'Phascolarctos';
}

// Koala (PR #84 port): the body and the head are ONE swept surface (koala-body.ts); ears, nose and eyes are accessories on it.
// ctx: the unified body needs the weather (mid-spine radius via sx / sy, spine lean via the pivot x), the neck pivot and the wilt widening.
interface KoalaContext {
  bodyHeight: number; // nominal body height (2 sy)
  midScale: number; // sx / sy: the weather's width relative to its height
  pivot: Vec3; // head group pivot (world)
  pivotFresh: number; // its height without wilt
  widen: number; // wilt radial factor
}

function buildKoalaHead(add: AddPart, col: (hex: string) => string, body: CreatureModel['palettes']['body'], head: CreatureModel['palettes']['head'], k: KoalaContext, wilted: boolean, close: number): void {
  const bodyHeight = k.bodyHeight;
  const Hk = bodyHeight / KOALA_BODY_TOP_PER_H;
  const head3 = { group: 'head' as const };
  const S = KOALA_SKULL.semi;
  const cy = NECK_ROOT_SINK * bodyHeight - (KOALA_HEAD_OVERLAP - S[1]) * Hk;
  const frame = { heightUnit: Hk, midScale: k.midScale, pivotFresh: k.pivotFresh, pivot: k.pivot[1], leanX: k.pivot[0], widen: k.widen };
  const sweep = buildKoalaSweep(frame);
  const skin = col(body.primary);
  add({ kind: 'sweep', name: 'body', position: v3(0, 0, 0), scale: v3(sweep.unit, sweep.unit, sweep.unit), rotation: v3(0, 0, 0), color: skin, params: {}, sweep });
  // PR #84 belly patch (a lighter shade of the body colour, conforming to the body mesh) and the two small forward arms (the body colour).
  const extras = buildKoalaExtras(sweep, frame);
  const meshPart = (name: string, mesh: MeshData, color: string): void => add({ kind: 'mesh', name, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color, params: {}, mesh });
  meshPart('belly-patch', extras.patch, col(lightPartTone(body.primary)));
  meshPart('arm-left', extras.armLeft, skin);
  meshPart('arm-right', extras.armRight, skin);
  meshPart('leg-0', extras.legLeft, skin); // tapered hind limbs replace the generic cylinder and ball pair (see the limbs below)
  meshPart('leg-1', extras.legRight, skin);
  const loc = (x: number, y: number, z: number): Vec3 => v3(x * Hk, cy + y * Hk, z * Hk);
  const ell = (name: string, c: Vec3, size: readonly number[], color: string, semi = false): void => {
    const f = semi ? 1 : 0.5;
    add({
      kind: 'sphere', name, position: c, scale: v3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: v3(0, 0, 0), color,
      params: { radius: r4(size[0]! * f * Hk) }, ...head3,
    });
  };
  const prim = skin; // the lids are the skin they close over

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

  // Nose: one short, broad, near-black ellipsoid on the front centre; its centre follows the head surface at its height (rest pose) so the front
  // always stands out by N.front. Below it a small separate muzzle pad and a thin mouth line (the generic 'muzzle' part is not used).
  const N = KOALA_NOSE;
  const surfaceAt = (y: number): number => sweepFront(sweep, 0, k.pivot[1] + cy + y * Hk) / Hk; // front of the unified head at local height y, in H
  ell('nose', loc(0, N.y, surfaceAt(N.y) + N.front - N.size[2] / 2), N.size, col(koalaNoseShade(head.primary)));
  const M = KOALA_MUZZLE;
  ell('mouth-pad', loc(0, M.y, surfaceAt(M.y) + M.front - M.size[2] / 2), M.size, col(lightPartTone(body.primary)));
  const Mo = KOALA_MOUTH;
  ell('mouth', loc(0, Mo.y, surfaceAt(Mo.y) + M.front + 0.004 - Mo.size[2] / 2), Mo.size, col(koalaNoseShade(head.primary)));

  // Eyes: forward, left and right of the nose at the height of its upper half. Layered like the seahorse and octopus; wilted = scaled eye + lid.
  const Ey = KOALA_EYE;
  const eyeY = N.y + Ey.dy;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const zs = sweepFront(sweep, Ey.x * Hk, k.pivot[1] + cy + eyeY * Hk) / Hk; // on the unified surface at the eye's height (rest pose; the crown turns rigidly with the head)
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
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(0.01, wilted ? -0.008 : 0.012, 0.016),
      scale: v3(1, wy, 1), rotation: v3(0, 0, 0), color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(Ey.highlight * 0.5 * Hk) }, ...head3,
    });
  }
}

// (The bear's tail is built inside buildBear: a sphere centred on the core surface at bearTailCentre.)

// ---- Fukuoka owl: one continuous body with the head embedded in it (design v2.32, integrated from the #84 fresh owl) ----
// The body, the head and the face are one surface. There is no neck and no separate head ellipsoid. The shape data are the #84 field and its effective
// cross-sections (owl-body.ts); the face discs and eye layers are decals that follow that surface; the ear tufts are #84's flat tapered tubes.
// All parts but the body are children of the head group; their positions are relative to the rest pivot (the ring at OWL_YB), so the head turns as one
// piece with the forward droop while the body surface above that ring turns with it (owl-body.ts bends the spine below it).
export const OWL_IRIS_COLOR = '#e8890c'; // species colour: orange eye, a constant like EYE_COLOR; wilt (col) still applies
export function owlBeakShade(primary: string): string {
  return bearNoseShade(primary); // the darkest shade of the head primary (lightness x0.3, capped at 0.14)
}
export function isOwl(model: CreatureModel): boolean {
  return model.headFamily === 'Aves' && model.genus === 'Bubo';
}

// Shape of the owl for a model and health: matched scale, belly height from the posture (and the wilt squash), mid-spine radii from the weather.
function owlShapeFor(model: CreatureModel, wilted: boolean): OwlShape {
  return {
    s: OWL_SCALE,
    my: POSTURE_Y[model.posture] * (wilted ? WILT_BODY_SCALE[1] : 1),
    fullness: 1 + OWL_WEATHER_RESPONSE * (model.bulk * POSTURE_X[model.posture] - 1),
    mx: wilted ? WILT_BODY_SCALE[0] : 1,
    lean: (model.postureTiltDeg * Math.PI) / 180,
  };
}
// Belly extents in the sense of the generic body scale (half width, half height, half depth), used by the limbs that hang on the body.
function owlBellyScale(sh: OwlShape): Vec3 {
  const [hx, hz] = owlHalf(sh, 1.24);
  return v3(sh.s * hx, (owlMapY(sh, 1.24 + 1.22) - owlMapY(sh, 1.24 - 1.22)) / 2, sh.s * hz);
}

function buildOwl(add: AddPart, col: (hex: string) => string, body: CreatureModel['palettes']['body'], head: CreatureModel['palettes']['head'], sh: OwlShape, k: number, wilted: boolean, close: number, droopDeg: number): void {
  const head3 = { group: 'head' as const };
  const pivotY = owlMapY(sh, OWL_YB);
  const toHead = (p: readonly number[]): Vec3 => {
    const w = owlWorld(sh, [p[0]!, p[1]!, p[2]!]);
    return v3(w[0], w[1] - pivotY, w[2]);
  };
  const roll = (uy: number): Record<string, number> => ({ rw: r4(owlRollWeight(uy)), rcy: r4(owlMapY(sh, OWL_ROLL_Y) - pivotY) });
  const Z0 = v3(0, 0, 0);
  const ONE = v3(1, 1, 1);
  const prim = col(head.primary);
  const tint = col(lightPartTone(head.primary));
  const shade = col(headShade(head.primary));

  // The body: one swept surface in the body colour. The mesh scale k is the belly half width, so ripples, the contact shadow and the tap ripple keep
  // their meaning; the surface data are in units of 1 / k and the renderer tessellates it (owl-body.ts).
  add({ kind: 'surface', name: 'body', position: Z0, scale: v3(k, k, k), rotation: Z0, color: col(body.primary), params: owlShapeParams(sh) });

  const decal = (name: string, color: string, uy: number, spec: Partial<OwlDecalSpec> & { cx: number; cy: number }, extra: Record<string, number> = {}): void => {
    const d: OwlDecalSpec = { ...OWL_DECAL_DEFAULT, ...spec };
    const c = owlDecalCentre(sh, d);
    add({
      kind: 'decal', name, position: v3(...c), scale: ONE, rotation: Z0, color,
      params: { ...owlShapeParams(sh), ...d, ...roll(uy), ...extra }, ...head3,
    });
  };

  // Face discs (#84: two scalloped lobes and a bridge, felt patches on the surface), in the light head tone.
  const D = OWL_DISC_84;
  for (const side of [-1, 1]) {
    decal(`facial-disc-${side < 0 ? 'left' : 'right'}`, tint, D.y, {
      cx: side * D.x, cy: D.y, rx: D.rx, ry: D.ry, rot: D.rot * side, lobes: D.lobes, lobeDepth: D.lobeDepth, base: D.base, lift: D.lift, rings: 6, segs: 36, skin: 1,
    });
  }
  decal('facial-disc-bridge', tint, D.bridgeY, { cx: 0, cy: D.bridgeY, rx: D.bridgeRx, ry: D.bridgeRy, base: D.base, lift: D.bridgeLift, rings: 4, segs: 24, skin: 1 });

  // Eyes (#84: orange disc with a dark ring, dark pupil, two highlights), layered patches on the face disc. Wilted: the eye is squashed (WILT_EYE_SCALE_Y),
  // the pupil moves up on the eyeball (wiltGazeDeg), the highlight sits in the lower, uncovered part and a lid in the disc tone covers the top share `close`.
  const E = OWL_EYE_84;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const gaze = E.r * Math.sin((wiltGazeDeg(droopDeg) * Math.PI) / 180);
  const eyeBlink = { bcy: r4(owlMapY(sh, E.y) - pivotY) };
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const at = { cx: side * E.x, cy: E.y, rings: 4, segs: 24 };
    const layer = (name: string, color: string, r: number, base: number, lift: number, shift: [number, number] = [0, 0], rings = 4, segs = 24): void =>
      decal(name, color, E.y, { ...at, rx: r, ry: r * wy, base, lift, shiftX: shift[0], shiftY: shift[1], rings, segs }, eyeBlink);
    layer(`eye-${nm}`, col(EYE_COLOR), E.r * 1.12, 0.03, 0.004);
    layer(`eye-iris-${nm}`, col(OWL_IRIS_COLOR), E.r, 0.035, 0.004);
    layer(`eye-pupil-${nm}`, col(EYE_COLOR), E.irisR, 0.04, 0.003, [0, wilted ? gaze : 0]);
    layer(`eye-highlight-${nm}`, EYE_HIGHLIGHT_COLOR, E.pupilR * 0.42, 0.0445, 0.002, [E.irisR * 0.28, wilted ? -0.35 * E.irisR : E.irisR * 0.3], 3, 16);
    layer(`eye-highlight-small-${nm}`, EYE_HIGHLIGHT_COLOR, E.pupilR * 0.2, 0.0445, 0.002, [-E.irisR * 0.22, wilted ? -0.5 * E.irisR : -E.irisR * 0.28], 2, 12);
    if (wilted) {
      // The lid's lower edge is `close` of the squashed eye height below its top; its upper edge clears the dark ring.
      const eyeHy = E.r * wy;
      const low = eyeHy * (1 - 2 * close);
      const top = E.r * 1.12 * wy + 0.05;
      decal(`lid-${nm}`, tint, E.y, { ...at, cy: E.y + (low + top) / 2, rx: E.r * 1.12 * 1.15, ry: (top - low) / 2, base: 0.05, lift: 0.004 }, eyeBlink);
    }
  }

  // Ear tufts (#84): a dark outer plume and an inner plume per side, flat tapered tubes; the spine has the #84 control points and radii. Both ends of
  // the outer plume and the tip of the inner plume are closed with flat spheres.
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    [0, 1].forEach((plume) => {
      const t = owlTuft(plume);
      const pts = t.points.map((q): Vec3 => toHead([side * q[0], q[1], q[2]]));
      const arc: number[] = [0];
      for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1], (pts[i]![2] - pts[i - 1]![2]) * OWL_TUFT_FLAT));
      const total = arc[arc.length - 1]!;
      const color = plume === 0 ? shade : prim;
      const r = t.radius.map((v) => v * OWL_SCALE);
      add({
        kind: 'tube', name: `ear-tuft-${nm}-${plume}`, position: Z0, scale: v3(1, 1, OWL_TUFT_FLAT), rotation: Z0, color,
        params: { radiusStart: r4(r[0]!), radius: r4(r[r.length - 1]!), ...roll(OWL_ROLL_TO) }, points: pts,
        radiusProfile: arc.map((a, i) => ({ t: r4(a / total), radius: r4(r[i]!) })), ...head3,
      });
      const cap = (which: string, i: number): void =>
        add({
          kind: 'sphere', name: `ear-tuft-${which}-${nm}-${plume}`, position: pts[i]!, scale: v3(1, 1, OWL_TUFT_FLAT), rotation: Z0, color,
          params: { radius: r4(r[i]!), ...roll(OWL_ROLL_TO) }, ...head3,
        });
      cap('tip', pts.length - 1);
      if (plume === 0) cap('root', 0);
    });
  }

  // Beak (#84: a small cone on the centre line below the eyes, pointing forward and down), in the darkest head shade.
  const B = OWL_BEAK_84;
  const front = owlFront(sh, B.x, B.y);
  const root = toHead([front.p[0] + front.n[0] * B.off, front.p[1] + front.n[1] * B.off + B.up, front.p[2] + front.n[2] * B.off]);
  const dl = Math.hypot(...B.dir);
  const dir = [B.dir[0] / dl, B.dir[1] / dl, B.dir[2] / dl] as const;
  const h = B.height * OWL_SCALE;
  add({
    kind: 'cone', name: 'beak', position: v3(root[0] + (dir[0] * h) / 2, root[1] + (dir[1] * h) / 2, root[2] + (dir[2] * h) / 2), scale: ONE,
    rotation: v3(Math.atan2(dir[2], dir[1]), 0, 0), color: col(owlBeakShade(head.primary)), params: { radius: r4(B.radius * OWL_SCALE), height: r4(h), ...roll(B.y) }, ...head3,
  });
}

// ---- Raven (Corvus), integrated from the fresh-zoo raven (PR #84): spine head, neck and beak, flat wings and tail (design v2.32) ----
// The geometry data lives in raven-spine.ts (the demo's spine, section radii, mandible, wings and tail, in the demo's units). Here those numbers are mapped
// into the app: one unit length k = bulk / 0.96 (the demo's belly half width), so the raven scales with the weather bulk like every other creature.
// The body is the shared weather body and is not shrunk. Colours come only from the model's palettes.
// Weather: the posture girth (POSTURE_X) changes the spine radius at the neck and head sections only (RAVEN_MID_WEIGHT); the chest root and the beak keep
// theirs. The posture tilt (wind) rolls the head group about the neck base and tilts the wings and the tail with the body. The wilt droop angle (the existing
// per species stage angle) bends the spine: the angle grows with a smoothstep from 0 at the chest to its full value at the head centre, so the head
// and the beak end at exactly the angle the head group turns them to, and nothing kinks.
// H = raven scale (eyes, hackles): body width = CORVUS_BODY_WIDTH_PER_H x H, from the bulk alone (the posture does not scale the head).
export const CORVUS_BODY_WIDTH_PER_H = 0.56;
export const CORVUS_EYE = {
  x: 0.16, y: 0.04, ball: 0.11, ballT: 0.05, iris: 0.075, irisT: 0.04, pupil: 0.045, pupilT: 0.03, highlight: 0.016,
  sink: 0.012, irisDz: 0.012, pupilDz: 0.02, highlightDz: 0.03,
} as const; // diameters; centre x +-0.16H (spacing 0.32H); dz = centre offset along the eye normal from the ball centre
export const CORVUS_IRIS_LIGHTNESS = 0.55; // iris = head secondary shade, darker still
export const CORVUS_HACKLE_COUNT = { throatUpper: 8, throatLower: 8, cheekPerSide: 3, nape: 6 } as const; // total 28
export const CORVUS_HACKLE_SIZE = [0.085, 0.12, 0.03] as const; // base width, length, thickness; each feather varies about +-15% by its part seed
// Raven-only tessellation (the generic tube is 48 x 14). Rings per control segment and vertices per ring; the spine tolerance is in raven-spine.test.ts:
// chord error at most 0.0023 demo units (0.5 px at 800 px, creature 80% of the stage) and radial error r (1 - cos(pi / radial)) at most 0.0038.
export const RAVEN_RINGS = { spine: [8, 8, 8, 6, 6, 8], mandible: [8, 8], wing: [9, 9, 9], tail: [9, 9] } as const;
export const RAVEN_RADIAL = { spine: 32, mandible: 16, wing: 24, tail: 22 } as const;
export const RAVEN_CAP_RINGS = 3;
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

export interface RavenFrame {
  k: number; // app length of one demo unit
  Hc: number;
  top0: number; // body top, in the head group frame
  midScale: number; // weather posture girth
  droop: number; // radians, 0 when fresh
  tiltZ: number;
  sx: number;
  sy: number;
  bodyScale: Vec3;
  bodyY: number;
}
export function ravenFrame(model: CreatureModel, wilted: boolean, bodyHeight: number, sx: number, sy: number, bodyScale: Vec3, bodyY: number): RavenFrame {
  const k = model.bulk / RAVEN_BELLY.r[0];
  return {
    k, Hc: (2 * model.bulk) / CORVUS_BODY_WIDTH_PER_H, top0: NECK_ROOT_SINK * bodyHeight, midScale: sx / model.bulk,
    droop: wilted ? (wiltDroopDeg(model) * Math.PI) / 180 : 0, tiltZ: (model.postureTiltDeg * Math.PI) / 180, sx, sy, bodyScale, bodyY,
  };
}
// Demo point -> head group frame (the belly top is the body top; the demo belly is 0.05 behind the pivot).
const ravenLocal = (f: RavenFrame, q: readonly number[]): Vec3 => v3(q[0]! * f.k, (q[1]! - RAVEN_BELLY_TOP - RAVEN_SINK) * f.k + f.top0, (q[2]! - RAVEN_BELLY.c[2]) * f.k);
const rr = (x: number): number => Math.round(x * 1e5) / 1e5;
const rp = (p: Vec3): Vec3 => [rr(p[0]), rr(p[1]), rr(p[2])];

// Head tube (chest to the beak root), beak tube (the narrow terminal tube, beak root to tip) and lower mandible, in the head group frame.
export function ravenSpineSpecs(f: RavenFrame): { neck: TubeMeshSpec; beak: TubeMeshSpec; mandible: TubeMeshSpec } {
  const points = RAVEN_SPINE.map((q) => rp(ravenLocal(f, q)));
  const radii = RAVEN_SPINE.map((q, i) => rr(q[3] * f.k * (1 + (f.midScale - 1) * RAVEN_MID_WEIGHT[i]!)));
  const bobBand: [number, number] = [rr(ravenLocal(f, [0, RAVEN_BOB.from, 0])[1]), rr(ravenLocal(f, [0, RAVEN_BOB.to, 0])[1])];
  const common = { points, radii, perSegment: [...RAVEN_RINGS.spine], radial: RAVEN_RADIAL.spine, capRings: RAVEN_CAP_RINGS, ref: [1, 0, 0] as V3, bobBand };
  const bend = f.droop > 0 ? { angle: rr(f.droop), headT: RAVEN_HEAD_CENTRE } : undefined;
  return {
    neck: { ...common, window: [0, RAVEN_BEAK_ROOT], capStart: true, capEnd: false, ...(bend ? { bend } : {}) },
    beak: { ...common, window: [RAVEN_BEAK_ROOT, RAVEN_SPINE.length - 1], capStart: false, capEnd: true, ...(bend ? { bend } : {}) },
    mandible: {
      points: RAVEN_MANDIBLE.map((q) => rp(ravenLocal(f, q))), radii: RAVEN_MANDIBLE.map((q) => rr(q[3] * f.k)), perSegment: [...RAVEN_RINGS.mandible], window: [0, 2],
      radial: RAVEN_RADIAL.mandible, capStart: true, capEnd: true, capRings: 2, ref: [1, 0, 0], bobBand,
    },
  };
}

// Wing and tail meshes in the world frame: the demo's belly-relative points are fitted to the weather body (so the wings stay on its side), then turned
// with the body by the posture tilt about the body centre. Flat tubes: squashed in x about the plane through the wing or the tail.
export function ravenBodySpecs(f: RavenFrame): { wings: [TubeMeshSpec, TubeMeshSpec]; tail: TubeMeshSpec } {
  const [bx, by, bz] = f.bodyScale;
  const c = Math.cos(f.tiltZ);
  const s = Math.sin(f.tiltZ);
  const place = (q: readonly number[], side: number): Vec3 => {
    const x = (side * q[0]! * bx) / RAVEN_BELLY.r[0];
    const y = ((q[1]! - RAVEN_BELLY.c[1]) * by) / RAVEN_BELLY.r[1];
    const z = ((q[2]! - RAVEN_BELLY.c[2]) * bz) / RAVEN_BELLY.r[2];
    return rp([x * c - y * s, f.bodyY + x * s + y * c, z]);
  };
  const wing = (side: number): TubeMeshSpec => ({
    points: RAVEN_WING.map((q) => place(q, side)), radii: RAVEN_WING.map((q) => rr(q[3] * f.k)), perSegment: [...RAVEN_RINGS.wing], window: [0, 3],
    radial: RAVEN_RADIAL.wing, capStart: true, capEnd: true, capRings: RAVEN_CAP_RINGS, ref: [0, 0, 1],
    flat: { axis: 0, centre: place([RAVEN_WING_PLANE_X, 1.0, -0.15], side)[0], scale: RAVEN_FLAT.wing },
  });
  return {
    wings: [wing(-1), wing(1)],
    tail: {
      points: RAVEN_TAIL.map((q) => place(q, 1)), radii: RAVEN_TAIL.map((q) => rr(q[3] * f.k)), perSegment: [...RAVEN_RINGS.tail], window: [0, 2],
      radial: RAVEN_RADIAL.tail, capStart: true, capEnd: true, capRings: RAVEN_CAP_RINGS, ref: [1, 0, 0],
      flat: { axis: 0, centre: place([0, 0.5, -1.05], 1)[0], scale: RAVEN_FLAT.tail },
    },
  };
}

function buildRavenHead(addBase: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], f: RavenFrame, wilted: boolean, close: number): void {
  const head3 = { group: 'head' as const };
  const { Hc, k, sx, sy } = f;
  const specs = ravenSpineSpecs(f);
  const band = specs.neck.bobBand!;
  // Every plain head part carries its head bob weight (the tube parts carry theirs per ring in their spec).
  const add: AddPart = (p) => addBase(p.mesh === undefined ? { ...p, bob: rr(smoothstep01(band[0], band[1], p.position[1])) } : p);
  const headC = rp(ravenLocal(f, RAVEN_HEAD_BACK.c));
  const headR: Vec3 = [RAVEN_HEAD_BACK.r[0] * k, RAVEN_HEAD_BACK.r[1] * k, RAVEN_HEAD_BACK.r[2] * k];
  const cy = ravenLocal(f, [0, RAVEN_HEAD_BACK.c[1], 0])[1]; // head centre height: the reference of the eye and hackle heights below
  const prim = col(head.primary);
  const shadeHex = headShade(head.primary);
  const tintHex = headTint(head.primary);
  const ell = (name: string, c: Vec3, size: readonly number[], color: string, rot: Vec3 = v3(0, 0, 0)): void => {
    add({
      kind: 'sphere', name, position: c, scale: v3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: rot, color,
      params: { radius: r4(size[0]! * 0.5 * Hc) }, ...head3,
    });
  };

  // Back of the head (ellipsoid) and the spine tube that carries head, neck and beak.
  add({
    kind: 'sphere', name: 'head', position: headC, scale: v3(1, headR[1] / headR[0], headR[2] / headR[0]), rotation: v3(0, 0, 0), color: prim,
    params: { radius: r4(headR[0]) }, ...head3,
  });
  add({ kind: 'tube', name: 'raven-spine', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: prim, points: specs.neck.points, mesh: specs.neck, ...head3 });
  // Beak: the narrow terminal tube of the spine, and the lower mandible, darkest head shade.
  const beakColor = col(ravenBeakShade(head.primary));
  add({ kind: 'tube', name: 'beak-upper', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: beakColor, points: specs.beak.points, mesh: specs.beak, ...head3 });
  add({ kind: 'tube', name: 'beak-lower', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: beakColor, points: specs.mandible.points, mesh: specs.mandible, ...head3 });

  // Rest-pose surface (no droop bend, no bob) for placing the eyes and the hackles on it.
  const rest = createTubeMesh({ ...specs.neck, bend: undefined });
  const surf = createRavenSurface(rest, { c: headC, r: headR });
  const bendAt = (p: Vec3): number => {
    if (f.droop === 0) return 0;
    let best = Infinity;
    let t = 0;
    for (let i = 0; i < rest.ringT.length; i++) {
      const d = (p[0] - rest.ringCentres[i * 3]!) ** 2 + (p[1] - rest.ringCentres[i * 3 + 1]!) ** 2 + (p[2] - rest.ringCentres[i * 3 + 2]!) ** 2;
      if (d < best) { best = d; t = rest.ringT[i]!; }
    }
    return f.droop * (smoothstep01(0, RAVEN_HEAD_CENTRE, t) - 1);
  };

  // Eyes: layered (white, iris, pupil, highlight), at the L59 placement (+-0.16H, 0.04H above the head centre), on the head surface, normal turned outward.
  const E = CORVUS_EYE;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const eyeR = (E.ball / 2) * Hc;
  const [ih, is, il] = rgbToHsl(head.secondary);
  const irisHex = hslToRgb(ih, is, il * CORVUS_IRIS_LIGHTNESS);
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const ex = side * E.x * Hc;
    const ey = cy + E.y * Hc;
    const h = surf.hit([ex, ey, 6 * Hc], [0, 0, -1]) ?? { p: [ex, ey, 0.3 * Hc] as V3, n: [0, 0, 1] as V3 };
    const yaw = Math.atan2(h.n[0], h.n[2]);
    const nrm = [Math.sin(yaw), Math.cos(yaw)] as const; // outward-forward normal (scene x, z)
    const rot = v3(0, yaw, 0);
    const c0: Vec3 = [h.p[0], h.p[1], h.p[2] - E.sink * Hc]; // eye ball centre (sunk along z as in L59, so the spacing stays exactly 0.32H)
    const at = (dz: number, up: number): Vec3 => v3(c0[0] + nrm[0] * dz * Hc, c0[1] + up * Hc, c0[2] + nrm[1] * dz * Hc);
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

  // Hackles: flat ellipsoids in head shade / tint, size and angle varied by the part seed, on the spine surface. Throat first (two rows), then cheeks, then nape.
  // The droop bend that the spine has at the hackle's height is applied to it too, so it stays on the skin.
  const [W, L, T] = CORVUS_HACKLE_SIZE;
  const bodyCentre = f.top0 - sy;
  const bodyFront = (y: number): number => 0.92 * sx * Math.sqrt(Math.max(0, 1 - ((y - bodyCentre) / sy) ** 2)); // 0.92: the egg body narrows at the top
  const frontZ = (x: number, y: number): number => surf.hit([x, y, 6 * Hc], [0, 0, -1])?.p[2] ?? -Infinity;
  const hackle = (name: string, rng: () => number, c: Vec3, rot: Vec3): void => {
    const kk = (): number => 1 + (rng() - 0.5) * 0.3;
    const fs = kk();
    const color = col(rng() < 0.5 ? shadeHex : tintHex);
    const a = bendAt(c);
    const pos = v3(c[0], c[1] * Math.cos(a) - c[2] * Math.sin(a), c[1] * Math.sin(a) + c[2] * Math.cos(a));
    ell(name, pos, [W * fs, L * kk(), T * kk()], color, v3(rot[0] + (rng() - 0.5) * 0.24 + a, rot[1], rot[2] + (rng() - 0.5) * 0.2));
  };
  for (const [row, count, y0, xr, rx] of [['upper', CORVUS_HACKLE_COUNT.throatUpper, -0.17, 0.17, 0.25], ['lower', CORVUS_HACKLE_COUNT.throatLower, -0.255, 0.14, 0.45]] as const) {
    const rng = ravenStream(head, `throat-${row}`);
    for (let i = 0; i < count; i++) {
      const u = -1 + (2 * i) / (count - 1);
      const x = (u * xr + (rng() - 0.5) * 0.016) * Hc;
      const y = cy + (y0 + 0.03 * u * u + (rng() - 0.5) * 0.016) * Hc;
      const z = Math.max(frontZ(x, y), bodyFront(y)) + 0.012 * Hc;
      hackle(`hackle-throat-${row}-${i}`, rng, [x, y, z], v3(rx, 0, 1.1 * (x / Hc)));
    }
  }
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const rng = ravenStream(head, `cheek-${nm}`);
    const ys = [-0.06, -0.1, -0.14];
    const zs = [0.07, 0.03, 0];
    for (let i = 0; i < CORVUS_HACKLE_COUNT.cheekPerSide; i++) {
      const y = cy + (ys[i]! + (rng() - 0.5) * 0.01) * Hc;
      const z = (zs[i]! + (rng() - 0.5) * 0.01) * Hc;
      const x = surf.hit([side * 6 * Hc, y, z], [-side, 0, 0])?.p[0] ?? side * 0.2 * Hc;
      hackle(`hackle-cheek-${nm}-${i}`, rng, [x, y, z], v3(0, side * 1.2, 0));
    }
  }
  {
    const rng = ravenStream(head, 'nape');
    for (let i = 0; i < CORVUS_HACKLE_COUNT.nape; i++) {
      const x = (((i % 3) - 1) * 0.1 + (rng() - 0.5) * 0.012) * Hc;
      const y = cy + ((i < 3 ? 0 : -0.08) + (rng() - 0.5) * 0.012) * Hc;
      const z = surf.hit([x, y, -6 * Hc], [0, 0, 1])?.p[2] ?? -0.2 * Hc;
      hackle(`hackle-nape-${i}`, rng, [x, y, z], v3(-0.3, Math.PI, 0));
    }
  }
}

// Folded wings and the tail: flat tubes on the body side, not part of the head group and not legs (legs come from the limbs).
// Colour: the species' dark blue-grey (head secondary, L69), not the weather colour.
function buildRavenBody(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], f: RavenFrame): void {
  const specs = ravenBodySpecs(f);
  const color = col(head.secondary);
  specs.wings.forEach((mesh, i) => {
    add({ kind: 'tube', name: i === 0 ? 'folded-wing-left' : 'folded-wing-right', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color, points: mesh.points, mesh });
  });
  add({ kind: 'tube', name: 'tail', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color, points: specs.tail.points, mesh: specs.tail });
}

// ---- Butterfly (Insecta): one swept spine for body and head, two distinct ribbon wings per side, idle motion ----
// Rest shapes come from pichon/fresh-zoo (#84: body, neck seat and head of fresh-butterfly) and pichon/fresh-zoo-motion (#85: enlarged wings,
// breathe / sway / blink / flap). "Demo units" are the units of those sources. H = full height of the butterfly (ground to the antenna club tops),
// derived from the shared body width as before: body width = BUTTERFLY_BODY_WIDTH_PER_H x H. Scene frame: x left/right, y up, +z front.
export const BUTTERFLY_BODY_WIDTH_PER_H = 0.53;
export const BUTTERFLY_SKULL = { semi: [0.2875, 0.2, 0.23] } as const; // head size the eyes and antennae are laid out for (semi-axes, in H)
export const BUTTERFLY_HEAD_OVERLAP = 0.14; // the head centre sits this far above the egg-era body top (kept so the head, eyes and antennae stay where they were)
export const BUTTERFLY_CHEEK = { size: [0.26, 0.24, 0.34], x: 0.12, y: -0.07, z: 0.0 } as const; // sunk deep into the head, same colour: no seam shows
// Antennae: centre line (x outward, y above the head centre, z forward), bowed up and outward; the tip x is 1.7 x the head width / 2.
export const BUTTERFLY_ANTENNA = {
  radius: 0.014, club: 0.1, tipSpacingPerHeadWidth: 1.7,
  root: [0.08, 0.17, 0.06], mid1: [0.14, 0.27, 0.075], mid2: [0.3, 0.33, 0.09], tipY: 0.36, tipZ: 0.1,
} as const;
// Eyes: layered (white, iris, pupil, highlight), large and frontal. Diameters in H; dz = centre offset along the eye normal from the head surface point.
export const BUTTERFLY_EYE = {
  x: 0.13, y: 0.02, yawRad: (14 * Math.PI) / 180, ball: [0.2, 0.21, 0.07], iris: [0.15, 0.158, 0.04], pupil: [0.09, 0.095, 0.03], highlight: 0.034,
  ballDz: 0, irisDz: 0.02, pupilDz: 0.034, highlightDz: 0.05,
} as const;
export function isButterfly(model: CreatureModel): boolean {
  return model.headFamily === 'Insecta';
}

// -- #84 rest profile of the body: radius and centre line of the union of body, neck seat and head (smooth union k = 22), as a table --
const BF_PRIMS: readonly { c: Vec3; r: Vec3 }[] = [
  { c: [0, 0.74, 0], r: [0.9, 0.55, 0.8] }, // body
  { c: [0, 1.88, 0.1], r: [0.78, 0.58, 0.62] }, // head
  { c: [0, 1.3, 0.05], r: [0.66, 0.2, 0.6] }, // neck seat
];
const BF_SMOOTH_K = 22;
const BF_HEAD_Y = 1.88; // demo height of the head centre
function bfField(x: number, y: number, z: number): number {
  let s = 0;
  for (const e of BF_PRIMS) {
    const px = x - e.c[0];
    const py = y - e.c[1];
    const pz = z - e.c[2];
    const [a, b, d] = e.r;
    const k0 = Math.hypot(px / a, py / b, pz / d);
    const k1 = Math.hypot(px / (a * a), py / (b * b), pz / (d * d));
    s += Math.exp(-BF_SMOOTH_K * (k1 < 1e-9 ? -Math.min(a, b, d) : (k0 * (k0 - 1)) / k1));
  }
  return -Math.log(s) / BF_SMOOTH_K;
}
function bfExtent(f: (t: number) => number): number {
  let lo = 0;
  let hi = 2;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (f(m) < 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
const bfStep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const BF_TABLE = ((): { y: number[]; r: number[]; z: number[] } => {
  const ends = (y0: number, y1: number, z: number): number => {
    let lo = y0; // inside
    let hi = y1; // outside
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (bfField(0, m, z) < 0) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  };
  const yMin = ends(0.74, 0, 0);
  const yMax = ends(BF_HEAD_Y, 3, 0.1);
  const N = 240;
  const y: number[] = [];
  const r: number[] = [];
  const z: number[] = [];
  for (let i = 0; i <= N; i++) {
    const yy = yMin + ((yMax - yMin) * (1 - Math.cos((Math.PI * i) / N))) / 2; // denser at both ends (the caps)
    const zg = 0.1 * bfStep(1.0, BF_HEAD_Y, yy);
    let rr = 0;
    let zc = zg;
    if (i > 0 && i < N && bfField(0, yy, zg) < 0) {
      const rx = bfExtent((t) => bfField(t, yy, zg));
      const zf = bfExtent((t) => bfField(0, yy, zg + t));
      const zb = bfExtent((t) => bfField(0, yy, zg - t));
      rr = Math.sqrt(rx * ((zf + zb) / 2));
      zc = zg + (zf - zb) / 2;
    }
    y.push(yy);
    r.push(rr);
    z.push(zc);
  }
  // the end points sit on the centre line of their neighbours
  z[0] = z[1]!;
  z[N] = z[N - 1]!;
  return { y, r, z };
})();
const BF_Y0 = BF_TABLE.y[0]!; // demo height of the underside: the ground
const BF_Y1 = BF_TABLE.y[BF_TABLE.y.length - 1]!;
function bfProfile(yd: number): { r: number; z: number } {
  const T = BF_TABLE;
  if (yd <= T.y[0]!) return { r: 0, z: T.z[0]! };
  if (yd >= T.y[T.y.length - 1]!) return { r: 0, z: T.z[T.z.length - 1]! };
  let lo = 0;
  let hi = T.y.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (T.y[mid]! <= yd) lo = mid;
    else hi = mid;
  }
  const u = (yd - T.y[lo]!) / (T.y[hi]! - T.y[lo]!);
  return { r: T.r[lo]! + (T.r[hi]! - T.r[lo]!) * u, z: T.z[lo]! + (T.z[hi]! - T.z[lo]!) * u };
}
// Scene units per demo unit across the body: the demo body half-width 0.9 is the app body half-width (0.53 H / 2), so the wings keep the #85 size relative to the body.
const BF_UNIT_PER_H = BUTTERFLY_BODY_WIDTH_PER_H / 2 / 0.9;
// The head lobe is widened so that it is as wide as the head the eyes and antennae were laid out for (mean of the old skull's x and z semi-axes).
export const BUTTERFLY_HEAD_WIDEN = Math.sqrt(BUTTERFLY_SKULL.semi[0] * BUTTERFLY_SKULL.semi[2]) / (bfProfile(BF_HEAD_Y).r * BF_UNIT_PER_H);
// Weather: the middle of the body is fuller or slimmer by this share of the bulk deviation (bounded), nothing else changes with the weather.
export const BUTTERFLY_FULLNESS_RESPONSE = 0.5;
export const BUTTERFLY_FULLNESS_DEVIATION: readonly [number, number] = [-0.3, 0.45];
export const butterflyFullness = (bulk: number): number =>
  1 + BUTTERFLY_FULLNESS_RESPONSE * Math.max(BUTTERFLY_FULLNESS_DEVIATION[0], Math.min(BUTTERFLY_FULLNESS_DEVIATION[1], bulk - 1));
const bfMidWeight = (yd: number): number => bfStep(BF_Y0 + 0.1, 0.62, yd) * (1 - bfStep(0.95, 1.3, yd)); // 0 at both ends, 1 over the middle of the body lobe
const bfHeadWeight = (yd: number): number => bfStep(1.15, 1.6, yd); // 0 over the body lobe, 1 over the head lobe
export const BUTTERFLY_SPINE_RINGS = 56; // rings along the spine (spaced densely at both ends)
export const BUTTERFLY_SPINE_SEGMENTS = 20; // vertices around each ring
export const BUTTERFLY_SPINE_DIVISIONS = 200; // samples of the radius profile
const BF_KNOTS = 8; // control points of the centre line; 4 is the neck base (the head group pivot), 5 the head centre
const BF_PIVOT_KNOT = 4;
const BF_HEAD_KNOT = 5;

export interface ButterflySpineInput {
  sw: number; // scene units per demo unit across the body
  sy: number; // scene units per demo unit along the spine
  pivotY: number; // scene height of the neck base
  leanRad: number; // posture lean (about z)
  droopRad: number; // wilt droop (about x, forward)
  fullness: number; // mid-spine radius factor (weather and wilt)
}
export interface ButterflySpine {
  rest: Vec3[];
  ctrl: Vec3[]; // leaned and bent centre line, 8 points
  pivot: Vec3;
  head: Vec3; // head centre on the bent spine
  radiusAtDemoY: (yd: number) => number; // scene radius at a demo height
  restPoint: (u: number) => Vec3;
  bentPoint: (u: number) => Vec3;
  demoYAt: (u: number) => number;
}
export function butterflySpine(o: ButterflySpineInput): ButterflySpine {
  const pivotDemo = BF_Y0 + o.pivotY / o.sy;
  const ky = [BF_Y0, 0.5, 0.9, 1.25, pivotDemo, BF_HEAD_Y, 2.17, BF_Y1];
  const rest: Vec3[] = ky.map((yd): Vec3 => [0, (yd - BF_Y0) * o.sy, bfProfile(yd).z * o.sw]);
  const ctrl = rest.map((p): Vec3 => [...p]);
  // Posture lean: the segments turn about z by an angle that grows smoothly up to the neck base and then stays.
  for (let i = 1; i < BF_KNOTS; i++) {
    const a = o.leanRad * bfStep(0, BF_PIVOT_KNOT, i);
    const dx = rest[i]![0] - rest[i - 1]![0];
    const dy = rest[i]![1] - rest[i - 1]![1];
    ctrl[i] = [ctrl[i - 1]![0] + dx * Math.cos(a) - dy * Math.sin(a), ctrl[i - 1]![1] + dx * Math.sin(a) + dy * Math.cos(a), ctrl[i - 1]![2] + (rest[i]![2] - rest[i - 1]![2])];
  }
  // Wilt droop: ONE smooth forward bend from the neck base to the head (the segment angle grows from 0 to the droop angle, then the head stays rigid).
  const leaned = ctrl.map((p): Vec3 => [...p]);
  for (let i = BF_PIVOT_KNOT + 1; i < BF_KNOTS; i++) {
    const a = o.droopRad * bfStep(BF_PIVOT_KNOT, BF_HEAD_KNOT, i);
    const dx = leaned[i]![0] - leaned[i - 1]![0];
    const dy = leaned[i]![1] - leaned[i - 1]![1];
    const dz = leaned[i]![2] - leaned[i - 1]![2];
    ctrl[i] = [ctrl[i - 1]![0] + dx, ctrl[i - 1]![1] + dy * Math.cos(a) - dz * Math.sin(a), ctrl[i - 1]![2] + dy * Math.sin(a) + dz * Math.cos(a)];
  }
  const restPoint = (u: number): Vec3 => crPoint(rest, clamp01(u));
  const bentPoint = (u: number): Vec3 => crPoint(ctrl, clamp01(u));
  return {
    rest, ctrl, pivot: [...ctrl[BF_PIVOT_KNOT]!] as Vec3, head: [...ctrl[BF_HEAD_KNOT]!] as Vec3,
    radiusAtDemoY: (yd) => bfProfile(yd).r * o.sw * (1 + (o.fullness - 1) * bfMidWeight(yd)) * (1 + (BUTTERFLY_HEAD_WIDEN - 1) * bfHeadWeight(yd)),
    restPoint, bentPoint,
    demoYAt: (u) => BF_Y0 + restPoint(u)[1] / o.sy,
  };
}

// Pure geometry of the spine tube from its description part (points and radiusProfile are in mesh units, the part scale is the factor k).
// Rings are spaced densely at both ends (cosine in the arc fraction) so the rounded ends keep their shape with few rings.
export interface SpineMesh { positions: Float32Array; indices: Uint32Array; ringT: Float32Array; rings: number; segments: number }
// Piecewise-linear radius profile lookup (the butterfly spine's profile; the same helper the butterfly branch's octopus arm code used).
function profileAt(profile: { t: number; radius: number }[], t: number): number {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (t <= b.t) return a.radius + ((b.radius - a.radius) * (t - a.t)) / (b.t - a.t || 1);
  }
  return profile[profile.length - 1]!.radius;
}
export function butterflySpineMesh(points: readonly Vec3[], profile: readonly { t: number; radius: number }[], rings: number, segments: number): SpineMesh {
  const curve = arcCurve(points);
  const positions = new Float32Array((rings + 1) * segments * 3);
  const ringT = new Float32Array(rings + 1);
  for (let i = 0; i <= rings; i++) {
    const t = (1 - Math.cos((Math.PI * i) / rings)) / 2;
    ringT[i] = t;
    const { p, tan } = curve.at(t);
    const d = tan[0]; // sideways reference axis x
    let n: Vec3 = [1 - d * tan[0], -d * tan[1], -d * tan[2]];
    const nl = Math.hypot(...n) || 1;
    n = [n[0] / nl, n[1] / nl, n[2] / nl];
    const b: Vec3 = [tan[1] * n[2] - tan[2] * n[1], tan[2] * n[0] - tan[0] * n[2], tan[0] * n[1] - tan[1] * n[0]];
    const r = i === 0 || i === rings ? 0 : profileAt(profile as { t: number; radius: number }[], t);
    for (let s = 0; s < segments; s++) {
      const phi = (2 * Math.PI * s) / segments;
      const c = Math.cos(phi) * r;
      const sn = Math.sin(phi) * r;
      const o = (i * segments + s) * 3;
      positions[o] = p[0] + c * n[0] + sn * b[0];
      positions[o + 1] = p[1] + c * n[1] + sn * b[1];
      positions[o + 2] = p[2] + c * n[2] + sn * b[2];
    }
  }
  const indices = new Uint32Array(rings * segments * 6);
  let q = 0;
  for (let i = 0; i < rings; i++) {
    for (let s = 0; s < segments; s++) {
      const s1 = (s + 1) % segments;
      const a = i * segments + s;
      const b = i * segments + s1;
      const c = (i + 1) * segments + s;
      const d = (i + 1) * segments + s1;
      indices[q++] = a; indices[q++] = b; indices[q++] = c;
      indices[q++] = b; indices[q++] = d; indices[q++] = c;
    }
  }
  return { positions, indices, ringT, rings, segments };
}
// The L70 head lift on the spine: every ring is turned about the x axis through the neck base by -lift, weighted 0 at the neck base to 1 at the head
// (so the skin follows the head group). Absolute: `out` depends only on (rest, lift). pivot is in mesh units.
export function liftButterflySpine(rest: ArrayLike<number>, out: { [i: number]: number }, mesh: { ringT: ArrayLike<number>; segments: number }, pivot: Vec3, tPivot: number, tHead: number, lift: number): void {
  const per = mesh.segments * 3;
  for (let i = 0; i + 2 < rest.length; i += 3) {
    const w = lift === 0 ? 0 : bfStep(tPivot, tHead, mesh.ringT[Math.floor(i / per)]!);
    if (w === 0) {
      out[i] = rest[i]!;
      out[i + 1] = rest[i + 1]!;
      out[i + 2] = rest[i + 2]!;
      continue;
    }
    const a = -lift * w;
    const dy = rest[i + 1]! - pivot[1];
    const dz = rest[i + 2]! - pivot[2];
    out[i] = rest[i]!;
    out[i + 1] = pivot[1] + dy * Math.cos(a) - dz * Math.sin(a);
    out[i + 2] = pivot[2] + dy * Math.sin(a) + dz * Math.cos(a);
  }
}

// -- #85 wings: each plate is the #84 fore / hind ellipsoid plate, put through the #85 rest enlargement (always on, also when motion is off) --
export const BUTTERFLY_WING_YAW = 0.55; // wing sweep (#84 PSI)
export const BUTTERFLY_WING_ENLARGE = 0.72; // #85: the outer wing is widened by this share about the hinge
export const BUTTERFLY_HINGE: readonly [number, number] = [0.55, -0.27]; // demo x and z of the shared flap hinge (a vertical axis)
export const BUTTERFLY_WING_PLATES = {
  fore: { c: [1.02, 1.55, -0.38], r: [0.56, 0.6, 0.085], roll: -0.3 },
  hind: { c: [1.08, 0.98, -0.55], r: [0.4, 0.38, 0.08], roll: 0 },
} as const satisfies Record<string, { c: Vec3; r: Vec3; roll: number }>;
export type ButterflyWingKind = keyof typeof BUTTERFLY_WING_PLATES;
export const BUTTERFLY_WING_COLS = 24; // ribbon stations from the inner tip to the outer tip (cosine spaced)
export const BUTTERFLY_WING_ROWS = 12; // vertices across the chord
// Patterns in plate coordinates (x outward, y up), from #84: orange cells [x, y, length, width, angle] and cream dots on the rim [rim radii, angle range].
export const BUTTERFLY_WING_PATTERN = {
  fore: {
    cells: [[0.14, 0.4, 0.2, 0.07, 1.3], [0.28, 0.3, 0.25, 0.085, 0.85], [0.3, 0.1, 0.27, 0.09, 0.4], [0.28, -0.1, 0.25, 0.085, 0.0], [0.2, -0.3, 0.2, 0.07, -0.5]],
    dots: { rx: 0.47, ry: 0.52, from: -70, step: 20, count: 9, size: 0.036 },
  },
  hind: {
    cells: [[0.2, 0.0, 0.2, 0.075, 0.3], [0.2, -0.17, 0.17, 0.06, -0.2]],
    dots: { rx: 0.34, ry: 0.32, from: -130, step: 25, count: 6, size: 0.032 },
  },
} as const;
export const BUTTERFLY_WING_GROUND_LIGHTNESS = 0.4; // wing ground = the appendage colour (body secondary) at 40% of its lightness: at least 2:1 against the cells and the body

function bfEnlarge(p: Vec3): Vec3 {
  const w = bfStep(0.57, 0.9, Math.abs(p[0])) * (1 - bfStep(-0.2, 0.05, p[2])) * bfStep(0.47, 0.76, p[1]) * (1 - bfStep(2.19, 2.41, p[1]));
  const hx = BUTTERFLY_HINGE[0];
  return [hx + (p[0] - hx) * (1 + BUTTERFLY_WING_ENLARGE * w), p[1], p[2]];
}
export interface ButterflyWingFrame {
  sw: number; // scene units per demo unit
  anchorY: number; // scene height of the plate centre
  shift: Vec3; // lean offset of the spine at that height
  side: 1 | -1; // 1 right (+x), -1 left (mirror)
}
// Point of the plate mid surface at (a, b): a = sin(theta) along the plate x axis (inner tip -1 to outer tip 1), b = -1..1 across the chord.
export function butterflyWingPoint(kind: ButterflyWingKind, a: number, b: number, f: ButterflyWingFrame): Vec3 {
  const W = BUTTERFLY_WING_PLATES[kind];
  const cosT = Math.sqrt(Math.max(0, 1 - a * a));
  const lx = W.r[0] * a;
  const ly = W.r[1] * b * cosT;
  const cz = Math.cos(W.roll);
  const sz = Math.sin(W.roll);
  const ry = BUTTERFLY_WING_YAW;
  const x1 = lx * cz - ly * sz;
  const y1 = lx * sz + ly * cz;
  const p: Vec3 = [W.c[0] + x1 * Math.cos(ry), W.c[1] + y1, W.c[2] - x1 * Math.sin(ry)]; // Ry(yaw) Rz(roll), no z in the plate
  const e = bfEnlarge(p);
  // The inner end of the plate is drawn into the hinge column, so the root stays on the body for every flap angle (in #84 the smooth union did this).
  const pull = 1 - bfStep(-1, -0.55, a);
  const ex = e[0] + (BUTTERFLY_HINGE[0] - e[0]) * pull;
  const ez = e[2] + (BUTTERFLY_HINGE[1] - e[2]) * pull;
  return [f.side * f.sw * ex + f.shift[0], f.anchorY + f.sw * (e[1] - W.c[1]) + f.shift[1], f.sw * ez + f.shift[2]];
}
const bfSub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const bfCross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const bfUnit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
// Half thickness of the felt plate at (a, b), in scene units: the ellipsoid cross section of the #84 plate.
export const butterflyWingHalfThickness = (kind: ButterflyWingKind, a: number, b: number, sw: number): number =>
  BUTTERFLY_WING_PLATES[kind].r[2] * sw * Math.sqrt(Math.max(0, 1 - a * a - b * b * (1 - a * a)));
// Unit normal (facing +z) and unit tangent toward the outer tip at (a, b), by central differences of the surface.
export function butterflyWingFrame(kind: ButterflyWingKind, a: number, b: number, f: ButterflyWingFrame): { n: Vec3; t: Vec3 } {
  const e = 1e-3;
  const a0 = Math.max(-1, a - e);
  const a1 = Math.min(1, a + e);
  const b0 = Math.max(-1, b - e);
  const b1 = Math.min(1, b + e);
  const ta = bfSub(butterflyWingPoint(kind, a1, b, f), butterflyWingPoint(kind, a0, b, f));
  const tb = bfSub(butterflyWingPoint(kind, a, b1, f), butterflyWingPoint(kind, a, b0, f));
  let n = bfUnit(bfCross(ta, tb));
  if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
  return { n, t: bfUnit(ta) };
}
// Grid coordinates of the ribbon: a = sin(theta) along the plate and b = sin(phi) across the chord, both spaced evenly in the angle, so the rim,
// where the thickness falls off like a square root, has the densest stations.
export const butterflyRibbonA = (i: number, cols: number): number => Math.sin(-Math.PI / 2 + (Math.PI * i) / cols);
export const butterflyRibbonB = (j: number, rows: number): number => Math.sin(-Math.PI / 2 + (Math.PI * j) / rows);
// Ribbon mesh from the description grid: points[i * (rows + 1) + j], i along the plate (cols + 1 stations), j across the chord (rows + 1).
// Front and back faces are offset along the surface normal by the plate thickness, which is 0 on the rim.
export interface RibbonMesh { positions: Float32Array; indices: Uint32Array; vertices: number }
export function butterflyRibbonMesh(points: readonly Vec3[], cols: number, rows: number, kind: ButterflyWingKind, sw: number): RibbonMesh {
  const per = (cols + 1) * (rows + 1);
  const positions = new Float32Array(per * 2 * 3);
  const P = (i: number, j: number): Vec3 => points[Math.min(cols, Math.max(0, i)) * (rows + 1) + Math.min(rows, Math.max(0, j))]!;
  const normalAt = (i: number, j: number): Vec3 => {
    let n = bfCross(bfSub(P(i + 1, j), P(i - 1, j)), bfSub(P(i, j + 1), P(i, j - 1)));
    if (Math.hypot(n[0], n[1], n[2]) < 1e-12) n = bfCross(bfSub(P(i + 1, j), P(i - 1, j)), bfSub(P(i === 0 ? 1 : i === cols ? cols - 1 : i, j + 1), P(i === 0 ? 1 : i === cols ? cols - 1 : i, j - 1)));
    return bfUnit(n);
  };
  const mid = normalAt(cols >> 1, rows >> 1);
  const sgn = mid[2] >= 0 ? 1 : -1; // the front face looks toward +z
  for (let i = 0; i <= cols; i++) {
    const a = butterflyRibbonA(i, cols);
    for (let j = 0; j <= rows; j++) {
      const b = butterflyRibbonB(j, rows);
      const p = P(i, j);
      const n = normalAt(i, j);
      const h = butterflyWingHalfThickness(kind, a, b, sw);
      const o = (i * (rows + 1) + j) * 3;
      for (let k = 0; k < 3; k++) {
        positions[o + k] = p[k]! + sgn * n[k]! * h;
        positions[per * 3 + o + k] = p[k]! - sgn * n[k]! * h;
      }
    }
  }
  const indices = new Uint32Array(cols * rows * 12);
  let q = 0;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j;
      const b = (i + 1) * (rows + 1) + j;
      const c = (i + 1) * (rows + 1) + j + 1;
      const d = i * (rows + 1) + j + 1;
      if (sgn > 0) {
        indices[q++] = a; indices[q++] = b; indices[q++] = c; indices[q++] = a; indices[q++] = c; indices[q++] = d;
        indices[q++] = per + a; indices[q++] = per + c; indices[q++] = per + b; indices[q++] = per + a; indices[q++] = per + d; indices[q++] = per + c;
      } else {
        indices[q++] = a; indices[q++] = c; indices[q++] = b; indices[q++] = a; indices[q++] = d; indices[q++] = c;
        indices[q++] = per + a; indices[q++] = per + b; indices[q++] = per + c; indices[q++] = per + a; indices[q++] = per + c; indices[q++] = per + d;
      }
    }
  }
  return { positions, indices, vertices: per * 2 };
}

// Colours come from the creature's palettes only: the wing ground is the body secondary (appendage) colour darkened, the cells are the body accent,
// the dots the head accent (the lightest palette tone). Nothing is a fixed species colour.
export function butterflyWingGround(bodySecondary: string): string {
  const [h, s, l] = rgbToHsl(bodySecondary);
  return hslToRgb(h, s, l * BUTTERFLY_WING_GROUND_LIGHTNESS);
}

const bv3 = (x: number, y: number, z: number): Vec3 => [r4(x) + 0, r4(y) + 0, r4(z) + 0]; // no negative zero (JSON turns it into 0)
type ButterflyIn = {
  model: CreatureModel; H: number; Hb: number; pivotY: number; bodyScale: Vec3; bs: Vec3;
  leanRad: number; droopRad: number; wilted: boolean; close: number;
};
// Builds the whole butterfly (spine, head parts, wings) and returns the neck base (head group pivot).
function buildButterfly(add: AddPart, col: (hex: string) => string, o: ButterflyIn): Vec3 {
  const { model, H, Hb } = o;
  const body = model.palettes.body;
  const head = model.palettes.head;
  const head3 = { group: 'head' as const };
  const S = BUTTERFLY_SKULL.semi;
  const sw = Hb * BF_UNIT_PER_H;
  const cy = NECK_ROOT_SINK * H - (BUTTERFLY_HEAD_OVERLAP - S[1]) * Hb; // head centre above the neck base (rest)
  const yHead = o.pivotY + cy;
  const sy = yHead / (BF_HEAD_Y - BF_Y0);
  const fullness = butterflyFullness(model.bulk) * o.bs[0];
  const sp = butterflySpine({ sw, sy, pivotY: o.pivotY, leanRad: o.leanRad, droopRad: o.droopRad, fullness });
  const pivot = sp.pivot;
  const k = o.bodyScale[0];

  // --- The spine: one swept tube. Its centre line is the 8 control points; the radius profile is sampled at DIV curve parameters and keyed by
  // the arc-length fraction of each sample, so the mesh builder (which walks the curve by arc length) reads the radius of the same place.
  const DIV = BUTTERFLY_SPINE_DIVISIONS;
  const cum: number[] = [0];
  let prev = sp.bentPoint(0);
  for (let j = 1; j <= DIV; j++) {
    const q = sp.bentPoint(j / DIV);
    cum.push(cum[j - 1]! + Math.hypot(q[0] - prev[0], q[1] - prev[1], q[2] - prev[2]));
    prev = q;
  }
  const total = cum[DIV]!;
  const keyT = (j: number): number => (j === DIV ? 1 : Math.round((cum[j]! / total) * 1e6) / 1e6);
  const rad = cum.map((_, j) => (j === 0 || j === DIV ? 0 : sp.radiusAtDemoY(sp.demoYAt(j / DIV))));
  const maxR = Math.max(...rad);
  const fracAtY = (yd: number): number => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (sp.demoYAt(m) < yd) lo = m;
      else hi = m;
    }
    const j = Math.min(DIV - 1, Math.floor(((lo + hi) / 2) * DIV));
    const w = ((lo + hi) / 2) * DIV - j;
    return (cum[j]! + (cum[j + 1]! - cum[j]!) * w) / total;
  };
  const tPivot = fracAtY(BF_Y0 + o.pivotY / sy);
  const tHead = fracAtY(BF_HEAD_Y);
  add({
    kind: 'spine', name: 'body', position: bv3(0, 0, 0), scale: bv3(k, k, k), rotation: bv3(0, 0, 0), color: col(body.primary), color2: col(head.primary),
    params: {
      radius: r4(maxR / k), rings: BUTTERFLY_SPINE_RINGS, segments: BUTTERFLY_SPINE_SEGMENTS, unit: r4(sw),
      blendFrom: Math.round(fracAtY(1.25) * 1e6) / 1e6, blendTo: Math.round(fracAtY(1.6) * 1e6) / 1e6,
      liftFrom: Math.round(tPivot * 1e6) / 1e6, liftTo: Math.round(tHead * 1e6) / 1e6,
    },
    points: sp.ctrl.map((p): Vec3 => [Math.round((p[0] / k) * 1e6) / 1e6 + 0, Math.round((p[1] / k) * 1e6) / 1e6 + 0, Math.round((p[2] / k) * 1e6) / 1e6 + 0]),
    radiusProfile: rad.map((r, j) => ({ t: keyT(j), radius: Math.round((r / k) * 1e6) / 1e6 })),
  });

  // --- Head parts: laid out in the head frame (x, y, z in H from the head centre) and carried by the bent spine (the droop is one rotation of
  // that frame about x, so the head group itself keeps rest tilt 0).
  const cs = Math.cos(o.droopRad);
  const sn = Math.sin(o.droopRad);
  const hc: Vec3 = [sp.head[0] - pivot[0], sp.head[1] - pivot[1], sp.head[2] - pivot[2]];
  const loc = (x: number, y: number, z: number): Vec3 => bv3(hc[0] + x * Hb, hc[1] + (y * cs - z * sn) * Hb, hc[2] + (y * sn + z * cs) * Hb);
  const rot0 = bv3(o.droopRad, 0, 0);
  const prim = col(head.primary);
  const ell = (name: string, c: Vec3, size: readonly number[], color: string): void => {
    add({
      kind: 'sphere', name, position: c, scale: bv3(1, size[1]! / size[0]!, size[2]! / size[0]!), rotation: rot0, color,
      params: { radius: r4(size[0]! * 0.5 * Hb) }, ...head3,
    });
  };
  // Cheeks: two ellipsoids of the head colour, buried deep in the head so it reads as one mass.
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
      kind: 'tube', name: `antenna-${nm}`, position: bv3(0, 0, 0), scale: bv3(1, 1, 1), rotation: bv3(0, 0, 0), color: shadeColor,
      params: { radius: r4(A.radius * Hb) }, points: pts, ...head3,
    });
    add({
      kind: 'sphere', name: `antenna-club-${nm}`, position: pts[pts.length - 1]!, scale: bv3(1, 1, 1), rotation: bv3(0, 0, 0), color: shadeColor,
      params: { radius: r4((A.club / 2) * Hb) }, ...head3,
    });
  }

  // Eyes: large, near the front, normal turned slightly outward. Layers white, iris (head secondary shade), pupil, highlight.
  const E = BUTTERFLY_EYE;
  const wy = o.wilted ? WILT_EYE_SCALE_Y : 1;
  const rEye = sp.radiusAtDemoY(BF_HEAD_Y + (E.y * Hb) / sy); // head radius at the eye height
  const zs = Math.sqrt(Math.max(0, rEye * rEye - (E.x * Hb) ** 2)) / Hb;
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const nrm = [side * Math.sin(E.yawRad), Math.cos(E.yawRad)] as const;
    const rot = bv3(o.droopRad, side * E.yawRad, 0);
    const at = (dz: number, up: number): Vec3 => loc(side * E.x + nrm[0] * dz, E.y + up, zs + nrm[1] * dz);
    const layer = (name: string, size: readonly number[], dz: number, color: string): void => {
      add({
        kind: 'sphere', name, position: at(dz, 0), scale: bv3(1, (size[1]! / size[0]!) * wy, size[2]! / size[0]!), rotation: rot, color,
        params: { radius: r4((size[0]! / 2) * Hb) }, ...head3,
      });
    };
    layer(`eye-${nm}`, E.ball, E.ballDz, col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, E.iris, E.irisDz, col(headShade(head.secondary)));
    layer(`eye-pupil-${nm}`, E.pupil, E.pupilDz, col(EYE_COLOR));
    if (o.wilted) {
      const eyeR = (E.ball[0] / 2) * Hb;
      // L68: lid height and depth from the closure target (lidSolve), in H units (the at() frame).
      const lidHy = WILT_LID_RADIUS_MULT * (E.ball[0] / 2) * WILT_LID_SCALE_Y;
      const lidDz = 0.02 - lidSink(lidHy, 0.02);
      const sol = lidSolve(o.close, (E.ball[1] / 2) * WILT_EYE_SCALE_Y, E.ball[2] / 2, lidHy, 0.02, lidDz);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: at(lidDz, sol.lift),
        scale: bv3(1, WILT_LID_SCALE_Y, sol.depth / (WILT_LID_RADIUS_MULT * (E.ball[0] / 2))), rotation: rot, color: prim,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(E.highlightDz, (o.wilted ? -0.03 : 0.04) * wy),
      scale: bv3(1, wy, 1), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4((E.highlight / 2) * Hb) }, ...head3,
    });
  }

  // --- Wings: per side a fore and a hind ribbon, each in a flap group about the shared hinge. Patterns ride on both faces.
  const ground = col(butterflyWingGround(body.secondary));
  const cellColor = col(body.accent);
  const dotColor = col(head.accent);
  for (const side of [-1, 1] as const) {
    const nm = side < 0 ? 'left' : 'right';
    const hingeAnchor = (BUTTERFLY_WING_PLATES.fore.c[1] - BF_Y0) * sy;
    const hingeShift = leanShiftAt(sp, hingeAnchor);
    const pivotW: Vec3 = bv3(side * sw * BUTTERFLY_HINGE[0] + hingeShift[0], hingeAnchor + hingeShift[1], sw * BUTTERFLY_HINGE[1] + hingeShift[2]);
    const flap = { side, pivot: pivotW };
    for (const kind of ['fore', 'hind'] as const) {
      const W = BUTTERFLY_WING_PLATES[kind];
      const anchorY = (W.c[1] - BF_Y0) * sy;
      const frame: ButterflyWingFrame = { sw, anchorY, shift: leanShiftAt(sp, anchorY), side };
      const pts: Vec3[] = [];
      for (let i = 0; i <= BUTTERFLY_WING_COLS; i++) {
        const a = butterflyRibbonA(i, BUTTERFLY_WING_COLS);
        for (let j = 0; j <= BUTTERFLY_WING_ROWS; j++) pts.push(butterflyWingPoint(kind, a, butterflyRibbonB(j, BUTTERFLY_WING_ROWS), frame));
      }
      add({
        kind: 'ribbon', name: `${kind}wing-${nm}`, position: bv3(0, 0, 0), scale: bv3(1, 1, 1), rotation: bv3(0, 0, 0), color: ground,
        params: { cols: BUTTERFLY_WING_COLS, rows: BUTTERFLY_WING_ROWS, unit: r4(sw), kindIndex: kind === 'fore' ? 0 : 1 },
        points: pts.map((p) => bv3(p[0], p[1], p[2])), flap,
      });
      // Pattern: flat ellipsoids lying on the front and the back face (the same marks show through both).
      const P = BUTTERFLY_WING_PATTERN[kind];
      const lay = (label: string, lx: number, ly: number, rx: number, ry: number, ang: number, color: string): void => {
        const a = Math.max(-0.98, Math.min(0.98, lx / W.r[0]));
        const b = Math.max(-0.95, Math.min(0.95, ly / (W.r[1] * Math.sqrt(1 - a * a))));
        const pt = butterflyWingPoint(kind, a, b, frame);
        const fr = butterflyWingFrame(kind, a, b, frame);
        const h = butterflyWingHalfThickness(kind, a, b, sw);
        const tz = 0.02 * sw;
        const spin = bfCross(fr.n, fr.t);
        const tr: Vec3 = bfUnit([fr.t[0] * Math.cos(ang) + spin[0] * Math.sin(ang) * side, fr.t[1] * Math.cos(ang) + spin[1] * Math.sin(ang) * side, fr.t[2] * Math.cos(ang) + spin[2] * Math.sin(ang) * side]);
        for (const face of [1, -1] as const) {
          const n: Vec3 = [fr.n[0] * face, fr.n[1] * face, fr.n[2] * face];
          const off = h + 0.35 * tz;
          add({
            kind: 'sphere', name: `${kind}wing-${label}-${nm}-${face > 0 ? 'f' : 'b'}`,
            position: bv3(pt[0] + n[0] * off, pt[1] + n[1] * off, pt[2] + n[2] * off),
            scale: bv3(1, ry / rx, 0.02 / rx), rotation: bv3(...eulerForAxis('z', n, tr)), color,
            params: { radius: r4(rx * sw), widthSegments: 16, heightSegments: 8 }, flap,
          });
        }
      };
      P.cells.forEach(([lx, ly, l, w, ang], i) => lay(`spot-${i}`, lx, ly, l, w, ang, cellColor));
      for (let d = 0; d < P.dots.count; d++) {
        const phi = ((P.dots.from + d * P.dots.step) * Math.PI) / 180;
        lay(`dot-${d}`, P.dots.rx * Math.cos(phi), P.dots.ry * Math.sin(phi), P.dots.size, P.dots.size, 0, dotColor);
      }
    }
  }
  return pivot;
}
// Offset of the bent spine's centre line at the height of a scene point of the rest spine (the lean carries the wings with the spine).
function leanShiftAt(sp: ButterflySpine, yScene: number): Vec3 {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (sp.restPoint(m)[1] < yScene) lo = m;
    else hi = m;
  }
  const u = (lo + hi) / 2;
  const a = sp.restPoint(u);
  const b = sp.bentPoint(u);
  return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
}

// ---- Butterfly presentation helpers (pure, the time is an argument): used by three-renderer.ts, never by the description ----
// Idle motion of the #85 butterfly (breathing, sway, float, blink, wing flap). Its rates and clock are the shared motion helpers of the
// seahorse section above (motionRates / advanceMotionTime, declared once). Nothing here is stored in the scene description.
export interface ButterflyIdlePose { floatY: number; rotZ: number; rotX: number; breath: number; blink: number; shadow: number; flap: number }
// All values are absolute functions of (time, amplitude): nothing accumulates. unit = scene units per demo unit. flap is the angle of the right wing about the vertical hinge axis.
export function butterflyIdle(time: number, amplitude: number, unit: number): ButterflyIdlePose {
  const lift = Math.sin(time * 1.28);
  const cycle = (time + 1.15) % 4.65;
  return {
    floatY: (0.5 + 0.5 * lift) * 0.032 * unit * amplitude + 0,
    rotZ: Math.sin(time * 0.91) * 0.018 * amplitude + 0,
    rotX: Math.sin(time * 0.78) * 0.009 * amplitude + 0,
    breath: Math.sin(time * 1.52) * 0.016 * amplitude + 0,
    blink: Math.min(1, amplitude) * 0.985 * bfStep(0, 0.095, cycle) * (1 - bfStep(0.12, 0.27, cycle)),
    shadow: 1 - lift * 0.04 * amplitude,
    flap: amplitude * 0.52 * Math.sin(time * 1.85) + 0,
  };
}
// Rotation about y of the flap group of one side (three.js turns the other way round than the #85 shader, hence the minus).
export const butterflyFlapRotationY = (idle: ButterflyIdlePose, side: 1 | -1): number => -side * idle.flap + 0;
// The idle pose composed with the L70 tap reaction pose, both absolute: the hop and the float add, the head lift is subtracted from the droop
// (rest tilt 0 for the butterfly) and also turns the spine, and the idle blink multiplies the tap blink.
export interface ButterflyPose { groupY: number; headRotX: number; eyeScale: number; spineLift: number }
export function composeButterflyPose(idle: ButterflyIdlePose, reaction: { hop: number; headLift: number; eyeScaleY: number }, headTilt: number): ButterflyPose {
  return { groupY: reaction.hop + idle.floatY, headRotX: headTilt - reaction.headLift, eyeScale: reaction.eyeScaleY * (1 - idle.blink), spineLift: reaction.headLift };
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
    if (ball.kind === 'decal') {
      // Owl: the gaze is already part of the decal (shiftY); only the highlight colour follows the rule.
      const hl = find(`eye-highlight-${nm}`);
      if (hl !== undefined) hl.color = mixHex((pupil ?? ball).color, EYE_HIGHLIGHT_COLOR, WILT_HIGHLIGHT_STRENGTH);
      continue;
    }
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

const owlShapeOfParams = (q: Record<string, number>): OwlShape => ({ s: q.s!, my: q.my!, fullness: q.fullness!, mx: q.mx!, lean: q.lean! });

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
  } else if (p.kind === 'tube' && p.mesh !== undefined && 'points' in p.mesh) {
    return tubeMeshTop(p.mesh) + (p.group === 'head' ? pivotY : 0);
  } else if (p.kind === 'tube' && p.group !== 'head' && p.params.spineUnit === undefined && (p.name === 'body' || p.name === 'mantle' || p.name.startsWith('arm-'))) {
    // Octopus swept tubes live in the scene frame (no head group offset); the seahorse spine (also 'body', with spineUnit) is handled below. A ring of radius r around a centre line with unit tangent T reaches
    // r sqrt(1 - Ty^2) above its centre; the mesh factor scales points and radii alike.
    const prof = p.radiusProfile;
    const pts = p.points ?? [];
    return Math.max(...pts.map((q, i) => {
      const a = pts[Math.max(0, i - 1)]!;
      const b = pts[Math.min(pts.length - 1, i + 1)]!;
      const ty = (b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1);
      const r = prof !== undefined && prof.length === pts.length ? prof[i]!.radius : (p.params.radius ?? 0);
      return (q[1] + r * Math.sqrt(Math.max(0, 1 - ty * ty))) * p.scale[1];
    }));
  } else if (p.kind === 'tube') {
    // The continuous seahorse spine is stored normalised by a uniform mesh factor: its own scale and position apply.
    if (p.params.spineUnit !== undefined) {
      // The continuous seahorse spine: the profile is keyed by arc-length fraction of the curve through its knots; its own scale applies.
      const c = arcCurve(p.points ?? []);
      return Math.max(...(p.radiusProfile ?? []).map((e) => c.at(e.t).p[1] + e.radius)) * p.scale[1] + p.position[1];
    }
    return Math.max(...(p.points ?? []).map((q) => q[1])) + pivotY + (p.params.radius ?? 0);
  } else if (p.kind === 'sweep' && p.sweep !== undefined) {
    return sweepTop(p.sweep);
  } else if (p.kind === 'mesh' && p.mesh !== undefined && 'positions' in p.mesh) {
    return Math.max(...p.mesh.positions.filter((_, i) => i % 3 === 1));
  } else if (p.kind === 'surface') {
    // Owl surface params carry my/mx (owlShapeParams); bear surface params are { s, fullness, lean } only (bearShapeParams).
    return p.params.my !== undefined ? owlSpineFacts(owlShapeOfParams(p.params), 0).top : bearSpineFacts(bearShapeOf(p.params), 0).top; // fresh pose: no droop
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
  const owlShape = isOwl(model) ? owlShapeFor(model, wilted) : null; // the owl body is one swept surface (owl-body.ts), not the egg sphere
  const bodyScale = owlShape === null ? v3(sx * bs[0], sy * bs[1], sx * bs[2]) : owlBellyScale(owlShape); // wilt factors apply after posture
  const bodyY = owlShape === null ? bodyScale[1] : owlMapY(owlShape, 1.24); // unit sphere sits on the ground; owl: belly centre
  const droopDeg = wiltDroopDeg(model);
  const tilt = wilted ? (droopDeg * Math.PI) / 180 : 0; // L68: per-species droop
  const close = wiltLidClose(model);
  // The posture tilt swings the body top about its centre; the neck base follows it.
  const pivot = v3(-Math.sin(tiltZ) * bodyY, pivotY + (Math.cos(tiltZ) - 1) * bodyY, 0);

  const seahorse = model.headFamily === 'Syngnathidae';
  // Egg-shaped body: the renderer narrows the top and fills the bottom (params). The seahorse body is its continuous spine tube instead; the octopus has its own swept body (buildOctopus); the koala has one swept body and head (buildKoalaHead); the owl has one swept surface (buildOwl); the bear body is one swept surface (bear-body.ts) built with its head below; the butterfly body is its swept spine instead.
  const octopus = model.headFamily === 'Octopodidae' || model.headFamily === 'Cephalopoda';
  if (!seahorse && !octopus && !isKoala(model) && owlShape === null && !isBear(model) && !isButterfly(model)) {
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
  const bear = isBear(model);
  const koala = isKoala(model);
  let ravenFrameNow: RavenFrame | null = null;
  const bt = r4(seahorse ? SEAHORSE_SNOUT_PITCH_RAD : bear || octopus || koala || isOwl(model) || isRaven(model) || isButterfly(model) ? 0 : shape.tilt); // rounded so the description and part rotations agree exactly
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
    // v2.32: Ursus is one continuous surface (body and head, no neck) from the #84 field; the head group origin is the ring at BEAR_YB on the bent spine.
    const bearShape = bearShapeFor(model);
    buildBear(add, col, body, head, bearShape, wilted, close);
    const facts = bearSpineFacts(bearShape, tilt);
    pivot[0] = r4(facts.pivot[0]);
    pivot[1] = r4(facts.pivot[1]);
    pivot[2] = r4(facts.pivot[2]);
  } else if (koala) {
    // L60 (v2.23): Phascolarctos in units of H (full height); no neck part, no muzzle. PR #84 port: body and head are one swept surface.
    buildKoalaHead(add, col, body, head, { bodyHeight: H, midScale: sx / sy, pivot, pivotFresh: layout(model, false).pivotY + (Math.cos(tiltZ) - 1) * sy, widen: bs[0] }, wilted, close);
  } else if (owlShape !== null) {
    // v2.32: Bubo is one continuous surface (body and head, no neck) from the #84 field; the head group origin is the ring at OWL_YB on the bent spine.
    buildOwl(add, col, body, head, owlShape, bodyScale[0], wilted, close, droopDeg);
    const facts = owlSpineFacts(owlShape, tilt);
    pivot[0] = r4(facts.pivot[0]);
    pivot[1] = r4(facts.pivot[1]);
    pivot[2] = r4(facts.pivot[2]);
  } else if (isRaven(model)) {
    // L59 (v2.21): Corvus head rebuilt in units of H (derived from the body width); no neck tube, a thick connector bridges head and body.
    ravenFrameNow = ravenFrame(model, wilted, H, sx, sy, bodyScale, bodyY);
    buildRavenHead(add, col, head, ravenFrameNow, wilted, close);
    buildRavenBody(add, col, head, ravenFrameNow);
  } else if (isButterfly(model)) {
    // Insecta in units of H (derived from the body width): one swept spine for body and head (the droop is one smooth forward bend of it, so the
    // head group keeps rest tilt 0), the head parts carried by that spine, and ribbon wings in flap groups.
    const bp = buildButterfly(add, col, { model, H, Hb: (2 * sx) / BUTTERFLY_BODY_WIDTH_PER_H, pivotY, bodyScale, bs, leanRad: tiltZ, droopRad: tilt, wilted, close });
    pivot[0] = r4(bp[0]);
    pivot[1] = r4(bp[1]);
    pivot[2] = r4(bp[2]);
  } else if (octopus) {
    // Fresh-octopus integration (#84 rest geometry): one central sweep and eight swept arms. The height follows posture only; the weather
    // (bulk x posture width, with the wilt width factor) is the fullness of the belly radii. The posture tilt leans the spine and the species droop
    // is ONE forward bend of the head side, so the head group itself carries no droop (headGroup.tilt is 0; wilt.headTilt keeps the angle).
    // Octopodidae and Cephalopoda are the same family key ('Cephalopoda' is an alias for a record whose family is unknown).
    const p = buildOctopus(add, col, model, {
      unit: POSTURE_Y[model.posture], fullness: bodyScale[0], k: bodyScale[0], leanRad: tiltZ, droopRad: tilt,
      squash: bs[1], wilted, close,
    });
    pivot[0] = p[0];
    pivot[1] = p[1];
    pivot[2] = p[2];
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
  } else if (!seahorse && !koala) {
    // (The koala has its own tapered legs, built with its body.)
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
    headGroup: { pivot, tilt: seahorse || octopus || isButterfly(model) ? 0 : tilt, baseTilt: r4(bt), ...(ravenFrameNow !== null ? { roll: r4(ravenFrameNow.tiltZ) } : {}) }, // seahorse: the droop is baked into the spine and its head parts; the octopus droop is bent into its spine; butterfly: the droop is baked into its spine and head parts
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
    ...(ravenFrameNow !== null ? { raven: { motion: { ...(wilted ? RAVEN_MOTION_WILTED : RAVEN_MOTION_FRESH) }, unit: r4(ravenFrameNow.k) } } : {}),
    framing: { height: r4(nominalTop) },
  };
}
