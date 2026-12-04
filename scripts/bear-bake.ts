// Plush brown bear: the deterministic recipe and the offline baker of its static mesh. NOT imported by the app: only scripts/bake-bear-mesh.ts (which
// writes app/src/render/bear-mesh-data.ts) and the tests use it. At run time the app only decodes the baked payload (bear-mesh.ts).
//
// Recipe: one signed distance field of an upright egg (head and body are the same round volume, its weight in the lower belly), two short feet, two long arms from the shoulders resting on the belly, two round
// ears at the sides of the crown and a short round muzzle, all joined by smooth unions whose radii are the fillets (0.04 to 0.06 u), with shallow
// recesses for the inner ears and the eyes, cut flat at the ground (y = 0). The surface is extracted once with surface nets on a 0.04 u grid, then refined only where the surface needs it, projected
// onto the field, welded, quantised, and stored with smooth normals and the colour regions (ear, inner ear, muzzle). Pure arithmetic: the same recipe
// always bakes the same bytes. Units: u = total height of the bear (ground to the ear tops) = 1; x across, y up, z forward (the bear faces +z).

export type P3 = [number, number, number];

export const BAKE_STEP = 0.04; // grid step (u)
export const BAKE_QUANT = 512; // positions are stored in 1 / 512 u
export const BAKE_ORIGIN: P3 = [-0.52, -0.06, -0.5]; // grid origin
export const BAKE_DIMS: P3 = [27, 30, 27]; // grid points per axis

// ---- field helpers ----
const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);
// Ellipsoid (centre c, radii r), a good first-order distance. Optionally turned about y by ry and then about x by rx (the ellipsoid's own frame).
function ell(p: P3, c: P3, r: P3, ry = 0, rx = 0): number {
  let x = p[0] - c[0];
  let y = p[1] - c[1];
  let z = p[2] - c[2];
  if (ry !== 0) {
    const [cs, sn] = [Math.cos(ry), Math.sin(ry)];
    [x, z] = [x * cs - z * sn, x * sn + z * cs];
  }
  if (rx !== 0) {
    const [cs, sn] = [Math.cos(rx), Math.sin(rx)];
    [y, z] = [y * cs + z * sn, -y * sn + z * cs];
  }
  const [qx, qy, qz] = [x / r[0], y / r[1], z / r[2]];
  const k0 = Math.hypot(qx, qy, qz);
  const k1 = Math.hypot(qx / r[0], qy / r[1], qz / r[2]);
  return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}
// An ellipsoid whose third axis is the unit vector n (its other axes: across, and n x across).
function ellAlong(p: P3, c: P3, r: P3, n: P3): number {
  let ax: P3 = [n[2], 0, -n[0]]; // (0, 1, 0) x n
  const la = Math.hypot(ax[0], ax[1], ax[2]) || 1;
  ax = [ax[0] / la, ax[1] / la, ax[2] / la];
  const ay: P3 = [n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]];
  const d: P3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  const [x, y, z] = [d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2], d[0] * ay[0] + d[1] * ay[1] + d[2] * ay[2], d[0] * n[0] + d[1] * n[1] + d[2] * n[2]];
  const [qx, qy, qz] = [x / r[0], y / r[1], z / r[2]];
  const k0 = Math.hypot(qx, qy, qz);
  const k1 = Math.hypot(qx / r[0], qy / r[1], qz / r[2]);
  return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}
function cap(p: P3, a: P3, b: P3, ra: number, rb: number): number {
  const ab: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap: P3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t) - (ra + (rb - ra) * t);
}

// ---- the recipe ----
export const EAR = { c: [0.185, 0.909, -0.04] as P3, r: [0.104, 0.098, 0.082] as P3, turn: 0.32, tilt: -0.2, k: 0.07 } as const; // round ears on the top corners of the head: nearly circular, a little smaller and thicker (round from the side too), facing forward and a little out, their roots buried broadly in the head
export const INNER_EAR = { offset: 0.086, r: [0.064, 0.058, 0.03] as P3 } as const; // the shallow dish on the ear front, inside the round rim
export const MUZZLE = { c: [0, 0.625, 0.3] as P3, r: [0.144, 0.104, 0.096] as P3 } as const; // the mouth area about 12% wider than before (747e045), into the cheeks
export const EYE = { x: 0.112, y: 0.742 } as const; // eye spacing 0.28 W, height 0.74 H
const FOOT = { c: [0.16, 0.042, 0.096] as P3, r: [0.12, 0.08, 0.158] as P3 } as const; // a round foot under the body on a wide, flat sole, the heel kept in; the toes a little ahead of the belly
const ARM = { a: [0.285, 0.6, 0.12] as P3, e: [0.245, 0.47, 0.225] as P3, b: [0.16, 0.405, 0.29] as P3, ra: 0.082, re: 0.08, rb: 0.078 } as const; // shoulder at the side, elbow a little out and in front of the body, forepaw in front of the belly: the arm runs down and in along the body's front
const ARM_K = { root: 0.085, elbow: 0.02, hand: 0.02 } as const; // the arm's fillet with the body: wide at the shoulder (a long surface from the chest and the upper back onto the upper arm), easing to a tight crease by the elbow, so the forearm's outline reads
// The face: a broad, shallow forehead over the eyes, joined with a wide fillet, and the muzzle's own wide fillet below them (the shallow cheek plane), so the
// eyes sit in the head's own flesh and the face is part of the round head, not a flat front of the egg. No step, no separate piece.
const MUZZLE_K = 0.07;
export const BROW = { c: [0, 0.8, 0.12] as P3, r: [0.27, 0.13, 0.2] as P3, k: 0.1 } as const;

// the arm: two rounded capsules, the upper arm (shoulder to elbow) and the forearm (elbow to forepaw), joined smoothly at the elbow
function armDist(p: P3): number {
  return smin(cap(p, ARM.a, ARM.e, ARM.ra, ARM.re), cap(p, ARM.e, ARM.b, ARM.re, ARM.rb), 0.02);
}
// the place along a segment (0 to 1) of the point's projection
function along(p: P3, a: P3, b: P3): number {
  const ab: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])));
}
// the fillet radius of the arm with the body: soft at the shoulder, easing to a tight crease by the elbow and kept tight to the forepaw. Weighted by the
// nearer segment, so it is continuous and the field stays smooth.
function armK(p: P3): number {
  const t = along(p, ARM.a, ARM.e);
  const w = t * t * (3 - 2 * t);
  const upper = ARM_K.root + (ARM_K.elbow - ARM_K.root) * w;
  const fore = ARM_K.elbow + (ARM_K.hand - ARM_K.elbow) * along(p, ARM.e, ARM.b);
  const du = cap(p, ARM.a, ARM.e, ARM.ra, ARM.re);
  const df = cap(p, ARM.e, ARM.b, ARM.re, ARM.rb);
  const m = Math.max(0, Math.min(1, 0.5 + (du - df) / 0.04)); // 0 near the upper arm, 1 near the forearm
  return upper + (fore - upper) * m;
}
// the egg: wider low, narrower at the top
// The body (head and body are one volume): a superellipsoid of revolution with an elliptic cross-section. Fitted to the reference's front outline (bear.jpeg,
// widths over the full height from the ear tips to the soles): the lower half is fuller (exponent 3.8: a round, heavy lower belly that stays wide down to the
// feet), the upper half rounder and narrowing to the crown (2.2). Widest at about 0.36 of the height.
export const EGG = { cy: 0.36, below: 0.29, above: 0.59, rx: 0.41, rz: 0.349, pBelow: 2.4, pAbove: 2.1 } as const;
// The torso's silhouette (R13): the volume stands upright, its fullest part toward the middle of the torso, the lower belly and the back drawn in over the
// feet. The head (from 0.66 up) keeps the egg's depth exactly. Depths of the front and of the back half by height (u), eased between the knots:
export const TORSO = {
  low: 0.2, mid: [0.5, 0.6] as [number, number], head: 0.66, // below `low`: the lower body; `mid`: the fullest band; above `head`: the head, as the egg
  front: { low: 0.312, mid: 0.355 }, back: { low: 0.28, mid: 0.345 },
  narrow: { at: 0.27, half: 0.15, by: 0.035 }, // the front width drawn in a little around the lower belly (a bell), so the width peaks higher
} as const;
const ease = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// the depth of one half (front or back) at height y
function torsoDepth(y: number, half: { low: number; mid: number }): number {
  if (y >= TORSO.mid[1]) return half.mid + (EGG.rz - half.mid) * ease(TORSO.mid[1], TORSO.head, y);
  return half.low + (half.mid - half.low) * ease(TORSO.low, TORSO.mid[0], y);
}
function egg(p: [number, number, number]): number {
  const n = TORSO.narrow;
  const bell = Math.max(0, 1 - ((p[1] - n.at) / n.half) ** 2);
  const rx = EGG.rx * (1 - n.by * bell * bell);
  const rz = torsoDepth(p[1], p[2] >= 0 ? TORSO.front : TORSO.back);
  const rn = Math.hypot(p[0] / rx, p[2] / rz);
  const below = p[1] < EGG.cy;
  const t = Math.abs(p[1] - EGG.cy) / (below ? EGG.below : EGG.above);
  const e = below ? EGG.pBelow : EGG.pAbove;
  return (Math.pow(Math.pow(rn, e) + Math.pow(t, e), 1 / e) - 1) * EGG.rx; // first-order distance near the sides
}
function earDist(p: P3, side: number): number {
  const c: P3 = [side * EAR.c[0], EAR.c[1], EAR.c[2]];
  return ell(p, c, EAR.r, side * EAR.turn, EAR.tilt);
}
// the dish direction: the ear disc's local +z, turned like the ear
function earFront(side: number): P3 {
  const [cy, sy] = [Math.cos(side * EAR.turn), Math.sin(side * EAR.turn)];
  const [cx, sx] = [Math.cos(EAR.tilt), Math.sin(EAR.tilt)];
  // inverse of the sampling transform: ry first then rx in `ell`; the local +z axis in world space
  const z1: P3 = [0, -sx, cx]; // undo rx
  return [z1[0] * cy + z1[2] * sy, z1[1], -z1[0] * sy + z1[2] * cy];
}
function dentDist(p: P3, side: number): number {
  const f = earFront(side);
  const c: P3 = [side * EAR.c[0] + f[0] * INNER_EAR.offset, EAR.c[1] + f[1] * INNER_EAR.offset, EAR.c[2] + f[2] * INNER_EAR.offset];
  return ell(p, c, INNER_EAR.r, side * EAR.turn, EAR.tilt);
}
export interface Landmark {
  p: P3;
  n: P3;
}
// the field without the eye seats and the ground cut (the baker adds those)
function bearSdfBase(q: P3): number {
  const p: P3 = [Math.abs(q[0]), q[1], q[2]];
  let d = egg(p);
  d = smin(d, ell(p, FOOT.c, FOOT.r), 0.07); // short feet
  d = smin(d, ell(p, BROW.c, BROW.r), BROW.k); // the forehead over the eyes
  d = smin(d, armDist(p), armK(p)); // the arms, rooted in the body with a long soft shoulder and a tight crease at the hand
  d = smin(d, earDist(p, 1), EAR.k); // round ears with soft, filleted roots
  d = smin(d, ell(p, MUZZLE.c, MUZZLE.r), MUZZLE_K); // short round muzzle grown out of the face: its wide fillet is the shallow cheek plane
  return smax(d, -dentDist(p, 1), 0.055); // the inner ear is a shallow dish with a soft rim, not a patch laid on top
}
const SEAT_R: P3 = [0.062, 0.056, 0.04]; // the eye seat: a shallow wide bowl a little larger than the (wide) eyeball, which sits in it below the skin level
// the complete field: the base volumes, the eye seats (one shallow recess per eye, mirrored) and the flat ground
export function bearSdf(q: P3, seat: Landmark & { c: P3 }): number {
  const d = smax(bearSdfBase(q), -ellAlong([Math.abs(q[0]), q[1], q[2]], seat.c, SEAT_R, seat.n), 0.03); // a soft rim: the bowl turns into the brow and the cheek without an edge
  return smax(d, -q[1], 0.01);
}
function projectBase(p: P3): P3 {
  let q: P3 = [...p];
  for (let i = 0; i < 6; i++) {
    const e = 1e-3;
    const f = bearSdfBase(q);
    const g: P3 = [(bearSdfBase([q[0] + e, q[1], q[2]]) - bearSdfBase([q[0] - e, q[1], q[2]])) / (2 * e), (bearSdfBase([q[0], q[1] + e, q[2]]) - bearSdfBase([q[0], q[1] - e, q[2]])) / (2 * e), (bearSdfBase([q[0], q[1], q[2] + e]) - bearSdfBase([q[0], q[1], q[2] - e])) / (2 * e)];
    const l2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1;
    q = [q[0] - (f * g[0]) / l2, q[1] - (f * g[1]) / l2, q[2] - (f * g[2]) / l2];
  }
  return q;
}

// colour regions (0 to 1): the ear, the dish of the inner ear and the muzzle; each fades out over a few cm, so there is no edge
const sm01 = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const REGION_COUNT = 3;
const REGION_MIN = 6; // weights below 6 / 255 do not change a colour you can see
// The brows (the +x side, front view x and y): a short arc above each eye and a little outside it, from the inner end to the outer end, its middle raised. The
// baker puts the arc on the forehead (a landmark polyline with the surface normals); the app lays a thin tube along it, sunk into the skin (BEAR_BROW).
export const BROW_ARC = { inner: [0.09, 0.834] as [number, number], outer: [0.156, 0.828] as [number, number], rise: 0.01 } as const;
let EYE_P: P3 | null = null;
const eyeSkinPoint = (): P3 => (EYE_P ??= eyeSkin().p);
export function regionWeights(p: P3): number[] {
  const q: P3 = [Math.abs(p[0]), p[1], p[2]];
  const eggD = egg(q);
  const earD = earDist(q, 1);
  const ear = sm01(0.004, 0.04, eggD) * sm01(0.045, 0.02, earD);
  const inner = sm01(0.02, 0.006, Math.abs(dentDist(q, 1))) * sm01(0.03, 0.01, earD);
  // a cream patch with a wide soft edge (it fades into the cheeks), smoothed again over the mesh; it keeps away from the eyes (fur colour round them)
  const eye = eyeSkinPoint();
  const nearEye = Math.hypot(q[0] - eye[0], q[1] - eye[1], q[2] - eye[2]);
  const muzzle = sm01(0.0575, -0.0075, ell(q, MUZZLE.c, MUZZLE.r)) * sm01(0.05, 0.07, nearEye);
  return [ear, inner, muzzle];
}

// ---- surface nets ----
export interface Baked {
  positions: Int32Array; // x, y, z in 1 / BAKE_QUANT u
  indices: Uint16Array; // triangles, outward winding
  normals: Int8Array; // octahedral, two bytes per vertex
  regions: Uint8Array; // ear, inner ear, muzzle weights (0..255), REGION_COUNT bytes per vertex
  landmarks: { eye: Landmark; nose: Landmark; smile: P3[]; ear: Landmark; brow: Landmark[] };
}

const oct = (n: P3): [number, number] => {
  const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]);
  let [x, y] = [n[0] / l, n[1] / l];
  if (n[2] < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)];
  return [Math.round(x * 127), Math.round(y * 127)];
};

// The direction an eye faces, from the skin normal at it: mostly forward, a little outward and up (the up part reduced, a forward part added). The app's
// bearEyeFrame uses the same rule; a test checks that the two agree.
export const EYE_AXIS = { out: 0.45, up: 0.35, forward: 0.35 } as const; // the share of the normal's outward and up parts kept, and the forward part added
export function eyeAxis(n: P3): P3 {
  const v: P3 = [n[0] * EYE_AXIS.out, n[1] * EYE_AXIS.up, n[2] + EYE_AXIS.forward];
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
// The skin level at the eye (before the bowl is cut): the point of the unbowled surface seen from the front at the eye's width and height, with its normal.
function eyeSkin(): Landmark {
  let z = 0.6;
  while (z > -0.5 && bearSdfBase([EYE.x, EYE.y, z]) > 0) z -= 0.01;
  let [lo, hi] = [z, z + 0.01];
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (bearSdfBase([EYE.x, EYE.y, m]) > 0) hi = m;
    else lo = m;
  }
  const p: P3 = [EYE.x, EYE.y, (lo + hi) / 2];
  const e = 1e-3;
  const g: P3 = [(bearSdfBase([p[0] + e, p[1], p[2]]) - bearSdfBase([p[0] - e, p[1], p[2]])) / (2 * e), (bearSdfBase([p[0], p[1] + e, p[2]]) - bearSdfBase([p[0], p[1] - e, p[2]])) / (2 * e), (bearSdfBase([p[0], p[1], p[2] + e]) - bearSdfBase([p[0], p[1], p[2] - e])) / (2 * e)];
  const l = Math.hypot(g[0], g[1], g[2]) || 1;
  const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
  return { p: p.map(r4) as P3, n: [r4(g[0] / l), r4(g[1] / l), r4(g[2] / l)] };
}

export function bake(): Baked {
  // each eye sits in a bowl cut into the surface at the eye (its centre is 0.012 in front of the skin level there)
  const skin = eyeSkin();
  // the bowl is cut along the eyeball's own axis (the same rule as the eye frame at run time, bearEyeFrame), so its rim is concentric with the eye
  const ax = eyeAxis(skin.n);
  const seat = { p: skin.p, n: ax, c: [skin.p[0] + ax[0] * 0.012, skin.p[1] + ax[1] * 0.012, skin.p[2] + ax[2] * 0.012] as P3 };
  return bakeField((q) => bearSdf(q, seat), skin);
}

function bakeField(field: (p: P3) => number, eyeLandmark: Landmark): Baked {
  const [nx, ny, nz] = BAKE_DIMS;
  const h = BAKE_STEP;
  const f = new Float64Array(nx * ny * nz);
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const pos = (i: number, j: number, k: number): P3 => [BAKE_ORIGIN[0] + i * h, BAKE_ORIGIN[1] + j * h, BAKE_ORIGIN[2] + k * h];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f[at(i, j, k)] = field(pos(i, j, k));
  const gradF = (p: P3): P3 => {
    const e = 1e-3;
    return [
      field([p[0] + e, p[1], p[2]]) - field([p[0] - e, p[1], p[2]]),
      field([p[0], p[1] + e, p[2]]) - field([p[0], p[1] - e, p[2]]),
      field([p[0], p[1], p[2] + e]) - field([p[0], p[1], p[2] - e]),
    ].map((v) => v / (2 * e)) as P3;
  };
  const project = (p: P3): P3 => {
    let q: P3 = [...p];
    for (let i = 0; i < 5; i++) {
      const v = field(q);
      const g = gradF(q);
      const l2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1;
      q = [q[0] - (v * g[0]) / l2, q[1] - (v * g[1]) / l2, q[2] - (v * g[2]) / l2];
    }
    return q;
  };
  const normalAt = (p: P3): P3 => {
    const g = gradF(p);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
  };
  const cellId = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cell = (i: number, j: number, k: number): number => (k * (ny - 1) + j) * (nx - 1) + i;
  const verts: P3[] = [];
  const corners: [number, number, number][] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const v = corners.map(([a, b, c]) => f[at(i + a, j + b, k + c)]!);
        let mask = 0;
        v.forEach((x, n) => {
          if (x < 0) mask |= 1 << n;
        });
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let cnt = 0;
        for (const [a, b] of edges) {
          if (v[a]! < 0 === v[b]! < 0) continue;
          const t = v[a]! / (v[a]! - v[b]!);
          sx += corners[a]![0] + (corners[b]![0] - corners[a]![0]) * t;
          sy += corners[a]![1] + (corners[b]![1] - corners[a]![1]) * t;
          sz += corners[a]![2] + (corners[b]![2] - corners[a]![2]) * t;
          cnt++;
        }
        const p0 = pos(i, j, k);
        cellId[cell(i, j, k)] = verts.length;
        verts.push([p0[0] + (sx / cnt) * h, p0[1] + (sy / cnt) * h, p0[2] + (sz / cnt) * h]);
      }
    }
  }
  const quads: [number, number, number, number][] = [];
  const axes: [number, number, number][] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        for (let a = 0; a < 3; a++) {
          const e = axes[a]!;
          const inside0 = f[at(i, j, k)]! < 0;
          const inside1 = f[at(i + e[0], j + e[1], k + e[2])]! < 0;
          if (inside0 === inside1) continue;
          const u = axes[(a + 1) % 3]!;
          const w = axes[(a + 2) % 3]!;
          const c = (du: number, dw: number): number => cellId[cell(i - (du ? u[0] : 0) - (dw ? w[0] : 0), j - (du ? u[1] : 0) - (dw ? w[1] : 0), k - (du ? u[2] : 0) - (dw ? w[2] : 0))]!;
          const q: [number, number, number, number] = [c(1, 1), c(0, 1), c(0, 0), c(1, 0)];
          if (q.some((x) => x < 0)) continue;
          quads.push(inside0 ? q : [q[3], q[2], q[1], q[0]]);
        }
      }
    }
  }
  const q = verts.map(project).map((p): P3 => [Math.round(p[0] * BAKE_QUANT) / BAKE_QUANT, Math.abs(p[1]) < 0.004 ? 0 : Math.round(p[1] * BAKE_QUANT) / BAKE_QUANT, Math.round(p[2] * BAKE_QUANT) / BAKE_QUANT]);
  // Welding: points closer than 0.006 are one vertex (the first one found, in a fixed order). Two surface points that close are a pinch of the field, and
  // keeping both would make an edge that four triangles share.
  const WELD = 0.006;
  const buckets = new Map<string, number[]>();
  const pv: P3[] = [];
  const bucketOf = (p: P3): [number, number, number] => [Math.floor(p[0] / WELD), Math.floor(p[1] / WELD), Math.floor(p[2] / WELD)];
  // tol: WELD for the extracted points; the refinement's midpoints (one per edge already) only merge with a point at the same quantised place
  const vertexId = (p: P3, tol: number = WELD): number => {
    const [bx, by, bz] = bucketOf(p);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const id of buckets.get(`${bx + i},${by + j},${bz + k}`) ?? []) {
        const o = pv[id]!;
        if (Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < tol) return id;
      }
    }
    const id = pv.length;
    pv.push(p);
    const key = `${bx},${by},${bz}`;
    buckets.set(key, [...(buckets.get(key) ?? []), id]);
    return id;
  };
  const remap = q.map(vertexId);
  const tris: number[] = [];
  const dist = (a: number, b: number): number => Math.hypot(pv[a]![0] - pv[b]![0], pv[a]![1] - pv[b]![1], pv[a]![2] - pv[b]![2]);
  const outward = (a: number, b: number, c: number): boolean => {
    const A = pv[a]!;
    const B = pv[b]!;
    const C = pv[c]!;
    const n: P3 = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])];
    const g = gradF([(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3]);
    return n[0] * g[0] + n[1] * g[1] + n[2] * g[2] > 0;
  };
  const area2 = (a: number, b: number, c: number): number => {
    const A = pv[a]!;
    const B = pv[b]!;
    const C = pv[c]!;
    return Math.hypot((B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]));
  };
  const emit = (x: number, y: number, z: number): void => {
    if (outward(x, y, z)) tris.push(x, y, z);
    else tris.push(x, z, y);
  };
  for (const raw of quads) {
    const cyc = raw.map((v) => remap[v]!);
    const ring = cyc.filter((v, i) => v !== cyc[(i + 3) % 4]);
    if (new Set(ring).size !== ring.length || ring.length < 3) continue;
    if (ring.length === 3) {
      emit(ring[0]!, ring[1]!, ring[2]!);
      continue;
    }
    const [a, b, c, d] = ring as [number, number, number, number];
    const m1 = Math.min(area2(a, b, c), area2(a, c, d));
    const m2 = Math.min(area2(a, b, d), area2(b, c, d));
    const tri = m1 > m2 + 1e-12 || (Math.abs(m1 - m2) <= 1e-12 && dist(a, c) <= dist(b, d)) ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
    for (const [x, y, z] of tri as [number, number, number][]) emit(x, y, z);
  }
  // Local refinement: the places where the surface curls tightly or carries a feature get finer edges, and nothing else does. Each region has the edge length
  // it wants; every pass splits the edges that are longer than that at their midpoints (moved onto the surface), and the triangles around a split edge are
  // re-cut (1, 2 or 3 split edges: 2, 3 or 4 triangles), so the mesh stays closed and no crack is possible. Up to three passes.
  const dishC = (side: number): P3 => {
    const f = earFront(side);
    return [side * EAR.c[0] + f[0] * INNER_EAR.offset, EAR.c[1] + f[1] * INNER_EAR.offset, EAR.c[2] + f[2] * INNER_EAR.offset];
  };
  const REFINE: { c: P3; r: number; edge: number }[] = [
    { c: [EAR.c[0] + 0.012, EAR.c[1] + 0.025, EAR.c[2]], r: 0.15, edge: 0.03 }, // the ears
    { c: [-EAR.c[0] - 0.012, EAR.c[1] + 0.025, EAR.c[2]], r: 0.15, edge: 0.03 },
    { c: dishC(1), r: 0.085, edge: 0.012 }, // the dish of the inner ear
    { c: dishC(-1), r: 0.085, edge: 0.012 },
    { c: [ARM.b[0], ARM.b[1], ARM.b[2] + 0.02], r: 0.1, edge: 0.026 }, // the hands
    { c: [-ARM.b[0], ARM.b[1], ARM.b[2] + 0.02], r: 0.1, edge: 0.026 },
    { c: [ARM.e[0], ARM.e[1] - 0.02, ARM.e[2]], r: 0.1, edge: 0.024 }, // the elbow and the forearm's crease with the body
    { c: [-ARM.e[0], ARM.e[1] - 0.02, ARM.e[2]], r: 0.1, edge: 0.024 },
    { c: [0, 0.64, 0.36], r: 0.13, edge: 0.018 }, // the muzzle, its edge and the nose
    { c: [EYE.x, EYE.y, eyeLandmark.p[2]], r: 0.08, edge: 0.013 }, // the eyes, centred on the skin at the eye: the bowl, its rim and the lid fold
    { c: [-EYE.x, EYE.y, eyeLandmark.p[2]], r: 0.08, edge: 0.013 },
    { c: [EYE.x, EYE.y + 0.075, eyeLandmark.p[2] - 0.015], r: 0.07, edge: 0.02 }, // the brow over each eye, where the forehead's fillet meets the bowl's rim
    { c: [-EYE.x, EYE.y + 0.075, eyeLandmark.p[2] - 0.015], r: 0.07, edge: 0.02 },
    { c: [0.08, 0.69, 0.345], r: 0.055, edge: 0.016 }, // the inner corners of the eyes, where the bowl, the brow and the muzzle meet
    { c: [-0.08, 0.69, 0.345], r: 0.055, edge: 0.016 },
  ];
  const wanted = (p: P3): number => {
    let e = Infinity;
    for (const g of REFINE) if (Math.hypot(p[0] - g.c[0], p[1] - g.c[1], p[2] - g.c[2]) < g.r) e = Math.min(e, g.edge);
    return e;
  };
  const quant = (p: P3): P3 => [Math.round(p[0] * BAKE_QUANT) / BAKE_QUANT, Math.abs(p[1]) < 0.004 ? 0 : Math.round(p[1] * BAKE_QUANT) / BAKE_QUANT, Math.round(p[2] * BAKE_QUANT) / BAKE_QUANT];
  const edgeKey = (a: number, b: number): string => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let pass = 0; pass < 3; pass++) {
    const split = new Map<string, number>();
    let any = false;
    for (let t = 0; t < tris.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const [a, b] = [tris[t + k]!, tris[t + (k + 1) % 3]!];
        const key = edgeKey(a, b);
        if (split.has(key)) continue;
        const [A, B] = [pv[a]!, pv[b]!];
        const mid: P3 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
        const doSplit = dist(a, b) > wanted(mid) * 1.45; // an edge is split when it is clearly longer than wanted, so two halves are never too short
        if (doSplit) any = true;
        split.set(key, doSplit ? -2 : -1);
      }
    }
    if (!any) break;
    for (const [key, v] of [...split.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      if (v !== -2) continue;
      const [a, b] = key.split('_').map(Number) as [number, number];
      const m = project([(pv[a]![0] + pv[b]![0]) / 2, (pv[a]![1] + pv[b]![1]) / 2, (pv[a]![2] + pv[b]![2]) / 2]);
      split.set(key, vertexId(quant(m), 0.5 / BAKE_QUANT));
    }
    const refined: number[] = [];
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t]!, tris[t + 1]!, tris[t + 2]!];
      const mab = split.get(edgeKey(a, b))!;
      const mbc = split.get(edgeKey(b, c))!;
      const mca = split.get(edgeKey(c, a))!;
      const has = [mab >= 0, mbc >= 0, mca >= 0];
      const n = has.filter(Boolean).length;
      if (n === 0) refined.push(a, b, c);
      else if (n === 3) refined.push(a, mab, mca, mab, b, mbc, mca, mbc, c, mab, mbc, mca);
      else if (n === 1) {
        if (has[0]) refined.push(a, mab, c, mab, b, c);
        else if (has[1]) refined.push(b, mbc, a, mbc, c, a);
        else refined.push(c, mca, b, mca, a, b);
      } else if (!has[0]) refined.push(b, mbc, mca, b, mca, a, mbc, c, mca); // split bc and ca
      else if (!has[1]) refined.push(a, mab, mca, mab, b, c, mab, c, mca); // split ab and ca
      else refined.push(a, mab, mbc, a, mbc, c, mab, b, mbc); // split ab and bc
    }
    tris.length = 0;
    for (let i = 0; i < refined.length; i += 3) if (new Set([refined[i], refined[i + 1], refined[i + 2]]).size === 3) tris.push(refined[i]!, refined[i + 1]!, refined[i + 2]!);
  }
  // Relaxation: refined meshes have uneven triangles (the splits are not Delaunay). In the refined regions each vertex moves 60% of the way to the mean of its
  // neighbours and is put back on the surface, twice; this evens out the triangles and takes the facets out of the shading without changing the shape.
  const adj: Set<number>[] = Array.from({ length: pv.length }, () => new Set<number>());
  for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) {
    adj[tris[t + k]!]!.add(tris[t + (k + 1) % 3]!);
    adj[tris[t + (k + 1) % 3]!]!.add(tris[t + k]!);
  }
  for (let it = 0; it < 2; it++) {
    const moved: [number, P3][] = [];
    adj.forEach((nb, i) => {
      const p = pv[i]!;
      if (nb.size === 0 || wanted(p) === Infinity || p[1] < 0.02) return; // only inside the refined regions, never the soles
      let [mx, my, mz] = [0, 0, 0];
      for (const j of nb) {
        mx += pv[j]![0] / nb.size;
        my += pv[j]![1] / nb.size;
        mz += pv[j]![2] / nb.size;
      }
      moved.push([i, quant(project([p[0] + 0.6 * (mx - p[0]), p[1] + 0.6 * (my - p[1]), p[2] + 0.6 * (mz - p[2])]))]);
    });
    for (const [i, q] of moved) pv[i] = q;
  }
  const used = new Int32Array(pv.length).fill(-1);
  const kept: number[] = [];
  for (const t of tris) if (used[t] === -1) used[t] = 0;
  pv.forEach((_, i) => {
    if (used[i] === 0) {
      used[i] = kept.length;
      kept.push(i);
    }
  });
  const positions = new Int32Array(kept.length * 3);
  const normals = new Int8Array(kept.length * 2);
  const regions = new Uint8Array(kept.length * REGION_COUNT);
  kept.forEach((src, n) => {
    const p = pv[src]!;
    positions[n * 3] = Math.round(p[0] * BAKE_QUANT);
    positions[n * 3 + 1] = Math.round(p[1] * BAKE_QUANT);
    positions[n * 3 + 2] = Math.round(p[2] * BAKE_QUANT);
    const [a, b] = oct(normalAt(p));
    normals[n * 2] = a;
    normals[n * 2 + 1] = b;
    const w = regionWeights(p);
    for (let c = 0; c < REGION_COUNT; c++) regions[n * REGION_COUNT + c] = Math.round(w[c]! * 255);
  });
  const indices = Uint16Array.from(tris.map((t) => used[t]!));
  // The colour regions are sampled at the vertices, so their edges follow the mesh's edges and can look spiky. Two passes of averaging each vertex with its
  // neighbours round them off (the inside of a region stays 1, the outside 0).
  const nbr: Set<number>[] = Array.from({ length: kept.length }, () => new Set<number>());
  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      nbr[indices[t + k]!]!.add(indices[t + (k + 1) % 3]!);
      nbr[indices[t + (k + 1) % 3]!]!.add(indices[t + k]!);
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const next = Float64Array.from(regions);
    for (let i = 0; i < kept.length; i++) {
      for (let c = 0; c < REGION_COUNT; c++) {
        let sum = 0;
        for (const j of nbr[i]!) sum += regions[j * REGION_COUNT + c]!;
        next[i * REGION_COUNT + c] = 0.5 * regions[i * REGION_COUNT + c]! + (0.5 * sum) / Math.max(1, nbr[i]!.size);
      }
    }
    for (let i = 0; i < next.length; i++) regions[i] = Math.round(next[i]!);
  }
  for (let i = 0; i < regions.length; i++) if (regions[i]! < REGION_MIN) regions[i] = 0; // the invisible tails of the smoothing are not stored
  // Vertex order: by first use in the triangle list, so a triangle mostly uses a new vertex or a recent one, and neighbouring vertices are neighbours in the
  // stream (the index and position deltas are small).
  const order = new Int32Array(kept.length).fill(-1);
  let nextId = 0;
  for (const t of indices) if (order[t] < 0) order[t] = nextId++;
  const reorder = <T extends Int32Array | Int8Array | Uint8Array>(arr: T, per: number): T => {
    const out = new (arr.constructor as new (n: number) => T)(arr.length);
    for (let i = 0; i < kept.length; i++) for (let c = 0; c < per; c++) out[order[i]! * per + c] = arr[i * per + c]!;
    return out;
  };
  const positionsOrdered = reorder(positions, 3);
  const normalsOrdered = reorder(normals, 2);
  const regionsOrdered = reorder(regions, REGION_COUNT);
  const indicesOrdered = Uint16Array.from(indices, (t) => order[t]!);
  // landmarks (the +x side): found by looking at the finished field from the front, so each lies where the surface is at that height and width
  const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
  const front = (x: number, y: number): P3 => {
    let z = 0.6;
    while (z > -0.5 && field([x, y, z]) > 0) z -= 0.01;
    let [lo, hi] = [z, z + 0.01];
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2;
      if (field([x, y, m]) > 0) hi = m;
      else lo = m;
    }
    return [x, y, (lo + hi) / 2];
  };
  const lm = (x: number, y: number): Landmark => {
    const p = front(x, y);
    return { p: p.map(r4) as P3, n: normalAt(p).map(r4) as P3 };
  };
  const smile: P3[] = [];
  for (let i = 0; i <= 8; i++) {
    const x = ((i / 8) * 2 - 1) * 0.056; // as wide as the wider mouth area (+12%)
    smile.push(front(x, 0.567 + 1.92 * x * x + 573 * x ** 4).map(r4) as P3); // a shallow smile whose ends turn up a little: soft mouth corners
  }
  const brow: Landmark[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const [a, b] = [BROW_ARC.inner, BROW_ARC.outer];
    brow.push(lm(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + BROW_ARC.rise * 4 * t * (1 - t))); // on the forehead, with its normal
  }
  const earSurface = project([EAR.c[0] + 0.0, EAR.c[1] + 0.05, EAR.c[2] + 0.1]);
  return {
    positions: positionsOrdered, indices: indicesOrdered, normals: normalsOrdered, regions: regionsOrdered,
    landmarks: {
      eye: eyeLandmark, // the skin level at the eye: the eyeball is placed from here
      nose: lm(0, 0.655),
      smile,
      ear: { p: earSurface.map(r4) as P3, n: normalAt(earSurface).map(r4) as P3 },
      brow,
    },
  };
}

// ---- payload: zigzag varints of the position deltas, the index deltas, the octahedral normals and the sparse region weights; base64 ----
const zig = (v: number): number => (v < 0 ? -2 * v - 1 : 2 * v);
function pushVar(out: number[], v: number): void {
  let n = zig(v);
  while (n >= 128) {
    out.push((n & 127) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
}
export function encodeBaked(b: Baked): { bytes: Uint8Array; b64: string } {
  const out: number[] = [];
  const nv = b.positions.length / 3;
  const nt = b.indices.length / 3;
  pushVar(out, nv);
  pushVar(out, nt);
  // The position deltas and the index offsets (most of them small) are 4-bit varints: 3 value bits and a continuation bit per nibble, two nibbles per byte
  // (high first), zigzag as the byte varints; the section is padded to a whole byte.
  const nib: number[] = [];
  const pushNib = (v: number): void => {
    let n = zig(v);
    while (n >= 8) {
      nib.push((n & 7) | 8);
      n = Math.floor(n / 8);
    }
    nib.push(n);
  };
  const prev = [0, 0, 0];
  for (let i = 0; i < nv; i++) {
    for (let a = 0; a < 3; a++) {
      pushNib(b.positions[i * 3 + a]! - prev[a]!);
      prev[a] = b.positions[i * 3 + a]!;
    }
  }
  let hw = -1; // high-water mark: each index is stored as how far below (the highest index so far + 1) it is; a new vertex is 0
  for (const t of b.indices) {
    pushNib(hw + 1 - t);
    if (t > hw) hw = t;
  }
  if (nib.length % 2 === 1) nib.push(0);
  for (let i = 0; i < nib.length; i += 2) out.push(nib[i]! * 16 + nib[i + 1]!);
  for (const v of b.normals) out.push(v & 255);
  for (let c = 0; c < REGION_COUNT; c++) {
    const entries: [number, number][] = [];
    for (let i = 0; i < nv; i++) if (b.regions[i * REGION_COUNT + c]! > 0) entries.push([i, b.regions[i * REGION_COUNT + c]!]);
    pushVar(out, entries.length);
    let last = 0;
    for (const [i, v] of entries) {
      // the gap to the previous entry, doubled, plus 1 when the weight is full (255, then no weight byte follows); the varints are zigzag, so the doubled gap
      // is stored as a non-negative number
      pushVar(out, (i - last) * 2 + (v === 255 ? 1 : 0));
      if (v !== 255) out.push(v);
      last = i;
    }
  }
  const bytes = Uint8Array.from(out);
  return { bytes, b64: Buffer.from(bytes).toString('base64') };
}

// The generated data module (exactly what scripts/bake-bear-mesh.ts writes).
export function bakedModule(b64: string, landmarks: Baked['landmarks']): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 120) lines.push(`  '${b64.slice(i, i + 120)}',`);
  const pt = (v: P3): string => `[${v.join(', ')}]`;
  return [
    '// GENERATED by scripts/bake-bear-mesh.ts from the recipe in scripts/bear-bake.ts. Do not edit; run `node scripts/bake-bear-mesh.ts` to rebuild.',
    '// The baked plush bear: positions (1 / 512 u), triangle indices, octahedral normals and the ear / inner ear / muzzle colour regions, in base64, and the',
    '// landmark points of the eyes, the nose, the smile and the brows (the +x side; the -x side mirrors x).',
    'export const BEAR_MESH_B64: string = [',
    ...lines,
    "].join('');",
    '',
    'export const BEAR_LANDMARKS: {',
    '  eye: { p: [number, number, number]; n: [number, number, number] };',
    '  nose: { p: [number, number, number]; n: [number, number, number] };',
    '  ear: { p: [number, number, number]; n: [number, number, number] };',
    '  smile: [number, number, number][];',
    '  brow: { p: [number, number, number]; n: [number, number, number] }[];',
    '} = {',
    `  eye: { p: ${pt(landmarks.eye.p)}, n: ${pt(landmarks.eye.n)} },`,
    `  nose: { p: ${pt(landmarks.nose.p)}, n: ${pt(landmarks.nose.n)} },`,
    `  ear: { p: ${pt(landmarks.ear.p)}, n: ${pt(landmarks.ear.n)} },`,
    `  smile: [${landmarks.smile.map(pt).join(', ')}],`,
    `  brow: [${landmarks.brow.map((l) => `{ p: ${pt(l.p)}, n: ${pt(l.n)} }`).join(', ')}],`,
    '};',
    '',
  ].join('\n');
}
