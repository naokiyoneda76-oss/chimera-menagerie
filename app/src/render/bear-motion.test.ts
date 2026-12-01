import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BEAR_BLINK_PERIOD, BEAR_FRAME_STEP_MAX, BEAR_MOTION_FRESH, BEAR_MOTION_WILTED, bearAdvance, bearBlinkPose, bearEarTwitch, bearEarWeight, bearIdle, bearMotionRates,
} from './bear-motion.ts';
import { BEAR_SCALE } from './bear-body.ts';

const near = (a: number, b: number, tol: number, msg?: string): void => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const rendererSource = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');

test('bear motion rates: Fresh 1 / 1, Wilted 0.55 / 0.35, reduced motion is amplitude 0 in every health', () => {
  assert.deepEqual(BEAR_MOTION_FRESH, { speed: 1, amplitude: 1 });
  assert.deepEqual(BEAR_MOTION_WILTED, { speed: 0.55, amplitude: 0.35 });
  assert.deepEqual(bearMotionRates(false, false), { speed: 1, amplitude: 1 });
  assert.deepEqual(bearMotionRates(true, false), { speed: 0.55, amplitude: 0.35 });
  assert.deepEqual(bearMotionRates(false, true), { speed: 1, amplitude: 0 });
  assert.deepEqual(bearMotionRates(true, true), { speed: 0.55, amplitude: 0 });
});

test('bear motion clock: local, advanced by the frame step (at most 50 ms) times the speed, never backwards', () => {
  assert.equal(BEAR_FRAME_STEP_MAX, 0.05);
  assert.equal(bearAdvance(1, 0.016, 1), 1.016);
  near(bearAdvance(1, 0.016, 0.55), 1.0088, 1e-12);
  assert.equal(bearAdvance(1, 5, 1), 1.05, 'a stalled tab does not jump');
  assert.equal(bearAdvance(1, -3, 1), 1);
});

test('bear idle: the #85 numbers (float 0.032, roll 0.018, pitch 0.009, breath 1.6 % with a third of it on the height, shadow 4 %)', () => {
  const u = BEAR_SCALE;
  const t = Math.PI / 2 / 1.28; // lift = 1
  const i = bearIdle(t, 1, u);
  near(i.float, 0.032 * u, 1e-12);
  near(i.shadow, 0.96, 1e-12);
  near(bearIdle(t * 3, 1, u).float, 0, 1e-12); // lift = -1: the half wave bottoms at the rest height
  near(bearIdle(Math.PI / 2 / 0.91, 1, u).rollZ, 0.018, 1e-12);
  near(bearIdle(Math.PI / 2 / 0.78, 1, u).pitchX, 0.009, 1e-12);
  const b = bearIdle(Math.PI / 2 / 1.52, 1, u);
  near(b.scaleXZ, 1.016, 1e-12);
  near(b.scaleY, 1 + 0.016 * 0.32, 1e-12);
  // everything scales with the amplitude and vanishes at amplitude 0
  const z = bearIdle(7.3, 0, u);
  assert.equal(z.scaleXZ, 1);
  assert.equal(z.scaleY, 1);
  assert.equal(z.shadow, 1);
  assert.equal(z.float, 0);
  assert.equal(z.rollZ, 0);
  assert.equal(z.blink, 0);
  const h = bearIdle(t, 0.35, u);
  near(h.float, 0.35 * 0.032 * u, 1e-12);
});

test('bear idle blink: every 4.65 s, closure 98.5 % at most, eased edges, scaled by the amplitude (capped at 1), open in between', () => {
  assert.equal(BEAR_BLINK_PERIOD, 4.65);
  let peak = 0;
  let open = 0;
  for (let k = 0; k < 4650; k++) {
    const t = k / 1000;
    const v = bearIdle(t, 1, 1).blink;
    assert.ok(v >= 0 && v <= 0.985 + 1e-12);
    peak = Math.max(peak, v);
    if (v === 0) open++;
  }
  near(peak, 0.985, 1e-6);
  assert.ok(open > 4000, 'open most of the time');
  // periodic
  for (const t of [0.3, 3.62, 4.1]) near(bearIdle(t, 1, 1).blink, bearIdle(t + BEAR_BLINK_PERIOD, 1, 1).blink, 1e-9);
  // eased: starts and ends at 0 with a zero slope
  const t0 = 4.65 - 1.15;
  near(bearIdle(t0, 1, 1).blink, 0, 1e-12);
  assert.ok(bearIdle(t0 + 0.001, 1, 1).blink < 1e-3);
  near(bearIdle(t0 + 0.095, 1, 1).blink, 0.985, 1e-9);
  near(bearIdle(t0 + 0.27, 1, 1).blink, 0, 1e-9);
  let max = 0;
  for (let k = 0; k < 4650; k++) max = Math.max(max, bearIdle(k / 1000, 0.35, 1).blink);
  near(max, 0.35 * 0.985, 1e-3);
  assert.ok(Math.max(...Array.from({ length: 4650 }, (_, k) => bearIdle(k / 1000, 2, 1).blink)) <= 0.985 + 1e-12, 'amplitude above 1 does not close further');
});

test('bear ear twitch: only the upper outer rear of the ear moves; nose, muzzle, eyes and body points have weight 0; the pulse is the #85 one', () => {
  for (const p of [[0, 2.07, 0.97], [0, 1.95, 0.66], [0.33, 2.23, 0.78], [0.2, 1.0, 0.9], [-1.0, 1.0, 0], [0.1, 2.8, 0.1]] as const) assert.equal(bearEarWeight(p), 0, p.join());
  const ear: [number, number, number] = [0.66, 2.72, -0.08];
  const w = bearEarWeight(ear);
  assert.ok(w > 0.4 && w < 1, `${w}`);
  near(bearEarWeight([0.9, 3.0, -0.2]), 1, 1e-12);
  assert.equal(bearEarWeight([-0.66, 2.72, -0.08]), w, 'symmetric');
  // find a time with a full pulse: sin(0.91 t + 1.4 side) = 1 for the right ear, and the carrier sin(7.28 t + side) maximal nearby
  let best = 0;
  let bestT = 0;
  for (let k = 0; k < 40000; k++) {
    const t = k / 1000;
    const d = bearEarTwitch(t, 1, 1, [0.9, 3.0, -0.2]);
    if (d[2] > best) {
      best = d[2];
      bestT = t;
    }
  }
  assert.ok(best > 0.08 && best <= 0.085 + 1e-12, `${best}`);
  const d = bearEarTwitch(bestT, 1, 1, [0.9, 3.0, -0.2]);
  near(d[0] / 0.08, d[2] / 0.085, 1e-9);
  near(d[1] / 0.04, d[2] / 0.085, 1e-9);
  let lt = 0;
  let lbest = 0;
  for (let k = 0; k < 40000; k++) {
    const v = bearEarTwitch(k / 1000, 1, -1, [-0.9, 3.0, -0.2])[2];
    if (v > lbest) {
      lbest = v;
      lt = k / 1000;
    }
  }
  const l = bearEarTwitch(lt, 1, -1, [-0.9, 3.0, -0.2]);
  near(Math.abs(l[0]) / 0.08, l[2] / 0.085, 1e-9);
  assert.ok(l[0] < 0 && l[2] > 0, 'the left ear moves out to the left when it moves forward');
  assert.equal(bearEarTwitch(bestT, 0, 1, ear)[0], 0);
  assert.equal(bearEarTwitch(bestT, 0.35, 1, ear)[2] / bearEarTwitch(bestT, 1, 1, ear)[2], 0.35);
  // most of the time the ear is still (the pulse is a 14th power)
  let still = 0;
  for (let k = 0; k < 20000; k++) if (Math.abs(bearEarTwitch(k / 1000, 1, 1, ear)[2]) < 1e-3) still++;
  assert.ok(still > 14000);
});

test('bear blink pose: height and depth are squashed toward the eye centre (y by the blink, z by 0.32 x), nothing at blink 0', () => {
  const c = { cy: 1.2, cz: 0.7 };
  assert.deepEqual(bearBlinkPose([0.3, 1.25, 0.72], c, 0), { y: 1.25, z: 0.72, scaleY: 1, scaleZ: 1 });
  const p = bearBlinkPose([0.3, 1.25, 0.72], c, 0.985);
  near(p.y, 1.2 + 0.05 * 0.015, 1e-12);
  near(p.z, 0.7 + 0.02 * (1 - 0.32 * 0.985), 1e-12);
  near(p.scaleY, 0.015, 1e-12);
  near(p.scaleZ, 1 - 0.32 * 0.985, 1e-12);
  const centre = bearBlinkPose([0.3, 1.2, 0.7], c, 0.5);
  assert.equal(centre.y, 1.2);
  assert.equal(centre.z, 0.7);
});

test('bear motion is pure presentation: no clock, timer, randomness or global state in bear-motion.ts, and the renderer owns the time', () => {
  const src = readFileSync(new URL('./bear-motion.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/Date|performance|Math\.random|setTimeout|setInterval|requestAnimationFrame|globalThis/.test(src));
  assert.deepEqual(bearIdle(3.3, 1, 1), bearIdle(3.3, 1, 1));
  // the scene description does not carry any motion
  assert.ok(!/bear-motion/.test(readFileSync(new URL('./scene3d.ts', import.meta.url), 'utf8')));
});

test('bear renderer wiring: idle on a child group, composed with the tap reaction, bear only, clock local to the mount', () => {
  assert.ok(rendererSource.includes("from './bear-motion.ts'"));
  assert.ok(rendererSource.includes("const isBear = description.parts.some((p) => p.kind === 'surface')"));
  assert.ok(rendererSource.includes('const living = isBear ? new Group() : group'), 'every other species: living === group');
  assert.ok(rendererSource.includes('bearAdvance(motion.time'));
  assert.ok(rendererSource.includes('if (isBear) applyBear(pose.headLift)'), 'the body is bent from the droop minus the tap head lift');
  assert.ok(rendererSource.includes('description.headGroup.tilt - headLift'));
  assert.ok(rendererSource.includes('e.scaleY * pose.eyeScaleY * e.idle'), 'tap blink and idle blink multiply');
  assert.ok(rendererSource.includes('group.position.y = pose.hop'), 'the hop stays on the outer group');
  assert.ok(rendererSource.includes('bearMotionRates(description.wilted, reduced)'));
  assert.ok(!/Date\.now|new Date/.test(rendererSource));
});
