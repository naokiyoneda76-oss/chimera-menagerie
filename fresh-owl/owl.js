// fresh-owl/owl.js
// Owl modelled only from the supplied reference picture of the owl.
//
// Core design ("round egg + tuft spines"): head and body are ONE almost
// spherical egg made of two overlapping flattened ellipsoids (belly bulge and
// head dome) fused by the smooth union, so there is no neck at all.
// Ear tufts are flat tapered tubes whose first spine point is buried in the
// crown, wings are flat tubes lying along the flanks, and the feet are small
// ellipsoid pads with toe lobes, all merged by the same smooth union. Face
// disc, belly cream, brow streaks, chest scallops and spots are felt-like
// appliqué decals (surface detail) projected on the finished skin.
import * as THREE from 'three';
import { Field, hexToLinear } from '../fresh-common/field.js';
import { spine, smoothstep, mix3, shapes } from '../fresh-common/surface.js';
import { assemble, addEye, addDecal, addFrontDecal, addSolid, clay } from '../fresh-common/parts.js';

const BROWN = 0xa4693f;
const DARK = 0x5a3a2c;
const TAN = 0xd29a5e;
const CREAM = 0xe2c396;
const FACE = 0xecd3a8;
const FOOT = 0x5b4033;

export function define() {
  const field = new Field({ k: 17 });
  // egg core: two overlapping flattened ellipsoids (lower belly bulge + narrower head dome)
  // blended by the exponential smooth union into one continuous egg surface
  field.ellipsoid([0, 1.24, 0], [1.22, 1.22, 1.08], BROWN, { tag: 'egg-belly' });
  field.ellipsoid([0, 1.62, 0], [1.05, 1.02, 0.93], BROWN, { tag: 'egg-head' });
  for (const s of [-1, 1]) {
    // ear tufts: dark outer plume + tan inner plume, both flat
    const t1 = spine([[s * 0.45, 2.4, -0.05, 0.3], [s * 0.78, 2.68, 0.0, 0.26], [s * 1.0, 2.92, 0.05, 0.1]], 16);
    field.tube(t1.pts, t1.rad, DARK, { flat: { n: [0, 0, 1], c: [0, 0, 0], s: 0.4 } });
    const t2 = spine([[s * 0.5, 2.42, 0.14, 0.1], [s * 0.78, 2.68, 0.18, 0.1], [s * 0.96, 2.86, 0.19, 0.04]], 16);
    field.tube(t2.pts, t2.rad, TAN, { flat: { n: [0, 0, 1], c: [0, 0, 0], s: 0.4 } });
    // wing plates along the flank
    const w = spine([[s * 1.08, 1.85, 0.1, 0.26], [s * 1.24, 1.25, -0.02, 0.32], [s * 1.1, 0.6, -0.22, 0.24], [s * 0.9, 0.3, -0.4, 0.1]], 22);
    field.tube(w.pts, w.rad, DARK, { flat: { n: [1, 0, 0], c: [s * 1.2, 0, 0], s: 0.55 } });
    // feet
    const fx = s * 0.5;
    field.ellipsoid([fx, 0.12, 0.62], [0.3, 0.12, 0.2], FOOT);
    for (const dx of [-0.17, 0, 0.17]) field.sphere([fx + dx, 0.09, 0.8 - Math.abs(dx) * 0.3], 0.09, FOOT);
  }

  const cream = hexToLinear(CREAM);
  return {
    field,
    voxel: 0.024,
    colorize(mesh) {
      const P = mesh.positions, C = mesh.colors;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        if (z < 0.05 || y < 0.3) continue;
        const e = Math.hypot(x / 1.0, (y - 0.78) / 0.86);
        const w = 1 - smoothstep(0.97, 1.03, e);
        const near = Math.abs(x) > 1.0 ? 0 : 1; // wings stay dark
        if (w > 0 && near) {
          const m = mix3([C[i], C[i + 1], C[i + 2]], cream, w);
          C[i] = m[0]; C[i + 1] = m[1]; C[i + 2] = m[2];
        }
      }
    },
    details(g, f) {
      // face disc (two scalloped lobes) + bridge
      for (const s of [-1, 1]) {
        addFrontDecal(g, f, s * 0.4, 1.9, { rx: 0.56, ry: 0.58, shape: shapes.scallop(9, 0.05), color: FACE, base: 0.004, lift: 0.02, rot: 0.3 * s });
      }
      addFrontDecal(g, f, 0, 1.78, { rx: 0.28, ry: 0.4, color: FACE, base: 0.004, lift: 0.018 });
      // dark brow streaks from tuft to face centre
      for (const s of [-1, 1]) {
        addFrontDecal(g, f, s * 0.46, 2.3, { rx: 0.36, ry: 0.075, shape: shapes.leaf, color: DARK, base: 0.02, lift: 0.014, rot: -s * 0.33 });
      }
      // eyes: orange discs with dark ring
      for (const s of [-1, 1]) {
        const h = f.frontAt(s * 0.37, 1.92);
        addEye(g, f, { c: h.p, n: h.n, rx: 0.3, ry: 0.3, irisR: 0.145, pupilR: 0.14, look: [0, 0], sclera: 0xee7d1a, iris: 0x19110d, pupil: 0x19110d, lidColor: 0x4a2c1a, s: 1.2 });
      }
      // beak
      const b = f.frontAt(0.0, 1.7);
      const geo = new THREE.ConeGeometry(0.1, 0.26, 4);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0, 0.13);
      addSolid(g, geo, 0x6d655c, [b.p[0] + b.n[0] * 0.03, b.p[1] + b.n[1] * 0.03 + 0.02, b.p[2] + b.n[2] * 0.03], [0, -0.45, 1], [1, 1.1, 1]);
      // crown spots
      for (const [x, y, r] of [[0, 2.58, 0.075], [-0.2, 2.5, 0.065], [0.2, 2.5, 0.065], [-0.08, 2.4, 0.06], [0.1, 2.38, 0.06], [-0.3, 2.62, 0.05], [0.3, 2.62, 0.05]]) {
        addFrontDecal(g, f, x, y, { rx: r * 0.8, ry: r * 1.1, shape: shapes.drop, color: DARK, base: 0.003, lift: 0.012, rot: -Math.PI / 2 });
      }
      // chest scallops: two rows of cream leaves pointing down
      for (const [x, y] of [[-0.55, 1.42], [-0.28, 1.34], [0, 1.3], [0.28, 1.34], [0.55, 1.42], [-0.4, 1.12], [0, 1.08], [0.4, 1.12]]) {
        addFrontDecal(g, f, x, y, { rx: 0.2, ry: 0.15, shape: shapes.leaf, color: 0xf3e2bd, base: 0.004, lift: 0.018, rot: Math.PI / 2 });
      }
      // belly spots
      for (const [x, y, rot, l] of [[-0.56, 1.0, 0.25, 0.2], [-0.26, 0.95, 0.1, 0.2], [0.05, 0.8, 0, 0.26], [0.3, 0.9, -0.1, 0.2], [0.6, 1.0, -0.25, 0.2], [0.85, 0.75, -0.2, 0.14], [-0.77, 0.6, 0.3, 0.16], [-0.5, 0.58, 0.15, 0.17], [-0.26, 0.35, 0.05, 0.2], [0.28, 0.32, -0.05, 0.2], [0.6, 0.52, -0.2, 0.18]]) {
        addFrontDecal(g, f, x, y, { rx: l, ry: l * 0.42, shape: shapes.leaf, color: 0xa8744d, base: 0.003, lift: 0.012, rot: Math.PI / 2 + rot });
      }
      // back feathers: overlapping scale rows seen from behind
      let q = 0;
      for (let y = 2.05; y > 0.5; y -= 0.3) {
        const off = (q++ % 2) * 0.2;
        for (let x = -0.9 + off; x < 0.95; x += 0.4) {
          const h = f.hit([x, y, -6], [0, 0, 1], 12);
          if (!h) continue;
          addDecal(g, f, { c: h.p, n: h.n, rx: 0.2, ry: 0.15, shape: shapes.leaf, color: q % 2 ? 0x8e5a36 : 0xb98050, base: 0.004, lift: 0.014, rot: Math.PI / 2 });
        }
      }
      // wing feathers (alternating dark / tan leaves hanging down)
      for (const s of [-1, 1]) {
        let k = 0;
        for (const [y, z, l] of [[1.75, 0.15, 0.2], [1.5, 0.12, 0.24], [1.25, 0.06, 0.26], [1.0, 0.0, 0.28], [0.75, -0.1, 0.26], [0.5, -0.25, 0.22]]) {
          for (const dz of [-0.1, 0.12]) {
            const h = f.hit([s * 4, y, z + dz], [-s, 0, 0], 8);
            if (!h) continue;
            addDecal(g, f, { c: h.p, n: h.n, up: [0, 1, 0], rx: l, ry: l * 0.5, shape: shapes.drop, color: (k++ % 2 ? 0x4d3328 : TAN), base: 0.004 + 0.003 * k * 0.1, lift: 0.014, rot: Math.PI / 2 });
          }
        }
      }
    },
  };
}

export function build() {
  return assemble(define());
}

export const view = { turn: 0, elevation: 0.04, target: [0, 1.5, 0], fit: [3.6, 3.0], shadow: 4.2 };
