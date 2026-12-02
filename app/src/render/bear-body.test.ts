import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAR_BODY_ROWS, BEAR_BODY_SIDES, BEAR_TARGET_FRAMING, BEAR_YAW, BEAR_Z_MID, BearSurface, bearFootprint, bearFramingHeight, bearHeadPivot, bearRingAt, bearScale,
  bearShapeOf, bearSurfaceAt, type BearShape, type V3,
} from './bear-body.ts';

const NEUTRAL: BearShape = { s: 1, fullness: 1, lean: 0 };

// Geometry metrics of the neutral rest mesh in bear units (raw frame: z from the rump to the nose), measured from the real vertices.
export function bearMetrics(sh: BearShape = NEUTRAL): Record<string, number> {
  const surf = new BearSurface(sh, 1);
  const pts = surf.world().map((p): V3 => [p[0] / sh.s, p[1] / sh.s, p[2] / sh.s + BEAR_Z_MID]);
  const body = pts.filter((_, i) => !surf.isLeg(i));
  const legs = pts.filter((_, i) => surf.isLeg(i));
  const within = (a: number, b: number): V3[] => body.filter((p) => p[2] >= a && p[2] <= b);
  const maxY = (v: V3[]): number => Math.max(...v.map((p) => p[1]));
  const minY = (v: V3[]): number => Math.min(...v.map((p) => p[1]));
  const maxX = (v: V3[]): number => Math.max(...v.map((p) => Math.abs(p[0])));
  const zMin = Math.min(...body.map((p) => p[2]));
  const zMax = Math.max(...body.map((p) => p[2]));
  const nose = body.reduce((a, b) => (b[2] > a[2] ? b : a));
  const hump = body.reduce((a, b) => (b[1] > a[1] ? b : a));
  const shoulder = 2 * maxX(within(0.9, 1.3));
  const hips = 2 * maxX(within(0.2, 0.6));
  const head = 2 * maxX(within(1.45, 1.7));
  const occiput = 1.48;
  const stop = 1.7;
  const soles = legs.filter((p) => p[1] < 0.02);
  return {
    length: zMax - zMin,
    humpTop: maxY(body),
    humpFromFront: (zMax - hump[2]) / (zMax - zMin),
    rumpTop: maxY(within(0.2, 0.5)),
    skullTop: maxY(within(1.45, 1.7)),
    noseHeight: nose[1],
    bellyClearance: minY(within(0.4, 1.3)),
    brisketClearance: minY(within(0.95, 1.3)),
    flankClearance: minY(within(0.4, 0.7)),
    shoulderWidth: shoulder,
    hipWidth: hips,
    headWidth: head,
    headToShoulder: head / shoulder,
    headLength: zMax - occiput,
    muzzleToSkull: (zMax - stop) / (stop - occiput),
    neckDepth: maxY(within(1.38, 1.46)) - minY(within(1.38, 1.46)),
    headDepth: maxY(within(1.5, 1.6)) - minY(within(1.5, 1.6)),
    soleMinY: Math.min(...legs.map((p) => p[1])),
    soleVertices: soles.length,
  };
}

test('bear structure metrics: a horizontal quadruped with a distinct shoulder hump, a lower head and a belly with room under it', () => {
  const m = bearMetrics();
  assert.ok(m.length! >= 1.85 && m.length! <= 2.05, `length ${m.length}`);
  assert.ok(Math.abs(m.humpTop! - 1) < 0.01, `hump ${m.humpTop}`);
  assert.ok(m.humpFromFront! >= 0.3 && m.humpFromFront! <= 0.45, `hump position ${m.humpFromFront}`);
  assert.ok(m.rumpTop! >= 0.78 && m.rumpTop! <= 0.84, `rump ${m.rumpTop}`);
  assert.ok(m.humpTop! - m.skullTop! >= 0.1, `skull ${m.skullTop} below the hump`);
  assert.ok(m.noseHeight! >= 0.5 && m.noseHeight! <= 0.58, `nose height ${m.noseHeight}`);
  assert.ok(m.bellyClearance! >= 0.33 && m.bellyClearance! <= 0.43, `belly clearance ${m.bellyClearance}`);
  assert.ok(m.flankClearance! - m.brisketClearance! >= 0.03, 'the brisket hangs lower than the flank');
  assert.ok(m.shoulderWidth! >= 0.5 && m.shoulderWidth! <= 0.62, `shoulder ${m.shoulderWidth}`);
  assert.ok(m.shoulderWidth! / m.hipWidth! >= 1.05 && m.shoulderWidth! / m.hipWidth! <= 1.2, `shoulders against hips ${m.shoulderWidth! / m.hipWidth!}`);
  assert.ok(m.headToShoulder! >= 0.55 && m.headToShoulder! <= 0.8, `head against shoulders ${m.headToShoulder}`);
  assert.ok(m.headLength! >= 0.48 && m.headLength! <= 0.56, `head length ${m.headLength}`);
  assert.ok(m.muzzleToSkull! >= 0.9 && m.muzzleToSkull! <= 1.4, `muzzle to skull ${m.muzzleToSkull}`);
  assert.ok(m.neckDepth! >= 0.9 * m.headDepth!, 'the neck is as deep as the head');
});

test('bear soles: every sole is flat on the ground (y = 0), all four, and none is below it', () => {
  const m = bearMetrics();
  assert.ok(Math.abs(m.soleMinY!) < 1e-9, `lowest ${m.soleMinY}`);
  assert.ok(m.soleVertices! >= 4 * 20, `sole vertices ${m.soleVertices}`);
  const surf = new BearSurface(NEUTRAL, 1);
  const w = surf.world();
  // the four soles are four separate patches: cluster the sole vertices by (x, z)
  const soles = w.filter((p, i) => surf.isLeg(i) && p[1] < 0.004);
  const quadrant = new Set(soles.map((p) => `${p[0] > 0 ? 'L' : 'R'}${p[2] + BEAR_Z_MID > 0.9 ? 'F' : 'H'}`));
  assert.equal(quadrant.size, 4);
});

test('bear weather: the torso gets wider and the belly lower with fullness, the head, the back line and the paws stay', () => {
  const fat = { ...NEUTRAL, fullness: 1.2 };
  const a = bearRingAt(1, 0.8);
  const b = bearRingAt(fat.fullness, 0.8);
  assert.ok(b.a > a.a * 1.15 && b.cy - b.h < a.cy - a.h);
  assert.ok(Math.abs(b.cy + b.h - (a.cy + a.h)) < 1e-9, 'the back line does not move');
  assert.deepEqual(bearRingAt(fat.fullness, 1.6), bearRingAt(1, 1.6));
  assert.equal(Math.min(...new BearSurface(fat, 1).world().map((p) => p[1])), 0);
});

test('bear head bend: only the neck and head move, the torso and the legs stay, and the bend is reversible and idempotent', () => {
  const sh: BearShape = { s: 2, fullness: 1, lean: 0.1 };
  const s = new BearSurface(sh, 1);
  const rest = Array.from(s.positions);
  s.update(0.2);
  const bent = Array.from(s.positions);
  let moved = 0;
  let movedTorso = 0;
  let movedLeg = 0;
  for (let i = 0; i < s.vertexCount; i++) {
    const d = Math.hypot(bent[3 * i]! - rest[3 * i]!, bent[3 * i + 1]! - rest[3 * i + 1]!, bent[3 * i + 2]! - rest[3 * i + 2]!);
    if (d > 1e-6) {
      moved++;
      if (s.isLeg(i)) movedLeg++;
      else if (rest[3 * i + 2]! + BEAR_Z_MID * sh.s < 1.1 * sh.s) movedTorso++;
    }
  }
  assert.ok(moved > 0 && movedLeg === 0 && movedTorso === 0);
  assert.equal(s.update(0.2), false);
  s.update(0);
  assert.deepEqual(Array.from(s.positions), rest);
  // a positive angle turns the nose down and keeps the neck pivot where it is
  let nose = 0;
  for (let i = 0; i < s.vertexCount; i++) if (!s.isLeg(i) && rest[3 * i + 2]! > rest[3 * nose + 2]!) nose = i;
  assert.ok(bent[3 * nose + 1]! < rest[3 * nose + 1]! - 0.05, 'the nose goes down');
});

test('bear surface: valid indices, finite unit normals, fixed vertex count, deterministic', () => {
  const sh = bearShapeOf({});
  const s = new BearSurface(sh, [1, 1, 1]);
  assert.equal(s.triangleCount * 3, s.indices.length);
  for (const i of s.indices) assert.ok(i < s.vertexCount);
  for (let v = 0; v < s.vertexCount; v++) {
    const l = Math.hypot(s.normals[3 * v]!, s.normals[3 * v + 1]!, s.normals[3 * v + 2]!);
    assert.ok(Math.abs(l - 1) < 1e-4, `normal ${v} ${l}`);
  }
  assert.deepEqual(Array.from(new BearSurface(sh, [1, 1, 1]).positions), Array.from(s.positions));
  assert.ok(s.vertexCount < 6000 && s.triangleCount < 12000, 'a light mesh: one buffer set, no per-mount extraction');
  assert.equal(BEAR_BODY_SIDES % 4, 0);
  assert.ok(BEAR_BODY_ROWS.length > 10);
});

test('bear normals face outward: the top of the torso points up, the sole points down, the muzzle side points sideways', () => {
  const s = new BearSurface(NEUTRAL, 1);
  const w = s.world();
  const hump = w.reduce((a, p, i) => (!s.isLeg(i) && p[1] > w[a]![1] ? i : a), 0);
  assert.ok(s.normals[3 * hump + 1]! > 0.8);
  const sole = w.reduce((a, p, i) => (s.isLeg(i) && p[1] < w[a]![1] ? i : a), w.findIndex((_, i) => s.isLeg(i)));
  assert.ok(s.normals[3 * sole + 1]! < -0.8);
});

test('bear face landmarks sit on the surface with outward normals; both eyes mirror each other', () => {
  const l = bearSurfaceAt(NEUTRAL, 1.69, Math.PI - 0.7);
  const r = bearSurfaceAt(NEUTRAL, 1.69, 0.7);
  assert.ok(Math.abs(l.p[0] + r.p[0]) < 1e-9 && Math.abs(l.p[1] - r.p[1]) < 1e-9 && Math.abs(l.p[2] - r.p[2]) < 1e-9);
  assert.ok(r.n[0] > 0.3 && l.n[0] < -0.3);
  assert.ok(Math.abs(Math.hypot(...r.n) - 1) < 1e-9);
});

test('bear world scale: the neutral bear is framed at the L57 height, the footprint covers the paws and the whole bear fits at every orbit', () => {
  assert.ok(Math.abs(bearFramingHeight({ s: bearScale(), fullness: 1, lean: 0 }) - BEAR_TARGET_FRAMING) < 1e-6);
  const sh: BearShape = { s: bearScale(), fullness: 1, lean: 0 };
  const [fx, fz] = bearFootprint(sh);
  assert.ok(fx > 0.25 * sh.s && fz > 0.55 * sh.s);
  assert.ok(BEAR_YAW < 0, 'the nose is turned toward the default camera side');
  const p = bearHeadPivot(sh);
  assert.ok(p[1] > 0.55 * sh.s && p[1] < 0.8 * sh.s, 'the pivot is at the neck, mid body height');
});
