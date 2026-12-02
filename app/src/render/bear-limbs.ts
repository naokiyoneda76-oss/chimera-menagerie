// Brown bear legs (structure stage): four load-bearing limbs, each a swept elliptical tube that starts buried in the torso and a lofted
// plantigrade paw whose flat sole rests on the ground (y = 0). Pure functions only (no three.js, no DOM, no clock, no randomness).
// Lengths are in bear units (u = withers height = 1), in the raw body frame of bear-body.ts: x across (+x = the bear's left), y up,
// z along the body from the rump (z = 0) to the nose. The legs are part of the one bear surface (bear-body.ts assembles them).

export type LegV3 = [number, number, number];

// Control rows of one leg on the +x side: x, y, z, half width (across), half depth (front to back). The last row is the paw footprint on the
// ground (its x, z are the sole centre, its half width / half depth the sole size); the -x leg mirrors x.
// Fore limb: a near-vertical column under the shoulder, elbow tucked a little back at the brisket, forearm tapering to the wrist, and a broad
// paw that reaches forward of the wrist (sole 0.17 x 0.26).
export const BEAR_FORE_LEG: readonly (readonly [number, number, number, number, number])[] = [
  [0.14, 0.62, 1.03, 0.085, 0.1], // root, deep inside the shoulder mass (the torso is 0.29 wide there)
  [0.15, 0.46, 1.04, 0.095, 0.11], // upper arm, inside
  [0.155, 0.36, 1.05, 0.105, 0.12], // elbow at the brisket: the limb leaves the chest here, well behind its front
  [0.155, 0.25, 1.07, 0.085, 0.095], // forearm
  [0.152, 0.14, 1.095, 0.065, 0.07], // wrist: the thinnest point
  [0.152, 0, 1.15, 0.092, 0.14], // paw sole
];
// Hind limb: the ham inside the rump (nothing of it shows past the flank or the back), the leg leaving the belly under line, the shin sloping back
// to the hock, and a long plantigrade foot (sole 0.18 x 0.33) with the heel under the hock.
export const BEAR_HIND_LEG: readonly (readonly [number, number, number, number, number])[] = [
  [0.12, 0.62, 0.32, 0.09, 0.13], // hip, inside the rump
  [0.14, 0.5, 0.36, 0.105, 0.14], // ham, inside
  [0.148, 0.4, 0.4, 0.105, 0.125], // knee at the belly under line
  [0.146, 0.28, 0.34, 0.08, 0.095], // shin, sloping back
  [0.142, 0.15, 0.27, 0.065, 0.075], // hock
  [0.142, 0, 0.33, 0.09, 0.165], // foot sole
];
export const BEAR_LEG_PATH_SAMPLES = 24; // tube rings along the limb (from the root to the wrist / ankle)
export const BEAR_LEG_SIDES = 56; // enough around the paw rim to resolve five toes
export const BEAR_PAW_RINGS = 9; // horizontal rings of the paw loft, from the wrist ring down to the sole
export const BEAR_TOES = { count: 5, pitch: 0.42, reach: 0.85, depth: 0.15 } as const; // toe lobes across the front of the paw: spacing (rad around the ring), half arc, groove depth (share of the ring radius)
export const BEAR_PAW_ROUND = 4; // sole edge profile (1 - u^p)^(1/p): p > 2 gives a flat sole with a rounded rim

// Uniform Catmull-Rom with clamped ends, through the control rows (each row any length), samples + 1 rows out.
export function bearCatmull(ctrl: readonly (readonly number[])[], samples: number): number[][] {
  const n = ctrl.length;
  const get = (i: number): readonly number[] => ctrl[Math.max(0, Math.min(n - 1, i))]!;
  const out: number[][] = [];
  const segs = n - 1;
  for (let s = 0; s <= samples; s++) {
    const u = (s / samples) * segs;
    const i = Math.min(segs - 1, Math.floor(u));
    const t = u - i;
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const t2 = t * t;
    const t3 = t2 * t;
    out.push(p1.map((_, a) => 0.5 * (2 * p1[a]! + (-p0[a]! + p2[a]!) * t + (2 * p0[a]! - 5 * p1[a]! + 4 * p2[a]! - p3[a]!) * t2 + (-p0[a]! + 3 * p1[a]! - 3 * p2[a]! + p3[a]!) * t3)));
  }
  return out;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const norm = (a: LegV3): LegV3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: LegV3, b: LegV3): LegV3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// One leg as a ring grid: rings[r][j] (BEAR_LEG_SIDES points each, raw body frame), with the closed top (inside the body) and the sole point.
export interface BearLegGrid {
  rings: LegV3[][];
  top: LegV3;
  bottom: LegV3;
}

export function bearLegGrid(rows: readonly (readonly number[])[], side: number): BearLegGrid {
  const tube = rows.slice(0, -1);
  const paw = rows[rows.length - 1]!;
  const path = bearCatmull(tube.map((r) => [side * r[0]!, r[1]!, r[2]!, r[3]!, r[4]!]), BEAR_LEG_PATH_SAMPLES);
  const S = BEAR_LEG_SIDES;
  const rings: LegV3[][] = [];
  const ringAt = (c: LegV3, t: LegV3, rx: number, rz: number, toes = 0): LegV3[] => {
    // u: across (the x axis made perpendicular to the path); v: front to back, the right-handed partner of u about the path.
    const d = t[0];
    const u = norm([1 - t[0] * d, -t[1] * d, -t[2] * d]);
    const v = cross(t, u);
    const ring: LegV3[] = [];
    for (let j = 0; j < S; j++) {
      const th = (2 * Math.PI * j) / S;
      // toe lobes: around the front of the paw (th = pi / 2, +z) the radius swings with the toe pitch, so the rim has five rounded lobes and four grooves
      let m = 1;
      if (toes > 0) {
        const phi = Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2));
        m = 1 + BEAR_TOES.depth * toes * (1 - smooth(BEAR_TOES.reach, BEAR_TOES.reach + 0.25, Math.abs(phi))) * (Math.cos((2 * Math.PI * phi) / BEAR_TOES.pitch) - 1) * 0.5;
      }
      const a = rx * m * Math.cos(th);
      const b = rz * m * Math.sin(th);
      ring.push([c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b, c[2] + u[2] * a + v[2] * b]);
    }
    return ring;
  };
  const tangent = (i: number): LegV3 => {
    const a = path[Math.max(0, i - 1)]!;
    const b = path[Math.min(path.length - 1, i + 1)]!;
    const t = norm([b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!]);
    // the last rings turn level, so the tube meets the horizontal paw rings without a kink
    const w = smooth(path.length - 7, path.length - 1, i);
    return norm([t[0] * (1 - w), t[1] * (1 - w) - w, t[2] * (1 - w)]);
  };
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    rings.push(ringAt([p[0]!, p[1]!, p[2]!], tangent(i), p[3]!, p[4]!));
  }
  // Paw loft: horizontal rings from the wrist ring down to the ground. The size and the centre flare smoothly to the sole, then the rim rounds off
  // into the flat sole; every ring is lower than the one above it, so the surface never folds.
  const last = path[path.length - 1]!;
  const sole: LegV3 = [side * paw[0]!, 0, paw[2]!];
  for (let k = 1; k <= BEAR_PAW_RINGS; k++) {
    const t = k / (BEAR_PAW_RINGS + 1);
    const flare = smooth(0, 0.7, t);
    const u = Math.max(0, (t - 0.72) / 0.28);
    const round = Math.pow(1 - Math.pow(u, BEAR_PAW_ROUND), 1 / BEAR_PAW_ROUND);
    const c: LegV3 = [last[0]! + (sole[0] - last[0]!) * flare, last[1]! * (1 - t), last[2]! + (sole[2] - last[2]!) * flare];
    rings.push(ringAt(c, [0, -1, 0], (last[3]! + (paw[3]! - last[3]!) * flare) * round, (last[4]! + (paw[4]! - last[4]!) * flare) * round, smooth(0.15, 0.5, t)));
  }
  return { rings, top: [path[0]![0]!, path[0]![1]! + 0.02, path[0]![2]!], bottom: sole };
}

// The four legs: leg-0 / leg-1 fore left and right, leg-2 / leg-3 hind left and right (left = +x, the bear's own left).
export function bearLegGrids(): BearLegGrid[] {
  return [bearLegGrid(BEAR_FORE_LEG, 1), bearLegGrid(BEAR_FORE_LEG, -1), bearLegGrid(BEAR_HIND_LEG, 1), bearLegGrid(BEAR_HIND_LEG, -1)];
}
