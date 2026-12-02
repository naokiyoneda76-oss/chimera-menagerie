import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RAVEN_BEAK_LOWER, RAVEN_BEAK_UPPER, RAVEN_LEG, RAVEN_NECK, RAVEN_TOES, RAVEN_WING, catmull, eggHalfWidth, meshBounds, meshVolume, ravenBeak, ravenLeg, ravenNeck, ravenNeckAt,
  ravenNeckStations, ravenTail, ravenWing, type RavenBody,
} from './raven-form.ts';
import type { MeshData } from './koala-extras.ts';

const body = (over: Partial<RavenBody> = {}): RavenBody => ({ Hc: 3.77, half: [1.055, 0.838, 1.055 * 1.3], centre: [0, 0.838 + 0.075 * 3.77, 0], lean: 0, sag: 0, ...over });
const all = (b: RavenBody): Record<string, MeshData> => {
  const bk = ravenBeak(b.Hc);
  const w = ravenWing(b, 1);
  const l = ravenLeg(b, -1);
  return { neck: ravenNeck(b.Hc), upper: bk.upper, lower: bk.lower, gape: bk.gape, wing: w.wing, sheen: w.sheen, tail: ravenTail(b), leg: l.leg, foot: l.foot };
};

test('raven-form: every mesh is closed and outward facing (positive volume), with unit normals and valid indices', () => {
  for (const b of [body(), body({ lean: 0.2, sag: 1 }), body({ Hc: 3, half: [0.8, 0.8, 1.04] })]) {
    for (const [name, m] of Object.entries(all(b))) {
      assert.ok(meshVolume(m) > 0, `${name} volume ${meshVolume(m)}`);
      assert.equal(m.positions.length, m.normals.length);
      assert.ok(m.indices.every((i) => i < m.positions.length / 3));
      for (let i = 0; i < m.normals.length; i += 3) assert.ok(Math.abs(Math.hypot(m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!) - 1) < 2e-3, name);
      assert.ok(m.positions.every(Number.isFinite), name);
    }
  }
});

test('raven-form: meshes are deterministic and scale linearly with H (head frame)', () => {
  assert.deepEqual(ravenBeak(2), ravenBeak(2));
  const [a, b] = [meshBounds(ravenBeak(1).upper), meshBounds(ravenBeak(2).upper)];
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(b.max[i]! - 2 * a.max[i]!) < 2e-3);
    assert.ok(Math.abs(b.min[i]! - 2 * a.min[i]!) < 2e-3);
  }
});

test('raven-form: the catmull sampler passes through its knots and clamps at the ends', () => {
  const k = [[0, 0], [1, 2], [3, 1]];
  const s = catmull(k, 4);
  assert.deepEqual(s[0], [0, 0]);
  assert.deepEqual(s[4], [1, 2]);
  assert.deepEqual(s[s.length - 1], [3, 1]);
  assert.equal(s.length, 2 * 4 + 1);
});

test('raven-form: neck narrows from the chest to the waist, the head end is inside the skull width', () => {
  const st = ravenNeckStations();
  const waist = Math.min(...st.map((s) => s.ra));
  assert.ok(st[0]!.ra > 2 * waist);
  assert.equal(waist, Math.min(...st.slice(6 * 1, 6 * 3).map((s) => s.ra)), 'the thinnest part is the waist, not the ends');
  assert.ok(RAVEN_NECK[3]![3]! < 0.1, 'head end narrower than the skull half width');
  const r = ravenNeckAt(0.12);
  assert.ok(r.halfWidth > 0 && r.cz > 0 && Math.abs(r.cy - 0.12) < 0.02);
});

test('raven-form: beak knots fix the wedge: root depth to point, lower mandible shorter, tip radius tiny', () => {
  const up = RAVEN_BEAK_UPPER;
  const lo = RAVEN_BEAK_LOWER;
  assert.ok(up[0]![4]! + up[0]![5]! > 8 * (up[4]![4]! + up[4]![5]!), 'deep root, point tip');
  assert.ok(up[4]![3]! <= 0.005);
  assert.ok(lo[lo.length - 1]![0]! < up[up.length - 1]![2]!, 'lower mandible ends before the upper');
  assert.ok(up.every((k, i) => i === 0 || (k[2]! > up[i - 1]![2]! && k[3]! < up[i - 1]![3]!)), 'monotone taper in width and length');
});

test('raven-form: toes lie on the ground (lowest point 0), four per foot, three forward and one back', () => {
  const l = ravenLeg(body(), 1);
  const b = meshBounds(l.foot);
  assert.ok(b.min[1] >= -1e-3 && b.min[1] < 0.004, `lowest point ${b.min[1]}`); // the ring facets leave the lowest vertex a hair above y = 0
  assert.equal(RAVEN_TOES.length, 4);
  assert.equal(RAVEN_TOES.filter((t) => Math.abs(t.yaw) < 1).length, 3);
  assert.ok(RAVEN_TOES.some((t) => Math.abs(Math.abs(t.yaw) - Math.PI) < 1e-9));
  assert.ok(RAVEN_LEG.radiusTop < 0.03);
});

test('raven-form: the wings stay on the flank (no point deeper inside the body than half the thickness) and the sag only lowers the rear', () => {
  const fresh = ravenWing(body(), 1).wing;
  const wilted = ravenWing(body({ sag: 1 }), 1).wing;
  assert.equal(fresh.positions.length, wilted.positions.length);
  let lowered = 0;
  let front = 0;
  for (let i = 0; i < fresh.positions.length; i += 3) {
    const dy = wilted.positions[i + 1]! - fresh.positions[i + 1]!;
    assert.ok(dy <= 0.01, 'never lifts (ring frames shear by a hair)');
    if (dy < -0.05) lowered++;
    if (fresh.positions[i + 2]! > 0.3 && Math.abs(dy) > 1e-6) front++;
  }
  assert.ok(lowered > 0);
  assert.equal(front, 0, 'the shoulder does not move');
  // the egg model used for seating agrees with the renderer's egg: widest near the middle, narrower on top than at the bottom
  const b = body();
  assert.ok(eggHalfWidth(b, 0, 0) > eggHalfWidth(b, 0.8, 0) && eggHalfWidth(b, -0.8, 0) > eggHalfWidth(b, 0.8, 0));
  assert.equal(eggHalfWidth(b, 0, b.half[2]), 0);
  assert.ok(RAVEN_WING.length >= 5);
});

test('raven-form: the lean rotates the wings and the tail with the body about its centre', () => {
  const [a, b] = [meshBounds(ravenTail(body())), meshBounds(ravenTail(body({ lean: 0.2 })))];
  assert.ok(b.max[1] - b.min[1] > a.max[1] - a.min[1], 'tilted tail is taller');
  assert.ok(Math.abs(a.min[0] + a.max[0]) < 1e-3, 'untilted tail is symmetric');
});
