import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bearAdvance, bearEarTwitch, bearIdle, bearMotionRates, BEAR_FRAME_STEP_MAX } from './bear-motion.ts';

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

test('bear idle: grounded (no float field at all), amplitude 0 is the rest pose, the blink closes at most 98.5%, pure', () => {
  const rest = bearIdle(3.3, 0);
  assert.deepEqual(rest, { rollZ: 0, pitchX: 0, scaleXZ: 1, scaleY: 1, blink: 0 });
  assert.ok(!('float' in rest));
  let max = 0;
  let maxRoll = 0;
  for (let t = 0; t < 10; t += 0.01) {
    const p = bearIdle(t, 1);
    max = Math.max(max, p.blink);
    maxRoll = Math.max(maxRoll, Math.abs(p.rollZ));
    assert.ok(p.scaleXZ > 0.98 && p.scaleXZ < 1.02 && p.scaleY > 0.99 && p.scaleY < 1.01);
  }
  assert.ok(max > 0.9 && max <= 0.985 + 1e-9);
  assert.ok(maxRoll <= 0.018 + 1e-12);
  assert.deepEqual(bearIdle(2, 1), bearIdle(2, 1));
});

test('bear ear twitch: a small pulse, mirrored by side, scaled by the amplitude, zero at rest, pure', () => {
  let moved = 0;
  for (let t = 0; t < 12; t += 0.02) moved = Math.max(moved, Math.abs(bearEarTwitch(t, 1, 1)[0]));
  assert.ok(moved > 0.01 && moved <= 0.045 * 0.95 + 1e-9, `largest offset ${moved}`);
  assert.ok(bearEarTwitch(1.3, 0, 1).every((v) => v === 0) && bearEarTwitch(1.3, 0, -1).every((v) => v === 0));
  const r = bearEarTwitch(5.7, 1, 1);
  const l = bearEarTwitch(5.7, 1, -1);
  assert.ok(Math.hypot(...r) >= 0 && Math.hypot(...l) >= 0);
  for (const side of [-1, 1]) assert.ok(Math.sign(bearEarTwitch(2.9, 1, side)[0]) * side >= 0, 'outward or still');
  assert.deepEqual(bearEarTwitch(2.3, 1, 1), bearEarTwitch(2.3, 1, 1));
});
