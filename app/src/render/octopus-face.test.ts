import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import { loadSnapshot } from '../care/snapshot.ts';
import { BUNDLED_SNAPSHOT_BUNDLE } from '../care/bundled-snapshot.ts';
import type { CreatureModel, HealthState } from '../types.ts';
import { buildScene, OCTOPUS_BROW, OCTOPUS_EYE, OCTOPUS_EYES, OCTOPUS_LID, OCTOPUS_MOUTH, WILT_LID_CLOSE } from './scene3d.ts';
import type { ScenePart, Vec3 } from './scene3d.ts';

// Octopus face readability pass (Osaka). Only the face layers (eyes, lids, brows, mouth) may change: every other species and every non-facial
// octopus part are pinned to their output on main 3f3a571 (the merged #93) by a hash of the scene JSON.

const NOW = '2026-12-02T00:00:00Z';
const HEALTHS: HealthState[] = ['fresh', 'stale', 'emergency'];
const cityModel = (id: string): CreatureModel => {
  const city = CITIES.find((c) => c.id === id)!;
  return generateCreature(loadSnapshot(city, BUNDLED_SNAPSHOT_BUNDLE, NOW).slices, city);
};
const osaka = (): CreatureModel => cityModel('osaka');
const sha = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const isFace = (p: ScenePart): boolean => /^(eye|lid-|brow-|mouth)/.test(p.name);
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const world = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 =>
  (p.group === 'head' ? p.position.map((v, i) => v + s.headGroup.pivot[i]!) : [...p.position]) as Vec3;

// Weather and posture spread of the octopus (bulk, posture, lean) on top of the Osaka record.
const OCTO_VARIANTS: Partial<CreatureModel>[] = [
  {}, { bulk: 0.8 }, { bulk: 1.3 }, { posture: 'hunched' }, { posture: 'upright' }, { postureTiltDeg: 0 }, { postureTiltDeg: 12 }, { headFamily: 'Cephalopoda' },
];

// Pinned on main 3f3a571 (before this pass).
const OTHER_SPECIES_HASH: Record<string, string> = {
  fukuoka: 'ce8fad9783517856', naha: 'd67fb10c3441d0b3', reykjavik: 'f27e2a1ced0b3396', sapporo: '73e01e1bf8031eeb', sydney: '18b0af95b613d24a', tokyo: 'd441bc19f57b3875',
  'family:Mammalia': '6640f38aad08ef28', 'family:Aves': 'd0f21c2798ee4afc', 'family:Insecta': 'bc9df59d14bff564', 'family:Zzz': '19e76057bfe310eb',
};
const OCTOPUS_NON_FACE_HASH = 'fcc780a12c4afad4';

export function otherSpeciesHashes(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of CITIES.filter((x) => x.id !== 'osaka')) out[c.id] = sha(HEALTHS.map((h) => buildScene(cityModel(c.id), h)));
  for (const f of ['Mammalia', 'Aves', 'Insecta', 'Zzz']) out[`family:${f}`] = sha(HEALTHS.map((h) => buildScene({ ...osaka(), headFamily: f, genus: 'Zzz' }, h)));
  return out;
}
export function octopusNonFaceHash(): string {
  return sha(OCTO_VARIANTS.flatMap((o) => HEALTHS.map((h) => {
    const s = buildScene({ ...osaka(), ...o }, h);
    return { ...s, parts: s.parts.filter((p) => !isFace(p)) };
  })));
}

test('every other species (all cities, the generic families) is byte-identical to main, all healths', () => {
  assert.deepEqual(otherSpeciesHashes(), OTHER_SPECIES_HASH);
});

test('octopus: everything but the face (sweep, arms, tips, strips, suckers, legs, feet, ripples, head group, framing, lighting, motion data) is identical to main', () => {
  assert.equal(octopusNonFaceHash(), OCTOPUS_NON_FACE_HASH);
  for (const h of HEALTHS) {
    const names = buildScene(osaka(), h).parts.map((p) => p.name);
    assert.equal(names.filter((n) => /^arm-\d+$/.test(n)).length, 8);
    for (const n of ['lid-left', 'lid-right', 'brow-left', 'brow-right', 'mouth', 'mouth-tongue']) assert.ok(names.includes(n), `${h} ${n}`);
  }
});

// Share of the eye height covered by the lid along the eye's centre line (lid and eye share one rotation; local up is +y).
const closure = (s: ReturnType<typeof buildScene>, nm: string): number => {
  const eye = part(s.parts, `eye-${nm}`);
  const lid = part(s.parts, `lid-${nm}`);
  const [rx, ry] = [eye.rotation[0], eye.rotation[1]];
  const d = [0, 1, 2].map((i) => lid.position[i]! - eye.position[i]!) as Vec3;
  const a = [d[0], d[1] * Math.cos(rx) + d[2] * Math.sin(rx), -d[1] * Math.sin(rx) + d[2] * Math.cos(rx)];
  const loc = [a[0]! * Math.cos(ry) - a[2]! * Math.sin(ry), a[1]!, a[0]! * Math.sin(ry) + a[2]! * Math.cos(ry)];
  const eyeHy = eye.params.radius! * eye.scale[1];
  const eyeTz = eye.params.radius! * eye.scale[2];
  const lidHy = lid.params.radius! * lid.scale[1];
  const lidTz = lid.params.radius! * lid.scale[2];
  // Lowest lid point on the eye's front surface: scan the eye surface downward from the top until it leaves the lid ellipsoid.
  let y = eyeHy;
  for (; y > -eyeHy; y -= eyeHy / 2000) {
    const z = eyeTz * Math.sqrt(Math.max(0, 1 - (y / eyeHy) ** 2));
    if (((y - loc[1]!) / lidHy) ** 2 + ((z - loc[2]!) / lidTz) ** 2 > 1) break;
  }
  return (eyeHy - y) / (2 * eyeHy);
};

test('fresh face: open eyes (lid covers at most 8% of each eye, slim and inside the dark rim), wilted keeps its L68 closure and #84 lid ratios', () => {
  for (const o of OCTO_VARIANTS) {
    const f = buildScene({ ...osaka(), ...o }, 'fresh');
    for (const nm of ['left', 'right']) {
      const c = closure(f, nm);
      assert.ok(c > 0 && c <= 0.08, `${JSON.stringify(o)} fresh ${nm} closure ${c.toFixed(3)}`);
      const eye = part(f.parts, `eye-${nm}`);
      const rim = part(f.parts, `eye-rim-${nm}`);
      const lid = part(f.parts, `lid-${nm}`);
      assert.ok(Math.abs(lid.params.radius! - rim.params.radius!) < 1e-3, 'the fresh lid is as wide as the rim');
      const lidTop = (lid.position[1] - eye.position[1]) / Math.cos(eye.rotation[0]) + lid.params.radius! * lid.scale[1];
      assert.ok(lidTop <= rim.params.radius! * rim.scale[1] * 1.1, `fresh lid top ${lidTop.toFixed(4)} stays at the rim, not a plate above it`);
      assert.ok(lid.params.radius! * lid.scale[1] < 0.35 * eye.params.radius! * eye.scale[1], 'slim fresh lid');
    }
    for (const h of ['stale', 'emergency'] as HealthState[]) {
      const w = buildScene({ ...osaka(), ...o }, h);
      for (const nm of ['left', 'right']) {
        const lid = part(w.parts, `lid-${nm}`);
        const eye = part(w.parts, `eye-${nm}`);
        assert.ok(Math.abs(closure(w, nm) - WILT_LID_CLOSE.octopus) < 0.02, `${h} ${nm} closure ${closure(w, nm).toFixed(3)}`);
        assert.ok(Math.abs(lid.params.radius! / eye.params.radius! - 1.2) < 1e-3, 'wilted lid keeps 1.2 x the eye width');
        assert.ok(closure(w, nm) > 4 * closure(buildScene({ ...osaka(), ...o }, 'fresh'), nm), 'fresh and wilted read differently');
      }
    }
  }
});

test('eyes are #84 placed, raised 0.07 u and 1.12 x; brows follow; the fresh brow is a fine line, the wilted brow keeps #84 thickness', () => {
  assert.deepEqual(OCTOPUS_EYES.map((e) => [e.x, Math.round(e.y * 1e6) / 1e6]), [[-0.12, 2.33], [0.43, 2.42]]);
  assert.ok(Math.abs(OCTOPUS_EYE.rx - 0.1344) < 1e-9 && Math.abs(OCTOPUS_EYE.ry - 0.14) < 1e-9);
  assert.ok(Math.abs(OCTOPUS_EYE.irisR / OCTOPUS_EYE.rx - 0.092 / 0.12) < 1e-9 && Math.abs(OCTOPUS_EYE.pupilR / OCTOPUS_EYE.rx - 0.052 / 0.12) < 1e-9, 'layer ratios kept');
  assert.ok(Math.abs(OCTOPUS_LID.semi[0] / OCTOPUS_EYE.rx - 1.2) < 1e-9);
  assert.equal(OCTOPUS_BROW.radius, 0.014);
  const f = buildScene(osaka(), 'fresh');
  const w = buildScene(osaka(), 'stale');
  for (const nm of ['left', 'right']) {
    assert.ok(part(f.parts, `brow-${nm}`).params.radius! < 0.7 * part(w.parts, `brow-${nm}`).params.radius!, 'fresh brow thinner');
    const browLow = Math.min(...part(f.parts, `brow-${nm}`).points!.map((p) => p[1]));
    const eye = part(f.parts, `eye-${nm}`);
    assert.ok(browLow > eye.position[1] + eye.params.radius! * eye.scale[1], `${nm} brow clears the eye`);
  }
});

test('fresh mouth is visible: its front point is outside every arm tube (the #84 height 2.15 sat behind the front arm roots), between and below the eyes', () => {
  assert.ok(OCTOPUS_MOUTH.y > 2.15 && OCTOPUS_MOUTH.out > 0.004);
  for (const o of OCTO_VARIANTS) {
    const s = buildScene({ ...osaka(), ...o }, 'fresh');
    const m = part(s.parts, 'mouth');
    const c = world(s, m);
    const [pitch, yaw] = [m.rotation[0], m.rotation[1]];
    const n: Vec3 = [Math.sin(yaw), -Math.sin(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.cos(yaw)];
    const front = c.map((v, i) => v + n[i]! * m.params.radius! * m.scale[2]) as Vec3;
    for (const a of s.parts.filter((p) => /^arm-\d+$/.test(p.name))) {
      const pts = a.points!;
      const prof = a.radiusProfile!;
      const minGap = Math.min(...pts.map((q, j) => Math.hypot(q[0] - front[0], q[1] - front[1], q[2] - front[2]) - prof[j]!.radius));
      assert.ok(minGap > 0, `${JSON.stringify(o)} ${a.name} covers the mouth (${minGap.toFixed(4)})`);
    }
    const eyeL = world(s, part(s.parts, 'eye-left'));
    const eyeR = world(s, part(s.parts, 'eye-right'));
    assert.ok(c[1] < Math.max(eyeL[1], eyeR[1]) && c[0] > eyeL[0] && c[0] < eyeR[0], 'the mouth sits between and below the eyes');
  }
});
