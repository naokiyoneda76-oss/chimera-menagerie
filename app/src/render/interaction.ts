// L70 (design v2.31): presentation-layer interaction, orbit camera and tap reaction.
// Pure functions and constants only (no 'three', no DOM), so node tests can cover them.
// None of this is part of the scene description: buildScene() never sees the camera angles or the reaction,
// so the same input still gives the same description, and neither touches the model or the health state.

const DEG = Math.PI / 180;

// --- Orbit camera -----------------------------------------------------------------------------------------------
export const ORBIT_SENSITIVITY = 0.005; // radians per pixel of pointer movement
export const ORBIT_POLAR_MIN = 20 * DEG; // polar angle is measured from the vertical (+Y); 20 degrees = looking steeply down
export const ORBIT_POLAR_MAX = 75 * DEG; // 75 degrees = 15 degrees above the horizon, so the ground is never seen from below
export const ORBIT_DEFAULT_AZIMUTH = 37 * DEG; // unchanged from before L70
export const ORBIT_DEFAULT_POLAR = 75 * DEG; // before L70: 80 degrees (10 degrees elevation), which is outside the clamp; now the nearest allowed value

export interface OrbitState {
  azimuth: number; // radians, free (not clamped, not wrapped)
  polar: number; // radians, clamped to [ORBIT_POLAR_MIN, ORBIT_POLAR_MAX]
}

export const initialOrbit = (): OrbitState => ({ azimuth: ORBIT_DEFAULT_AZIMUTH, polar: ORBIT_DEFAULT_POLAR });

export function clampPolar(polar: number): number {
  return Math.min(ORBIT_POLAR_MAX, Math.max(ORBIT_POLAR_MIN, polar));
}

// Dragging right turns the creature to the right (the camera moves left), dragging down tips the view toward the top of the creature.
export function applyDrag(state: OrbitState, dxPx: number, dyPx: number): OrbitState {
  return { azimuth: state.azimuth - dxPx * ORBIT_SENSITIVITY, polar: clampPolar(state.polar - dyPx * ORBIT_SENSITIVITY) };
}

// Camera offset from the look-at target.
export function orbitOffset(state: OrbitState, distance: number): [number, number, number] {
  return [
    distance * Math.sin(state.polar) * Math.sin(state.azimuth),
    distance * Math.cos(state.polar),
    distance * Math.sin(state.polar) * Math.cos(state.azimuth),
  ];
}

// --- Tap detection ----------------------------------------------------------------------------------------------
export const TAP_MAX_MOVE_PX = 8; // exclusive
export const TAP_MAX_MS = 350; // exclusive

export interface PointerSample {
  x: number;
  y: number;
  t: number; // milliseconds (event.timeStamp)
}

// Judged at pointerup: moved less than 8 px (straight-line distance from pointerdown) and shorter than 350 ms.
export function isTap(down: PointerSample, up: PointerSample): boolean {
  return Math.hypot(up.x - down.x, up.y - down.y) < TAP_MAX_MOVE_PX && up.t - down.t < TAP_MAX_MS;
}

// --- Tap reaction -----------------------------------------------------------------------------------------------
export const REACTION_MS = 700;
export const REACTION_HOP_H = { fresh: 0.06, wilted: 0.02 } as const; // hop height, fraction of the creature height H
export const REACTION_HEAD_LIFT_DEG = { fresh: 6, wilted: 2 } as const; // head raised (rotation about the neck base, against the droop)
export const REACTION_RIPPLE_W = { fresh: 1.2, wilted: 0.7 } as const; // maximum ripple radius, fraction of the creature width W
export const REACTION_RIPPLE_OPACITY = 0.55;
const BLINK_START = 0.2;
const BLINK_END = 0.45;
export const BLINK_MIN_SCALE = 0.1; // eye height factor when fully shut

export interface ReactionSizes {
  height: number; // H, the creature's nominal height (framing.height)
  width: number; // W, the body width
}

export interface ReactionPose {
  hop: number; // world units, added to the creature's height
  headLift: number; // radians, subtracted from the head group's x rotation
  eyeScaleY: number; // 1 = open
  rippleRadius: number; // world units
  rippleOpacity: number;
}

export const REST_POSE: ReactionPose = { hop: 0, headLift: 0, eyeScaleY: 1, rippleRadius: 0, rippleOpacity: 0 };

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

// The pose is an absolute function of progress u (0 to 1), never an increment: nothing accumulates, whatever the frame rate.
export function reactionPose(u: number, wilted: boolean, sizes: ReactionSizes): ReactionPose {
  const k = wilted ? 'wilted' : 'fresh';
  const p = clamp01(u);
  if (p <= 0 || p >= 1) return REST_POSE;
  const bump = Math.sin(Math.PI * p);
  const shut = 1 - Math.abs((p - (BLINK_START + BLINK_END) / 2) / ((BLINK_END - BLINK_START) / 2));
  return {
    hop: REACTION_HOP_H[k] * sizes.height * bump,
    headLift: REACTION_HEAD_LIFT_DEG[k] * DEG * bump,
    eyeScaleY: 1 - (1 - BLINK_MIN_SCALE) * clamp01(shut),
    rippleRadius: REACTION_RIPPLE_W[k] * sizes.width * (1 - (1 - p) * (1 - p)),
    rippleOpacity: REACTION_RIPPLE_OPACITY * (1 - p),
  };
}

// One reaction at a time. A tap while one is playing is ignored (it neither restarts nor stacks).
export class TapReaction {
  private startedAt: number | null = null;

  get active(): boolean {
    return this.startedAt !== null;
  }

  start(now: number): boolean {
    if (this.startedAt !== null) return false;
    this.startedAt = now;
    return true;
  }

  progress(now: number): number {
    if (this.startedAt === null) return 0;
    const u = (now - this.startedAt) / REACTION_MS;
    if (u >= 1) this.startedAt = null;
    return u >= 1 ? 1 : Math.max(0, u);
  }

  pose(now: number, wilted: boolean, sizes: ReactionSizes): ReactionPose {
    if (this.startedAt === null) return REST_POSE;
    return reactionPose(this.progress(now), wilted, sizes);
  }
}
