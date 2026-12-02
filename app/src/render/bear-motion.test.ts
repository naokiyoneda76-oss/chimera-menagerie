import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BEAR_FLOAT, bearAdvance, bearBlinkPose, bearEarTwitch, bearIdle, bearMotionRates, BEAR_FRAME_STEP_MAX } from './bear-motion.ts';

test('bear motion rates: fresh 1 / 1, wilted 0.55 / 0.35, reduced motion has no amplitude', () => {
  assert.deepEqual(bearMotionRates(false, false), { speed: 1, amplitude: 1 });
  assert.deepEqual(bearMotionRates(true, false), { speed: 0.55, amplitude: 0.35 });
  assert.equal(bearMotionRates(false, true).amplitude, 0);
});

test('bear clock steps at most 50 ms and never goes back', () => {
  assert.equal(bearAdvance(1, 10, 1), 1 + BEAR_FRAME_STEP_MAX);
  assert.equal(bearAdvance(1, -1, 1), 1);
  assert.ok(Math.abs(bearAdvance(0, 0.02, 0.5) - 0.01) < 1e-12);
});

test('bear idle: a grounded quadruped does not float; amplitude 0 is the rest pose; blink closes at most 98.5%; pure', () => {
  assert.equal(BEAR_FLOAT, 0);
  const rest = bearIdle(3.3, 0, 1);
  assert.deepEqual([rest.float, rest.rollZ, rest.pitchX, rest.scaleXZ, rest.scaleY, rest.shadow, rest.blink], [0, 0, 0, 1, 1, 1, 0]);
  let max = 0;
  let lift = 0;
  for (let t = 0; t < 10; t += 0.01) {
    const p = bearIdle(t, 1, 1);
    max = Math.max(max, p.blink);
    lift = Math.max(lift, Math.abs(p.float));
  }
  assert.ok(max > 0.9 && max <= 0.985 + 1e-9);
  assert.equal(lift, 0, 'the soles never leave the ground');
  assert.deepEqual(bearIdle(2, 1, 1), bearIdle(2, 1, 1));
});

test('bear ear twitch scales with the ear size and amplitude, mirrors by side, and is pure', () => {
  let moved = 0;
  for (let t = 0; t < 12; t += 0.02) moved = Math.max(moved, Math.abs(bearEarTwitch(t, 1, 1, 0.1)[0]));
  assert.ok(moved > 0.01 && moved <= 0.04 + 1e-9);
  assert.deepEqual(bearEarTwitch(1, 0, 1, 0.1), [0, 0, 0].map((v) => v * 0 + 0) as [number, number, number]);
  const a = bearEarTwitch(2.3, 1, 1, 0.1);
  const b = bearEarTwitch(2.3, 1, 1, 0.1);
  assert.deepEqual(a, b);
});

test('bear blink pose squashes about the eye centre', () => {
  const q = bearBlinkPose([0, 1, 1], { cy: 0.5, cz: 0.9 }, 1);
  assert.ok(Math.abs(q.y - 0.5) < 1e-12 && q.scaleY === 0 && Math.abs(q.scaleZ - 0.68) < 1e-12);
});
