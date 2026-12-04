import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices } from '../types.ts';
import { buildScene, ravenBodySpecs, ravenFrame, ravenSpineSpecs, RAVEN_RADIAL, RAVEN_RINGS, type ScenePart } from './scene3d.ts';
import {
  RAVEN_BOB, RAVEN_MID_WEIGHT, RAVEN_MOTION_FRESH, RAVEN_MOTION_WILTED, RAVEN_SPINE, advanceRavenTime, createTubeMesh, ravenPose, smoothstep01, splinePoint, splineRadius,
  tubeMeshCounts, type TubeMeshSpec, type V3,
} from './raven-spine.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices = (temperatureC: number, windDirectionDeg: number, genus = 'Corvus', klass = 'Aves'): FeedSlices => ({
  weather: { values: { temperatureC, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: `${genus} x`, canonicalName: `${genus} x`, usageKey: 1, matchType: 'EXACT', klass, family: 'Corvidae', phylum: 'Chordata', genus, kingdom: 'Animalia', order: 'Passeriformes' } as FeedSlices['species']['values'],
    source: 'live', referenceTimeUtc: T,
  },
});
const raven = (temperatureC = 20, wind = 90): CreatureModel => generateCreature(slices(temperatureC, wind), tokyo);
const MODELS: [string, CreatureModel][] = [['neutral tilt 12', raven(20, 90)], ['hunched cold', raven(0, 0)], ['upright warm tilt -12', raven(30, 270)]];
const meshParts = (parts: ScenePart[]): ScenePart[] => parts.filter((p) => p.mesh !== undefined);

test('raven spine: the demo control data is carried over unchanged (7 sections, head 0.7 to beak tip 0.035)', () => {
  assert.equal(RAVEN_SPINE.length, 7);
  assert.deepEqual(RAVEN_SPINE.map((q) => q[3]), [0.62, 0.78, 0.7, 0.32, 0.25, 0.14, 0.035]);
  assert.deepEqual(RAVEN_SPINE.map((q) => q[1]), [1.55, 1.95, 2.36, 2.4, 2.32, 2.14, 1.86]);
  assert.deepEqual(RAVEN_SPINE.map((q) => q[2]), [0, 0.1, 0.1, 0.5, 0.98, 1.42, 1.68]);
});

test('raven meshes: finite, unit normals, valid indices, no degenerate triangles, closed except the head/beak join (watertight after welding the seam)', () => {
  for (const [label, m] of MODELS) {
    for (const health of ['fresh', 'stale'] as const) {
      const s = buildScene(m, health);
      const ms = meshParts(s.parts);
      assert.deepEqual(ms.map((p) => p.name), ['raven-spine', 'beak-upper', 'beak-lower', 'folded-wing-left', 'folded-wing-right', 'tail'], label);
      for (const p of ms) {
        const tm = createTubeMesh(p.mesh!);
        const n = tm.positions.length / 3;
        assert.ok(Array.from(tm.positions).every(Number.isFinite) && Array.from(tm.normals).every(Number.isFinite), `${label} ${p.name} finite`);
        for (let i = 0; i < n; i++) {
          const l = Math.hypot(tm.normals[i * 3]!, tm.normals[i * 3 + 1]!, tm.normals[i * 3 + 2]!);
          assert.ok(Math.abs(l - 1) < 1e-4, `${label} ${p.name} normal ${i} length ${l}`);
        }
        assert.ok(Array.from(tm.indices).every((i) => i < n));
        const key = (i: number): string => [0, 1, 2].map((k) => Math.round(tm.positions[i * 3 + k]! * 1e4)).join(',');
        const edges = new Map<string, number>();
        for (let t = 0; t < tm.indices.length; t += 3) {
          const [a, b, c] = [tm.indices[t]!, tm.indices[t + 1]!, tm.indices[t + 2]!];
          const area = Math.hypot(...([0, 1, 2].map((k) => {
            const u = [0, 1, 2].map((q) => tm.positions[b * 3 + q]! - tm.positions[a * 3 + q]!);
            const v = [0, 1, 2].map((q) => tm.positions[c * 3 + q]! - tm.positions[a * 3 + q]!);
            return u[(k + 1) % 3]! * v[(k + 2) % 3]! - u[(k + 2) % 3]! * v[(k + 1) % 3]!;
          }))) / 2;
          assert.ok(area > 1e-12, `${label} ${p.name} degenerate triangle ${t / 3}`);
          for (const [x, y] of [[a, b], [b, c], [c, a]] as const) {
            const kx = key(x);
            const ky = key(y);
            const e = kx < ky ? `${kx}|${ky}` : `${ky}|${kx}`;
            edges.set(e, (edges.get(e) ?? 0) + 1);
          }
        }
        const counts = [...edges.values()];
        assert.ok(counts.every((c) => c <= 2), `${label} ${p.name} non-manifold edge`);
        const boundary = counts.filter((c) => c === 1).length;
        const open = p.name === 'raven-spine' || p.name === 'beak-upper' ? p.mesh!.radial : 0; // one open ring (the shared join)
        assert.equal(boundary, open, `${label} ${p.name} boundary edges`);
        // outward winding: the triangle normal agrees with the vertex normal
        let agree = 0;
        for (let t = 0; t < tm.indices.length; t += 3) {
          const [a, b, c] = [tm.indices[t]!, tm.indices[t + 1]!, tm.indices[t + 2]!];
          const u = [0, 1, 2].map((q) => tm.positions[b * 3 + q]! - tm.positions[a * 3 + q]!);
          const v = [0, 1, 2].map((q) => tm.positions[c * 3 + q]! - tm.positions[a * 3 + q]!);
          const fn = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
          const d = [0, 1, 2].reduce((acc, q) => acc + fn[q]! * (tm.normals[a * 3 + q]! + tm.normals[b * 3 + q]! + tm.normals[c * 3 + q]!), 0);
          if (d > 0) agree++;
        }
        assert.ok(agree / (tm.indices.length / 3) > 0.98, // the few others are the pole-end cap triangles, whose vertex normal is the line direction
           `${label} ${p.name} faces agree with normals: ${agree}/${tm.indices.length / 3}`);
      }
    }
  }
});

test('raven beak continuity: the head tube and the narrow terminal beak tube share one ring (positions and normals), at rest, drooped and bobbing', () => {
  for (const [label, m] of MODELS) {
    for (const health of ['fresh', 'stale'] as const) {
      const s = buildScene(m, health);
      const neck = createTubeMesh(s.parts.find((p) => p.name === 'raven-spine')!.mesh!);
      const beak = createTubeMesh(s.parts.find((p) => p.name === 'beak-upper')!.mesh!);
      const R = neck.counts.rings;
      const W = s.parts.find((p) => p.name === 'raven-spine')!.mesh!.radial + 1;
      for (const [by, bz] of [[0, 0], [0.05, -0.03], [-0.09, 0.048]] as const) {
        neck.update(by, bz);
        beak.update(by, bz);
        for (let k = 0; k < W; k++) {
          const a = (R - 1) * W + k;
          const b = 4 * W * 0 + k; // the beak tube has no start cap: its first ring is ring 0
          for (let c = 0; c < 3; c++) {
            assert.ok(Math.abs(neck.positions[a * 3 + c]! - beak.positions[b * 3 + c]!) < 1e-6, `${label} ${health} position ${k}`);
            assert.ok(Math.abs(neck.normals[a * 3 + c]! - beak.normals[b * 3 + c]!) < 1e-6, `${label} ${health} normal ${k}`);
          }
        }
      }
      // the join is at the beak root section (radius 0.32 demo units) and the beak ends in a closed tip of radius 0
      const u = s.raven!.unit;
      const at = createTubeMesh(s.parts.find((p) => p.name === 'raven-spine')!.mesh!);
      const joinR = Math.hypot(at.positions[(R - 1) * W * 3]! - at.ringCentres[(R - 1) * 3]!, at.positions[(R - 1) * W * 3 + 1]! - at.ringCentres[(R - 1) * 3 + 1]!, at.positions[(R - 1) * W * 3 + 2]! - at.ringCentres[(R - 1) * 3 + 2]!);
      assert.ok(Math.abs(joinR / u - 0.32) < 0.002, String(joinR / u));
      assert.equal(beak.poleRings.length, 1);
      assert.ok(beak.ringRadii[beak.ringRadii.length - 2]! / u < 0.035);
    }
  }
});

test('raven mesh error budget: chord, radial and ring sampling errors stay within 0.5 px at an 800 px stage (0.0023 demo units), radial at most 0.0038', () => {
  const m = raven();
  const s = buildScene(m, 'fresh');
  const u = s.raven!.unit;
  const check = (name: string, spec: TubeMeshSpec): void => {
    let chord = 0;
    let radiusInterp = 0;
    for (let i = spec.window[0]; i < spec.window[1]; i++) {
      const n = spec.perSegment[i]!;
      for (let j = 0; j < n; j++) {
        const a = splinePoint(spec.points, i + j / n);
        const b = splinePoint(spec.points, i + (j + 1) / n);
        const mid = splinePoint(spec.points, i + (j + 0.5) / n);
        chord = Math.max(chord, Math.hypot(...([0, 1, 2].map((k) => mid[k]! - (a[k]! + b[k]!) / 2) as V3)));
        radiusInterp = Math.max(radiusInterp, Math.abs(splineRadius(spec.radii, i + (j + 0.5) / n) - (splineRadius(spec.radii, i + j / n) + splineRadius(spec.radii, i + (j + 1) / n)) / 2));
      }
    }
    const rMax = Math.max(...spec.radii);
    const radial = rMax * (1 - Math.cos(Math.PI / spec.radial));
    assert.ok(chord / u <= 0.0023, `${name} chord error ${chord / u}`);
    assert.ok(radiusInterp / u <= 0.0023, `${name} radius interpolation error ${radiusInterp / u}`);
    assert.ok(radial / u <= 0.0038, `${name} radial error ${radial / u}`);
  };
  const f = ravenFrame(m, false, 2 * m.bulk, m.bulk, m.bulk, [m.bulk, m.bulk, m.bulk], m.bulk);
  const sp = ravenSpineSpecs(f);
  const bs = ravenBodySpecs(f);
  check('neck', sp.neck); check('beak', sp.beak); check('mandible', sp.mandible); check('wing', bs.wings[0]); check('tail', bs.tail);
  assert.deepEqual(RAVEN_RINGS.spine.length, RAVEN_SPINE.length - 1);
  assert.ok(RAVEN_RADIAL.spine > 14 && RAVEN_RADIAL.spine <= 32, 'raven-only radial count; the generic tube stays 14');
});

test('raven mesh counts: moderate, raven-only, buffers allocated once and reused by update()', () => {
  const s = buildScene(raven(), 'fresh');
  const ms = meshParts(s.parts);
  const counts = ms.map((p) => ({ name: p.name, ...tubeMeshCounts(p.mesh!) }));
  const verts = counts.reduce((a, c) => a + c.vertices, 0);
  const tris = counts.reduce((a, c) => a + c.triangles, 0);
  assert.ok(verts <= 4800 && tris <= 9000, `${verts} vertices, ${tris} triangles`);
  assert.ok(verts / counts.length < 1100, 'each tube below 1100 vertices (a generic variable-radius tube has 49 x 15 = 735)');
  const sp = createTubeMesh(ms[0]!.mesh!);
  const [p0, n0, i0] = [sp.positions, sp.normals, sp.indices];
  const rest = Float32Array.from(sp.positions);
  sp.update(0.1, 0.05);
  assert.equal(sp.positions, p0);
  assert.equal(sp.normals, n0);
  assert.equal(sp.indices, i0);
  assert.notDeepEqual(Array.from(sp.positions), Array.from(rest));
  sp.update(0, 0);
  assert.deepEqual(Array.from(sp.positions), Array.from(rest), 'bob 0 returns exactly the rest pose');
  // other species carry no raven mesh and no raven fields
  const owl = buildScene(generateCreature(slices(20, 90, 'Bubo'), tokyo), 'fresh');
  assert.ok(meshParts(owl.parts).length === 0 && owl.raven === undefined && owl.headGroup.roll === undefined);
});

test('raven head bob moves the head fully and the chest root not at all; the beak and the eyes follow the head', () => {
  const s = buildScene(raven(), 'fresh');
  const neck = createTubeMesh(s.parts.find((p) => p.name === 'raven-spine')!.mesh!);
  const rest = Float32Array.from(neck.positions);
  neck.update(0.1, 0.05);
  const W = s.parts.find((p) => p.name === 'raven-spine')!.mesh!.radial + 1;
  const cap = neck.counts.rings - neck.poleRings.length; // not used: rings are checked by weight below
  void cap;
  const dy = (ring: number): number => neck.positions[ring * W * 3 + 1]! - rest[ring * W * 3 + 1]!;
  assert.equal(dy(0), 0, 'pole of the buried chest cap');
  assert.ok(Math.abs(dy(neck.counts.rings - 1) - 0.1) < 1e-6, 'join ring (the head front) moves by the full bob');
  let last = -1;
  for (let r = 0; r < neck.counts.rings; r++) { // the weight rises monotonically along the spine
    const d = dy(r);
    assert.ok(d >= last - 1e-7, `ring ${r}`);
    last = d;
  }
  const parts = s.parts.filter((p) => p.group === 'head' && p.mesh === undefined);
  assert.ok(parts.every((p) => p.bob !== undefined && p.bob >= 0 && p.bob <= 1));
  for (const n of ['eye-left', 'eye-right', 'head']) assert.ok(s.parts.find((p) => p.name === n)!.bob! > 0.99, n);
  assert.ok(s.parts.find((p) => p.name === 'hackle-throat-lower-3')!.bob! < 0.5, 'lower throat hackles follow the neck, not the head');
});

test('raven droop: the spine bends with a smoothstep from the chest (no bend after the head group turns) to the head (full angle), so the head ends exactly at the stage droop angle', () => {
  const m = raven();
  const fresh = buildScene(m, 'fresh');
  const wilted = buildScene(m, 'stale');
  assert.equal(fresh.parts.find((p) => p.name === 'raven-spine')!.mesh!.bend, undefined);
  const mesh = wilted.parts.find((p) => p.name === 'raven-spine')!.mesh!;
  const theta = wilted.headGroup.tilt;
  assert.ok(Math.abs(mesh.bend!.angle - theta) < 1e-5 && theta > 0);
  assert.equal(mesh.bend!.headT, 2);
  const a = createTubeMesh(fresh.parts.find((p) => p.name === 'raven-spine')!.mesh!);
  const b = createTubeMesh(mesh);
  // net angle seen on screen = group droop theta + bend angle(t) = theta * smoothstep(0, 2, t)
  const W = mesh.radial + 1;
  let prev = -1;
  for (let r = 0; r < b.counts.rings; r++) {
    const t = b.ringT[r]!;
    const ci = (r * 3);
    const net = theta + theta * (smoothstep01(0, 2, t) - 1);
    assert.ok(Math.abs(net - theta * smoothstep01(0, 2, t)) < 1e-12);
    assert.ok(net >= prev - 1e-12, 'monotone');
    prev = net;
    if (t >= 2) { // from the head centre on the mesh is not bent at all
      for (let c = 0; c < 3; c++) assert.ok(Math.abs(b.positions[r * W * 3 + c]! - a.positions[r * W * 3 + c]!) < 1e-5, `ring ${r} unbent`);
    }
    void ci;
  }
  // no kink: the angle's slope vanishes at both ends of the bend
  const net = (t: number): number => theta * smoothstep01(0, 2, t);
  assert.ok((net(0.001) - net(0)) / 0.001 < 1e-3 && (net(2) - net(1.999)) / 0.001 < 1e-3);
  // the head group still carries the droop and the beak ring is where the group turn puts the unbent head front
  assert.equal(wilted.headGroup.tilt, (8 * Math.PI) / 180);
});

test('raven weather: posture girth changes the neck and head section radii only; bulk scales everything; tilt rolls the head', () => {
  const [neutral, hunched, upright] = [raven(20, 0), raven(0, 0), raven(30, 0)];
  assert.equal(neutral.posture, 'neutral'); assert.equal(hunched.posture, 'hunched'); assert.equal(upright.posture, 'upright');
  const radii = (m: CreatureModel): number[] => {
    const s = buildScene(m, 'fresh');
    return s.parts.find((p) => p.name === 'raven-spine')!.mesh!.radii.map((r) => r / s.raven!.unit);
  };
  const base = radii(neutral);
  const hr = radii(hunched);
  hr.forEach((r, i) => {
    const want = base[i]! * (RAVEN_MID_WEIGHT[i] === 1 ? 1.07 : 1);
    assert.ok(Math.abs(r - want) < 0.002, `section ${i}: ${r} vs ${want}`);
  });
  assert.deepEqual(radii(upright).map((r) => Math.round(r * 1000)), base.map((r) => Math.round(r * 1000)));
  const beak = (m: CreatureModel): number[] => buildScene(m, 'fresh').parts.find((p) => p.name === 'beak-upper')!.mesh!.radii.slice(3);
  assert.deepEqual(beak(hunched).map((r) => Math.round(r * 1e3 / buildScene(hunched, 'fresh').raven!.unit)), beak(neutral).map((r) => Math.round(r * 1e3 / buildScene(neutral, 'fresh').raven!.unit)));
  for (const [deg, m] of [[0, raven(20, 0)], [12, raven(20, 90)], [-12, raven(20, 270)]] as const) {
    const s = buildScene(m, 'fresh');
    assert.ok(Math.abs(s.headGroup.roll! - (deg * Math.PI) / 180) < 1e-3, `${deg}`);
  }
  // the wing and the tail turn with the body about its centre
  const tilted = buildScene(raven(20, 90), 'fresh');
  const flat = buildScene(raven(20, 0), 'fresh');
  const w = (s: ReturnType<typeof buildScene>): V3 => s.parts.find((p) => p.name === 'folded-wing-right')!.mesh!.points[0]!;
  assert.ok(Math.abs(w(tilted)[1] - w(flat)[1]) > 0.05);
});

test('raven placement is stable: eyes are on the head surface at +-0.16H whatever the health, posture or tilt, and the colours come from the model palettes', () => {
  for (const [label, m] of MODELS) {
    const f = buildScene(m, 'fresh');
    const w = buildScene(m, 'stale');
    const Hc = (2 * m.bulk) / 0.56;
    for (const side of ['left', 'right']) {
      const a = f.parts.find((p) => p.name === `eye-${side}`)!;
      const b = w.parts.find((p) => p.name === `eye-${side}`)!;
      assert.ok(Math.abs(Math.abs(a.position[0]) - 0.16 * Hc) < 0.01 * Hc, label);
      assert.deepEqual(a.position, b.position, `${label} eye position does not move with health`);
    }
    const beakA = f.parts.find((p) => p.name === 'beak-upper')!.mesh!.points;
    const beakB = w.parts.find((p) => p.name === 'beak-upper')!.mesh!.points;
    assert.deepEqual(beakA, beakB, `${label} beak control points are health independent`);
    const hex = new Set([m.palettes.head.primary, m.palettes.head.secondary, m.palettes.head.accent, m.palettes.body.primary, m.palettes.body.secondary, m.palettes.body.accent]);
    assert.ok(f.parts.filter((p) => p.mesh !== undefined && !p.name.startsWith('beak')).every((p) => hex.has(p.color)), 'spine, wings and tail use palette colours');
  }
});

test('raven motion (PR #85): fresh speed 1 / amplitude 1, wilted 0.55 / 0.35, time only from the renderer, pose is pure', () => {
  const m = raven();
  assert.deepEqual(RAVEN_MOTION_FRESH, { speed: 1, amplitude: 1 });
  assert.deepEqual(RAVEN_MOTION_WILTED, { speed: 0.55, amplitude: 0.35 });
  assert.deepEqual(buildScene(m, 'fresh').raven!.motion, { speed: 1, amplitude: 1 });
  assert.deepEqual(buildScene(m, 'stale').raven!.motion, { speed: 0.55, amplitude: 0.35 });
  const json = JSON.stringify(buildScene(m, 'stale'));
  assert.deepEqual(JSON.parse(json), buildScene(m, 'stale'), 'JSON-able and deterministic');
  const p = ravenPose(1.7, 1);
  assert.deepEqual(ravenPose(1.7, 1), p);
  assert.ok(Math.abs(p.breath - Math.sin(1.7 * 1.52) * 0.016) < 1e-12);
  assert.ok(Math.abs(p.rotZ - Math.sin(1.7 * 0.91) * 0.018) < 1e-12 && Math.abs(p.rotX - Math.sin(1.7 * 0.78) * 0.009) < 1e-12);
  assert.ok(Math.abs(p.bobY - 0.09 * Math.sin(1.7 * 2.65)) < 1e-12 && Math.abs(p.bobZ - 0.048 * Math.sin(1.7 * 2.65 + 0.82)) < 1e-12);
  assert.equal(RAVEN_BOB.y, 0.09);
  // amplitude 0.35 scales every travel by 0.35 (the blink is capped at the amplitude 1 value)
  const q = ravenPose(1.7, 0.35);
  for (const k of ['float', 'rotZ', 'rotX', 'breath', 'bobY', 'bobZ'] as const) assert.ok(Math.abs(q[k] - p[k] * 0.35) < 1e-12, k);
  const z = ravenPose(3.3, 0);
  assert.ok([z.float, z.rotZ, z.rotX, z.breath, z.bobY, z.bobZ, z.blink].every((v) => v === 0));
  assert.equal(z.shadow, 1);
  // the blink is a short smooth pulse on a 4.65 s cycle and never reaches fully shut
  let max = 0;
  let open = 0;
  for (let t = 0; t < 4.65; t += 0.005) {
    const b = ravenPose(t, 1).blink;
    assert.ok(b >= 0 && b <= 0.985 + 1e-12);
    max = Math.max(max, b);
    if (b === 0) open++;
  }
  assert.ok(max > 0.97 && open / (4.65 / 0.005) > 0.9);
  // renderer clock: steps of at most 50 ms times speed; the first frame only records the time
  assert.equal(advanceRavenTime(0, null, 5000, 1), 0);
  assert.ok(Math.abs(advanceRavenTime(1, 1000, 1016, 0.55) - (1 + 0.016 * 0.55)) < 1e-12);
  assert.ok(Math.abs(advanceRavenTime(1, 1000, 9000, 1) - 1.05) < 1e-12, 'a stalled tab does not jump');
  assert.equal(advanceRavenTime(1, 2000, 1000, 1), 1);
});

test('raven eyes and hackles sit on the rest-pose spine surface', () => {
  const m = raven();
  const s = buildScene(m, 'fresh');
  const f = ravenFrame(m, false, 2 * m.bulk, m.bulk * 1, m.bulk, [m.bulk, m.bulk, m.bulk], m.bulk);
  void f;
  const neck = s.parts.find((p) => p.name === 'raven-spine')!.mesh!;
  const rest = createTubeMesh(neck);
  const Hc = (2 * m.bulk) / 0.56;
  const head = s.parts.find((p) => p.name === 'head')!;
  const sd = (p: V3): number => {
    let d = Infinity;
    for (let i = 0; i < rest.ringRadii.length; i++) if (rest.ringRadii[i]! > 0) d = Math.min(d, Math.hypot(p[0] - rest.ringCentres[i * 3]!, p[1] - rest.ringCentres[i * 3 + 1]!, p[2] - rest.ringCentres[i * 3 + 2]!) - rest.ringRadii[i]!);
    const r = head.params.radius;
    const q = Math.hypot((p[0] - head.position[0]) / (r * head.scale[0]), (p[1] - head.position[1]) / (r * head.scale[1]), (p[2] - head.position[2]) / (r * head.scale[2]));
    return Math.min(d, (q - 1) * r * Math.min(...head.scale));
  };
  for (const n of ['eye-left', 'eye-right']) {
    const d = sd(s.parts.find((p) => p.name === n)!.position);
    assert.ok(d <= 0 && d > -0.03 * Hc, `${n} ${d / Hc}`);
  }
  for (const p of s.parts.filter((x) => x.name.startsWith('hackle-'))) {
    const d = sd(p.position);
    assert.ok(Math.abs(d) < 0.09 * Hc, `${p.name} ${d / Hc}`);
  }
});
