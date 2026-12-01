// fresh-butterfly/butterfly.js
// Butterfly modelled only from the supplied reference picture of the butterfly.
//
// Core design ("two-lobe body + wing plates + antenna spines"): the squat body
// and the big round head are two overlapping ellipsoids whose cheeks, nose,
// arm mittens and leaf collar are more field primitives; the collar is a ring
// of flattened petal ellipsoids merged into the neck. Each antenna is one
// tapered tube on its own spine ending in an orange club that is part of the
// same surface. Each wing is a union of a large fore-lobe and a smaller
// hind-lobe (thin puffy ellipsoids swept back in a V), so the outline is one
// continuous plate. Orange cells and cream dots are appliqué decals on both
// faces of every wing.
import { Field, hexToLinear } from '../fresh-common/field.js';
import { spine, smoothstep, mix3, shapes } from '../fresh-common/surface.js';
import { assemble, addEye, addDecal, addFrontDecal, addFrontStroke } from '../fresh-common/parts.js';

const OLIVE = 0x9a9a45;
const TAN = 0xdcb985;
const FACE = 0xe8a25a;
const BROWN = 0x6b3f2d;
const WINGB = 0x6e4030;
const ORANGE = 0xe8892a;
const CREAMD = 0xf2dcae;
const LEG = 0xa0613f;
const LEAF = 0x9fa04b;

const PSI = 0.55; // wing sweep

function wingAxes(s) {
  const psi = s * PSI;
  return {
    xa: [Math.cos(psi), 0, -Math.sin(psi)],
    ya: [0, 1, 0],
    na: [Math.sin(psi), 0, Math.cos(psi)],
  };
}
const WING_C = (s) => [s * 1.02, 1.55, -0.38];
const HIND_C = (s) => [s * 1.08, 0.98, -0.55];

export function define() {
  const field = new Field({ k: 22 });
  field.ellipsoid([0, 0.74, 0], [0.9, 0.55, 0.8], OLIVE, { tag: 'body' });
  field.ellipsoid([0, 1.88, 0.1], [0.78, 0.58, 0.62], FACE, { tag: 'head' });
  for (const s of [-1, 1]) {
    field.ellipsoid([s * 0.52, 1.68, 0.4], [0.3, 0.26, 0.28], FACE); // cheeks
    // petal collar mid-way around the neck is added below
    field.ellipsoid([s * 0.38, 1.0, 0.72], [0.3, 0.24, 0.2], 0xa3a34b, { rot: [0.2, 0, -s * 0.3] }); // mittens
    field.ellipsoid([s * 0.43, 0.17, 0.3], [0.25, 0.18, 0.25], LEG); // feet
    // antenna: spine + club
    const a = spine([[s * 0.2, 2.35, 0.0, 0.07], [s * 0.34, 2.68, -0.02, 0.055], [s * 0.55, 2.86, -0.02, 0.05]], 20);
    field.tube(a.pts, a.rad, BROWN);
    field.ellipsoid([s * 0.73, 2.8, -0.02], [0.22, 0.14, 0.12], ORANGE, { rot: [0, 0, s * 0.3] });
    // wings: fore lobe + hind lobe, swept back
    const psi = s * PSI;
    field.ellipsoid(WING_C(s), [0.56, 0.6, 0.085], WINGB, { rot: [0, psi, -s * 0.3], tag: 'wing' });
    field.ellipsoid(HIND_C(s), [0.4, 0.38, 0.08], WINGB, { rot: [0, psi, 0], tag: 'wing' });
  }
  field.sphere([0, 1.72, 0.66], 0.09, FACE); // nose bump
  field.ellipsoid([0, 1.3, 0.05], [0.66, 0.2, 0.6], OLIVE); // neck seat for the head
  const tan = hexToLinear(TAN);
  const brown = hexToLinear(BROWN);
  return {
    field,
    voxel: 0.021,
    colorize(mesh) {
      const P = mesh.positions, C = mesh.colors;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        let col = [C[i], C[i + 1], C[i + 2]];
        if (z > 0.25 && y < 1.2 && y > 0.18 && Math.abs(x) < 1.0) {
          const e = Math.hypot(x / 0.6, (y - 0.7) / 0.5);
          col = mix3(col, tan, 1 - smoothstep(0.97, 1.03, e));
        }
        // brown crown cap + centre stripe on the head
        if (y > 1.45 && Math.hypot(x / 0.9, (y - 1.9) / 0.75, (z - 0.1) / 0.8) < 1.0) {
          const cap = smoothstep(2.1, 2.24, y);
          const front = smoothstep(-0.05, 0.2, z);
          const stripe = front * (1 - smoothstep(0.07, 0.13, Math.abs(x))) * smoothstep(1.82, 2.05, y);
          const side = smoothstep(0.7, 0.76, Math.abs(x)) * smoothstep(1.8, 2.0, y) * front * 0.9;
          col = mix3(col, brown, Math.max(cap, stripe, side));
        }
        C[i] = col[0]; C[i + 1] = col[1]; C[i + 2] = col[2];
      }
    },
    details(g, f) {
      // leaf collar: big overlapping felt petals around the neck
      for (let i = 0; i < 11; i++) {
        const a = ((i + 0.5) / 11) * Math.PI * 2;
        const h = f.hit([Math.sin(a) * 5, 1.17, Math.cos(a) * 5], [-Math.sin(a), 0, -Math.cos(a)], 10);
        if (h) addDecal(g, f, { c: h.p, n: h.n, rx: 0.27, ry: 0.19, shape: shapes.leaf, color: i % 2 ? 0x9fa04b : 0xa7a853, base: 0.01, lift: 0.04, rot: Math.PI / 2, up: [0, 1, 0] });
      }
      // eyes
      for (const s of [-1, 1]) {
        const h = f.frontAt(s * 0.34, 1.86);
        addEye(g, f, { c: h.p, n: h.n, rx: 0.165, ry: 0.175, irisR: 0.125, pupilR: 0.06, look: [0.08, 0], sclera: 0xf6e6c4, iris: 0x4a2a1a, pupil: 0x1a0f0b, lidColor: 0x4a2c1c, s: 1.0 });
        addFrontDecal(g, f, s * 0.58, 1.58, { rx: 0.17, ry: 0.13, color: 0xe27f3b, base: 0.003, lift: 0.006 });
      }
      addFrontStroke(g, f, [[-0.5, 2.1], [-0.36, 2.15], [-0.2, 2.12]], { radius: 0.014, color: 0x5a3322 });
      addFrontStroke(g, f, [[0.2, 2.12], [0.36, 2.15], [0.5, 2.1]], { radius: 0.014, color: 0x5a3322 });
      // mouth
      addFrontDecal(g, f, 0.05, 1.46, { rx: 0.13, ry: 0.09, shape: shapes.smile, color: 0xb5483f, base: 0.006, lift: 0.014 });
      addFrontDecal(g, f, 0.05, 1.43, { rx: 0.05, ry: 0.03, color: 0xe58b82, base: 0.014, lift: 0.006 });
      // crown leaves and dots
      for (const [x, y, rot, l] of [[-0.22, 2.3, -0.5, 0.11], [0.22, 2.3, 0.5, 0.11], [0, 2.36, 0, 0.11], [-0.4, 2.12, -0.9, 0.09], [0.4, 2.12, 0.9, 0.09]]) {
        const h = f.frontAt(x, y);
        if (h) addDecal(g, f, { c: h.p, n: h.n, rx: l, ry: l * 0.5, shape: shapes.leaf, color: 0xeb9a3e, base: 0.003, lift: 0.01, rot: Math.PI / 2 + rot });
      }
      for (const [x, y] of [[-0.55, 2.2], [0.55, 2.2], [-0.35, 2.3], [0.35, 2.3], [-0.64, 2.02], [0.64, 2.02]]) {
        const h = f.frontAt(x, y);
        if (h) addDecal(g, f, { c: h.p, n: h.n, rx: 0.04, ry: 0.035, color: CREAMD, base: 0.003, lift: 0.008, rings: 3, segs: 14 });
      }
      // body flank spots
      for (const [s, y, z] of [[-1, 1.0, 0.3], [-1, 0.7, 0.36], [-1, 0.4, 0.34], [1, 0.85, 0.34], [1, 0.52, 0.36]]) {
        const h = f.hit([s * 4, y, z], [-s, 0, 0], 8);
        if (h) addDecal(g, f, { c: h.p, n: h.n, rx: 0.17, ry: 0.1, color: 0xa88a56, base: 0.003, lift: 0.01, rot: Math.PI / 2 + s * 0.2 });
      }
      // wing pattern, both faces of each wing
      for (const s of [-1, 1]) {
        const ax = wingAxes(s);
        const place = (C0, u, v, face, o) => {
          const u2 = u * s; // u: outward distance
          const cx = C0[0] + ax.xa[0] * u2 + ax.na[0] * face * 0.12;
          const cy = C0[1] + v;
          const cz = C0[2] + ax.xa[2] * u2 + ax.na[2] * face * 0.12;
          const nrm = ax.na.map((q) => q * face);
          const rotz = s * face * (o.ang || 0);
          addDecal(g, f, { c: [cx, cy, cz], n: nrm, up: [0, 1, 0], rot: rotz, ...o });
        };
        for (const face of [1, -1]) {
          // forewing orange cells (u outward, v up), fan from the base
          const cells = [[0.14, 0.4, 0.2, 0.07, 1.3], [0.28, 0.3, 0.25, 0.085, 0.85], [0.3, 0.1, 0.27, 0.09, 0.4], [0.28, -0.1, 0.25, 0.085, 0.0], [0.2, -0.3, 0.2, 0.07, -0.5]];
          for (const [u, v, l, w, ang] of cells) place(WING_C(s), u, v, face, { rx: l, ry: w, shape: shapes.leaf, color: ORANGE, base: 0.004, lift: 0.012, ang });
          const cells2 = [[0.2, 0.0, 0.2, 0.075, 0.3], [0.2, -0.17, 0.17, 0.06, -0.2]];
          for (const [u, v, l, w, ang] of cells2) place(HIND_C(s), u, v, face, { rx: l, ry: w, shape: shapes.leaf, color: ORANGE, base: 0.004, lift: 0.012, ang });
          // cream dots along the margin
          for (let d = 0; d < 9; d++) {
            const phi = (-70 + d * 20) * Math.PI / 180;
            place(WING_C(s), 0.47 * Math.cos(phi), 0.52 * Math.sin(phi), face, { rx: 0.036, ry: 0.036, color: CREAMD, base: 0.004, lift: 0.01, rings: 3, segs: 14 });
          }
          for (let d = 0; d < 6; d++) {
            const phi = (-130 + d * 25) * Math.PI / 180;
            place(HIND_C(s), 0.34 * Math.cos(phi), 0.32 * Math.sin(phi), face, { rx: 0.032, ry: 0.032, color: CREAMD, base: 0.004, lift: 0.01, rings: 3, segs: 14 });
          }
        }
      }
    },
  };
}

export function build() {
  return assemble(define());
}

export const view = { turn: 0.32, elevation: 0.05, target: [0, 1.5, 0], fit: [3.5, 5.2], shadow: 4.0 };
