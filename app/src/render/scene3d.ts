import type { CreatureModel, HealthState } from '../types.ts';
import { tremorAmplitude } from './svg.ts';
import { fnv1a, mulberry32 } from '../creature/seed.ts';
import { LIGHT_PART_LIGHTNESS_DELTA, LIGHT_PART_SATURATION_DELTA } from '../creature/color-rules.ts';

// Pure, JSON-able description of the 3D creature. No three.js, no DOM, no clock,
// no randomness: the same model and health always give the same description.
// Units: ground plane is y = 0, +z faces the viewer, rotations are radians (XYZ).

export type Vec3 = [number, number, number];

export interface ScenePart {
  kind: 'sphere' | 'torus' | 'cylinder' | 'cone' | 'tube' | 'ring' | 'spine' | 'ribbon';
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

// ---- Seahorse head and neck, rebuilt from scratch (L51, design v2.12) ----
// Spec frame: H = full height of the creature (sole to crown top), X = facing direction, Y = up, Z = left/right.
// Scene frame: x = Z, y = Y, z = X (the creature faces +z). The head group is anchored at the neck root P0.
export const SEAHORSE_HEIGHT_PER_BODY = 1.5715; // H / body height: the height the L50 body layout gave a neutral seahorse
export const SEAHORSE_NECK_ROOT_Y = 0.47; // P0 height, in H
export const SEAHORSE_SKULL_TILT_RAD = (6 * Math.PI) / 180; // skull long axis, pitched down (allowed 0 to 10 degrees)
export const SEAHORSE_MOUTH_TILT_RAD = (3 * Math.PI) / 180; // snout axis, pitched down (allowed 0 to 5 degrees, independent of the skull)
export const SEAHORSE_EYE_YAW_RAD = (18 * Math.PI) / 180; // eye normal turned from the side toward the front (15 to 20 degrees)
export const SEAHORSE_LID_LIFT = 0.4; // wilted lid centre above the eye centre, in eye radii (L47 generic value 0.25 covered more than 60% of this eye)
// Neck: (X, Y, r) control points of one variable-radius Catmull-Rom tube. P0 is inside the body, P4 inside the skull.
export const SEAHORSE_NECK: readonly (readonly [number, number, number])[] = [
  [0.07, 0.47, 0.12], [0.025, 0.53, 0.09], [-0.025, 0.6, 0.066], [-0.035, 0.67, 0.065], [0.015, 0.74, 0.075],
];
// L52 (v2.13): the neck control points P0..P3 moved forward (+X) by these amounts relative to v2.12 (P4 unchanged), so the neck curve is not hidden by the body.
export const SEAHORSE_NECK_FORWARD: readonly number[] = [0.07, 0.06, 0.04, 0.02, 0];
// L52: the whole head and neck assembly is enlarged by this factor about the neck root P0 (which is also the head group pivot).
export const SEAHORSE_ASSEMBLY_SCALE = 1.1;
// L56 (v2.17): coiled tail, a body-side part (not in the head group). All lengths in H (the assembly H, as the head parts).
export const SEAHORSE_TAIL_AZIMUTH_RAD = (35 * Math.PI) / 180; // root direction, from straight back toward the +x side (the default camera side)
export const SEAHORSE_TAIL_ROOT_Y = 0.24; // absolute height of the root centre
export const SEAHORSE_TAIL_ROOT_BURY = 0.04; // the first control point sits this deep inside the body surface
export const SEAHORSE_TAIL_RADIUS: readonly [number, number] = [0.045, 0.012]; // root, tip
export const SEAHORSE_TAIL_COIL = { cn: 0.075, cy: 0.14, r0: 0.1, r1: 0.02, turns: 1.25 } as const; // coil centre (outward from the surface, height), centre-line radius start/end, turns
export const SEAHORSE_SKULL = { c: [0.12, 0.81, 0], r: [0.2, 0.128, 0.12] } as const; // centre and semi-axes (X, Y, Z); L53: X 0.185 to 0.20 so the skull itself runs toward the snout
export const SEAHORSE_CHEEK = { c: [0.177, 0.735, 0], r: [0.1030, 0.0653, 0.0994] } as const;
// Crown (L53, v2.14): a low crown of five bumps along the arc from the vertex to the occiput, the rearmost one the largest.
// Each bump is (angle on the skull ellipse from the front axis in degrees, protrusion of the tip-sphere centre above the surface in H,
// tip sphere radius, support base radius, support tip radius), all in H.
export const SEAHORSE_CROWN_SPEC: readonly (readonly [number, number, number, number, number])[] = [
  [55, 0.030, 0.014, 0.039, 0.011],
  [80, 0.032, 0.015, 0.044, 0.012],
  [105, 0.032, 0.015, 0.047, 0.012],
  [132, 0.034, 0.016, 0.047, 0.012],
  [160, 0.037, 0.019, 0.052, 0.014],
];
const crownTips = (): readonly (readonly [number, number, number, number, number])[] => {
  const [c, r] = [SEAHORSE_SKULL.c, SEAHORSE_SKULL.r];
  const bt = SEAHORSE_SKULL_TILT_RAD;
  return SEAHORSE_CROWN_SPEC.map(([deg, prot, tr, baseR, tipR]) => {
    const q = (deg * Math.PI) / 180;
    const lu = r[0] * Math.cos(q);
    const lv = r[1] * Math.sin(q);
    let nu = Math.cos(q) / r[0]; // outward normal of the ellipse, local frame
    let nv = Math.sin(q) / r[1];
    const nl = Math.hypot(nu, nv);
    nu /= nl;
    nv /= nl;
    const U = lu + nu * prot;
    const V = lv + nv * prot;
    const X = c[0] + U * Math.cos(bt) + V * Math.sin(bt); // same pitch convention as the skull ellipsoid
    const Y = c[1] - U * Math.sin(bt) + V * Math.cos(bt);
    return [Math.round(X * 10000) / 10000, Math.round(Y * 10000) / 10000, tr, baseR, tipR] as const;
  });
};
// Tip sphere (X, Y, radius), support base radius and support tip radius, all in H.
export const SEAHORSE_CROWN: readonly (readonly [number, number, number, number, number])[] = crownTips();
export const SEAHORSE_CROWN_SHADE = 0.92; // L53: crown lightness multiplier on top of headShade, so it blends into the skull
export const SEAHORSE_CROWN_BURY = 0.048; // support base depth below the skull surface (L52: 0.03 to 0.04; L65: x1.2 to 0.048)
export const SEAHORSE_CROWN_PROTRUSION: readonly [number, number] = [0.025, 0.04]; // tip-sphere centre above the skull surface, in H (L53, was 0.035 to 0.055)
export const SEAHORSE_MOUTH_Y = 0.77; // mouth axis height at the root, in H
export const SEAHORSE_MOUTH_EXPOSED = 0.15; // exposed length beyond the muzzle front end (L53: 0.13 to 0.15)
export const SEAHORSE_MOUTH_BURY = 0.01; // L53: the snout root sits this far inside the muzzle front end (was 0.035 inside the skull)
// Muzzle (L53): a tapered segment between the skull front and the snout root, in the head primary colour.
export const SEAHORSE_MUZZLE_LENGTH = 0.06;
export const SEAHORSE_MUZZLE_BURY = 0.05; // its back end is this deep behind the skull front surface, where the skull is as wide as the muzzle
export const SEAHORSE_MUZZLE_RADIUS_BACK = 0.08; // blends into the skull cross-section there; the front end is the snout root radius 0.06
export const SEAHORSE_MOUTH_PROFILE: readonly (readonly [number, number])[] = [[0, 0.06], [0.25, 0.047], [0.5, 0.03], [0.75, 0.032], [1, 0.036]];
export const SEAHORSE_MOUTH_OPENING = 0.038; // opening diameter in H (L52, was about 0.050)
export const SEAHORSE_LIP_TUBE = 0.0035; // lip tube radius in H (L52, was 0.005)
export const SEAHORSE_MOUTH_DEPTH = 0.025; // opening depth
export const SEAHORSE_EYE = { c: [0.175, 0.81, 0.102], ball: [0.05, 0.055, 0.026], iris: [0.037, 0.039, 0.012], pupil: [0.025, 0.027, 0.008], highlight: 0.009, irisForward: 0.008 } as const;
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

const r4 = (x: number): number => Math.round(x * 10000) / 10000;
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

// Arc-length table of a Catmull-Rom curve (sampleCurve), so radii and plates can be placed by arc length.
function arcTable(pts: Vec3[], n = 240): { u: number[]; len: number[]; total: number } {
  const u: number[] = [];
  const len: number[] = [];
  let acc = 0;
  let prev: Vec3 | null = null;
  for (let i = 0; i <= n; i++) {
    const [p] = sampleCurve(pts, i / n);
    if (prev !== null) acc += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    u.push(i / n);
    len.push(acc);
    prev = p;
  }
  return { u, len, total: acc };
}

function profileAt(profile: { t: number; radius: number }[], t: number): number {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (t <= b.t) return a.radius + ((b.radius - a.radius) * (t - a.t)) / (b.t - a.t || 1);
  }
  return profile[profile.length - 1]!.radius;
}

// L56 (v2.17): coiled tail. One variable-radius tube leaves the lower back of the body (toward the camera side), runs out and down,
// then curls forward in a spiral of about 1.25 turns; the tip is closed by a sphere. Head primary colour, no head group.
function buildSeahorseTail(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], H: number, bodyY: number, bodyScale: Vec3): void {
  const C = SEAHORSE_TAIL_COIL;
  const nx = Math.sin(SEAHORSE_TAIL_AZIMUTH_RAD);
  const nz = -Math.cos(SEAHORSE_TAIL_AZIMUTH_RAD);
  // Body surface distance along the outward direction at the root height (ellipsoid about the body centre).
  const u = (SEAHORSE_TAIL_ROOT_Y * H - bodyY) / bodyScale[1];
  const ring = Math.sqrt(Math.max(0, 1 - u * u));
  const surf = ring / Math.sqrt((nx / bodyScale[0]) ** 2 + (nz / bodyScale[2]) ** 2);
  const at = (n: number, y: number): Vec3 => v3((surf + n * H) * nx, y * H, (surf + n * H) * nz);
  const pts: [number, number][] = [];
  // Lead-in: quadratic Bezier, horizontal at the root, vertical at the coil start.
  const q0: [number, number] = [-SEAHORSE_TAIL_ROOT_BURY, SEAHORSE_TAIL_ROOT_Y];
  const s0: [number, number] = [C.cn + C.r0, C.cy];
  const q1: [number, number] = [s0[0], q0[1]];
  const LEAD = 6;
  for (let i = 0; i < LEAD; i++) {
    const t = i / LEAD;
    pts.push([(1 - t) ** 2 * q0[0] + 2 * (1 - t) * t * q1[0] + t * t * s0[0], (1 - t) ** 2 * q0[1] + 2 * (1 - t) * t * q1[1] + t * t * s0[1]]);
  }
  // Coil: starts at the outer back point moving down, then forward along the bottom, up the front, back over the top.
  const STEPS = 16;
  const total = C.turns * 2 * Math.PI;
  for (let i = 0; i <= Math.round(STEPS * C.turns); i++) {
    const f = i / Math.round(STEPS * C.turns);
    const th = f * total;
    const rho = C.r0 + (C.r1 - C.r0) * f;
    pts.push([C.cn + rho * Math.cos(th), C.cy - rho * Math.sin(th)]);
  }
  const pos = pts.map(([n, y]) => at(n, y));
  // Radius along the arc length: linear taper from the root to the tip.
  const profile = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ t, radius: r4((SEAHORSE_TAIL_RADIUS[0] + (SEAHORSE_TAIL_RADIUS[1] - SEAHORSE_TAIL_RADIUS[0]) * t) * H) }));
  add({
    kind: 'tube', name: 'tail', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(head.primary),
    params: { radius: r4(SEAHORSE_TAIL_RADIUS[0] * H) }, radiusProfile: profile, points: pos.map((q) => v3(r4(q[0]), r4(q[1]), r4(q[2]))),
  });
  add({
    kind: 'sphere', name: 'tail-tip', position: pos[pos.length - 1]!, scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(head.primary),
    params: { radius: r4(SEAHORSE_TAIL_RADIUS[1] * H) },
  });
}

// Seahorse head and neck (L51). All lengths in the spec are fractions of H, the full height. Spec (X, Y, Z) maps to
// scene (z, y, x); the head group origin is the neck root P0, so part positions are relative to it.
function buildSeahorseHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], H0: number, wilted: boolean, bt: number, close: number): void {
  const head3 = { group: 'head' as const };
  // L52: the assembly is enlarged about P0, which is the head group origin, so every offset and size is multiplied by the scale.
  const H = H0 * SEAHORSE_ASSEMBLY_SCALE;
  const P0x = SEAHORSE_NECK[0]![0];
  const loc = (X: number, Y: number, Z: number): Vec3 => v3(Z * H, (Y - SEAHORSE_NECK_ROOT_Y) * H, (X - P0x) * H);
  const prim = col(head.primary);

  // --- Neck: one variable-radius tube, no cylinders and no rings.
  const neckSpec: Vec3[] = SEAHORSE_NECK.map(([X, Y]) => [X, Y, 0]);
  const neckArc = arcTable(neckSpec);
  const knotArc = (i: number): number => neckArc.len[Math.round((i / (neckSpec.length - 1)) * (neckArc.len.length - 1))]! / neckArc.total;
  const neckProfile = SEAHORSE_NECK.map((q, i) => ({ t: r4(knotArc(i)), radius: r4(q[2] * H) }));
  add({
    kind: 'tube', name: 'neck', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: prim,
    params: { radius: r4(Math.max(...SEAHORSE_NECK.map((q) => q[2])) * H) }, radiusProfile: neckProfile,
    points: SEAHORSE_NECK.map(([X, Y]) => loc(X, Y, 0)), ...head3,
  });

  // --- Skull and cheek: two overlapping ellipsoids in the same slot (head primary), skull axis pitched down.
  const ellipsoid = (name: string, e: { c: readonly number[]; r: readonly number[] }): void => {
    add({
      kind: 'sphere', name, position: loc(e.c[0]!, e.c[1]!, e.c[2]!), scale: v3(e.r[2]! / e.r[0]!, e.r[1]! / e.r[0]!, 1), rotation: v3(bt, 0, 0),
      color: prim, params: { radius: r4(e.r[0]! * H) }, ...head3,
    });
  };
  ellipsoid('head', SEAHORSE_SKULL);
  ellipsoid('cheek', SEAHORSE_CHEEK);

  // --- Mouth: a short variable-radius tube, almost horizontal and independent of the skull axis.
  const mt = SEAHORSE_MOUTH_TILT_RAD;
  const dir: [number, number] = [Math.cos(mt), -Math.sin(mt)];
  const frontAt = (e: { c: readonly number[]; r: readonly number[] }, y: number): number =>
    e.c[0]! + e.r[0]! * Math.sqrt(Math.max(0, 1 - ((y - e.c[1]!) / e.r[1]!) ** 2));
  const surfaceX = Math.max(frontAt(SEAHORSE_SKULL, SEAHORSE_MOUTH_Y), frontAt(SEAHORSE_CHEEK, SEAHORSE_MOUTH_Y));
  // L53 muzzle: from deep inside the skull (back radius 0.08H) to the snout root (0.06H), one smooth taper in the head primary.
  const muzzleBack: [number, number] = [surfaceX - SEAHORSE_MUZZLE_BURY, SEAHORSE_MOUTH_Y];
  const mzAlong = (d: number): [number, number] => [muzzleBack[0] + dir[0] * d, muzzleBack[1] + dir[1] * d];
  const muzzleFront = mzAlong(SEAHORSE_MUZZLE_LENGTH);
  add({
    kind: 'tube', name: 'muzzle', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: prim,
    params: { radius: r4(SEAHORSE_MUZZLE_RADIUS_BACK * H) },
    radiusProfile: [{ t: 0, radius: r4(SEAHORSE_MUZZLE_RADIUS_BACK * H) }, { t: 1, radius: r4(SEAHORSE_MOUTH_PROFILE[0]![1] * H) }],
    points: [loc(muzzleBack[0], muzzleBack[1], 0), loc(...mzAlong(SEAHORSE_MUZZLE_LENGTH / 2), 0), loc(muzzleFront[0], muzzleFront[1], 0)], ...head3,
  });
  const root: [number, number] = [muzzleFront[0] - dir[0] * SEAHORSE_MOUTH_BURY, muzzleFront[1] - dir[1] * SEAHORSE_MOUTH_BURY];
  const mLen = SEAHORSE_MOUTH_EXPOSED + SEAHORSE_MOUTH_BURY;
  const along = (d: number): [number, number] => [root[0] + dir[0] * d, root[1] + dir[1] * d];
  const tipPt = along(mLen);
  const mouthProfile = SEAHORSE_MOUTH_PROFILE.map(([t, r]) => ({ t, radius: r4(r * H) }));
  add({
    kind: 'tube', name: 'snout', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: prim,
    params: { radius: r4(0.06 * H) }, radiusProfile: mouthProfile,
    points: [loc(root[0], root[1], 0), loc(...along(mLen / 2), 0), loc(tipPt[0], tipPt[1], 0)], ...head3,
  });
  // Opening: a rounded lip, a dark warm inner wall and a floor 0.025H below the tip. Not a flush black disc.
  const inner = col(mouthInnerColor(head.primary));
  const oR = SEAHORSE_MOUTH_OPENING / 2; // opening radius
  const back = (d: number): [number, number] => [tipPt[0] - dir[0] * d, tipPt[1] - dir[1] * d];
  const cavA = back(0.002);
  const cavB = back(SEAHORSE_MOUTH_DEPTH);
  add({
    kind: 'tube', name: 'snout-inner', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: inner,
    params: { radius: r4(oR * 1.08 * H) }, radiusProfile: [{ t: 0, radius: r4(oR * 1.08 * H) }, { t: 1, radius: r4(oR * H) }],
    points: [loc(cavA[0], cavA[1], 0), loc(...back((0.002 + SEAHORSE_MOUTH_DEPTH) / 2), 0), loc(cavB[0], cavB[1], 0)], ...head3,
  });
  const floor = back(SEAHORSE_MOUTH_DEPTH + 0.003);
  add({
    kind: 'cylinder', name: 'snout-floor', position: loc(floor[0], floor[1], 0), scale: v3(1, 1, 1), rotation: v3(Math.PI / 2 + mt, 0, 0), color: inner,
    params: { radiusTop: r4(oR * H), radiusBottom: r4(oR * H), height: r4(0.006 * H) }, ...head3,
  });
  const lip = back(0.004);
  add({
    kind: 'torus', name: 'snout-lip', position: loc(lip[0], lip[1], 0), scale: v3(1, 1, 1), rotation: v3(mt, 0, 0), color: prim,
    params: { radius: r4((oR + SEAHORSE_LIP_TUBE) * H), tube: r4(SEAHORSE_LIP_TUBE * H) }, ...head3,
  });

  // --- Crown (L53): five low tapered supports (thick base buried in the skull) ending in tip spheres, vertex to occiput.
  const [sc, sr] = [SEAHORSE_SKULL.c, SEAHORSE_SKULL.r];
  const cs = Math.cos(bt);
  const sn = Math.sin(bt);
  const insideSkull = (X: number, Y: number): boolean => {
    const dx = X - sc[0];
    const dy = Y - sc[1];
    const u = dx * cs - dy * sn; // along the pitched skull axis
    const v = dx * sn + dy * cs;
    return (u / sr[0]) ** 2 + (v / sr[1]) ** 2 < 1;
  };
  const shade = col(crownShade(head.primary));
  SEAHORSE_CROWN.forEach(([X, Y, tr, baseR, tipR], i) => {
    const dl = Math.hypot(X - sc[0], Y - sc[1]);
    const d: [number, number] = [(X - sc[0]) / dl, (Y - sc[1]) / dl]; // from the skull centre toward the tip
    let surf = 0;
    while (!insideSkull(X - d[0] * surf, Y - d[1] * surf) && surf < dl) surf += 0.0005;
    const len = surf + SEAHORSE_CROWN_BURY; // from the tip centre back to the buried base
    const mid: [number, number] = [X - (d[0] * len) / 2, Y - (d[1] * len) / 2];
    add({
      kind: 'cylinder', name: `crest-stem-${i}`, position: loc(mid[0], mid[1], 0), scale: v3(1, 1, 1), rotation: v3(Math.atan2(d[0], d[1]), 0, 0),
      color: shade, params: { radiusTop: r4(tipR * H), radiusBottom: r4(baseR * H), height: r4(len * H) }, ...head3,
    });
    add({
      kind: 'sphere', name: `crest-${i}`, position: loc(X, Y, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: shade,
      params: { radius: r4(tr * H) }, ...head3,
    });
  });

  // --- Eyes: layered (eyeball, iris, pupil, highlight), turned from the side toward the front. Wilted: scaleY + lid.
  const E = SEAHORSE_EYE;
  const yaw = SEAHORSE_EYE_YAW_RAD;
  const wy = wilted ? WILT_EYE_SCALE_Y : 1;
  const eyeR = E.ball[1];
  for (const side of [-1, 1]) {
    const nrm = [side * Math.cos(yaw), Math.sin(yaw)] as const; // outward normal (scene x, z)
    const fwd = [-side * Math.sin(yaw), Math.cos(yaw)] as const; // forward tangent (scene x, z)
    const rot = v3(0, -side * yaw, 0);
    const c = loc(E.c[0], E.c[1], side * E.c[2]);
    const at = (out: number, fwdOff: number, up: number): Vec3 =>
      v3(c[0] + (nrm[0] * out + fwd[0] * fwdOff) * H, c[1] + up * H, c[2] + (nrm[1] * out + fwd[1] * fwdOff) * H);
    const nm = side < 0 ? 'left' : 'right';
    const layer = (name: string, dims: readonly number[], pos: Vec3, color: string): void => {
      add({
        kind: 'sphere', name, position: pos, scale: v3(dims[2]! / dims[1]!, wy, dims[0]! / dims[1]!), rotation: rot, color,
        params: { radius: r4(dims[1]! * H) }, ...head3,
      });
    };
    layer(`eye-${nm}`, E.ball, c, col(EYE_BALL_COLOR));
    layer(`eye-iris-${nm}`, E.iris, at(0.018, E.irisForward, 0), col(headShade(head.secondary)));
    layer(`eye-pupil-${nm}`, E.pupil, at(0.024, E.irisForward, 0), col(EYE_COLOR));
    if (wilted) {
      // L68: lid height and depth from the closure target (lidSolve); positions in H, depth axis = the eye normal (scale x).
      const lidHy = WILT_LID_RADIUS_MULT * eyeR * WILT_LID_SCALE_Y;
      const lidOut = WILT_LID_OUT * eyeR - lidSink(lidHy, WILT_LID_RADIUS_MULT * E.ball[0]);
      const sol = lidSolve(close, E.ball[1] * WILT_EYE_SCALE_Y, E.ball[2], lidHy, 0.55 * WILT_LID_RADIUS_MULT * eyeR, lidOut);
      add({
        kind: 'sphere', name: `lid-${nm}`, position: at(lidOut, 0, sol.lift),
        scale: v3(sol.depth / (WILT_LID_RADIUS_MULT * eyeR), WILT_LID_SCALE_Y, E.ball[0] / eyeR), rotation: rot, color: prim,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR * H) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(0.0305, E.irisForward + 0.008, (wilted ? -0.012 : 0.012) * wy),
      scale: v3(1, wy, 1), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(E.highlight * H) }, ...head3,
    });
  }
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
// Idle motion of the #85 butterfly (breathing, sway, float, blink, wing flap) and its rates. Nothing here is stored in the scene description.
export interface MotionRates { speed: number; amplitude: number }
export const MOTION_FRESH: MotionRates = { speed: 1, amplitude: 1 };
export const MOTION_WILTED: MotionRates = { speed: 0.55, amplitude: 0.35 };
export const motionRates = (wilted: boolean): MotionRates => ({ ...(wilted ? MOTION_WILTED : MOTION_FRESH) });
// Advance the motion clock: a frame step is capped at 50 ms and scaled by the speed (so the phase never jumps).
export const advanceMotionTime = (time: number, dtSeconds: number, speed: number): number => time + Math.max(0, Math.min(0.05, dtSeconds)) * speed;
export interface IdlePose { floatY: number; rotZ: number; rotX: number; breath: number; blink: number; shadow: number; flap: number }
// All values are absolute functions of (time, amplitude): nothing accumulates. unit = scene units per demo unit. flap is the angle of the right wing about the vertical hinge axis.
export function butterflyIdle(time: number, amplitude: number, unit: number): IdlePose {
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
export const butterflyFlapRotationY = (idle: IdlePose, side: 1 | -1): number => -side * idle.flap + 0;
// The idle pose composed with the L70 tap reaction pose, both absolute: the hop and the float add, the head lift is subtracted from the droop
// (rest tilt 0 for the butterfly) and also turns the spine, and the idle blink multiplies the tap blink.
export interface ButterflyPose { groupY: number; headRotX: number; eyeScale: number; spineLift: number }
export function composeButterflyPose(idle: IdlePose, reaction: { hop: number; headLift: number; eyeScaleY: number }, headTilt: number): ButterflyPose {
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
  // Seahorse (L51): the neck root sits at 0.47 of the full height (inside the body) and follows the body top when it sinks.
  const pivotY = model.headFamily === 'Syngnathidae'
    ? SEAHORSE_NECK_ROOT_Y * SEAHORSE_HEIGHT_PER_BODY * bodyHeight - (bodyHeight - effTop)
    : effTop - NECK_ROOT_SINK * bodyHeight;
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

  // Egg-shaped body: the renderer narrows the top and fills the bottom (params). The butterfly body is its swept spine instead.
  if (!isButterfly(model)) {
    add({
      kind: 'sphere', name: 'body', position: v3(0, bodyY, 0), scale: bodyScale, rotation: v3(0, 0, tiltZ),
      color: col(body.primary), params: { radius: 1, topTaper: EGG_TOP_TAPER, bottomFull: EGG_BOTTOM_FULL },
    });
  }

  // Head parts are relative to the neck base (headGroup.pivot). The head set (skull, snout, eyes, crest)
  // is built in a skull frame whose long axis is z, then tilted down by the family's base tilt about the
  // skull centre. The positions and rotations below already include that base tilt; the wilt droop is
  // applied on top of it by the head group.
  const shape = (Object.hasOwn(HEAD_SHAPES, model.headFamily) ? HEAD_SHAPES[model.headFamily] : undefined) ?? DEFAULT_HEAD_SHAPE;
  const seahorse = model.headFamily === 'Syngnathidae';
  const octopus = model.headFamily === 'Octopodidae' || model.headFamily === 'Cephalopoda';
  const bear = isBear(model);
  const koala = isKoala(model);
  const bt = r4(seahorse ? SEAHORSE_SKULL_TILT_RAD : octopus ? OCTOPUS_TILT_RAD : bear || koala || isOwl(model) || isRaven(model) || isButterfly(model) ? 0 : shape.tilt); // rounded so the description and part rotations agree exactly
  if (seahorse) {
    // L51 (v2.12): the seahorse head and neck are rebuilt from scratch in units of its own height.
    buildSeahorseHead(add, col, head, SEAHORSE_HEIGHT_PER_BODY * H, wilted, bt, close);
    buildSeahorseTail(add, col, head, SEAHORSE_HEIGHT_PER_BODY * H * SEAHORSE_ASSEMBLY_SCALE, bodyY, bodyScale);
    pivot[2] = SEAHORSE_NECK[0]![0] * SEAHORSE_HEIGHT_PER_BODY * H; // L52: the group origin is the neck root P0, which is now ahead of the body centre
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
    // Insecta in units of H (derived from the body width): one swept spine for body and head (the droop is one smooth forward bend of it, so the
    // head group keeps rest tilt 0), the head parts carried by that spine, and ribbon wings in flap groups.
    const bp = buildButterfly(add, col, { model, H, Hb: (2 * sx) / BUTTERFLY_BODY_WIDTH_PER_H, pivotY, bodyScale, bs, leanRad: tiltZ, droopRad: tilt, wilted, close });
    pivot[0] = r4(bp[0]);
    pivot[1] = r4(bp[1]);
    pivot[2] = r4(bp[2]);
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
        position: v3(side * bodyScale[0] * 1.05, bodyY + (0.3 - row * 0.37) * bodyScale[1], 0), scale: v3(1, 1, 0.25),
        rotation: v3(0, 0, -side * (wilted ? 2.2 : 1.2)), color: col(body.accent),
        params: { radius: r4(0.3 * model.bulk), height: r4(reach * model.bulk) },
      });
    }
  } else {
    const c = Math.max(2, l.count);
    const h = (l.type === 'long' ? 0.9 : 0.35) * model.bulk;
    const footR = 0.13 * LEG_FOOT_SCALE * model.bulk;
    const cap = footR * LEG_FOOT_SQUASH; // L45: the leg ends in a squashed sphere instead of a flat cylinder end
    for (let i = 0; i < c; i++) {
      const x = c === 1 ? 0 : (-48 + (96 * i) / (c - 1)) / 70;
      const lx = x * bodyScale[0] * 0.7;
      const lz = x < 0 ? 0.15 * bodyScale[0] : -0.15 * bodyScale[0];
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

  if (wilted) applyWiltEyes(parts, droopDeg);

  return {
    wilted,
    headGroup: { pivot, tilt: isButterfly(model) ? 0 : tilt, baseTilt: r4(bt) }, // butterfly: the droop is baked into its spine and head parts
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
