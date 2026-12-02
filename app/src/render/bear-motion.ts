// Idle motion of the brown bear: breathing, sway, blink and the ear twitch. Presentation only: pure functions of a local time, an amplitude and a
// speed. Nothing here is stored in the scene description, and no clock, timer or global state is used (the renderer owns the time).
//
// Numbers from the #85 bear (pichon/fresh-zoo-motion, 69aeb78, fresh-common/motion.js and the bear branch of its deformation), read only:
//   float 0.032 (half-wave: 0.5 + 0.5 sin(1.28 t)), roll 0.018 sin(0.91 t), pitch 0.009 sin(0.78 t), breath 1.6% sin(1.52 t) (height x0.32),
//   contact shadow -4% with the lift, blink every 4.65 s (phase 1.15) with both edges eased and a closure of 98.5%,
//   ear twitch: pulse max(0, sin(0.91 t + 1.4 side))^14 x sin(7.28 t + side), displacement (side 0.08, 0.04, 0.085) x weight x pulse.
// Structure stage (the bear is a grounded quadruped): the float and its shadow pulse are off (BEAR_FLOAT = 0), so the four soles stay on the ground;
// the ear twitch moves only the ear parts, scaled to the ear size (the #85 offsets were 0.4 / 0.2 / 0.42 of its 0.2-unit ear radius).
// All of them scale with the amplitude; the clock advances by min(frame step, 50 ms) x speed.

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
export const BEAR_FLOAT = 0; // share of the #85 float (0.032 units) and of its contact shadow pulse that is used

export interface BearIdle {
  float: number; // world units, added to the creature's height
  rollZ: number; // radians, sway about the viewing axis
  pitchX: number; // radians
  scaleXZ: number; // breathing, the height follows with a third of it
  scaleY: number;
  shadow: number; // contact shadow scale factor
  blink: number; // 0 = open, up to 0.985 = shut
}

// unit: world units per #84 unit, so the float matches the size of the creature.
export function bearIdle(t: number, amplitude: number, unit: number): BearIdle {
  const a = amplitude;
  const lift = Math.sin(t * 1.28);
  const breath = Math.sin(t * 1.52) * BEAR_BREATH_AMPLITUDE * a;
  const cycle = (t + 1.15) % BEAR_BLINK_PERIOD;
  return {
    float: (0.5 + 0.5 * lift) * 0.032 * BEAR_FLOAT * a * unit,
    rollZ: Math.sin(t * 0.91) * 0.018 * a,
    pitchX: Math.sin(t * 0.78) * 0.009 * a,
    scaleXZ: 1 + breath,
    scaleY: 1 + breath * 0.32,
    shadow: 1 - lift * 0.04 * BEAR_FLOAT * a,
    blink: Math.min(1, a) * 0.985 * smooth(0, 0.095, cycle) * (1 - smooth(0.12, 0.27, cycle)),
  };
}

// Ear twitch offset (world units) of the ear parts of `side` (-1 left, +1 right); size = the ear radius in world units.
export function bearEarTwitch(t: number, amplitude: number, side: number, size: number): [number, number, number] {
  const pulse = Math.pow(Math.max(0, Math.sin(t * 0.91 + side * 1.4)), 14) * Math.sin(t * 7.28 + side);
  const k = amplitude * pulse * size;
  return [side * k * 0.4, k * 0.2, k * 0.42];
}

// Pose of one rigid eye part: the blink squashes height and depth toward the eye centre (the #85 rule: y mixed to the centre by the blink, z by 0.32 x).
// rest: part position (head frame, world units); c: the eye centre (same frame).
export interface BearPartPose {
  y: number;
  z: number;
  scaleY: number; // multipliers of the part's own scale
  scaleZ: number;
}
export function bearBlinkPose(rest: readonly [number, number, number], c: { cy: number; cz: number }, blink: number): BearPartPose {
  return { y: c.cy + (rest[1] - c.cy) * (1 - blink), z: c.cz + (rest[2] - c.cz) * (1 - 0.32 * blink), scaleY: 1 - blink, scaleZ: 1 - 0.32 * blink };
}
