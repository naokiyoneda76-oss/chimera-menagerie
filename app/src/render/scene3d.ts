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
  // tilt is a rotation about the x axis (positive = forward, toward the viewer).
  headGroup: { pivot: Vec3; tilt: number };
  // null when fresh.
  wilt: WiltDescription | null;
  parts: ScenePart[];
  breathe: { periodSeconds: number; amplitude: number };
  tremorAmplitude: number;
  // Fixed framing: nominal (unwilted, ripple-free) creature height. Identical for every health.
  framing: { height: number };
}

export const WILT_SATURATION_MULT = 0.3;
export const WILT_LIGHTNESS_DELTA = 0.1;
export const WILT_LIGHTNESS_FLOOR = 0.45;
export const WILT_HEAD_TILT_RAD = 0.49; // 28 degrees
export const WILT_BODY_SCALE: Vec3 = [1.06, 0.84, 1.04];
export const WILT_EYE_SCALE_Y = 0.35;
export const WILT_WARM_HUE_SHIFT_DEG = 15;
export const BREATHE_FRESH = { periodSeconds: 2.5, amplitude: 0.02 } as const;
export const BREATHE_WILTED = { periodSeconds: 4.5, amplitude: 0.005 } as const;

export const HEAD_WIDTH_RATIO = 0.51; // head width / body width
export const NECK_RADIUS_RATIO = 0.11; // of body height
export const NECK_ROOT_SINK = 0.06; // neck base sits this fraction of body height inside the body top
export const EGG_TOP_TAPER = 0.14;
export const EGG_BOTTOM_FULL = 0.06;
export const SNOUT_LENGTH_RATIO = 0.27; // of body height
export const SNOUT_ROOT_RADIUS_RATIO = 0.09;
export const SNOUT_TIP_RADIUS_RATIO = 0.055;
export const SNOUT_PITCH_RAD = (17.5 * Math.PI) / 180; // below horizontal
export const CREST_HEIGHT_RATIO = [0.05, 0.08, 0.06] as const;

// Ripple count by earthquake strength (aura.size, 0.3 to 1): below 0.35 none, then 1, 2, 3.
export const RIPPLE_BANDS: readonly number[] = [0.35, 0.5, 0.75];
const WILT_HUE_FADE_DEG = 15;
// The fixed stage shows height / STAGE_FILL / 2 on each side of the creature (see three-renderer.ts).
// Ripples are scaled down so the outermost ring stays within RIPPLE_STAGE_FRACTION of that.
export const STAGE_FILL = 0.78;
export const RIPPLE_STAGE_FRACTION = 0.9;
const RIPPLE_COLD = '#8a7a3a';
const RIPPLE_HOT = '#d4aa4a';

const POSTURE_Y = { upright: 1.1, neutral: 1.0, hunched: 0.85 } as const;
const POSTURE_X = { upright: 1, neutral: 1, hunched: 1.07 } as const;
const EYE_COLOR = '#10161a';

const r4 = (x: number): number => Math.round(x * 10000) / 10000;
const v3 = (x: number, y: number, z: number): Vec3 => [r4(x), r4(y), r4(z)];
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

function rippleCount(size: number): number {
  return RIPPLE_BANDS.filter((edge) => size >= edge).length;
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

export function buildScene(model: CreatureModel, health: HealthState): SceneDescription {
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

  // Head parts are relative to the neck base (headGroup.pivot).
  const hc: Vec3 = v3(0, neckLen + hr, 0); // head centre
  const onHead = (x: number, y: number, z: number): Vec3 => v3(hc[0] + x * hr, hc[1] + y * hr, hc[2] + z * hr);
  const head3 = { group: 'head' as const };

  add({
    kind: 'tube', name: 'neck', position: v3(0, 0, 0), scale: v3(1, 1, 1), rotation: v3(0, 0, 0), color: col(body.secondary),
    params: { radius: r4(NECK_RADIUS_RATIO * H) }, group: 'head',
    points: [v3(0, 0, 0), v3(0, neckLen * 0.4, 0.05 * hr), v3(0, neckLen * 0.8, 0.07 * hr), v3(0, neckLen + 0.3 * hr, 0.03 * hr)],
  });
  add({
    kind: 'sphere', name: 'head', position: hc, scale: v3(1, 1, 1), rotation: v3(0, 0, 0),
    color: col(head.primary), params: { radius: r4(hr) }, ...head3,
  });

  // Eyes on the head sides. Wilt flattens the eye itself (eyelid closed 65%).
  for (const side of [-1, 1]) {
    add({
      kind: 'sphere', name: side < 0 ? 'eye-left' : 'eye-right', position: onHead(side * 0.84, 0.14, 0.48),
      scale: v3(1, wilted ? WILT_EYE_SCALE_Y : 1, 1), rotation: v3(0, 0, 0),
      color: col(EYE_COLOR), params: { radius: r4(hr * 0.17) }, ...head3,
    });
  }

  switch (model.headFamily) {
    case 'Syngnathidae': {
      const len = SNOUT_LENGTH_RATIO * H;
      const dir = [0, -Math.sin(SNOUT_PITCH_RAD), Math.cos(SNOUT_PITCH_RAD)] as const;
      const root = onHead(0, -0.1, 0.9);
      add({
        kind: 'cylinder', name: 'snout',
        position: v3(root[0], root[1] + (dir[1] * len) / 2, root[2] + (dir[2] * len) / 2), scale: v3(1, 1, 1),
        rotation: v3(Math.PI / 2 + SNOUT_PITCH_RAD, 0, 0), // forward, pitched down
        color: col(head.secondary),
        params: { radiusTop: r4(SNOUT_TIP_RADIUS_RATIO * H), radiusBottom: r4(SNOUT_ROOT_RADIUS_RATIO * H), height: r4(len) },
        ...head3,
      });
      add({
        kind: 'cylinder', name: 'snout-tip',
        position: v3(root[0], root[1] + dir[1] * (len + 0.004 * H), root[2] + dir[2] * (len + 0.004 * H)), scale: v3(1, 1, 1),
        rotation: v3(Math.PI / 2 + SNOUT_PITCH_RAD, 0, 0), color: col(EYE_COLOR),
        params: { radiusTop: r4(SNOUT_TIP_RADIUS_RATIO * H * 0.7), radiusBottom: r4(SNOUT_TIP_RADIUS_RATIO * H * 0.7), height: r4(0.008 * H) },
        ...head3,
      });
      // Three crest cones toward the back of the head, along its top.
      CREST_HEIGHT_RATIO.forEach((ratio, i) => {
        const nz = -(0.15 + 0.3 * i); // surface normal z (unit head)
        const ny = Math.sqrt(1 - nz * nz);
        const h = ratio * H;
        add({
          kind: 'cone', name: `crest-${i}`,
          position: v3(hc[0], hc[1] + ny * (hr * 0.96) + (ny * h) / 2, hc[2] + nz * (hr * 0.96) + (nz * h) / 2), scale: v3(1, 1, 1),
          rotation: v3(Math.asin(nz), 0, 0), color: col(head.accent), params: { radius: r4(0.03 * H), height: r4(h) }, ...head3,
        });
      });
      break;
    }
    case 'Mammalia':
      for (const side of [-1, 1]) {
        add({
          kind: 'cone', name: side < 0 ? 'ear-left' : 'ear-right', position: onHead(side * 0.62, 0.86, -0.05), scale: v3(1, 1, 1),
          rotation: v3(0, 0, -side * 0.35), color: col(head.secondary), params: { radius: r4(hr * 0.3), height: r4(hr * 0.6) }, ...head3,
        });
      }
      break;
    case 'Aves':
      add({
        kind: 'cone', name: 'beak', position: onHead(0, -0.08, 1.1), scale: v3(1, 1, 1),
        rotation: v3(Math.PI / 2, 0, 0), color: col(head.accent), params: { radius: r4(hr * 0.25), height: r4(hr * 0.6) }, ...head3,
      });
      break;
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
    for (let i = 0; i < c; i++) {
      const x = c === 1 ? 0 : (-48 + (96 * i) / (c - 1)) / 70;
      add({
        kind: 'cylinder', name: `leg-${i}`, position: v3(x * bodyScale[0] * 0.7, h / 2, x < 0 ? 0.15 * bodyScale[0] : -0.15 * bodyScale[0]), scale: v3(1, 1, 1),
        rotation: v3(0, 0, 0), color: col(body.secondary),
        params: { radiusTop: r4(0.1 * model.bulk), radiusBottom: r4(0.13 * model.bulk), height: r4(h) },
      });
    }
  }

  // Earthquake: flat ripples on the ground, none without aura or when wilted. No rings around the body.
  const a = model.aura;
  if (!wilted && a !== null) {
    const count = rippleCount(a.size);
    const color = mixHex(RIPPLE_COLD, RIPPLE_HOT, clamp01(a.colorHeat));
    const rawOuter = (i: number): number => (1.25 + 0.9 * a.size) * (1 + 0.42 * i) * model.bulk;
    const nom = layout(model, false);
    const maxOuter = (RIPPLE_STAGE_FRACTION * (nom.pivotY + nom.neckLen + 2 * nom.hr)) / STAGE_FILL / 2;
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

  const nominal = layout(model, false);
  return {
    wilted,
    headGroup: { pivot, tilt },
    wilt: wilted
      ? {
          saturationMult: WILT_SATURATION_MULT, lightnessDelta: WILT_LIGHTNESS_DELTA, lightnessFloor: WILT_LIGHTNESS_FLOOR,
          headTilt: WILT_HEAD_TILT_RAD, bodyScale: v3(...WILT_BODY_SCALE),
        }
      : null,
    parts,
    breathe: wilted ? { ...BREATHE_WILTED } : { ...BREATHE_FRESH },
    tremorAmplitude: tremorAmplitude(model, health),
    framing: { height: r4(nominal.pivotY + nominal.neckLen + 2 * nominal.hr) },
  };
}
