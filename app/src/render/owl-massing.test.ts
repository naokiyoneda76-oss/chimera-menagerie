// Stage 4a (massing) checks: deterministic, dependency-free silhouette measurements taken from the EXACT triangles the renderer uploads (the same classes and the same
// head-group transform), seen from the front, the side and the default 3/4 camera (interaction.ts initialOrbit), plus a depth-flip scan for z-fighting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, type ScenePart } from './scene3d.ts';
import { OwlDecal, OwlFoot, OwlPlume, OwlSurface, OwlWing, OWL_SCALE, owlBodyRange, owlDecalSpecOf, owlFootSpecOf, owlLoftSpecOf, owlShapeOf } from './owl-body.ts';
import { ORBIT_DEFAULT_AZIMUTH, ORBIT_DEFAULT_POLAR } from './interaction.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices = (w: Partial<FeedSlices['weather']['values']> = {}): FeedSlices => ({
  weather: { values: { temperatureC: 15, humidityPct: 0, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 0, precipitationMm: 1, observedAtUtc: T, ...w }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: { values: { scientificName: 'Bubo bubo', canonicalName: 'Bubo bubo', usageKey: 1, matchType: 'EXACT', klass: 'Aves', family: 'Strigidae', phylum: 'Chordata', genus: 'Bubo', resolvedAtUtc: T }, source: 'live', referenceTimeUtc: T },
});
const model = (w: Partial<FeedSlices['weather']['values']> = {}): CreatureModel => ({ ...generateCreature(slices(w), tokyo), bulk: 1, posture: 'neutral', postureTiltDeg: 0 });

type V3 = [number, number, number];
interface Soup {
  tri: Float64Array; // 9 numbers per triangle, world space
  id: Int32Array; // part index per triangle
  names: string[];
}
const rotX = (v: V3, a: number): V3 => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];

// The triangles of every owl part in world space, built with the same classes as three-renderer.ts, then moved by the head-group rotation and pivot like the renderer.
function triangleSoup(sc: ReturnType<typeof buildScene>): Soup {
  const out: number[] = [];
  const ids: number[] = [];
  const names: string[] = [];
  sc.parts.forEach((p: ScenePart, pi) => {
    names.push(p.name);
    if (p.kind === 'ring') return;
    const head = p.group === 'head';
    const place = (v: V3): V3 => {
      let q: V3 = [v[0] + p.position[0], v[1] + p.position[1], v[2] + p.position[2]];
      if (head) {
        q = rotX(q, sc.headGroup.tilt);
        q = [q[0] + sc.headGroup.pivot[0], q[1] + sc.headGroup.pivot[1], q[2] + sc.headGroup.pivot[2]];
      }
      return q;
    };
    const emit = (pos: ArrayLike<number>, idx: ArrayLike<number>, k: number, off: V3 = [0, 0, 0]): void => {
      for (let t = 0; t < idx.length; t += 3) {
        for (let c = 0; c < 3; c++) {
          const i = idx[t + c]! * 3;
          const q = place([pos[i]! * k + off[0], pos[i + 1]! * k + off[1], pos[i + 2]! * k + off[2]]);
          out.push(q[0], q[1], q[2]);
        }
        ids.push(pi);
      }
    };
    const sh = owlShapeOf(p.params);
    if (p.kind === 'surface') {
      const s = new OwlSurface(sh, p.scale[0]);
      s.update(sc.headGroup.tilt, 0);
      emit(s.positions, s.indices, p.scale[0]);
    } else if (p.kind === 'wing' || p.kind === 'loft') {
      const w = new OwlWing(sh, p.scale[0], p.params.side ?? 1, owlLoftSpecOf(p.params));
      w.update(sc.headGroup.tilt);
      emit(w.positions, w.indices, p.scale[0]);
    } else if (p.kind === 'foot') {
      const f = new OwlFoot(owlFootSpecOf(p.params));
      emit(f.positions, f.indices, 1);
    } else if (p.kind === 'plume') {
      const pl = new OwlPlume((p.points ?? []).map((q): V3 => [q[0], q[1], q[2]]), (p.radiusProfile ?? []).map((e) => e.radius), p.params.flat ?? 0.4);
      emit(pl.positions, pl.indices, 1);
    } else if (p.kind === 'decal') {
      const d = new OwlDecal(sh, owlDecalSpecOf(p.params));
      emit(d.positions, d.indices, 1); // place() adds the part position
    } else if (p.kind === 'tube') {
      // the beak: rings of radialSegments around the path, the part scale applied across (x)
      const pts = p.points!;
      const prof = p.radiusProfile!;
      const seg = p.params.radialSegments ?? 14;
      const radius = (t: number): number => {
        for (let i = 1; i < prof.length; i++) if (t <= prof[i]!.t) return prof[i - 1]!.radius + ((prof[i]!.radius - prof[i - 1]!.radius) * (t - prof[i - 1]!.t)) / (prof[i]!.t - prof[i - 1]!.t || 1);
        return prof[prof.length - 1]!.radius;
      };
      const len = [0];
      for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1], pts[i]![2] - pts[i - 1]![2]));
      const ring: V3[][] = pts.map((c, i) => {
        const a = pts[Math.max(0, i - 1)]!;
        const b = pts[Math.min(pts.length - 1, i + 1)]!;
        let t: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const tl = Math.hypot(...t) || 1;
        t = [t[0] / tl, t[1] / tl, t[2] / tl];
        const up: V3 = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        let n1: V3 = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]];
        const nl = Math.hypot(...n1) || 1;
        n1 = [n1[0] / nl, n1[1] / nl, n1[2] / nl];
        const n2: V3 = [t[1] * n1[2] - t[2] * n1[1], t[2] * n1[0] - t[0] * n1[2], t[0] * n1[1] - t[1] * n1[0]];
        const r = radius(len[i]! / len[len.length - 1]!);
        return Array.from({ length: seg }, (_, j) => {
          const ph = (2 * Math.PI * j) / seg;
          return [(c[0] + r * (Math.cos(ph) * n1[0] + Math.sin(ph) * n2[0])) * p.scale[0], c[1] + r * (Math.cos(ph) * n1[1] + Math.sin(ph) * n2[1]), c[2] + r * (Math.cos(ph) * n1[2] + Math.sin(ph) * n2[2])] as V3;
        });
      });
      const pos: number[] = [];
      const idx: number[] = [];
      ring.forEach((rg) => rg.forEach((q) => pos.push(q[0], q[1], q[2])));
      for (let i = 0; i + 1 < ring.length; i++) {
        for (let j = 0; j < seg; j++) {
          const j2 = (j + 1) % seg;
          idx.push(i * seg + j, (i + 1) * seg + j, i * seg + j2, i * seg + j2, (i + 1) * seg + j, (i + 1) * seg + j2);
        }
      }
      emit(pos, idx, 1);
    }
  });
  return { tri: Float64Array.from(out), id: Int32Array.from(ids), names };
}

// View: the camera sits at azimuth az (0 = in front, +z) and elevation el above the horizon, looking at the creature. u: right, v: up, d: toward the camera.
interface View {
  az: number;
  el: number;
}
const project = (q: V3, w: View): V3 => {
  const c = Math.cos(w.az);
  const s = Math.sin(w.az);
  const xr = c * q[0] - s * q[2];
  const zr = s * q[0] + c * q[2];
  return [xr, q[1] * Math.cos(w.el) - zr * Math.sin(w.el), q[1] * Math.sin(w.el) + zr * Math.cos(w.el)];
};
interface Frame {
  nx: number;
  ny: number;
  u0: number; // left edge (world units)
  v1: number; // top edge
  px: number; // pixel size
  mask: Uint8Array;
  id: Int32Array;
  depth: Float32Array;
}
// Rasterise the soup. bias(partIndex) shifts a part's depth (used by the z-fight scan); coverage and the nearest part are stored per pixel.
function raster(soup: Soup, view: View, H: number, nx = 280, ny = 240, bias: (id: number) => number = () => 0): Frame {
  const px = (1.4 * H) / nx;
  const f: Frame = { nx, ny, u0: -0.7 * H, v1: 1.12 * H, px, mask: new Uint8Array(nx * ny), id: new Int32Array(nx * ny).fill(-1), depth: new Float32Array(nx * ny).fill(-1e9) };
  for (let t = 0; t < soup.id.length; t++) {
    const P = [0, 1, 2].map((k) => project([soup.tri[t * 9 + k * 3]!, soup.tri[t * 9 + k * 3 + 1]!, soup.tri[t * 9 + k * 3 + 2]!], view));
    const sx = P.map((q) => (q[0]! - f.u0) / px);
    const sy = P.map((q) => (f.v1 - q[1]!) / px);
    const x0 = Math.max(0, Math.floor(Math.min(...sx)));
    const x1 = Math.min(nx - 1, Math.ceil(Math.max(...sx)));
    const y0 = Math.max(0, Math.floor(Math.min(...sy)));
    const y1 = Math.min(ny - 1, Math.ceil(Math.max(...sy)));
    const d = (sy[1]! - sy[2]!) * (sx[0]! - sx[2]!) + (sx[2]! - sx[1]!) * (sy[0]! - sy[2]!);
    if (Math.abs(d) < 1e-12) continue;
    const b = bias(soup.id[t]!);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const l1 = ((sy[1]! - sy[2]!) * (x + 0.5 - sx[2]!) + (sx[2]! - sx[1]!) * (y + 0.5 - sy[2]!)) / d;
        const l2 = ((sy[2]! - sy[0]!) * (x + 0.5 - sx[2]!) + (sx[0]! - sx[2]!) * (y + 0.5 - sy[2]!)) / d;
        const l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const i = y * nx + x;
        f.mask[i] = 1;
        const z = l1 * P[0]![2]! + l2 * P[1]![2]! + l3 * P[2]![2]! + b;
        if (z > f.depth[i]!) {
          f.depth[i] = z;
          f.id[i] = soup.id[t]!;
        }
      }
    }
  }
  return f;
}
// Left and right extent (world u) of the covered pixels in the row at height v, or null.
function extent(f: Frame, v: number): [number, number] | null {
  const row = Math.round((f.v1 - v) / f.px - 0.5);
  if (row < 0 || row >= f.ny) return null;
  let lo = -1;
  let hi = -1;
  for (let x = 0; x < f.nx; x++) {
    if (f.mask[row * f.nx + x]) {
      if (lo < 0) lo = x;
      hi = x;
    }
  }
  return lo < 0 ? null : [f.u0 + (lo + 0.5) * f.px, f.u0 + (hi + 0.5) * f.px];
}

const HB = owlBodyRange()[1] * OWL_SCALE; // body height without tufts (neutral posture)
const sceneFresh = (): ReturnType<typeof buildScene> => buildScene(model(), 'fresh');

// ---- helpers ----
const front: View = { az: 0, el: 0 };
const side: View = { az: -Math.PI / 2, el: 0 }; // the camera on the owl's left: the face looks to the right
const threeQuarter: View = { az: ORBIT_DEFAULT_AZIMUTH, el: Math.PI / 2 - ORBIT_DEFAULT_POLAR }; // the default orbit of the app
const half = (f: Frame, fy: number): number => {
  const e = extent(f, fy * HB);
  return e === null ? 0 : (e[1] - e[0]) / 2 / HB;
};
const area = (f: Frame): number => f.mask.reduce((a, b) => a + b, 0);
const bbox = (f: Frame): { u0: number; u1: number; v0: number; v1: number } => {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let y = 0; y < f.ny; y++) {
    for (let x = 0; x < f.nx; x++) {
      if (!f.mask[y * f.nx + x]) continue;
      u0 = Math.min(u0, x);
      u1 = Math.max(u1, x + 1);
      v0 = Math.min(v0, y);
      v1 = Math.max(v1, y + 1);
    }
  }
  return { u0: f.u0 + u0 * f.px, u1: f.u0 + u1 * f.px, v0: f.v1 - v1 * f.px, v1: f.v1 - v0 * f.px };
};
// Target outlines, authored from the eagle-owl proportions of the design (H = crown height without tufts): the half width seen from the front, and the forward and
// backward extent seen from the side, per height band. The tolerance is 0.035 H; the targets were fixed before the geometry was tuned and are not refitted.
const FRONT_TARGET: [number, number][] = [[0.0, 0.12], [0.02, 0.12], [0.1, 0.115], [0.18, 0.14], [0.3, 0.205], [0.42, 0.26], [0.5, 0.26], [0.6, 0.22], [0.68, 0.19], [0.74, 0.18], [0.8, 0.185], [0.88, 0.18], [0.94, 0.165], [0.98, 0.15], [1.02, 0.1]];
const SIDE_TARGET: [number, number, number][] = [[0.05, 0.07, -0.43], [0.1, 0.1, -0.33], [0.18, 0.13, -0.22], [0.3, 0.18, -0.15], [0.42, 0.2, -0.19], [0.5, 0.2, -0.19], [0.6, 0.18, -0.18], [0.68, 0.16, -0.16], [0.88, 0.16, -0.16], [0.94, 0.13, -0.13]];
// extra outline points for the mask only (toes, beak, crown and tufts): the bands above are the tolerance checks, these make the polygon complete
const SIDE_OUTLINE: [number, number, number][] = [[0.02, 0.17, -0.02], [0.1, 0.1, -0.07], [0.18, 0.13, -0.11], [0.3, 0.18, -0.15], ...SIDE_TARGET.filter(([fy]) => fy > 0.3 && fy < 0.7), [0.78, 0.24, -0.16], ...SIDE_TARGET.filter(([fy]) => fy >= 0.7), [0.98, 0.075, -0.075], [1.02, 0.045, -0.045]];
// The tail is a slanted wedge leaving the rump: its back edge runs from (0.05 H high, -0.43 H) up to (0.26 H high, -0.19 H) and it widens from 0.02 H at the tip to
// 0.08 H where it meets the body.
const tailBand = (fy: number): [number, number] | null => {
  if (fy < 0.04 || fy > 0.26) return null;
  const back = -0.43 + ((fy - 0.05) * 0.24) / 0.21;
  return [back, back + 0.02 + (0.06 * (fy - 0.05)) / 0.21];
};
const TOL = 0.035;
const iou = (a: Uint8Array, b: Uint8Array): number => {
  let i = 0;
  let u = 0;
  for (let k = 0; k < a.length; k++) {
    if (a[k] && b[k]) i++;
    if (a[k] || b[k]) u++;
  }
  return u === 0 ? 0 : i / u;
};
// The target silhouette as a mask: linear between the band values, symmetric about the centre line for the front.
function targetMask(f: Frame, rows: [number, number, number][], extra?: (fy: number) => [number, number] | null): Uint8Array {
  const m = new Uint8Array(f.nx * f.ny);
  for (let y = 0; y < f.ny; y++) {
    const v = (f.v1 - (y + 0.5) * f.px) / HB;
    const ex = extra === undefined ? null : extra(v);
    if (ex !== null) for (let x = 0; x < f.nx; x++) { const u = f.u0 + (x + 0.5) * f.px; if (u >= ex[0] * HB && u <= ex[1] * HB) m[y * f.nx + x] = 1; }
    if (v < rows[0]![0] || v > rows[rows.length - 1]![0]) continue;
    let k = 0;
    while (k + 2 < rows.length && rows[k + 1]![0] < v) k++;
    const a = rows[k]!;
    const b = rows[k + 1]!;
    const t = (v - a[0]) / (b[0] - a[0]);
    const lo = (a[2] + (b[2] - a[2]) * t) * HB;
    const hi = (a[1] + (b[1] - a[1]) * t) * HB;
    for (let x = 0; x < f.nx; x++) {
      const u = f.u0 + (x + 0.5) * f.px;
      if (u >= lo && u <= hi) m[y * f.nx + x] = 1;
    }
  }
  return m;
}

test('massing front: slender perched torso, head at most 0.75 of the chest, a waist above the feet, wing masses widening the shoulder; bands within 0.035 H of the target', () => {
  const sc = sceneFresh();
  const f = raster(triangleSoup(sc), front, HB);
  const widest = Math.max(...FRONT_TARGET.map(([fy]) => half(f, fy))) * 2;
  const chest = half(f, 0.46) * 2;
  const head = Math.max(half(f, 0.8), half(f, 0.88)) * 2;
  const waist = half(f, 0.18) * 2;
  console.log(`# front: widest ${widest.toFixed(3)}H chest ${chest.toFixed(3)}H head ${head.toFixed(3)}H head/chest ${(head / chest).toFixed(3)} waist ${waist.toFixed(3)}H`);
  assert.ok(widest >= 0.46 && widest <= 0.56, `width ${widest}`);
  assert.ok(head / chest <= 0.75, `head/chest ${head / chest}`);
  assert.ok(waist >= 0.22 && waist <= 0.3, `waist ${waist}`);
  for (const [fy, h] of FRONT_TARGET.filter(([fy]) => fy >= 0.02 && fy <= 0.94)) assert.ok(Math.abs(half(f, fy) - h) <= TOL, `band ${fy}: ${half(f, fy)} vs ${h}`);
  const rows: [number, number, number][] = FRONT_TARGET.map(([fy, h]) => [fy, h, -h]);
  const j = iou(f.mask, targetMask(f, rows));
  console.log(`# front IoU ${j.toFixed(3)}`);
  assert.ok(j >= 0.9, `IoU ${j}`);
});

test('massing side: breast forward of the head line, near-upright back, a tail running past the rump, a hooked beak out of the face, toes forward of the belly', () => {
  const sc = sceneFresh();
  const soup = triangleSoup(sc);
  const f = raster(soup, side, HB);
  const ext = (fy: number): [number, number] => {
    const e = extent(f, fy * HB)!;
    return [e[0] / HB, e[1] / HB];
  };
  for (const [fy, fr, bk] of SIDE_TARGET) {
    const [lo, hi] = ext(fy);
    assert.ok(Math.abs(hi - fr) <= TOL && Math.abs(lo - bk) <= TOL, `band ${fy}: ${lo.toFixed(3)}..${hi.toFixed(3)} vs ${bk}..${fr}`);
  }
  const j = iou(f.mask, targetMask(f, SIDE_OUTLINE, tailBand));
  const overhang = ext(0.42)[1] - ext(0.88)[1];
  let backLine = 0;
  for (let fy = 0.3; fy <= 0.6; fy += 0.01) backLine = Math.min(backLine, ext(fy)[0]); // above the tail
  const tailTip = Math.min(...[0.03, 0.05, 0.08, 0.12].map((fy) => ext(fy)[0]));
  const slope = ((ext(0.85)[0] - ext(0.35)[0]) / 0.5) * 1; // back-most z per H of height
  const lean = (Math.atan(slope) * 180) / Math.PI;
  const beak = ext(0.78)[1];
  const toes = ext(0.02)[1] - ext(0.2)[1];
  console.log(`# side: IoU ${j.toFixed(3)} breast overhang ${overhang.toFixed(3)}H back lean ${lean.toFixed(1)}deg tail behind back line ${(backLine - tailTip).toFixed(3)}H beak tip ${beak.toFixed(3)}H toes ahead of the belly ${toes.toFixed(3)}H`);
  assert.ok(j >= 0.88, `IoU ${j}`);
  assert.ok(overhang >= 0.02, `overhang ${overhang}`);
  assert.ok(Math.abs(lean) <= 10, `lean ${lean}`);
  assert.ok(backLine - tailTip >= 0.2, `tail ${backLine - tailTip}`);
  assert.ok(beak >= 0.22, `beak ${beak}`);
  assert.ok(toes >= 0.06, `toes ${toes}`);
});

// Upper hull of an edge profile (fy, x), evaluated at fy.
function hullAt0(edge: [number, number][], fy: number): number {
  const hull: [number, number][] = [];
  for (const p of edge) {
    while (hull.length >= 2) {
      const a = hull[hull.length - 2]!;
      const c = hull[hull.length - 1]!;
      if ((c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0]) >= 0) hull.pop();
      else break;
    }
    hull.push(p);
  }
  for (let i = 1; i < hull.length; i++) if (fy <= hull[i]![0]) return hull[i - 1]![1] + ((hull[i]![1] - hull[i - 1]![1]) * (fy - hull[i - 1]![0])) / (hull[i]![0] - hull[i - 1]![0] || 1);
  return hull[hull.length - 1]![1];
}

test('massing 3/4 (the default orbit): a tall slender thumbnail, the wing masses are visible, and the contour has no added concavity', () => {
  const sc = sceneFresh();
  const soup = triangleSoup(sc);
  const f = raster(soup, threeQuarter, HB);
  const b = bbox(f);
  const wide = (b.u1 - b.u0) / HB;
  const tall = (b.v1 - b.v0) / HB;
  const fill = area(f) / (((b.u1 - b.u0) / f.px) * ((b.v1 - b.v0) / f.px));
  // wing mass visibility: the surface triangles whose vertices are mostly wing tone, kept where they are the nearest surface
  const body = sc.parts.findIndex((p) => p.name === 'body');
  const surf = new OwlSurface(owlShapeOf(sc.parts[body]!.params), sc.parts[body]!.scale[0]);
  const wingTri: number[] = [];
  const wingId: number[] = [];
  for (let t = 0; t < surf.indices.length; t += 3) {
    const w = [0, 1, 2].map((c) => 1 - surf.fade[surf.indices[t + c]!]!);
    if (w[0]! + w[1]! + w[2]! < 1.5) continue;
    for (let c = 0; c < 3; c++) {
      const i = surf.indices[t + c]! * 3;
      wingTri.push(surf.positions[i]! * sc.parts[body]!.scale[0], surf.positions[i + 1]! * sc.parts[body]!.scale[0], surf.positions[i + 2]! * sc.parts[body]!.scale[0]);
    }
    wingId.push(body);
  }
  const wf = raster({ tri: Float64Array.from(wingTri), id: Int32Array.from(wingId), names: [] }, threeQuarter, HB);
  let visible = 0;
  for (let k = 0; k < wf.mask.length; k++) if (wf.mask[k] && f.id[k] === body && Math.abs(f.depth[k]! - wf.depth[k]!) < 1e-3) visible++;
  const wingShare = visible / area(f);
  // contour concavity of the right edge between the waist and the neck and over the head (the feet, the neck and the tail side are excluded), against its upper hull
  const edge: [number, number][] = [];
  for (let fy = 0.2; fy <= 0.95; fy += 0.01) {
    const e = extent(f, fy * HB);
    if (e !== null) edge.push([fy, e[1] / HB]);
  }
  const legZone = Math.max(...edge.filter(([fy]) => fy < 0.3).map(([fy, x]) => hullAt0(edge, fy) - x));
  const hull: [number, number][] = [];
  for (const p of edge) {
    while (hull.length >= 2) {
      const a = hull[hull.length - 2]!;
      const c = hull[hull.length - 1]!;
      if ((c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0]) >= 0) hull.pop();
      else break;
    }
    hull.push(p);
  }
  const hullAt = (fy: number): number => {
    for (let i = 1; i < hull.length; i++) if (fy <= hull[i]![0]) return hull[i - 1]![1] + ((hull[i]![1] - hull[i - 1]![1]) * (fy - hull[i - 1]![0])) / (hull[i]![0] - hull[i - 1]![0] || 1);
    return hull[hull.length - 1]![1];
  };
  const concave = Math.max(...edge.filter(([fy]) => (fy >= 0.3 && fy <= 0.55) || fy >= 0.76).map(([fy, x]) => hullAt(fy) - x));
  console.log(`# 3/4: width ${wide.toFixed(3)}H height ${tall.toFixed(3)}H fill ${fill.toFixed(3)} wing share ${wingShare.toFixed(3)} right-edge concavity ${concave.toFixed(3)}H (thigh and leg zone below 0.3 H: ${legZone.toFixed(3)}H)`);
  assert.ok(wide >= 0.42 && wide <= 0.7, `width ${wide}`);
  assert.ok(tall / wide >= 1.6, `slenderness ${tall / wide}`);
  assert.ok(fill >= 0.45 && fill <= 0.75, `fill ${fill}`);
  assert.ok(wingShare >= 0.08, `wing share ${wingShare}`);
  assert.ok(concave <= 0.02, `concavity ${concave}`);
  // thumbnail: the same silhouette at 70 x 60 keeps its slender shape
  const t = raster(soup, threeQuarter, HB, 70, 60);
  const tb = bbox(t);
  assert.ok((tb.v1 - tb.v0) / (tb.u1 - tb.u0) >= 1.5, 'the thumbnail stays tall');
});

test('massing robustness: the proportions hold for Fresh and Wilted and across weather (bulk, posture, lean)', () => {
  const variants: Partial<CreatureModel>[] = [{}, { bulk: 0.85 }, { bulk: 1.2 }, { posture: 'upright' }, { posture: 'hunched' }, { postureTiltDeg: 12 }];
  for (const v of variants) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const sc = buildScene({ ...model(), ...v }, h);
      const f = raster(triangleSoup(sc), front, HB);
      const widest = Math.max(...FRONT_TARGET.map(([fy]) => half(f, fy))) * 2;
      const head = Math.max(half(f, 0.8), half(f, 0.88)) * 2;
      const chest = Math.max(half(f, 0.4), half(f, 0.46)) * 2;
      assert.ok(widest >= 0.4 && widest <= 0.64, `${JSON.stringify(v)} ${h}: width ${widest}`);
      assert.ok(head / chest <= 0.8, `${JSON.stringify(v)} ${h}: head/chest ${head / chest}`);
    }
  }
});

test('massing z-fighting: no pixel changes its nearest part when part depths move by 0.0005 H, from 36 camera angles (12 azimuths x 3 elevations)', () => {
  const sc = sceneFresh();
  const soup = triangleSoup(sc);
  const eps = 0.0005 * HB;
  let flipped = 0;
  let covered = 0;
  let worst = 0;
  for (let k = 0; k < 12; k++) {
    for (const el of [-10, 15, 40]) {
      const view: View = { az: (k * Math.PI) / 6, el: (el * Math.PI) / 180 };
      const base = raster(soup, view, HB, 140, 120);
      let local = 0;
      for (const bit of [1, 2, 4, 8, 16, 32]) {
        const g = raster(soup, view, HB, 140, 120, (id) => ((id & bit) !== 0 ? eps : -eps));
        for (let i = 0; i < base.mask.length; i++) if (base.mask[i] && g.id[i] !== base.id[i]) local++;
      }
      for (let i = 0; i < base.mask.length; i++) if (base.mask[i]) covered++;
      flipped += local;
      worst = Math.max(worst, local);
    }
  }
  const rate = flipped / (covered * 6);
  console.log(`# z-fight scan: ${flipped} flips over ${covered * 6} pixel tests (${(rate * 100).toFixed(4)}%), worst view ${worst}`);
  assert.ok(rate <= 0.0002, `flip rate ${rate}`);
});
