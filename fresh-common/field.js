// fresh-common/field.js
// Pure JavaScript (no Three.js import). Implicit "smooth union" field plus a
// marching-tetrahedra contourer. Everything here is original code written for
// the fresh-zoo demos.
//
// The field value is f(p) = -ln( sum_i exp(-k * d_i(p)) ) / k, the exponential
// smooth minimum of the primitive distances d_i. It is negative inside, zero on
// the surface, and (almost) a distance outside. Because the exponential union is
// associative, each primitive can be "splatted" into the grid on its own bounding
// box only. Colours are blended with the same weights exp(-k * d_i), so colour
// seams are as soft as the geometry seams.

export function hexToLinear(hex) {
  const f = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [f(((hex >> 16) & 255) / 255), f(((hex >> 8) & 255) / 255), f((hex & 255) / 255)];
}

// 3x3 rotation, applied in the order Y, X, Z (row-major array of 9)
export function rotMat(rx = 0, ry = 0, rz = 0) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  const mul = (A, B) => {
    const C = new Array(9).fill(0);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
    return C;
  };
  return mul(Ry, mul(Rx, Rz));
}

export class Field {
  constructor({ k = 24 } = {}) {
    this.k = k;
    this.margin = 7.5 / k;
    this.prims = [];
  }

  _push(dist, lo, hi, color, tag) {
    const m = this.margin;
    this.prims.push({
      dist,
      x0: lo[0] - m, y0: lo[1] - m, z0: lo[2] - m,
      x1: hi[0] + m, y1: hi[1] + m, z1: hi[2] + m,
      color: hexToLinear(color),
      tag: tag || null,
    });
    return this;
  }

  // Ellipsoid with optional rotation [rx, ry, rz] (radians). Distance after Inigo-style
  // gradient normalisation, accurate near the surface.
  ellipsoid(c, r, color, { rot = null, tag } = {}) {
    const R = rot ? rotMat(rot[0], rot[1], rot[2]) : null;
    const [a, b, d0] = r;
    const dist = (x, y, z) => {
      let px = x - c[0], py = y - c[1], pz = z - c[2];
      if (R) {
        const qx = R[0] * px + R[3] * py + R[6] * pz;
        const qy = R[1] * px + R[4] * py + R[7] * pz;
        const qz = R[2] * px + R[5] * py + R[8] * pz;
        px = qx; py = qy; pz = qz;
      }
      const k0 = Math.hypot(px / a, py / b, pz / d0);
      const k1 = Math.hypot(px / (a * a), py / (b * b), pz / (d0 * d0));
      if (k1 < 1e-9) return -Math.min(a, b, d0);
      return (k0 * (k0 - 1)) / k1;
    };
    const m = Math.max(a, b, d0);
    return this._push(dist, [c[0] - m, c[1] - m, c[2] - m], [c[0] + m, c[1] + m, c[2] + m], color, tag);
  }

  sphere(c, r, color, opts) {
    return this.ellipsoid(c, [r, r, r], color, opts);
  }

  // Polyline tube with per-point radius (linear along each segment). The spine is
  // the core: callers sample a smooth curve densely. `flat` squashes the cross
  // section along direction n by factor s (0<s<=1) about the plane through c.
  tube(points, radii, color, { flat = null, tag } = {}) {
    const n = points.length - 1;
    const A = new Float64Array(n * 3), AB = new Float64Array(n * 3), L2 = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 3; a++) {
        A[i * 3 + a] = points[i][a];
        AB[i * 3 + a] = points[i + 1][a] - points[i][a];
      }
      L2[i] = AB[i * 3] ** 2 + AB[i * 3 + 1] ** 2 + AB[i * 3 + 2] ** 2 || 1e-12;
    }
    let fn = null, fc = null, fs = 1, fk = 1;
    if (flat) {
      const l = Math.hypot(...flat.n);
      fn = flat.n.map((v) => v / l);
      fc = flat.c;
      fs = flat.s;
      fk = (1 + fs) / 2;
    }
    const dist = (x, y, z) => {
      if (fn) {
        const t = (x - fc[0]) * fn[0] + (y - fc[1]) * fn[1] + (z - fc[2]) * fn[2];
        const g = 1 / fs - 1;
        x += fn[0] * g * t; y += fn[1] * g * t; z += fn[2] * g * t;
      }
      let best = 1e9;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const px = x - A[i3], py = y - A[i3 + 1], pz = z - A[i3 + 2];
        let t = (px * AB[i3] + py * AB[i3 + 1] + pz * AB[i3 + 2]) / L2[i];
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = px - AB[i3] * t, dy = py - AB[i3 + 1] * t, dz = pz - AB[i3 + 2] * t;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (radii[i] + (radii[i + 1] - radii[i]) * t);
        if (d < best) best = d;
      }
      return fn ? best * fk : best;
    };
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    let rm = 0;
    points.forEach((p, i) => {
      rm = Math.max(rm, radii[i]);
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], p[a]);
        hi[a] = Math.max(hi[a], p[a]);
      }
    });
    const e = fn ? rm * (1 / fs + 0.2) : rm;
    return this._push(dist, lo.map((v) => v - e), hi.map((v) => v + e), color, tag);
  }

  // ---- point queries (slow path, used for placement of details) ----
  eval(x, y, z) {
    const k = this.k;
    let s = 0;
    for (const p of this.prims) {
      if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1 || z < p.z0 || z > p.z1) continue;
      s += Math.exp(-k * p.dist(x, y, z));
    }
    return s > 0 ? Math.min(this.margin, -Math.log(s) / k) : this.margin;
  }

  grad(x, y, z, e = 0.004) {
    const gx = this.eval(x + e, y, z) - this.eval(x - e, y, z);
    const gy = this.eval(x, y + e, z) - this.eval(x, y - e, z);
    const gz = this.eval(x, y, z + e) - this.eval(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l];
  }

  // march from o along unit direction d until the surface; returns point or null
  rayHit(o, d, tmax = 12) {
    let t = 0;
    let prev = 0;
    for (let i = 0; i < 400 && t < tmax; i++) {
      const f = this.eval(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
      if (f < 0) {
        let lo = prev, hi = t;
        for (let j = 0; j < 24; j++) {
          const m = (lo + hi) / 2;
          if (this.eval(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) < 0) hi = m;
          else lo = m;
        }
        const tt = (lo + hi) / 2;
        return [o[0] + d[0] * tt, o[1] + d[1] * tt, o[2] + d[2] * tt];
      }
      prev = t;
      t += Math.max(f * 0.8, 0.004);
    }
    return null;
  }

  // Newton-style projection of p onto the zero level set
  project(p, iters = 6) {
    let [x, y, z] = p;
    for (let i = 0; i < iters; i++) {
      const f = this.eval(x, y, z);
      const g = this.grad(x, y, z);
      x -= f * g[0]; y -= f * g[1]; z -= f * g[2];
    }
    return [x, y, z];
  }

  // Sample position+normal on the front surface seen along -z through (x,y)
  frontAt(x, y, zStart = 6) {
    const p = this.rayHit([x, y, zStart], [0, 0, -1]);
    return p ? { p, n: this.grad(p[0], p[1], p[2]) } : null;
  }

  // Cast from an arbitrary origin/direction and also return the normal
  hit(o, d, tmax) {
    const l = Math.hypot(...d);
    const dn = d.map((v) => v / l);
    const p = this.rayHit(o, dn, tmax);
    return p ? { p, n: this.grad(p[0], p[1], p[2]) } : null;
  }

  bounds(pad = 0.1) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    const m = this.margin;
    for (const p of this.prims) {
      lo[0] = Math.min(lo[0], p.x0 + m); hi[0] = Math.max(hi[0], p.x1 - m);
      lo[1] = Math.min(lo[1], p.y0 + m); hi[1] = Math.max(hi[1], p.y1 - m);
      lo[2] = Math.min(lo[2], p.z0 + m); hi[2] = Math.max(hi[2], p.z1 - m);
    }
    return { min: lo.map((v) => v - pad), max: hi.map((v) => v + pad) };
  }
}

// ---------------------------------------------------------------------------
// Contouring (marching tetrahedra on a regular grid, welded vertices,
// normals from the field gradient, colours from the weighted colour grid).
// ---------------------------------------------------------------------------
export function contour(field, { voxel = 0.022, bounds = null } = {}) {
  const b = bounds || field.bounds(0.08);
  const nx = Math.ceil((b.max[0] - b.min[0]) / voxel) + 1;
  const ny = Math.ceil((b.max[1] - b.min[1]) / voxel) + 1;
  const nz = Math.ceil((b.max[2] - b.min[2]) / voxel) + 1;
  const N = nx * ny * nz;
  const k = field.k, margin = field.margin;
  const S = new Float32Array(N);
  const C = new Float32Array(N * 3);
  const ox = b.min[0], oy = b.min[1], oz = b.min[2];
  const sx = 1, sy = nx, sz = nx * ny;

  for (const pr of field.prims) {
    const i0 = Math.max(0, Math.floor((pr.x0 - ox) / voxel)), i1 = Math.min(nx - 1, Math.ceil((pr.x1 - ox) / voxel));
    const j0 = Math.max(0, Math.floor((pr.y0 - oy) / voxel)), j1 = Math.min(ny - 1, Math.ceil((pr.y1 - oy) / voxel));
    const k0 = Math.max(0, Math.floor((pr.z0 - oz) / voxel)), k1 = Math.min(nz - 1, Math.ceil((pr.z1 - oz) / voxel));
    const [cr, cg, cb] = pr.color;
    for (let kk = k0; kk <= k1; kk++) {
      const z = oz + kk * voxel;
      for (let jj = j0; jj <= j1; jj++) {
        const y = oy + jj * voxel;
        let idx = kk * sz + jj * sy + i0;
        for (let ii = i0; ii <= i1; ii++, idx++) {
          const d = pr.dist(ox + ii * voxel, y, z);
          if (d >= margin) continue;
          const w = Math.exp(-k * d);
          S[idx] += w;
          C[idx * 3] += w * cr;
          C[idx * 3 + 1] += w * cg;
          C[idx * 3 + 2] += w * cb;
        }
      }
    }
  }
  const F = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const s = S[i];
    if (s > 0) {
      F[i] = Math.min(margin, -Math.log(s) / k);
      const inv = 1 / s;
      C[i * 3] *= inv; C[i * 3 + 1] *= inv; C[i * 3 + 2] *= inv;
    } else {
      F[i] = margin;
      C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 0.2;
    }
  }

  const pos = [], nor = [], col = [], tri = [];
  const cache = new Map();
  const gradAt = (i, out, o) => {
    const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    const xm = x > 0 ? i - sx : i, xp = x < nx - 1 ? i + sx : i;
    const ym = y > 0 ? i - sy : i, yp = y < ny - 1 ? i + sy : i;
    const zm = z > 0 ? i - sz : i, zp = z < nz - 1 ? i + sz : i;
    out[o] = F[xp] - F[xm];
    out[o + 1] = F[yp] - F[ym];
    out[o + 2] = F[zp] - F[zm];
  };
  const tmpG = new Float64Array(6);

  function vertex(ia, ib) {
    const lo = ia < ib ? ia : ib, hi = ia < ib ? ib : ia;
    const key = lo * N + hi;
    let id = cache.get(key);
    if (id !== undefined) return id;
    const fa = F[lo], fb = F[hi];
    let t = fa / (fa - fb);
    t = t < 0.002 ? 0.002 : t > 0.998 ? 0.998 : t;
    const ax = lo % nx, ay = ((lo / nx) | 0) % ny, az = (lo / (nx * ny)) | 0;
    const bx = hi % nx, by = ((hi / nx) | 0) % ny, bz = (hi / (nx * ny)) | 0;
    pos.push(ox + (ax + (bx - ax) * t) * voxel, oy + (ay + (by - ay) * t) * voxel, oz + (az + (bz - az) * t) * voxel);
    gradAt(lo, tmpG, 0);
    gradAt(hi, tmpG, 3);
    let gx = tmpG[0] + (tmpG[3] - tmpG[0]) * t, gy = tmpG[1] + (tmpG[4] - tmpG[1]) * t, gz = tmpG[2] + (tmpG[5] - tmpG[2]) * t;
    const l = Math.hypot(gx, gy, gz) || 1;
    nor.push(gx / l, gy / l, gz / l);
    for (let c = 0; c < 3; c++) col.push(C[lo * 3 + c] + (C[hi * 3 + c] - C[lo * 3 + c]) * t);
    id = pos.length / 3 - 1;
    cache.set(key, id);
    return id;
  }

  function emit(a, b, c) {
    // orient with the field gradient (points outwards)
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
    const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    const nxx = uy * vz - uz * vy, nyy = uz * vx - ux * vz, nzz = ux * vy - uy * vx;
    const gx = nor[a * 3] + nor[b * 3] + nor[c * 3];
    const gy = nor[a * 3 + 1] + nor[b * 3 + 1] + nor[c * 3 + 1];
    const gz = nor[a * 3 + 2] + nor[b * 3 + 2] + nor[c * 3 + 2];
    if (a === b || b === c || a === c) return;
    if (nxx * gx + nyy * gy + nzz * gz >= 0) tri.push(a, b, c);
    else tri.push(a, c, b);
  }

  const TETS = [
    [0, 5, 1, 6], [0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6],
  ];
  const off = [0, sx, sx + sy, sy, sz, sz + sx, sz + sx + sy, sz + sy];
  const ci = new Int32Array(8);
  const cf = new Float32Array(8);
  for (let kk = 0; kk < nz - 1; kk++) {
    for (let jj = 0; jj < ny - 1; jj++) {
      let base = kk * sz + jj * sy;
      for (let ii = 0; ii < nx - 1; ii++, base++) {
        let neg = 0;
        for (let c = 0; c < 8; c++) {
          cf[c] = F[base + off[c]];
          if (cf[c] < 0) neg++;
        }
        if (neg === 0 || neg === 8) continue;
        for (let c = 0; c < 8; c++) ci[c] = base + off[c];
        for (const T of TETS) {
          const i0 = ci[T[0]], i1 = ci[T[1]], i2 = ci[T[2]], i3 = ci[T[3]];
          const f0 = cf[T[0]], f1 = cf[T[1]], f2 = cf[T[2]], f3 = cf[T[3]];
          const m = (f0 < 0 ? 1 : 0) | (f1 < 0 ? 2 : 0) | (f2 < 0 ? 4 : 0) | (f3 < 0 ? 8 : 0);
          if (m === 0 || m === 15) continue;
          const I = [i0, i1, i2, i3];
          const ins = [], outs = [];
          for (let q = 0; q < 4; q++) (m >> q) & 1 ? ins.push(I[q]) : outs.push(I[q]);
          if (ins.length === 1) {
            emit(vertex(ins[0], outs[0]), vertex(ins[0], outs[1]), vertex(ins[0], outs[2]));
          } else if (outs.length === 1) {
            emit(vertex(outs[0], ins[0]), vertex(outs[0], ins[1]), vertex(outs[0], ins[2]));
          } else {
            const a = vertex(ins[0], outs[0]), b = vertex(ins[0], outs[1]);
            const c = vertex(ins[1], outs[1]), d = vertex(ins[1], outs[0]);
            emit(a, b, c);
            emit(a, c, d);
          }
        }
      }
    }
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    colors: new Float32Array(col),
    indices: new Uint32Array(tri),
    grid: { nx, ny, nz, voxel },
  };
}

// ---------------------------------------------------------------------------
// Mesh health report (used by fresh-common/check.mjs and printed in the README)
// ---------------------------------------------------------------------------
export function analyze(m) {
  const P = m.positions, Nn = m.normals, I = m.indices;
  let nonFinite = 0;
  for (const arr of [P, Nn, m.colors]) for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) nonFinite++;
  let badLen = 0;
  for (let i = 0; i < Nn.length; i += 3) {
    const l = Math.hypot(Nn[i], Nn[i + 1], Nn[i + 2]);
    if (!(Math.abs(l - 1) < 1e-3)) badLen++;
  }
  const edges = new Map();
  let degenerate = 0, slivers = 0, agree = 0, minArea = Infinity, area = 0;
  const T = I.length / 3;
  for (let t = 0; t < T; t++) {
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = u < v ? u * 4294967296 + v : v * 4294967296 + u;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    const ar = len / 2;
    area += ar;
    if (ar < 1e-14) { degenerate++; continue; }
    if (ar < 1e-8) slivers++;
    minArea = Math.min(minArea, ar);
    const sn = [0, 1, 2].map((q) => 0);
    const gx = Nn[a * 3] + Nn[b * 3] + Nn[c * 3], gy = Nn[a * 3 + 1] + Nn[b * 3 + 1] + Nn[c * 3 + 1], gz = Nn[a * 3 + 2] + Nn[b * 3 + 2] + Nn[c * 3 + 2];
    if ((nx * gx + ny * gy + nz * gz) / (len * Math.hypot(gx, gy, gz) || 1) > 0.2) agree++;
    void sn;
  }
  let boundary = 0, nonManifold = 0;
  for (const c of edges.values()) {
    if (c === 1) boundary++;
    else if (c > 2) nonManifold++;
  }
  // connected components (vertex union-find over triangles)
  const parent = new Int32Array(P.length / 3);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < T; t++) {
    const a = find(I[t * 3]), b = find(I[t * 3 + 1]), c = find(I[t * 3 + 2]);
    parent[b] = a; parent[find(c)] = a;
  }
  const comps = new Map();
  const used = new Uint8Array(parent.length);
  for (let t = 0; t < T * 3; t++) used[I[t]] = 1;
  for (let i = 0; i < parent.length; i++) if (used[i]) { const r = find(i); comps.set(r, (comps.get(r) || 0) + 1); }
  const sizes = [...comps.values()].sort((a, b) => b - a);
  return {
    vertices: P.length / 3,
    triangles: T,
    nonFinite,
    normalLengthBad: badLen,
    degenerateTriangles: degenerate,
    tinyTriangles: slivers,
    faceNormalAgreement: agree / Math.max(1, T - degenerate),
    boundaryEdges: boundary,
    nonManifoldEdges: nonManifold,
    components: sizes.length,
    componentSizes: sizes.slice(0, 6),
    area,
  };
}
