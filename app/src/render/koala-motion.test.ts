import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REACTION_HEAD_LIFT_DEG, reactionPose } from './interaction.ts';
import { KOALA_IDLE, IdleClock, blinkedY, earTwitch, earWeight, eyeOpenness, headAngle, idlePose, koalaIdleSettings } from './koala-motion.ts';
import { WILT_DROOP_DEG } from './scene3d.ts';

const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
const UNIT = 1.1385; // neutral world units per #84 unit

test('settings: fresh speed 1 / amplitude 1, wilted 0.55 / 0.35 (stale and emergency alike)', () => {
  assert.deepEqual(KOALA_IDLE, { fresh: { speed: 1, amplitude: 1 }, wilted: { speed: 0.55, amplitude: 0.35 } });
  assert.deepEqual(koalaIdleSettings('fresh'), { speed: 1, amplitude: 1 });
  assert.deepEqual(koalaIdleSettings('stale'), { speed: 0.55, amplitude: 0.35 });
  assert.deepEqual(koalaIdleSettings('emergency'), { speed: 0.55, amplitude: 0.35 });
});

test('idle pose: amplitude 0 is the rest pose; amplitude scales every travel linearly; bounds are the #85 numbers', () => {
  for (const t of [0, 0.7, 3.3, 12.9]) {
    const p = idlePose(t, 0, UNIT);
    assert.deepEqual([p.bobY, p.rotX, p.rotZ, p.blink].map(Math.abs), [0, 0, 0, 0]);
    assert.equal(p.shadowScale, 1);
    assert.deepEqual(p.scale, [1, 1, 1]);
  }
  let maxZ = 0, maxX = 0, maxBob = 0, minBob = 1, maxBreath = 0, maxBlink = 0, openAt = 0;
  for (let i = 0; i < 20000; i++) {
    const t = i * 0.005;
    const p = idlePose(t, 1, UNIT);
    maxZ = Math.max(maxZ, Math.abs(p.rotZ));
    maxX = Math.max(maxX, Math.abs(p.rotX));
    maxBob = Math.max(maxBob, p.bobY);
    minBob = Math.min(minBob, p.bobY);
    maxBreath = Math.max(maxBreath, Math.abs(p.scale[0] - 1));
    maxBlink = Math.max(maxBlink, p.blink);
    if (p.blink === 0) openAt++;
    assert.equal(p.scale[0], p.scale[2]);
    near(p.scale[1] - 1, (p.scale[0] - 1) * 0.32, 1e-12, 'height breathes by 0.32 of the width');
  }
  near(maxZ, 0.018, 1e-3, 'sway about z');
  near(maxX, 0.009, 1e-3, 'sway about x');
  near(maxBob, 0.032 * UNIT, 1e-3, 'bob');
  assert.ok(minBob >= 0, 'the bob only lifts');
  near(maxBreath, 0.016, 1e-3, 'breath');
  near(maxBlink, 0.985, 1e-3, 'blink closes to 98.5%');
  assert.ok(openAt > 15000, 'eyes are open most of the time (the blink is brief)');
  // wilted amplitude is 0.35 of fresh: same time, every travel scaled
  for (const t of [1.3, 2.9, 8.1]) {
    const f = idlePose(t, 1, UNIT);
    const w = idlePose(t, 0.35, UNIT);
    near(w.rotZ, f.rotZ * 0.35, 1e-12);
    near(w.rotX, f.rotX * 0.35, 1e-12);
    near(w.bobY, f.bobY * 0.35, 1e-12);
    near(w.scale[0] - 1, (f.scale[0] - 1) * 0.35, 1e-12);
    near(w.blink, f.blink * 0.35, 1e-12);
  }
  // amplitude above 1 does not close the eyes more than fully
  for (let i = 0; i < 4000; i++) assert.ok(idlePose(i * 0.01, 2, UNIT).blink <= 0.985 + 1e-12);
});

test('clock: advances by clamped frame time times speed; a speed change never restarts or jumps the phase', () => {
  const c = new IdleClock();
  assert.equal(c.advance(1000, 1), 0, 'the first frame only starts the clock');
  near(c.advance(1016, 1), 0.016, 1e-12);
  near(c.advance(1032, 0.55), 0.016 + 0.016 * 0.55, 1e-12);
  const t = c.time;
  near(c.advance(1048, 0.55), t + 0.016 * 0.55, 1e-12);
  near(c.advance(1048 + 5000, 1), t + 0.016 * 0.55 + 0.05, 1e-12, 'a hidden tab advances at most 50 ms');
  const frozen = new IdleClock();
  frozen.advance(0, 0);
  assert.equal(frozen.advance(500, 0), 0, 'speed 0 pauses');
});

test('ear twitch: the #85 weight and pulse, mirrored left and right, zero without amplitude or weight', () => {
  // weight: lateral, high and not too far forward
  assert.equal(earWeight(0, 2.4, -0.1), 0, 'centre line');
  near(earWeight(1.3, 2.4, -0.1), 1, 1e-12, 'outer ear');
  assert.equal(earWeight(1.3, 1.5, -0.1), 0, 'low on the body');
  assert.equal(earWeight(1.3, 2.4, 0.5), 0, 'far forward');
  const w = earWeight(0.88, 2.4, -0.1);
  near(w, 0.4838, 1e-3, 'smoothstep(0.65, 1.12, 0.88) at the ear centre');
  let max = 0;
  let quiet = 0;
  for (let i = 0; i < 40000; i++) {
    const t = i * 0.005;
    const r = earTwitch(t, 1, 1, 1, 1);
    const l = earTwitch(t, 1, -1, 1, 1);
    max = Math.max(max, Math.abs(r[0]));
    if (Math.hypot(...r) < 1e-4) quiet++;
    assert.ok(Math.abs(r[0]) <= 0.08 + 1e-12 && Math.abs(r[1]) <= 0.04 + 1e-12 && Math.abs(r[2]) <= 0.085 + 1e-12);
    // sides are mirrored in x only through the side factor and are phase shifted
    assert.ok(Number.isFinite(l[0]) && Number.isFinite(l[2]));
  }
  assert.ok(max > 0.04, 'it does twitch');
  assert.ok(quiet > 25000, 'it rests about 70% of the time');
  assert.deepEqual(earTwitch(2.2, 0, 1, 1, 1).map(Math.abs), [0, 0, 0]);
  assert.deepEqual(earTwitch(2.2, 1, 1, 0, 1).map(Math.abs), [0, 0, 0]);
  const a = earTwitch(3.7, 1, 1, 1, 2);
  const b = earTwitch(3.7, 1, 1, 1, 1);
  near(a[0], 2 * b[0], 1e-12, 'scales with the body unit');
});

test('composition with the L70 tap reaction: hop and head lift stay in the reaction, the body bends by the composed head angle', () => {
  const droop = (WILT_DROOP_DEG.koala * Math.PI) / 180;
  for (const wilted of [false, true]) {
    for (const u of [0.1, 0.35, 0.5, 0.8]) {
      const pose = reactionPose(u, wilted, { height: 3.54, width: 2.4 });
      const base = wilted ? droop : 0;
      assert.equal(headAngle(base, pose.headLift), base - pose.headLift);
      assert.ok(pose.hop > 0, 'the hop is a world offset on the group, the idle bob is on its child');
    }
  }
  near(REACTION_HEAD_LIFT_DEG.fresh, 6, 0); // the lift (6 deg) is subtracted from the droop (10 deg) when wilted: still bent forward
  assert.ok(headAngle(droop, (REACTION_HEAD_LIFT_DEG.wilted * Math.PI) / 180) > 0);
  // blinks multiply: tap x idle. Open eyes stay open, a shut tap blink stays shut.
  assert.equal(eyeOpenness(1, 0), 1);
  near(eyeOpenness(0.1, 0.985), 0.0015, 1e-12);
  assert.equal(eyeOpenness(1, 0.985) < 0.02, true);
  // the squash pulls every eye layer toward the eye's centre line
  assert.equal(blinkedY(0.6, 0.5, 1), 0.6);
  near(blinkedY(0.6, 0.5, 0), 0.5, 1e-12);
  near(blinkedY(0.6, 0.5, 0.25), 0.525, 1e-12);
});

test('renderer scope: koala-only paths, other species keep their own code path', () => {
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  // the idle host is the group itself unless the scene has a swept (koala) body
  assert.ok(src.includes("const koalaIdle = sweepPart?.sweep !== undefined ? koalaIdleSettings(health) : null;"));
  assert.ok(src.includes('const rig = new Group();')); // the shared rig (seahorse / octopus code path) also hosts the koala idle
  // the generic breathing still serves every other species
  assert.ok(src.includes('if (koalaIdle !== null) applyKoalaIdle(ms);\n    else if (breathes && bodyMesh !== null) {'));
  // L70 pieces are untouched: hop on the group, head lift subtracted from the droop, tremor, reaction, ripple
  assert.ok(src.includes('group.position.y = pose.hop + (idle === null ? 0 : idle.floatY);')); // the base composes the seahorse float; the koala has none
  assert.ok(src.includes('headAngle(description.headGroup.tilt, pose.headLift)'));
  assert.ok(src.includes('group.position.x = Math.sin(t * 47) * a;'));
  assert.ok(src.includes('const reaction = new TapReaction();'));
  assert.ok(src.includes("const candidates = group.children.filter((c) => !c.name.startsWith('ripple-'));"));
  // the ground ripples stay on the group so the idle sway does not move them
  assert.ok(src.includes("(part.group === 'head' ? headGroup : isRipple ? group : rig).add(mesh);"));
  // the scene description module knows nothing about the clock or the idle numbers
  const scene = readFileSync(new URL('./scene3d.ts', import.meta.url), 'utf8');
  assert.ok(!scene.includes('koala-motion'));
  assert.ok(!/performance\.now|Date\.now|Math\.random/.test(readFileSync(new URL('./koala-body.ts', import.meta.url), 'utf8')));
});
