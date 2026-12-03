// Brown bear: the deterministic recipe and the offline baker of its static mesh. NOT imported by the app: only scripts/bake-bear-mesh.ts (which writes
// app/src/render/bear-mesh-data.ts) and the tests use it. At run time the app decodes the baked payload (bear-mesh.ts); nothing here runs there.
//
// Recipe: a signed distance field of a few coarse volumes (chest and shoulder mass with the hump, a tucked waist, the ham, a stocky neck, a raised
// domed skull with a dished face, a short broad muzzle and a deep underjaw, four legs with paws) joined by smooth unions whose radii are the fillets
// (0.04 to 0.14 u), cut flat at the ground (y = 0) so every sole is level. The surface is extracted once with surface nets on a 0.05 u grid, projected
// onto the field, and quantised. Pure arithmetic: the same recipe always bakes the same bytes. Units: u = withers height = 1; raw frame x across
// (the field is mirror-symmetric in x), y up, z from the rump (z = 0) to the nose.

export type P3 = [number, number, number];

export const BAKE_STEP = 0.05; // grid step (u)
export const BAKE_QUANT = 512; // positions are stored in 1 / 512 u
export const BAKE_ORIGIN: P3 = [-0.45, -0.075, -0.125]; // grid origin
export const BAKE_DIMS: P3 = [19, 24, 45]; // grid points per axis

// ---- field helpers ----
const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);
// Ellipsoid (centre c, radii r), a good first-order distance.
function ell(p: P3, c: P3, r: P3): number {
  const x = (p[0] - c[0]) / r[0];
  const y = (p[1] - c[1]) / r[1];
  const z = (p[2] - c[2]) / r[2];
  const k0 = Math.hypot(x, y, z);
  const x1 = x / r[0];
  const y1 = y / r[1];
  const z1 = z / r[2];
  const k1 = Math.hypot(x1, y1, z1);
  return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}
// Tapered capsule from a to b with radii ra, rb.
function cap(p: P3, a: P3, b: P3, ra: number, rb: number): number {
  const ab: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap: P3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t) - (ra + (rb - ra) * t);
}

// ---- the recipe ----
export function bearSdf(q: P3): number {
  const p: P3 = [Math.abs(q[0]), q[1], q[2]];
  // trunk: the chest and shoulder mass with the hump over the forelegs, the tucked waist, the ham of the hind legs
  const chest = ell(p, [0, 0.68, 1.1], [0.285, 0.33, 0.4]);
  const hump = ell(p, [0, 0.78, 1.1], [0.2, 0.2, 0.3]);
  const waist = ell(p, [0, 0.67, 0.68], [0.21, 0.19, 0.36]);
  const ham = ell(p, [0, 0.58, 0.3], [0.245, 0.235, 0.3]);
  let d = smin(smin(chest, hump, 0.14), smin(waist, ham, 0.12), 0.16);
  // neck: as deep as the head, rising into the hump
  d = smin(d, cap(p, [0, 0.76, 1.22], [0, 0.72, 1.44], 0.2, 0.19), 0.12);
  // head: a broad cranium with a raised dome, a short broad muzzle, a deep underjaw; the face between dome and muzzle is dished
  const cranium = ell(p, [0, 0.64, 1.57], [0.225, 0.2, 0.21]);
  const dome = ell(p, [0, 0.73, 1.6], [0.16, 0.115, 0.14]);
  const muzzle = ell(p, [0, 0.585, 1.8], [0.125, 0.1, 0.135]);
  const jowl = ell(p, [0, 0.52, 1.64], [0.19, 0.09, 0.16]);
  const ruff = ell(p, [0, 0.54, 1.4], [0.25, 0.2, 0.13]);
  let head = smin(smin(cranium, dome, 0.07), smin(muzzle, jowl, 0.06), 0.08);
  head = smax(head, -ell(p, [0, 0.8, 1.76], [0.2, 0.06, 0.05]), 0.05); // the dished face
  d = smin(d, smin(head, ruff, 0.08), 0.09);
  // legs: fore legs under the hump, hind legs with a thigh, a hock behind the knee and a long foot; broad grounded paws
  const fore = smin(
    smin(cap(p, [0.15, 0.58, 1.04], [0.155, 0.3, 1.07], 0.125, 0.1), cap(p, [0.155, 0.3, 1.07], [0.152, 0.12, 1.1], 0.1, 0.07), 0.05),
    ell(p, [0.152, 0.055, 1.16], [0.1, 0.09, 0.16]),
    0.05,
  );
  const hind = smin(
    smin(cap(p, [0.13, 0.6, 0.32], [0.14, 0.4, 0.42], 0.15, 0.12), cap(p, [0.14, 0.4, 0.42], [0.145, 0.2, 0.3], 0.12, 0.08), 0.06),
    smin(cap(p, [0.145, 0.2, 0.3], [0.142, 0.09, 0.27], 0.08, 0.07), ell(p, [0.142, 0.055, 0.34], [0.095, 0.09, 0.18]), 0.05),
    0.05,
  );
  d = smin(d, smin(fore, hind, 0.02), 0.1);
  return smax(d, -p[1], 0.012); // flat ground: every sole is level at y = 0
}

const grad = (p: P3): P3 => {
  const e = 1e-3;
  return [
    bearSdf([p[0] + e, p[1], p[2]]) - bearSdf([p[0] - e, p[1], p[2]]),
    bearSdf([p[0], p[1] + e, p[2]]) - bearSdf([p[0], p[1] - e, p[2]]),
    bearSdf([p[0], p[1], p[2] + e]) - bearSdf([p[0], p[1], p[2] - e]),
  ].map((v) => v / (2 * e)) as P3;
};
// Move a point onto the surface (two Newton steps along the gradient).
export function projectToSurface(p: P3): P3 {
  let q: P3 = [...p];
  for (let i = 0; i < 4; i++) {
    const f = bearSdf(q);
    const g = grad(q);
    const l2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1;
    q = [q[0] - (f * g[0]) / l2, q[1] - (f * g[1]) / l2, q[2] - (f * g[2]) / l2];
  }
  return q;
}
export function surfaceNormal(p: P3): P3 {
  const g = grad(p);
  const l = Math.hypot(g[0], g[1], g[2]) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
}

// Landmark seeds (raw frame, +x side): projected onto the baked surface once; the app places the small face parts there.
export const BAKE_LANDMARK_SEEDS = {
  eye: [0.16, 0.74, 1.7] as P3,
  ear: [0.15, 0.84, 1.5] as P3,
  nose: [0, 0.6, 1.99] as P3,
  tail: [0, 0.72, -0.05] as P3,
  chin: [0, 0.45, 1.75] as P3,
} as const;

// ---- surface nets ----
export interface Baked {
  positions: Int32Array; // x, y, z in 1 / BAKE_QUANT u
  indices: Uint16Array; // triangles, outward winding
  landmarks: Record<string, { p: P3; n: P3 }>;
}

export function bake(): Baked {
  const [nx, ny, nz] = BAKE_DIMS;
  const h = BAKE_STEP;
  const f = new Float64Array(nx * ny * nz);
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const pos = (i: number, j: number, k: number): P3 => [BAKE_ORIGIN[0] + i * h, BAKE_ORIGIN[1] + j * h, BAKE_ORIGIN[2] + k * h];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f[at(i, j, k)] = bearSdf(pos(i, j, k));
  // one vertex per cell that the surface crosses (the mean of its edge crossings)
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
          // the four cells around this edge, in order around it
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
  // project onto the field, then split every quad along its shorter diagonal, wound outward
  const q = verts.map(projectToSurface).map((p): P3 => [Math.round(p[0] * BAKE_QUANT) / BAKE_QUANT, Math.abs(p[1]) < 0.004 ? 0 : Math.round(p[1] * BAKE_QUANT) / BAKE_QUANT, Math.round(p[2] * BAKE_QUANT) / BAKE_QUANT]);
  // weld vertices that quantise to the same point (an edge collapses; the quads around it shrink to triangles or vanish, the surface stays closed)
  const weld = new Map<string, number>();
  const pv: P3[] = [];
  const remap = q.map((p) => {
    const key = p.join(',');
    let id = weld.get(key);
    if (id === undefined) {
      id = pv.length;
      weld.set(key, id);
      pv.push(p);
    }
    return id;
  });
  const tris: number[] = [];
  const dist = (a: number, b: number): number => Math.hypot(pv[a]![0] - pv[b]![0], pv[a]![1] - pv[b]![1], pv[a]![2] - pv[b]![2]);
  const outward = (a: number, b: number, c: number): boolean => {
    const A = pv[a]!;
    const B = pv[b]!;
    const C = pv[c]!;
    const n: P3 = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])];
    const m: P3 = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3];
    const g = grad(m);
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
    const ring = cyc.filter((v, i) => v !== cyc[(i + 3) % 4]); // drop consecutive duplicates
    if (new Set(ring).size !== ring.length || ring.length < 3) continue; // a collapsed quad
    if (ring.length === 3) {
      emit(ring[0]!, ring[1]!, ring[2]!);
      continue;
    }
    const [a, b, c, d] = ring as [number, number, number, number];
    // the diagonal that keeps the smaller of the two triangles larger (never a sliver); the shorter one on a tie
    const m1 = Math.min(area2(a, b, c), area2(a, c, d));
    const m2 = Math.min(area2(a, b, d), area2(b, c, d));
    const tri = m1 > m2 + 1e-12 || (Math.abs(m1 - m2) <= 1e-12 && dist(a, c) <= dist(b, d)) ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
    for (const [x, y, z] of tri as [number, number, number][]) emit(x, y, z);
  }
  // drop unused vertices, keep the scan order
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
  kept.forEach((src, n) => {
    const p = pv[src]!;
    // the sole plane is exactly y = 0
    positions[n * 3] = Math.round(p[0] * BAKE_QUANT);
    positions[n * 3 + 1] = Math.round(p[1] * BAKE_QUANT);
    positions[n * 3 + 2] = Math.round(p[2] * BAKE_QUANT);
  });
  const indices = Uint16Array.from(tris.map((t) => used[t]!));
  const landmarks: Baked['landmarks'] = {};
  for (const [name, seed] of Object.entries(BAKE_LANDMARK_SEEDS)) {
    const p = projectToSurface([...seed] as P3);
    landmarks[name] = { p: p.map((v) => Math.round(v * 1e4) / 1e4) as P3, n: surfaceNormal(p).map((v) => Math.round(v * 1e4) / 1e4) as P3 };
  }
  return { positions, indices, landmarks };
}

// ---- payload: zigzag varints of the position deltas and of the index deltas, base64 ----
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
  let prev = [0, 0, 0];
  for (let i = 0; i < nv; i++) {
    for (let a = 0; a < 3; a++) {
      pushVar(out, b.positions[i * 3 + a]! - prev[a]!);
      prev[a] = b.positions[i * 3 + a]!;
    }
  }
  let pi = 0;
  for (const t of b.indices) {
    pushVar(out, t - pi);
    pi = t;
  }
  const bytes = Uint8Array.from(out);
  return { bytes, b64: Buffer.from(bytes).toString('base64') };
}

// The generated data module (exactly what scripts/bake-bear-mesh.ts writes).
export function bakedModule(b64: string, landmarks: Baked['landmarks']): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 120) lines.push(`  '${b64.slice(i, i + 120)}',`);
  const lm = Object.entries(landmarks)
    .map(([k, v]) => `  ${k}: { p: [${v.p.join(', ')}], n: [${v.n.join(', ')}] },`)
    .join('\n');
  return [
    '// GENERATED by scripts/bake-bear-mesh.ts from the recipe in bear-bake.ts. Do not edit; run `node scripts/bake-bear-mesh.ts` to rebuild.',
    '// The baked brown bear: positions (1 / 512 u) and triangle indices as zigzag varint deltas in base64, and the landmark points of the face parts.',
    'export const BEAR_MESH_B64: string = [',
    ...lines,
    "].join('');",
    '',
    'export const BEAR_LANDMARKS: Readonly<Record<string, { p: [number, number, number]; n: [number, number, number] }>> = {',
    lm,
    '};',
    '',
  ].join('\n');
}
