// Koala idle motion: breathing, sway, blink and ear twitch. Pure functions and constants only (no 'three', no DOM).
//
// The numbers come from the motion demo of PR #85 (branch pichon/fresh-zoo-motion at 69aeb78, fresh-common/motion.js, koala kind).
// Like the L70 interaction module this is presentation state outside the scene description: buildScene() never sees the clock, the speed
// or the amplitude, so the same model and health still give the same description.
import type { HealthState } from '../types.ts';

// Speed scales elapsed animation time, amplitude scales every travel and rotation. Fresh is the demo default, wilted is its "wilted" setting.
export const KOALA_IDLE = {
  fresh: { speed: 1, amplitude: 1 },
  wilted: { speed: 0.55, amplitude: 0.35 },
} as const;

export interface IdleSettings {
  speed: number;
  amplitude: number;
}

export const koalaIdleSettings = (health: HealthState): IdleSettings => (health === 'fresh' ? KOALA_IDLE.fresh : KOALA_IDLE.wilted);

const smooth = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

// Animation time. Advances by the frame time (at most 50 ms, so a hidden tab does not jump) times the speed, so changing the speed
// never restarts the phase.
export class IdleClock {
  time = 0;
  private last: number | null = null;

  advance(nowMs: number, speed: number): number {
    if (this.last !== null) this.time += Math.min(0.05, Math.max(0, (nowMs - this.last) / 1000)) * speed;
    this.last = nowMs;
    return this.time;
  }
}

export interface IdlePose {
  bobY: number; // world units, added to the creature's height
  rotX: number;
  rotZ: number;
  scale: [number, number, number];
  shadowScale: number; // contact shadow factor
  blink: number; // 0 = open, up to 0.985 = shut (scaled by the amplitude, at most 1)
}

// `unit` = world length of one #84 unit (the body's matched scale), so the bob keeps its proportion to the creature.
export function idlePose(t: number, amplitude: number, unit: number): IdlePose {
  const a = amplitude;
  const lift = Math.sin(t * 1.28);
  const breath = Math.sin(t * 1.52) * 0.016 * a;
  const cycle = (t + 1.15) % 4.65;
  return {
    bobY: (0.5 + 0.5 * lift) * 0.032 * a * unit,
    rotX: Math.sin(t * 0.78) * 0.009 * a,
    rotZ: Math.sin(t * 0.91) * 0.018 * a,
    scale: [1 + breath, 1 + breath * 0.32, 1 + breath],
    shadowScale: 1 - lift * 0.04 * a,
    blink: Math.min(1, a) * 0.985 * smooth(0, 0.095, cycle) * (1 - smooth(0.12, 0.27, cycle)),
  };
}

// Share of the ear that moves, from a point of the ear in #84 coordinates (x lateral, y up, z forward).
export function earWeight(x: number, y: number, z: number): number {
  return smooth(0.65, 1.12, Math.abs(x)) * smooth(1.93, 2.39, y) * (1 - smooth(0.21, 0.42, z));
}

// Ear offset in world units. side = -1 (left) or 1 (right); weight from earWeight.
export function earTwitch(t: number, amplitude: number, side: number, weight: number, unit: number): [number, number, number] {
  const pulse = Math.pow(Math.max(0, Math.sin(t * 0.91 + side * 1.4)), 14) * Math.sin(t * 7.28 + side);
  const k = amplitude * weight * pulse * unit;
  return [side * k * 0.08, k * 0.04, k * 0.085];
}

// Eye height factor: the tap blink (1 = open, 0.1 = shut) times the idle blink.
export const eyeOpenness = (tapScaleY: number, idleBlink: number): number => tapScaleY * (1 - idleBlink);

// A blink closes the lids toward the eyeball centre: layers squash about their own centre and also move toward the eye's centre line,
// so the highlight does not float above a shut eye.
export const blinkedY = (restY: number, eyeCenterY: number, openness: number): number => eyeCenterY + (restY - eyeCenterY) * openness;

// The head group's x rotation: the wilt droop minus the tap head lift. The body bend uses the same angle.
export const headAngle = (droop: number, headLift: number): number => droop - headLift;
