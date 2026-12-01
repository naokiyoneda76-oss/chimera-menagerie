// fresh-octopus/octopus.js
// Octopus modelled only from the supplied reference picture of the octopus.
//
// Core design ("hub and eight spines"):
//   * the mantle, neck, belly and two legs are smooth ellipsoids joined by an
//     exponential smooth union;
//   * each of the 8 arms is ONE continuous tapered tube swept along its own
//     Catmull-Rom spine, whose first control point sits inside the neck/mantle.
//     All arm tubes live in the same implicit field as the body, so the arm
//     roots fuse into the body (no collars, no separate arm meshes);
//   * the two outer arms continue the same spine into a closed spiral curl;
//   * cream strip + suckers are placed from the same spine data.
import * as THREE from 'three';
import { Field } from '../fresh-common/field.js';
import { spine, smoothstep, mix3 } from '../fresh-common/surface.js';
import { assemble, addDecal, addEye, addStroke, addSolid, clay } from '../fresh-common/parts.js';
import { hexToLinear } from '../fresh-common/field.js';

const GREEN = 0x4f9a80;
const OCHRE = 0x7a7832;
const CREAM_STRIP = 0xd6b98b;
const SUCKER = 0xeacfa0;

// [x, y, z, radius] control points; `face` = rough direction of the cream underside
const ARMS = [
  { name: 'front-left-outer', face: [0.95, 0, 0.1], ctrl: [[-0.4, 2.0, 0.25, 0.24], [-0.62, 1.72, 0.5, 0.21], [-0.82, 1.38, 0.66, 0.18], [-0.98, 1.05, 0.66, 0.135], [-1.06, 0.85, 0.58, 0.09], [-1.08, 0.72, 0.5, 0.052]] },
  { name: 'front-left-inner', face: [0.95, 0, 0.15], ctrl: [[-0.2, 1.98, 0.45, 0.24], [-0.3, 1.62, 0.82, 0.2], [-0.42, 1.28, 0.95, 0.17], [-0.52, 1.0, 0.9, 0.125], [-0.58, 0.82, 0.8, 0.085], [-0.6, 0.72, 0.72, 0.052]] },
  { name: 'front-right-inner', face: [-0.95, 0, 0.15], ctrl: [[0.2, 1.98, 0.45, 0.24], [0.32, 1.62, 0.82, 0.2], [0.46, 1.28, 0.95, 0.17], [0.58, 1.02, 0.9, 0.125], [0.64, 0.86, 0.8, 0.085], [0.66, 0.78, 0.72, 0.052]] },
  { name: 'front-right-outer', face: [-0.95, 0, 0.1], ctrl: [[0.4, 2.0, 0.25, 0.24], [0.66, 1.74, 0.5, 0.21], [0.95, 1.52, 0.58, 0.18], [1.2, 1.3, 0.5, 0.15], [1.28, 1.08, 0.4, 0.105], [1.22, 0.92, 0.34, 0.065], [1.12, 0.84, 0.3, 0.05]] },
  { name: 'curl-left', curl: true, face: [0.0, -0.5, 0.85], ctrl: [[-0.3, 2.1, 0.0, 0.22], [-0.7, 2.0, 0.05, 0.2], [-1.05, 2.0, 0.05, 0.17], [-1.28, 2.14, 0.05, 0.14], [-1.3, 2.3, 0.05, 0.11], [-1.15, 2.42, 0.05, 0.085], [-0.97, 2.37, 0.05, 0.066], [-0.92, 2.22, 0.05, 0.052], [-1.02, 2.14, 0.05, 0.046]] },
  { name: 'curl-right', curl: true, face: [0.0, -0.5, 0.85], ctrl: [[0.3, 2.1, 0.0, 0.22], [0.7, 2.05, 0.05, 0.2], [1.05, 2.1, 0.05, 0.17], [1.3, 2.28, 0.05, 0.14], [1.35, 2.45, 0.05, 0.1], [1.2, 2.58, 0.05, 0.08], [1.03, 2.53, 0.05, 0.062], [0.98, 2.4, 0.05, 0.05], [1.08, 2.32, 0.05, 0.045]] },
  { name: 'rear-left', face: [0.85, 0, -0.2], ctrl: [[-0.35, 1.95, -0.2, 0.22], [-0.8, 1.78, -0.45, 0.2], [-1.12, 1.52, -0.5, 0.17], [-1.27, 1.25, -0.4, 0.13], [-1.28, 1.05, -0.3, 0.085], [-1.22, 0.95, -0.22, 0.052]] },
  { name: 'rear-right', face: [-0.85, 0, -0.2], ctrl: [[0.35, 1.95, -0.2, 0.22], [0.8, 1.78, -0.45, 0.2], [1.15, 1.55, -0.5, 0.17], [1.38, 1.3, -0.45, 0.13], [1.42, 1.05, -0.35, 0.085], [1.36, 0.92, -0.27, 0.052]] },
];

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function armFrames(arm, samples = 56) {
  const { pts, rad } = spine(arm.ctrl, samples);
  const n = pts.length;
  const out = [];
  let len = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const T = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    // const-face based inner direction
    const d = dot(arm.face, T);
    let inner = norm([arm.face[0] - T[0] * d, arm.face[1] - T[1] * d, arm.face[2] - T[2] * d]);
    if (arm.curl) {
      const p0 = pts[Math.max(0, i - 2)], p1 = pts[i], p2 = pts[Math.min(n - 1, i + 2)];
      const c = [p0[0] - 2 * p1[0] + p2[0], p0[1] - 2 * p1[1] + p2[1], p0[2] - 2 * p1[2] + p2[2]];
      const dc = dot(c, T);
      const cp = [c[0] - T[0] * dc, c[1] - T[1] * dc, c[2] - T[2] * dc];
      if (Math.hypot(...cp) > 1e-4) {
        const w = smoothstep(0.35, 0.6, i / (n - 1));
        inner = norm([0, 1, 2].map((q) => inner[q] * (1 - w) + norm(cp)[q] * w));
      }
    }
    if (i > 0) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    out.push({ p: pts[i], r: rad[i], T, inner, s: len });
  }
  return out;
}

export function define() {
  const field = new Field({ k: 18 });
  // hub: mantle, neck, belly
  field.ellipsoid([-0.04, 2.52, 0], [0.68, 0.62, 0.62], GREEN, { tag: 'mantle' });
  field.ellipsoid([0.0, 1.96, 0.02], [0.52, 0.3, 0.48], GREEN, { tag: 'neck' });
  field.ellipsoid([0.0, 1.02, 0.0], [0.87, 0.78, 0.76], OCHRE, { tag: 'belly' });
  // legs and feet (ochre)
  for (const [x, ang] of [[-0.5, -0.05], [0.4, 0.05]]) {
    field.tube([[x, 0.55, 0.0], [x + ang, 0.3, 0.12], [x + ang, 0.18, 0.2]], [0.23, 0.21, 0.19], OCHRE);
    field.ellipsoid([x + ang, 0.14, 0.24], [0.24, 0.14, 0.27], OCHRE);
    for (const dx of [-0.14, 0.0, 0.14]) field.sphere([x + ang + dx, 0.085, 0.5 - Math.abs(dx) * 0.4], 0.08, OCHRE);
  }
  // eight arms
  const frames = ARMS.map((arm) => {
    const fr = armFrames(arm, arm.curl ? 64 : 48);
    field.tube(fr.map((f) => f.p), fr.map((f) => f.r), GREEN, { tag: arm.name });
    return fr;
  });

  const def = {
    field,
    voxel: 0.021,
    frames,
    colorize(mesh) {
      const P = mesh.positions, C = mesh.colors;
      const strip = hexToLinear(CREAM_STRIP);
      for (let v = 0; v < P.length; v += 3) {
        const x = P[v], y = P[v + 1], z = P[v + 2];
        let best = 0;
        for (const fr of frames) {
          // nearest sample on this arm
          let bi = -1, bd = 1e9;
          for (let i = 0; i < fr.length; i++) {
            const p = fr[i].p;
            const d = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2;
            if (d < bd) { bd = d; bi = i; }
          }
          const f = fr[bi];
          const dist = Math.sqrt(bd);
          if (dist > f.r * 1.3 + 0.03 || bi < 4) continue;
          const rad = [x - f.p[0], y - f.p[1], z - f.p[2]];
          const rl = Math.hypot(...rad) || 1;
          const c = (rad[0] * f.inner[0] + rad[1] * f.inner[1] + rad[2] * f.inner[2]) / rl;
          const w = smoothstep(0.66, 0.8, c) * (1 - smoothstep(1.0, 1.28, dist / f.r)) * smoothstep(3, 8, bi);
          if (w > best) best = w;
        }
        if (best > 0) {
          const m = mix3([C[v], C[v + 1], C[v + 2]], strip, best);
          C[v] = m[0]; C[v + 1] = m[1]; C[v + 2] = m[2];
        }
      }
    },
    details(g, field) {
      // suckers: cream flattened rings on the underside of each arm
      const ringMat = clay(SUCKER, { rough: 0.9, offset: false });
      const dimpleMat = clay(0xd9bd8e, { rough: 0.95, offset: false });
      frames.forEach((fr) => {
        let s = fr[4].s + 0.06;
        const total = fr[fr.length - 1].s;
        while (s < total - 0.05) {
          let i = fr.findIndex((f) => f.s >= s);
          if (i < 0) break;
          const f = fr[i];
          const rho = Math.max(0.028, f.r * 0.5);
          const q = field.project([f.p[0] + f.inner[0] * f.r, f.p[1] + f.inner[1] * f.r, f.p[2] + f.inner[2] * f.r], 6);
          const n = field.grad(q[0], q[1], q[2]);
          const torus = new THREE.Mesh(new THREE.TorusGeometry(rho * 0.74, rho * 0.34, 10, 22), ringMat);
          const dimple = new THREE.Mesh(new THREE.CircleGeometry(rho * 0.62, 18), dimpleMat);
          dimple.position.z = rho * 0.12;
          const grp = new THREE.Group();
          grp.add(torus, dimple);
          grp.scale.set(1, 1, 0.85);
          const up = new THREE.Vector3(...f.T);
          const nv = new THREE.Vector3(...n);
          const xAxis = new THREE.Vector3().crossVectors(up, nv).normalize();
          const yAxis = new THREE.Vector3().crossVectors(nv, xAxis);
          grp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, nv));
          grp.position.set(q[0] + n[0] * rho * 0.1, q[1] + n[1] * rho * 0.1, q[2] + n[2] * rho * 0.1);
          g.add(grp);
          s += rho * 2.55 + 0.012;
        }
      });

      // face (placed with rays onto the mantle surface)
      const eyes = [
        { x: -0.12, y: 2.26, look: [0.18, -0.05], tilt: 0.0 },
        { x: 0.43, y: 2.35, look: [0.2, -0.04], tilt: 0.0 },
      ];
      for (const e of eyes) {
        const h = field.frontAt(e.x, e.y);
        if (!h) continue;
        addEye(g, field, { c: h.p, n: h.n, rx: 0.12, ry: 0.125, irisR: 0.092, pupilR: 0.052, look: e.look, sclera: 0xf3e5c8, iris: 0x4c2b1b, lidColor: 0x4a2e22 });
      }
      const brow = (pts) => addStroke(g, field, pts.map(([x, y]) => field.frontAt(x, y).p), { radius: 0.014, color: 0x5a3524, lift: 0.012 });
      brow([[-0.29, 2.42], [-0.21, 2.5], [-0.12, 2.54]]);
      brow([[0.34, 2.6], [0.43, 2.64], [0.52, 2.59]]);
      for (const [x, y] of [[-0.2, 2.1], [0.55, 2.2]]) {
        const h = field.frontAt(x, y);
        addDecal(g, field, { c: h.p, n: h.n, rx: 0.1, ry: 0.075, color: 0xe49a8c, base: 0.003, lift: 0.006, rot: 0.2 });
      }
      const m = field.frontAt(0.2, 2.15);
      addDecal(g, field, { c: m.p, n: m.n, rx: 0.085, ry: 0.06, color: 0xb04540, base: 0.006, lift: 0.014, shape: (t) => [Math.cos(t), Math.sin(t) < 0 ? Math.sin(t) : Math.sin(t) * 0.35], rot: 0.12 });
      addDecal(g, field, { c: m.p, n: m.n, rx: 0.045, ry: 0.028, color: 0xe58b82, base: 0.014, lift: 0.006, shift: [0.0, -0.02], rot: 0.12 });
    },
  };
  return def;
}

export function build() {
  // Phases follow adjacent roots around the mantle, not source-array order.
  const order = [2, 3, 5, 7, 6, 4, 0, 1];
  const arms = order.map(i => armFrames(ARMS[i], 30).map(f => [...f.p, f.r]));
  return { ...assemble(define()), arms };
}

export const view = { turn: 0.0, elevation: 0.06, target: [0, 1.55, 0], fit: [3.5, 3.1], shadow: 4.0 };
