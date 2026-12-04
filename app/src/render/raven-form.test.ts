import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RAVEN_BILL_KNOTS, RAVEN_HEAD_KNOTS, RAVEN_HOOD, RAVEN_PITCH, RAVEN_FLIGHT_FEATHERS, RAVEN_TOES, RAVEN_WING_COVERTS, RAVEN_WING_SECONDARIES, bodyRot, bodyUnrot, catmull,
  hoodBase, hoodEdge, hoodFollow, meshBounds, meshVolume, ravenFollowPose, ravenCentreY, ravenHead, ravenHeadStations, ravenHeadSurface, ravenHood, ravenLeg, ravenPivot, ravenTail, ravenTorsoUnit, ravenWing, torsoGap,
  torsoSurface, torsoUnit, type MeshData, type RavenBody,
} from './raven-form.ts';

const body = (over: Partial<RavenBody> = {}): RavenBody => {
  const b: RavenBody = { Hc: 3.77, half: [1.055, 0.838 * 0.85 * 1.5, 1.055 * 0.92], centre: [0, 0, 0], lean: 0, pitch: RAVEN_PITCH, sag: 0, ...over };
  return over.centre ? b : { ...b, centre: [0, ravenCentreY(b, 0.085 * b.Hc), 0] };
};
const all = (b: RavenBody): Record<string, MeshData> => {
  const h = ravenHead(b.Hc);
  const w = ravenWing(b, 1);
  const l = ravenLeg(b, -1);
  const out: Record<string, MeshData> = {
    torso: ravenTorsoUnit(), hood: ravenHood(b), hoodWilted: ravenHood(b, 0.14), upper: h.upper, lower: h.lower, covert: w.coverts, secondary: w.secondaries, primary: w.primaries,
    leg: l.leg, thigh: l.thigh, foot: l.foot,
  };
  ravenTail(b).forEach((m, i) => { out[`plate${i}`] = m; });
  return out;
};

test('raven-form: every mesh is closed and faces outward (positive volume), with unit normals, finite positions and valid indices', () => {
  for (const b of [body(), body({ lean: 0.2, sag: 1 }), body({ Hc: 3, half: [0.8, 1.1, 0.74] })]) {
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

test('raven-form torso: an upright unit egg, full in the lower middle, round at both ends, the breast fuller than the back', () => {
  const m = ravenTorsoUnit();
  const bb = meshBounds(m);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(bb.max[k]! - 1) < 0.03 && Math.abs(bb.min[k]! + 1) < 0.03, `axis ${k}`);
  const w = (s: number): number => torsoUnit(s, 0)[0];
  assert.ok(w(0.5) > w(0.15) && w(0.5) > w(0.85), 'fullest in the middle');
  assert.ok(w(0.03) > 0.2 && w(0.97) > 0.2, 'round, not pointed, at both ends');
  assert.ok(torsoUnit(0.5, 0)[2] < -0.03, 'the long axis sits behind the depth centre: the breast bulges more than the back');
  assert.ok(RAVEN_PITCH > 0 && RAVEN_PITCH <= (20 * Math.PI) / 180, 'the body axis is within 20 degrees of vertical');
});

test('raven-form: body rotation round-trips, the surface and the gap measure agree, and the centre rests the lowest point at the given height', () => {
  const b = body({ lean: 0.15 });
  const v: [number, number, number] = [0.3, -0.7, 0.2];
  const r = bodyUnrot(b, bodyRot(b, v));
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(r[k]! - v[k]!) < 1e-12);
  for (const [s, phi] of [[0.5, 1.0], [0.7, 0.4], [0.3, 2.2], [0.6, 4.5]] as const) {
    const { p, n } = torsoSurface(b, s, phi);
    const toW = (q: [number, number, number]): [number, number, number] => { const w = bodyRot(b, q); return [w[0] + b.centre[0], w[1] + b.centre[1], w[2] + b.centre[2]]; };
    assert.ok(Math.abs(torsoGap(b, toW(p))) < 0.02, 'on the surface');
    assert.ok(Math.abs(torsoGap(b, toW([p[0] + n[0] * 0.1, p[1] + n[1] * 0.1, p[2] + n[2] * 0.1])) - 0.1) < 0.03, 'outside reads positive');
    assert.ok(torsoGap(b, toW([p[0] - n[0] * 0.1, p[1] - n[1] * 0.1, p[2] - n[2] * 0.1])) < -0.06, 'inside reads negative');
  }
  const lowest = Math.min(...Array.from({ length: 61 }, (_, i) => i / 60).flatMap((s) => Array.from({ length: 72 }, (_, j) => bodyRot(b, torsoSurface(b, s, (2 * Math.PI * j) / 72).p)[1] + b.centre[1])));
  assert.ok(Math.abs(lowest - 0.085 * b.Hc) < 0.01);
});

test('raven-form head: a short thick neck, a full round head, a closed crown; the bill is broad at the base and hooked down at the point', () => {
  const st = ravenHeadStations();
  const widest = Math.max(...st.map((s) => s.ra));
  const neck = Math.min(...st.slice(3, 14).map((s) => s.ra));
  assert.ok(neck > 0.6 * widest, 'not a stalk');
  assert.ok(RAVEN_HEAD_KNOTS[RAVEN_HEAD_KNOTS.length - 1]![3]! < 0.04, 'the crown closes');
  assert.ok(RAVEN_HEAD_KNOTS.every((k, i) => i === 0 || k[1]! > RAVEN_HEAD_KNOTS[i - 1]![1]!), 'the head path runs up');
  const bill = RAVEN_BILL_KNOTS;
  assert.ok(bill.every((k, i) => i === 0 || (k[3]! < bill[i - 1]![3]! && k[2]! > bill[i - 1]![2]!)), 'the bill runs forward and tapers');
  assert.ok(bill[0]![1]! - bill[bill.length - 1]![1]! > 0.02, 'the point turns down a little (a shallow hook)');
  assert.ok(bill[bill.length - 1]![3]! <= 0.005, 'a point');
  const { p, n } = ravenHeadSurface(0.22, 0.6);
  assert.ok(p[0] > 0 && n[0] > 0 && Math.abs(Math.hypot(...n) - 1) < 1e-9, '+x side, unit normal');
});

test('raven-form pivot: on the shoulders, inside the top of the torso, and it follows the body centre', () => {
  const b = body();
  const p = ravenPivot(b);
  const top = Math.max(...Array.from({ length: 72 }, (_, j) => bodyRot(b, torsoSurface(b, 0.99, (2 * Math.PI * j) / 72).p)[1] + b.centre[1]));
  assert.ok(p[1] < top && p[1] > top - 0.3 * b.half[1], 'just below the top of the torso');
  const up = ravenPivot(body({ centre: [0, b.centre[1] + 1, 0] }));
  assert.ok(Math.abs(up[1] - p[1] - 1) < 1e-9);
});

test('raven-form hood and wings: the hood edge is lowest on the back and highest at the breast, tips only on the breast; one folded wing and four flight feathers on the flank', () => {
  assert.ok(hoodBase(Math.PI / 2) > hoodBase(0) && hoodBase(0) > hoodBase((3 * Math.PI) / 2));
  for (const phi of [0, Math.PI, (3 * Math.PI) / 2]) assert.equal(hoodEdge(phi), hoodBase(phi), 'no tips on the flanks and the back');
  assert.ok(hoodEdge(Math.PI / 2) <= hoodBase(Math.PI / 2));
  assert.ok(RAVEN_HOOD.blendFrom < RAVEN_HOOD.sEnd && RAVEN_HOOD.sEnd < 0.97, 'the torso rings stop clear of the pole');
  const tiers = [RAVEN_WING_COVERTS, RAVEN_WING_SECONDARIES, ...RAVEN_FLIGHT_FEATHERS];
  for (const tier of tiers) {
    assert.ok(tier.every((r, i) => i === 0 || r[0]! < tier[i - 1]![0]!), 'runs down from below the shoulder');
    assert.ok(tier.every((r) => r[1]! < 0 && r[1]! > -80), 'on the flank, toward the back');
    assert.ok(tier.every((r, i) => i === 0 || r[1]! <= tier[i - 1]![1]!), 'and never forward again: a diagonal sweep');
  }
  assert.ok(tiers.every((t) => t[0]![0]! < 0.85), 'attached below the shoulder line');
  assert.equal(RAVEN_FLIGHT_FEATHERS.length, 4, 'four flight feathers');
});

test('raven-form tail: five plates fan out from the lower back; the lean rotates them with the body; wilted, the tail hangs lower', () => {
  const plates = ravenTail(body());
  assert.equal(plates.length, 5);
  const xs = plates.map((m) => (meshBounds(m).min[0] + meshBounds(m).max[0]) / 2);
  assert.ok(xs.every((x, i) => i === 0 || x > xs[i - 1]!), 'ordered across');
  const a = meshBounds(ravenTail(body())[2]!);
  const b = meshBounds(ravenTail(body({ sag: 1 }))[2]!);
  assert.ok(b.min[1] < a.min[1], 'lower when wilted');
  const c = meshBounds(ravenTail(body({ lean: 0.2 }))[2]!);
  assert.ok(Math.abs((c.min[0] + c.max[0]) / 2 - (a.min[0] + a.max[0]) / 2) > 0.01, 'leans with the body');
});

test('raven-form toes: on the ground (lowest point near 0), four per foot, three forward and one back', () => {
  const l = ravenLeg(body(), 1);
  const b = meshBounds(l.foot);
  assert.ok(b.min[1] >= -1e-3 && b.min[1] < 0.006, `lowest point ${b.min[1]}`); // the ring facets leave the lowest vertex a hair above y = 0
  assert.equal(RAVEN_TOES.length, 4);
  assert.equal(RAVEN_TOES.filter((t) => Math.abs(t.yaw) < 1).length, 3);
  assert.ok(RAVEN_TOES.some((t) => Math.abs(Math.abs(t.yaw) - Math.PI) < 1e-9));
});

// ---- R6: the hood follows the tap head lift by a per-vertex weight (head side with the head, shoulder side with the body) ----
test('raven-form R6 follow weights: one per vertex, 0 on the torso rings, 1 on the head, smooth and monotone in between', () => {
  const b = body();
  const m = ravenHood(b);
  const R = RAVEN_HOOD;
  assert.ok(m.follow !== undefined && m.follow.length === m.positions.length / 3);
  const ringW = (k: number): number => m.follow![k * R.radial]!;
  for (let k = 0; k <= R.rings[0]; k++) assert.equal(ringW(k), 0, `torso ring ${k} stays with the body`);
  const last = (m.positions.length / 3 - 2) / R.radial - 1;
  for (let k = R.rings[0] + R.rings[1] + 1; k <= last; k++) assert.equal(ringW(k), 1, `head ring ${k} moves with the head`);
  let prev = 0;
  for (let k = R.rings[0]; k <= R.rings[0] + R.rings[1]; k++) {
    const w = ringW(k);
    assert.ok(w >= prev - 1e-12 && w - prev < 0.25, `monotone and gradual at ring ${k}`);
    for (let j = 1; j < R.radial; j++) assert.equal(m.follow![k * R.radial + j], w, 'the same weight all round a ring');
    prev = w;
  }
  assert.equal(ringW(R.rings[0] + R.rings[1]), 1);
  assert.deepEqual(m.follow!.slice(-2), [0, 1], 'cap apexes: inside the torso, and the crown');
  assert.deepEqual(ravenHood(b).follow, m.follow, 'deterministic');
  assert.ok(hoodFollow(0) === 0 && hoodFollow(1) === 1);
});

test('raven-form R6 follow pose: exact rest at lift 0; head side turns with the head, shoulder side undoes it; normals stay unit', () => {
  const b = body();
  const m = ravenHood(b);
  const n = m.positions.length;
  const out = new Array<number>(n), outN = new Array<number>(n);
  ravenFollowPose(m.positions, m.normals, m.follow!, 0, out, outN);
  assert.deepEqual(out, m.positions);
  assert.deepEqual(outN, m.normals);
  const lift = (6 * Math.PI) / 180;
  ravenFollowPose(m.positions, m.normals, m.follow!, lift, out, outN);
  for (let i = 0; i < n / 3; i++) {
    const w = m.follow![i]!;
    const q = 3 * i;
    if (w === 1) for (let k = 0; k < 3; k++) assert.equal(out[q + k], m.positions[q + k]);
    // the vertex turns by lift x (1 - w) about x: x and the distance from the x axis are kept
    assert.ok(Math.abs(out[q]! - m.positions[q]!) < 1e-12);
    assert.ok(Math.abs(Math.hypot(out[q + 1]!, out[q + 2]!) - Math.hypot(m.positions[q + 1]!, m.positions[q + 2]!)) < 1e-9);
    const a0 = Math.atan2(m.positions[q + 2]!, m.positions[q + 1]!);
    const a1 = Math.atan2(out[q + 2]!, out[q + 1]!);
    if (Math.hypot(m.positions[q + 1]!, m.positions[q + 2]!) > 1e-6) assert.ok(Math.abs(((a1 - a0 - lift * (1 - w) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) < 1e-9);
    assert.ok(Math.abs(Math.hypot(outN[q]!, outN[q + 1]!, outN[q + 2]!) - 1) < 2e-3);
  }
});
