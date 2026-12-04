// fresh-common/surface.js
// Pure JavaScript. Surface detail helpers that sit on top of a Field:
//  * decals: puffy "felt appliqué" patches whose vertices are projected onto the
//    field's zero level set (so they hug the body from any side);
//  * strokes: polylines projected onto the surface (brows, smiles, seams).

// outline shapes: theta -> [x, y] on a unit shape
export const shapes = {
  ellipse: (t) => [Math.cos(t), Math.sin(t)],
  leaf: (t) => [Math.cos(t), Math.pow(Math.sin(t), 3)],
  // wide at +x, narrow at -x
  drop: (t) => {
    const x = Math.cos(t);
    return [x, Math.pow(Math.sin(t), 3) * (0.62 + 0.38 * x)];
  },
  // scalloped disc: n lobes with relative depth a
  scallop: (n, a) => (t) => {
    const r = 1 + a * Math.cos(n * t);
    return [Math.cos(t) * r, Math.sin(t) * r];
  },
  // half-moon smile: flat top, round bottom
  smile: (t) => [Math.cos(t), Math.sin(t) < 0 ? Math.sin(t) : Math.sin(t) * 0.25],
};

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function frame(n, up = [0, 1, 0]) {
  const nn = norm(n);
  let u = up;
  if (Math.abs(dot(u, nn)) > 0.97) u = [1, 0, 0];
  const d = dot(u, nn);
  const t2 = norm([u[0] - nn[0] * d, u[1] - nn[1] * d, u[2] - nn[2] * d]);
  const t1 = cross(t2, nn);
  return { n: nn, t1, t2 };
}

/**
 * Decal patch.
 * c: centre (near the surface), n: approximate outward direction, up: in-plane up hint
 * rx, ry: half sizes; rot: in-plane rotation (rad); shape: theta -> [x,y]
 * base: constant lift above the surface; lift: extra puffiness at the centre.
 */
export function makeDecal(field, o) {
  const { c, n: nIn, up = [0, 1, 0], rx, ry = rx, rot = 0, shape = shapes.ellipse, base = 0.004, lift = 0.02, rings = 6, segs = 36, shift = [0, 0] } = o;
  const f = frame(nIn, up);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const pos = [], nor = [], idx = [];
  const place = (u, v, h) => {
    // in-plane rotated offset
    const uu = (u * cr - v * sr) + shift[0], vv = (u * sr + v * cr) + shift[1];
    let p = [c[0] + f.t1[0] * uu + f.t2[0] * vv, c[1] + f.t1[1] * uu + f.t2[1] * vv, c[2] + f.t1[2] * uu + f.t2[2] * vv];
    p = field.project(p, 5);
    const g = field.grad(p[0], p[1], p[2]);
    pos.push(p[0] + g[0] * h, p[1] + g[1] * h, p[2] + g[2] * h);
    nor.push(g[0], g[1], g[2]);
  };
  place(0, 0, base + lift);
  for (let r = 1; r <= rings; r++) {
    const rho = r / rings;
    const h = base + lift * Math.pow(Math.max(0, 1 - rho * rho * rho), 0.45);
    for (let s = 0; s < segs; s++) {
      const [sx, sy] = shape((s / segs) * Math.PI * 2);
      place(sx * rx * rho, sy * ry * rho, h);
    }
  }
  for (let s = 0; s < segs; s++) idx.push(0, 1 + s, 1 + ((s + 1) % segs));
  for (let r = 1; r < rings; r++) {
    const a = 1 + (r - 1) * segs, b = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      idx.push(a + s, b + s, b + s2, a + s, b + s2, a + s2);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint32Array(idx) };
}

/** Project a polyline onto the surface and lift it along the normal. */
export function strokePoints(field, pts, lift = 0.01) {
  return pts.map((q) => {
    const p = field.project(q, 6);
    const g = field.grad(p[0], p[1], p[2]);
    return [p[0] + g[0] * lift, p[1] + g[1] * lift, p[2] + g[2] * lift];
  });
}

/** Evenly sample a Catmull-Rom spline (centripetal-ish uniform) through pts. */
export function spline(pts, samples = 40) {
  const n = pts.length;
  const get = (i) => pts[Math.max(0, Math.min(n - 1, i))];
  const out = [];
  const segs = n - 1;
  for (let s = 0; s <= samples; s++) {
    const u = (s / samples) * segs;
    const i = Math.min(segs - 1, Math.floor(u));
    const t = u - i;
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    const q = [0, 1, 2].map((a) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3);
    });
    out.push(q);
  }
  return out;
}

/** Smooth scalar interpolation of radii at the same parameterisation as spline(). */
export function splineScalar(vals, samples = 40) {
  return spline(vals.map((v) => [v, 0, 0]), samples).map((p) => Math.max(0.001, p[0]));
}

/** Spine helper: points + radii sampled densely along a Catmull-Rom curve. */
export function spine(ctrl, samples = 40) {
  const pts = spline(ctrl.map((c) => [c[0], c[1], c[2]]), samples);
  const rad = splineScalar(ctrl.map((c) => c[3]), samples);
  return { pts, rad };
}

// cheap smooth value-noise for colour grain
function hash(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  let r = 0;
  for (let dz = 0; dz < 2; dz++)
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? sx : 1 - sx) * (dy ? sy : 1 - sy) * (dz ? sz : 1 - sz);
        r += w * hash(xi + dx, yi + dy, zi + dz);
      }
  return r;
}

/** Felt-like grain: multiply vertex colours by +-amp of 3D noise. */
export function applyGrain(mesh, amp = 0.05, freq = 38) {
  const P = mesh.positions, C = mesh.colors;
  for (let i = 0; i < P.length; i += 3) {
    const n = noise3(P[i] * freq, P[i + 1] * freq, P[i + 2] * freq) * 0.65 + noise3(P[i] * freq * 0.37, P[i + 1] * freq * 0.37, P[i + 2] * freq * 0.37) * 0.35;
    const m = 1 + (n - 0.5) * 2 * amp;
    C[i] *= m; C[i + 1] *= m; C[i + 2] *= m;
  }
}

export const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
