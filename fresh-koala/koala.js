// fresh-koala/koala.js
// Koala modelled only from the supplied reference picture of the koala.
//
// Core design ("egg spine + cloud ears"): the body and head are one tapered
// tube along a vertical Catmull-Rom spine (wide belly -> narrow crown). Each
// big ear is a thick disc whose rim is a ring of overlapping puff spheres, all
// in the same implicit field, so the scalloped fluffy edge is one continuous
// surface that melts into the head. The big nose is one more field primitive.
import { Field } from '../fresh-common/field.js';
import { spine, smoothstep, mix3, shapes } from '../fresh-common/surface.js';
import { hexToLinear } from '../fresh-common/field.js';
import { assemble, addEye, addFrontStroke, addFrontDecal } from '../fresh-common/parts.js';

const GREY = 0xa39a98;
const EAR = 0xada3a1;
const NOSE = 0x4f3d3a;
const CREAM = 0xecd9ae;

export function define() {
  const field = new Field({ k: 18 });
  const sp = spine([[0, 1.1, 0, 1.07], [0, 1.55, 0, 1.0], [0, 1.98, 0, 0.74]], 28);
  field.tube(sp.pts, sp.rad, GREY, { flat: { n: [0, 0, 1], c: [0, 0, 0], s: 0.9 }, tag: 'egg' });
  for (const s of [-1, 1]) {
    const yaw = -s * 0.38;
    field.ellipsoid([s * 0.88, 2.4, -0.1], [0.5, 0.5, 0.2], EAR, { rot: [0, yaw, 0] });
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const lx = Math.cos(a) * 0.46, ly = Math.sin(a) * 0.46;
      // rotate local x about y by yaw
      const wx = lx * Math.cos(yaw), wz = -lx * Math.sin(yaw);
      if (ly < -0.3 && Math.abs(lx) < 0.3) continue; // keep the lower join with the head clean
      field.sphere([s * 0.88 + wx, 2.4 + ly, -0.1 + wz], 0.21, EAR);
    }
  }
  field.ellipsoid([0.01, 2.06, 0.8], [0.27, 0.33, 0.24], NOSE);
  const armPts = [];
  for (const s of [-1, 1]) {
    const a = spine([[s * 0.95, 1.5, 0.45, 0.19], [s * 0.78, 1.28, 0.8, 0.21], [s * 0.58, 1.06, 0.95, 0.2]], 20);
    field.tube(a.pts, a.rad, GREY);
    a.pts.forEach((p, i) => armPts.push([p, a.rad[i]]));
    field.tube([[s * 0.5, 0.5, 0.25], [s * 0.5, 0.2, 0.3]], [0.25, 0.24], GREY);
  }
  const cream = hexToLinear(CREAM);
  return {
    field,
    voxel: 0.023,
    colorize(mesh) {
      const P = mesh.positions, C = mesh.colors;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        if (z < 0.1) continue;
        const e = Math.hypot(x / 0.77, (y - 0.95) / 0.57);
        let w = 1 - smoothstep(0.985, 1.015, e);
        for (const [p, r] of armPts) {
          const d = Math.hypot(x - p[0], y - p[1], z - p[2]) / r;
          if (d < 1.4) w = Math.min(w, smoothstep(1.1, 1.3, d));
        }
        if (w > 0) {
          const m = mix3([C[i], C[i + 1], C[i + 2]], cream, w);
          C[i] = m[0]; C[i + 1] = m[1]; C[i + 2] = m[2];
        }
      }
    },
    details(g, f) {
      for (const s of [-1, 1]) {
        const ear = f.frontAt(s * 0.88, 2.4);
        addFrontDecal(g, f, s * 0.88, 2.4, { rx: 0.33, ry: 0.36, shape: shapes.scallop(7, 0.09), color: CREAM, base: 0.004, lift: 0.014, rot: s * 0.3 });
        const h = f.frontAt(s * 0.44, 2.08);
        addEye(g, f, { c: h.p, n: h.n, rx: 0.105, ry: 0.1, irisR: 0.075, pupilR: 0.04, look: [-0.15, 0.05], sclera: 0xe9d2a2, iris: 0x2c2220, pupil: 0x100b0a, s: 0.9 });
        void ear;
      }
      addFrontStroke(g, f, [[-0.5, 2.34], [-0.4, 2.42], [-0.29, 2.44]], { radius: 0.015, color: 0x4f3d3a });
      addFrontStroke(g, f, [[0.32, 2.42], [0.42, 2.38], [0.5, 2.32]], { radius: 0.015, color: 0x4f3d3a });
      addFrontStroke(g, f, [[-0.14, 1.72], [-0.05, 1.66], [0.06, 1.66], [0.15, 1.73]], { radius: 0.012, color: 0x6b4a40 });
    },
  };
}

export function build() {
  return assemble(define());
}

export const view = { turn: 0, elevation: 0.04, target: [0, 1.4, 0], fit: [3.3, 3.2], shadow: 3.8 };
