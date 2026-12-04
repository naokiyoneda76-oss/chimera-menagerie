// fresh-raven/raven.js
// Raven modelled only from the supplied reference picture of the raven.
//
// Core design ("neck-to-beak spine"): the dark head, neck ruff and the heavy
// hooked beak are swept from ONE curved Catmull-Rom spine that runs from the
// chest up through the head and out along the upper mandible, with the radius
// shrinking from the head (0.6) to the beak tip (0.03). The lower mandible is a
// second short tube grown from the same head. The tan belly is a separate
// large ellipsoid that the chest tube sinks into; wings are flat tubes and the
// tail / legs / toes are tubes. The model faces +z; the first camera turns it
// to the right like the reference (3/4 view).
import { Field, hexToLinear } from '../fresh-common/field.js';
import { spine, shapes, smoothstep, mix3 } from '../fresh-common/surface.js';
import { assemble, addEye, addDecal, addFrontDecal } from '../fresh-common/parts.js';

const CHAR = 0x4a4143;
const BEAK = 0x4e4749;
const BEAK_LOW = 0x3d3739;
const BELLY = 0xc29a63;
const WING = 0x7a5242;
const FOOT = 0x453c3f;

export function define() {
  const field = new Field({ k: 17 });
  field.ellipsoid([0, 0.97, -0.05], [0.96, 0.88, 0.92], BELLY, { tag: 'belly' });
  // chest -> head -> upper beak: one spine
  const sp = spine([
    [0, 1.55, 0.0, 0.62],
    [0, 1.95, 0.1, 0.78],
    [0, 2.36, 0.1, 0.7],
    [0, 2.4, 0.5, 0.32],
    [0, 2.32, 0.98, 0.25],
    [0, 2.14, 1.42, 0.14],
    [0, 1.86, 1.68, 0.035],
  ], 70);
  field.tube(sp.pts, sp.rad, CHAR, { tag: 'neck-head-beak' });
  // upper beak is squeezed sideways; lower mandible
  const low = spine([[0, 2.12, 0.35, 0.17], [0, 2.0, 0.8, 0.14], [0, 1.9, 1.3, 0.06]], 16);
  field.tube(low.pts, low.rad, BEAK_LOW);
  field.ellipsoid([0, 2.4, -0.1], [0.8, 0.58, 0.62], CHAR); // back of head
  for (const s of [-1, 1]) {
    const w = spine([[s * 0.9, 1.55, 0.05, 0.24], [s * 1.02, 1.0, -0.15, 0.29], [s * 0.9, 0.45, -0.4, 0.2], [s * 0.72, 0.15, -0.62, 0.1]], 24);
    field.tube(w.pts, w.rad, WING, { flat: { n: [1, 0, 0], c: [s * 1.0, 0, 0], s: 0.5 } });
    // leg and toes
    field.tube([[s * 0.4, 0.35, 0.15], [s * 0.4, 0.12, 0.35]], [0.13, 0.12], FOOT);
    for (const dx of [-0.2, 0, 0.2]) field.tube([[s * 0.4, 0.07, 0.35], [s * 0.4 + dx, 0.06, 0.78]], [0.085, 0.07], FOOT);
    field.tube([[s * 0.4, 0.07, 0.3], [s * 0.4, 0.06, 0.0]], [0.08, 0.06], FOOT);
  }
  field.tube([[0, 0.8, -0.8], [0, 0.5, -1.05], [0, 0.32, -1.15]], [0.32, 0.22, 0.12], CHAR, { flat: { n: [1, 0, 0], c: [0, 0, 0], s: 0.45 } });

  return {
    field,
    voxel: 0.022,
    colorize(mesh) {
      // the back is brown like the wings, the belly stays tan
      const P = mesh.positions, C = mesh.colors;
      const back = hexToLinear(0x6f4a3c);
      for (let i = 0; i < P.length; i += 3) {
        const w = smoothstep(0.05, -0.4, P[i + 2]) * smoothstep(1.9, 1.5, P[i + 1]);
        if (w > 0) {
          const m = mix3([C[i], C[i + 1], C[i + 2]], back, w * 0.9);
          C[i] = m[0]; C[i + 1] = m[1]; C[i + 2] = m[2];
        }
      }
    },
    details(g, f) {
      // eyes at the side-front of the head
      for (const s of [-1, 1]) {
        const a = s * 0.95; // azimuth from +z
        const c = [0, 2.55, 0.08];
        const h = f.hit([c[0] + Math.sin(a) * 4, c[1], c[2] + Math.cos(a) * 4], [-Math.sin(a), 0, -Math.cos(a)], 8);
        if (!h) continue;
        addEye(g, f, { c: h.p, n: h.n, rx: 0.13, ry: 0.13, irisR: 0.09, pupilR: 0.05, look: [s * 0.05, -0.02], sclera: 0xe5c892, iris: 0x34201a, pupil: 0x100b0a, lidColor: 0x2f2628, s: 1.0 });
        // heavy brow above the eye
        const hb = f.hit([c[0] + Math.sin(a - s * 0.0) * 4, c[1] + 0.2, c[2] + Math.cos(a) * 4], [-Math.sin(a), 0, -Math.cos(a)], 8);
        if (hb) addDecal(g, f, { c: hb.p, n: hb.n, rx: 0.2, ry: 0.07, shape: shapes.leaf, color: 0x3a3234, base: 0.004, lift: 0.03, rot: s * 0.25 });
      }
      // neck ruff: scalloped overlapping dark leaves pointing down, two rows
      const rows = [
        { y: 1.62, n: 11, R: 0.0, rx: 0.2, ry: 0.14 },
        { y: 1.82, n: 11, R: 0.0, rx: 0.2, ry: 0.14 },
      ];
      rows.forEach((row, ri) => {
        for (let i = 0; i < row.n; i++) {
          const a = ((i + ri * 0.5) / row.n) * Math.PI * 2;
          const h = f.hit([Math.sin(a) * 5, row.y, 0.1 + Math.cos(a) * 5], [-Math.sin(a), 0, -Math.cos(a)], 10);
          if (!h) continue;
          addDecal(g, f, { c: h.p, n: h.n, rx: row.rx, ry: row.ry, shape: shapes.leaf, color: ri ? 0x4f4648 : 0x453d3f, base: 0.004 + ri * 0.004, lift: 0.02, rot: Math.PI / 2, up: [0, 1, 0] });
        }
      });
      // wing feathers: overlapping rows of leaves on the folded wings
      const cols = [0x86594a, 0x6e4739, 0x94705d];
      for (const s of [-1, 1]) {
        let k = 0;
        for (const [y, z, l] of [[1.55, 0.1, 0.22], [1.3, 0.05, 0.27], [1.05, -0.05, 0.3], [0.8, -0.18, 0.3], [0.55, -0.32, 0.27], [0.35, -0.5, 0.22]]) {
          for (const dz of [-0.12, 0.1]) {
            const h = f.hit([s * 4, y, z + dz], [-s, 0, 0], 8);
            if (!h) continue;
            addDecal(g, f, { c: h.p, n: h.n, rx: l, ry: l * 0.48, shape: shapes.drop, color: cols[k++ % 3], base: 0.004 + 0.002 * (k % 3), lift: 0.016, rot: Math.PI / 2 });
          }
        }
      }
      // back: rows of overlapping brown-charcoal scales
      let q = 0;
      for (let y = 1.5; y > 0.4; y -= 0.24) {
        const off = (q++ % 2) * 0.15;
        for (let x = -0.8 + off; x < 0.85; x += 0.3) {
          const h = f.hit([x, y, -6], [0, 0, 1], 12);
          if (h) addDecal(g, f, { c: h.p, n: h.n, rx: 0.2, ry: 0.15, shape: shapes.drop, color: q % 2 ? 0x7d5545 : 0x6a4739, base: 0.004, lift: 0.014, rot: Math.PI / 2 });
        }
      }
      // nostril
      for (const s of [-1, 1]) {
        const h = f.hit([s * 4, 2.36, 0.62], [-s, 0, 0], 8);
        if (h) addDecal(g, f, { c: h.p, n: h.n, rx: 0.05, ry: 0.03, color: 0x2d2628, base: 0.002, lift: 0.006, rot: -0.3 });
      }
    },
  };
}

export function build() {
  return assemble(define());
}

export const view = { turn: 0.95, elevation: 0.05, target: [0, 1.45, 0.1], fit: [3.7, 3.3], shadow: 4.0 };
