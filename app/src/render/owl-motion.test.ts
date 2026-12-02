import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OWL_FRAME_STEP_MAX, OWL_MOTION_FRESH, OWL_MOTION_WILTED, owlAdvance, owlIdle, owlMotionRates, owlPartPose } from './owl-motion.ts';
import { OWL_SCALE } from './owl-body.ts';

test('owl motion rates: fresh 1 / 1, wilted 0.55 / 0.35, reduced motion has no idle', () => {
  assert.deepEqual(OWL_MOTION_FRESH, { speed: 1, amplitude: 1 });
  assert.deepEqual(OWL_MOTION_WILTED, { speed: 0.55, amplitude: 0.35 });
  assert.deepEqual(owlMotionRates(false, false), { speed: 1, amplitude: 1 });
  assert.deepEqual(owlMotionRates(true, false), { speed: 0.55, amplitude: 0.35 });
  assert.equal(owlMotionRates(false, true).amplitude, 0);
});

test('owl clock: step clamped to 50 ms, scaled by speed, never negative', () => {
  assert.equal(owlAdvance(1, 0.016, 1), 1.016);
  assert.equal(owlAdvance(1, 5, 1), 1 + OWL_FRAME_STEP_MAX);
  assert.equal(owlAdvance(1, 0.04, 0.55), 1 + 0.04 * 0.55);
  assert.equal(owlAdvance(1, -3, 1), 1);
});

test('owl idle uses the #85 numbers, is deterministic, scales with the amplitude and is rest at amplitude 0', () => {
  const t = 2.3;
  const a = owlIdle(t, 1, OWL_SCALE);
  assert.deepEqual(owlIdle(t, 1, OWL_SCALE), a);
  assert.ok(Math.abs(a.rollZ - Math.sin(t * 0.91) * 0.018) < 1e-15);
  assert.ok(Math.abs(a.pitchX - Math.sin(t * 0.78) * 0.009) < 1e-15);
  assert.ok(Math.abs(a.scaleXZ - (1 + Math.sin(t * 1.52) * 0.016)) < 1e-15);
  assert.ok(Math.abs(a.scaleY - 1 - (a.scaleXZ - 1) * 0.32) < 1e-15);
  let maxFloat = 0;
  let maxBlink = 0;
  let maxTilt = 0;
  for (let i = 0; i < 20000; i++) {
    const q = owlIdle(i * 0.01, 1, 1);
    maxFloat = Math.max(maxFloat, q.float);
    maxBlink = Math.max(maxBlink, q.blink);
    maxTilt = Math.max(maxTilt, Math.abs(q.headRoll));
    assert.ok(q.blink >= 0 && q.blink <= 0.985 + 1e-12);
  }
  assert.ok(Math.abs(maxFloat - 0.032) < 1e-4);
  assert.ok(Math.abs(maxBlink - 0.985) < 5e-3);
  assert.ok(maxTilt > 0.05 && maxTilt <= 0.24);
  const w = owlIdle(t, 0.35, 1);
  assert.ok(Math.abs(w.rollZ - a.rollZ * 0.35) < 1e-15);
  const z = owlIdle(t, 0, 1);
  assert.deepEqual([z.float, z.rollZ, z.pitchX, z.scaleXZ, z.scaleY, z.shadow, z.blink, z.headRoll], [0, 0, 0, 1, 1, 1, 0, 0]);
  // blinks happen on a 4.65 s period; the head tilt is occasional (most of the time it is almost still)
  assert.ok(owlIdle(0, 1, 1).blink === 0 && owlIdle(4.65 - 1.15 + 0.06, 1, 1).blink > 0.5);
  let still = 0;
  for (let i = 0; i < 10000; i++) if (Math.abs(owlIdle(i * 0.01, 1, 1).headRoll) < 0.01) still++;
  assert.ok(still > 5000);
});

test('owl part pose: head tilt about the roll centre by weight, blink toward the eye centre line (y x (1 - b), z 0.32)', () => {
  const rest = [0.4, 1.0, 0.5] as const;
  const none = owlPartPose(rest, { rw: 0, rcy: 0.5 }, 0, 0.2);
  assert.deepEqual([none.x, none.y, none.z, none.roll], [0.4, 1.0, 0.5, 0]);
  const full = owlPartPose(rest, { rw: 1, rcy: 0.5 }, 0, 0.2);
  assert.ok(Math.abs(Math.hypot(full.x, full.y - 0.5) - Math.hypot(0.4, 0.5)) < 1e-12, 'rigid rotation');
  assert.equal(full.roll, 0.2);
  const eye = owlPartPose(rest, { rw: 0, rcy: 0.5, bcy: 0.9 }, 0.5, 0);
  assert.ok(Math.abs(eye.y - (0.9 + 0.1 * 0.5)) < 1e-12);
  assert.deepEqual([eye.scaleY, eye.scaleZ], [0.5, 1 - 0.16]);
});

test('renderer composition: owl idle on the shared rig, ripples stay, idle blink multiplies the tap blink, one animation loop', () => {
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('e.scaleY * pose.eyeScaleY * e.owlIdle'));
  assert.ok(src.includes("(part.group === 'head' ? headGroup : isRipple ? group : rig).add(mesh)"));
  assert.equal((src.match(/requestAnimationFrame\(/g) ?? []).length, 2, 'wake and the loop, as on main');
  assert.ok(src.includes('group.position.y = pose.hop + '), 'the tap hop stays on the outer group');
  assert.ok(src.includes('owlMotionRates(description.wilted, reduced)'));
});
