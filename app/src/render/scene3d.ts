import type { CreatureModel, HealthState } from '../types.ts';
import { tremorAmplitude } from './svg.ts';

// Pure, JSON-able description of the 3D creature. No three.js, no DOM, no clock,
// no randomness: the same model and health always give the same description.
// Units: ground plane is y = 0, +z faces the viewer, rotations are radians (XYZ).

export type Vec3 = [number, number, number];

export interface ScenePart {
  kind: 'sphere' | 'torus' | 'cylinder' | 'cone';
  name: string;
  position: Vec3;
  scale: Vec3;
  rotation: Vec3;
  color: string; // '#rrggbb'
  opacity: number;
  // Geometry and material extras: radius, tube, height, shininess, ...
  params: Record<string, number>;
}

export interface SceneDescription {
  wilted: boolean;
  // Whole-creature group transform (wilt squashes the whole creature).
  group: { scale: Vec3 };
  parts: ScenePart[];
  breatheSeconds: number;
  tremorAmplitude: number;
}

export const BREATHE_SECONDS: Record<CreatureModel['mood'], number> = { bright: 3, calm: 5, gloomy: 7, electric: 2 };

export const WILT_GROUP_SCALE_Y = 0.93;
export const WILT_HEAD_TILT = 0.18;
export const WILT_EYE_SCALE_Y = 0.35;
const WILT_GRAY_MIX = 0.45;
const WILT_BRIGHTNESS = 0.82;
const WILT_HEAD_SINK = 0.06; // fraction of head radius
export const HEAD_RADIUS_RATIO = 0.6;
export const HEAD_EMBED = 0.22; // fraction of head diameter inside the body

const POSTURE_Y = { upright: 1.1, neutral: 1.0, hunched: 0.85 } as const;
const POSTURE_X = { upright: 1, neutral: 1, hunched: 1.07 } as const;

const r4 = (x: number): number => Math.round(x * 10000) / 10000;
const v3 = (x: number, y: number, z: number): Vec3 => [r4(x), r4(y), r4(z)];

function channels(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function toHex(c: [number, number, number]): string {
  return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

// Lerp toward luma gray, then darken. Used for every colour when wilted.
function wiltColor(hex: string): string {
  const [r, g, b] = channels(hex);
  const gray = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = (c: number): number => (c + (gray - c) * WILT_GRAY_MIX) * WILT_BRIGHTNESS;
  return toHex([mix(r), mix(g), mix(b)]);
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
  const sx = model.bulk * POSTURE_X[model.posture];
  const sy = model.bulk * POSTURE_Y[model.posture];
  const tiltZ = (model.postureTiltDeg * Math.PI) / 180;
  const bodyY = sy; // unit sphere sits on the ground
  const bodyTop = 2 * sy;

  add({
    kind: 'sphere', name: 'body', position: v3(0, bodyY, 0), scale: v3(sx, sy, sx), rotation: v3(0, 0, tiltZ),
    color: col(body.primary), params: { radius: 1, shininess: 20 },
  });

  // Head: radius 0.6x body radius, bottom embedded HEAD_EMBED of its diameter into the body top.
  const hr = HEAD_RADIUS_RATIO * model.bulk;
  const headX = 0;
  const headY = bodyTop + hr - 2 * hr * HEAD_EMBED - (wilted ? WILT_HEAD_SINK * hr : 0);
  const headZ = 0;
  const tilt = wilted ? WILT_HEAD_TILT : 0;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  // Head-local offset (in units of hr) -> world, tipped forward about the head centre.
  const hp = (x: number, y: number, z: number): Vec3 =>
    v3(headX + x * hr, headY + (y * cosT - z * sinT) * hr, headZ + (y * sinT + z * cosT) * hr);

  add({
    kind: 'sphere', name: 'head', position: v3(headX, headY, headZ), scale: v3(1, 1, 1), rotation: v3(tilt, 0, 0),
    color: col(head.primary), params: { radius: r4(hr), shininess: 30 },
  });

  // Collar at the head/body junction (head bottom), horizontal ring.
  add({
    kind: 'torus', name: 'collar', position: hp(0, -0.56, 0), scale: v3(1, 1, 1), rotation: v3(Math.PI / 2 + tilt, 0, 0),
    color: col(body.accent), params: { radius: r4(hr * 0.78), tube: r4(hr * 0.14) },
  });

  // Eyes: glossy dark spheres on the head front.
  for (const side of [-1, 1]) {
    add({
      kind: 'sphere', name: side < 0 ? 'eye-left' : 'eye-right', position: hp(side * 0.38, 0.14, 0.86),
      scale: v3(1, wilted ? WILT_EYE_SCALE_Y : 1, 1), rotation: v3(tilt, 0, 0),
      color: col('#10161a'), params: { radius: r4(hr * 0.14), shininess: 120 },
    });
  }

  switch (model.headFamily) {
    case 'Syngnathidae':
      add({
        kind: 'cylinder', name: 'snout', position: hp(0, -0.25, 1.15), scale: v3(1, 1, 1),
        rotation: v3(Math.PI / 2 + 0.45 + tilt, 0, 0), // forward and downward
        color: col(head.secondary), params: { radiusTop: r4(hr * 0.14), radiusBottom: r4(hr * 0.2), height: r4(hr * 1.1) },
      });
      add({
        kind: 'cone', name: 'crest', position: hp(0, 1.0, -0.15), scale: v3(1, 1, 1), rotation: v3(-0.2 + tilt, 0, 0),
        color: col(head.accent), params: { radius: r4(hr * 0.22), height: r4(hr * 0.5) },
      });
      break;
    case 'Mammalia':
      for (const side of [-1, 1]) {
        add({
          kind: 'cone', name: side < 0 ? 'ear-left' : 'ear-right', position: hp(side * 0.7, 0.8, -0.05), scale: v3(1, 1, 1),
          rotation: v3(tilt, 0, -side * 0.35), color: col(head.secondary), params: { radius: r4(hr * 0.3), height: r4(hr * 0.6) },
        });
      }
      break;
    case 'Aves':
      add({
        kind: 'cone', name: 'beak', position: hp(0, -0.12, 1.15), scale: v3(1, 1, 1),
        rotation: v3(Math.PI / 2 + tilt, 0, 0), color: col(head.accent), params: { radius: r4(hr * 0.25), height: r4(hr * 0.6) },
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
        position: v3(side * sx * 1.05, bodyY + (0.3 - row * 0.37) * sy, 0), scale: v3(1, 1, 0.25),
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
        kind: 'cylinder', name: `leg-${i}`, position: v3(x * sx * 0.7, h / 2, x < 0 ? 0.15 * sx : -0.15 * sx), scale: v3(1, 1, 1),
        rotation: v3(0, 0, 0), color: col(body.secondary),
        params: { radiusTop: r4(0.1 * model.bulk), radiusBottom: r4(0.13 * model.bulk), height: r4(h) },
      });
    }
  }

  // Aura rings surround the whole creature; absent when none or wilted.
  const a = model.aura;
  if (!wilted && a !== null) {
    const pal = model.palettes.aura;
    const ringR = (1.5 + a.size * 1.2) * model.bulk;
    const centerY = bodyTop * 0.75;
    add({
      kind: 'torus', name: 'aura-ring', position: v3(0, centerY, 0), scale: v3(1, 1, 1), rotation: v3(Math.PI / 2, 0, 0),
      color: pal.primary, opacity: r4(0.15 + 0.3 * a.colorHeat), params: { radius: r4(ringR), tube: r4(0.05 * model.bulk) },
    });
    add({
      kind: 'torus', name: 'aura-ring-inner', position: v3(0, centerY, 0), scale: v3(1, 1, 1), rotation: v3(Math.PI / 2.4, 0, 0),
      color: pal.secondary, opacity: r4(0.1 + 0.2 * a.colorHeat), params: { radius: r4(ringR * 0.7), tube: r4(0.035 * model.bulk) },
    });
    if (a.hasHalo) {
      add({
        kind: 'torus', name: 'aura-halo', position: v3(0, centerY, 0), scale: v3(1, 1, 1), rotation: v3(Math.PI / 2, 0, 0),
        color: pal.accent, opacity: 0.6, params: { radius: r4(ringR * 1.2), tube: r4(0.03 * model.bulk) },
      });
    }
  }

  return {
    wilted,
    group: { scale: v3(1, wilted ? WILT_GROUP_SCALE_Y : 1, 1) },
    parts,
    breatheSeconds: BREATHE_SECONDS[model.mood],
    tremorAmplitude: tremorAmplitude(model, health),
  };
}
