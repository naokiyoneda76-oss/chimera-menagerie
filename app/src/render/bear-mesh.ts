// The baked plush bear mesh (bear-mesh-data.ts, written offline by scripts/bake-bear-mesh.ts from the recipe in scripts/bear-bake.ts): decoding only.
// No field evaluation, no surface extraction and no generation happens in the app; this reads a few thousand varints once per page.
import { BEAR_LANDMARKS, BEAR_MESH_B64 } from './bear-mesh-data.ts';

export const BEAR_MESH_QUANT = 512; // positions are stored in 1 / 512 u

export interface BearBaked {
  positions: Float32Array; // x, y, z in u (x across, y up, z forward; u = the height of the bear, ground to the ear tops)
  normals: Float32Array; // smooth unit normals of the rest surface
  indices: Uint16Array; // triangles, outward winding
  ear: Float32Array; // colour regions, 0 to 1 per vertex: the ear, the dish of the inner ear and the muzzle
  inner: Float32Array;
  muzzle: Float32Array; // the light patch: the muzzle and a thin rim round each eye
  brow: Float32Array; // the brows
  vertexCount: number;
  triangleCount: number;
}

let BAKED: BearBaked | null = null;
export function bearBaked(): BearBaked {
  if (BAKED !== null) return BAKED;
  const bin = atob(BEAR_MESH_B64);
  let at = 0;
  const next = (): number => {
    let n = 0;
    let mul = 1;
    for (;;) {
      const b = bin.charCodeAt(at++);
      n += (b & 127) * mul;
      if (b < 128) break;
      mul *= 128;
    }
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
  };
  const nv = next();
  const nt = next();
  // the position deltas and the index offsets: 4-bit varints (3 value bits and a continuation bit), two per byte, high first, padded to a whole byte
  let half = 0; // 0: the high nibble of the byte at `at` is next, 1: the low one
  const nib = (): number => {
    const byte = bin.charCodeAt(at);
    if (half === 0) {
      half = 1;
      return byte >> 4;
    }
    half = 0;
    at++;
    return byte & 15;
  };
  const nextNib = (): number => {
    let n = 0;
    let mul = 1;
    for (;;) {
      const v = nib();
      n += (v & 7) * mul;
      if (v < 8) break;
      mul *= 8;
    }
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
  };
  const positions = new Float32Array(nv * 3);
  const prev = [0, 0, 0];
  for (let i = 0; i < nv; i++) {
    for (let a = 0; a < 3; a++) {
      prev[a] = prev[a]! + nextNib();
      positions[i * 3 + a] = prev[a]! / BEAR_MESH_QUANT;
    }
  }
  const indices = new Uint16Array(nt * 3);
  let hw = -1; // high-water mark: each index is stored as how far below (the highest index so far + 1) it is; a new vertex is 0
  for (let i = 0; i < indices.length; i++) {
    const t = hw + 1 - nextNib();
    indices[i] = t;
    if (t > hw) hw = t;
  }
  if (half === 1) at++; // the padding nibble
  const normals = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const s8 = (v: number): number => (v > 127 ? v - 256 : v);
    let x = s8(bin.charCodeAt(at++)) / 127;
    let y = s8(bin.charCodeAt(at++)) / 127;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)];
    const l = Math.hypot(x, y, z) || 1;
    normals[i * 3] = x / l;
    normals[i * 3 + 1] = y / l;
    normals[i * 3 + 2] = z / l;
  }
  const regions = [new Float32Array(nv), new Float32Array(nv), new Float32Array(nv), new Float32Array(nv)];
  for (let c = 0; c < regions.length; c++) {
    const n = next();
    let idx = 0;
    for (let e = 0; e < n; e++) {
      const g = next(); // the gap to the previous entry, doubled, plus 1 for a full weight (no weight byte follows)
      idx += Math.floor(g / 2);
      regions[c]![idx] = g % 2 === 1 ? 1 : bin.charCodeAt(at++) / 255;
    }
  }
  BAKED = { positions, normals, indices, ear: regions[0]!, inner: regions[1]!, muzzle: regions[2]!, brow: regions[3]!, vertexCount: nv, triangleCount: nt };
  return BAKED;
}

// Landmarks of the +x side (a point on the baked surface and its outward unit normal); the -x side mirrors x. The smile is a polyline across the muzzle.
export const bearLandmarksRaw = BEAR_LANDMARKS;
