// The baked brown bear mesh (bear-mesh-data.ts, written offline by scripts/bake-bear-mesh.ts from the recipe in scripts/bear-bake.ts): decoding only.
// No field evaluation, no surface extraction and no generation happens in the app; this reads a few thousand zigzag varints once per page.
import { BEAR_LANDMARKS, BEAR_MESH_B64 } from './bear-mesh-data.ts';

export const BEAR_MESH_QUANT = 512; // positions are stored in 1 / 512 u

export interface BearBaked {
  positions: Float32Array; // x, y, z in u (raw frame: x across, y up, z from the rump to the nose)
  indices: Uint16Array; // triangles, outward winding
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
  const positions = new Float32Array(nv * 3);
  const prev = [0, 0, 0];
  for (let i = 0; i < nv; i++) {
    for (let a = 0; a < 3; a++) {
      prev[a] = prev[a]! + next();
      positions[i * 3 + a] = prev[a]! / BEAR_MESH_QUANT;
    }
  }
  const indices = new Uint16Array(nt * 3);
  let pi = 0;
  for (let i = 0; i < indices.length; i++) {
    pi += next();
    indices[i] = pi;
  }
  BAKED = { positions, indices, vertexCount: nv, triangleCount: nt };
  return BAKED;
}

export type BearLandmarkName = 'eye' | 'ear' | 'nose' | 'tail' | 'chin';
// A landmark of the +x side (raw frame): a point on the baked surface and its outward unit normal. The -x side mirrors x.
export function bearLandmarkRaw(name: BearLandmarkName): { p: [number, number, number]; n: [number, number, number] } {
  return BEAR_LANDMARKS[name]!;
}
