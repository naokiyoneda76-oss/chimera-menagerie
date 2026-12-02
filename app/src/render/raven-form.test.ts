import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RAVEN_BEAK_ROOT, RAVEN_HEAD_KNOTS, RAVEN_HEAD_PER_SEG, RAVEN_TOES, RAVEN_WING_COVERTS, RAVEN_WING_PRIMARIES, RAVEN_WING_SECONDARIES, catmull, meshBounds, meshVolume,
  ravenBib, ravenHead, ravenHeadStations, ravenHeadSurface, ravenLeg, ravenPivot, ravenTail, ravenTorsoUnit, ravenWing, torsoGap, torsoSurface, torsoUnit, type RavenBody,
} from './raven-form.ts';
import type { MeshData } from './koala-extras.ts';

const body = (over: Partial<RavenBody> = {}): RavenBody => ({ Hc: 3.77, half: [1.055, 0.838 * 0.72, 1.055 * 1.7], centre: [0, 0.838 * 0.72 + 0.1 * 3.77, 0], lean: 0, sag: 0, ...over });
const all = (b: RavenBody): Record<string, MeshData> => {
  const h = ravenHead(b.Hc);
  const w = ravenWing(b, 1);
  const l = ravenLeg(b, -1);
  const bib = ravenBib(b);
  const out: Record<string, MeshData> = {
    torso: ravenTorsoUnit(), head: h.head, upper: h.upper, lower: h.lower, covert: w.coverts, secondary: w.secondaries, primary: w.primaries, bib: bib.bib, fringe: bib.fringe,
    leg: l.leg, thigh: l.thigh, foot: l.foot,
  };
  ravenTail(b).forEach((m, i) => { out[`plate${i}`] = m; });
  return out;
};

test('raven-form: every mesh is closed and faces outward (positive volume), with unit normals, finite positions and valid indices', () => {
  for (const b of [body(), body({ lean: 0.2, sag: 1 }), body({ Hc: 3, half: [0.8, 0.6, 1.36] })]) {
    for (const [name, m] of Object.entries(all(b))) {
      assert.ok(meshVolume(m) > 0, `${name} volume ${meshVolume(m)}`);
      assert.equal(m.positions.length, m.normals.length);
      assert.ok(m.indices.every((i) => i < m.positions.length / 3), name);
      assert.ok(m.positions.every(Number.isFinite), name);
      for (let i = 0; i < m.normals.length; i += 3) assert.ok(Math.abs(Math.hypot(m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!) - 1) < 2e-3, name);
    }
  }
});

test('raven-form: meshes are deterministic; head-frame meshes scale linearly with H', () => {
  assert.deepEqual(ravenHead(2), ravenHead(2));
  assert.deepEqual(all(body()), all(body()));
  const [a, b] = [meshBounds(ravenHead(1).upper), meshBounds(ravenHead(2).upper)];
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(b.max[i]! - 2 * a.max[i]!) < 2e-3);
    assert.ok(Math.abs(b.min[i]! - 2 * a.min[i]!) < 2e-3);
  }
});

test('raven-form: the catmull sampler passes through its knots and clamps at the ends', () => {
  const s = catmull([[0, 0], [1, 2], [3, 1]], 4);
  assert.deepEqual(s[0], [0, 0]);
  assert.deepEqual(s[4], [1, 2]);
  assert.deepEqual(s[s.length - 1], [3, 1]);
  assert.equal(s.length, 2 * 4 + 1);
});

test('raven-form torso: closed unit shape, widest toward the chest, the belly flatter than the back, rump pointed and chest blunt', () => {
  const m = ravenTorsoUnit();
  const bb = meshBounds(m);
  for (let k = 0; k < 3; k++) { assert.ok(Math.abs(bb.max[k]! - 1) < 0.02 && Math.abs(bb.min[k]! + 1) < 0.03, `axis ${k}`); }
  const w = (s: number): number => torsoUnit(s, 0)[0];
  assert.ok(w(0.67) > w(0.3) && w(0.67) > w(0.92) && w(0.05) < 0.25 * w(0.67), 'widest forward of the middle, pointed rump');
  assert.ok(w(0.99) > 0.25, 'the chest end is blunt, not a point');
  // the belly (phi 3pi/2) is flatter than the back (phi pi/2): its half height at x = 0 is smaller relative to the section width
  const [back, belly] = [torsoUnit(0.6, Math.PI / 2)[1], torsoUnit(0.6, (3 * Math.PI) / 2)[1]];
  const [sideBack, sideBelly] = [torsoUnit(0.6, Math.PI / 3)[1], torsoUnit(0.6, (5 * Math.PI) / 3)[1]];
  assert.ok(Math.abs(sideBelly) / Math.abs(belly) > Math.abs(sideBack) / Math.abs(back), 'flatter underneath');
});

test('raven-form: the surface function and the gap measure agree (points on the surface have no gap, offsets read back)', () => {
  const b = body({ lean: 0.15 });
  for (const [s, phi] of [[0.5, 1.0], [0.7, 0.4], [0.3, 2.2]] as const) {
    const { p, n } = torsoSurface(b, s, phi);
    const toW = (q: [number, number, number]): [number, number, number] => [q[0] * Math.cos(b.lean) - q[1] * Math.sin(b.lean) + b.centre[0], q[0] * Math.sin(b.lean) + q[1] * Math.cos(b.lean) + b.centre[1], q[2] + b.centre[2]];
    assert.ok(Math.abs(torsoGap(b, toW(p))) < 0.02, 'on the surface');
    assert.ok(Math.abs(torsoGap(b, toW([p[0] + n[0] * 0.1, p[1] + n[1] * 0.1, p[2] + n[2] * 0.1])) - 0.1) < 0.03, 'outside reads positive');
    assert.ok(torsoGap(b, toW([p[0] - n[0] * 0.1, p[1] - n[1] * 0.1, p[2] - n[2] * 0.1])) < -0.06, 'inside reads negative');
  }
});

test('raven-form head: the neck narrows to a waist, the head swells, the beak ring is shared and the beak is a point', () => {
  const st = ravenHeadStations();
  const waist = Math.min(...st.slice(4, 36).map((s) => s.ra));
  assert.ok(st[0]!.ra > 1.5 * waist);
  assert.ok(Math.max(...st.slice(RAVEN_HEAD_PER_SEG * 4).map((s) => s.ra)) > 1.25 * waist, 'the head is wider than the waist');
  assert.ok(RAVEN_HEAD_KNOTS.every((k, i) => i === 0 || k[2]! > RAVEN_HEAD_KNOTS[i - 1]![2]!), 'the path runs forward');
  assert.ok(RAVEN_HEAD_KNOTS[RAVEN_HEAD_KNOTS.length - 1]![3]! <= 0.005, 'the point');
  const beak = RAVEN_HEAD_KNOTS.slice(RAVEN_BEAK_ROOT);
  assert.ok(beak.every((k, i) => i === 0 || (k[3]! < beak[i - 1]![3]! && k[4]! < beak[i - 1]![4]!)), 'the beak tapers monotonically');
  const { p, n } = ravenHeadSurface(0.36, 0.4);
  assert.ok(p[0] > 0 && Math.abs(Math.hypot(...n) - 1) < 1e-9);
});

test('raven-form pivot: on the upper chest, below the surface, and it follows the body centre', () => {
  const b = body();
  const p = ravenPivot(b);
  const top = torsoSurface(b, 0.72, Math.PI / 2).p;
  assert.ok(p[1] < top[1] + b.centre[1] && p[1] > b.centre[1], 'below the back line, above the centre');
  assert.ok(p[2] > 0.2 * b.half[2]);
  const up = ravenPivot(body({ centre: [0, b.centre[1] + 1, 0] }));
  assert.ok(Math.abs(up[1] - p[1] - 1) < 1e-9);
});

test('raven-form wings: three stepped tiers, each pointed at both ends; the sag only lowers the rear and leaves the shoulder alone', () => {
  for (const tier of [RAVEN_WING_COVERTS, RAVEN_WING_SECONDARIES, RAVEN_WING_PRIMARIES]) {
    assert.ok(tier[0]![2]! <= 6 && tier[tier.length - 1]![2]! <= 8, 'narrow at both ends');
    assert.ok(tier.every((r, i) => i === 0 || r[0]! < tier[i - 1]![0]!), 'runs from the shoulder to the rump');
  }
  assert.ok(RAVEN_WING_COVERTS[2]![1]! > RAVEN_WING_SECONDARIES[2]![1]! && RAVEN_WING_SECONDARIES[2]![1]! > RAVEN_WING_PRIMARIES[2]![1]!, 'coverts highest, primaries lowest');
  const fresh = ravenWing(body(), 1).primaries;
  const wilted = ravenWing(body({ sag: 1 }), 1).primaries;
  assert.equal(fresh.positions.length, wilted.positions.length);
  let lowered = 0;
  for (let i = 0; i < fresh.positions.length; i += 3) {
    const dy = wilted.positions[i + 1]! - fresh.positions[i + 1]!;
    assert.ok(dy < 0.01, 'never lifts');
    if (dy < -0.04) lowered++;
    if (fresh.positions[i + 2]! > 0.9) assert.ok(Math.abs(dy) < 1e-6 || dy < 0, 'the shoulder is not raised');
  }
  assert.ok(lowered > 0);
});

test('raven-form tail: five plates fan out from the rump; the lean rotates them with the body; sag lowers the end', () => {
  const plates = ravenTail(body());
  assert.equal(plates.length, 5);
  const xs = plates.map((m) => (meshBounds(m).min[0] + meshBounds(m).max[0]) / 2);
  assert.ok(xs.every((x, i) => i === 0 || x > xs[i - 1]!), 'ordered across');
  const a = meshBounds(ravenTail(body())[2]!);
  const b = meshBounds(ravenTail(body({ lean: 0.2 }))[2]!);
  assert.ok(b.max[1] - b.min[1] > a.max[1] - a.min[1], 'tilted tail is taller');
  assert.ok(meshBounds(ravenTail(body({ sag: 1 }))[2]!).min[1] < a.min[1] - 0.05);
});

test('raven-form toes: on the ground (lowest point near 0), four per foot, three forward and one back', () => {
  const l = ravenLeg(body(), 1);
  const b = meshBounds(l.foot);
  assert.ok(b.min[1] >= -1e-3 && b.min[1] < 0.004, `lowest point ${b.min[1]}`); // the ring facets leave the lowest vertex a hair above y = 0
  assert.equal(RAVEN_TOES.length, 4);
  assert.equal(RAVEN_TOES.filter((t) => Math.abs(t.yaw) < 1).length, 3);
  assert.ok(RAVEN_TOES.some((t) => Math.abs(Math.abs(t.yaw) - Math.PI) < 1e-9));
});
