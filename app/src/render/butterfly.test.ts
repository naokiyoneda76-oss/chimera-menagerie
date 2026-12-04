import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import {
  BUTTERFLY_ANTENNA, BUTTERFLY_BODY_WIDTH_PER_H, BUTTERFLY_FLAP_MAX, BUTTERFLY_HINGE, BUTTERFLY_SKULL, BUTTERFLY_SPINE_RINGS, BUTTERFLY_SPINE_SEGMENTS, BUTTERFLY_WING_COLS, BUTTERFLY_WING_ROWS,
  BUTTERFLY_BLINK_MIN_SCALE, BUTTERFLY_EYE, advanceMotionTime, buildScene, butterflyBlinkAmount, butterflyBlinkPose, butterflyRibbonA, butterflyRibbonB, butterflyFlapRotationY, butterflyFullness, butterflyIdle, butterflyRibbonMesh, butterflySpine, butterflySpineMesh,
  butterflyRibbonUV, butterflyWingEdge, butterflyWingGround, butterflyWingPoint, butterflyWingTexture, composeButterflyPose, headShade, liftButterflySpine, motionRates, mouthInnerColor, wiltColor,
  type ButterflyWingKind, type MotionRates, type ScenePart, type Vec3,
} from './scene3d.ts';
import { BLINK_MIN_SCALE, ORBIT_POLAR_MAX, ORBIT_POLAR_MIN, REACTION_MS, orbitOffset, reactionPose } from './interaction.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slicesFor = (code: number, temperatureC: number): FeedSlices => ({
  weather: { values: { temperatureC, humidityPct: 60, weatherCode: code, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Papilio xuthus', canonicalName: 'Papilio xuthus', usageKey: 1, matchType: 'EXACT', klass: 'Insecta', family: 'Papilionidae', phylum: 'Arthropoda', genus: 'Papilio', resolvedAtUtc: T },
    source: 'live', referenceTimeUtc: T,
  },
});
const butterfly = (code = 61, t = 20): CreatureModel => generateCreature(slicesFor(code, t), tokyo);
// One model per body plan, so the palettes vary.
const PLAN_MODELS = (): CreatureModel[] => [[0, 5], [61, 20], [95, 35], [71, -5], [45, 15], [51, 28]].map(([c, t]) => butterfly(c!, t!));
const variants = (): CreatureModel[] => {
  const m = butterfly();
  return [m, { ...m, bulk: 1, posture: 'neutral', postureTiltDeg: 0 }, { ...m, bulk: 0.8, posture: 'upright', postureTiltDeg: -12 }, { ...m, bulk: 1.3, posture: 'hunched', postureTiltDeg: 12 }];
};
const upright = (): CreatureModel => ({ ...butterfly(), bulk: 1, posture: 'neutral', postureTiltDeg: 0 });
const HEALTHS: HealthState[] = ['fresh', 'stale', 'emergency'];
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const deg = (r: number): number => (r * 180) / Math.PI;
const rad = (d: number): number => (d * Math.PI) / 180;
const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const spineOf = (s: ReturnType<typeof buildScene>): ScenePart => part(s.parts, 'body');
const world = (p: ScenePart): Vec3[] => (p.points as Vec3[]).map((q) => [q[0] * p.scale[0], q[1] * p.scale[0], q[2] * p.scale[0]]);
const ribbons = (s: ReturnType<typeof buildScene>): ScenePart[] => s.parts.filter((p) => p.kind === 'ribbon');
const kindOf = (p: ScenePart): ButterflyWingKind => (p.name.startsWith('fore') ? 'fore' : 'hind');
const Hb = (s: ReturnType<typeof buildScene>): number => (2 * spineOf(s).scale[0]) / BUTTERFLY_BODY_WIDTH_PER_H;

// ---- geometry helpers (closest point on a triangle, Ericson) ----
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function pointTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): number {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const dist = (q: Vec3): number => Math.hypot(...sub(p, q));
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return dist(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return dist(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return dist([a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]); }
  const cp = sub(p, c);
  const d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return dist(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return dist([a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return dist([b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]); }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return dist([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}
const vert = (m: { positions: Float32Array }, i: number): Vec3 => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
function distanceToMesh(p: Vec3, m: { positions: Float32Array; indices: Uint32Array }, from = 0, to = m.indices.length): number {
  let best = Infinity;
  for (let i = from; i < to; i += 3) {
    const d = pointTriangle(p, vert(m, m.indices[i]!), vert(m, m.indices[i + 1]!), vert(m, m.indices[i + 2]!));
    if (!Number.isNaN(d)) best = Math.min(best, d); // collapsed triangles at the ends have no plane
  }
  return best;
}
// Largest and mean distance of the vertices of a denser reference mesh from the coarse mesh.
function spineError(sp: ScenePart, rings: number, segments: number, refRings: number, refSegments: number): { max: number; mean: number } {
  const coarse = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, rings, segments);
  const ref = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, refRings, refSegments);
  let max = 0, sum = 0, n = 0;
  for (let i = 0; i < ref.positions.length / 3; i += 3) {
    const ring = Math.floor(i / refSegments);
    const t = ref.ringT[ring]!;
    let c = 0;
    while (c < rings - 1 && coarse.ringT[c + 1]! < t) c++;
    const lo = Math.max(0, c - 1) * segments * 6;
    const hi = Math.min(rings, c + 2) * segments * 6;
    const d = distanceToMesh(vert(ref, i), coarse, lo, hi);
    max = Math.max(max, d);
    sum += d;
    n++;
  }
  return { max, mean: sum / n };
}

test('only Insecta gets the spine and the ribbon wings; other families have neither', () => {
  const m = butterfly();
  for (const h of HEALTHS) {
    const s = buildScene(m, h);
    assert.equal(s.parts.filter((p) => p.kind === 'spine').length, 1);
    assert.equal(spineOf(s).name, 'body');
    assert.equal(s.parts.filter((p) => p.kind === 'ribbon').length, 4);
    assert.ok(!s.parts.some((p) => p.name === 'head' || p.name === 'neck'), 'no separate skull or neck part: the head is part of the spine');
    assert.equal(s.headGroup.baseTilt, 0);
  }
  for (const f of ['Mammalia', 'Aves', 'Syngnathidae', 'Octopodidae', 'Zzz']) {
    const s = buildScene({ ...butterfly(), headFamily: f }, 'fresh');
    assert.ok(!s.parts.some((p) => p.kind === 'spine' || p.kind === 'ribbon' || p.flap !== undefined || p.color2 !== undefined), f);
  }
});

// Radius of the spine at a fraction f of the height from the abdomen tip (0) to the eye centre line (1), in scene units.
const lowerRadius = (s: ReturnType<typeof buildScene>, f: number): number => {
  const sp = spineOf(s);
  const k = sp.scale[0];
  const R = 24;
  const mesh = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, 160, R);
  const eye = part(s.parts, 'eye-right');
  const eyeY = eye.position[1] + s.headGroup.pivot[1];
  const tipY = world(sp)[0]![1];
  const y = tipY + (eyeY - tipY) * f;
  let best = Infinity, r = 0;
  for (let i = 0; i <= 160; i++) {
    let cy = 0, mn = Infinity, mx = -Infinity;
    for (let q = 0; q < R; q++) { cy += (mesh.positions[(i * R + q) * 3 + 1]! * k) / R; const x = mesh.positions[(i * R + q) * 3]! * k; mn = Math.min(mn, x); mx = Math.max(mx, x); }
    if (Math.abs(cy - y) < best) { best = Math.abs(cy - y); r = (mx - mn) / 2; }
  }
  return r;
};

test('spine rest profile: one swept tube from the ground, slim segmented abdomen, rounder thorax, head with a soft neck, closed ends', () => {
  const s = buildScene(upright(), 'fresh');
  const sp = spineOf(s);
  assert.equal(sp.points!.length, 8);
  const prof = sp.radiusProfile!;
  assert.equal(prof[0]!.radius, 0);
  assert.equal(prof[prof.length - 1]!.radius, 0);
  assert.ok(prof.every((q, i) => i === 0 || q.t >= prof[i - 1]!.t) && prof[prof.length - 1]!.t === 1);
  const k = sp.scale[0];
  const pts = world(sp);
  const H0 = s.framing.height;
  assert.ok(pts[0]![1] > 0.03 * H0 && pts[0]![1] < 0.15 * H0, `the abdomen tip floats a little above the ground (${pts[0]![1]} of ${H0})`);
  assert.ok(pts.every((q, i) => i === 0 || q[1] > pts[i - 1]![1]), 'rises monotonically');
  const rAt = (lo: number, hi: number): number => Math.max(...prof.filter((q) => q.t >= lo && q.t <= hi).map((q) => q.radius * k));
  const head = rAt(0.7, 0.9);
  const abdomen = lowerRadius(s, 0.3);
  const waist = lowerRadius(s, 0.54);
  assert.ok(abdomen < 0.62 * head, `rounded abdomen ${abdomen} vs head ${head}: no pear`);
  assert.ok(waist < abdomen && waist > 0.3 * head, 'a short narrow thorax: narrower than the abdomen, not a thread');
  // the contour is smooth: no ring of the profile differs from its neighbours by more than 2% of the head radius outside the end caps
  const rr = prof.map((q) => q.radius * k);
  for (let i = 12; i < rr.length - 16; i += 4) assert.ok(Math.abs(rr[i + 4]! - rr[i]!) < 0.08 * head, `no step at t=${prof[i]!.t}`);
  const headBottom = Math.min(...prof.filter((q) => q.t > 0.5 && q.radius * k > 0.5 * head).map((q) => q.t));
  assert.ok(headBottom > 0.4);
  assert.ok(head > abdomen);
  const trunk = abdomen;
  // the thorax is no wider than the shared body width (0.53H); the head is about the width of the head the eyes and antennae were laid out for
  const H = Hb(s);
  assert.ok((2 * trunk) / H < BUTTERFLY_BODY_WIDTH_PER_H * 0.75, 'slimmer than the old egg-shaped body');
  near((2 * head) / H, 2 * Math.sqrt(BUTTERFLY_SKULL.semi[0] * BUTTERFLY_SKULL.semi[2]), 0.05, 'head width');
  assert.ok(pts[4]![1] > pts[3]![1] && pts[5]![1] > pts[4]![1]);
  assert.equal(sp.params.rings, BUTTERFLY_SPINE_RINGS);
  assert.equal(sp.params.segments, BUTTERFLY_SPINE_SEGMENTS);
});

test('spine: description is plain JSON, deterministic, with the head group pivot on the spine and rest tilt 0 for every health', () => {
  for (const m of variants()) {
    for (const h of HEALTHS) {
      const a = buildScene(m, h);
      assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
      assert.deepEqual(buildScene(m, h), a);
      assert.equal(a.headGroup.tilt, 0);
      world(spineOf(a))[4]!.forEach((x, i) => near(a.headGroup.pivot[i]!, x, 1.5e-4, 'pivot is the neck base knot'));
    }
    assert.equal(buildScene(m, 'fresh').framing.height, buildScene(m, 'stale').framing.height, 'framing is health independent');
  }
});

test('weather changes the mid-spine radius (monotonic, bounded), not the head lobe; the radius is the full body width at neutral', () => {
  const ratios = [0.8, 0.9, 1, 1.1, 1.3].map((bulk) => {
    const s = buildScene({ ...upright(), bulk }, 'fresh');
    const sp = spineOf(s);
    const rs = sp.radiusProfile!.map((q) => q.radius);
    const mid = Math.max(...sp.radiusProfile!.filter((q) => q.t < 0.4).map((q) => q.radius));
    const head = Math.max(...sp.radiusProfile!.filter((q) => q.t > 0.65).map((q) => q.radius));
    assert.ok(rs.every(Number.isFinite));
    return mid / head;
  });
  for (let i = 1; i < ratios.length; i++) assert.ok(ratios[i]! > ratios[i - 1]!, `mid / head grows with the bulk: ${ratios.join(', ')}`);
  near(ratios[2]! / ratios[0]!, butterflyFullness(1) / butterflyFullness(0.8), 0.02);
  assert.ok(butterflyFullness(0.8) >= 0.85 && butterflyFullness(1.3) <= 1.25 && butterflyFullness(1) === 1);
  assert.ok(butterflyFullness(-5) >= 0.85 && butterflyFullness(9) <= 1.25, 'bounded');
});

test('posture lean: the spine leans about z (sign follows the tilt, mirror image for the opposite tilt); no tilt gives a straight spine', () => {
  const m = upright();
  const pts = (t: number): Vec3[] => world(spineOf(buildScene({ ...m, postureTiltDeg: t }, 'fresh')));
  const flat = pts(0), a = pts(12), b = pts(-12);
  assert.ok(flat.every((q) => q[0] === 0));
  for (let i = 1; i < a.length; i++) {
    assert.ok(a[i]![0] <= a[i - 1]![0] + 1e-9, 'positive tilt carries the top toward -x, like the old body tilt');
    near(a[i]![0], -b[i]![0], 1e-3, 'mirror');
    near(a[i]![1], b[i]![1], 1e-3, 'mirror');
  }
  assert.ok(a[7]![0] < -0.1);
  // the lean grows smoothly up to the neck base and then stays: segment angles 0 -> tilt, then constant
  const ang = (p: Vec3[], i: number): number => Math.atan2(-(p[i]![0] - p[i - 1]![0]), p[i]![1] - p[i - 1]![1]);
  const segs = [1, 2, 3, 4, 5, 6, 7].map((i) => ang(a, i));
  assert.ok(segs.every((v, i) => i === 0 || v >= segs[i - 1]! - 1e-4) && segs[0]! > 0);
  near(segs[3]!, rad(12), 1e-4);
  near(segs[6]!, rad(12), 1e-4);
});

test('wilt droop: one smooth forward bend of the head-side spine; the head group keeps rest tilt 0; description and wilt block agree on 6 degrees', () => {
  const m = upright();
  const f = buildScene(m, 'fresh');
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = buildScene(m, h);
    assert.equal(w.headGroup.tilt, 0);
    near(w.wilt!.headTilt, rad(6), 1e-9);
  }
  assert.equal(f.wilt, null);
  // segment angles of the bent spine against the same spine without droop: 0 up to the neck base, a single ramp, then the droop angle stays
  const input = { sw: 1.1, sy: 1.3, lift: 0.4, pivotY: 1.9, leanRad: 0, fullness: 1 };
  const rest = butterflySpine({ ...input, droopRad: 0 }).ctrl;
  const bent = butterflySpine({ ...input, droopRad: rad(6) }).ctrl;
  const seg = (c: Vec3[], i: number): number => Math.atan2(c[i]![2] - c[i - 1]![2], c[i]![1] - c[i - 1]![1]);
  const diffs = [1, 2, 3, 4, 5, 6, 7].map((i) => seg(bent, i) - seg(rest, i));
  diffs.forEach((d, i) => {
    assert.ok(d >= -1e-9 && d <= rad(6) + 1e-9, `angle ${deg(d)} stays between 0 and the droop`);
    if (i > 0) assert.ok(d >= diffs[i - 1]! - 1e-9, 'monotonic');
  });
  near(diffs[3]!, 0, 1e-9, 'straight up to the neck base');
  near(diffs[6]!, rad(6), 1e-9, 'head rigid at the droop angle');
  // the head moves forward and down, the body below the neck base does not
  assert.deepEqual(bent.slice(0, 5), rest.slice(0, 5));
  assert.ok(bent[7]![2] > rest[7]![2] && bent[7]![1] < rest[7]![1]);
  // in the scene the head parts are carried by the bent spine: the droop turns the eyes about x by the droop angle
  const w = buildScene(m, 'stale');
  near(part(w.parts, 'eye-left').rotation[0], rad(6), 1e-3);
  assert.equal(part(f.parts, 'eye-left').rotation[0], 0);
  // wilted: the whole spine is 5% lower and 2% wider, as the egg body was
  const hf = Math.max(...world(spineOf(f)).map((q) => q[1]));
  const hw = Math.max(...world(spineOf(w)).map((q) => q[1]));
  assert.ok(hw / hf > 0.94 && hw / hf < 0.975, `height ratio ${hw / hf}`);
  near(spineOf(w).scale[0] / spineOf(f).scale[0], 1.02, 1e-3);
});

test('spine mesh health: finite, closed ends, outward winding, every interior edge shared by two triangles', () => {
  for (const m of variants()) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const sp = spineOf(buildScene(m, h));
      const mesh = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, BUTTERFLY_SPINE_RINGS, BUTTERFLY_SPINE_SEGMENTS);
      const n = (BUTTERFLY_SPINE_RINGS + 1) * BUTTERFLY_SPINE_SEGMENTS;
      assert.equal(mesh.positions.length, n * 3);
      assert.equal(mesh.indices.length, BUTTERFLY_SPINE_RINGS * BUTTERFLY_SPINE_SEGMENTS * 6);
      assert.ok(mesh.positions.every(Number.isFinite));
      assert.ok(mesh.indices.every((i) => i < n));
      // ends collapse to a point
      for (const ring of [0, BUTTERFLY_SPINE_RINGS]) {
        const first = vert(mesh, ring * BUTTERFLY_SPINE_SEGMENTS);
        for (let s = 1; s < BUTTERFLY_SPINE_SEGMENTS; s++) near(Math.hypot(...sub(vert(mesh, ring * BUTTERFLY_SPINE_SEGMENTS + s), first)), 0, 1e-6);
      }
      // signed volume > 0 means the triangles face outward
      let vol = 0;
      const edges = new Map<string, number>();
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => vert(mesh, mesh.indices[i + k]!)) as [Vec3, Vec3, Vec3];
        vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
        for (let k = 0; k < 3; k++) {
          const u = mesh.indices[i + k]!, v = mesh.indices[i + ((k + 1) % 3)]!;
          const key = u < v ? `${u}-${v}` : `${v}-${u}`;
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      assert.ok(vol > 0, `outward winding, volume ${vol}`);
      // the end rings are collapsed, so their ring edges are degenerate; every other edge is shared by exactly two triangles
      const bad = [...edges.entries()].filter(([key, c]) => {
        if (c === 2) return false;
        const [u, v] = key.split('-').map(Number) as [number, number];
        const ring = (x: number): number => Math.floor(x / BUTTERFLY_SPINE_SEGMENTS);
        return !(ring(u) === ring(v) && (ring(u) === 0 || ring(u) === BUTTERFLY_SPINE_RINGS));
      });
      assert.equal(bad.length, 0);
    }
  }
});

test('spine tessellation: 64 rings x 20 vertices is within 1% of the body diameter of a 4x denser reference (224 x 80); the 48 x 14 tube defaults are untouched', () => {
  const s = buildScene(upright(), 'fresh');
  const sp = spineOf(s);
  const width = 2 * sp.params.radius! * sp.scale[0];
  const e = spineError(sp, BUTTERFLY_SPINE_RINGS, BUTTERFLY_SPINE_SEGMENTS, BUTTERFLY_SPINE_RINGS * 4, BUTTERFLY_SPINE_SEGMENTS * 4);
  assert.ok((e.max * sp.scale[0]) / width < 0.01, `max deviation ${((100 * e.max * sp.scale[0]) / width).toFixed(3)}% of the diameter`);
  assert.ok((e.mean * sp.scale[0]) / width < 0.004);
  const coarse = spineError(sp, 24, 12, BUTTERFLY_SPINE_RINGS * 4, BUTTERFLY_SPINE_SEGMENTS * 4);
  assert.ok(coarse.max > e.max, 'fewer rings are measurably worse');
  assert.equal((BUTTERFLY_SPINE_RINGS + 1) * BUTTERFLY_SPINE_SEGMENTS, 1300);
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('const tubular = p.tubularSegments ?? (profile !== undefined ? 48 : 24);') && src.includes('const radial = p.radialSegments ?? 14;'), 'tube defaults unchanged');
});

test('ribbon wings: two distinct ribbons (fore and hind) per side, mirror symmetric, fore above hind, flap group about the shared hinge', () => {
  for (const m of variants()) {
    for (const h of HEALTHS) {
      const s = buildScene(m, h);
      const rb = ribbons(s);
      assert.deepEqual(rb.map((p) => p.name).sort(), ['forewing-left', 'forewing-right', 'hindwing-left', 'hindwing-right']);
      for (const kind of ['fore', 'hind'] as const) {
        const L = part(rb, `${kind}wing-left`), R = part(rb, `${kind}wing-right`);
        assert.equal(L.points!.length, (BUTTERFLY_WING_COLS + 1) * (BUTTERFLY_WING_ROWS + 1));
        L.points!.forEach((q, i) => {
          const r = R.points![i]!;
          near(q[0] + r[0], L.points![0]![0] + R.points![0]![0], 1e-3, 'x mirrors about the spine (the lean moves that axis, same for every point)');
          near(q[1], r[1], 1e-3, 'same height');
          near(q[2], r[2], 1e-3, 'same depth');
        });
        assert.deepEqual([L.flap!.side, R.flap!.side], [-1, 1]);
      }
      const hinge = part(rb, 'forewing-right').flap!.pivot;
      assert.deepEqual(part(rb, 'hindwing-right').flap!.pivot, hinge, 'one hinge per side');
      const top = (p: ScenePart): number => Math.max(...p.points!.map((q) => q[1]));
      assert.ok(top(part(rb, 'forewing-right')) > top(part(rb, 'hindwing-right')));
      // every pattern part rides on the wing of its side
      for (const p of s.parts.filter((q) => /wing-(spot|dot)-/.test(q.name))) {
        assert.ok(p.flap !== undefined && p.flap.side === (p.name.includes('-left-') ? -1 : 1), p.name);
        assert.equal(p.group, undefined);
      }
    }
  }
  // untilted: exact mirror
  const s = buildScene(upright(), 'fresh');
  for (const kind of ['fore', 'hind']) {
    const L = part(s.parts, `${kind}wing-left`), R = part(s.parts, `${kind}wing-right`);
    L.points!.forEach((q, i) => {
      assert.equal(q[0], -R.points![i]![0]);
      assert.equal(q[1], R.points![i]![1]);
      assert.equal(q[2], R.points![i]![2]);
    });
  }
});

test('#85 wing size: the enlarged wings sit closer to the slim thorax (root drawn into the hinge column at demo x 0.28), tips fitted inside the stage, nothing depends on time', () => {
  const s = buildScene(upright(), 'fresh');
  const sw = spineOf(s).params.unit!;
  near(sw, ((BUTTERFLY_BODY_WIDTH_PER_H / 2) / 0.9) * Hb(s), 1e-3);
  const reach = (name: string): number => Math.max(...part(s.parts, name).points!.map((q) => Math.abs(q[0]))) / sw;
  assert.ok(reach('forewing-right') > 1.3 && reach('forewing-right') < 2.1, `fore reach ${reach('forewing-right')}`);
  assert.ok(reach('forewing-right') > reach('hindwing-right'));
  // enlarged: the outer tip is farther from the hinge than the unenlarged plate (#84) would put it
  assert.ok(reach('forewing-right') - BUTTERFLY_HINGE[0] > 1.0, 'wide enough to read as the dominant wing');
  const inner = (name: string): number => Math.min(...part(s.parts, name).points!.map((q) => Math.abs(q[0]))) / sw;
  near(inner('forewing-right'), BUTTERFLY_HINGE[0], 0.01);
  near(inner('hindwing-right'), BUTTERFLY_HINGE[0], 0.01);
  // the fore wing is the larger one; both are felt plates a few percent of H thick
  const span = (name: string, axis: 0 | 1): number => { const v = part(s.parts, name).points!.map((q) => q[axis]); return Math.max(...v) - Math.min(...v); };
  assert.ok(span('forewing-right', 1) > span('hindwing-right', 1));
  assert.ok(span('forewing-right', 0) > span('hindwing-right', 0));
});

test('ribbon mesh health: finite, valid indices, front and back faces, normals face the viewer on the front, no stray vertices; patterns sit on the surface', () => {
  const s = buildScene(upright(), 'fresh');
  const sw = spineOf(s).params.unit!;
  for (const p of ribbons(s)) {
    const mesh = butterflyRibbonMesh(p.points as Vec3[], BUTTERFLY_WING_COLS, BUTTERFLY_WING_ROWS, kindOf(p), sw);
    const per = (BUTTERFLY_WING_COLS + 1) * (BUTTERFLY_WING_ROWS + 1);
    assert.equal(mesh.vertices, per * 2);
    assert.equal(mesh.positions.length, per * 6);
    assert.equal(mesh.indices.length, BUTTERFLY_WING_COLS * BUTTERFLY_WING_ROWS * 12);
    assert.ok(mesh.positions.every(Number.isFinite) && mesh.indices.every((i) => i < mesh.vertices));
    // front faces (first half of the triangles) face +z on average, back faces -z
    let nf = 0, nb = 0;
    const half = mesh.indices.length / 2;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => vert(mesh, mesh.indices[i + k]!)) as [Vec3, Vec3, Vec3];
      const u = sub(b, a), v = sub(c, a);
      const z = u[0] * v[1] - u[1] * v[0]; // z of the triangle normal
      if (i < half) nf += z; else nb += z;
    }
    assert.ok(nf > 0 && nb < 0, `${p.name} front ${nf} back ${nb}`);
    // thickness is zero on the rim: the front and back vertices coincide there
    for (let j = 0; j <= BUTTERFLY_WING_ROWS; j++) near(Math.hypot(...sub(vert(mesh, j), vert(mesh, per + j))), 0, 1e-9);
    // the mesh surface is within the plate thickness of the mid surface grid
    const maxH = (p.name.startsWith('fore') ? 0.085 : 0.08) * sw;
    for (let i = 0; i < per; i++) assert.ok(Math.hypot(...sub(vert(mesh, i), p.points![i]!)) <= maxH + 1e-6);
  }
  // patterns are a flat painting, not parts: no spot or dot objects, the three palette tones travel on the ribbon, the texture is crisp and deterministic
  assert.ok(!s.parts.some((q) => /wing-(spot|dot)-/.test(q.name)), 'no stuck-on pattern parts');
  for (const p of ribbons(s)) {
    assert.ok(p.color2 !== undefined && p.color3 !== undefined && p.color2 !== p.color && p.color3 !== p.color);
    const tex = butterflyWingTexture(kindOf(p), 128, p.color, p.color2!, p.color3!);
    assert.equal(tex.length, 128 * 128 * 4);
    const seen = new Set<string>();
    for (let i = 0; i < tex.length; i += 4) seen.add(`${tex[i]},${tex[i + 1]},${tex[i + 2]}`);
    const rgb = (h: string): string => `${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)}`;
    for (const c of [p.color, p.color2!, p.color3!]) assert.ok(seen.has(rgb(c)), `${p.name} paints ${c} at full strength`);
    assert.deepEqual(Array.from(butterflyWingTexture(kindOf(p), 128, p.color, p.color2!, p.color3!)), Array.from(tex), 'deterministic');
    const uv = butterflyRibbonUV(kindOf(p), BUTTERFLY_WING_COLS, BUTTERFLY_WING_ROWS);
    assert.equal(uv.length, (BUTTERFLY_WING_COLS + 1) * (BUTTERFLY_WING_ROWS + 1) * 2);
    assert.ok(uv.every((v) => Number.isFinite(v) && v >= -1e-9 && v <= 1 + 1e-9), 'texture coordinates inside the texture');
  }
});

test('wing tessellation: 56 x 44 stations per wing is within 0.25% of the span of both wings of a 96 x 48 reference of the same surface', () => {
  const m = upright();
  const s = buildScene(m, 'fresh');
  const sw = spineOf(s).params.unit!;
  for (const p of ribbons(s)) {
    const kind = kindOf(p);
    const side = p.flap!.side;
    const frame = { sw, anchorY: 0, shift: [0, 0, 0] as Vec3, side };
    const mk = (c: number, r: number): ReturnType<typeof butterflyRibbonMesh> => {
      const pts: Vec3[] = [];
      for (let i = 0; i <= c; i++) for (let j = 0; j <= r; j++) pts.push(butterflyWingPoint(kind, butterflyRibbonA(i, c), butterflyRibbonB(j, r), frame));
      return butterflyRibbonMesh(pts, c, r, kind, sw);
    };
    const coarse = mk(BUTTERFLY_WING_COLS, BUTTERFLY_WING_ROWS);
    const dense = mk(96, 48);
    const spanX = Math.max(...Array.from({ length: dense.positions.length / 3 }, (_, i) => Math.abs(dense.positions[i * 3]!))) * 2;
    let max = 0;
    for (let i = 0; i < dense.positions.length / 3; i += 9) max = Math.max(max, distanceToMesh(vert(dense, i), coarse));
    assert.ok(max / spanX < 0.0025, `${p.name}: ${((100 * max) / spanX).toFixed(3)}% of the span`);
    assert.equal((BUTTERFLY_WING_COLS + 1) * (BUTTERFLY_WING_ROWS + 1) * 2, 4674, 'vertices per wing (front and back)');
    assert.equal(BUTTERFLY_WING_COLS * BUTTERFLY_WING_ROWS * 4, 8960, 'triangles per wing');
  }
});

test('wings stay attached through the flap range: the hinge and the inner edge are inside the spine, in every posture and health', () => {
  for (const m of variants()) {
    for (const h of HEALTHS) {
      const s = buildScene(m, h);
      const sp = spineOf(s);
      const k = sp.scale[0];
      const mesh = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, 200, 24);
      // centre and radius of the spine at a height
      const at = (y: number): { c: Vec3; r: number } => {
        let best = 1, bi = 1;
        for (let i = 1; i < 200; i++) {
          const cy = Array.from({ length: 24 }, (_, q) => mesh.positions[(i * 24 + q) * 3 + 1]!).reduce((a, b) => a + b, 0) / 24;
          if (Math.abs(cy * k - y) < best) { best = Math.abs(cy * k - y); bi = i; }
        }
        const ring = Array.from({ length: 24 }, (_, q) => vert(mesh, bi * 24 + q));
        const c: Vec3 = [0, 1, 2].map((a) => ring.reduce((acc, v) => acc + v[a]!, 0) / 24 * k) as Vec3;
        return { c, r: Math.hypot(...sub(ring[0]!.map((x) => x * k) as Vec3, c)) };
      };
      for (const p of ribbons(s)) {
        const pv = p.flap!.pivot;
        const sc = at(pv[1]);
        assert.ok(Math.hypot(pv[0] - sc.c[0], pv[2] - sc.c[2]) < sc.r, `${h} ${p.name}: hinge inside the body (${Math.hypot(pv[0] - sc.c[0], pv[2] - sc.c[2])} < ${sc.r})`);
        for (const flap of [-0.52, 0, 0.52]) {
          const th = -p.flap!.side * flap;
          // the inner tip column of the plate
          for (let j = 0; j <= BUTTERFLY_WING_ROWS; j++) {
            const q = p.points![j]!;
            const x = q[0] - pv[0], z = q[2] - pv[2];
            const X = Math.cos(th) * x + Math.sin(th) * z + pv[0], Z = -Math.sin(th) * x + Math.cos(th) * z + pv[2];
            const cc = at(q[1]);
            assert.ok(Math.hypot(X - cc.c[0], Z - cc.c[2]) < cc.r * 1.02, `${h} ${p.name} flap ${flap}: inner tip inside the spine`);
          }
        }
      }
    }
  }
});

// ---- software projection: NOT WebGL. The orthographic camera of three-renderer.ts (fixed stage = framing height / 0.8, orbit from interaction.ts). ----
function projectedWingReach(s: ReturnType<typeof buildScene>, flap: number, az: number, polar: number): { x: number; y: number } {
  const H = s.framing.height;
  const half = H / 0.8 / 2;
  const o = orbitOffset({ azimuth: az, polar }, H * 10);
  const L = Math.hypot(...o);
  const f = o.map((v) => -v / L) as Vec3;
  const r0: Vec3 = [-f[2], 0, f[0]];
  const rl = Math.hypot(...r0);
  const r: Vec3 = [r0[0] / rl, 0, r0[2] / rl];
  const u0: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const ul = Math.hypot(...u0) * (u0[1] < 0 ? -1 : 1);
  const u: Vec3 = [u0[0] / ul, u0[1] / ul, u0[2] / ul];
  let x = 0, y = 0;
  for (const p of ribbons(s)) {
    const sw = spineOf(s).params.unit!;
    const mesh = butterflyRibbonMesh(p.points as Vec3[], BUTTERFLY_WING_COLS, BUTTERFLY_WING_ROWS, kindOf(p), sw);
    const th = -p.flap!.side * flap;
    const pv = p.flap!.pivot;
    for (let i = 0; i < mesh.vertices; i++) {
      const v = vert(mesh, i);
      const dx = v[0] - pv[0], dz = v[2] - pv[2];
      const q: Vec3 = [Math.cos(th) * dx + Math.sin(th) * dz + pv[0], v[1] - H / 2, -Math.sin(th) * dx + Math.cos(th) * dz + pv[2]];
      x = Math.max(x, Math.abs(dot(q, r)));
      y = Math.max(y, Math.abs(dot(q, u)));
    }
  }
  return { x: x / half, y: y / half };
}

test('wing fit in the unchanged camera and stage (software projection, not WebGL): the wings are fitted by geometry, nothing is clipped in any view', () => {
  // The wing span is fitted in the scene description (BUTTERFLY_SPAN_FILL, over both sides and the whole flap range), so x / half-stage stays below 1
  // in every orbit view, flap angle and posture, without touching the camera, the stage or the UI.
  const BOUND_ANY_ORBIT = 0.95; // worst case over every azimuth, polar angle and flap, in every posture
  const BOUND_DEFAULT_VIEW = 0.95; // the default camera (azimuth 37, polar 75), flap 0
  let worstAny = 0;
  let worstDefault = 0;
  for (const m of [{ ...upright(), posture: 'hunched' as const, bulk: 0.98 }, upright(), { ...upright(), posture: 'upright' as const, bulk: 1.22 }, { ...upright(), posture: 'hunched' as const, bulk: 1.3 }]) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const s = buildScene(m, h);
      const amp = h === 'fresh' ? 1 : 0.35;
      for (let az = 0; az < 360; az += 15) {
        for (const polar of [ORBIT_POLAR_MIN, (45 * Math.PI) / 180, ORBIT_POLAR_MAX]) {
          for (const flap of [-0.52, -0.26, 0, 0.26, 0.52]) {
            const q = projectedWingReach(s, flap * amp, rad(az), polar);
            worstAny = Math.max(worstAny, q.x);
          }
        }
      }
      worstDefault = Math.max(worstDefault, projectedWingReach(s, 0, rad(37), rad(75)).x);
    }
  }
  assert.ok(worstAny <= BOUND_ANY_ORBIT, `worst x / half stage over all views ${worstAny.toFixed(3)}`);
  assert.ok(worstDefault <= BOUND_DEFAULT_VIEW, `default view ${worstDefault.toFixed(3)}`);
  // in the front view no flap angle pushes a tip beyond the fitted reach
  const s = buildScene(upright(), 'fresh');
  for (const flap of [-0.52, -0.26, 0, 0.26, 0.52]) assert.ok(projectedWingReach(s, flap, 0, rad(75)).x <= 0.95, `flap ${flap}`);
});

test('colours are app-derived only: palettes and the wilt rule, no fixed species colour; wing ground, cells and dots contrast with each other and with the body', () => {
  const lumRel = (hex: string): number => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const contrast = (a: string, b: string): number => {
    const [x, y] = [lumRel(a), lumRel(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  for (const m of PLAN_MODELS()) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const w = (c: string): string => (h === 'fresh' ? c : wiltColor(c));
      const s = buildScene(m, h);
      const sp = spineOf(s);
      assert.equal(sp.color, w(m.palettes.body.primary));
      assert.equal(sp.color2, w(m.palettes.head.primary));
      const ground = part(s.parts, 'forewing-right').color;
      assert.equal(ground, w(butterflyWingGround(m.palettes.body.secondary)));
      assert.equal(part(s.parts, 'hindwing-left').color, ground);
      const cell = part(s.parts, 'forewing-right').color2!;
      const dot = part(s.parts, 'forewing-right').color3!;
      assert.equal(cell, w(m.palettes.body.accent));
      assert.equal(dot, w(m.palettes.head.accent));
      assert.equal(part(s.parts, 'hindwing-left').color2, cell);
      assert.equal(part(s.parts, 'hindwing-left').color3, dot);
      assert.ok(contrast(ground, cell) >= 2, `${m.bodyPlan} ${h}: ground / cell ${contrast(ground, cell).toFixed(2)}`);
      assert.ok(contrast(ground, dot) >= 3, `${m.bodyPlan} ${h}: ground / dot ${contrast(ground, dot).toFixed(2)}`);
      assert.ok(contrast(ground, sp.color) >= 2, `${m.bodyPlan} ${h}: ground / body ${contrast(ground, sp.color).toFixed(2)}`);
      // every colour in the butterfly is a palette colour or an eye constant (through the wilt rule)
      const allowed = new Set([m.palettes.body.primary, m.palettes.head.primary, m.palettes.body.accent, m.palettes.head.accent, butterflyWingGround(m.palettes.body.secondary),
        headShade(m.palettes.head.primary), headShade(m.palettes.head.secondary), '#e9e6dc', '#10161a'].map(w));
      for (const p of s.parts.filter((q) => q.kind === 'spine' || q.kind === 'ribbon' || /^(forewing|hindwing|antenna|eye-iris|eye-pupil|eye-left|eye-right|lid)/.test(q.name))) {
        for (const c of [p.color, p.color2, p.color3]) assert.ok(c === undefined || allowed.has(c), `${p.name} colour ${c}`);
      }
    }
  }
  const src = readFileSync(new URL('./scene3d.ts', import.meta.url), 'utf8');
  for (const gone of ['MONARCH', '#3b2314', '#e8731a', '#f3e7bd']) assert.ok(!src.includes(gone), gone);
});

test('essential features stay: both eyes layered white / iris / pupil / highlight, two bowed antennae with clubs, no cheeks, alert lids, four legs or limbs untouched', () => {
  const m = upright();
  const s = buildScene(m, 'fresh');
  const H = Hb(s);
  const dims = (p: ScenePart): [number, number, number] => [(2 * p.params.radius! * p.scale[0]) / H, (2 * p.params.radius! * p.scale[1]) / H, (2 * p.params.radius! * p.scale[2]) / H];
  for (const nm of ['left', 'right']) {
    const ball = part(s.parts, `eye-${nm}`), iris = part(s.parts, `eye-iris-${nm}`), pupil = part(s.parts, `eye-pupil-${nm}`), hi = part(s.parts, `eye-highlight-${nm}`);
    near(dims(ball)[0], 0.165, 0.002);
    near(dims(ball)[1], 0.195, 0.002);
    assert.equal(iris.color, headShade(m.palettes.head.secondary));
    assert.equal(hi.color, '#ffffff');
    const front = (p: ScenePart): number => p.position[2] + p.params.radius! * p.scale[2] * Math.cos(p.rotation[1]);
    assert.ok(front(iris) > front(ball) && front(pupil) > front(iris) && front(hi) > front(pupil) - 1e-6);
    assert.ok(dims(iris)[0] < dims(ball)[0] && dims(pupil)[0] < dims(iris)[0]);
    assert.ok(Math.abs(deg(ball.rotation[1])) < 20);
  }
  // each eye ball sits on the head surface: its centre is within the head radius of the spine axis at that height
  const sp = spineOf(s);
  const headR = Math.max(...sp.radiusProfile!.filter((q) => q.t > 0.65).map((q) => q.radius)) * sp.scale[0];
  const pv = s.headGroup.pivot;
  for (const nm of ['left', 'right']) {
    const e = part(s.parts, `eye-${nm}`);
    const c: Vec3 = [e.position[0] + pv[0], e.position[1] + pv[1], e.position[2] + pv[2]];
    const horizontal = Math.hypot(c[0], c[2] - pv[2]);
    assert.ok(horizontal > headR * 0.85 && horizontal < headR * 1.15, `eye ${nm} on the surface: ${horizontal} vs head radius ${headR}`);
  }
  const tips: number[] = [];
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const a = part(s.parts, `antenna-${nm}`), club = part(s.parts, `antenna-club-${nm}`);
    const pts = a.points as Vec3[];
    assert.deepEqual(club.position, pts[pts.length - 1]);
    const d = (2 * club.params.radius!) / H;
    assert.ok(d >= 0.045 && d <= 0.06, 'small club tips');
    assert.ok(pts[pts.length - 1]![1] > pts[0]![1] + 0.1 * H && side * pts[pts.length - 1]![0] > side * pts[0]![0] + 0.2 * H);
    assert.equal(a.group, 'head');
    tips.push(pts[pts.length - 1]![0]);
  }
  near((tips[1]! - tips[0]!) / H, BUTTERFLY_ANTENNA.tipSpacingPerHeadWidth * 2 * BUTTERFLY_SKULL.semi[0], 0.005, 'tip spacing 1.5 x the head width the antennae were laid out for');
  // no cheek parts and no Fresh brow or heavy lid: the face is the head surface with open round eyes (the wilted eye keeps its own lid)
  assert.ok(!s.parts.some((p) => p.name.startsWith('cheek') || p.name.startsWith('lidbrow') || p.name.startsWith('lid-')));
  // two short, thin legs in the head shade, under the floating abdomen tip, feet on the ground
  const legs = s.parts.filter((p) => /^leg-/.test(p.name));
  assert.equal(legs.length, 2);
  for (const l of legs) {
    assert.equal(l.color, headShade(m.palettes.head.primary));
    assert.ok(l.params.height! <= 0.13 * s.framing.height, 'short legs');
    assert.ok(2 * l.params.radiusTop! <= 0.05 * s.framing.height, 'thin legs');
  }
  for (const f of s.parts.filter((p) => /^foot-/.test(p.name))) assert.ok(f.position[1] - f.params.radius! * f.scale[1] <= 1e-3, 'feet stand on the ground');
  // the antenna top still sets the framing height, as before the rebuild
  const top = Math.max(...['left', 'right'].map((n) => Math.max(...(part(s.parts, `antenna-${n}`).points as Vec3[]).map((q) => q[1]))));
  assert.ok(s.framing.height >= top + pv[1]);
});

test('wilt: eyelids on both eyes, colours through the wilt rule, framing and determinism hold', () => {
  const m = upright();
  const w = buildScene(m, 'emergency');
  assert.ok(w.parts.some((p) => p.name === 'lid-left') && w.parts.some((p) => p.name === 'lid-right'));
  assert.equal(part(w.parts, 'lid-left').color, wiltColor(m.palettes.head.primary));
  assert.equal(part(w.parts, 'forewing-left').color, wiltColor(butterflyWingGround(m.palettes.body.secondary)));
  assert.equal(buildScene(m, 'fresh').framing.height, w.framing.height);
  assert.deepEqual(buildScene(m, 'stale'), buildScene(m, 'stale'));
});

// ---- motion: #85 idle (breathe, sway, blink, float, slow wide flap) composed with the L70 reaction ----
test('motion rates: fresh speed / amplitude 1 / 1, wilted 0.55 / 0.35; the time advance is capped at 50 ms and scaled by the speed', () => {
  assert.deepEqual(motionRates(false), { speed: 1, amplitude: 1 } satisfies MotionRates);
  assert.deepEqual(motionRates(true), { speed: 0.55, amplitude: 0.35 });
  assert.equal(advanceMotionTime(1, 0.016, 1), 1.016);
  near(advanceMotionTime(0, 0.016, 0.55), 0.0088, 1e-12);
  assert.equal(advanceMotionTime(2, 5, 1), 2.05, 'a long frame gap is capped');
  assert.equal(advanceMotionTime(2, -1, 1), 2, 'never runs backwards');
  assert.equal(advanceMotionTime(2, 0.016, 0), 2, 'speed 0 pauses');
  // a speed change keeps the phase: the clock is one number that only grows
  const t1 = advanceMotionTime(advanceMotionTime(0, 0.016, 1), 0.016, 0.55);
  near(t1, 0.016 + 0.0088, 1e-12);
});

test('idle pose is an absolute function of (time, amplitude): same input same output, no drift, amplitude scales it, 0 is the rest pose', () => {
  const u = 1.1;
  for (const t of [0, 0.3, 1.7, 12.5, 300.1]) {
    assert.deepEqual(butterflyIdle(t, 1, u), butterflyIdle(t, 1, u));
    const rest = butterflyIdle(t, 0, u);
    assert.deepEqual([rest.floatY, rest.rotZ, rest.rotX, rest.breath, rest.blink, rest.flap], [0, 0, 0, 0, 0, 0]);
    assert.equal(rest.shadow, 1);
    const full = butterflyIdle(t, 1, u);
    const wilted = butterflyIdle(t, 0.35, u);
    near(wilted.rotZ, full.rotZ * 0.35, 1e-12);
    near(wilted.flap, full.flap * 0.35, 1e-12);
    near(wilted.breath, full.breath * 0.35, 1e-12);
    assert.ok(full.blink >= 0 && full.blink <= 0.985 + 1e-12 && wilted.blink <= 0.35 * 0.985 + 1e-12);
  }
  // amplitude and period of each channel (#85): sway 0.018 rad / 0.91, breath 1.6%, flap 0.52 rad at 1.85 rad/s
  let rz = 0, fl = 0, br = 0, fy = 0;
  for (let t = 0; t < 40; t += 0.01) {
    const i = butterflyIdle(t, 1, 1);
    rz = Math.max(rz, Math.abs(i.rotZ));
    fl = Math.max(fl, Math.abs(i.flap));
    br = Math.max(br, Math.abs(i.breath));
    fy = Math.max(fy, i.floatY);
  }
  near(rz, 0.018, 1e-4);
  near(fl, 0.52, 1e-4);
  near(br, 0.016, 1e-4);
  near(fy, 0.032, 1e-4);
  near(butterflyIdle(Math.PI / 2 / 1.85, 1, 1).flap, 0.52, 1e-9);
  // the blink is a short pulse on a 4.65 s cycle
  let open = 0;
  for (let t = 0; t < 4.65; t += 0.01) if (butterflyIdle(t, 1, 1).blink > 0.01) open++;
  assert.ok(open > 5 && open < 40, `blink lasts ${open * 10} ms`);
});

test('wing flap: the right wing swings with the sign of the #85 hinge, the left one mirrors it; slow and wide (0.52 rad at Fresh, 0.18 rad at Wilted)', () => {
  const idle = butterflyIdle(Math.PI / 2 / 1.85, 1, 1);
  near(butterflyFlapRotationY(idle, 1), -0.52, 1e-9);
  near(butterflyFlapRotationY(idle, -1), 0.52, 1e-9);
  near(butterflyFlapRotationY(butterflyIdle(Math.PI / 2 / 1.85, 0.35, 1), 1), -0.182, 1e-9);
  assert.equal(Object.is(butterflyFlapRotationY(butterflyIdle(0, 1, 1), 1), -0), false, 'no negative zero');
  // flap period 2 pi / 1.85 = 3.4 s, a slow beat
  near((2 * Math.PI) / 1.85, 3.396, 0.001);
});

test('motion composes with the L70 reaction: hop and float add, head lift is subtracted from the rest tilt, idle and tap blinks multiply, and the spine follows the lift', () => {
  const sizes = { height: 3.9, width: 2 };
  for (const wilted of [false, true]) {
    const rates = motionRates(wilted);
    for (const u of [0, 0.1, 0.33, 0.5, 0.8, 1]) {
      const pose = reactionPose(u, wilted, sizes);
      for (const t of [0, 0.7, 2.9]) {
        const idle = butterflyIdle(t, rates.amplitude, 1.1);
        const c = composeButterflyPose(idle, pose, 0);
        near(c.groupY, pose.hop + idle.floatY, 1e-12);
        near(c.headRotX, -pose.headLift, 1e-12);
        near(c.eyeScale, pose.eyeScaleY * (1 - idle.blink), 1e-12);
        assert.equal(c.spineLift, pose.headLift);
        assert.ok(c.eyeScale >= 0 && c.eyeScale <= 1);
      }
    }
  }
  // with no amplitude (reduced motion) the pose is exactly the L70 pose
  const pose = reactionPose(0.3, false, sizes);
  const c = composeButterflyPose(butterflyIdle(5, 0, 1.1), pose, 0);
  assert.deepEqual([c.groupY, c.headRotX, c.eyeScale], [pose.hop, -pose.headLift, pose.eyeScaleY]);
  // rest pose: nothing moves
  const r = composeButterflyPose(butterflyIdle(0, 0, 1), reactionPose(0, false, sizes), 0);
  assert.deepEqual([r.groupY, r.headRotX, r.eyeScale, r.spineLift], [0, 0, 1, 0]);
});

test('head lift on the spine: rings below the neck base stay, the head rings turn about x by exactly -lift, in between blends; absolute (no drift)', () => {
  const s = buildScene(upright(), 'fresh');
  const sp = spineOf(s);
  const k = sp.scale[0];
  const mesh = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, BUTTERFLY_SPINE_RINGS, BUTTERFLY_SPINE_SEGMENTS);
  const rest = Float32Array.from(mesh.positions);
  const pv: Vec3 = s.headGroup.pivot.map((x) => x / k) as Vec3;
  const out = new Float32Array(rest.length);
  liftButterflySpine(rest, out as unknown as Record<number, number>, mesh, pv, sp.params.liftFrom!, sp.params.liftTo!, 0);
  assert.deepEqual(Array.from(out), Array.from(rest), 'no lift: unchanged');
  const lift = rad(6);
  liftButterflySpine(rest, out as unknown as Record<number, number>, mesh, pv, sp.params.liftFrom!, sp.params.liftTo!, lift);
  const segs = BUTTERFLY_SPINE_SEGMENTS;
  for (let ring = 0; ring <= BUTTERFLY_SPINE_RINGS; ring++) {
    const t = mesh.ringT[ring]!;
    const i = ring * segs * 3;
    if (t <= sp.params.liftFrom!) assert.deepEqual([out[i], out[i + 1], out[i + 2]], [rest[i], rest[i + 1], rest[i + 2]], `ring ${ring} below the neck base`);
    if (t >= sp.params.liftTo! && ring < BUTTERFLY_SPINE_RINGS) {
      const dy = rest[i + 1]! - pv[1], dz = rest[i + 2]! - pv[2];
      near(out[i + 1]!, pv[1] + dy * Math.cos(lift) + dz * Math.sin(lift), 1e-5, 'head ring turned by -lift');
      near(out[i + 2]!, pv[2] + dy * Math.sin(-lift) + dz * Math.cos(lift), 1e-5);
    }
  }
  // like headGroup.rotation.x = tilt - lift, the top of the head swings back
  const top = (BUTTERFLY_SPINE_RINGS - 1) * segs * 3;
  assert.ok(out[top + 2]! < rest[top + 2]!, 'the top of the head moves back');
  // absolute: lifting twice gives the same result as once
  const again = new Float32Array(rest.length);
  liftButterflySpine(rest, again as unknown as Record<number, number>, mesh, pv, sp.params.liftFrom!, sp.params.liftTo!, lift);
  assert.deepEqual(Array.from(again), Array.from(out));
  assert.ok(out.every(Number.isFinite));
});

test('renderer wiring: the butterfly mesh builders, flap groups, idle composition and the L70 hooks are all used; other species keep the old paths and the 48 x 14 tube', () => {
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  for (const needle of ['butterflySpineMesh', 'butterflyRibbonMesh', 'liftButterflySpine', 'composeButterflyPose', 'butterflyIdle', 'butterflyFlapRotationY', 'butterflyBlinkAmount(composed.eyeScale)', 'butterflyBlinkPose(b.part, blinkT)', 'motionRates', 'advanceMotionTime', 'flapGroups']) {
    assert.ok(src.includes(needle), needle);
  }
  assert.ok(src.includes('reaction.pose(now, description.wilted, sizes)'), 'the L70 reaction is still the source of hop, head lift and blink');
  assert.ok(src.includes('REST_POSE') && src.includes('hitsCreature') && src.includes('orbitOffset'), 'interaction and raycast untouched');
  assert.ok(src.includes("description.breathe.axes === 'xz'"), 'other species keep the L68 breath');
  assert.ok(src.includes('reduced ? 0 : 2'), 'no idle amplitude under reduced motion');
  assert.ok(/frame = requestAnimationFrame\(tick\)/.test(src));
});

// ---- Silhouette redesign (Naha butterfly): front-view shape targets, roots, clearance, floating parts ----
type Tri2 = [number, number][];
const frontTris = (mesh: ReturnType<typeof butterflyRibbonMesh>): Tri2[] => {
  const half = mesh.indices.length / 2; // the first half of the triangles is the front face
  const out: Tri2[] = [];
  for (let i = 0; i < half; i += 3) out.push([0, 1, 2].map((k) => [mesh.positions[mesh.indices[i + k]! * 3]!, mesh.positions[mesh.indices[i + k]! * 3 + 1]!] as [number, number]));
  return out;
};
const triArea = (t: Tri2): number => Math.abs((t[1]![0] - t[0]![0]) * (t[2]![1] - t[0]![1]) - (t[2]![0] - t[0]![0]) * (t[1]![1] - t[0]![1])) / 2;
const hullArea = (pts: [number, number][]): number => {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: [number, number], a: [number, number], b: [number, number]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2]!, lo[lo.length - 1]!, p) <= 0) lo.pop(); lo.push(p); }
  const up: [number, number][] = [];
  for (const p of [...P].reverse()) { while (up.length >= 2 && cr(up[up.length - 2]!, up[up.length - 1]!, p) <= 0) up.pop(); up.push(p); }
  const h = [...lo.slice(0, -1), ...up.slice(0, -1)];
  let a = 0;
  for (let i = 0; i < h.length; i++) { const p = h[i]!, q = h[(i + 1) % h.length]!; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
};
const wingMesh = (s: ReturnType<typeof buildScene>, name: string): ReturnType<typeof butterflyRibbonMesh> => {
  const p = part(s.parts, name);
  return butterflyRibbonMesh(p.points as Vec3[], BUTTERFLY_WING_COLS, BUTTERFLY_WING_ROWS, kindOf(p), p.params.unit!);
};
// centre line and radius of the spine at 120 rings (scene units)
const spineRingsOf = (s: ReturnType<typeof buildScene>): { c: Vec3[]; r: number[] } => {
  const sp = spineOf(s);
  const k = sp.scale[0];
  const R = 24;
  const mesh = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, 120, R);
  const c: Vec3[] = [];
  const r: number[] = [];
  for (let i = 0; i <= 120; i++) {
    const m: Vec3 = [0, 0, 0];
    for (let q = 0; q < R; q++) for (let a = 0; a < 3; a++) m[a] = m[a]! + (mesh.positions[(i * R + q) * 3 + a]! * k) / R;
    c.push(m);
    r.push(Math.hypot(mesh.positions[i * R * 3]! * k - m[0], mesh.positions[i * R * 3 + 1]! * k - m[1], mesh.positions[i * R * 3 + 2]! * k - m[2]));
  }
  return { c, r };
};
const clearanceTo = (sr: { c: Vec3[]; r: number[] }, p: Vec3): number => Math.min(...sr.c.map((q, j) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) - sr.r[j]!));

test('silhouette (front view): the forewing climbs up and out, the hindwing drops down and out, different outlines, a wedge of background between them', () => {
  for (const m of [...variants(), upright()]) {
    const s = buildScene(m, 'fresh');
    const H = s.framing.height;
    const res: Record<string, { area: number; axis: number; aspect: number; bottom: number; pts: [number, number][] }> = {};
    for (const kind of ['fore', 'hind']) {
      const mesh = wingMesh(s, `${kind}wing-right`);
      const per = (BUTTERFLY_WING_COLS + 1) * (BUTTERFLY_WING_ROWS + 1);
      const colMean = (i: number): [number, number] => {
        let x = 0, y = 0;
        for (let j = 0; j <= BUTTERFLY_WING_ROWS; j++) { x += mesh.positions[(i * (BUTTERFLY_WING_ROWS + 1) + j) * 3]!; y += mesh.positions[(i * (BUTTERFLY_WING_ROWS + 1) + j) * 3 + 1]!; }
        return [x / (BUTTERFLY_WING_ROWS + 1), y / (BUTTERFLY_WING_ROWS + 1)];
      };
      const root = colMean(0), tip = colMean(BUTTERFLY_WING_COLS);
      const pts: [number, number][] = [];
      for (let i = 0; i < per; i++) pts.push([mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!]);
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      res[kind] = {
        area: frontTris(mesh).reduce((a, t) => a + triArea(t), 0) / (H * H), axis: deg(Math.atan2(tip[1] - root[1], tip[0] - root[0])),
        aspect: (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys)), bottom: Math.min(...ys) / H, pts,
      };
    }
    const f = res.fore!, h = res.hind!;
    assert.ok(f.axis > 28 && f.axis < 50, `forewing axis ${f.axis} deg above horizontal`);
    assert.ok(h.axis < -25 && h.axis > -50, `hindwing axis ${h.axis} deg below horizontal`);
    assert.ok(f.axis - h.axis > 60, 'the axes are well apart: a wedge opens between the wings');
    assert.ok(f.area / h.area > 1.5 && f.area / h.area < 2.6, `forewing : hindwing area ${(f.area / h.area).toFixed(2)}`);
    assert.ok(Math.abs(f.aspect - h.aspect) / Math.max(f.aspect, h.aspect) > 0.1, 'different outlines (aspect)');
    const gap = 1 - (f.area + h.area) * H * H / hullArea([...f.pts, ...h.pts]);
    assert.ok(gap > 0.15, `background wedge between the wings: ${gap.toFixed(3)} of the convex hull`);
    assert.ok(h.bottom > 0.02, `the hindwing stays off the ground (${h.bottom.toFixed(3)} H)`);
  }
});

test('wing roots grow from inside the thorax (every posture and health); beyond the root zone the wings clear the spine through the whole flap', () => {
  for (const m of variants()) {
    for (const h of HEALTHS) {
      const s = buildScene(m, h);
      const sr = spineRingsOf(s);
      const H = s.framing.height;
      for (const p of ribbons(s)) {
        const pv = p.flap!.pivot;
        const unit = p.params.unit!;
        const mesh = wingMesh(s, p.name);
        const rows = BUTTERFLY_WING_ROWS + 1;
        for (let j = 0; j < rows; j++) assert.ok(clearanceTo(sr, vert(mesh, j)) < 0, `${p.name} root vertex ${j} is inside the body`);
        let worst = Infinity;
        for (const flap of [-BUTTERFLY_FLAP_MAX, 0, BUTTERFLY_FLAP_MAX]) {
          const th = -p.flap!.side * flap;
          for (let i = 0; i < mesh.vertices; i++) {
            const v = vert(mesh, i);
            if (Math.hypot(v[0] - pv[0], v[2] - pv[2]) < 0.7 * unit) continue; // the root zone is part of the body
            const dx = v[0] - pv[0], dz = v[2] - pv[2];
            const q: Vec3 = [pv[0] + Math.cos(th) * dx + Math.sin(th) * dz, v[1], pv[2] - Math.sin(th) * dx + Math.cos(th) * dz];
            worst = Math.min(worst, clearanceTo(sr, q));
          }
        }
        assert.ok(worst > 0.02 * H, `${p.name} ${h}: clearance ${(worst / H).toFixed(3)} H`);
      }
    }
  }
});

test('fore and hind wings do not cut through each other outside the root, antenna tips are clear of the wings, legs and antennae are attached', () => {
  for (const m of variants()) {
    const s = buildScene(m, 'fresh');
    const H = s.framing.height;
    const unit = spineOf(s).params.unit!;
    for (const side of ['left', 'right']) {
      const a = wingMesh(s, `forewing-${side}`), b = wingMesh(s, `hindwing-${side}`);
      const pv = part(s.parts, `forewing-${side}`).flap!.pivot;
      const far = (mesh: typeof a): Vec3[] => Array.from({ length: mesh.vertices }, (_, i) => vert(mesh, i)).filter((v) => Math.hypot(v[0] - pv[0], v[2] - pv[2]) > 0.7 * unit);
      let d = Infinity;
      const fb = far(b);
      for (const v of far(a)) for (const w of fb) d = Math.min(d, Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]));
      assert.ok(d > 0.004 * H, `${side}: fore / hind distance ${(d / H).toFixed(4)} H`);
    }
    // antenna tips against the wing silhouettes in the front view
    const pivot = s.headGroup.pivot;
    const inTri = (p: [number, number], t: Tri2): boolean => {
      const sgn = (a: [number, number], b: [number, number], c: [number, number]): number => (a[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (a[1] - c[1]);
      const d1 = sgn(p, t[0]!, t[1]!), d2 = sgn(p, t[1]!, t[2]!), d3 = sgn(p, t[2]!, t[0]!);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    };
    const sr = spineRingsOf(s);
    for (const side of ['left', 'right']) {
      const ant = part(s.parts, `antenna-${side}`).points as Vec3[];
      const tip: [number, number] = [ant[ant.length - 1]![0] + pivot[0], ant[ant.length - 1]![1] + pivot[1]];
      // the club (radius 0.023 H) and a margin of 0.01 H stay clear of both wing silhouettes in the front view
      const around: [number, number][] = [[0, 0], ...Array.from({ length: 12 }, (_, q): [number, number] => [tip[0] + 0.033 * H * Math.cos((q * Math.PI) / 6), tip[1] + 0.033 * H * Math.sin((q * Math.PI) / 6)])];
      around[0] = tip;
      for (const kind of ['fore', 'hind']) assert.ok(!frontTris(wingMesh(s, `${kind}wing-${side}`)).some((t) => around.some((p) => inTri(p, t))), `${side} antenna tip is in front of the ${kind}wing`);
      // the antenna starts on the head surface
      const root: Vec3 = [ant[0]![0] + pivot[0], ant[0]![1] + pivot[1], ant[0]![2] + pivot[2]];
      const sp0 = spineOf(s);
      const surf = butterflySpineMesh(sp0.points as Vec3[], sp0.radiusProfile!, 200, 24);
      let dSurf = Infinity;
      for (let v = 0; v < surf.positions.length / 3; v++) dSurf = Math.min(dSurf, Math.hypot(surf.positions[v * 3]! * sp0.scale[0] - root[0], surf.positions[v * 3 + 1]! * sp0.scale[0] - root[1], surf.positions[v * 3 + 2]! * sp0.scale[0] - root[2]));
      assert.ok(dSurf < 0.03 * H, `${side} antenna root sits on the head surface (${(dSurf / H).toFixed(3)} H from the nearest vertex)`);
    }
    // each leg's top is inside the abdomen and its foot is on the ground
    for (const i of [0, 1]) {
      const leg = part(s.parts, `leg-${i}`);
      const top: Vec3 = [leg.position[0], leg.position[1] + leg.params.height! / 2, leg.position[2]];
      assert.ok(clearanceTo(sr, top) < 0, `leg-${i} is attached to the abdomen`);
    }
  }
});

// ---- R2: shorter, rounder lower body; eyes set into the face; sturdy legs with soles ----
// R1 reference values (commit 3f500f9, same models): eye-centre-to-abdomen-tip distance and the radius at 0.25 / 0.4 / 0.5 of that height, in head radii.
const R1_LOWER = {
  neutral: { bulk: 1, posture: 'neutral' as const, eyeToTip: 1.989, r: [0.413, 0.526, 0.61] },
  hunched: { bulk: 1.3, posture: 'hunched' as const, eyeToTip: 2.251, r: [0.475, 0.605, 0.702] },
  upright: { bulk: 0.8, posture: 'upright' as const, eyeToTip: 1.735, r: [0.371, 0.473, 0.549] },
};
test('R2 lower body (kept): 15 to 20% shorter below the eyes than R1; R3: the radius profile has three masses and no pear', () => {
  for (const [name, ref] of Object.entries(R1_LOWER)) {
    const m = { ...butterfly(61, 20), bulk: ref.bulk, posture: ref.posture, postureTiltDeg: 0 };
    const s = buildScene(m, 'fresh');
    const sp = spineOf(s);
    const eye = part(s.parts, 'eye-right');
    const eyeToTip = eye.position[1] + s.headGroup.pivot[1] - world(sp)[0]![1];
    const shortened = 1 - eyeToTip / ref.eyeToTip;
    assert.ok(shortened >= 0.15 && shortened <= 0.2, `${name}: body below the eyes ${(100 * shortened).toFixed(1)}% shorter`);
    // three masses: a rounded abdomen (local maximum in the lower 15..45% of the eye-to-tip height), a slender waist, then the head
    const head = Math.max(...sp.radiusProfile!.map((q) => q.radius * sp.scale[0]));
    const fr = Array.from({ length: 41 }, (_, i) => 0.02 + (i * 1.2) / 40);
    const rs = fr.map((f) => lowerRadius(s, f));
    const iMax = rs.reduce((b, v, i) => (fr[i]! <= 0.5 && v > rs[b]! ? i : b), 0);
    const abd = rs[iMax]!;
    assert.ok(fr[iMax]! >= 0.15 && fr[iMax]! <= 0.45, `${name}: the abdomen is widest at ${fr[iMax]!.toFixed(2)} of the height`);
    const iWaist = rs.reduce((b, v, i) => (i > iMax && fr[i]! <= 0.8 && v < rs[b]! ? i : b), iMax + 1);
    assert.ok(rs[iWaist]! <= 0.92 * abd, `${name}: a slender waist (${(rs[iWaist]! / abd).toFixed(2)} of the abdomen radius)`);
    assert.ok(rs[iWaist]! >= 0.3 * head, `${name}: the waist is not a thread`);
    assert.ok(Math.max(...rs.filter((_, i) => i > iWaist)) > 1.3 * abd, `${name}: the head is clearly the largest mass`);
    assert.ok(abd <= 0.66 * head, `${name}: no pear (no wider than the R2 trunk, 0.652 head radii in the fullest posture) (abdomen ${abd.toFixed(3)} vs head ${head.toFixed(3)})`);
    // no step: the radius never changes by more than 16% of the head radius between samples 0.03 of the height apart (the round head dome rises by about 14%) (the round end cap of the tip, f < 0.1, is excluded)
    for (let i = 4; i < rs.length; i++) assert.ok(Math.abs(rs[i]! - rs[i - 1]!) < 0.16 * head, `${name}: no step in the contour at ${fr[i]!.toFixed(2)}`);
  }
});

test('R2 eyes: every layer sits 10 to 16% of the ball diameter inside the face, the white rim is narrow, the Fresh face has no brow and the wilted lid keeps its closure', () => {
  for (const h of HEALTHS) {
    const s = buildScene(upright(), h);
    const sr = spineRingsOf(s);
    const pv = s.headGroup.pivot;
    for (const nm of ['left', 'right']) {
      const ball = part(s.parts, `eye-${nm}`);
      const iris = part(s.parts, `eye-iris-${nm}`);
      const c: Vec3 = [ball.position[0] + pv[0], ball.position[1] + pv[1], ball.position[2] + pv[2]];
      const j = sr.c.reduce((b, q, i) => (Math.abs(q[1] - c[1]) < Math.abs(sr.c[b]![1] - c[1]) ? i : b), 0);
      const depth = (sr.r[j]! - Math.hypot(c[0] - sr.c[j]![0], c[2] - sr.c[j]![2])) / (2 * ball.params.radius! * ball.scale[0]);
      assert.ok(depth >= 0.1 && depth <= 0.16, `${h} ${nm}: eye centre ${depth.toFixed(3)} diameters inside the surface`);
      const rim = (ball.params.radius! * ball.scale[0] - iris.params.radius! * iris.scale[0]) / (2 * ball.params.radius! * ball.scale[0]);
      assert.ok(rim > 0.02 && rim <= 0.07, `${h}: white rim ${rim.toFixed(3)} of the diameter`);
    }
    assert.ok(!s.parts.some((q) => q.name.startsWith('lidbrow')));
  }
});

test('R2 legs: short sturdy legs with rounded soles, feet on the ground, clear of every wing through the flap and of the wing roots', () => {
  for (const m of variants()) {
    const s = buildScene(m, 'fresh');
    const H = s.framing.height;
    const legs = [0, 1].map((i) => part(s.parts, `leg-${i}`));
    const feet = [0, 1].map((i) => part(s.parts, `foot-${i}`));
    const tipY = world(spineOf(s))[0]![1];
    for (const [i, leg] of legs.entries()) {
      const foot = feet[i]!;
      assert.ok(2 * leg.params.radiusTop! >= 0.03 * H && 2 * leg.params.radiusTop! <= 0.06 * H, `leg diameter ${(2 * leg.params.radiusTop! / H).toFixed(3)} H`);
      assert.ok(foot.params.radius! * foot.scale[0] >= leg.params.radiusTop! * 1.2, 'the sole is wider than the leg');
      assert.ok(foot.scale[1] > 0.5 && foot.scale[1] < 0.8, 'a rounded sole, not a disc');
      assert.ok(foot.position[1] - foot.params.radius! * foot.scale[1] <= 1e-3, 'feet on the ground');
      assert.ok(tipY - 2 * foot.params.radius! * foot.scale[1] < 0.06 * H, 'the visible shaft is short (the tip floats less than 0.06 H above the soles)');
    }
    // legs and wings never touch (the shoulder wing roots are far above the legs)
    for (const p of ribbons(s)) {
      const mesh = wingMesh(s, p.name);
      const pv = p.flap!.pivot;
      for (const flap of [-BUTTERFLY_FLAP_MAX, 0, BUTTERFLY_FLAP_MAX]) {
        const th = -p.flap!.side * flap;
        for (let i = 0; i < mesh.vertices; i += 3) {
          const v = vert(mesh, i);
          const dx = v[0] - pv[0], dz = v[2] - pv[2];
          const q: Vec3 = [pv[0] + Math.cos(th) * dx + Math.sin(th) * dz, v[1], pv[2] - Math.sin(th) * dx + Math.cos(th) * dz];
          for (const f of [...legs, ...feet]) {
            const along = f.kind === 'cylinder' ? Math.max(0, Math.abs(q[1] - f.position[1]) - f.params.height! / 2) : q[1] - f.position[1]; // distance to the leg's axis segment, or to the foot centre
            const r = f.kind === 'cylinder' ? Math.max(f.params.radiusTop!, f.params.radiusBottom!) : f.params.radius! * Math.max(f.scale[0], f.scale[2]);
            const d = Math.hypot(q[0] - f.position[0], along, q[2] - f.position[2]) - r;
            assert.ok(d >= 0.02 * H, `${f.name} is ${(d / H).toFixed(3)} H from ${p.name}`);
          }
        }
      }
    }
  }
});

// ---- R3: round head with cheeks, one compact mouth, clean inset eyes, three masses ----
test('R3 face: a round head wider than R2 with full cheeks, one compact mouth on the face in a derived colour, clear of the eyes; Fresh smiles and Wilted does not', () => {
  for (const m of variants()) {
    const fresh = buildScene(m, 'fresh');
    const wilt = buildScene(m, 'emergency');
    for (const s of [fresh, wilt]) {
      const H = s.framing.height;
      const mouths = s.parts.filter((p) => p.name.startsWith('mouth'));
      assert.equal(mouths.length, 1, 'exactly one mouth');
      const mouth = mouths[0]!;
      assert.equal(mouth.kind, 'tube');
      assert.equal(mouth.group, 'head');
      const pts = mouth.points as Vec3[];
      const pv = s.headGroup.pivot;
      const w = Math.hypot(pts[pts.length - 1]![0] - pts[0]![0], pts[pts.length - 1]![1] - pts[0]![1]);
      assert.ok(w > 0.08 * H && w < 0.15 * H, `compact mouth ${(w / H).toFixed(3)} H wide`);
      // on the head surface (half sunk): within 0.02 H of a vertex of a fine copy of the spine surface (200 rings x 64 vertices)
      const sp0 = spineOf(s);
      const fine = butterflySpineMesh(sp0.points as Vec3[], sp0.radiusProfile!, 200, 64);
      for (const q of pts) {
        const wp: Vec3 = [q[0] + pv[0], q[1] + pv[1], q[2] + pv[2]];
        let d = Infinity;
        for (let v = 0; v < fine.positions.length / 3; v++) d = Math.min(d, Math.hypot(fine.positions[v * 3]! * sp0.scale[0] - wp[0], fine.positions[v * 3 + 1]! * sp0.scale[0] - wp[1], fine.positions[v * 3 + 2]! * sp0.scale[0] - wp[2]));
        assert.ok(d < 0.02 * H, `mouth point on the face (${(d / H).toFixed(3)} H from the surface)`);
      }
      // clear of both eyes
      for (const nm of ['left', 'right']) {
        const eye = part(s.parts, `eye-${nm}`);
        const er = eye.params.radius! * Math.max(eye.scale[0], eye.scale[1]);
        for (const q of pts) assert.ok(Math.hypot(q[0] - eye.position[0], q[1] - eye.position[1], q[2] - eye.position[2]) > er + 0.008 * H, `mouth clear of the ${nm} eye`);
      }
      // derived colour: the head mouth colour through the wilt rule
      const hp = m.palettes.head.primary;
      assert.equal(mouth.color, s === fresh ? mouthInnerColor(hp) : wiltColor(mouthInnerColor(hp)));
    }
    const curve = (s: ReturnType<typeof buildScene>): number => {
      const p = part(s.parts, 'mouth').points as Vec3[];
      return (p[0]![1] + p[p.length - 1]![1]) / 2 - p[(p.length - 1) / 2]![1]; // ends minus centre: > 0 is a smile
    };
    assert.ok(curve(fresh) > 0.004 * fresh.framing.height, 'Fresh smiles (corners above the centre)');
    assert.ok(curve(wilt) < 0.001 * wilt.framing.height, 'Wilted does not smile');
    // the head is round and wide with full cheeks
    const sp = spineOf(fresh);
    const head = Math.max(...sp.radiusProfile!.map((q) => q.radius * sp.scale[0]));
    near((2 * head) / Hb(fresh), 2 * Math.sqrt(BUTTERFLY_SKULL.semi[0] * BUTTERFLY_SKULL.semi[2]), 0.06, 'head width = skull width');
    assert.ok(BUTTERFLY_SKULL.semi[0] / 0.2 >= 1.05, 'about 6% wider than R2');
    const eyeY = part(fresh.parts, 'eye-right').position[1] + fresh.headGroup.pivot[1];
    const cheekR = (() => { // radius 0.09 H below the eye line
      const k = sp.scale[0];
      const mesh = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, 200, 24);
      const y = eyeY - 0.09 * Hb(fresh);
      let best = Infinity, r = 0;
      for (let i = 0; i <= 200; i++) {
        let cy = 0, mn = Infinity, mx = -Infinity;
        for (let q = 0; q < 24; q++) { cy += (mesh.positions[(i * 24 + q) * 3 + 1]! * k) / 24; const x = mesh.positions[(i * 24 + q) * 3]! * k; mn = Math.min(mn, x); mx = Math.max(mx, x); }
        if (Math.abs(cy - y) < best) { best = Math.abs(cy - y); r = (mx - mn) / 2; }
      }
      return r;
    })();
    assert.ok(cheekR > 0.9 * head, `full cheeks: ${(cheekR / head).toFixed(2)} of the head radius under the eyes`);
  }
});

test('R3 determinism and clearances: the mouth, eyes and antennae never touch the wings through the whole flap, and the description is plain JSON', () => {
  for (const m of variants()) {
    for (const h of HEALTHS) {
      const a = buildScene(m, h);
      assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
      assert.deepEqual(buildScene(m, h), a);
    }
    const s = buildScene(m, 'fresh');
    const H = s.framing.height;
    const pv = s.headGroup.pivot;
    const head = ['mouth', 'eye-left', 'eye-right', 'antenna-left', 'antenna-right'].flatMap((n) => {
      const p = part(s.parts, n);
      return p.points !== undefined ? (p.points as Vec3[]).map((q): Vec3 => [q[0] + pv[0], q[1] + pv[1], q[2] + pv[2]]) : [[p.position[0] + pv[0], p.position[1] + pv[1], p.position[2] + pv[2]] as Vec3];
    });
    for (const p of ribbons(s)) {
      const mesh = wingMesh(s, p.name);
      const hp = p.flap!.pivot;
      for (const flap of [-BUTTERFLY_FLAP_MAX, 0, BUTTERFLY_FLAP_MAX]) {
        const th = -p.flap!.side * flap;
        for (let i = 0; i < mesh.vertices; i += 2) {
          const v = vert(mesh, i);
          const dx = v[0] - hp[0], dz = v[2] - hp[2];
          const q: Vec3 = [hp[0] + Math.cos(th) * dx + Math.sin(th) * dz, v[1], hp[2] - Math.sin(th) * dx + Math.cos(th) * dz];
          for (const f of head) assert.ok(Math.hypot(q[0] - f[0], q[1] - f[1], q[2] - f[2]) > 0.03 * H || Math.hypot(q[0] - hp[0], q[2] - hp[2]) < 0.7 * p.params.unit!, `${p.name} flap ${flap} is clear of the face parts`);
        }
      }
    }
  }
});

// ---- R4: eyes set into the face, the wilted lid on the face, a rounded chest joined smoothly to the abdomen ----
// ---- R5: the R3 eye set is back (R4 had sunk it so that the iris and the pupil were cut by the face); the R4 chest stays ----
// R3 eye geometry (commit bbaf2d8, upright Tokyo test model, right eye): [name, radius, scale, rotation, position relative to the eye ball], Fresh and Wilted.
const R3_EYE = {
  fresh: [
    ['eye-right', 0.3113, [1, 1.1818, 0.4242], [0, 0.2443, 0], [0, 0, 0]],
    ['eye-iris-right', 0.2755, [1, 1.1781, 0.274], [0, 0.2443, 0], [0.0183, 0, 0.0732]],
    ['eye-pupil-right', 0.1887, [1, 1.24, 0.3], [0, 0.2443, 0], [0.0311, 0, 0.1245]],
    ['eye-highlight-right', 0.0604, [1, 1, 1], [0, 0.2443, 0], [0.0457, 0.1509, 0.183]],
  ],
  emergency: [
    ['eye-right', 0.3113, [1, 0.8273, 0.4242], [0.1047, 0.2443, 0], [0, 0, 0]],
    ['eye-iris-right', 0.2755, [1, 0.8247, 0.274], [0.1047, 0.2443, 0], [0.0183, 0.0114, 0.0748]],
    ['eye-pupil-right', 0.1887, [1, 0.868, 0.3], [0.1047, 0.2443, 0], [0.0311, 0.0061, 0.1258]],
    ['lid-right', 0.3892, [1, 0.4, 0.2704], [0.1047, 0.2443, 0], [0.0073, 0.2179, 0.0523]],
    ['eye-highlight-right', 0.0604, [1, 0.7, 1], [0.1047, 0.2443, 0], [0.0457, -0.098, 0.1737]],
  ],
} as const;
test('R5 eyes: the R3 eye set is back as one set (sizes, rotations, ball and lid places); only the iris / pupil / highlight stack is 0.004 H further out', () => {
  for (const h of ['fresh', 'emergency'] as const) {
    const s = buildScene(upright(), h);
    const ball = part(s.parts, 'eye-right');
    for (const [name, radius, scale, rotation, rel] of R3_EYE[h]) {
      const p = part(s.parts, name);
      near(p.params.radius!, radius, 6e-4, `${h} ${name} radius`);
      scale.forEach((v, i) => near(p.scale[i]!, v, 6e-4, `${h} ${name} scale`));
      // R7: in Wilted the iris and the pupil are pitched back by BUTTERFLY_EYE.wiltPitchRad / wiltPupilPitchRad (their upper part lies under the lid) and the lid is turned to the
      // skin around the eye by lidPitchRad / lidYawRad; every other size, rotation and place is the R3 / R5 one
      const r7: number[] = [...rotation];
      if (h === 'emergency' && name === 'eye-iris-right') r7[0] = r7[0]! - BUTTERFLY_EYE.wiltPitchRad;
      if (h === 'emergency' && name === 'eye-pupil-right') r7[0] = r7[0]! - BUTTERFLY_EYE.wiltPupilPitchRad;
      if (h === 'emergency' && name === 'lid-right') {
        // the lid turn is refined per eye from a start turn (lidPitchRad up, lidYawRad outward): it stays turned up and outward, within 25 degrees of it
        const start = [rotation[0] + BUTTERFLY_EYE.lidPitchRad, rotation[1] + BUTTERFLY_EYE.lidYawRad];
        assert.ok(p.rotation[0] < rotation[0] && p.rotation[1] > rotation[1] && p.rotation[2] === 0, `${h} lid turned up and outward ${p.rotation}`);
        start.forEach((v, i) => assert.ok(Math.abs(p.rotation[i]! - v) <= rad(25), `${h} lid turn ${i}: ${p.rotation[i]} vs start ${v}`));
      } else r7.forEach((v, i) => near(p.rotation[i]!, v, 6e-4, `${h} ${name} rotation`));
      const d = [0, 1, 2].map((i) => p.position[i]! - ball.position[i]! - rel[i]!);
      const moved = Math.hypot(d[0]!, d[1]!, d[2]!);
      if (name === 'eye-right' || name === 'lid-right') assert.ok(moved < 6e-4, `${h} ${name} is where R3 put it (${moved})`);
      else assert.ok(Math.abs(moved - 0.004 * Hb(s)) < 0.0015, `${h} ${name} is 0.004 H out along the eye normal (${moved})`);
    }
  }
});

// Samples (world) on the front cap of an eye layer: polar angles 0..80 deg from the eye normal, 12 azimuths; `blink` scales the layer's height.
const eulerXYZ = (q: Vec3, r: Vec3): Vec3 => {
  const cz = Math.cos(r[2]), sz = Math.sin(r[2]);
  let v: Vec3 = [q[0] * cz - q[1] * sz, q[0] * sz + q[1] * cz, q[2]];
  const cy = Math.cos(r[1]), sy = Math.sin(r[1]);
  v = [v[0] * cy + v[2] * sy, v[1], -v[0] * sy + v[2] * cy];
  const cx = Math.cos(r[0]), sx = Math.sin(r[0]);
  return [v[0], v[1] * cx - v[2] * sx, v[1] * sx + v[2] * cx];
};
const capSamples = (s: ReturnType<typeof buildScene>, p: ScenePart, blink: number): { world: Vec3; local: Vec3 }[] => {
  const pv = s.headGroup.pivot;
  const out: { world: Vec3; local: Vec3 }[] = [];
  for (const th of [0, 20, 40, 60, 70, 75, 80]) {
    for (let ph = 0; ph < 360; ph += 30) {
      const t = (th * Math.PI) / 180, f = (ph * Math.PI) / 180;
      const r = p.params.radius!;
      const local: Vec3 = [r * p.scale[0] * Math.sin(t) * Math.cos(f), r * p.scale[1] * blink * Math.sin(t) * Math.sin(f), r * p.scale[2] * Math.cos(t)];
      const w = eulerXYZ(local, p.rotation);
      out.push({ world: [w[0] + p.position[0] + pv[0], w[1] + p.position[1] + pv[1], w[2] + p.position[2] + pv[2]], local });
    }
  }
  return out;
};
// Signed distance of a point to the head surface (negative inside), in framing heights: nearest vertex of a 120 x 48 copy of the spine surface and its normal.
const faceDistance = (s: ReturnType<typeof buildScene>): ((p: Vec3) => number) => {
  const sp = spineOf(s);
  const k = sp.scale[0];
  const mesh = butterflySpineMesh(sp.points as Vec3[], sp.radiusProfile!, 120, 48);
  const n = mesh.positions.length / 3;
  const P: Vec3[] = Array.from({ length: n }, (_, i) => [mesh.positions[i * 3]! * k, mesh.positions[i * 3 + 1]! * k, mesh.positions[i * 3 + 2]! * k]);
  const N: Vec3[] = P.map((): Vec3 => [0, 0, 0]);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i]!, mesh.indices[i + 1]!, mesh.indices[i + 2]!];
    const nn = cross(sub(P[b]!, P[a]!), sub(P[c]!, P[a]!));
    for (const j of [a, b, c]) for (let q = 0; q < 3; q++) N[j]![q] = N[j]![q]! + nn[q]!;
  }
  for (const v of N) { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; }
  const H = s.framing.height;
  return (p: Vec3): number => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = (P[i]![0] - p[0]) ** 2 + (P[i]![1] - p[1]) ** 2 + (P[i]![2] - p[2]) ** 2; if (d < bd) { bd = d; best = i; } }
    return dot(sub(p, P[best]!), N[best]!) / H;
  };
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

test('R5 eyes are never cut by the head: the front caps of the iris and the pupil stay on or above the face (open eye, half and nearly closed blink; Fresh and Wilted; every posture)', () => {
  for (const m of variants()) {
    for (const h of ['fresh', 'emergency'] as HealthState[]) {
      const s = buildScene(m, h);
      const sd = faceDistance(s);
      for (const blink of [1, 0.5, 0.15]) {
        for (const nm of ['iris', 'pupil']) {
          for (const side of ['left', 'right']) {
            const p = part(s.parts, `eye-${nm}-${side}`);
            let worst = Infinity;
            for (const q of capSamples(s, p, blink)) worst = Math.min(worst, sd(q.world));
            assert.ok(worst >= -0.003, `${h} blink ${blink} ${nm}-${side}: ${worst.toFixed(4)} H below the face`);
          }
        }
      }
    }
  }
});

test('R5 eyes: in Fresh nothing else covers the iris or the pupil; in Wilted only the lid does, and only above its edge (the closure share stays 25%)', () => {
  for (const m of variants()) {
    for (const h of ['fresh', 'emergency'] as HealthState[]) {
      const s = buildScene(m, h);
      const pv = s.headGroup.pivot;
      const inside = (q: ScenePart, w: Vec3): boolean => {
        const rel: Vec3 = [w[0] - q.position[0] - (q.group === 'head' ? pv[0] : 0), w[1] - q.position[1] - (q.group === 'head' ? pv[1] : 0), w[2] - q.position[2] - (q.group === 'head' ? pv[2] : 0)];
        // inverse of the XYZ Euler rotation: undo x, then y, then z
        const r = q.rotation;
        let v: Vec3 = [rel[0], rel[1] * Math.cos(-r[0]) - rel[2] * Math.sin(-r[0]), rel[1] * Math.sin(-r[0]) + rel[2] * Math.cos(-r[0])];
        v = [v[0] * Math.cos(-r[1]) + v[2] * Math.sin(-r[1]), v[1], -v[0] * Math.sin(-r[1]) + v[2] * Math.cos(-r[1])];
        v = [v[0] * Math.cos(-r[2]) - v[1] * Math.sin(-r[2]), v[0] * Math.sin(-r[2]) + v[1] * Math.cos(-r[2]), v[2]];
        const R = q.params.radius!;
        return (v[0] / (R * q.scale[0])) ** 2 + (v[1] / (R * q.scale[1])) ** 2 + (v[2] / (R * q.scale[2])) ** 2 < 1;
      };
      const others = s.parts.filter((q) => q.kind === 'sphere' && !q.name.startsWith('eye-') && !/wing|foot/.test(q.name));
      for (const side of ['left', 'right']) {
        const ball = part(s.parts, `eye-${side}`);
        const eyeHy = ball.params.radius! * ball.scale[1];
        for (const nm of ['iris', 'pupil']) {
          for (const q of capSamples(s, part(s.parts, `eye-${nm}-${side}`), 1)) {
            for (const o of others) {
              if (!inside(o, q.world)) continue;
              assert.ok(o.name === `lid-${side}` && h !== 'fresh', `${h}: ${o.name} covers the ${nm} of the ${side} eye`);
              // the eye-frame height of the covered sample: above the lid edge (the lid covers the top 25% of the eye height, with a margin of 15% of the eye height)
              assert.ok(q.local[1] >= eyeHy * (1 - 2 * 0.25) - 0.15 * eyeHy, `the ${side} lid covers the ${nm} too low (${(q.local[1] / eyeHy).toFixed(2)} of the eye height)`);
            }
          }
        }
      }
    }
  }
});

test('R4 chest: a rounded chest is about 15 to 30% thicker than the R3 collar, joined to the abdomen without a ring or a step, the waist and the length are kept', () => {
  const R3_CHEST_OVER_ABDOMEN = 0.8; // R3: radius at 0.46 of the eye-to-tip height / abdomen maximum (neutral model)
  const m = { ...butterfly(61, 20), bulk: 1, posture: 'neutral' as const, postureTiltDeg: 0 };
  const s = buildScene(m, 'fresh');
  const sp = spineOf(s);
  const head = Math.max(...sp.radiusProfile!.map((q) => q.radius * sp.scale[0]));
  const fr = Array.from({ length: 41 }, (_, i) => 0.06 + (i * 0.54) / 40); // 0.06 .. 0.60 of the eye-to-tip height
  const rs = fr.map((f) => lowerRadius(s, f));
  const abd = Math.max(...rs);
  const chest = lowerRadius(s, 0.46);
  assert.ok(chest / abd >= R3_CHEST_OVER_ABDOMEN * 1.1 && chest / abd <= R3_CHEST_OVER_ABDOMEN * 1.3, `chest / abdomen ${(chest / abd).toFixed(2)}`);
  assert.ok(chest / abd < 0.97, 'still a waist: the chest is narrower than the abdomen (no barrel, no pear)');
  assert.ok(abd <= 0.66 * head, 'the abdomen is not wider than before');
  // no ring and no hard line: the second difference of the radius (0.0135 of the height apart) stays small along the whole body
  for (let i = 3; i < rs.length - 1; i++) assert.ok(Math.abs(rs[i + 1]! - 2 * rs[i]! + rs[i - 1]!) < 0.04 * head, `smooth contour at f=${fr[i]!.toFixed(2)}`);
});

// ---- R7: the open eye is the R5 eye; it closes with a real upper eyelid (key poses applied by the renderer), not with a squashed plate ----
// A part posed at blink amount t (what the renderer does every frame).
const posed = (p: ScenePart, t: number): ScenePart => ({ ...p, ...butterflyBlinkPose(p, t) });
// Is the world point w inside the ellipsoid of the sphere part q (k < 1: a shrunk copy)?
const insidePart = (s: ReturnType<typeof buildScene>, q: ScenePart, w: Vec3, k = 1): boolean => {
  const pv = s.headGroup.pivot;
  const rel: Vec3 = [w[0] - q.position[0] - pv[0], w[1] - q.position[1] - pv[1], w[2] - q.position[2] - pv[2]];
  const r = q.rotation;
  let v: Vec3 = [rel[0], rel[1] * Math.cos(-r[0]) - rel[2] * Math.sin(-r[0]), rel[1] * Math.sin(-r[0]) + rel[2] * Math.cos(-r[0])];
  v = [v[0] * Math.cos(-r[1]) + v[2] * Math.sin(-r[1]), v[1], -v[0] * Math.sin(-r[1]) + v[2] * Math.cos(-r[1])];
  v = [v[0] * Math.cos(-r[2]) - v[1] * Math.sin(-r[2]), v[0] * Math.sin(-r[2]) + v[1] * Math.cos(-r[2]), v[2]];
  const R = q.params.radius!;
  return (v[0] / (R * q.scale[0])) ** 2 + (v[1] / (R * q.scale[1])) ** 2 + (v[2] / (R * q.scale[2])) ** 2 < k;
};
const EYE_LAYERS = ['eye', 'eye-iris', 'eye-pupil', 'eye-highlight'];
// R9 skin lip (torus, three.js TorusGeometry: ring in the local xy plane, axis z; scaled, XYZ Euler): is the world point w inside its tube?
const insideRim = (s: ReturnType<typeof buildScene>, q: ScenePart, w: Vec3): boolean => {
  const pv = s.headGroup.pivot;
  const rel: Vec3 = [w[0] - q.position[0] - pv[0], w[1] - q.position[1] - pv[1], w[2] - q.position[2] - pv[2]];
  const r = q.rotation;
  let v: Vec3 = [rel[0], rel[1] * Math.cos(-r[0]) - rel[2] * Math.sin(-r[0]), rel[1] * Math.sin(-r[0]) + rel[2] * Math.cos(-r[0])];
  v = [v[0] * Math.cos(-r[1]) + v[2] * Math.sin(-r[1]), v[1], -v[0] * Math.sin(-r[1]) + v[2] * Math.cos(-r[1])];
  v = [v[0] * Math.cos(-r[2]) - v[1] * Math.sin(-r[2]), v[0] * Math.sin(-r[2]) + v[1] * Math.cos(-r[2]), v[2]];
  const l: Vec3 = [v[0] / q.scale[0], v[1] / q.scale[1], v[2] / q.scale[2]];
  return Math.hypot(Math.hypot(l[0], l[1]) - q.params.radius!, l[2]) < q.params.tube!;
};
// points of the R9 lip surface (world): 24 places round the ring x 8 round the tube
const rimSurface = (s: ReturnType<typeof buildScene>, q: ScenePart): { ring: number; world: Vec3 }[] => {
  const pv = s.headGroup.pivot;
  const out: { ring: number; world: Vec3 }[] = [];
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 8; j++) {
      const u = (2 * Math.PI * i) / 24, v = (2 * Math.PI * j) / 8, R = q.params.radius!, rt = q.params.tube!;
      const w = eulerXYZ([(R + rt * Math.cos(v)) * Math.cos(u) * q.scale[0], (R + rt * Math.cos(v)) * Math.sin(u) * q.scale[1], rt * Math.sin(v) * q.scale[2]], q.rotation);
      out.push({ ring: i, world: [w[0] + q.position[0] + pv[0], w[1] + q.position[1] + pv[1], w[2] + q.position[2] + pv[2]] });
    }
  }
  return out;
};
const lidOf = (s: ReturnType<typeof buildScene>, side: string): ScenePart => s.parts.find((p) => p.name === `lid-${side}` || p.name === `blinklid-${side}`)!;
// The tap reaction at `ms` after the tap: composed pose, blink amount, the head turn about the neck base and the face of the lifted skin.
const tapAt = (s: ReturnType<typeof buildScene>, h: HealthState, ms: number) => {
  const sizes = { height: s.framing.height, width: 2 * spineOf(s).scale[0] };
  const c = composeButterflyPose(butterflyIdle(0, 0, 1), reactionPose(ms / REACTION_MS, h !== 'fresh', sizes), s.headGroup.tilt);
  const pv = s.headGroup.pivot;
  const a = c.headRotX;
  const turn = (p: Vec3): Vec3 => [p[0], pv[1] + (p[1] - pv[1]) * Math.cos(a) - (p[2] - pv[2]) * Math.sin(a), pv[2] + (p[1] - pv[1]) * Math.sin(a) + (p[2] - pv[2]) * Math.cos(a)];
  return { c, t: butterflyBlinkAmount(c.eyeScale), turn, sd: faceDistance(s, c.spineLift) };
};

test('R7 blink keys: the blink amount follows the shared eye scale (0.1 is BLINK_MIN_SCALE), the first frames keep the R5 open eye, the layers keep their shape (no squash)', () => {
  assert.equal(BUTTERFLY_BLINK_MIN_SCALE, BLINK_MIN_SCALE);
  assert.equal(butterflyBlinkAmount(1), 0);
  near(butterflyBlinkAmount(BLINK_MIN_SCALE), 1, 1e-12);
  assert.equal(butterflyBlinkAmount(0), 1);
  for (let e = 1; e > 0; e -= 0.05) assert.ok(butterflyBlinkAmount(e - 0.05) >= butterflyBlinkAmount(e));
  for (const m of variants()) {
    for (const h of ['fresh', 'emergency'] as HealthState[]) {
      const s = buildScene(m, h);
      const keyed = s.parts.filter((p) => p.blink !== undefined).map((p) => p.name).sort();
      const lid = h === 'fresh' ? 'blinklid' : 'lid';
      assert.deepEqual(keyed, ['left', 'right'].flatMap((sd) => [...EYE_LAYERS.map((l) => `${l}-${sd}`), `${lid}-${sd}`, `eyerim-${sd}`, ...(h === 'fresh' ? [] : [`eyesocket-${sd}`])]).sort(), `${h}: only the eye layers, the lids, the R9 skin lips and the Wilted sockets have blink keys`);
      assert.equal(s.parts.some((p) => p.name.startsWith(h === 'fresh' ? 'lid-' : 'blinklid-')), false, `${h}: one lid per eye`);
      for (const p of s.parts.filter((q) => q.blink !== undefined)) {
        const ks = p.blink!.keys;
        ks.forEach((k, i) => assert.ok(k.t > 0 && k.t <= 1 && (i === 0 || k.t > ks[i - 1]!.t), `${p.name} key order`));
        assert.equal(ks[ks.length - 1]!.t, 1);
        for (const t of [0, 0.1, 0.2]) assert.deepEqual(butterflyBlinkPose(p, t), { position: p.position, scale: p.scale }, `${h} ${p.name}: open at t ${t}`);
        if (p.name.startsWith('eye-')) for (const t of [0.3, 0.6, 1]) assert.deepEqual(butterflyBlinkPose(p, t).scale, p.scale, `${h} ${p.name} keeps its shape at t ${t}`);
      }
      // closing moves the layers into the head along the eye normal (they only go deeper)
      for (const side of ['left', 'right']) {
        const sd = faceDistance(s);
        for (const l of EYE_LAYERS) {
          const p = part(s.parts, `${l}-${side}`);
          const front = (q: ScenePart): number => Math.max(...capSamples(s, q, 1).map((x) => sd(x.world)));
          assert.ok(front(posed(p, 1)) < front(p) && front(posed(p, 1)) <= 0, `${h} ${l}-${side} is inside the head when closed`);
        }
      }
    }
  }
});

test('R7 tap at 0 / 150 / 225 / 300 ms (Fresh and Wilted, every posture, both eyes): open R5 eye, closed eye under a flush lid, highlight in the pupil, wing roots in the body', () => {
  for (const m of variants()) {
    for (const h of ['fresh', 'emergency'] as HealthState[]) {
      const s = buildScene(m, h);
      for (const ms of [0, 150, 225, 300]) {
        const { t, turn, sd } = tapAt(s, h, ms);
        if (ms === 225) assert.ok(t > 0.9, `225 ms is the closed eye (t ${t.toFixed(3)})`);
        else assert.ok(t < 0.2, `${ms} ms keeps the open eye (t ${t.toFixed(3)})`);
        for (const side of ['left', 'right']) {
          const lid = posed(lidOf(s, side), t);
          const layers = EYE_LAYERS.map((l) => posed(part(s.parts, `${l}-${side}`), t));
          if (ms !== 225) {
            // the open eye: every layer and the lid in its rest pose (Fresh: the lid is hidden inside the head)
            for (const l of layers) assert.deepEqual([l.position, l.scale], [part(s.parts, l.name).position, part(s.parts, l.name).scale], `${h} ${ms} ms ${l.name}`);
            if (h === 'fresh') for (const q of capSamples(s, lid, 1)) assert.ok(sd(turn(q.world)) <= 0, `${h} ${ms} ms: the hidden lid shows (${sd(turn(q.world)).toFixed(4)})`);
          } else {
            // closed: no white, iris, pupil or highlight outside the face and the lid, and the lid lies flush on the face (no plate)
            for (const l of layers) {
              for (const q of capSamples(s, l, 1)) {
                const g = sd(turn(q.world));
                assert.ok(g <= 0.002 || insidePart(s, lid, q.world), `${h} 225 ms ${l.name}: a sample ${g.toFixed(4)} H out of the face is not under the lid`);
              }
            }
            let apex = -Infinity, worst = -Infinity;
            for (const q of capSamples(s, lid, 1)) { const g = sd(turn(q.world)); worst = Math.max(worst, g); if (q.local[0] === 0 && q.local[1] === 0) apex = g; }
            assert.ok(apex > -0.002, `${h} 225 ms: the closed lid is on the face (apex ${apex.toFixed(4)})`);
            assert.ok(worst <= 0.012, `${h} 225 ms: the closed lid stands ${worst.toFixed(4)} H out of the face`);
          }
          // the highlight stays inside the pupil outline (front view of the pupil), at every time
          const pu = layers[2]!, hl = layers[3]!;
          const rel = sub(hl.position, pu.position);
          const r = pu.rotation;
          let v: Vec3 = [rel[0], rel[1] * Math.cos(-r[0]) - rel[2] * Math.sin(-r[0]), rel[1] * Math.sin(-r[0]) + rel[2] * Math.cos(-r[0])];
          v = [v[0] * Math.cos(-r[1]) + v[2] * Math.sin(-r[1]), v[1], -v[0] * Math.sin(-r[1]) + v[2] * Math.cos(-r[1])];
          const ax = pu.params.radius! * pu.scale[0], ay = pu.params.radius! * pu.scale[1], hr = hl.params.radius! * hl.scale[1];
          assert.ok((v[0] / (ax - hr)) ** 2 + (v[1] / (ay - hr)) ** 2 <= 1, `${h} ${ms} ms: the highlight leaves the ${side} pupil`);
          // the eye root: the rim of the white ball stays in the face, under the lid, in the Wilted socket or under the R9 skin lip (no exposed skin or background
          // gap between the eye and the head), in both states at every time (R7 left the Fresh open eye out: its upper rim stood about 0.006 H off the face)
          const ball = layers[0]!;
          const lip = posed(part(s.parts, `eyerim-${side}`), t);
          for (let ph = 0; ph < 360; ph += 15) {
            const f = (ph * Math.PI) / 180, R = ball.params.radius!;
            const w = eulerXYZ([R * ball.scale[0] * Math.cos(f), R * ball.scale[1] * Math.sin(f), 0], ball.rotation);
            const root: Vec3 = [w[0] + ball.position[0] + s.headGroup.pivot[0], w[1] + ball.position[1] + s.headGroup.pivot[1], w[2] + ball.position[2] + s.headGroup.pivot[2]];
            const g = sd(turn(root));
            const socket = s.parts.find((q) => q.name === `eyesocket-${side}`);
            assert.ok(g <= 0.001 || insidePart(s, lid, root) || (socket !== undefined && insidePart(s, posed(socket, t), root)) || insideRim(s, lip, root), `${h} ${ms} ms: the ${side} eye root stands ${g.toFixed(4)} H off the face at ${ph} deg, not under the lid, the socket or the lip`);
          }
        }
        for (const p of ribbons(s)) {
          const mesh = wingMesh(s, p.name);
          for (let j = 0; j <= BUTTERFLY_WING_ROWS; j += 8) assert.ok(sd(vert(mesh, j)) < 0.002, `${h} ${ms} ms: ${p.name} root vertex ${j} is in the body`);
        }
      }
    }
  }
});

test('R7 Wilted: the lid covers the upper part of the half open iris and pupil (each: at least 70% of its samples above the lid edge), every posture, both eyes', () => {
  for (const m of variants()) {
    const s = buildScene(m, 'emergency');
    for (const side of ['left', 'right']) {
      const lid = part(s.parts, `lid-${side}`);
      const ball = part(s.parts, `eye-${side}`);
      const yEdge = ball.params.radius! * ball.scale[1] * (1 - 2 * 0.25);
      for (const nm of ['iris', 'pupil']) {
        let above = 0, covered = 0;
        for (const q of capSamples(s, part(s.parts, `eye-${nm}-${side}`), 1)) {
          if (q.local[1] < yEdge) continue;
          above++;
          if (insidePart(s, lid, q.world)) covered++;
        }
        assert.ok(above > 0 && covered / above >= 0.7, `${m.posture} ${side} ${nm}: ${covered}/${above} covered`);
      }
    }
  }
});

// ---- R9: the face closes over the outline of the eye: a skin lip (head skin colour) on the edge of the white, grown out of the head surface ----
test('R9 skin lip: one per eye in the head skin colour, in the eye frame, never over the iris or the pupil, highlight in the pupil (rest and tap 150 - 300 ms every 25 ms), joined to the head all round, no higher than the eye', () => {
  for (const m of variants()) {
    for (const h of ['fresh', 'emergency'] as HealthState[]) {
      const s = buildScene(m, h);
      const sdRest = faceDistance(s);
      for (const side of ['left', 'right']) {
        const lip = part(s.parts, `eyerim-${side}`);
        const ball = part(s.parts, `eye-${side}`);
        assert.equal(lip.kind, 'torus');
        assert.equal(lip.color, h === 'fresh' ? m.palettes.head.primary : wiltColor(m.palettes.head.primary), `${h} ${side}: the lip is head skin`);
        assert.deepEqual(lip.rotation, ball.rotation, 'the lip lies in the eye frame');
        near(lip.params.radius!, BUTTERFLY_EYE.rimRing * ball.params.radius! * ball.scale[0], 2e-4, 'ring on the outline of the white');
        // it is joined to the head or rests on the white at every place round the ring (no floating arc), and stands at most 0.04 H off the face
        const pts = rimSurface(s, lip);
        for (let i = 0; i < 24; i++) {
          const ring = pts.filter((q) => q.ring === i);
          assert.ok(ring.some((q) => sdRest(q.world) <= 0.001 || insidePart(s, ball, q.world, 1.02)), `${h} ${side}: lip arc ${i} floats`);
        }
        const top = Math.max(...pts.map((q) => sdRest(q.world)));
        // (it lies on the edge of the white: at most one tube diameter above the white's own highest point off the face)
        const ballTop = Math.max(...capSamples(s, ball, 1).map((q) => sdRest(q.world)));
        assert.ok(top <= ballTop + 0.012, `${h} ${side}: the lip stands ${top.toFixed(4)} H off the face, the white ${ballTop.toFixed(4)} H`);
        // it covers part of the white that stands out of the face (the side wall and the margin), not none of it
        let out = 0, covered = 0;
        for (const q of capSamples(s, ball, 1)) { if (q.local[2] > 0.5 * ball.params.radius! * ball.scale[2] || sdRest(q.world) <= 0.001) continue; out++; if (insideRim(s, lip, q.world)) covered++; }
        assert.ok(out === 0 || covered / out >= 0.25, `${h} ${side}: the lip covers ${covered}/${out} of the white wall out of the face`);
      }
      for (const ms of [0, 150, 175, 200, 225, 250, 275, 300]) {
        const { t, turn, sd } = tapAt(s, h, ms);
        for (const side of ['left', 'right']) {
          const lip = posed(part(s.parts, `eyerim-${side}`), t);
          for (const nm of ['iris', 'pupil']) {
            for (const q of capSamples(s, posed(part(s.parts, `eye-${nm}-${side}`), t), 1)) assert.ok(!insideRim(s, lip, q.world), `${h} ${ms} ms: the ${side} lip covers the ${nm}`);
          }
          // the highlight stays inside the pupil outline at every one of these frames (front view of the pupil)
          const pu = posed(part(s.parts, `eye-pupil-${side}`), t), hl = posed(part(s.parts, `eye-highlight-${side}`), t);
          const rel = sub(hl.position, pu.position), r = pu.rotation;
          let v: Vec3 = [rel[0], rel[1] * Math.cos(-r[0]) - rel[2] * Math.sin(-r[0]), rel[1] * Math.sin(-r[0]) + rel[2] * Math.cos(-r[0])];
          v = [v[0] * Math.cos(-r[1]) + v[2] * Math.sin(-r[1]), v[1], -v[0] * Math.sin(-r[1]) + v[2] * Math.cos(-r[1])];
          const hr = hl.params.radius! * hl.scale[1];
          assert.ok((v[0] / (pu.params.radius! * pu.scale[0] - hr)) ** 2 + (v[1] / (pu.params.radius! * pu.scale[1] - hr)) ** 2 <= 1, `${h} ${ms} ms: the ${side} highlight leaves the pupil`);
          // the closed eye: the lip has gone under the skin with the eye (no empty ring on the face)
          if (ms === 225) for (const q of rimSurface(s, lip)) assert.ok(sd(turn(q.world)) <= 0.002, `${h} 225 ms: the ${side} lip stays on the face (${sd(turn(q.world)).toFixed(4)})`);
        }
      }
    }
  }
});
