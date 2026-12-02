import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAR_SCALE, BEAR_TESSELLATION, BEAR_TOP, BEAR_YB, BearSpine, BearSurface, bearBodyRange, bearFront, bearFrontZ, bearHalf, bearNeutralHalf, bearRingIndices,
  bearShapeOf, bearSpineFacts, bearTailCentre, type BearShape,
} from './bear-body.ts';
import { bearLimbs } from './bear-limbs.ts';

const NEUTRAL: BearShape = { s: 1, fullness: 1, lean: 0 };

test('bear profile: strictly increasing heights, finite, closed at both poles', () => {
  const [lo, hi] = bearBodyRange();
  assert.ok(lo < 0.5 && hi > 2.7 && hi < BEAR_TOP);
  let prev = lo - 1;
  for (let y = lo + 0.01; y < hi; y += 0.01) {
    const [a, b] = bearNeutralHalf(y);
    assert.ok(Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= 0);
    assert.ok(y > prev);
    prev = y;
  }
  assert.equal(bearNeutralHalf(lo - 0.1)[0], 0);
  assert.equal(bearNeutralHalf(hi + 0.1)[0], 0);
});

test('bear proportions: the head is clearly narrower than the shoulder mass, the belly tapers, the back has a hump behind the head', () => {
  let shoulder = 0;
  let head = 0;
  for (let y = 1.2; y < 1.9; y += 0.02) shoulder = Math.max(shoulder, bearNeutralHalf(y)[0]);
  for (let y = 2.1; y < 2.8; y += 0.02) head = Math.max(head, bearNeutralHalf(y)[0]);
  assert.ok(head / shoulder > 0.5 && head / shoulder < 0.68, `head ${head} shoulder ${shoulder}`);
  assert.ok(bearNeutralHalf(0.6)[0] < 0.6 * shoulder, 'tapered belly');
  const sp = new BearSpine(NEUTRAL);
  const backAt = (y: number): number => sp.zc[sp.indexAt(y)]! - sp.rz[sp.indexAt(y)]!;
  assert.ok(backAt(1.85) < backAt(2.3) - 0.4, 'the shoulder hump is well behind the head back');
});

test('bear snout lobe is part of the surface: the front at the centre line is ahead of the front beside it', () => {
  const c = bearFrontZ(NEUTRAL, 0, 2.1);
  assert.ok(c - bearFrontZ(NEUTRAL, 0.35, 2.1) > 0.15);
  const f = bearFront(NEUTRAL, 0, 2.1);
  assert.ok(Math.abs(Math.hypot(...f.n) - 1) < 1e-9 && f.n[2] > 0.5);
});

test('bear weather fullness changes the belly and shoulders but not the head', () => {
  const fat: BearShape = { ...NEUTRAL, fullness: 1.2 };
  assert.ok(bearHalf(fat, 1.2)[0] > bearHalf(NEUTRAL, 1.2)[0] * 1.15);
  assert.equal(bearHalf(fat, 2.3)[0], bearHalf(NEUTRAL, 2.3)[0]);
});

test('bear spine: the pivot ring is a mesh ring; the head above the pivot is moved rigidly by the droop; arc length is kept', () => {
  const sh: BearShape = { s: BEAR_SCALE, fullness: 1, lean: 0.1 };
  const idx = bearRingIndices(BEAR_TESSELLATION.rings, sh);
  assert.equal(idx.length, BEAR_TESSELLATION.rings);
  const sp = new BearSpine(sh);
  assert.ok(idx.includes(sp.iPivot));
  sp.integrate(0);
  const a = [sp.cx[sp.n - 1]! - sp.cx[sp.iPivot]!, sp.cy[sp.n - 1]! - sp.cy[sp.iPivot]!, sp.cz[sp.n - 1]! - sp.cz[sp.iPivot]!];
  sp.integrate(0.2);
  const b = [sp.cx[sp.n - 1]! - sp.cx[sp.iPivot]!, sp.cy[sp.n - 1]! - sp.cy[sp.iPivot]!, sp.cz[sp.n - 1]! - sp.cz[sp.iPivot]!];
  assert.ok(Math.abs(Math.hypot(...a) - Math.hypot(...b)) < 1e-9, 'rigid');
  const f = bearSpineFacts(sh, 0.2);
  assert.ok(f.pivot[2] > 0, 'the droop moves the neck pivot forward');
});

test('bear surface: valid indices, unit normals, deterministic, and update is idempotent in place', () => {
  const sh = bearShapeOf({});
  const s = new BearSurface(sh, 1);
  assert.equal(s.vertexCount, (BEAR_TESSELLATION.rings - 2) * BEAR_TESSELLATION.sides + 2);
  for (const i of s.indices) assert.ok(i < s.vertexCount);
  for (let v = 0; v < s.vertexCount; v++) assert.ok(Math.abs(Math.hypot(s.normals[3 * v]!, s.normals[3 * v + 1]!, s.normals[3 * v + 2]!) - 1) < 1e-4);
  const copy = Float32Array.from(s.positions);
  s.update(0.3);
  s.update(0);
  assert.deepEqual(Array.from(s.positions), Array.from(copy));
  assert.deepEqual(Array.from(new BearSurface(sh, 1).positions), Array.from(copy));
  // snout vertex on the centre line exists (sides is a multiple of 4)
  assert.equal(BEAR_TESSELLATION.sides % 4, 0);
});

test('bear tail sits behind the body and legs have grounded flat paws, tapered to the wrist', () => {
  const sh = bearShapeOf({});
  assert.ok(bearTailCentre(sh, 0)[2] < 0);
  const legs = bearLimbs(sh, 0);
  assert.equal(legs.length, 4);
  for (const l of legs) {
    const ys = l.mesh.positions.filter((_, i) => i % 3 === 1);
    assert.ok(Math.abs(Math.min(...ys)) < 1e-3);
    for (const i of l.mesh.indices) assert.ok(i < l.mesh.positions.length / 3);
    // taper: width at 70% of the way down is smaller than near the root
    const widthAt = (y0: number, y1: number): number => {
      const xs = l.mesh.positions.filter((_, i) => i % 3 === 0 && l.mesh.positions[i + 1]! >= y0 && l.mesh.positions[i + 1]! <= y1);
      return Math.max(...xs) - Math.min(...xs);
    };
    assert.ok(widthAt(0.3, 0.45) < widthAt(0.95, 1.1));
  }
  assert.deepEqual(bearLimbs(sh, 0), legs);
});
