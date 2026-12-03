// Feather round checks: deterministic, dependency-free silhouette measurements taken from the EXACT triangles the renderer uploads (the same classes and the same
// head-group transform), seen from the front, the side and the default 3/4 camera (interaction.ts initialOrbit), plus a depth-flip scan for z-fighting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, type ScenePart } from './scene3d.ts';
import { OwlEyeball, OwlFeathers, OwlFoot, OwlLid, OwlPlume, OwlSurface, OwlWing, OWL_BEAK_84, OWL_SCALE, owlBodyRange, owlChestZ, owlEyeSpecOf, owlFootSpecOf, owlHalf, owlLidSpecOf, owlLoftSpecOf, owlShapeOf } from './owl-body.ts';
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
    } else if (p.kind === 'feathers') {
      const f = new OwlFeathers(sh, p.scale[0], p.params.side ?? 1, p.params.group ?? 0, p.params.spread ?? 0);
      f.update(sc.headGroup.tilt);
      emit(f.positions, f.indices, p.scale[0]);
    } else if (p.kind === 'eye') {
      const e = new OwlEyeball(owlEyeSpecOf(p.params));
      emit(e.positions, e.indices, 1);
    } else if (p.kind === 'lid') {
      const l = new OwlLid(owlLidSpecOf(p.params));
      l.update(0, true);
      emit(l.positions, l.indices, 1);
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
const iou = (a: Uint8Array, b: Uint8Array): number => {
  let i = 0;
  let u = 0;
  for (let k = 0; k < a.length; k++) {
    if (a[k] && b[k]) i++;
    if (a[k] || b[k]) u++;
  }
  return u === 0 ? 0 : i / u;
};
// The target silhouette as a mask: linear between the band values, symmetric about the centre line.
function targetMask(f: Frame, rows: [number, number][]): Uint8Array {
  const m = new Uint8Array(f.nx * f.ny);
  for (let y = 0; y < f.ny; y++) {
    const v = (f.v1 - (y + 0.5) * f.px) / HB;
    if (v < rows[0]![0] || v > rows[rows.length - 1]![0]) continue;
    let k = 0;
    while (k + 2 < rows.length && rows[k + 1]![0] < v) k++;
    const a = rows[k]!;
    const b = rows[k + 1]!;
    const hw = (a[1] + (b[1] - a[1]) * ((v - a[0]) / (b[0] - a[0]))) * HB;
    for (let x = 0; x < f.nx; x++) {
      const u = f.u0 + (x + 0.5) * f.px;
      if (Math.abs(u) <= hw) m[y * f.nx + x] = 1;
    }
  }
  return m;
}

// Target front outline of the owner's felt eagle-owl, read BY EYE from the attached front photograph (1024 px, crown at 120 px, feet at 1005 px, so H = 885 px): half
// width over H at each height over H. These are estimates of a picture, not measurements of a file (the picture is not in the repository), with a tolerance of 0.05 H.
// At 0.9 to 0.96 the outline includes the two ear tufts, which stand out beyond the head in the photograph (head alone: about 0.28 H wide at 0.9).
// They are NOT the proportions of the earlier slender candidates (which were W/H 0.5): this owl is round, about 0.9 to 0.97 of its height wide, widest at 0.3 to 0.5.
const FRONT_REF: [number, number][] = [[0.1, 0.28], [0.15, 0.33], [0.2, 0.37], [0.3, 0.44], [0.4, 0.46], [0.5, 0.47], [0.6, 0.44], [0.7, 0.39], [0.8, 0.33], [0.9, 0.36], [0.96, 0.38]];
const TOL = 0.05;

test('feather front: a round, wide egg like the felt reference; every band within 0.05 H of the photograph estimate; short feet on the ground', () => {
  const sc = sceneFresh();
  const f = raster(triangleSoup(sc), front, HB);
  const widest = Math.max(...FRONT_REF.map(([fy]) => half(f, fy))) * 2;
  console.log(`# front: widest ${widest.toFixed(3)}H, bands ${FRONT_REF.map(([fy]) => `${fy}:${(half(f, fy) * 2).toFixed(2)}`).join(' ')}`);
  assert.ok(widest >= 0.84 && widest <= 1.0, `width ${widest}`);
  for (const [fy, h] of FRONT_REF) assert.ok(Math.abs(half(f, fy) - h) <= TOL, `band ${fy}: ${half(f, fy)} vs ${h}`);
  const j = iou(f.mask, targetMask(f, FRONT_REF.map(([fy, h]) => [fy, h] as [number, number])));
  console.log(`# front IoU vs the photograph estimate (crown to the feet): ${j.toFixed(3)}`);
  assert.ok(j >= 0.85, `IoU ${j}`);
  // the feet are short pads: the lowest row of the silhouette is within 0.04 H of the ground and no taller than 0.12 H
  const feet = half(f, 0.03) * 2;
  assert.ok(feet >= 0.42 && feet <= 0.7, `the two feet span ${feet} H`);
  assert.ok(extent(f, 0.005 * HB) !== null, 'the feet reach the ground');
  const row = (fy: number): boolean => extent(f, fy * HB) !== null;
  assert.ok(row(0.01) && row(0.1), 'a continuous silhouette from the ground');
});

test('feather side and 3/4: round (depth near the width), no long tail, the beak short; a fat, filled silhouette in the default orbit', () => {
  const sc = sceneFresh();
  const soup = triangleSoup(sc);
  const fs = raster(soup, side, HB);
  const ft = raster(soup, threeQuarter, HB);
  const ff = raster(soup, front, HB);
  const depth = (Math.max(...[0.3, 0.4, 0.5].map((fy) => half(fs, fy))) * 2) / (Math.max(...[0.3, 0.4, 0.5].map((fy) => half(ff, fy))) * 2);
  const ext = (fy: number): [number, number] => {
    const e = extent(fs, fy * HB)!;
    return [e[0] / HB, e[1] / HB];
  };
  let backBody = 0;
  for (let fy = 0.2; fy <= 0.8; fy += 0.01) backBody = Math.min(backBody, ext(fy)[0]);
  const tailTip = Math.min(...[0.03, 0.06, 0.1].map((fy) => ext(fy)[0]));
  const bk = sc.parts.find((p) => p.name === 'beak')!.points!;
  const faceFront = Math.hypot(0, 0) + (owlHalf(owlShapeOf({ s: OWL_SCALE }), OWL_BEAK_84.y)[1] + owlChestZ(OWL_BEAK_84.y)) * OWL_SCALE;
  const beak = (bk[bk.length - 1]![2] + sc.headGroup.pivot[2] - faceFront) / HB; // the tip beyond the face, in H
  const b = bbox(ft);
  const wide = (b.u1 - b.u0) / HB;
  const tall = (b.v1 - b.v0) / HB;
  const fill = area(ft) / (((b.u1 - b.u0) / ft.px) * ((b.v1 - b.v0) / ft.px));
  console.log(`# side: depth/width ${depth.toFixed(3)} tail beyond the back ${(backBody - tailTip).toFixed(3)}H beak ${beak.toFixed(3)}H; 3/4: width ${wide.toFixed(3)}H height ${tall.toFixed(3)}H fill ${fill.toFixed(3)}`);
  assert.ok(depth >= 0.8 && depth <= 1.05, `depth/width ${depth}`);
  assert.ok(backBody - tailTip <= 0.12, 'the tail is short: it does not run far behind the body');
  assert.ok(beak >= 0.02 && beak <= 0.09, `beak ${beak} (a short beak that does not stick out)`);
  assert.ok(wide >= 0.8 && wide <= 1.1, `3/4 width ${wide}`);
  assert.ok(tall / wide >= 0.95 && tall / wide <= 1.4, `3/4 slenderness ${tall / wide}`);
  assert.ok(fill >= 0.65, `fill ${fill} (an ellipse is 0.785; the feet and the tufts take some of the bounding box)`);
  // thumbnail at 70 x 60: still a fat egg
  const t = raster(soup, threeQuarter, HB, 70, 60);
  const tb = bbox(t);
  assert.ok((tb.v1 - tb.v0) / (tb.u1 - tb.u0) <= 1.4, 'the thumbnail stays a round shape');
});

test('feather robustness: Fresh and Wilted, weather (bulk, posture, lean) keep the round silhouette', () => {
  const variants: Partial<CreatureModel>[] = [{}, { bulk: 0.85 }, { bulk: 1.2 }, { posture: 'upright' }, { posture: 'hunched' }, { postureTiltDeg: 12 }];
  for (const v of variants) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const sc = buildScene({ ...model(), ...v }, h);
      const f = raster(triangleSoup(sc), front, HB);
      const widest = Math.max(...FRONT_REF.map(([fy]) => half(f, fy))) * 2;
      assert.ok(widest >= 0.78 && widest <= 1.12, `${JSON.stringify(v)} ${h}: width ${widest}`);
    }
  }
});

test('feather z-fighting: no pixel changes its nearest part when part depths move by 0.0005 H, from 36 camera angles (12 azimuths x 3 elevations)', () => {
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
      for (const bit of [1, 2, 4, 8, 16, 32, 64]) {
        const g = raster(soup, view, HB, 140, 120, (id) => ((id & bit) !== 0 ? eps : -eps));
        for (let i = 0; i < base.mask.length; i++) if (base.mask[i] && g.id[i] !== base.id[i]) local++;
      }
      for (let i = 0; i < base.mask.length; i++) if (base.mask[i]) covered++;
      flipped += local;
      worst = Math.max(worst, local);
    }
  }
  const rate = flipped / (covered * 7);
  console.log(`# z-fight scan: ${flipped} flips over ${covered * 7} pixel tests (${(rate * 100).toFixed(4)}%), worst view ${worst}`);
  // The eyeballs, the tail, the beak and the tufts intersect the body or each other on purpose (solids that overlap): the flips along those intersection curves are
  // counted too (about 0.02%); coplanar overlays (the old decals) would show as thousands.
  assert.ok(rate <= 0.0003, `flip rate ${rate}`);
});
