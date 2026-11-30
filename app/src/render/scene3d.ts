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
  key: { color: string; intensity: number; position: Vec3; shadow: 'PCFSoft'; shadowRadius: number };
  fill: { color: string; intensity: number; position: Vec3 };
  rim: { color: string; intensity: number; position: Vec3 };
}

// L43: stronger frontal fill and ambient so dark creatures keep a readable face and a lit lower body.
// L45: ambient 1.25 to 1.35, key 1.9 to 1.7 and shadow radius 4 to 10 against hard shadows and a crushed lower body.
// Positions are in units of (height / 3) relative to the creature centre.
export const LIGHTING: LightingDescription = {
  ambient: { sky: '#e8f1e8', ground: '#7a8470', intensity: 1.35 },
  key: { color: '#fff0d8', intensity: 1.7, position: [-3, 5, 4], shadow: 'PCFSoft', shadowRadius: 10 },
  fill: { color: '#e4eef6', intensity: 1.6, position: [3, 1.5, 5] },
  rim: { color: '#d4e8d4', intensity: 0.9, position: [1, 3, -4] },
};

export const WILT_SATURATION_MULT = 0.3;
export const WILT_LIGHTNESS_DELTA = 0.1;
export const WILT_LIGHTNESS_FLOOR = 0.45;
export const WILT_HEAD_TILT_RAD = 0.49; // 28 degrees
export const WILT_BODY_SCALE: Vec3 = [1.06, 0.84, 1.04];
export const WILT_EYE_SCALE_Y = 0.5; // L45: half-closed round eye, not a thin slit (was 0.35)
export const WILT_WARM_HUE_SHIFT_DEG = 15;
export const BREATHE_FRESH = { periodSeconds: 2.5, amplitude: 0.02 } as const;
export const BREATHE_WILTED = { periodSeconds: 4.5, amplitude: 0.005 } as const;

export const HEAD_WIDTH_RATIO = 0.4335; // head width / body width (L40: 0.51 x 0.85, skull radius 15% smaller)
export const NECK_RADIUS_RATIO = 0.1; // of body height
export const NECK_ROOT_SINK = 0.06; // neck base sits this fraction of body height inside the body top
export const EGG_TOP_TAPER = 0.14;
export const EGG_BOTTOM_FULL = 0.06;
export const SNOUT_LENGTH_RATIO = 0.32; // of body height
export const SNOUT_ROOT_RADIUS_RATIO = 0.075;
export const SNOUT_TIP_RADIUS_RATIO = 0.045;
export const EYE_RADIUS_RATIO = 0.04; // eye diameter 0.08 of body height (L40, target image)
export const EYE_HIGHLIGHT_RADIUS_RATIO = 0.3; // of the eye radius
export const NECK_RING_COUNT = 4;
export const NECK_RING_RADIUS_MULT = 1.02; // ring radius / neck radius (L45: 1.04 to 1.02)
export const NECK_RING_HEIGHT_RATIO = 0.011; // of body height (L44: half of the L43 0.022)
export const SKULL_STRETCH = 1.35; // Syngnathidae skull length along its axis, relative to its width
export const SEAHORSE_BASE_TILT_RAD = (12 * Math.PI) / 180; // long axis points this far below horizontal
const CREST_LEAN_RAD = 0.2;

interface HeadShape {
  stretch: number; // skull length / width
  tilt: number; // downward pitch of the skull long axis
  conn: readonly [number, number]; // neck connection (y, z) in skull-local head radii
  endY: number; // neck end height above neckLen, head radii
  endZ: number; // neck end forward offset, head radii
}
const DEFAULT_HEAD_SHAPE: HeadShape = { stretch: 1, tilt: 0, conn: [-0.7, 0], endY: 0.3, endZ: 0.03 };
const HEAD_SHAPES: Record<string, HeadShape> = {
  Syngnathidae: { stretch: SKULL_STRETCH, tilt: SEAHORSE_BASE_TILT_RAD, conn: [-0.5, -1.08], endY: 1.0, endZ: 1.7 },
  Mammalia: { stretch: 1.15, tilt: 0.12, conn: [-0.7, -0.2], endY: 0.3, endZ: 0.03 },
  Aves: { stretch: 1.12, tilt: 0.14, conn: [-0.7, -0.2], endY: 0.3, endZ: 0.03 },
};
export const CREST_KNOB_RADIUS_RATIO = [0.025, 0.04, 0.032] as const; // round knobs, graded in size (of body height)
const CREST_STEM_LENGTH_RATIO = 0.03; // visible stem length (of body height)
const CREST_STEM_RADIUS_RATIO = 0.013;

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
// Same-hue darker shade of the head primary, for the neck rings and crest knobs (secondary floats off the head).
export function headShade(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, l * HEAD_SHADE_LIGHTNESS);
}
const HEAD_SHADE_LIGHTNESS = 0.7;
export const NECK_RING_LIGHTNESS = 0.92; // L44: subtle shade so the neck does not read as a bellows
export function neckRingShade(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, l * NECK_RING_LIGHTNESS);
}
const HEAD_TINT_LIGHTNESS = 1.35; // octopus suckers: same hue, lighter
export const ARM_TIP_RADIUS_RATIO = 0.25; // tip radius / root radius
export const LEG_FOOT_SQUASH = 0.5; // L45: foot sphere y scale; it rests on the ground (centre at footR x squash)
export const OCTOPUS_ARM_COUNT = 6;
export const OCTOPUS_DOME_STRETCH_Y = 1.35; // L45: the octopus head is one tall ellipsoid dome (y semi-axis / x semi-axis)
export const SUCKER_ARMS = [0, 1] as const; // front-left and front-right arms (nearest the camera)
export const SUCKERS_PER_ARM = 3;
export const SUCKER_RADIUS_RATIO = 0.17; // of head radius at the arm root (L45: large flat discs, was 0.1)
export const SUCKER_FLATNESS = 0.3; // disc thickness scale along its normal
// L45 octopus arms, in the order front-left, front-right, left-outer, right-outer, back-left, back-right.
// phi: azimuth from +z toward +x (deg); reach: horizontal reach of the arm; drop: how far it hangs (head radii);
// curl: tip pulled in (-) or out (+); swirl: extra sideways turn at the tip (deg). Each arm differs in curvature and length.
export const OCTOPUS_ARMS: readonly { phi: number; reach: number; drop: number; curl: number; swirl: number }[] = [
  { phi: -38, reach: 1.55, drop: 2.3, curl: -0.1, swirl: -12 },
  { phi: 38, reach: 1.8, drop: 2.6, curl: 0.12, swirl: 10 },
  { phi: -92, reach: 2.45, drop: 2.0, curl: 0.2, swirl: -18 },
  { phi: 92, reach: 2.15, drop: 2.8, curl: -0.08, swirl: 14 },
  { phi: -148, reach: 1.95, drop: 1.8, curl: 0.05, swirl: 8 },
  { phi: 145, reach: 1.65, drop: 2.2, curl: -0.15, swirl: -10 },
];
// Unit vector from the target toward the default camera (azimuth 37 deg, elevation 10 deg); suckers face it.
const CAM_AZ = (37 * Math.PI) / 180, CAM_EL = (10 * Math.PI) / 180;
export const SUCKER_FACING: Vec3 = [Math.cos(CAM_EL) * Math.sin(CAM_AZ), Math.sin(CAM_EL), Math.cos(CAM_EL) * Math.cos(CAM_AZ)];
export function headTint(primary: string): string {
  const [h, s, l] = rgbToHsl(primary);
  return hslToRgb(h, s, Math.min(0.85, l * HEAD_TINT_LIGHTNESS + 0.05));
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

// Wilt colour: HSL correction after the base colour. Saturation x0.30, lightness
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
function sampleCurve(pts: Vec3[], t: number): [Vec3, Vec3] {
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

// Geometry shared by the scene and the fixed framing, independent of health.
function layout(model: CreatureModel, wilted: boolean): { sx: number; sy: number; bodyHeight: number; hr: number; neckLen: number; pivotY: number } {
  const sx = model.bulk * POSTURE_X[model.posture];
  const sy = model.bulk * POSTURE_Y[model.posture];
  const bodyHeight = 2 * sy; // nominal (unwilted); head proportions use it
  const effTop = wilted ? 2 * sy * WILT_BODY_SCALE[1] : bodyHeight;
  const hr = HEAD_WIDTH_RATIO * sx; // head width = 0.51 x body width (2 sx)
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
  const bt = r4(shape.tilt); // rounded so the description and part rotations agree exactly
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
  // Seahorse: the arc leans forward so it is visible from the 37 degree camera (z grows faster than y near the end).
  const neckPts: Vec3[] = model.headFamily === 'Syngnathidae'
    ? [v3(0, 0, 0), v3(0, endY * 0.55, 0.18 * endZ), v3(0, endY * 0.92, 0.6 * endZ), v3(0, endY, endZ)]
    : [v3(0, 0, 0), v3(0, endY * 0.4, -0.1 * endZ), v3(0, endY * 0.75, 0.3 * endZ), v3(0, endY, endZ)];
  // Uniform Catmull-Rom (end points doubled): position and tangent at t in [0, 1] over the whole curve.
  const neckSample = (t: number): [Vec3, Vec3] => {
    const seg = Math.min(2, Math.floor(t * 3));
    const u = t * 3 - seg;
    const q = [neckPts[Math.max(0, seg - 1)], neckPts[seg], neckPts[seg + 1], neckPts[Math.min(3, seg + 2)]] as Vec3[];
    const f = (k: number, a: number, b: number, c: number, d: number): number =>
      k === 0
        ? 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u ** 3)
        : 0.5 * ((-a + c) + 2 * (2 * a - 5 * b + 4 * c - d) * u + 3 * (-a + 3 * b - 3 * c + d) * u * u);
    const comp = (k: number, i: number): number => f(k, q[0]![i]!, q[1]![i]!, q[2]![i]!, q[3]![i]!);
    return [v3(comp(0, 0), comp(0, 1), comp(0, 2)), [comp(1, 0), comp(1, 1), comp(1, 2)]];
  };
  add({
    kind: 'tube', name: 'neck', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(head.primary),
    params: { radius: r4(NECK_RADIUS_RATIO * H) }, group: 'head',
    points: neckPts,
  });
  // Segment rings: short flat cylinders across the neck, axis along the curve tangent, in the head secondary colour.
  for (let i = 0; i < NECK_RING_COUNT; i++) {
    const [pos, tan] = neckSample((i + 1) / (NECK_RING_COUNT + 1));
    add({
      kind: 'cylinder', name: `neck-ring-${i}`, position: pos, scale: v3(1, 1, 1), rotation: v3(Math.atan2(tan[2], tan[1]), 0, 0),
      color: col(neckRingShade(head.primary)),
      params: {
        radiusTop: r4(NECK_RADIUS_RATIO * H * NECK_RING_RADIUS_MULT), radiusBottom: r4(NECK_RADIUS_RATIO * H * NECK_RING_RADIUS_MULT),
        height: r4(NECK_RING_HEIGHT_RATIO * H),
      },
      group: 'head',
    });
  }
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
    add({
      kind: 'sphere', name: side < 0 ? 'eye-left' : 'eye-right', position: at(side * eyeX * hr, eyeY * hr, eyeZ * hr),
      scale: v3(1, wilted ? WILT_EYE_SCALE_Y : 1, 1), rotation: skullRot,
      color: col(EYE_COLOR), params: { radius: r4(EYE_RADIUS_RATIO * H) }, ...head3,
    });
    // Small glossy highlight, up, forward and outward on the eye. It is part of the eye group: the wilt lid
    // scale applies to it too, and its offset from the eye centre is scaled the same way.
    const eyeR = EYE_RADIUS_RATIO * H;
    const d = 0.8 * eyeR;
    const off = [side * 0.55, 0.6, 0.55].map((c) => (c * d) / 0.964) as [number, number, number]; // |(0.55, 0.6, 0.55)| = 0.964
    const lid = wilted ? WILT_EYE_SCALE_Y : 1;
    add({
      kind: 'sphere', name: side < 0 ? 'eye-highlight-left' : 'eye-highlight-right',
      position: at(side * eyeX * hr + off[0], eyeY * hr + off[1] * lid, eyeZ * hr + off[2]),
      scale: v3(1, lid, 1), rotation: skullRot, color: col(EYE_HIGHLIGHT_COLOR),
      params: { radius: r4(EYE_HIGHLIGHT_RADIUS_RATIO * eyeR) }, ...head3,
    });
  }

  switch (model.headFamily) {
    case 'Syngnathidae': {
      // Cheek and jaw: a pronounced ellipsoid in the same material, bulging below and beside the snout root
      // and overlapping the lower skull (declared contact), so the head reads as a face, not a ball plus a tube.
      add({
        kind: 'sphere', name: 'cheek', position: at(0, -0.55 * hr, 0.1 * hr), scale: v3(1.12, 0.9, 1.5), rotation: skullRot,
        color: col(head.primary), params: { radius: r4(0.7 * hr) }, ...head3,
      });
      // Snout continues the skull axis from the front end.
      const len = SNOUT_LENGTH_RATIO * H;
      const root = at(0, 0, (stretch - 0.06) * hr);
      const mid = along(root, len / 2);
      add({
        kind: 'cylinder', name: 'snout', position: mid, scale: v3(1, 1, 1), rotation: axisRot,
        color: col(head.primary),
        params: { radiusTop: r4(SNOUT_TIP_RADIUS_RATIO * H), radiusBottom: r4(SNOUT_ROOT_RADIUS_RATIO * H), height: r4(len) },
        ...head3,
      });
      // Dark tip disc, nearly flush with the snout end (a closed cap cannot be hollowed without extra geometry).
      const tip = along(root, len - 0.003 * H);
      add({
        kind: 'cylinder', name: 'snout-tip', position: tip, scale: v3(1, 1, 1), rotation: axisRot, color: col(EYE_COLOR),
        params: { radiusTop: r4(SNOUT_TIP_RADIUS_RATIO * H * 0.7), radiusBottom: r4(SNOUT_TIP_RADIUS_RATIO * H * 0.7), height: r4(0.008 * H) },
        ...head3,
      });
      // Three round crest knobs (short stem plus sphere) on the rear-upper skull, leaning back, stems buried in the skull.
      CREST_KNOB_RADIUS_RATIO.forEach((ratio, i) => {
        const theta = ((40 + 18 * i) * Math.PI) / 180; // from straight up toward the back
        const py = Math.cos(theta) * hr;
        const pz = -Math.sin(theta) * stretch * hr;
        const nl = Math.hypot(Math.cos(theta), Math.sin(theta) / stretch);
        const alpha = Math.atan2(Math.sin(theta) / stretch / nl, Math.cos(theta) / nl) + CREST_LEAN_RAD; // lean from +y toward -z
        const dy = Math.cos(alpha);
        const dz = -Math.sin(alpha);
        const buried = 0.012 * H;
        const stemLen = CREST_STEM_LENGTH_RATIO * H;
        const knobR = ratio * H;
        const sc = (d: number): Vec3 => at(0, py + dy * d, pz + dz * d); // point d along the lean from the surface
        add({
          kind: 'cylinder', name: `crest-stem-${i}`, position: sc((stemLen - buried) / 2), scale: v3(1, 1, 1), rotation: v3(bt - alpha, 0, 0),
          color: col(headShade(head.primary)),
          params: { radiusTop: r4(CREST_STEM_RADIUS_RATIO * H), radiusBottom: r4(CREST_STEM_RADIUS_RATIO * H), height: r4(stemLen + buried) },
          ...head3,
        });
        add({
          kind: 'sphere', name: `crest-${i}`, position: sc(stemLen + 0.6 * knobR), scale: v3(1, 1, 1), rotation: skullRot,
          color: col(headShade(head.primary)), params: { radius: r4(knobR) }, ...head3,
        });
      });
      break;
    }
    case 'Octopodidae':
    case 'Cephalopoda': {
      // Octopus head (L45): the head sphere above is the whole head, one smooth tall dome with the eyes on its
      // lower front. There is no separate mantle part, so no shape or colour border. Six arms fan out around the
      // dome base (front-left, front-right, left-outer, right-outer, back-left, back-right), hang outward and then
      // down, each with its own curvature and length, and taper to the tip. Siphon cone on the side.
      // 'Cephalopoda' is an alias: a record whose family is unknown may still arrive with class Cephalopoda.
      const armR = 0.2 * hr;
      const ybot = -domeY; // dome bottom, head radii from the dome centre
      const bodyR = (yHead: number): number => {
        // approximate body half-width at this head-frame height, so the arms drape over the body instead of through it
        const yw = pivot[1] + hc[1] + yHead * hr;
        const u = (yw - bodyY) / bodyScale[1];
        return bodyScale[0] * Math.sqrt(Math.max(0, 1 - u * u));
      };
      OCTOPUS_ARMS.forEach((spec, i) => {
        const prof: [number, number][] = [
          [0.45, ybot + 0.35],
          [0.45 + 0.55 * spec.reach, ybot - 0.15],
          [spec.reach, ybot - 0.15 - 0.45 * spec.drop],
          [spec.reach * (1 + spec.curl), ybot - 0.15 - spec.drop],
        ];
        const pts = prof.map(([r0, y0], k) => {
          const f = k / 3;
          const phi = ((spec.phi + spec.swirl * f * f) * Math.PI) / 180;
          let y = y0;
          let r = r0 * hr;
          if (k > 0) {
            r = Math.max(r, bodyR(y) + 1.2 * armR); // keep clear of the body surface
            const floor = (armR * ARM_TIP_RADIUS_RATIO * 1.2 - pivot[1] - hc[1]) / hr; // keep the tip above the ground
            y = Math.max(y, floor);
          }
          return at(Math.sin(phi) * r, y * hr, Math.cos(phi) * r);
        });
        add({
          kind: 'tube', name: `arm-${i}`, position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(head.primary),
          params: { radius: r4(armR), radiusStart: r4(armR), radiusEnd: r4(armR * ARM_TIP_RADIUS_RATIO) }, group: 'head',
          points: pts,
        });
        if ((SUCKER_ARMS as readonly number[]).includes(i)) {
          for (let k = 0; k < SUCKERS_PER_ARM; k++) {
            const t = 0.35 + 0.2 * k;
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
