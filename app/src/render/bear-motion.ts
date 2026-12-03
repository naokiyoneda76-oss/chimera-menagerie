// Idle motion of the plush brown bear: breathing, sway, blink and the ear twitch. Presentation only: pure functions of a local time, an amplitude and a
// speed. Nothing here is stored in the scene description, and no clock, timer or global state is used (the renderer owns the time).
//
// Numbers from the #85 bear (pichon/fresh-zoo-motion, 69aeb78, fresh-common/motion.js): roll 0.018 sin(0.91 t), pitch 0.009 sin(0.78 t), breath 1.6%
// sin(1.52 t) (height x0.32), blink every 4.65 s (phase 1.15) with both edges eased and a closure of 98.5%, ear twitch pulse
// max(0, sin(0.91 t + 1.4 side))^14 x sin(7.28 t + side). The standing bear's soles stay on the ground, so the #85 float (and the shadow pulse that goes
// with it) is not used: the breath scales the body about the ground.

export interface BearMotionRates {
  speed: number;
  amplitude: number;
}
// Fresh: speed 1, amplitude 1. Wilted (stale and emergency): speed 0.55, amplitude 0.35. Reduced motion: no idle at all (amplitude 0).
export const BEAR_MOTION_FRESH: BearMotionRates = { speed: 1, amplitude: 1 };
export const BEAR_MOTION_WILTED: BearMotionRates = { speed: 0.55, amplitude: 0.35 };
export function bearMotionRates(wilted: boolean, reduced: boolean): BearMotionRates {
  const r = wilted ? BEAR_MOTION_WILTED : BEAR_MOTION_FRESH;
  return { speed: r.speed, amplitude: reduced ? 0 : r.amplitude };
}

export const BEAR_FRAME_STEP_MAX = 0.05; // seconds: a stalled tab does not jump the animation
export function bearAdvance(time: number, dtSeconds: number, speed: number): number {
  return time + Math.min(BEAR_FRAME_STEP_MAX, Math.max(0, dtSeconds)) * speed;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const BEAR_BLINK_PERIOD = 4.65;
export const BEAR_BREATH_AMPLITUDE = 0.016;

export interface BearIdle {
  rollZ: number; // radians, sway about the viewing axis (about the ground)
  pitchX: number; // radians
  scaleXZ: number; // breathing, the height follows with a third of it
  scaleY: number;
  blink: number; // 0 = open, up to 0.985 = shut
}
export function bearIdle(t: number, amplitude: number): BearIdle {
  const a = amplitude;
  const breath = Math.sin(t * 1.52) * BEAR_BREATH_AMPLITUDE * a;
  const cycle = (t + 1.15) % BEAR_BLINK_PERIOD;
  return {
    rollZ: Math.sin(t * 0.91) * 0.018 * a,
    pitchX: Math.sin(t * 0.78) * 0.009 * a,
    scaleXZ: 1 + breath,
    scaleY: 1 + breath * 0.32,
    blink: Math.min(1, a) * 0.985 * smooth(0, 0.095, cycle) * (1 - smooth(0.12, 0.27, cycle)),
  };
}

// Ear twitch offset (bear units) of one ear: side = -1 (the bear's right) or +1 (left). It is the full offset of the ear's centre; the renderer weights it by
// each ear vertex's ear weight, so the root stays fixed.
export const BEAR_EAR_TWITCH = 0.045; // the #85 offsets (0.08, 0.04, 0.085 on a 0.2 ear) scaled to this ear (radius 0.106) and to u
export function bearEarTwitch(t: number, amplitude: number, side: number): [number, number, number] {
  const pulse = Math.pow(Math.max(0, Math.sin(t * 0.91 + side * 1.4)), 14) * Math.sin(t * 7.28 + side);
  const k = amplitude * pulse * BEAR_EAR_TWITCH;
  return [side * k * 0.95, k * 0.47, k];
}
