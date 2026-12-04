// Idle motion of the Fukuoka owl: breathing, sway, blink and an occasional head tilt. Presentation only: pure functions of a local time, an amplitude and a
// speed. Nothing here is stored in the scene description, and no clock, timer or global state is used (the renderer owns the time).
//
// Numbers from the #85 owl (pichon/fresh-zoo-motion, 69aeb78, fresh-common/motion.js and the owl branch of its deformation), read only:
//   float 0.032 (half-wave: 0.5 + 0.5 sin(1.28 t)), roll 0.018 sin(0.91 t), pitch 0.009 sin(0.78 t), breath 1.6% sin(1.52 t) (height x0.32),
//   contact shadow -4% with the lift, blink every 4.65 s (phase 1.15) with both edges eased and a closure of 98.5%,
//   head tilt: 0.24 rad x max(0, sin 0.82 t)^8 x sin(0.41 t + 0.5), weighted by smoothstep(1.32, 2.27, y) about (0, 1.69).
// All of them scale with the amplitude; the clock advances by min(frame step, 50 ms) x speed.

export interface OwlMotionRates {
  speed: number;
  amplitude: number;
}
// Fresh: speed 1, amplitude 1. Wilted (stale and emergency): speed 0.55, amplitude 0.35. Reduced motion: no idle at all (amplitude 0).
export const OWL_MOTION_FRESH: OwlMotionRates = { speed: 1, amplitude: 1 };
export const OWL_MOTION_WILTED: OwlMotionRates = { speed: 0.55, amplitude: 0.35 };
export function owlMotionRates(wilted: boolean, reduced: boolean): OwlMotionRates {
  const r = wilted ? OWL_MOTION_WILTED : OWL_MOTION_FRESH;
  return { speed: r.speed, amplitude: reduced ? 0 : r.amplitude };
}

export const OWL_FRAME_STEP_MAX = 0.05; // seconds: a stalled tab does not jump the animation
export function owlAdvance(time: number, dtSeconds: number, speed: number): number {
  return time + Math.min(OWL_FRAME_STEP_MAX, Math.max(0, dtSeconds)) * speed;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const OWL_BLINK_PERIOD = 4.65;
export const OWL_BREATH_AMPLITUDE = 0.016;

export interface OwlIdle {
  float: number; // world units, added to the creature's height
  rollZ: number; // radians, sway about the viewing axis
  pitchX: number; // radians
  scaleXZ: number; // breathing, the height follows with a third of it
  scaleY: number;
  shadow: number; // contact shadow scale factor
  blink: number; // 0 = open, up to 0.985 = shut
  headRoll: number; // radians at full weight (the head and the upper body tilt sideways)
}

// unit: world units per #84 unit, so the float matches the size of the creature.
export function owlIdle(t: number, amplitude: number, unit: number): OwlIdle {
  const a = amplitude;
  const lift = Math.sin(t * 1.28);
  const breath = Math.sin(t * 1.52) * OWL_BREATH_AMPLITUDE * a;
  const cycle = (t + 1.15) % OWL_BLINK_PERIOD;
  return {
    float: (0.5 + 0.5 * lift) * 0.032 * a * unit,
    rollZ: Math.sin(t * 0.91) * 0.018 * a,
    pitchX: Math.sin(t * 0.78) * 0.009 * a,
    scaleXZ: 1 + breath,
    scaleY: 1 + breath * 0.32,
    shadow: 1 - lift * 0.04 * a,
    blink: Math.min(1, a) * 0.985 * smooth(0, 0.095, cycle) * (1 - smooth(0.12, 0.27, cycle)),
    headRoll: a * 0.24 * Math.pow(Math.max(0, Math.sin(t * 0.82)), 8) * Math.sin(t * 0.41 + 0.5),
  };
}

// Pose of one rigid owl part (an eye layer, an ear tuft, the beak): the head tilt about the point (0, rcy) with the part's weight, and, for eye parts
// (bcy defined), the blink: height and depth squashed toward the eye centre line, the same rule as #85 (y mixed to the centre by the blink, z by 0.32 x).
export interface OwlPartPose {
  x: number;
  y: number;
  z: number;
  roll: number; // radians about z, to be composed with the part's own rotation
  scaleY: number; // multipliers of the part's own scale
  scaleZ: number;
}
export function owlPartPose(rest: readonly [number, number, number], p: { rw: number; rcy: number; bcy?: number }, blink: number, headRoll: number): OwlPartPose {
  let y = rest[1];
  let scaleY = 1;
  let scaleZ = 1;
  if (p.bcy !== undefined) {
    y = p.bcy + (y - p.bcy) * (1 - blink);
    scaleY = 1 - blink;
    scaleZ = 1 - 0.32 * blink;
  }
  const a = headRoll * p.rw;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const dx = rest[0];
  const dy = y - p.rcy;
  return { x: ca * dx - sa * dy, y: p.rcy + sa * dx + ca * dy, z: rest[2], roll: a, scaleY, scaleZ };
}
