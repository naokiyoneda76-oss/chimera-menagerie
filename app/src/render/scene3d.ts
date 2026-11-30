import type { CreatureModel, HealthState } from '../types.ts';
import { tremorAmplitude } from './svg.ts';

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
  breathe: { periodSeconds: number; amplitude: number };
  tremorAmplitude: number;
  // Lighting parameters (consumed by three-renderer.ts). Key is the only shadow caster (PCFSoft).
  lighting: LightingDescription;
  // Fixed framing: nominal (unwilted, ripple-free) creature height. Identical for every health.
  framing: { height: number };
}

export interface LightingDescription {
  ambient: { sky: string; ground: string; intensity: number };
  key: { color: string; intensity: number; position: Vec3; shadow: 'PCFSoft'; shadowRadius: number; shadowIntensity: number };
  fill: { color: string; intensity: number; position: Vec3 };
  rim: { color: string; intensity: number; position: Vec3 };
}

// L43: stronger frontal fill and ambient so dark creatures keep a readable face and a lit lower body.
// L45: ambient 1.25 to 1.35, key 1.9 to 1.7 and shadow radius 4 to 10 against hard shadows and a crushed lower body.
// L47: the "hat" seam on the octopus head was a lighting colour split (warm key over cool fill on a desaturated base),
// not a shape. All light colours are now near neutral, the shadow is weaker (intensity 0.55) and the key sits higher.
// Positions are in units of (height / 3) relative to the creature centre.
export const LIGHTING: LightingDescription = {
  ambient: { sky: '#e6e9e2', ground: '#2a3324', intensity: 1.0 },
  key: { color: '#ffedd2', intensity: 1.85, position: [-2.5, 6.5, 3.5], shadow: 'PCFSoft', shadowRadius: 10, shadowIntensity: 0.55 },
  fill: { color: '#e9e4d8', intensity: 1.25, position: [3, 1.5, 5] },
  rim: { color: '#d9e4d2', intensity: 0.9, position: [1, 3, -4] },
};

export const WILT_SATURATION_MULT = 0.45; // L47: 0.30 to 0.45 so the base hue survives the lighting
export const WILT_LIGHTNESS_DELTA = 0.1;
export const WILT_LIGHTNESS_FLOOR = 0.45;
export const WILT_HEAD_TILT_RAD = 0.49; // 28 degrees
export const WILT_BODY_SCALE: Vec3 = [1.06, 0.84, 1.04];
export const WILT_EYE_SCALE_Y = 0.7; // L47: back from 0.5; the sleepy look comes from the lid part, not from squashing the eye
export const WILT_LID_RADIUS_MULT = 1.15; // lid sphere radius / eye radius
export const WILT_LID_SCALE_Y = 0.4; // lid is squashed vertically
export const WILT_LID_LIFT = 0.25; // lid centre above the eye centre, in eye radii
export const WILT_LID_OUT = 0.1; // lid centre outward of the eye centre, in eye radii
export const WILT_WARM_HUE_SHIFT_DEG = 15;
export const BREATHE_FRESH = { periodSeconds: 2.5, amplitude: 0.02 } as const;
export const BREATHE_WILTED = { periodSeconds: 4.5, amplitude: 0.005 } as const;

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
export const SEAHORSE_PLATE_COUNT = 6;
export const SEAHORSE_PLATE_SPACING = 0.04; // along the neck centre line
export const SEAHORSE_PLATE_TOP_ARC = 0.285; // arc length from P0 to the highest plate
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
export const SEAHORSE_CROWN_BURY = 0.04; // support base depth below the skull surface (L52: 0.03 to 0.04, was 0.025 in the spec)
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
export const ARM_TIP_RADIUS_RATIO = 0.25; // tip radius / root radius
export const LEG_FOOT_SQUASH = 0.5; // L45: foot sphere y scale; it rests on the ground (centre at footR x squash)
export const OCTOPUS_ARM_COUNT = 6;
export const OCTOPUS_DOME_STRETCH_Y = 1.35; // L45: the octopus head is one tall ellipsoid dome (y semi-axis / x semi-axis)
export const SUCKER_ARMS = [0, 1] as const; // front-left and front-right arms (nearest the camera)
export const SUCKER_TIP_ARMS = [2, 3] as const; // L47: left-outer and right-outer arms carry suckers on the curled-up tip only
export const SUCKER_TIP_T: readonly number[] = [0.74, 0.85, 0.95]; // curve parameters of the tip suckers
export const SUCKERS_PER_ARM = 3;
export const SUCKER_RADIUS_RATIO = 0.2; // of head radius at the arm root (L47: 0.17 to 0.20)
export const SUCKER_FLATNESS = 0.3; // disc thickness scale along its normal
// L47 octopus arms, in the order front-left, front-right, left-outer, right-outer, back-left, back-right.
// phi: azimuth from +z toward +x (deg). prof: four (radius, height) control points in head radii: radius from the dome
// axis, height relative to the dome centre (dome bottom is -OCTOPUS_DOME_STRETCH_Y). swirl: extra azimuth turn at the tip (deg).
// Front pair: root already off-centre, spreading left and right over the front of the body.
// Outer pair: stand far out from the body side, hang, then the tip curls up (last point above the one before).
// Back pair: short, tips just show at the silhouette edge.
export const OCTOPUS_ARMS: readonly { phi: number; prof: readonly [number, number][]; swirl: number }[] = [
  { phi: -38, prof: [[0.75, -1.0], [1.45, -1.55], [2.0, -2.5], [2.3, -3.4]], swirl: -24 },
  { phi: 38, prof: [[0.75, -1.0], [1.5, -1.6], [2.1, -2.6], [2.4, -3.7]], swirl: 24 },
  { phi: -75, prof: [[0.6, -1.1], [2.0, -1.75], [3.1, -3.0], [3.7, -2.15]], swirl: -4 },
  { phi: 75, prof: [[0.6, -1.1], [2.0, -1.75], [3.0, -3.1], [3.6, -2.1]], swirl: 4 },
  { phi: -140, prof: [[0.55, -1.05], [1.25, -1.5], [1.7, -2.2], [1.85, -2.7]], swirl: -10 },
  { phi: 140, prof: [[0.55, -1.05], [1.2, -1.5], [1.65, -2.1], [1.8, -2.6]], swirl: 10 },
];
// Unit vector from the target toward the default camera (azimuth 37 deg, elevation 10 deg); suckers face it.
const CAM_AZ = (37 * Math.PI) / 180, CAM_EL = (10 * Math.PI) / 180;
export const SUCKER_FACING: Vec3 = [Math.cos(CAM_EL) * Math.sin(CAM_AZ), Math.sin(CAM_EL), Math.cos(CAM_EL) * Math.cos(CAM_AZ)];
export function headTint(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, Math.min(0.88, l * HEAD_TINT_LIGHTNESS + 0.08));
}
// L54: seahorse belly plates are the neck colour (head primary) with lightness +5 points, same hue and saturation.
export const SEAHORSE_PLATE_LIGHTNESS_DELTA = 0.05;
export function neckPlateTone(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, Math.min(1, l + SEAHORSE_PLATE_LIGHTNESS_DELTA));
}
const MUZZLE_KOALA_SCALE = 1.4; // Phascolarctos: muzzle radius multiplier
const BEAK_CORVUS_SCALE = 1.3; // Corvus: beak radius and length multiplier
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

// Wilt colour: HSL correction after the base colour. Saturation x0.45, lightness
// -10 points but never raised toward the 45% floor, hue kept. Warm hues (345..60 deg)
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

function uAtArc(t: { u: number[]; len: number[] }, s: number): number {
  for (let i = 1; i < t.len.length; i++) {
    if (t.len[i]! >= s) {
      const a = t.len[i - 1]!;
      const b = t.len[i]!;
      return t.u[i - 1]! + (b === a ? 0 : ((s - a) / (b - a)) * (t.u[i]! - t.u[i - 1]!));
    }
  }
  return 1;
}

function profileAt(profile: { t: number; radius: number }[], t: number): number {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (t <= b.t) return a.radius + ((b.radius - a.radius) * (t - a.t)) / (b.t - a.t || 1);
  }
  return profile[profile.length - 1]!.radius;
}

// Seahorse head and neck (L51). All lengths in the spec are fractions of H, the full height. Spec (X, Y, Z) maps to
// scene (z, y, x); the head group origin is the neck root P0, so part positions are relative to it.
function buildSeahorseHead(add: AddPart, col: (hex: string) => string, head: CreatureModel['palettes']['head'], H0: number, wilted: boolean, bt: number): void {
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

  // --- Ventral plates: flat ellipsoids on the front (belly) side of the neck only, in a subtle lighter tone of the neck colour (L54).
  const aN = 0.014; // half thickness along the neck normal
  const aH = 0.02; // half height along the neck (full height 0.04)
  const prot = 0.006; // protrusion beyond the tube surface
  for (let k = 0; k < SEAHORSE_PLATE_COUNT; k++) {
    const arc = (SEAHORSE_PLATE_TOP_ARC - SEAHORSE_PLATE_SPACING * (SEAHORSE_PLATE_COUNT - 1 - k));
    const [p, tan] = sampleCurve(neckSpec, uAtArc(neckArc, arc));
    const tl = Math.hypot(tan[0], tan[1]);
    const tX = tan[0] / tl;
    const tY = tan[1] / tl;
    const r = profileAt(neckProfile, arc / neckArc.total) / H;
    const width = 0.17 - (0.07 * k) / (SEAHORSE_PLATE_COUNT - 1); // widest low on the neck, 0.10 at the top
    const off = r - aN + prot;
    add({
      kind: 'sphere', name: `neck-plate-${k}`, position: loc(p[0] + tY * off, p[1] - tX * off, 0),
      scale: v3(width / 2 / aH, 1, aN / aH), rotation: v3(Math.atan2(tX, tY), 0, 0), color: col(neckPlateTone(head.primary)),
      params: { radius: r4(aH * H) }, ...head3,
    });
  }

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
      add({
        kind: 'sphere', name: `lid-${nm}`, position: at(WILT_LID_OUT * eyeR, 0, SEAHORSE_LID_LIFT * eyeR),
        scale: v3(0.55, WILT_LID_SCALE_Y, E.ball[0] / eyeR), rotation: rot, color: prim,
        params: { radius: r4(WILT_LID_RADIUS_MULT * eyeR * H) }, ...head3,
      });
    }
    add({
      kind: 'sphere', name: `eye-highlight-${nm}`, position: at(0.0305, E.irisForward + 0.008, (wilted ? -0.012 : 0.012) * wy),
      scale: v3(1, wy, 1), rotation: rot, color: EYE_HIGHLIGHT_COLOR, params: { radius: r4(E.highlight * H) }, ...head3,
    });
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
    half = r * Math.hypot(p.scale[1] * Math.cos(a), p.scale[2] * Math.sin(a)); // ellipsoid pitched about x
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
  const tilt = wilted ? WILT_HEAD_TILT_RAD : 0;
  // The posture tilt swings the body top about its centre; the neck base follows it.
  const pivot = v3(-Math.sin(tiltZ) * bodyY, pivotY + (Math.cos(tiltZ) - 1) * bodyY, 0);

  // Egg-shaped body: the renderer narrows the top and fills the bottom (params).
  add({
    kind: 'sphere', name: 'body', position: v3(0, bodyY, 0), scale: bodyScale, rotation: v3(0, 0, tiltZ),
    color: col(body.primary), params: { radius: 1, topTaper: EGG_TOP_TAPER, bottomFull: EGG_BOTTOM_FULL },
  });

  // Head parts are relative to the neck base (headGroup.pivot). The head set (skull, snout, eyes, crest)
  // is built in a skull frame whose long axis is z, then tilted down by the family's base tilt about the
  // skull centre. The positions and rotations below already include that base tilt; the wilt droop is
  // applied on top of it by the head group.
  const shape = (Object.hasOwn(HEAD_SHAPES, model.headFamily) ? HEAD_SHAPES[model.headFamily] : undefined) ?? DEFAULT_HEAD_SHAPE;
  const seahorse = model.headFamily === 'Syngnathidae';
  const bt = r4(seahorse ? SEAHORSE_SKULL_TILT_RAD : shape.tilt); // rounded so the description and part rotations agree exactly
  if (seahorse) {
    // L51 (v2.12): the seahorse head and neck are rebuilt from scratch in units of its own height.
    buildSeahorseHead(add, col, head, SEAHORSE_HEIGHT_PER_BODY * H, wilted, bt);
    pivot[2] = SEAHORSE_NECK[0]![0] * SEAHORSE_HEIGHT_PER_BODY * H; // L52: the group origin is the neck root P0, which is now ahead of the body centre
  } else {
    const cb = Math.cos(bt);
    const sb = Math.sin(bt);
    const stretch = shape.stretch;
    const endY = neckLen + shape.endY * hr;
    const endZ = shape.endZ * hr;
    // Skull centre: placed so the neck end (endY, endZ) coincides with the skull connection point.
    // Octopus: the whole head is one tall ellipsoid dome; its centre rises so the dome bottom stays where a round head's would be.
    const octopus = model.headFamily === 'Octopodidae' || model.headFamily === 'Cephalopoda';
    const domeY = octopus ? OCTOPUS_DOME_STRETCH_Y : 1;
    const hc: Vec3 = v3(0, endY - (shape.conn[0] * cb - shape.conn[1] * sb) * hr + (domeY - 1) * hr, endZ - (shape.conn[0] * sb + shape.conn[1] * cb) * hr);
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
      kind: 'sphere', name: 'head', position: hc, scale: v3(1, domeY, stretch), rotation: skullRot,
      color: col(head.primary), params: { radius: r4(hr) }, ...head3,
    });

    // Eyes on the skull sides, near mid height and a little above the snout-root line, ahead of the skull centre.
    // Octopus: eyes sit on the front, lower part of the dome (a face on the dome, not on a separate part).
    const eyeY = octopus ? -0.2 : 0.15;
    const eyeZ = octopus ? 0.4 : 0.25 * stretch;
    const eyeX = 0.97 * Math.sqrt(1 - (eyeY / domeY) ** 2 - (eyeZ / stretch) ** 2);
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
        add({
          kind: 'sphere', name: side < 0 ? 'lid-left' : 'lid-right',
          position: at(eyeCx + side * WILT_LID_OUT * eyeR, eyeY * hr + WILT_LID_LIFT * eyeR, eyeZ * hr),
          scale: v3(1, WILT_LID_SCALE_Y, 1), rotation: skullRot, color: col(head.primary),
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
      case 'Octopodidae':
      case 'Cephalopoda': {
        // Octopus head (L45): the head sphere above is the whole head, one smooth tall dome with the eyes on its
        // lower front. There is no separate mantle part, so no shape or colour border. Six arms fan out around the
        // dome base (front-left, front-right, left-outer, right-outer, back-left, back-right), hang outward and then
        // down, each with its own curvature and length, and taper to the tip. Siphon cone on the side.
        // 'Cephalopoda' is an alias: a record whose family is unknown may still arrive with class Cephalopoda.
        const armR = 0.2 * hr;
        const bodyRAt = (yWorld: number): number => {
          // approximate body half-width at this world height, so the arms drape over the body instead of through it
          const u = (yWorld - bodyY) / bodyScale[1];
          return bodyScale[0] * Math.sqrt(Math.max(0, 1 - u * u));
        };
        // Head-frame point to world, including the wilt droop about the neck base.
        const worldOf = (q: Vec3): Vec3 => [
          pivot[0] + q[0], pivot[1] + q[1] * Math.cos(tilt) - q[2] * Math.sin(tilt), pivot[2] + q[1] * Math.sin(tilt) + q[2] * Math.cos(tilt),
        ];
        OCTOPUS_ARMS.forEach((spec, i) => {
          const pts = spec.prof.map(([r0, y0], k) => {
            const f = k / 3;
            const phi = ((spec.phi + spec.swirl * f * f) * Math.PI) / 180;
            let y = y0;
            let r = r0 * hr;
            let q = at(Math.sin(phi) * r, y * hr, Math.cos(phi) * r);
            if (k > 0) {
              // Keep clear of the body surface and above the ground in world space (also when the head droops).
              const radiusHere = armR * (1 + (ARM_TIP_RADIUS_RATIO - 1) * f);
              for (let it = 0; it < 12; it++) {
                const wq = worldOf(q);
                const need = bodyRAt(wq[1]) + 1.2 * armR;
                const w = Math.hypot(wq[0], wq[2]);
                const lift = radiusHere * 1.15 - wq[1];
                if (w >= need - 1e-6 && lift <= 1e-6) break;
                if (w < need) r += need - w;
                if (lift > 0) y += lift / hr;
                q = at(Math.sin(phi) * r, y * hr, Math.cos(phi) * r);
              }
            }
            return q;
          });
          add({
            kind: 'tube', name: `arm-${i}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(head.primary),
            params: { radius: r4(armR), radiusStart: r4(armR), radiusEnd: r4(armR * ARM_TIP_RADIUS_RATIO) }, group: 'head',
            points: pts,
          });
          const front = (SUCKER_ARMS as readonly number[]).includes(i);
          if (front || (SUCKER_TIP_ARMS as readonly number[]).includes(i)) {
            for (let k = 0; k < SUCKERS_PER_ARM; k++) {
              const t = front ? 0.35 + 0.2 * k : (SUCKER_TIP_T[k] as number);
              const [c, tan] = sampleCurve(pts, t);
              const rAt = armR * (1 + (ARM_TIP_RADIUS_RATIO - 1) * t);
              // Outward normal: toward the default camera (azimuth 37, elevation 10), made perpendicular to the tangent.
              const n0: Vec3 = SUCKER_FACING;
              const dot = n0[0] * tan[0] + n0[1] * tan[1] + n0[2] * tan[2];
              const tl = Math.hypot(...tan) || 1;
              const n: Vec3 = [n0[0] - (dot * tan[0]) / (tl * tl), n0[1] - (dot * tan[1]) / (tl * tl), n0[2] - (dot * tan[2]) / (tl * tl)];
              const nl = Math.hypot(...n) || 1;
              const nx = n[0] / nl, ny = n[1] / nl, nz = n[2] / nl;
              // Flat disc: its local z axis (the thin one) follows the outward normal. Euler XYZ: z maps to (sin y, -sin x cos y, cos x cos y).
              add({
                kind: 'sphere', name: `sucker-${i}-${k}`, position: v3(c[0] + nx * rAt * 0.9, c[1] + ny * rAt * 0.9, c[2] + nz * rAt * 0.9),
                scale: v3(1, 1, SUCKER_FLATNESS), rotation: v3(Math.atan2(-ny, nz), Math.asin(Math.max(-1, Math.min(1, nx))), 0),
                color: col(headTint(head.primary)), params: { radius: r4(SUCKER_RADIUS_RATIO * hr * (1 - 0.25 * t)) }, ...head3,
              });
            }
          }
        });
        // Siphon: small cone on the right side of the mantle, pointing back and outward.
        add({
          kind: 'cone', name: 'siphon', position: at(0.95 * hr, 0.1 * hr, -0.35 * hr), scale: v3(1, 1, 1),
          rotation: v3(bt, 0, -Math.PI / 2 + 0.3), color: col(head.primary), params: { radius: r4(0.14 * hr), height: r4(0.4 * hr) }, ...head3,
        });
        break;
      }
      case 'Insecta': {
        // Two thin antennae: arcs from the top of the head up and forward, each ending in a small club sphere (head shade).
        const antR = 0.06 * hr;
        for (const side of [-1, 1]) {
          const tipPt = at(side * 0.85 * hr, 1.75 * hr, 2.1 * hr);
          add({
            kind: 'tube', name: side < 0 ? 'antenna-left' : 'antenna-right', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0),
            color: col(headShade(head.primary)), params: { radius: r4(antR) }, group: 'head',
            points: [
              at(side * 0.25 * hr, 0.85 * hr, 0.25 * hr),
              at(side * 0.45 * hr, 1.5 * hr, 0.55 * hr),
              at(side * 0.7 * hr, 1.95 * hr, 1.3 * hr),
              tipPt,
            ],
          });
          add({
            kind: 'sphere', name: side < 0 ? 'antenna-club-left' : 'antenna-club-right', position: tipPt, scale: v3(1, 1, 1), rotation: skullRot,
            color: col(headShade(head.primary)), params: { radius: r4(0.14 * hr) }, ...head3,
          });
        }
        break;
      }
      case 'Mammalia': {
        // Koala (Phascolarctos): a big dark nose is the signature, so the muzzle is 1.4x and a dark head shade.
        const koala = model.genus === 'Phascolarctos';
        add({
          kind: 'sphere', name: 'muzzle', position: at(0, -0.2 * hr, (stretch - 0.2) * hr), scale: v3(1, 0.8, 1.2), rotation: skullRot,
          color: col(koala ? headShade(head.primary) : head.secondary), params: { radius: r4((koala ? MUZZLE_KOALA_SCALE : 1) * 0.4 * hr) }, ...head3,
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
        // Beak along the tilted skull axis. Corvus: 1.3x thicker and longer, base kept at the root.
        const k = model.genus === 'Corvus' ? BEAK_CORVUS_SCALE : 1;
        const root = at(0, -0.05 * hr, (stretch - 0.1) * hr);
        add({
          kind: 'cone', name: 'beak', position: along(root, 0.3 * k * hr), scale: v3(1, 1, 1),
          rotation: axisRot, color: col(head.accent), params: { radius: r4(hr * 0.25 * k), height: r4(hr * 0.6 * k) }, ...head3,
        });
        // Bubo (eagle-owl): a pair of flat ear tufts on the upper skull, in the head shade.
        if (model.genus === 'Bubo') {
          for (const side of [-1, 1]) {
            add({
              kind: 'cone', name: side < 0 ? 'ear-tuft-left' : 'ear-tuft-right', position: at(side * 0.55 * hr, 0.92 * hr, 0.0 * hr), scale: v3(1, 1, 0.45),
              rotation: v3(bt, 0, -side * 0.25), color: col(headShade(head.primary)), params: { radius: r4(hr * 0.22), height: r4(hr * 0.55) }, ...head3,
            });
          }
        }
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
    const footR = 0.13 * model.bulk;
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

  return {
    wilted,
    headGroup: { pivot, tilt, baseTilt: r4(bt) },
    wilt: wilted
      ? {
          saturationMult: WILT_SATURATION_MULT, lightnessDelta: WILT_LIGHTNESS_DELTA, lightnessFloor: WILT_LIGHTNESS_FLOOR,
          headTilt: WILT_HEAD_TILT_RAD, bodyScale: v3(...WILT_BODY_SCALE),
        }
      : null,
    parts,
    breathe: wilted ? { ...BREATHE_WILTED } : { ...BREATHE_FRESH },
    tremorAmplitude: tremorAmplitude(model, health),
    lighting: LIGHTING,
    framing: { height: r4(nominalTop) },
  };
}
