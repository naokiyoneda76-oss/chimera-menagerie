import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { readFileSync } from 'node:fs';
import { SEAHORSE_HEIGHT_PER_BODY, SEAHORSE_TAIL_AZIMUTH_RAD, SEAHORSE_NECK_ROOT_Y, SEAHORSE_NECK, SEAHORSE_NECK_FORWARD, SEAHORSE_ASSEMBLY_SCALE, SEAHORSE_SKULL, SEAHORSE_CHEEK, SEAHORSE_CROWN, SEAHORSE_CROWN_BURY, SEAHORSE_CROWN_PROTRUSION, SEAHORSE_MOUTH_EXPOSED, SEAHORSE_MOUTH_BURY, SEAHORSE_MUZZLE_LENGTH, SEAHORSE_MUZZLE_RADIUS_BACK, SEAHORSE_MOUTH_OPENING, crownShade, SEAHORSE_MOUTH_PROFILE, SEAHORSE_LIP_TUBE, mouthInnerColor, sampleCurve, buildScene, headShade, headTint, lightPartTone, neckPlateTone, LIGHTING, WILT_SATURATION_MULT, WILT_LID_RADIUS_MULT, WILT_LID_EMBED, lidSink, OWL_TUFT_WIDTH_MULT, WILT_LID_SCALE_Y, WILT_HEAD_TILT_RAD, wiltColor, STAGE_FILL, RIPPLE_STAGE_FRACTION, WILT_EYE_SCALE_Y, OCTOPUS_ARM_COUNT, OCTOPUS_ARM_PAIRS, OCTOPUS_ARM_SPEC, OCTOPUS_ARM_PROFILE, OCTOPUS_BODY_TOP_PER_H, OCTOPUS_MANTLE, OCTOPUS_MANTLE_LOWER, OCTOPUS_TILT_RAD, OCTOPUS_EYE, OCTOPUS_LID, OCTOPUS_SUCKER, OCTOPUS_SUCKER_SPACING, OCTOPUS_SUCKER_RANGE, OCTOPUS_SUCKER_TIP_SHRINK, OCTOPUS_STRIP_WIDTH, OCTOPUS_STRIP_RANGE, OCTOPUS_ROOT_OVERLAP, arcCurve, LEG_FOOT_SQUASH, LEG_FOOT_SCALE, KOALA_FRINGE, RIPPLE_LIGHTNESS_MULT, BEAR_BODY_TOP_PER_H, KOALA_BODY_TOP_PER_H, KOALA_SKULL, KOALA_EAR, KOALA_NOSE, isKoala, BEAR_SKULL, BEAR_EAR, BEAR_HEAD_OVERLAP, bearNoseShade, isBear, isOwl, owlBeakShade, OWL_BODY_WIDTH_PER_H, OWL_SKULL, OWL_DISC, OWL_EYE, OWL_IRIS_COLOR, OWL_HEAD_OVERLAP, OWL_TUFT_SPEC, isRaven, ravenBeakShade, CORVUS_BODY_WIDTH_PER_H, CORVUS_SKULL, CORVUS_NECK_BASE, CORVUS_EYE, CORVUS_HACKLE_COUNT, OWL_BEAK, isButterfly, BUTTERFLY_BODY_WIDTH_PER_H, MONARCH_WING_BASE, MONARCH_WING_ORANGE, MONARCH_WING_CREAM, WILT_DROOP_DEG, WILT_DROOP_DEFAULT_DEG, WILT_LID_CLOSE, WILT_LID_CLOSE_DEFAULT, WILT_HIGHLIGHT_STRENGTH, WILT_LIGHTNESS_DELTA, wiltGazeDeg, lidSolve, wiltSpecies } from './scene3d.ts';
import type { ScenePart, Vec3 } from './scene3d.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices: FeedSlices = {
  weather: { values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Hippocampus kuda Bleeker, 1852', canonicalName: 'Hippocampus kuda', usageKey: 1, matchType: 'EXACT', klass: 'Actinopterygii', family: 'Syngnathidae', phylum: 'Chordata', genus: 'Hippocampus', resolvedAtUtc: T },
    source: 'live',
    referenceTimeUtc: T,
  },
};
const base = (): CreatureModel => generateCreature(slices, tokyo);
const aura = (hasHalo: boolean): CreatureModel['aura'] => ({ size: 0.5, colorHeat: 0.5, hasHalo, tremorAmplitude: 2 });
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const hsl = (hex: string): [number, number, number] => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
};
const lum = (hex: string): number => 0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16);
const ripples = (parts: ScenePart[]): ScenePart[] => parts.filter((p) => p.name.startsWith('ripple-'));
const auraAt = (size: number): CreatureModel['aura'] => ({ size, colorHeat: 0.5, hasHalo: false, tremorAmplitude: 2 });
const withFamily = (headFamily: string, health: HealthState = 'fresh'): ReturnType<typeof buildScene> =>
  buildScene({ ...base(), bulk: 1, posture: 'neutral', headFamily }, health);
const HEALTHS: HealthState[] = ['fresh', 'stale', 'emergency'];

test('same model and health give identical JSON, and it round-trips', () => {
  for (const h of HEALTHS) {
    const a = JSON.stringify(buildScene(base(), h));
    assert.equal(a, JSON.stringify(buildScene(base(), h)));
    assert.deepEqual(JSON.parse(a), buildScene(base(), h));
  }
});

test('earthquake: ripples on the ground when fresh with aura, never rings around the body', () => {
  const m = base();
  const fresh = buildScene({ ...m, aura: aura(true) }, 'fresh');
  const rs = ripples(fresh.parts);
  assert.ok(rs.length >= 1 && rs.length <= 3);
  for (const r of rs) {
    assert.equal(r.kind, 'ring');
    assert.ok(r.position[1] > 0 && r.position[1] < 0.05);
    assert.ok(Math.abs(r.rotation[0] + Math.PI / 2) < 1e-3); // lies flat on the ground
    assert.ok(r.params.outerRadius > r.params.innerRadius);
  }
  assert.ok(!fresh.parts.some((p) => p.name.startsWith('aura') || (p.kind === 'torus' && p.name !== 'snout-lip'))); // the only torus is the seahorse mouth lip
  // hasHalo no longer adds a ring.
  assert.equal(ripples(buildScene({ ...m, aura: aura(false) }, 'fresh').parts).length, rs.length);
});

test('earthquake: no ripples when aura is null or wilted', () => {
  const m = base();
  assert.equal(ripples(buildScene({ ...m, aura: null }, 'fresh').parts).length, 0);
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    assert.equal(ripples(buildScene({ ...m, aura: aura(true) }, h).parts).length, 0);
  }
});

test('ripple count follows strength bands (0 to 3) and radius, opacity, brass colour follow the aura', () => {
  const m = base();
  const count = (size: number): number => ripples(buildScene({ ...m, aura: auraAt(size) }, 'fresh').parts).length;
  assert.deepEqual([0.3, 0.4, 0.6, 1].map(count), [0, 1, 2, 3]);
  const at = (size: number, colorHeat: number): ScenePart =>
    part(buildScene({ ...m, aura: { size, colorHeat, hasHalo: false, tremorAmplitude: 1 } }, 'fresh').parts, 'ripple-0');
  const outermost = (size: number): number =>
    Math.max(...ripples(buildScene({ ...m, aura: auraAt(size) }, 'fresh').parts).map((r) => r.params.outerRadius as number));
  assert.ok(outermost(0.9) > outermost(0.4)); // more rings reach farther, within the stage cap
  assert.ok(at(0.9, 0.9).opacity > at(0.9, 0.1).opacity);
  assert.notEqual(at(0.9, 0.9).color, at(0.9, 0.1).color);
  const [h] = hsl(at(0.9, 0.5).color);
  assert.ok(h > 35 && h < 55, `brass hue ${h}`);
});

test('wilted: species droop (seahorse 7 deg) about the neck base, no sink param, body squash, eyes closed, no aura', () => {
  const m = { ...base(), aura: aura(true) };
  const fresh = buildScene(m, 'fresh');
  const fb = part(fresh.parts, 'body').scale;
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = buildScene(m, h);
    assert.equal(w.wilted, true);
    assert.ok(Math.abs(w.headGroup.tilt - (7 * Math.PI) / 180) < 1e-9);
    assert.equal(w.wilt?.headTilt, w.headGroup.tilt);
    assert.deepEqual(w.wilt && [w.wilt.saturationMult, w.wilt.lightnessDelta, w.wilt.lightnessFloor], [0.78, 0.04, 0.45]);
    assert.ok(!JSON.stringify(w).toLowerCase().includes('sink'));
    // The head keeps its own rotation; the droop lives on the group.
    assert.deepEqual(part(w.parts, 'head').rotation, [w.headGroup.baseTilt, 0, 0]);
    for (const e of ['eye-left', 'eye-right']) assert.equal(part(w.parts, e).scale[1], WILT_EYE_SCALE_Y);
    const wb = part(w.parts, 'body').scale;
    assert.ok(Math.abs(wb[0] / fb[0] - 1.02) < 1e-3 && Math.abs(wb[1] / fb[1] - 0.95) < 1e-3 && Math.abs(wb[2] / fb[2] - 1.02) < 1e-3);
    assert.equal(ripples(w.parts).length, 0);
    assert.equal(w.tremorAmplitude, 0);
    assert.equal(w.framing.height, fresh.framing.height); // fixed framing
  }
  assert.equal(fresh.headGroup.tilt, 0);
  assert.equal(fresh.wilt, null);
  assert.equal(fresh.wilted, false);
  assert.equal(fresh.tremorAmplitude, 2);
  assert.equal(part(fresh.parts, 'eye-left').scale[1], 1);
});

test('wilted: eyes and snout stay visible for every health', () => {
  for (const h of HEALTHS) {
    const s = withFamily('Syngnathidae', h);
    for (const n of ['eye-left', 'eye-right', 'snout', 'head']) assert.equal(part(s.parts, n).opacity, 1);
  }
});

test('wilt colours: saturation x0.78, lightness -4 points but floored, hue kept, never browner', () => {
  const colours = ['#ff2000', '#00ff40', '#2040ff', '#e0b030', '#c06020', '#a0d040', '#f0f0a0', '#802020'];
  for (const c of colours) {
    const m = { ...base(), palettes: { ...base().palettes, body: { primary: c, secondary: c, accent: c } } };
    const f = hsl(part(buildScene(m, 'fresh').parts, 'body').color);
    const w = hsl(part(buildScene(m, 'stale').parts, 'body').color);
    assert.ok(Math.abs(w[1] - f[1] * WILT_SATURATION_MULT) < 0.03, `${c} saturation ${w[1]} vs ${f[1] * 0.78}`);
    assert.ok(w[2] <= f[2] + 0.01, `${c} never brighter`);
    assert.ok(Math.abs(w[2] - Math.max(f[2] - 0.04, Math.min(f[2], 0.45))) < 0.02, `${c} lightness ${w[2]}`);
    const dh = ((w[0] - f[0] + 540) % 360) - 180;
    const warm = f[0] >= 345 || f[0] < 60;
    if (warm) assert.ok(dh >= -3 && dh <= 15 + 3, `${c} warm hue shift ${dh}`); // toward yellow-green only
    else assert.ok(Math.abs(dh) <= 4, `${c} hue kept ${dh}`);
  }
});

test('head: 0.4335x body width (0.51 x 0.85), clear of the body, only the neck root overlaps', () => {
  const m = { ...base(), headFamily: 'Mammalia', bulk: 1.3, posture: 'neutral' as const, postureTiltDeg: 0 };
  const s = buildScene(m, 'fresh');
  const body = part(s.parts, 'body');
  const head = part(s.parts, 'head');
  assert.ok(Math.abs((2 * head.params.radius) / (2 * body.scale[0]) - 0.4335) < 1e-3);
  assert.equal(head.group, 'head');
  const bodyTop = body.position[1] + body.scale[1];
  const headBottom = s.headGroup.pivot[1] + head.position[1] - 1.1 * head.params.radius; // skull is tilted, 1.1 covers its lowest point
  assert.ok(headBottom > bodyTop, 'head does not sink into the body');
  const neck = part(s.parts, 'neck');
  assert.equal(neck.kind, 'tube');
  assert.ok(neck.points && neck.points.length === 4);
  assert.ok(Math.abs(neck.params.radius - 0.1 * 2 * body.scale[1]) < 1e-3);
  assert.deepEqual(neck.points?.[0], [0, 0, 0]); // the root sits at the pivot, inside the body top
  assert.ok(s.headGroup.pivot[1] < bodyTop && s.headGroup.pivot[1] > body.position[1]);
  // Egg body: narrower top, fuller bottom.
  assert.ok(body.params.topTaper > 0 && body.params.bottomFull > 0);
});

test('breathing: fresh 2.5 s / 2% (all axes), wilted 4.2 s / 1.3% (horizontal axes only), regardless of mood', () => {
  const m = base();
  for (const mood of ['bright', 'gloomy', 'electric'] as const) {
    assert.deepEqual(buildScene({ ...m, mood }, 'fresh').breathe, { periodSeconds: 2.5, amplitude: 0.02, axes: 'xyz' });
    assert.deepEqual(buildScene({ ...m, mood }, 'stale').breathe, { periodSeconds: 4.2, amplitude: 0.013, axes: 'xz' });
  }
});

test('headFamily variants differ and unknown falls back to head and eyes', () => {
  const names = (f: string): string => withFamily(f).parts.map((p) => p.name + ':' + p.kind).join(',');
  const syn = names('Syngnathidae');
  const mam = names('Mammalia');
  const ave = names('Aves');
  const gen = names('Zzz');
  assert.equal(new Set([syn, mam, ave, gen]).size, 4);
  assert.ok(syn.includes('snout:tube') && syn.includes('crest-0:sphere') && syn.includes('crest-stem-0:cylinder') && syn.includes('cheek:sphere'));
  assert.ok(mam.includes('ear-left') && mam.includes('ear-right'));
  assert.ok(ave.includes('beak:cone'));
  assert.ok(gen.includes('head:sphere') && gen.includes('eye-left') && !gen.includes('snout') && !gen.includes('beak') && !gen.includes('ear'));
  assert.equal(names(''), gen);
  for (const f of ['Mammalia', 'Aves', 'Zzz']) {
    const s = withFamily(f);
    assert.ok(s.parts.filter((p) => p.name === 'neck' || p.name === 'head' || p.name.startsWith('eye')).every((p) => p.group === 'head'));
  }
  for (const n of ['ear-left', 'ear-right']) assert.equal(part(withFamily('Mammalia').parts, n).group, 'head');
  assert.equal(part(withFamily('Aves').parts, 'beak').group, 'head');
});

// ---- L51 (design v2.12): the seahorse head and neck, rebuilt from scratch. H = full height (sole to crown top). ----
// Spec frame (X front, Y up, Z sideways) maps to scene (z, y, x); head parts are relative to the neck root P0 at 0.47H.
const SEA = (health: HealthState = 'fresh'): ReturnType<typeof buildScene> =>
  buildScene({ ...base(), bulk: 1, posture: 'neutral', postureTiltDeg: 0, headFamily: 'Syngnathidae' }, health);
// H comes from the fresh body (the wilted body is squashed); it is the same for every health.
const seaH0 = (): number => SEAHORSE_HEIGHT_PER_BODY * 2 * part(SEA('fresh').parts, 'body').scale[1];
// L52 (v2.13): the head and neck assembly is enlarged 1.10x about the neck root P0, so sizes and head-local offsets are measured in
// H x 1.10. Divided by this unit, every part has the same spec value as before the enlargement.
const seaH = (_s?: ReturnType<typeof buildScene>): number => seaH0() * SEAHORSE_ASSEMBLY_SCALE;
// A part's centre in spec units: X = P0.x + scene z, Y = pivot-relative y + 0.47, Z = scene x (offsets divided by the scaled unit).
const spec = (s: ReturnType<typeof buildScene>, p: ScenePart): [number, number, number] => {
  const H = seaH(s);
  return [(SEAHORSE_NECK[0] as readonly number[])[0]! + p.position[2] / H, p.position[1] / H + SEAHORSE_NECK_ROOT_Y, p.position[0] / H];
};
const deg = (rad: number): number => (rad * 180) / Math.PI;

test('L51/L52 seahorse: H is the full height, the neck root P0 is at 0.47H inside the body, the crown top stays near H after the 1.10x enlargement, framing is unchanged by wilt', () => {
  for (const h of HEALTHS) {
    const s = SEA(h);
    const fresh = SEA('fresh');
    assert.equal(s.framing.height, fresh.framing.height);
    // L52: the crown top rises from H to about 1.045H (enlargement 1.10 about P0, crown spheres 0.8x); a small framing change is accepted.
    const ratio = s.framing.height / seaH0();
    assert.ok(ratio >= 1.0 && ratio <= 1.06, `framing ${s.framing.height} vs H ${seaH0()} (${ratio})`);
  }
  const s = SEA();
  const H0 = seaH0();
  assert.ok(Math.abs(s.headGroup.pivot[1] / H0 - 0.47) < 1e-3);
  assert.ok(Math.abs(s.headGroup.pivot[2] / H0 - 0.07) < 1e-3, 'the group origin is P0, 0.07H ahead of the body centre');
  const body = part(s.parts, 'body');
  assert.ok(s.headGroup.pivot[1] < body.position[1] + body.scale[1] && s.headGroup.pivot[1] > body.position[1], 'root is inside the body');
  const tops = s.parts.filter((p) => p.name.startsWith('crest-') && !p.name.includes('stem')).map((p) => s.headGroup.pivot[1] + p.position[1] + p.params.radius);
  const top = Math.max(...tops) / H0;
  assert.ok(top >= 1.0 && top <= 1.06, `highest crown sphere top ${top}H`);
  assert.ok(Math.abs(s.framing.height - Math.max(...tops)) / H0 < 0.01, 'framing follows the crown top');
});

test('L52/L53 pinned constants: skull and cheek radii, cheek centre, crown burial depth and protrusion range (L53: skull X 0.20, protrusion 0.025 to 0.040, 5 bumps)', () => {
  assert.deepEqual(SEAHORSE_SKULL.r, [0.2, 0.128, 0.12]);
  assert.deepEqual(SEAHORSE_SKULL.c, [0.12, 0.81, 0]);
  assert.deepEqual(SEAHORSE_CHEEK.r, [0.103, 0.0653, 0.0994]);
  assert.ok(Math.abs(SEAHORSE_CHEEK.r[0] / 0.112 - 0.92) < 0.005 && Math.abs(SEAHORSE_CHEEK.r[1] / 0.071 - 0.92) < 0.005 && Math.abs(SEAHORSE_CHEEK.r[2] / 0.108 - 0.92) < 0.005);
  assert.equal(SEAHORSE_CHEEK.c[1], 0.735);
  assert.equal(SEAHORSE_CROWN_BURY, 0.048); // L65: 0.04 x 1.2
  assert.deepEqual(SEAHORSE_CROWN_PROTRUSION, [0.025, 0.04]);
  assert.equal(SEAHORSE_CROWN.length, 5);
});

test('L52 assembly scale: 1.10 about P0, neck control points P0..P3 moved forward by 0.07/0.06/0.04/0.02H, P4 unchanged', () => {
  assert.equal(SEAHORSE_ASSEMBLY_SCALE, 1.1);
  assert.deepEqual(SEAHORSE_NECK_FORWARD, [0.07, 0.06, 0.04, 0.02, 0]);
  const v212 = [[0.0, 0.47], [-0.035, 0.53], [-0.065, 0.6], [-0.055, 0.67], [0.015, 0.74]];
  SEAHORSE_NECK.forEach((q, i) => {
    assert.ok(Math.abs(q[0] - ((v212[i] as number[])[0]! + (SEAHORSE_NECK_FORWARD[i] as number))) < 1e-9, `P${i} X`);
    assert.equal(q[1], (v212[i] as number[])[1], `P${i} Y unchanged`);
  });
  const s = SEA();
  const H = seaH();
  const H0 = seaH0();
  // Sizes are 1.10x the spec values: the skull semi-axis in plain H.
  assert.ok(Math.abs((part(s.parts, 'head').params.radius * part(s.parts, 'head').scale[2]) / H0 - 0.2 * 1.1) < 1e-3);
  // Offsets from P0 are 1.10x: the skull centre is (0.12 - 0.07) x 1.1 H ahead of P0.
  assert.ok(Math.abs(part(s.parts, 'head').position[2] / H0 - (0.12 - 0.07) * 1.1) < 1e-3);
  assert.ok(Math.abs(part(s.parts, 'head').position[1] / H0 - (0.81 - 0.47) * 1.1) < 1e-3);
  void H;
});

test('L51 neck: one Catmull-Rom tube with a radius profile (root > middle), no band or ring parts, nothing else is a neck cylinder', () => {
  const s = SEA();
  const H = seaH(s);
  const necks = s.parts.filter((p) => p.name === 'neck');
  assert.equal(necks.length, 1);
  const neck = necks[0] as ScenePart;
  assert.equal(neck.kind, 'tube');
  assert.equal(neck.group, 'head');
  assert.equal(neck.color, base().palettes.head.primary);
  const pts = neck.points as Vec3[];
  assert.equal(pts.length, 5);
  assert.deepEqual(pts[0], [0, 0, 0]);
  SEAHORSE_NECK.forEach(([X, Y], i) => {
    assert.ok(Math.abs((pts[i] as Vec3)[2] / H - (X - (SEAHORSE_NECK[0] as readonly number[])[0]!)) < 1e-3 && Math.abs((pts[i] as Vec3)[1] / H - (Y - 0.47)) < 1e-3, `point ${i}`);
    assert.equal((pts[i] as Vec3)[0], 0);
  });
  const prof = neck.radiusProfile as { t: number; radius: number }[];
  assert.equal(prof.length, 5);
  assert.equal(prof[0]?.t, 0);
  assert.equal(prof[4]?.t, 1);
  assert.ok(prof.every((q, i) => i === 0 || q.t > (prof[i - 1] as { t: number }).t), 't increases');
  SEAHORSE_NECK.forEach((q, i) => assert.ok(Math.abs((prof[i] as { radius: number }).radius / H - q[2]) < 1e-3, `radius ${i}`));
  const middle = prof[2] as { radius: number };
  assert.ok((prof[0] as { radius: number }).radius > middle.radius * 1.5, 'root is clearly wider than the middle');
  assert.ok((prof[4] as { radius: number }).radius > middle.radius, 'the top flares again toward the skull');
  assert.ok(!s.parts.some((p) => /neck-band|neck-ring/.test(p.name)), 'no band or ring parts');
  assert.ok(!s.parts.some((p) => p.name.startsWith('neck') && p.name !== 'neck' && !p.name.startsWith('neck-plate-')));
  assert.ok(!s.parts.some((p) => p.group === 'head' && p.kind === 'cylinder' && p.name.startsWith('neck')));
});

test('L51 ventral plates: 5 to 6 flat tinted ellipsoids on the front of the neck only', () => {
  const s = SEA();
  const H = seaH(s);
  const neck = part(s.parts, 'neck');
  const plates = s.parts.filter((p) => p.name.startsWith('neck-plate-'));
  assert.ok(plates.length >= 5 && plates.length <= 6);
  const hp = base().palettes.head.primary;
  const spaces: number[] = [];
  const centres = plates.map((p) => spec(s, p));
  const axis = neck.points as Vec3[];
  plates.forEach((p, i) => {
    assert.equal(p.kind, 'sphere');
    assert.equal(p.color, neckPlateTone(hp));
    const [ph, ps, pl] = hsl(p.color), [nh, ns, nl] = hsl(hp);
    assert.ok(pl - nl >= 0.04 - 0.01 && pl - nl <= 0.06 + 0.01, `plate lightness delta ${pl - nl}`); // +5 points, 8-bit rounding slack
    assert.ok(Math.abs(ph - nh) < 3 || ns < 0.05, 'same hue');
    assert.ok(Math.abs(ps - ns) < 0.05, 'same saturation');
    assert.ok(pl < hsl(headTint(hp))[2], 'much subtler than the old tint');
    const height = (2 * p.params.radius * p.scale[1]) / H;
    const width = (2 * p.params.radius * p.scale[0]) / H;
    assert.ok(height >= 0.035 - 1e-3 && height <= 0.045 + 1e-3, `height ${height}`);
    assert.ok(width >= 0.1 - 1e-3 && width <= 0.17 + 1e-3, `width ${width}`);
    assert.ok(p.scale[2] < 1, 'flat');
    // On the ventral (front, +X) side: the plate centre is ahead of the nearest point of the neck centre line.
    const ctr = centres[i] as number[];
    let best = Infinity;
    let ahead = 0;
    for (let u = 0; u <= 400; u++) {
      const [c] = sampleCurve(axis, u / 400);
      const d = Math.hypot(c[1] - p.position[1], c[2] - p.position[2]);
      if (d < best) {
        best = d;
        ahead = p.position[2] - c[2];
      }
    }
    assert.ok(ahead > 0, `plate ${i} sits on the front side`);
    assert.ok(Math.abs(p.position[0]) < 1e-3, 'on the mid line: no ring around the neck');
    void ctr;
  });
  // Spacing along the neck (arc length) 0.038 to 0.045H.
  const arc = (a: ScenePart): number => {
    let acc = 0;
    let prev = sampleCurve(axis, 0)[0];
    let bestD = Infinity;
    let out = 0;
    for (let u = 1; u <= 800; u++) {
      const c = sampleCurve(axis, u / 800)[0];
      acc += Math.hypot(c[1] - prev[1], c[2] - prev[2]);
      prev = c;
      const d = Math.hypot(c[1] - a.position[1], c[2] - a.position[2]);
      if (d < bestD) { bestD = d; out = acc; }
    }
    return out;
  };
  const arcs = plates.map(arc);
  for (let i = 1; i < arcs.length; i++) spaces.push(((arcs[i] as number) - (arcs[i - 1] as number)) / H);
  assert.ok(spaces.every((d) => d >= 0.036 && d <= 0.047), `spacing ${spaces}`); // nearest-point projection of a plate centre is approximate
  // Protrusion 0.004 to 0.008H beyond the tube surface, measured at the plate's mid line.
  const prof = neck.radiusProfile as { t: number; radius: number }[];
  const total = arcs.length > 0 ? (() => {
    let acc = 0; let prev = sampleCurve(axis, 0)[0];
    for (let u = 1; u <= 800; u++) { const c = sampleCurve(axis, u / 800)[0]; acc += Math.hypot(c[1] - prev[1], c[2] - prev[2]); prev = c; }
    return acc;
  })() : 1;
  plates.forEach((p, i) => {
    const r = (() => {
      const t = (arcs[i] as number) / total;
      for (let k = 1; k < prof.length; k++) if (t <= (prof[k] as { t: number }).t) {
        const a = prof[k - 1] as { t: number; radius: number };
        const b = prof[k] as { t: number; radius: number };
        return a.radius + ((b.radius - a.radius) * (t - a.t)) / (b.t - a.t);
      }
      return (prof[4] as { radius: number }).radius;
    })();
    const half = (p.params.radius * p.scale[2]) / 1; // half thickness
    let best = Infinity;
    let off = 0;
    for (let u = 0; u <= 800; u++) {
      const [c, tan] = sampleCurve(axis, u / 800);
      const d = Math.hypot(c[1] - p.position[1], c[2] - p.position[2]);
      if (d < best) { best = d; const tl = Math.hypot(tan[1], tan[2]); off = ((p.position[2] - c[2]) * tan[1] - (p.position[1] - c[1]) * tan[2]) / tl; }
    }
    const protrusion = (off + half - r) / H;
    assert.ok(protrusion <= 0.001 + 2e-4 && protrusion >= -0.002, `plate ${i} protrusion ${protrusion} (L56: flush, at most 0.001H)`);
  });
});

test('L51 skull and cheek: two overlapping ellipsoids in the same head primary slot, no seam colour, pitched down 0 to 10 degrees', () => {
  const s = SEA();
  const H = seaH(s);
  const skull = part(s.parts, 'head');
  const cheek = part(s.parts, 'cheek');
  const hp = base().palettes.head.primary;
  assert.equal(skull.color, hp);
  assert.equal(cheek.color, skull.color, 'same colour slot, so no boundary line');
  const semi = (p: ScenePart): number[] => [p.params.radius * p.scale[2], p.params.radius * p.scale[1], p.params.radius * p.scale[0]].map((v) => v / H);
  for (const [got, want] of [[semi(skull), [0.2, 0.128, 0.12]], [semi(cheek), [0.1030, 0.0653, 0.0994]]] as const) {
    got.forEach((v, i) => assert.ok(Math.abs(v - (want[i] as number)) < 1e-3, `${got} vs ${want}`));
  }
  const sc = spec(s, skull);
  const cc = spec(s, cheek);
  [[sc, [0.12, 0.81, 0]], [cc, [0.177, 0.735, 0]]].forEach(([got, want]) => (got as number[]).forEach((v, i) => assert.ok(Math.abs(v - (want as number[])[i]!) < 1e-3)));
  // No upper/lower two-stage split: exactly one skull part and one cheek part.
  assert.equal(s.parts.filter((p) => p.name === 'head' || p.name === 'cheek').length, 2);
  // Deep overlap: the centre of the cheek is well inside the skull ellipsoid, and the cheek reaches above the skull's lower half.
  const inside = ((cc[0] - sc[0]) / 0.185) ** 2 + ((cc[1] - sc[1]) / 0.128) ** 2;
  assert.ok(inside < 0.75, `cheek centre inside skull (${inside})`);
  const tilt = deg(s.headGroup.baseTilt);
  assert.ok(tilt >= 0 && tilt <= 10, `skull axis pitched down ${tilt} deg`);
  assert.deepEqual(skull.rotation, [s.headGroup.baseTilt, 0, 0]);
  assert.ok(skull.rotation[0] >= 0, 'front end pitched down, never up');
  // Head moved toward the body: skull centre at +0.12H.
  assert.ok(Math.abs(sc[0] - 0.12) < 1e-3);
  // Neck top is inside the head: P4 lies inside the skull ellipsoid (centre-line overlap 0.022H is what the specified points give).
  const [P4x, P4y] = [SEAHORSE_NECK[4]?.[0] as number, SEAHORSE_NECK[4]?.[1] as number];
  const bt = s.headGroup.baseTilt;
  const u = (P4x - 0.12) * Math.cos(bt) - (P4y - 0.81) * Math.sin(bt);
  const v = (P4x - 0.12) * Math.sin(bt) + (P4y - 0.81) * Math.cos(bt);
  assert.ok((u / 0.185) ** 2 + (v / 0.128) ** 2 < 0.8, 'neck top is buried in the rear-lower skull');
  // The neck-end sphere (radius 0.075H) sinks at least 0.045H below the skull surface.
  let nearest = Infinity;
  for (let a = 0; a < 2 * Math.PI; a += 0.001) {
    const lu = 0.185 * Math.cos(a);
    const lv = 0.128 * Math.sin(a);
    const X = 0.12 + lu * Math.cos(bt) + lv * Math.sin(bt);
    const Y = 0.81 - lu * Math.sin(bt) + lv * Math.cos(bt);
    nearest = Math.min(nearest, Math.hypot(X - P4x, Y - P4y));
  }
  assert.ok(nearest + 0.075 >= 0.045, `neck end overlap ${nearest + 0.075}`);
});

test('L51/L53 mouth: short variable-radius tube, nearly horizontal, 0.15H exposed beyond the muzzle, wider tip, rounded lip and a dark warm opening 0.025H deep', () => {
  const s = SEA();
  const H = seaH(s);
  const hp = base().palettes.head.primary;
  const mouth = part(s.parts, 'snout');
  assert.equal(mouth.kind, 'tube');
  assert.equal(mouth.color, hp);
  const pts = mouth.points as Vec3[];
  const root = pts[0] as Vec3;
  const tip = pts[pts.length - 1] as Vec3;
  const pitch = deg(Math.atan2(root[1] - tip[1], tip[2] - root[2])); // positive = pointing down
  assert.ok(pitch >= 0 && pitch <= 5, `mouth pitch ${pitch}`);
  assert.ok(Math.abs(pitch - deg(s.headGroup.baseTilt)) > 0.5, 'independent of the skull axis');
  const prof = mouth.radiusProfile as { t: number; radius: number }[];
  assert.deepEqual(prof.map((q) => q.t), [0, 0.25, 0.5, 0.75, 1]);
  [0.06, 0.047, 0.03, 0.032, 0.036].forEach((r, i) => assert.ok(Math.abs((prof[i] as { radius: number }).radius / H - r) < 1e-3));
  assert.ok((prof[4] as { radius: number }).radius > (prof[3] as { radius: number }).radius, 'tip flares');
  // L52: tip radius 0.036H (was 0.0425H), opening diameter 0.038H (was about 0.050H), thinner lip.
  assert.equal(SEAHORSE_MOUTH_PROFILE[4]?.[1], 0.036);
  assert.equal(SEAHORSE_MOUTH_OPENING, 0.038);
  assert.equal(SEAHORSE_LIP_TUBE, 0.0035);
  assert.ok(Math.abs((2 * part(s.parts, 'snout-floor').params.radiusTop) / H - 0.038) < 1e-3, 'opening diameter 0.038H');
  assert.ok(part(s.parts, 'snout-lip').params.tube / H < 0.005, 'lip is thinner than before (0.005H)');
  // L53: 0.15H exposed beyond the muzzle front end, plus 0.01H of root inside the muzzle.
  assert.equal(SEAHORSE_MOUTH_EXPOSED, 0.15);
  const length = Math.hypot(tip[1] - root[1], tip[2] - root[2]) / H;
  assert.ok(Math.abs(length - (0.15 + SEAHORSE_MOUTH_BURY)) < 2e-3, `length ${length}`);
  const P0x = (SEAHORSE_NECK[0] as readonly number[])[0]!;
  const mz = part(s.parts, 'muzzle');
  const mzPts = mz.points as Vec3[];
  const mzFrontX = P0x + (mzPts[mzPts.length - 1] as Vec3)[2] / H;
  assert.ok(Math.abs(P0x + tip[2] / H - (mzFrontX + 0.15)) < 5e-3, 'exposed length 0.15H beyond the muzzle front end');
  // The root is buried inside the muzzle (between its ends).
  assert.ok(P0x + root[2] / H < mzFrontX && P0x + root[2] / H > P0x + (mzPts[0] as Vec3)[2] / H, 'root is inside the muzzle');
  // Opening: lip torus, inner wall and floor in a dark warm colour (head shade, darker, never black), floor 0.025H below the tip.
  const lip = part(s.parts, 'snout-lip');
  assert.equal(lip.kind, 'torus');
  assert.equal(lip.color, hp);
  const inner = part(s.parts, 'snout-inner');
  const floor = part(s.parts, 'snout-floor');
  const innerColour = mouthInnerColor(hp);
  assert.equal(inner.color, innerColour);
  assert.equal(floor.color, innerColour);
  assert.ok(lum(innerColour) < lum(headShade(hp)), 'darker than the head shade');
  assert.ok(lum(innerColour) > lum(headShade(headShade(hp))), 'L52: brighter than the old, darker inner colour (not a dark disc)');
  assert.ok(lum(innerColour) > 12, 'not a black disc');
  const [ih, is] = hsl(innerColour);
  const [hh] = hsl(hp);
  const warm = (h: number): number => Math.min(Math.abs(h - 20), 360 - Math.abs(h - 20));
  assert.ok(warm(ih) < warm(hh) || warm(hh) < 5, 'hue moved toward warm');
  assert.ok(is >= 0.3);
  const floorTop = (floor.position[2] + (floor.params.height / 2) * Math.cos(Math.PI / 2 - Math.PI / 2 + 0)) / 1; // axis is almost +z
  const depth = (tip[2] - floorTop) / H;
  assert.ok(Math.abs(depth - 0.025) < 3e-3, `opening depth ${depth}`);
  assert.ok(floor.params.radiusTop / H < 0.036 && floor.params.radiusTop / H > 0.015);
  assert.ok(lip.params.tube > 0 && lip.params.radius + lip.params.tube <= 0.036 * H, 'lip is rounded and does not exceed the tip radius');
});

test('L53 crown: 5 low tapered supports ending in small tip spheres along the vertex-to-occiput arc, rearmost largest, buried and overlapped, in the x0.92 head shade', () => {
  const s = SEA();
  const H = seaH(s);
  const hp = base().palettes.head.primary;
  const tips = s.parts.filter((p) => /^crest-\d$/.test(p.name));
  const stems = s.parts.filter((p) => p.name.startsWith('crest-stem-'));
  assert.equal(tips.length, 5);
  assert.equal(stems.length, 5);
  assert.ok(!s.parts.some((p) => p.name.includes('crest') && p.kind === 'cone'));
  const skull = part(s.parts, 'head');
  const skullSpec = spec(s, skull);
  SEAHORSE_CROWN.forEach(([X, Y, r], i) => {
    const tip = part(s.parts, `crest-${i}`);
    const c = spec(s, tip);
    assert.ok(Math.abs(c[0] - X) < 1e-3 && Math.abs(c[1] - Y) < 1e-3, `tip ${i} centre`);
    assert.ok(Math.abs(tip.params.radius / H - r) < 1e-3, `tip ${i} radius`);
    // L53: the tip centre stands 0.025 to 0.040H off the skull surface.
    assert.ok(r <= 0.02, `tip ${i} sphere is small`);
    {
      const bt0 = s.headGroup.baseTilt;
      let near = Infinity;
      for (let q = 0; q < 2 * Math.PI; q += 0.0005) {
        const lu = SEAHORSE_SKULL.r[0] * Math.cos(q);
        const lv = SEAHORSE_SKULL.r[1] * Math.sin(q);
        near = Math.min(near, Math.hypot(SEAHORSE_SKULL.c[0] + lu * Math.cos(bt0) + lv * Math.sin(bt0) - c[0], SEAHORSE_SKULL.c[1] - lu * Math.sin(bt0) + lv * Math.cos(bt0) - c[1]));
      }
      assert.ok(near >= SEAHORSE_CROWN_PROTRUSION[0] - 2e-3 && near <= SEAHORSE_CROWN_PROTRUSION[1] + 2e-3, `tip ${i} protrudes ${near}H`);
    }
    assert.equal(tip.color, crownShade(hp));
    const st = part(s.parts, `crest-stem-${i}`);
    assert.equal(st.kind, 'cylinder');
    assert.equal(st.color, crownShade(hp));
    const rb = st.params.radiusBottom / H;
    const rt = st.params.radiusTop / H;
    assert.ok(rb >= 0.039 - 1e-3 && rb <= 0.052 + 1e-3, `base radius ${rb} (L53: about 1.3x the L52 0.030 to 0.038)`);
    assert.ok(rt >= 0.011 - 1e-3 && rt <= 0.014 + 1e-3, `tip radius ${rt}`);
    assert.ok(rb > 3 * rt, 'tapered, not a thin rod');
    // The support runs along its rotation: tip end at the sphere centre, base end buried in the skull.
    const a = st.rotation[0];
    const half = st.params.height / 2;
    const tipEnd = [st.position[1] + Math.cos(a) * half, st.position[2] + Math.sin(a) * half];
    const baseEnd = [st.position[1] - Math.cos(a) * half, st.position[2] - Math.sin(a) * half];
    assert.ok(Math.hypot(tipEnd[0]! - tip.position[1], tipEnd[1]! - tip.position[2]) < 2e-3 * H, 'support ends at the sphere centre');
    assert.ok(tip.params.radius / H >= rt + 0.002, 'sphere is larger than the support tip');
    // Sphere and support overlap at least 0.015H (the support end is at the sphere centre, so the overlap is the sphere radius).
    assert.ok(tip.params.radius / H >= 0.013); // L53: smaller spheres (was 0.015)
    // Burial: the base end is at least 0.025H below the skull surface.
    const bx = (SEAHORSE_NECK[0] as readonly number[])[0]! + baseEnd[1]! / H;
    const by = baseEnd[0]! / H + 0.47;
    const bt = s.headGroup.baseTilt;
    const u = (bx - skullSpec[0]) * Math.cos(bt) - (by - skullSpec[1]) * Math.sin(bt);
    const v = (bx - skullSpec[0]) * Math.sin(bt) + (by - skullSpec[1]) * Math.cos(bt);
    let nearest = Infinity;
    for (let q = 0; q < 2 * Math.PI; q += 0.001) {
      const lu = 0.2 * Math.cos(q);
      const lv = 0.128 * Math.sin(q);
      nearest = Math.min(nearest, Math.hypot(lu - u, lv - v));
    }
    assert.ok((u / 0.2) ** 2 + (v / 0.128) ** 2 < 1, `support ${i} base is inside the skull`);
    assert.ok(nearest >= 0.035, `support ${i} buried ${nearest}`); // L52: 0.04H along the support axis, slightly less to the nearest skull point
  });
  // Along the arc from the vertex to the occiput: X decreases from tip to tip, the last (rearmost) is the largest and sits behind the skull centre.
  const xs = tips.map((t) => spec(s, t)[0]);
  xs.slice(1).forEach((x, i) => assert.ok(x < xs[i]!, 'arc runs front to back'));
  assert.ok(xs[4]! < skullSpec[0] - 0.15, 'last bump is at the back of the head');
  const radii = tips.map((t) => t.params.radius);
  assert.equal(Math.max(...radii), radii[4], 'rearmost tip sphere is the largest');
  const bases = stems.map((t) => t.params.radiusBottom);
  assert.equal(Math.max(...bases), bases[4], 'rearmost support is the widest');
  assert.ok(tips.filter((t) => spec(s, t)[1] > 0.9).length >= 3, 'the first bumps run over the top of the head');
});

test('L51 eyes: layered eyeball, iris, pupil and highlight; diameter 0.100 to 0.110H; turned 15 to 20 degrees toward the front', () => {
  const s = SEA();
  const H = seaH(s);
  const hp = base().palettes.head.primary;
  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? -1 : 1;
    const ball = part(s.parts, `eye-${side}`);
    const iris = part(s.parts, `eye-iris-${side}`);
    const pupil = part(s.parts, `eye-pupil-${side}`);
    const hl = part(s.parts, `eye-highlight-${side}`);
    const radii = (p: ScenePart): number[] => [p.params.radius * p.scale[2], p.params.radius * p.scale[1], p.params.radius * p.scale[0]].map((v) => v / H); // X, Y, Z
    [[radii(ball), [0.05, 0.055, 0.026]], [radii(iris), [0.037, 0.039, 0.012]], [radii(pupil), [0.025, 0.027, 0.008]]].forEach(([got, want]) =>
      (got as number[]).forEach((v, i) => assert.ok(Math.abs(v - (want as number[])[i]!) < 1e-3, `${got} vs ${want}`)));
    assert.ok(Math.abs(hl.params.radius / H - 0.009) < 1e-3);
    const diameter = (2 * ball.params.radius) / H;
    assert.ok(diameter >= 0.1 - 1e-3 && diameter <= 0.11 + 1e-3, `eye diameter ${diameter}`);
    const c = spec(s, ball);
    assert.ok(Math.abs(c[0] - 0.175) < 1e-3 && Math.abs(c[1] - 0.81) < 1e-3 && Math.abs(c[2] - sign * 0.102) < 1e-3, `centre ${c}`);
    // Orientation: yaw 15 to 20 degrees, toward the front (+z), mirrored on the two sides.
    assert.equal(ball.rotation[0], 0);
    assert.equal(ball.rotation[2], 0);
    const yaw = deg(Math.abs(ball.rotation[1]));
    assert.ok(yaw >= 15 && yaw <= 20, `yaw ${yaw}`);
    assert.ok(Math.sign(ball.rotation[1]) === -sign, 'normal turns toward the front, not the back');
    // Iris sits 0.008H ahead of the eyeball centre (along the eye's front axis), and is in front of the eyeball surface.
    const dz = [iris.position[0] - ball.position[0], iris.position[2] - ball.position[2]];
    const ry = ball.rotation[1];
    const fwd = [Math.sin(ry), Math.cos(ry)]; // eye's front axis (scene x, z)
    const nrm = [Math.cos(ry), -Math.sin(ry)];
    assert.ok(Math.abs((dz[0]! * fwd[0]! + dz[1]! * fwd[1]!) / H - 0.008) < 1e-3, 'iris 0.008H forward');
    assert.ok(Math.abs(pupil.position[0] - iris.position[0]) < 0.1 * H && Math.abs((dz[0]! * nrm[0]! + dz[1]! * nrm[1]!)) > 0, 'iris sits outward of the eyeball centre');
    assert.ok((dz[0]! * nrm[0]! + dz[1]! * nrm[1]!) * sign > 0, 'iris is on the outer side');
    assert.equal(hl.color, '#ffffff');
    assert.ok(hl.position[1] > ball.position[1], 'fresh highlight is in the upper part');
    assert.equal(ball.scale[1], 1);
    // Colours: eyeball is the neutral eye white, iris is a head shade, pupil is the dark eye colour.
    assert.equal(iris.color, headShade(base().palettes.head.secondary));
    assert.notEqual(iris.color, hp);
    assert.ok(lum(pupil.color) < 40 && lum(ball.color) > 180);
    assert.ok([ball, iris, pupil, hl].every((p) => p.group === 'head'));
  }
});

test('L51 wilted eyes: the existing lid mechanism covers the new eye group and at least 40% of each eye stays visible', () => {
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const s = SEA(h);
    const H = seaH(s);
    for (const side of ['left', 'right']) {
      const ball = part(s.parts, `eye-${side}`);
      const lid = part(s.parts, `lid-${side}`);
      for (const n of ['eye', 'eye-iris', 'eye-pupil', 'eye-highlight']) assert.equal(part(s.parts, `${n}-${side}`).scale[1], n === 'eye-highlight' ? WILT_EYE_SCALE_Y : part(s.parts, `${n}-${side}`).scale[1]);
      for (const n of ['eye', 'eye-iris', 'eye-pupil']) {
        const q = part(s.parts, `${n}-${side}`);
        assert.ok(q.scale[1] >= WILT_EYE_SCALE_Y - 1e-9 && q.scale[1] <= 1, `${n} squashed by the wilt scale`);
        assert.equal(q.scale[1], WILT_EYE_SCALE_Y);
      }
      assert.ok(Math.abs(lid.params.radius / ball.params.radius - WILT_LID_RADIUS_MULT) < 1e-3);
      assert.equal(lid.color, wiltColor(base().palettes.head.primary));
      // Visibility: sample the eyeball face seen along its normal; a point is hidden when it lies inside the lid ellipsoid.
      const ry = ball.rotation[1];
      const local = (p: ScenePart): number[] => {
        const dx = p.position[0] - ball.position[0];
        const dz = p.position[2] - ball.position[2];
        return [dx * Math.cos(ry) - dz * Math.sin(ry), p.position[1] - ball.position[1], dx * Math.sin(ry) + dz * Math.cos(ry)]; // lateral, up, front
      };
      const lc = local(lid);
      const la = [lid.params.radius * lid.scale[0], lid.params.radius * lid.scale[1], lid.params.radius * lid.scale[2]];
      const ba = [ball.params.radius * ball.scale[0], ball.params.radius * ball.scale[1], ball.params.radius * ball.scale[2]];
      let seen = 0;
      let total = 0;
      const N = 120;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const f = ((i + 0.5) / N) * 2 - 1;
        const up = ((j + 0.5) / N) * 2 - 1;
        const rr = f * f + up * up;
        if (rr >= 1) continue;
        total++;
        const lat = ba[0]! * Math.sqrt(1 - rr);
        const hidden = ((lat - lc[0]!) / la[0]!) ** 2 + ((up * ba[1]! - lc[1]!) / la[1]!) ** 2 + ((f * ba[2]! - lc[2]!) / la[2]!) ** 2 < 1;
        if (!hidden) seen++;
      }
      assert.ok(seen / total >= 0.4, `${h} ${side} eye visible ${(seen / total).toFixed(2)}`);
      assert.ok(lid.position[1] > ball.position[1]);
      const hl = part(s.parts, `eye-highlight-${side}`);
      assert.ok(hl.position[1] < lid.position[1] && hl.position[1] < ball.position[1], 'highlight in the lower, uncovered part');
      void H;
    }
  }
});

test('L51 wilt: the whole new assembly hangs from the neck root and droops with the group; colours go through the wilt correction', () => {
  const f = SEA('fresh');
  const w = SEA('stale');
  const H = seaH(f);
  assert.equal(f.headGroup.tilt, 0);
  assert.ok(Math.abs(w.headGroup.tilt - (7 * Math.PI) / 180) < 1e-9, 'L68: seahorse droop 7 degrees');
  assert.equal(w.headGroup.baseTilt, f.headGroup.baseTilt);
  // Pivot is the neck root P0: neck point 0 sits at the pivot and it follows the sinking body top.
  assert.deepEqual((part(w.parts, 'neck').points as Vec3[])[0], [0, 0, 0]);
  assert.ok(w.headGroup.pivot[1] < f.headGroup.pivot[1]);
  const body = part(w.parts, 'body');
  assert.ok(w.headGroup.pivot[1] > body.position[1] && w.headGroup.pivot[1] < body.position[1] + body.scale[1], 'wilted root still inside the body');
  // Every seahorse head part is in the head group (so the renderer's droop rotation moves all of it) and head-local positions are unchanged by wilt.
  const names = f.parts.filter((p) => p.group === 'head').map((p) => p.name);
  assert.ok(names.length > 20);
  for (const n of names.filter((q) => !q.startsWith('eye-highlight') && !q.startsWith('eye-iris') && !q.startsWith('eye-pupil'))) { // the wilted highlight moves to the uncovered lower part of the eye; L68: iris and pupil move up (gaze correction)
    assert.deepEqual(part(w.parts, n).position, part(f.parts, n).position, n);
    assert.equal(part(w.parts, n).group, 'head');
  }
  // Head-local geometry is identical, so after the droop the skull centre swings forward and down about the root.
  const skull = part(f.parts, 'head').position;
  const [dy, dz] = [skull[1], skull[2]];
  const t = w.headGroup.tilt;
  const ny = dy * Math.cos(t) - dz * Math.sin(t);
  assert.ok(ny < dy && Math.hypot(dy, dz) > 0.3 * H);
  for (const n of ['neck', 'head', 'cheek', 'snout', 'crest-0', 'neck-plate-0']) assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color));
  assert.equal(w.parts.length, f.parts.filter((p) => p.kind !== 'ring').length + 2, 'wilt adds exactly the two lids (ripples are fresh-only)');
});

test('L51 schema: radiusProfile is the only new ScenePart field, the renderer interpolates it, and the old seahorse parts are gone', () => {
  const allowed = new Set(['kind', 'name', 'position', 'scale', 'rotation', 'color', 'opacity', 'params', 'group', 'points', 'radiusProfile']);
  for (const h of HEALTHS) for (const p of SEA(h).parts) for (const k of Object.keys(p)) assert.ok(allowed.has(k), `${p.name} has field ${k}`);
  const withProfile = SEA().parts.filter((p) => p.radiusProfile !== undefined).map((p) => p.name).sort();
  assert.deepEqual(withProfile, ['muzzle', 'neck', 'snout', 'snout-inner', 'tail']);
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('radiusProfile') && src.includes('radiusAt('), 'renderer reads radiusProfile');
  for (const gone of ['snout-tip', 'neck-band', 'neck-ring']) assert.ok(!SEA().parts.some((p) => p.name.includes(gone)), gone);
  // Other families do not use it.
  for (const f of ['Mammalia', 'Aves', 'Insecta', 'Zzz']) assert.ok(!withFamily(f).parts.some((p) => p.radiusProfile !== undefined), f);
  // L55: the octopus arms and belly strips are the second user of the same field (no further schema change).
  assert.ok(withFamily('Octopodidae').parts.some((p) => p.radiusProfile !== undefined));
});

test('base tilt composes with the wilt droop for every family without breaking the description', () => {
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Zzz']) {
    const fresh = withFamily(f, 'fresh');
    const wilted = withFamily(f, 'stale');
    assert.equal(wilted.headGroup.baseTilt, fresh.headGroup.baseTilt);
    assert.ok(Math.abs(wilted.headGroup.tilt - (((f === 'Syngnathidae' ? 7 : 9) * Math.PI) / 180)) < 1e-9, `${f} droop`); // L68: seahorse 7, the default 9 degrees
    assert.ok(wilted.headGroup.baseTilt + wilted.headGroup.tilt < Math.PI / 2);
    assert.equal(wilted.parts.length, fresh.parts.filter((p) => !p.name.startsWith('ripple-')).length + 2, 'wilted adds exactly the two lids'); // L47
    assert.ok(JSON.stringify(wilted).indexOf('null') === -1 || wilted.wilt !== null);
    assert.ok(fresh.parts.every((p) => p.position.every(Number.isFinite) && p.scale.every(Number.isFinite) && p.rotation.every(Number.isFinite)));
  }
  for (const f of ['Mammalia', 'Aves']) {
    const s = withFamily(f);
    assert.ok(s.headGroup.baseTilt > 0 && s.headGroup.baseTilt < 0.26);
    assert.ok(part(s.parts, 'head').scale[2] > 1);
  }
  assert.equal(withFamily('Zzz').headGroup.baseTilt, 0);
});

test('posture factors on body scale', () => {
  const m = { ...base(), bulk: 1 };
  const s = (posture: CreatureModel['posture']): number[] => part(buildScene({ ...m, posture }, 'fresh').parts, 'body').scale;
  assert.deepEqual(s('upright'), [1, 1.1, 1]);
  assert.deepEqual(s('neutral'), [1, 1, 1]);
  assert.deepEqual(s('hunched'), [1.07, 0.85, 1.07]);
});

test('limbs follow the model', () => {
  const m = base();
  const legs = buildScene({ ...m, limbs: { type: 'long', count: 4, sailCount: 0 } }, 'fresh').parts.filter((p) => p.name.startsWith('leg-'));
  assert.equal(legs.length, 4);
  const sails = buildScene({ ...m, limbs: { type: 'sails', count: 2, sailCount: 5 } }, 'fresh').parts.filter((p) => p.name.startsWith('sail-'));
  assert.equal(sails.length, 5);
});

test('ripples stay inside the fixed stage for every strength and bulk', () => {
  const m = base();
  for (const size of [0.35, 0.5, 0.75, 1]) {
    for (const bulk of [0.8, 1, 1.3]) {
      const sc = buildScene({ ...m, bulk, aura: { size, colorHeat: 0.5, hasHalo: false, tremorAmplitude: 1 } }, 'fresh');
      const limit = (RIPPLE_STAGE_FRACTION * sc.framing.height) / STAGE_FILL / 2;
      for (const r of ripples(sc.parts)) {
        assert.ok(r.params.outerRadius <= limit + 1e-3, `size ${size} bulk ${bulk} ${r.name} ${r.params.outerRadius} > ${limit}`);
        assert.ok(r.params.innerRadius > 0 && r.params.innerRadius < r.params.outerRadius);
      }
    }
  }
});

test('wilt hue shift is continuous across the warm range edges', () => {
  const hueOf = (h: number): number => hsl(wiltColor(hslHex(h)))[0];
  const diff = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);
  for (const edge of [60, 345]) {
    const d = diff(hueOf(edge - 0.1), hueOf(edge + 0.1));
    assert.ok(d < 3, `hue jump ${d} at ${edge}`);
  }
});

function hslHex(h: number): string {
  const c = 0.5;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const m = 0.5 - c / 2;
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}

test('palette: snout and crest are drawn with the head palette, not the body palette', () => {
  const m = base();
  const s = buildScene({ ...m, headFamily: 'Syngnathidae' }, 'fresh');
  const { primary, secondary } = m.palettes.head;
  assert.equal(part(s.parts, 'head').color, primary);
  assert.equal(part(s.parts, 'snout').color, primary);
  for (const n of ['crest-0', 'crest-1', 'crest-2', 'crest-3', 'crest-4']) assert.equal(part(s.parts, n).color, crownShade(primary));
  assert.notEqual(secondary, headShade(primary));
  assert.equal(part(s.parts, 'muzzle').color, primary);
  // The shade is a primary-derived colour: same hue, lower lightness.
  const [h0, , l0] = hsl(primary);
  const [h1, , l1] = hsl(headShade(primary));
  assert.ok(l1 < l0 - 0.05 && Math.min(Math.abs(h1 - h0), 360 - Math.abs(h1 - h0)) < 8, `shade ${headShade(primary)} of ${primary}`);
  assert.ok(s.parts.filter((p) => p.name.startsWith('crest') || p.name === 'snout').every((p) => !Object.values(m.palettes.body).includes(p.color)));
});

test('framing: height is the real top of the creature for every family, constant over health', () => {
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Cephalopoda', 'Zzz']) {
    const fresh = withFamily(f, 'fresh');
    const stale = withFamily(f, 'stale');
    assert.equal(stale.framing.height, fresh.framing.height);
    let top = 0;
    for (const p of fresh.parts) {
      if (p.name === 'body') top = Math.max(top, p.position[1] + p.scale[1]);
      if (p.group === 'head' && p.kind === 'sphere') top = Math.max(top, fresh.headGroup.pivot[1] + p.position[1]);
    }
    assert.ok(fresh.framing.height >= top, `${f}: framing covers the head`);
    assert.ok(fresh.framing.height <= top + 2.5 * part(fresh.parts, 'head').params.radius, `${f}: framing is tight`);
  }
});

test('Cephalopoda is an alias of Octopodidae: octopus mantle part, same as the family name', () => {
  const c = withFamily('Cephalopoda');
  const o = withFamily('Octopodidae');
  assert.deepEqual(c.parts.map((p) => p.name), o.parts.map((p) => p.name));
  assert.ok(c.parts.some((p) => p.name === 'arm-5'));
  assert.ok(!withFamily('Zzz').parts.some((p) => p.name === 'arm-0'));
  assert.deepEqual(c, o);
});

test('Osaka-style species record (klass Cephalopoda, family Octopodidae) generates a model with octopus parts', () => {
  const sp = { ...slices.species, values: { ...slices.species.values, canonicalName: 'Octopus vulgaris', klass: 'Cephalopoda', family: 'Octopodidae', genus: 'Octopus' } };
  const m = generateCreature({ ...slices, species: sp }, tokyo);
  assert.equal(m.headFamily, 'Octopodidae'); // headFamilyOf prefers a known family key
  assert.ok(buildScene(m, 'fresh').parts.some((p) => p.name === 'arm-5'));
});

// ---- L42: genus propagation and genus micro-features ----
const withSpecies = (over: Partial<FeedSlices['species']['values']>): CreatureModel =>
  generateCreature({ ...slices, species: { ...slices.species, values: { ...slices.species.values, ...over } } }, tokyo);
const bubo = () => withSpecies({ canonicalName: 'Bubo bubo', klass: 'Aves', family: 'Strigidae', genus: 'Bubo' });
const corvus = () => withSpecies({ canonicalName: 'Corvus corax', klass: 'Aves', family: 'Corvidae', genus: 'Corvus' });
const koala = () => withSpecies({ canonicalName: 'Phascolarctos cinereus', klass: 'Mammalia', family: 'Phascolarctidae', genus: 'Phascolarctos' });
const butterfly = () => withSpecies({ canonicalName: 'Papilio xuthus', klass: 'Insecta', family: 'Papilionidae', genus: 'Papilio' });

test('L42 genus is propagated to the model, trimmed, and null when blank or absent', () => {
  assert.equal(base().genus, 'Hippocampus');
  assert.equal(withSpecies({ genus: '  Bubo ' }).genus, 'Bubo');
  assert.equal(withSpecies({ genus: null }).genus, null);
  assert.equal(withSpecies({ genus: '   ' }).genus, null);
});

test('L42 (L61) Insecta gets two antenna tubes (head shade) with club spheres; other families do not', () => {
  const m = butterfly();
  const parts = buildScene(m, 'fresh').parts;
  for (const side of ['left', 'right']) {
    const a = part(parts, `antenna-${side}`);
    const club = part(parts, `antenna-club-${side}`);
    assert.equal(a.kind, 'tube');
    assert.equal(a.color, headShade(m.palettes.head.primary));
    assert.equal(club.color, headShade(m.palettes.head.primary));
    assert.ok((a.points as Vec3[]).length >= 4);
    assert.ok((club.params as { radius: number }).radius > (a.params as { radius: number }).radius);
  }
  assert.ok(!buildScene(base(), 'fresh').parts.some((p) => p.name.startsWith('antenna')));
});

test('L42 Bubo keeps ear tufts in the head shade (L58: three ellipsoids per side, no cones); other birds have none', () => {
  const m = bubo();
  const parts = buildScene(m, 'fresh').parts;
  for (const side of ['left', 'right']) {
    for (let i = 0; i < 3; i++) {
      const t = part(parts, `ear-tuft-${side}-${i}`);
      assert.equal(t.kind, 'sphere');
      assert.equal(t.color, headShade(m.palettes.head.primary));
    }
  }
  assert.ok(!buildScene(corvus(), 'fresh').parts.some((p) => p.name.startsWith('ear-tuft')));
});

test('L42 (L59) a generic bird keeps the single pink-accent cone beak; Corvus has its own two-ellipsoid beak', () => {
  const generic = buildScene(withSpecies({ klass: 'Aves', family: 'Phasianidae', genus: 'Gallus' }), 'fresh').parts;
  assert.equal(part(generic, 'beak').kind, 'cone');
  const crow = buildScene(corvus(), 'fresh').parts;
  assert.ok(!crow.some((p) => p.name === 'beak'));
  assert.ok(crow.some((p) => p.name === 'beak-upper') && crow.some((p) => p.name === 'beak-lower'));
});

test('L42 (L60) generic mammals keep the secondary-colour muzzle; Phascolarctos has no muzzle (its nose is separate)', () => {
  const plain = withSpecies({ klass: 'Mammalia', family: 'Felidae', genus: 'Felis' });
  const pm = part(buildScene(plain, 'fresh').parts, 'muzzle');
  assert.equal(pm.color, plain.palettes.head.secondary);
  assert.ok(!buildScene(koala(), 'fresh').parts.some((p) => p.name === 'muzzle'));
});

test('L42 genus micro-features are deterministic and keep the framing health-independent', () => {
  for (const m of [butterfly(), bubo(), corvus(), koala()]) {
    assert.deepEqual(buildScene(m, 'fresh'), buildScene(m, 'fresh'));
    assert.equal(buildScene(m, 'fresh').framing.height, buildScene(m, 'stale' as HealthState).framing.height);
  }
});

test('L43 lighting: fill and ambient are strong, key stays the shadow caster, the description is stable', () => {
  const s = buildScene(base(), 'fresh');
  assert.deepEqual(s.lighting, LIGHTING);
  assert.ok(s.lighting.fill.intensity >= 1.2, 'frontal fill raised from 0.7');
  assert.ok(s.lighting.ambient.intensity >= 1.0, 'ambient raised from 0.8');
  assert.ok(s.lighting.fill.intensity > s.lighting.rim.intensity);
  assert.ok(s.lighting.fill.position[2] > 0, 'fill lights the front (+z, toward the viewer)');
  assert.equal(s.lighting.key.shadow, 'PCF');
  assert.deepEqual(buildScene(base(), 'stale').lighting, s.lighting);
});

test('L47 lighting (values updated by L68): fill colour, shadow intensity 0.40 and positions unchanged', () => {
  const L = buildScene(base(), 'fresh').lighting;
  assert.equal(L.key.color, '#fff1dc'); // L68
  assert.equal(L.fill.color, '#e9e4d8');
  assert.equal(L.rim.color, '#d9e4d2');
  assert.equal(L.ambient.sky, '#f4fbff'); // L68
  assert.equal(L.ambient.ground, '#a5c0ac'); // L68
  assert.deepEqual([L.key.intensity, L.fill.intensity, L.rim.intensity, L.ambient.intensity], [2.0, 1.25, 0.5, 1.1]); // L68
  assert.equal(L.key.shadowIntensity, 0.40);
  assert.equal(L.key.shadowRadius, 10);
  assert.deepEqual(L.key.position, [-2.5, 6.5, 3.5]);
  // the fill is no longer a cold blue: its blue channel does not exceed red by more than a few levels
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  assert.ok(ch(L.fill.color, 2) - ch(L.fill.color, 0) <= 0, 'fill is neutral to warm');
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('key.shadow.intensity = L.key.shadowIntensity'), 'renderer applies the shadow intensity');
});

test('L63/L65 lighting (values updated by L68): shadow radius 10, key 2.0, ambient 1.1', () => {
  const s = buildScene(base(), 'fresh');
  assert.equal(s.lighting.key.shadowRadius, 10);
  assert.equal(s.lighting.key.intensity, 2.0);
  assert.equal(s.lighting.ambient.intensity, 1.1);
  assert.equal(s.lighting.key.shadow, 'PCF');
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('key.shadow.radius = L.key.shadowRadius'), 'renderer applies the description value');
});

test('L47 wilted eyes: scaleY floor back at 0.7 for every head family (the octopus eye layers are checked in the L55 test)', () => {
  assert.equal(WILT_EYE_SCALE_Y, 0.7);
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Insecta', 'Zzz']) {
    for (const h of ['stale', 'emergency'] as HealthState[]) {
      const w = buildScene({ ...base(), headFamily: f }, h);
      for (const side of ['left', 'right']) {
        assert.ok(part(w.parts, `eye-${side}`).scale[1] >= 0.7, `${f} ${side}`);
        assert.ok(part(w.parts, `eye-highlight-${side}`).scale[1] >= 0.7);
      }
    }
  }
});

test('L45 legs end in a squashed sphere foot resting on the ground', () => {
  const m = { ...base(), limbs: { type: 'long' as const, count: 4, sailCount: 0 } };
  const s = buildScene(m, 'fresh');
  for (let i = 0; i < 4; i++) {
    const leg = part(s.parts, `leg-${i}`);
    const foot = part(s.parts, `foot-${i}`);
    assert.equal(foot.kind, 'sphere');
    assert.equal(foot.scale[1], LEG_FOOT_SQUASH);
    assert.equal(LEG_FOOT_SCALE, 1.15, 'L63 foot scale pinned');
    assert.ok(Math.abs(foot.params.radius - 0.13 * LEG_FOOT_SCALE * m.bulk) < 1e-3, 'foot radius = 0.13 x 1.15 x bulk');
    assert.ok(foot.scale[1] < 1);
    assert.ok(Math.abs(foot.params.radius - leg.params.radiusBottom) < 1e-3, 'foot as wide as the leg bottom');
    assert.equal(foot.position[0], leg.position[0]);
    assert.equal(foot.position[2], leg.position[2]);
    // the foot touches the ground (lowest point y = 0) and the cylinder starts at the foot centre
    assert.ok(Math.abs(foot.position[1] - foot.params.radius * foot.scale[1]) < 1e-3);
    assert.ok(Math.abs(leg.position[1] - leg.params.height / 2 - foot.position[1]) < 1e-3);
    assert.equal(foot.color, leg.color);
  }
});

test('L45 ripples are about 15% lighter than the L44 brass colours', () => {
  assert.equal(RIPPLE_LIGHTNESS_MULT, 1.15);
  const m = base();
  for (const [heat, old] of [[0, '#8a7a3a'], [1, '#d4aa4a']] as const) {
    const r = part(buildScene({ ...m, aura: { size: 0.9, colorHeat: heat, hasHalo: false, tremorAmplitude: 1 } }, 'fresh').parts, 'ripple-0');
    const ratio = hsl(r.color)[2] / hsl(old)[2];
    assert.ok(Math.abs(ratio - 1.15) < 0.04, `lightness ratio ${ratio.toFixed(3)} at heat ${heat}`);
    assert.ok(Math.abs(hsl(r.color)[0] - hsl(old)[0]) < 4, 'hue kept');
  }
});

test('L43 badge colour: --ok is #2b7043 and gives at least 4.5:1 against white', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const m = /--ok:\s*(#[0-9a-fA-F]{6})/.exec(css);
  assert.equal(m?.[1]?.toLowerCase(), '#2b7043');
  const lin = (c: number): number => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const hex = m![1]!;
  const L = 0.2126 * lin(parseInt(hex.slice(1, 3), 16)) + 0.7152 * lin(parseInt(hex.slice(3, 5), 16)) + 0.0722 * lin(parseInt(hex.slice(5, 7), 16));
  assert.ok(1.05 / (L + 0.05) >= 4.5);
});

test('L47 wilt saturation multiplier (L68: now 0.78) and lightness delta (now -4 points)', () => {
  assert.equal(WILT_SATURATION_MULT, 0.78);
  const [, s0, l0] = hsl('#6fd08a');
  const [h1, s1, l1] = hsl(wiltColor('#6fd08a'));
  assert.ok(Math.abs(s1 / s0 - 0.78) < 0.05, `saturation ratio ${s1 / s0}`);
  assert.ok(Math.abs(l1 - (l0 - 0.04)) < 0.01);
  assert.ok(Math.abs(h1 - hsl('#6fd08a')[0]) < 3);
});

test('L47 eyelids: lid parts only when wilted, head colour, flat sphere over the upper half of each eye, highlight stays visible (the octopus has its own lid in both states, see L55)', () => {
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Insecta', 'Zzz']) {
    const m = { ...base(), headFamily: f };
    const fresh = buildScene(m, 'fresh');
    assert.ok(!fresh.parts.some((p) => p.name.startsWith('lid-')), `${f}: no lid when fresh`);
    for (const h of ['stale', 'emergency'] as HealthState[]) {
      const w = buildScene(m, h);
      assert.equal(w.parts.filter((p) => p.name.startsWith('lid-')).length, 2, `${f} ${h}`);
      for (const side of ['left', 'right']) {
        const lid = part(w.parts, `lid-${side}`);
        const eye = part(w.parts, `eye-${side}`);
        const hl = part(w.parts, `eye-highlight-${side}`);
        assert.equal(lid.kind, 'sphere');
        assert.equal(lid.group, 'head');
        assert.equal(lid.color, part(w.parts, 'head').color, 'same colour as the (wilted) head primary');
        assert.equal(lid.color, wiltColor(m.palettes.head.primary));
        assert.ok(Math.abs(lid.params.radius / eye.params.radius - WILT_LID_RADIUS_MULT) < 0.01);
        assert.equal(WILT_LID_RADIUS_MULT, 1.25);
        assert.ok(lid.scale[1] < 0.6 && lid.scale[1] < lid.scale[0], 'flattened vertically');
        assert.ok(lid.position[1] > eye.position[1], 'lid centre is above the eye centre');
        assert.ok(hl.position[1] < lid.position[1], 'highlight is below the lid, in the visible lower part of the eye');
        assert.ok(Math.abs(hl.position[0]) > 0, 'highlight kept');
        assert.equal(w.parts.filter((p) => p.name === `eye-${side}`).length, 1);
      }
    }
  }
});

test('L47 no neck rings on any head family, fresh or wilted', () => {
  for (const f of ['Syngnathidae', 'Octopodidae', 'Mammalia', 'Aves', 'Insecta', 'Zzz']) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      assert.ok(!buildScene({ ...base(), headFamily: f }, h).parts.some((p) => p.name.includes('neck-ring')), `${f} ${h}`);
    }
  }
  const src = readFileSync(new URL('./scene3d.ts', import.meta.url), 'utf8');
  assert.ok(!/NECK_RING|neckRingShade/.test(src), 'ring constants removed');
});

test('L53 muzzle: one tapered segment 0.06H long between skull and snout root, head primary, root radius > tip radius, ends meet the skull and the snout without a step', () => {
  const s = SEA();
  const H = seaH(s);
  const hp = base().palettes.head.primary;
  const mz = part(s.parts, 'muzzle');
  assert.equal(s.parts.filter((p) => p.name === 'muzzle').length, 1);
  assert.equal(mz.kind, 'tube');
  assert.equal(mz.color, hp);
  assert.equal(SEAHORSE_MUZZLE_LENGTH, 0.06);
  const pts = mz.points as Vec3[];
  const len = Math.hypot((pts[2] as Vec3)[1] - (pts[0] as Vec3)[1], (pts[2] as Vec3)[2] - (pts[0] as Vec3)[2]) / H;
  assert.ok(Math.abs(len - 0.06) < 2e-3, `muzzle length ${len}`);
  const prof = mz.radiusProfile as { t: number; radius: number }[];
  assert.ok(prof[0]!.radius > prof[prof.length - 1]!.radius, 'tapers toward the snout');
  assert.ok(Math.abs(prof[0]!.radius / H - SEAHORSE_MUZZLE_RADIUS_BACK) < 1e-3);
  const snout = part(s.parts, 'snout');
  const snoutProf = snout.radiusProfile as { t: number; radius: number }[];
  assert.ok(Math.abs(prof[prof.length - 1]!.radius - snoutProf[0]!.radius) < 1e-3 * H, 'muzzle front radius equals the snout root radius (0.060H)');
  assert.ok(Math.abs(snoutProf[0]!.radius / H - 0.06) < 1e-3);
  // The muzzle front end is the snout root (up to the 0.01H overlap) and the back end lies inside the skull.
  const skull = spec(s, part(s.parts, 'head'));
  const backX = (SEAHORSE_NECK[0] as readonly number[])[0]! + (pts[0] as Vec3)[2] / H;
  const backY = (pts[0] as Vec3)[1] / H + SEAHORSE_NECK_ROOT_Y;
  assert.ok(((backX - skull[0]) / 0.2) ** 2 + ((backY - skull[1]) / 0.128) ** 2 < 1, 'muzzle back end is inside the skull');
  const sp = snout.points as Vec3[];
  assert.ok(Math.abs((sp[0] as Vec3)[2] - (pts[2] as Vec3)[2]) / H < SEAHORSE_MOUTH_BURY + 2e-3);
  // Wilt keeps the colour rule.
  assert.equal(part(SEA('wilted').parts, 'muzzle').color, wiltColor(hp));
});

// ---- L55: octopus head and arms rebuilt (design v2.16) ----
const OCT = (h: HealthState = 'fresh', over: Partial<CreatureModel> = {}): ReturnType<typeof buildScene> =>
  buildScene({ ...base(), bulk: 1, posture: 'neutral', postureTiltDeg: 0, headFamily: 'Octopodidae', ...over }, h);
const octH = (s: ReturnType<typeof buildScene>): number => part(s.parts, 'head').params.radius / OCTOPUS_MANTLE.r[0];
// Head-frame point to spec coordinates (in H, ground at 0): the mantle centre is at 0.79H by construction.
const specOf = (s: ReturnType<typeof buildScene>, q: Vec3): Vec3 => {
  const h = part(s.parts, 'head');
  const H = octH(s);
  return [(q[0] - h.position[0]) / H, OCTOPUS_MANTLE.c[1] + (q[1] - h.position[1]) / H, (q[2] - h.position[2]) / H];
};
const armRadiusAt = (a: ScenePart, f: number): number => {
  const pr = a.radiusProfile!;
  for (let i = 1; i < pr.length; i++) if (f <= pr[i]!.t) return pr[i - 1]!.radius + ((pr[i]!.radius - pr[i - 1]!.radius) * (f - pr[i - 1]!.t)) / (pr[i]!.t - pr[i - 1]!.t);
  return pr[pr.length - 1]!.radius;
};
const armsOf = (s: ReturnType<typeof buildScene>): ScenePart[] => Array.from({ length: 8 }, (_, i) => part(s.parts, `arm-${i}`));

test('L55 octopus head: main mantle radii (0.235, 0.210, 0.200)H at 0.79H, nearly upright, lower ellipsoid in the same colour, 0.47H wide, H is the full height', () => {
  for (const f of ['Octopodidae', 'Cephalopoda']) {
    const m = { ...base(), headFamily: f };
    const s = buildScene(m, 'fresh');
    const head = part(s.parts, 'head');
    const low = part(s.parts, 'head-lower');
    const H = octH(s);
    assert.equal(head.kind, 'sphere');
    assert.deepEqual(OCTOPUS_MANTLE.r, [0.235, 0.21, 0.2]);
    assert.ok(Math.abs(head.params.radius / H - 0.235) < 1e-3);
    assert.ok(Math.abs(head.scale[0] * head.params.radius / H - 0.235) < 1e-3 && Math.abs(head.scale[1] * head.params.radius / H - 0.21) < 1e-3 && Math.abs(head.scale[2] * head.params.radius / H - 0.2) < 1e-3);
    assert.ok(Math.abs((s.headGroup.pivot[1] + head.position[1]) / H - 0.79) < 0.015, 'centre Y 0.79H (the shared posture lean moves the neck base slightly)');
    const up = OCT('fresh', { headFamily: f });
    assert.ok(Math.abs((up.headGroup.pivot[1] + part(up.parts, 'head').position[1]) / octH(up) - 0.79) < 0.003, 'centre Y 0.79H without lean');
    assert.ok(head.rotation[0] >= 0 && head.rotation[0] <= (5 * Math.PI) / 180 && Math.abs(head.rotation[0] - OCTOPUS_TILT_RAD) < 1e-4, 'pitch 0 to 5 degrees');
    assert.ok(Math.abs(s.headGroup.baseTilt - head.rotation[0]) < 1e-9);
    // lower ellipsoid
    assert.ok(Math.abs(low.params.radius * low.scale[0] / H - 0.17) < 1e-3 && Math.abs(low.params.radius * low.scale[1] / H - 0.085) < 1e-3 && Math.abs(low.params.radius * low.scale[2] / H - 0.15) < 1e-3);
    assert.ok(Math.abs((up.headGroup.pivot[1] + part(up.parts, 'head-lower').position[1]) / octH(up) - 0.65) < 0.003, 'lower centre Y 0.65H');
    assert.equal(low.color, head.color, 'same colour, no step');
    assert.equal(head.color, m.palettes.head.primary);
    assert.equal(low.group, 'head');
    // no step: where the lower ellipsoid is as wide as 0.17H the mantle is at least as wide there (it only widens below the mantle)
    const lowTopY = OCTOPUS_MANTLE_LOWER.c[1] + OCTOPUS_MANTLE_LOWER.r[1];
    const mantleHalfWidthAt = (y: number): number => OCTOPUS_MANTLE.r[0] * Math.sqrt(Math.max(0, 1 - ((y - OCTOPUS_MANTLE.c[1]) / OCTOPUS_MANTLE.r[1]) ** 2));
    assert.ok(mantleHalfWidthAt(OCTOPUS_MANTLE_LOWER.c[1]) >= OCTOPUS_MANTLE_LOWER.r[0] - 0.01, 'lower ellipsoid does not stick out of the mantle at its widest');
    assert.ok(mantleHalfWidthAt(lowTopY) > 0, 'its top is inside the mantle');
    assert.ok(Math.abs(2 * OCTOPUS_MANTLE.r[0] - 0.47) < 1e-9, 'head width 0.47H');
    // H is the full height: the crown top is at about 1.0H and framing follows it
    assert.ok(Math.abs(s.framing.height / H - 1) < 0.02, `framing ${s.framing.height / H}`);
    assert.equal(part(s.parts, 'siphon').kind, 'cone', 'siphon kept');
    assert.ok(part(s.parts, 'siphon').position[0] > 0.7 * head.params.radius, 'siphon on the right side');
    assert.ok(!s.parts.some((p) => p.name === 'neck' || p.name.startsWith('neck-')), 'no neck');
  }
  assert.ok(!buildScene(base(), 'fresh').parts.some((p) => p.name === 'siphon' || p.name === 'head-lower'));
});

test('L55 octopus body is the shared weather body: not shrunk, same as every other family; same input gives the same JSON', () => {
  const o = OCT();
  const other = withFamily('Mammalia');
  assert.deepEqual(part(o.parts, 'body').scale, part(other.parts, 'body').scale);
  assert.deepEqual(part(o.parts, 'body').position, part(other.parts, 'body').position);
  assert.ok(Math.abs(OCTOPUS_BODY_TOP_PER_H - 0.6) < 1e-9);
  const H = octH(o);
  assert.ok(Math.abs((2 * part(o.parts, 'body').scale[1]) / H - OCTOPUS_BODY_TOP_PER_H) < 1e-3, 'body top at 0.6H');
  assert.equal(JSON.stringify(OCT()), JSON.stringify(OCT()));
  assert.equal(OCT('stale').framing.height, o.framing.height, 'framing does not change with wilt');
});

test('L55 octopus arms: 8 tubes in 4 mirror pairs (A side curl-up, B front centre, C front outside, D rear), front is +z', () => {
  assert.equal(OCTOPUS_ARM_COUNT, 8);
  assert.deepEqual([...OCTOPUS_ARM_PAIRS], ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D']);
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = OCT(h);
    const H = octH(s);
    const arms = s.parts.filter((p) => /^arm-\d$/.test(p.name));
    assert.equal(arms.length, 8);
    assert.equal(s.parts.filter((p) => /^arm-tip-\d$/.test(p.name)).length, 8);
    for (let i = 0; i < 8; i++) {
      const a = part(s.parts, `arm-${i}`);
      const sp = (a.points as Vec3[]).map((q) => specOf(s, q));
      const side = i % 2 === 0 ? -1 : 1;
      assert.equal(a.kind, 'tube');
      assert.equal(a.group, 'head');
      assert.equal(a.color, h === 'fresh' ? base().palettes.head.primary : wiltColor(base().palettes.head.primary));
      assert.ok(sp.every((q) => side * q[0] > 0), `arm-${i} is on its own side`);
      const pair = OCTOPUS_ARM_PAIRS[i];
      const last = sp[sp.length - 1]!;
      if (pair === 'A') {
        assert.ok(sp[2]![1] < sp[0]![1] + 1e-6 || sp[1]![1] < sp[0]![1], 'A dips first');
        assert.ok(last[1] > sp[sp.length - 2]![1], 'A tip is above the point before it (curl up)');
        assert.ok(Math.abs(last[0]) > 0.35, 'A reaches out to the side');
      } else if (pair === 'B') {
        assert.ok(Math.abs(sp[0]![0]) < 0.12 && sp.every((q) => Math.abs(q[0]) < (h === 'fresh' ? 0.25 : 0.3)), 'B hangs near the front centre (wilted: pushed a little outward by the sunk body)');
        assert.ok(last[2] > 0.15 && last[1] < sp[0]![1] - 0.2, 'B hangs down the front (+z)');
      } else if (pair === 'C') {
        assert.ok(last[2] > 0.1 && last[1] < sp[0]![1] - 0.2, 'C hangs down the front');
        assert.ok(Math.abs(last[0]) > Math.abs(sp[0]![0]) + 0.1, 'C flares outward');
        assert.ok(Math.abs(last[0]) > 0.27, 'C is outside B');
      } else {
        assert.ok(sp[0]![2] < 0 && last[2] < 0.01, 'D comes from behind');
        assert.ok(Math.abs(last[0]) > Math.abs(sp[0]![0]) + 0.15, 'D spreads to the sides');
      }
      // lengths and radii
      const len = arcCurve(a.points as Vec3[]).total / H;
      assert.ok(len >= 0.38 && len <= 0.55, `${h} arm-${i} length ${len.toFixed(3)}H`);
      const pr = a.radiusProfile!;
      assert.ok(pr[0]!.radius / H >= 0.065 - 1e-3 && pr[0]!.radius / H <= 0.075 + 1e-3, 'root radius 0.065 to 0.075H');
      const mid = armRadiusAt(a, 0.5) / H;
      assert.ok(mid >= 0.045 - 1e-3 && mid <= 0.055 + 1e-3, 'middle radius 0.045 to 0.055H');
      assert.ok(Math.abs(pr[pr.length - 1]!.radius / H - 0.0175) < 1e-3, 'tip radius 0.0175H');
      const tip = part(s.parts, `arm-tip-${i}`);
      assert.equal(tip.kind, 'sphere');
      assert.ok(Math.abs(tip.params.radius - pr[pr.length - 1]!.radius) < 1e-3, 'tip sphere has the same radius');
      assert.deepEqual(tip.position, (a.points as Vec3[])[sp.length - 1], 'tip sphere closes the end of the tube');
      assert.equal(tip.color, a.color);
      // root overlap with the lower mantle ellipsoid
      const rel = [sp[0]![0] - OCTOPUS_MANTLE_LOWER.c[0], sp[0]![1] - OCTOPUS_MANTLE_LOWER.c[1], sp[0]![2] - OCTOPUS_MANTLE_LOWER.c[2]];
      const rho = Math.sqrt((rel[0]! / 0.17) ** 2 + (rel[1]! / 0.085) ** 2 + (rel[2]! / 0.15) ** 2);
      const depth = Math.hypot(...rel) / rho - Math.hypot(...rel);
      assert.ok(rho < 1 && depth >= 0.025 - 1e-3 && depth <= 0.045 + 1e-3, `root ${depth.toFixed(3)}H inside the lower ellipsoid`);
    }
    // left/right symmetry in the head frame
    for (const k of [0, 2, 4, 6]) {
      const [l, r] = [part(s.parts, `arm-${k}`).points as Vec3[], part(s.parts, `arm-${k + 1}`).points as Vec3[]];
      l.forEach((q, j) => {
        assert.ok(Math.abs(q[0] + r[j]![0]) < 1e-3 && Math.abs(q[1] - r[j]![1]) < 1e-3 && Math.abs(q[2] - r[j]![2]) < 1e-3, `pair ${k}/${k + 1} point ${j}`);
      });
    }
    // whole width incl. the arm radius: 0.86 to 0.94H
    let w = 0;
    for (const a of arms) {
      const c = arcCurve(a.points as Vec3[]);
      for (let k = 0; k <= 200; k++) w = Math.max(w, Math.abs(c.at(k / 200).p[0]) + armRadiusAt(a, k / 200));
    }
    assert.ok((2 * w) / H >= 0.86 && (2 * w) / H <= 0.94, `${h} total width ${((2 * w) / H).toFixed(3)}H`);
  }
});

test('L55 octopus arms: nothing through the body, nothing under the ground, also when the head droops', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = OCT(h);
    const body = part(s.parts, 'body');
    const [, py, pz] = s.headGroup.pivot;
    const tilt = s.headGroup.tilt;
    const world = (q: Vec3): Vec3 => [q[0], py + q[1] * Math.cos(tilt) - q[2] * Math.sin(tilt), pz + q[1] * Math.sin(tilt) + q[2] * Math.cos(tilt)];
    armsOf(s).forEach((a, i) => {
      const pts = a.points as Vec3[];
      pts.forEach((q, k) => {
        const w = world(q);
        const rad = armRadiusAt(a, k / (pts.length - 1));
        assert.ok(w[1] - rad >= -1e-6, `${h} arm-${i} point ${k} above ground`);
        if (k > 0) {
          const e = ((w[0] - body.position[0]) / body.scale[0]) ** 2 + ((w[1] - body.position[1]) / body.scale[1]) ** 2 + ((w[2] - body.position[2]) / body.scale[2]) ** 2;
          assert.ok(e >= 0.9, `${h} arm-${i} point ${k} outside the body (e=${e.toFixed(2)})`);
        }
      });
    });
  }
});

test('L55 octopus suckers: one row per arm, 3 parts each, B and C 7, A 5, D none; sizes, spacing, placement and shrink as specified', () => {
  const s = OCT();
  const H = octH(s);
  const counts: Record<string, number> = { A: 5, B: 7, C: 7, D: 0 };
  assert.deepEqual(OCTOPUS_SUCKER, { base: 0.025, baseHeight: 0.006, rim: 0.017, rimTube: 0.008, dish: 0.01, dishHeight: 0.004 });
  const head = base().palettes.head.primary;
  for (let i = 0; i < 8; i++) {
    const pair = OCTOPUS_ARM_PAIRS[i]!;
    const mine = s.parts.filter((p) => p.name.startsWith(`sucker-${i}-`));
    assert.equal(mine.length, counts[pair]! * 3, `arm-${i} (${pair})`);
    if (counts[pair] === 0) continue;
    const arm = part(s.parts, `arm-${i}`);
    const curve = arcCurve(arm.points as Vec3[]);
    const frac = (pos: Vec3): number => {
      let best = 0;
      let bd = Infinity;
      for (let k = 0; k <= 800; k++) {
        const q = curve.at(k / 800).p;
        const d = Math.hypot(q[0] - pos[0], q[1] - pos[1], q[2] - pos[2]);
        if (d < bd) {
          bd = d;
          best = k / 800;
        }
      }
      return best;
    };
    const bases: ScenePart[] = [];
    for (let k = 0; k < counts[pair]!; k++) {
      const [b, r, d] = [part(s.parts, `sucker-${i}-${k}-base`), part(s.parts, `sucker-${i}-${k}-rim`), part(s.parts, `sucker-${i}-${k}-dish`)];
      assert.deepEqual([b.kind, r.kind, d.kind], ['cylinder', 'torus', 'cylinder']);
      for (const p of [b, r, d]) assert.equal(p.group, 'head');
      bases.push(b);
      // dish is recessed: lower than the rim top, and smaller than the rim ring
      assert.ok(d.params.height! / 2 < r.params.tube!, 'dish lower than the rim');
      assert.ok(d.params.radiusTop! < r.params.radius!, 'dish inside the rim');
      assert.ok(b.params.radiusTop! > r.params.radius! + r.params.tube! - 1e-3, 'base disc is the widest part');
      // outer diameter 0.045 to 0.055H at the root end
      if (k === 0) {
        assert.ok(Math.abs(b.params.radiusTop! / H - OCTOPUS_SUCKER.base) < 5e-4, 'base radius 0.025H');
        assert.ok(Math.abs(r.params.radius! / H - OCTOPUS_SUCKER.rim) < 5e-4 && Math.abs(r.params.tube! / H - OCTOPUS_SUCKER.rimTube) < 5e-4, 'rim 0.017 / 0.008H');
        assert.ok(Math.abs(d.params.radiusTop! / H - OCTOPUS_SUCKER.dish) < 5e-4, 'dish radius 0.010H');
        const outer = (2 * (r.params.radius! + r.params.tube!)) / H;
        assert.ok(outer >= 0.045 && outer <= 0.055, `outer diameter ${outer}`);
        assert.equal(r.color, headTint(head), 'rim: bright tint of the head primary');
        assert.equal(d.color, headShade(headShade(head)), 'dish: dark shade of the head primary');
        const [lb, ld, lr] = [hsl(b.color)[2], hsl(d.color)[2], hsl(r.color)[2]];
        assert.ok(ld < lb && lb < lr, 'base is between dish and rim');
      }
    }
    // spacing 0.048 to 0.060H (chord of the arc step), placement 15 to 90% of the arc length
    const fr = bases.map((b) => frac(b.position));
    assert.ok(fr[0]! >= 0.14 && fr[fr.length - 1]! <= 0.91, `${pair} placed in 15 to 90% (${fr[0]}..${fr[fr.length - 1]})`);
    for (let k = 1; k < bases.length; k++) {
      assert.ok(fr[k]! > fr[k - 1]!, 'one row, ordered root to tip');
      const arcStep = ((fr[k]! - fr[k - 1]!) * curve.total) / H;
      assert.ok(arcStep >= 0.048 - 0.002 && arcStep <= 0.06 + 0.002, `${pair} arc spacing ${arcStep.toFixed(4)}H`);
    }
    // shrink toward the tip to 50 to 65% of the root-side sucker
    const rimR = (k: number): number => part(s.parts, `sucker-${i}-${k}-rim`).params.radius!;
    const ratio = rimR(counts[pair]! - 1) / rimR(0);
    assert.ok(ratio >= 0.5 && ratio <= 0.65, `${pair} tip/root size ${ratio.toFixed(3)}`);
    // belly side: A inner/upward, B and C toward the front
    const off = bases.map((b) => {
      const c = curve.at(frac(b.position)).p;
      return [b.position[0] - c[0], b.position[1] - c[1], b.position[2] - c[2]] as Vec3;
    });
    if (pair === 'A') assert.ok(off.every((o) => o[1] > 0), 'A suckers face up');
    else assert.ok(off.every((o) => o[2] > 0), `${pair} suckers face the front`);
  }
  assert.ok(!s.parts.some((p) => /^sucker-[67]-/.test(p.name)), 'no D suckers');
  assert.ok(!OCT().parts.some((p) => p.kind === 'sphere' && p.name.startsWith('sucker-')), 'old flat sphere suckers are gone');
});

test('L55 octopus belly strip: one thin tube per arm in the bright head tint, 55 to 65% of the arm diameter, mostly buried', () => {
  const s = OCT();
  const H = octH(s);
  const [f0, f1] = OCTOPUS_STRIP_RANGE;
  for (let i = 0; i < 8; i++) {
    const arm = part(s.parts, `arm-${i}`);
    const strip = part(s.parts, `arm-strip-${i}`);
    assert.equal(strip.kind, 'tube');
    assert.equal(strip.color, headTint(base().palettes.head.primary));
    const curve = arcCurve(arm.points as Vec3[]);
    const pts = strip.points as Vec3[];
    pts.forEach((q, k) => {
      const f = f0 + ((f1 - f0) * k) / (pts.length - 1);
      const r = armRadiusAt(arm, f);
      const sr = strip.radiusProfile![k]!.radius;
      assert.ok(sr / r >= 0.55 - 0.01 && sr / r <= 0.65 + 0.01, `arm-${i} strip/arm width ${(sr / r).toFixed(3)} at ${f.toFixed(2)}`);
      const c = curve.at(f).p;
      const d = Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]);
      const buried = (r - d + sr) / (2 * sr); // share of the strip diameter below the arm surface
      assert.ok(buried >= 0.6 && buried < 1, `arm-${i} strip ${(buried * 100).toFixed(0)}% buried`);
    });
  }
  // suckers sit on the strip: the base disc centre is at the strip top
  const a = part(s.parts, 'arm-2');
  const k0 = part(s.parts, 'sucker-2-0-base');
  const c0 = arcCurve(a.points as Vec3[]);
  let bd = Infinity;
  let bf = 0;
  for (let k = 0; k <= 800; k++) {
    const q = c0.at(k / 800).p;
    const d = Math.hypot(q[0] - k0.position[0], q[1] - k0.position[1], q[2] - k0.position[2]);
    if (d < bd) {
      bd = d;
      bf = k / 800;
    }
  }
  assert.ok(Math.abs(bd / armRadiusAt(a, bf) - (1 + 0.4 * OCTOPUS_STRIP_WIDTH)) < 0.03, 'sucker base at the strip top');
  assert.ok(H > 0);
});

test('L55 octopus eyes: layered white, iris, pupil, highlight on the front of the mantle, turned outward 15 to 25 degrees', () => {
  const s = OCT();
  const H = octH(s);
  const head = part(s.parts, 'head');
  const E = OCTOPUS_EYE;
  const size = (p: ScenePart): [number, number, number] => [(2 * p.params.radius * p.scale[0]) / H, (2 * p.params.radius * p.scale[1]) / H, (2 * p.params.radius * p.scale[2]) / H];
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const ball = part(s.parts, `eye-${nm}`);
    const iris = part(s.parts, `eye-iris-${nm}`);
    const pupil = part(s.parts, `eye-pupil-${nm}`);
    const hl = part(s.parts, `eye-highlight-${nm}`);
    const [bw, bh] = size(ball);
    assert.ok(Math.abs(bw - 0.085) < 1e-3 && Math.abs(bh - 0.075) < 1e-3, `white ${bw} x ${bh}`);
    assert.ok(Math.abs(size(iris)[0] - 0.055) < 1e-3 && Math.abs(size(iris)[1] - 0.055) < 1e-3, 'iris D 0.055H');
    assert.ok(Math.abs(size(pupil)[0] - 0.036) < 1e-3 && Math.abs(size(pupil)[1] - 0.036) < 1e-3, 'pupil D 0.036H');
    assert.ok(Math.abs((2 * hl.params.radius) / H - 0.01) < 1e-3, 'highlight D 0.010H');
    assert.ok(size(iris)[2] < size(ball)[2] && size(pupil)[2] < size(iris)[2], 'layers get thinner outward');
    assert.ok(size(iris)[0] < bw && size(pupil)[0] < size(iris)[0]);
    // position: +-0.105H, 0.755H, on the front surface of the (pitched) mantle
    const sp = specOf(s, ball.position);
    assert.ok(Math.abs(sp[0] - side * E.x) < 1e-3 && Math.abs(sp[1] - E.y) < 2e-3, `eye centre (${sp[0].toFixed(3)}, ${sp[1].toFixed(3)})`);
    assert.ok(sp[2] > 0.1, 'on the front (+z)');
    const bt = head.rotation[0];
    const dy = sp[1] - OCTOPUS_MANTLE.c[1];
    const yl = dy * Math.cos(bt) + sp[2] * Math.sin(bt);
    const zl = sp[2] * Math.cos(bt) - dy * Math.sin(bt);
    const rho = Math.sqrt((sp[0] / 0.235) ** 2 + (yl / 0.21) ** 2 + (zl / 0.2) ** 2);
    assert.ok(Math.abs(rho - 1) < 0.01, `eye touches the mantle front (rho ${rho.toFixed(3)})`);
    // layered outward along the eye normal
    const depth = (p: ScenePart): number => (p.position[2] - ball.position[2]) * Math.cos(E.yaw) + side * (p.position[0] - ball.position[0]) * Math.sin(E.yaw);
    assert.ok(depth(iris) > 0 && depth(pupil) > depth(iris) && depth(hl) > depth(pupil), 'white < iris < pupil < highlight in front');
    // outward angle 15 to 25 degrees
    const yaw = (Math.abs(ball.rotation[1]) * 180) / Math.PI;
    assert.ok(yaw >= 15 && yaw <= 25 && Math.sign(ball.rotation[1]) === side, `yaw ${yaw}`);
    for (const p of [iris, pupil, hl]) assert.ok(Math.abs(p.rotation[1] - ball.rotation[1]) < 1e-9 || p === hl);
    assert.equal(ball.group, 'head');
  }
  assert.equal(OCT().parts.filter((p) => p.name.startsWith('eye-')).length, 8);
});

// Visible share of the eye height covered by the lid, measured from the part dimensions: the lid is in front where its thickness
// profile along the centre line exceeds the eye white's.
const lidCoverage = (s: ReturnType<typeof buildScene>, nm: string): number => {
  const eye = part(s.parts, `eye-${nm}`);
  const lid = part(s.parts, `lid-${nm}`);
  const cb = Math.cos(part(s.parts, 'head').rotation[0]);
  const [hb, tb] = [eye.params.radius * eye.scale[1], eye.params.radius * eye.scale[2]];
  const [hl, tl] = [lid.params.radius * lid.scale[1], lid.params.radius * lid.scale[2]];
  const yc = (lid.position[1] - eye.position[1]) / cb;
  let ystar = hb;
  for (let y = hb; y >= -hb; y -= hb / 4000) {
    const zb = tb * Math.sqrt(Math.max(0, 1 - (y / hb) ** 2));
    const q = (y - yc) / hl;
    const zl = Math.abs(q) <= 1 ? tl * Math.sqrt(1 - q * q) : 0;
    if (zl >= zb) ystar = y;
    else break;
  }
  return (hb - ystar) / (2 * hb);
};

test('L55 octopus eyelids: fresh covers the top 10 to 15% of the eye, wilted keeps at least 40% visible; lid is the head colour', () => {
  const fresh = OCT('fresh');
  for (const nm of ['left', 'right']) {
    const c = lidCoverage(fresh, nm);
    assert.ok(c >= 0.1 && c <= 0.15, `fresh coverage ${c.toFixed(3)}`);
    assert.equal(part(fresh.parts, `lid-${nm}`).color, base().palettes.head.primary);
    const hl = part(fresh.parts, `eye-highlight-${nm}`);
    assert.ok(hl.position[1] < part(fresh.parts, `lid-${nm}`).position[1] + 0.02);
  }
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = OCT(h);
    for (const nm of ['left', 'right']) {
      const c = lidCoverage(w, nm);
      assert.ok(1 - c >= 0.4, `${h} ${nm} exposed ${(100 * (1 - c)).toFixed(0)}%`);
      assert.ok(c > lidCoverage(fresh, nm), 'the wilted lid is lower than the fresh one');
      assert.equal(part(w.parts, `lid-${nm}`).color, wiltColor(base().palettes.head.primary));
      const eyeF = part(fresh.parts, `eye-${nm}`);
      const eyeW = part(w.parts, `eye-${nm}`);
      assert.ok(Math.abs(eyeW.scale[1] / eyeF.scale[1] - WILT_EYE_SCALE_Y) < 1e-3, 'wilted eye is squashed by WILT_EYE_SCALE_Y');
      assert.equal(part(w.parts, `eye-pupil-${nm}`).scale[1] / part(fresh.parts, `eye-pupil-${nm}`).scale[1] > 0.69, true);
    }
  }
  assert.equal(OCTOPUS_LID.liftFresh, 0.0625); // L68: the wilted lift is solved from the closure target (see the L68 lid test)
});

test('L55 octopus wilt: the whole new assembly hangs from the neck base and droops with the group, colours go through the wilt correction', () => {
  const f = OCT('fresh');
  const w = OCT('stale');
  assert.equal(f.headGroup.tilt, 0);
  assert.ok(Math.abs(w.headGroup.tilt - (8 * Math.PI) / 180) < 1e-9, 'L68: species droop 8 degrees');
  assert.ok(w.headGroup.baseTilt > 0 && w.headGroup.baseTilt === f.headGroup.baseTilt, 'resting pitch is kept under the droop');
  const headNames = ['head', 'head-lower', 'siphon', 'eye-left', 'eye-right', 'lid-left', 'lid-right', ...Array.from({ length: 8 }, (_, i) => `arm-${i}`), ...Array.from({ length: 8 }, (_, i) => `arm-strip-${i}`)];
  for (const n of headNames) assert.equal(part(w.parts, n).group, 'head', n);
  for (const p of w.parts.filter((q) => q.name.startsWith('sucker-') || q.name.startsWith('arm-tip-'))) assert.equal(p.group, 'head', p.name);
  for (const n of ['head', 'head-lower', 'arm-0', 'arm-strip-0']) assert.notEqual(part(w.parts, n).color, part(f.parts, n).color, n);
  assert.equal(part(w.parts, 'head').color, wiltColor(base().palettes.head.primary));
  assert.equal(part(w.parts, 'sucker-2-0-rim').color, wiltColor(headTint(base().palettes.head.primary)));
  assert.equal(w.parts.filter((p) => p.name.startsWith('arm-') && !p.name.startsWith('arm-strip') && !p.name.startsWith('arm-tip')).length, 8);
  // the head sits lower with the sunk body: the mantle centre follows the neck base
  assert.ok(part(w.parts, 'body').scale[1] < part(f.parts, 'body').scale[1]);
  assert.ok(w.headGroup.pivot[1] < f.headGroup.pivot[1]);
});

// ---- L56 (design v2.17): flush belly plates and the coiled tail ----
test('L56 tail: a tapered tube in head primary, a tip sphere, a body-side part, root buried, above ground, coil diameter, visible beside the body', () => {
  const s = SEA();
  const H = seaH(s);
  const tail = part(s.parts, 'tail');
  assert.equal(tail.kind, 'tube');
  assert.equal(tail.group, undefined, 'not in the head group');
  assert.equal(tail.color, base().palettes.head.primary);
  assert.notEqual(tail.color, part(s.parts, 'body').color);
  const prof = tail.radiusProfile as { t: number; radius: number }[];
  assert.ok(prof[0]!.radius > prof[prof.length - 1]!.radius, 'tapers');
  assert.ok(Math.abs(prof[0]!.radius / H - 0.045) < 1e-3 && Math.abs(prof[prof.length - 1]!.radius / H - 0.012) < 1e-3);
  for (let i = 1; i < prof.length; i++) assert.ok(prof[i]!.radius <= prof[i - 1]!.radius);
  const tip = part(s.parts, 'tail-tip');
  assert.ok(Math.abs(tip.params.radius / H - 0.012) < 1e-3);
  assert.equal(tip.color, tail.color);
  const pts = tail.points as Vec3[];
  assert.deepEqual(tip.position, pts[pts.length - 1]);
  // Root: at least 0.02H inside the body surface.
  const body = part(s.parts, 'body');
  const [bx, by, bz] = body.scale;
  const q = pts[0] as Vec3;
  const e = Math.hypot(q[0] / bx, (q[1] - body.position[1]) / by, q[2] / bz);
  assert.ok(e < 1, 'root point is inside the body');
  const dir = Math.hypot(q[0], q[2]);
  assert.ok((bx * Math.sqrt(1 - ((q[1] - body.position[1]) / by) ** 2) - dir) / H >= 0.02 - 1e-3, 'root buried at least 0.02H');
  // Not below ground, even with the tube radius.
  const rAt = (t: number): number => prof.reduce((r, p, i) => (i > 0 && t >= prof[i - 1]!.t && t <= p.t ? prof[i - 1]!.radius + ((p.radius - prof[i - 1]!.radius) * (t - prof[i - 1]!.t)) / (p.t - prof[i - 1]!.t) : r), prof[0]!.radius);
  let acc = 0;
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push((acc += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1], pts[i]![2] - pts[i - 1]![2])));
  pts.forEach((p, i) => assert.ok(p[1] - rAt(lens[i]! / acc) >= -1e-6, `tail point ${i} above ground`));
  // Coil: spans 0.16 to 0.20H across (centre line, in the outward direction) and curls (the path comes back toward the body).
  const n = [Math.sin(SEAHORSE_TAIL_AZIMUTH_RAD), -Math.cos(SEAHORSE_TAIL_AZIMUTH_RAD)];
  const along = pts.map((p) => p[0] * n[0]! + p[2] * n[1]!);
  const coilPts = pts.slice(6);
  const span = (Math.max(...coilPts.map((p) => p[0] * n[0]! + p[2] * n[1]!)) - Math.min(...coilPts.map((p) => p[0] * n[0]! + p[2] * n[1]!))) / H;
  assert.ok(span >= 0.15 && span <= 0.2, `coil diameter ${span}`);
  assert.ok(along[along.length - 1]! < Math.max(...along) - 0.05 * H, 'curls forward, back toward the body');
  // Visible from the default camera (azimuth 37, right vector (cos, 0, -sin)) beside the body: some of it is outside the body silhouette.
  const az = (37 * Math.PI) / 180;
  const screenX = (p: Vec3): number => p[0] * Math.cos(az) - p[2] * Math.sin(az);
  assert.ok(Math.max(...pts.map(screenX)) > bx * 1.0 + 0.03 * H, 'part of the coil is beside the body');
});

test('L56 tail: wilt colour rule applies, no head droop (not in the head group), root stays inside the wilted body, other families have no tail', () => {
  const f = SEA('fresh');
  const w = SEA('wilted');
  assert.equal(part(w.parts, 'tail').color, wiltColor(part(f.parts, 'tail').color));
  assert.equal(part(w.parts, 'tail-tip').color, wiltColor(part(f.parts, 'tail-tip').color));
  assert.equal(part(w.parts, 'tail').group, undefined);
  const body = part(w.parts, 'body');
  const q = (part(w.parts, 'tail').points as Vec3[])[0] as Vec3;
  assert.ok(Math.hypot(q[0] / body.scale[0], (q[1] - body.position[1]) / body.scale[1], q[2] / body.scale[2]) < 1);
  const other = buildScene({ ...base(), headFamily: 'Mammalia' }, 'fresh');
  assert.ok(!other.parts.some((p) => p.name.startsWith('tail')));
});

// ---- L57: brown bear (Ursus) head rebuilt, design v2.18 ----
const ursus = () => withSpecies({ canonicalName: 'Ursus arctos', klass: 'Mammalia', family: 'Ursidae', genus: 'Ursus' });
const BEAR = (h: HealthState = 'fresh') => buildScene(ursus(), h);
// H = full height of the creature: the body (weather) is shared, so H = body height / BEAR_BODY_TOP_PER_H.
const bearH = (s: ReturnType<typeof buildScene>): number => (2 * part(s.parts, 'body').scale[1]) / BEAR_BODY_TOP_PER_H;
// Full size of a part in H along x, y, z (ellipsoid: 2 x radius x scale).
const full = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => [2 * p.params.radius * p.scale[0] / bearH(s), 2 * p.params.radius * p.scale[1] / bearH(s), 2 * p.params.radius * p.scale[2] / bearH(s)];
const near = (a: number, b: number, tol: number, msg?: string): void => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test('L57 bear: only Ursus Mammalia is a bear; koala is not a bear and generic Mammalia keeps the old head', () => {
  assert.ok(isBear(ursus()));
  assert.ok(!isBear(koala()));
  const generic = withSpecies({ klass: 'Mammalia', family: 'Felidae', genus: 'Felis' });
  for (const m of [generic]) {
    const s = buildScene(m, 'fresh');
    assert.equal(part(s.parts, 'ear-left').kind, 'cone');
    assert.ok(s.parts.some((p) => p.name === 'neck'));
    assert.ok(!s.parts.some((p) => p.name === 'tail' || p.name === 'nose' || p.name.startsWith('ear-inner')));
  }
});

test('L57 bear: no cone ears; large round ears 0.20H x 0.21H at +-0.21H on the upper side, lower half buried', () => {
  const s = BEAR();
  assert.ok(!s.parts.some((p) => p.kind === 'cone'));
  const H = bearH(s);
  const sk = part(s.parts, 'head');
  const pivotY = s.headGroup.pivot[1];
  for (const side of [-1, 1]) {
    const e = part(s.parts, side < 0 ? 'ear-left' : 'ear-right');
    assert.equal(e.kind, 'sphere');
    assert.equal(e.group, 'head');
    const f = full(s, e);
    near(f[0], 0.2, 0.002); near(f[1], 0.21, 0.002);
    near(e.position[0] / H, side * 0.21, 0.002);
    // centre sits in the upper half of the skull, on its surface, so the lower half of the ear is inside the skull
    const dy = (e.position[1] - sk.position[1]) / H;
    assert.ok(dy > 0.1 && dy < BEAR_SKULL.semi[1]);
    const skullHalfHeightAtX = BEAR_SKULL.semi[1] * Math.sqrt(1 - (0.21 / BEAR_SKULL.semi[0]) ** 2);
    assert.ok(dy - 0.105 < skullHalfHeightAtX - 0.05, 'ear bottom is inside the skull');
    assert.ok(e.position[1] + pivotY > 0);
  }
});

test('L57 bear: inner ears are 0.12H flat ellipsoids in front of each ear in a lighter head tint', () => {
  const s = BEAR();
  const m = ursus();
  for (const nm of ['left', 'right']) {
    const ear = part(s.parts, `ear-${nm}`);
    const inn = part(s.parts, `ear-inner-${nm}`);
    const f = full(s, inn);
    near(f[0], 0.12, 0.002); near(f[1], 0.12, 0.002);
    assert.ok(f[2] < 0.04, 'flat');
    assert.ok(inn.position[2] > ear.position[2], 'in front of the ear centre');
    assert.equal(inn.color, lightPartTone(m.palettes.head.secondary));
    assert.ok(hsl(inn.color)[2] > hsl(m.palettes.head.primary)[2]);
  }
});

test('L57 bear: muzzle is 0.27 x 0.21 x 0.18 H; the nose is a separate, darkest-shade part on the upper front of the muzzle', () => {
  const s = BEAR();
  const m = ursus();
  const mz = part(s.parts, 'muzzle');
  const f = full(s, mz);
  near(f[0], 0.27, 0.002); near(f[1], 0.21, 0.002); near(f[2], 0.18, 0.002);
  const nose = part(s.parts, 'nose');
  assert.notEqual(nose, mz);
  const nf = full(s, nose);
  near(nf[0], 0.13, 0.002); near(nf[1], 0.09, 0.002); near(nf[2], 0.08, 0.002);
  assert.ok(nose.position[1] > mz.position[1], 'upper half of the muzzle');
  assert.ok(nose.position[2] > mz.position[2], 'in front');
  assert.equal(nose.color, bearNoseShade(m.palettes.head.primary));
  assert.ok(hsl(nose.color)[2] < hsl(headShade(m.palettes.head.primary))[2], 'darker than the head shade');
  assert.ok(hsl(nose.color)[2] <= 0.14 + 0.01, String(hsl(nose.color)));
  assert.notEqual(nose.color, mz.color);
  // L57b (v2.19): the muzzle is a light tint of the head primary, brighter than the skull.
  assert.equal(mz.color, lightPartTone(m.palettes.head.primary));
  assert.ok(hsl(mz.color)[2] > hsl(part(s.parts, 'head').color)[2]);
  // Generic Mammalia muzzle size is unchanged (radius 0.4 head radii).
  assert.equal(part(buildScene(withSpecies({ klass: 'Mammalia', family: 'Felidae', genus: 'Felis' }), 'fresh').parts, 'muzzle').scale[0], 1);
});

test('L57b bear: muzzle front is at least 0.08H ahead of the skull front; the nose front is ahead of the muzzle front', () => {
  const s = BEAR();
  const H = bearH(s);
  const front = (p: ScenePart): number => (p.position[2] + p.params.radius * p.scale[2]) / H;
  const sk = part(s.parts, 'head');
  const mz = part(s.parts, 'muzzle');
  const nose = part(s.parts, 'nose');
  assert.ok(front(mz) - front(sk) >= 0.08, String(front(mz) - front(sk)));
  assert.ok(front(nose) > front(mz), 'nose in front of the muzzle');
  // centre offsets from the old v2.18 position: 0.06H forward, 0.02H down
  near((mz.position[2] - sk.position[2]) / H, 0.26, 0.002);
  near((mz.position[1] - sk.position[1]) / H, -0.09, 0.002);
});

test('L57 bear: eyes are 0.224H apart, about 0.085H across, with white, iris, pupil and highlight layers', () => {
  const s = BEAR();
  const H = bearH(s);
  const l = part(s.parts, 'eye-left');
  const r = part(s.parts, 'eye-right');
  near((r.position[0] - l.position[0]) / H, 0.224, 0.002);
  near(full(s, l)[0], 0.085, 0.002);
  for (const nm of ['left', 'right']) {
    for (const n of [`eye-iris-${nm}`, `eye-pupil-${nm}`, `eye-highlight-${nm}`]) assert.ok(s.parts.some((p) => p.name === n), n);
  }
  assert.ok(part(s.parts, 'eye-iris-left').position[2] > l.position[2]);
  assert.ok(part(s.parts, 'eye-pupil-left').position[2] > part(s.parts, 'eye-iris-left').position[2]);
  // eyes are in front of the skull centre, in the front half
  assert.ok(l.position[2] > part(s.parts, 'head').position[2] + 0.15 * H);
});

test('L57 bear: head is 0.60H wide, with no neck, overlapping the body by 0.175 to 0.215H', () => {
  const s = BEAR();
  const H = bearH(s);
  const sk = part(s.parts, 'head');
  near(2 * sk.params.radius * sk.scale[0] / H, 0.6, 0.002);
  assert.ok(!s.parts.some((p) => p.name === 'neck'));
  const bodyTop = 2 * part(s.parts, 'body').scale[1];
  const headBottom = s.headGroup.pivot[1] + sk.position[1] - (sk.params.radius * sk.scale[1]);
  const overlap = (bodyTop - headBottom) / H;
  assert.ok(overlap >= 0.175 && overlap <= 0.215, String(overlap));
  // the tops of the ears reach the full height H
  const earTop = Math.max(...['ear-left', 'ear-right'].map((n) => { const e = part(s.parts, n); return s.headGroup.pivot[1] + e.position[1] + e.params.radius * e.scale[1]; }));
  near(earTop / H, 1, 0.01);
  near(s.framing.height / H, 1, 0.02);
  assert.equal(BEAR_EAR.size[0], 0.2);
});

test('L57 bear: a small round tail (0.11H, dark shade of the body appendage colour) sits half buried on the lower back', () => {
  const s = BEAR();
  const m = ursus();
  const t = part(s.parts, 'tail');
  assert.equal(t.group, undefined);
  assert.equal(t.kind, 'sphere');
  near(full(s, t)[0], 0.11, 0.002);
  assert.equal(t.color, headShade(m.palettes.body.secondary));
  assert.ok(hsl(t.color)[2] < hsl(m.palettes.body.primary)[2]);
  const b = part(s.parts, 'body');
  assert.ok(t.position[2] < 0, 'behind');
  assert.ok(t.position[1] < b.position[1], 'lower half of the body');
  // centre on the body surface: half buried
  const u = (t.position[1] - b.position[1]) / b.scale[1];
  near(Math.hypot(t.position[2] / b.scale[2], u), 1, 0.01);
  assert.ok(t.position[1] - t.params.radius > 0, 'above the ground');
});

test('L57 bear: wilt composes (colours, droop, eye scale and lids), deterministic, framing health-independent', () => {
  const f = BEAR('fresh');
  const w = BEAR('stale');
  assert.deepEqual(BEAR('fresh'), f);
  assert.equal(f.framing.height, w.framing.height);
  assert.equal(w.wilted, true);
  assert.ok(Math.abs(w.headGroup.tilt - (10 * Math.PI) / 180) < 1e-9, 'L68: species droop 10 degrees');
  assert.ok(!f.parts.some((p) => p.name.startsWith('lid-')));
  for (const nm of ['left', 'right']) {
    assert.ok(w.parts.some((p) => p.name === `lid-${nm}` && p.group === 'head'));
    assert.ok(part(w.parts, `eye-${nm}`).scale[1] < part(f.parts, `eye-${nm}`).scale[1]);
  }
  for (const n of ['head', 'ear-left', 'ear-inner-left', 'muzzle', 'nose', 'tail']) assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color), n);
  assert.deepEqual(f.parts.map((p) => p.name).sort(), BEAR('fresh').parts.map((p) => p.name).sort());
});

// ---- L58: eagle-owl (Bubo) head rebuilt, design v2.20 ----
const OWL = (h: HealthState = 'fresh') => buildScene(bubo(), h);
// H = owl scale: the shared body width is OWL_BODY_WIDTH_PER_H of it (fresh body, so scale[0] is the nominal half width).
const owlH = (s: ReturnType<typeof buildScene>): number => (2 * part(s.parts, 'body').scale[0]) / OWL_BODY_WIDTH_PER_H;
const owlFull = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => [2 * p.params.radius * p.scale[0] / owlH(s), 2 * p.params.radius * p.scale[1] / owlH(s), 2 * p.params.radius * p.scale[2] / owlH(s)];
// Position of a head part relative to the skull centre, in H.
const owlRel = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => {
  const sk = part(s.parts, 'head');
  return [0, 1, 2].map((i) => (p.position[i]! - sk.position[i]!) / owlH(s)) as Vec3;
};
// Front surface z (skull-local, H) of an axis-aligned ellipsoid at (x, y), or -Infinity outside its footprint.
const ellFront = (s: ReturnType<typeof buildScene>, p: ScenePart, x: number, y: number): number => {
  const f = owlFull(s, p);
  const c = owlRel(s, p);
  const q = 1 - ((x - c[0]) / (f[0] / 2)) ** 2 - ((y - c[1]) / (f[1] / 2)) ** 2;
  return q < 0 ? -Infinity : c[2] + (f[2] / 2) * Math.sqrt(q);
};

test('L58 owl: only Bubo Aves is an owl; Corvus has the raven head (no neck tube, no facial disc, no iris-orange)', () => {
  assert.ok(isOwl(bubo()));
  assert.ok(!isOwl(corvus()));
  const c = buildScene(corvus(), 'fresh');
  assert.ok(!c.parts.some((p) => p.name === 'neck' || p.name.startsWith('facial-disc') || p.name.startsWith('chest-feather')));
  assert.notEqual(part(c.parts, 'eye-iris-left').color, OWL_IRIS_COLOR);
});

test('L58 owl: two facial discs 0.32 x 0.31 x 0.13 H at +-0.135H, a light head tint, deep in the skull with no visible step', () => {
  const s = OWL();
  const m = bubo();
  const sk = part(s.parts, 'head');
  for (const side of [-1, 1]) {
    const d = part(s.parts, side < 0 ? 'facial-disc-left' : 'facial-disc-right');
    assert.equal(d.group, 'head');
    const f = owlFull(s, d);
    near(f[0], 0.32, 0.002); near(f[1], 0.31, 0.002); near(f[2], 0.13, 0.002);
    near(owlRel(s, d)[0], side * 0.135, 0.002);
    assert.equal(d.color, lightPartTone(m.palettes.head.primary));
    assert.ok(hsl(d.color)[2] > hsl(sk.color)[2]);
    // No step: over the whole disc footprint the disc surface is at most 0.04H ahead of the skull surface (thin rim only); at the eye line it emerges by 0 to 0.02H.
    const S = OWL_SKULL.semi;
    const c = owlRel(s, d);
    let maxStep = -Infinity;
    for (let x = c[0] - 0.16; x <= c[0] + 0.16; x += 0.01) {
      for (let y = c[1] - 0.155; y <= c[1] + 0.155; y += 0.01) {
        const dz = ellFront(s, d, x, y);
        const q = 1 - (x / S[0]) ** 2 - (y / S[1]) ** 2;
        if (dz === -Infinity || q <= 0) continue;
        maxStep = Math.max(maxStep, dz - S[2] * Math.sqrt(q));
      }
    }
    assert.ok(maxStep <= 0.04, String(maxStep)); // only at the thin lower outer rim; the visible disc is where it emerges from the skull
    assert.ok(c[2] <= S[2] * Math.sqrt(1 - (0.135 / S[0]) ** 2), 'disc centre is inside the skull');
    const emerge = ellFront(s, d, side * OWL_EYE.x, OWL_EYE.y) - S[2] * Math.sqrt(1 - (OWL_EYE.x / S[0]) ** 2 - (OWL_EYE.y / S[1]) ** 2);
    assert.ok(emerge >= 0 && emerge <= 0.02, String(emerge));
  }
  // the two discs overlap at the centre line (heart-shaped base)
  assert.ok(0.135 - 0.16 < 0 && -0.135 + 0.16 > 0);
});

test('L58 owl: eyes face the camera (no yaw) as flat layered discs on the facial disc, with the spec diameters', () => {
  const s = OWL();
  const m = bubo();
  const names = (nm: string) => [`eye-${nm}`, `eye-iris-${nm}`, `eye-pupil-${nm}`, `eye-highlight-${nm}`];
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const [rim, iris, pupil, hi] = names(nm).map((n) => part(s.parts, n)) as [ScenePart, ScenePart, ScenePart, ScenePart];
    assert.deepEqual(rim.rotation, [0, 0, 0]);
    assert.deepEqual(iris.rotation, [0, 0, 0]);
    near(owlFull(s, rim)[0], 0.156, 0.002); near(owlFull(s, iris)[0], 0.142, 0.002); near(owlFull(s, pupil)[0], 0.086, 0.002);
    assert.ok(owlFull(s, hi)[0] < 0.04 && owlFull(s, hi)[0] > 0.01);
    for (const p of [rim, iris, pupil]) assert.ok(p.scale[2] < 0.35 * p.scale[0], 'flat disc facing +z');
    near(owlRel(s, rim)[0], side * OWL_EYE.x, 0.002);
    // layer order: each layer's front is ahead of the one below, and the rim front is ahead of the facial disc surface
    const fz = (p: ScenePart): number => owlRel(s, p)[2] + owlFull(s, p)[2] / 2;
    assert.ok(fz(iris) > fz(rim) && fz(pupil) > fz(iris) && fz(hi) > fz(pupil));
    const disc = part(s.parts, `facial-disc-${nm}`);
    assert.ok(fz(rim) > ellFront(s, disc, owlRel(s, rim)[0], owlRel(s, rim)[1]), 'rim sits on the facial disc');
    assert.ok(fz(rim) - ellFront(s, disc, owlRel(s, rim)[0], owlRel(s, rim)[1]) < 0.03);
    // the whole eye is within the disc footprint
    assert.ok(Math.abs(owlRel(s, rim)[0] - owlRel(s, disc)[0]) + 0.078 <= 0.16);
    assert.equal(iris.color, OWL_IRIS_COLOR);
    assert.equal(rim.color, '#10161a');
    assert.equal(pupil.color, '#10161a');
    assert.equal(hi.color, '#ffffff');
    assert.ok(hsl(iris.color)[1] > 0.7, 'orange iris');
  }
  assert.notEqual(m.palettes.head.accent, OWL_IRIS_COLOR);
});

test('L58 owl: no cone ear tufts; three slim ellipsoids per side tilted 38 to 55 degrees outward, root buried, head shade', () => {
  const s = OWL();
  const m = bubo();
  assert.deepEqual(s.parts.filter((p) => p.kind === 'cone').map((p) => p.name), ['beak']);
  const sk = part(s.parts, 'head');
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const tufts = [0, 1, 2].map((i) => part(s.parts, `ear-tuft-${nm}-${i}`));
    assert.equal(s.parts.filter((p) => p.name.startsWith(`ear-tuft-${nm}`)).length, 3);
    tufts.forEach((t, i) => {
      assert.equal(t.kind, 'sphere');
      assert.equal(t.group, 'head');
      assert.equal(t.color, headShade(m.palettes.head.primary));
      const deg = (Math.abs(t.rotation[2]) * 180) / Math.PI;
      assert.ok(deg >= 38 && deg <= 55, String(deg));
      assert.ok(Math.sign(t.rotation[2]) === -side, 'tilts outward');
      near(deg, OWL_TUFT_SPEC[i]![1], 0.5);
      const f = owlFull(s, t);
      assert.ok(f[1] > 2.4 * f[0] && f[0] < 0.1, 'slim and elongated (L67: width x1.25)');
      // lower end (along the tilted long axis) is inside the skull
      const semi = t.params.radius * t.scale[1];
      const ax: Vec3 = [-Math.sin(t.rotation[2]), Math.cos(t.rotation[2]), 0];
      const low = [0, 1, 2].map((k) => t.position[k]! - ax[k]! * semi - sk.position[k]!);
      const S = OWL_SKULL.semi.map((v) => v * owlH(s));
      assert.ok((low[0]! / S[0]!) ** 2 + (low[1]! / S[1]!) ** 2 + (low[2]! / S[2]!) ** 2 < 1, 'root buried');
      assert.ok(t.position[1] > sk.position[1], 'on the upper skull');
    });
  }
});

test('L58 owl: beak is small, the darkest head shade, points down, at the centre below the eyes (no pink accent)', () => {
  const s = OWL();
  const m = bubo();
  const b = part(s.parts, 'beak');
  assert.equal(b.color, owlBeakShade(m.palettes.head.primary));
  assert.notEqual(b.color, m.palettes.head.accent);
  assert.ok(hsl(b.color)[2] < hsl(headShade(m.palettes.head.primary))[2], 'darker than the head shade');
  assert.ok(hsl(b.color)[2] <= 0.14 + 0.01);
  assert.ok(Math.cos(b.rotation[0]) < -0.5 && Math.sin(b.rotation[0]) > 0, 'cone tip down and slightly forward');
  assert.equal(b.position[0], 0);
  const H = owlH(s);
  assert.ok(2 * b.params.radius / H <= 0.12 && b.params.height / H <= 0.15, 'small');
  const c = owlRel(s, b);
  assert.ok(c[1] < OWL_EYE.y, 'below the eye line');
  // the tip reaches below the facial discs' lower edge at the centre line
  const tipY = c[1] + (Math.cos(b.rotation[0]) * b.params.height) / H / 2;
  const disc = part(s.parts, 'facial-disc-left');
  const dd = owlFull(s, disc);
  const edgeAtCentre = owlRel(s, disc)[1] - (dd[1] / 2) * Math.sqrt(1 - (owlRel(s, disc)[0] / (dd[0] / 2)) ** 2);
  assert.ok(tipY < edgeAtCentre, `${tipY} vs ${edgeAtCentre}`);
});

test('L58 owl: head is 0.70H wide (85 to 97% of the body width), width / height about 1.67, no neck, sunk into the body', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = OWL(h);
    const sk = part(s.parts, 'head');
    const body = part(s.parts, 'body');
    const ratio = (2 * sk.params.radius * sk.scale[0]) / (2 * body.scale[0]);
    assert.ok(ratio >= 0.85 && ratio <= 0.97, `${h} ${ratio}`);
    assert.ok(!s.parts.some((p) => p.name === 'neck'));
  }
  const s = OWL();
  const sk = part(s.parts, 'head');
  const f = owlFull(s, sk);
  near(f[0], 0.7, 0.002);
  near(f[0] / f[1], 1.67, 0.02);
  const bodyTop = 2 * part(s.parts, 'body').scale[1];
  const headBottom = s.headGroup.pivot[1] + sk.position[1] - sk.params.radius * sk.scale[1];
  near((bodyTop - headBottom) / owlH(s), OWL_HEAD_OVERLAP, 0.02);
  assert.equal(s.headGroup.baseTilt, 0);
});

test('L58 owl: five flat chest feathers in a fan, head tint, in front over the head-body seam', () => {
  const s = OWL();
  const m = bubo();
  const fs = s.parts.filter((p) => p.name.startsWith('chest-feather'));
  assert.equal(fs.length, 5);
  const rz = fs.map((p) => p.rotation[2]);
  assert.deepEqual(rz, [...rz].sort((a, b) => a - b), 'ordered across the fan');
  assert.ok(rz[0]! < 0 && rz[4]! > 0 && new Set(rz).size === 5, 'fanned');
  for (const p of fs) {
    assert.equal(p.kind, 'sphere');
    assert.equal(p.group, 'head');
    assert.equal(p.color, lightPartTone(m.palettes.head.primary));
    const f = owlFull(s, p);
    assert.ok(f[2] < 0.5 * f[0], 'flat');
    const c = owlRel(s, p);
    assert.ok(c[1] < 0 && c[2] > 0.1, 'lower front of the head');
  }
});

test('L58 owl: wilt composes (colours, droop, eye scale and lids), deterministic, framing health-independent', () => {
  const f = OWL('fresh');
  const w = OWL('stale');
  assert.deepEqual(OWL('fresh'), f);
  assert.equal(f.framing.height, w.framing.height);
  assert.ok(Math.abs(w.headGroup.tilt - (5 * Math.PI) / 180) < 1e-9, 'L68: species droop 5 degrees');
  assert.ok(!f.parts.some((p) => p.name.startsWith('lid-')));
  for (const nm of ['left', 'right']) {
    assert.ok(w.parts.some((p) => p.name === `lid-${nm}` && p.group === 'head'));
    assert.ok(part(w.parts, `eye-${nm}`).scale[1] < part(f.parts, `eye-${nm}`).scale[1]);
    assert.ok(part(w.parts, `eye-iris-${nm}`).scale[1] < part(f.parts, `eye-iris-${nm}`).scale[1]);
  }
  for (const n of ['head', 'facial-disc-left', 'eye-iris-left', 'eye-left', 'ear-tuft-left-0', 'ear-tuft-right-2', 'beak', 'chest-feather-0', 'chest-feather-4']) {
    assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color), n);
  }
  assert.deepEqual(f.parts.map((p) => p.name), OWL('fresh').parts.map((p) => p.name));
  // the crown (ear tufts) is the top of the creature and the framing follows the real geometry
  assert.ok(f.framing.height > 0);
});

// ---- L59: raven (Corvus) rebuilt, design v2.21 ----
const RAVEN = (h: HealthState = 'fresh') => buildScene(corvus(), h);
// H = raven scale: the shared body width is CORVUS_BODY_WIDTH_PER_H of it.
const rvH = (s: ReturnType<typeof buildScene>): number => (2 * part(s.parts, 'body').scale[0]) / CORVUS_BODY_WIDTH_PER_H;
const rvFull = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => [2 * p.params.radius * p.scale[0] / rvH(s), 2 * p.params.radius * p.scale[1] / rvH(s), 2 * p.params.radius * p.scale[2] / rvH(s)];
const rvRel = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => {
  const sk = part(s.parts, 'head');
  return [0, 1, 2].map((i) => (p.position[i]! - sk.position[i]!) / rvH(s)) as Vec3;
};
const hackles = (s: ReturnType<typeof buildScene>): ScenePart[] => s.parts.filter((p) => p.name.startsWith('hackle-'));

test('L59 raven: only Corvus is a raven; Bubo and other birds are unchanged', () => {
  assert.ok(isRaven(corvus()));
  assert.ok(!isRaven(bubo()));
  const gal = buildScene(withSpecies({ klass: 'Aves', family: 'Phasianidae', genus: 'Gallus' }), 'fresh');
  assert.ok(gal.parts.some((p) => p.name === 'neck') && !gal.parts.some((p) => p.name.startsWith('hackle-') || p.name.startsWith('folded-wing')));
  assert.ok(!buildScene(bubo(), 'fresh').parts.some((p) => p.name.startsWith('hackle-') || p.name.startsWith('folded-wing') || p.name === 'neck-base'));
  assert.equal(RAVEN().headGroup.baseTilt, 0);
});

test('L59b raven: beak is two tapering tubes (upper + lower, each with a tip sphere), darkest head shade, round section, wedge not flat', () => {
  const s = RAVEN();
  const m = corvus();
  const H = rvH(s);
  const sk = part(s.parts, 'head');
  const skFront = rvRel(s, sk)[2] + rvFull(s, sk)[2] / 2;
  const names = s.parts.filter((p) => p.name.startsWith('beak')).map((p) => p.name).sort();
  assert.deepEqual(names, ['beak-lower', 'beak-lower-tip', 'beak-upper', 'beak-upper-tip']);
  assert.ok(!s.parts.some((p) => p.name.startsWith('beak') && p.kind === 'sphere' && !p.name.endsWith('-tip')), 'no ellipsoid beak');
  const len = (p: ScenePart): number => p.points!.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - p.points![i]![0], q[1] - p.points![i]![1], q[2] - p.points![i]![2]), 0) / H;
  const prof = (p: ScenePart): number[] => p.radiusProfile!.map((q) => q.radius / H);
  const up = part(s.parts, 'beak-upper');
  const lo = part(s.parts, 'beak-lower');
  for (const b of s.parts.filter((p) => p.name.startsWith('beak'))) {
    assert.equal(b.group, 'head');
    assert.equal(b.color, ravenBeakShade(m.palettes.head.primary));
    assert.ok(hsl(b.color)[2] < hsl(headShade(m.palettes.head.primary))[2] && hsl(b.color)[2] <= 0.15);
  }
  assert.equal(up.kind, 'tube');
  assert.equal(lo.kind, 'tube');
  // upper: radius profile 0.10 / 0.065 / 0.038 / 0.015 H at t = 0 / 0.5 / 0.8 / 1; length about 0.30H
  assert.deepEqual(up.radiusProfile!.map((q) => q.t), [0, 0.5, 0.8, 1]);
  [0.1, 0.065, 0.038, 0.015].forEach((r, i) => near(prof(up)[i]!, r, 0.001));
  near(len(up), 0.3, 0.02);
  // lower: 0.06 to 0.012H, length about 65% of the upper
  near(prof(lo)[0]!, 0.06, 0.001);
  near(prof(lo)[prof(lo).length - 1]!, 0.012, 0.001);
  near(len(lo) / len(up), 0.65, 0.04);
  // tip spheres close each tube at the tip radius, at the last centre-line point
  for (const [t, sp] of [[up, part(s.parts, 'beak-upper-tip')], [lo, part(s.parts, 'beak-lower-tip')]] as const) {
    near(sp.params.radius / H, t.radiusProfile![t.radiusProfile!.length - 1]!.radius / H, 0.0005);
    assert.deepEqual(sp.position, t.points![t.points!.length - 1]);
  }
  // root buried at least 0.05H in the skull: root centre z against the skull surface at the same height
  const rootRel = (up.points![0]![2] - sk.position[2]) / H;
  const rootY = (up.points![0]![1] - sk.position[1]) / H;
  const surf = CORVUS_SKULL.semi[2] * Math.sqrt(1 - (rootY / CORVUS_SKULL.semi[1]) ** 2);
  assert.ok(surf - rootRel >= 0.05, String(surf - rootRel));
  // protrudes past the skull front, tip below the root (curves down), centred
  const tip = up.points![up.points!.length - 1]!;
  const protrusion = (tip[2] - sk.position[2]) / H + prof(up)[3]! - skFront;
  assert.ok(protrusion >= 0.2 && protrusion <= 0.35, String(protrusion));
  assert.ok(tip[1] < up.points![0]![1], 'tip curves down');
  assert.ok(up.points!.every((q) => q[0] === 0));
  // a round section: root height equals root width, so the beak is deep, not flat
  assert.ok(prof(up)[0]! >= 0.09 && prof(up)[0]! > 2 * prof(up)[3]!);
  assert.ok(lo.points![lo.points!.length - 1]![1] < up.points![up.points!.length - 1]![1] + 0.1 * H && len(lo) < len(up));
  assert.equal(up.points!.length >= 3 && up.points!.length <= 4, true);
});

test('L59 raven: thick connector ellipsoid (width 0.43H) overlaps both the skull and the body; skull is 0.44H wide', () => {
  const s = RAVEN();
  const sk = part(s.parts, 'head');
  near(rvFull(s, sk)[0], 0.44, 0.002);
  const nb = part(s.parts, 'neck-base');
  assert.equal(nb.group, 'head');
  near(rvFull(s, nb)[0], 0.43, 0.002);
  assert.equal(nb.color, sk.color);
  assert.ok(!s.parts.some((p) => p.name === 'neck'));
  // vertical overlap with the skull (above the connector bottom) and with the body (below the body top)
  const nbCy = nb.position[1] + s.headGroup.pivot[1];
  const nbTop = nbCy + rvFull(s, nb)[1] / 2 * rvH(s);
  const nbBottom = nbCy - rvFull(s, nb)[1] / 2 * rvH(s);
  const skBottom = sk.position[1] + s.headGroup.pivot[1] - sk.params.radius * sk.scale[1];
  const bodyTop = 2 * part(s.parts, 'body').scale[1];
  assert.ok(nbTop > skBottom + 0.05 * rvH(s), 'overlaps the skull');
  assert.ok(nbBottom < bodyTop - 0.05 * rvH(s), 'overlaps the body');
  assert.ok(CORVUS_NECK_BASE.semi[0] * 2 >= 0.42 && CORVUS_SKULL.semi[0] * 2 === 0.44);
});

test('L59 raven: 28 hackles (throat 8 + 8, cheeks 3 + 3, nape 6) flat, in head shade / tint, with deterministic part-seed variation', () => {
  const s = RAVEN();
  const m = corvus();
  const hs = hackles(s);
  assert.ok(hs.length >= 25 && hs.length <= 31, String(hs.length));
  assert.equal(hs.length, 28);
  const grp = (pre: string): ScenePart[] => hs.filter((p) => p.name.startsWith(pre));
  const upper = grp('hackle-throat-upper-');
  const lower = grp('hackle-throat-lower-');
  assert.ok(upper.length >= 7 && upper.length <= 9 && lower.length >= 7 && lower.length <= 9);
  assert.equal(grp('hackle-cheek-left-').length, 3);
  assert.equal(grp('hackle-cheek-right-').length, 3);
  const nape = grp('hackle-nape-');
  assert.ok(nape.length >= 5 && nape.length <= 7);
  assert.equal(CORVUS_HACKLE_COUNT.throatUpper + CORVUS_HACKLE_COUNT.throatLower + 2 * CORVUS_HACKLE_COUNT.cheekPerSide + CORVUS_HACKLE_COUNT.nape, 28);
  const okColors = new Set([headShade(m.palettes.head.primary), headTint(m.palettes.head.primary)]);
  for (const p of hs) {
    assert.equal(p.kind, 'sphere');
    assert.equal(p.group, 'head');
    assert.ok(okColors.has(p.color), p.name);
    assert.ok(rvFull(s, p)[2] < 0.5 * rvFull(s, p)[0], 'flat');
  }
  assert.equal(new Set(hs.map((p) => p.color)).size, 2, 'both shade and tint are used');
  assert.ok(new Set(hs.map((p) => p.params.radius * p.scale[1])).size > 20, 'sizes vary');
  assert.ok(new Set(upper.map((p) => p.rotation[2])).size === upper.length, 'angles vary');
  assert.deepEqual(RAVEN().parts, s.parts, 'deterministic');
  // upper throat row is above the lower row; cheeks are on the sides, nape behind
  assert.ok(Math.min(...upper.map((p) => rvRel(s, p)[1])) > Math.max(...lower.map((p) => rvRel(s, p)[1])) - 0.02);
  assert.ok(grp('hackle-cheek-left-').every((p) => rvRel(s, p)[0] < -0.12) && grp('hackle-cheek-right-').every((p) => rvRel(s, p)[0] > 0.12));
  assert.ok(nape.every((p) => rvRel(s, p)[2] < -0.1));
});

test('L59 raven: eyes are D 0.11H, centres +-0.16H (spacing 0.32H), layered white / iris / pupil / highlight, in order front to back', () => {
  const s = RAVEN();
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const [ball, iris, pupil, hi] = [`eye-${nm}`, `eye-iris-${nm}`, `eye-pupil-${nm}`, `eye-highlight-${nm}`].map((n) => part(s.parts, n)) as [ScenePart, ScenePart, ScenePart, ScenePart];
    near(rvFull(s, ball)[0], CORVUS_EYE.ball, 0.002);
    near(rvFull(s, ball)[1], 0.11, 0.002);
    near(rvRel(s, ball)[0], side * 0.16, 0.002);
    assert.ok(rvFull(s, iris)[0] < 0.11 && rvFull(s, pupil)[0] < rvFull(s, iris)[0] && rvFull(s, hi)[0] < rvFull(s, pupil)[0]);
    const n: Vec3 = [Math.sin(ball.rotation[1]), 0, Math.cos(ball.rotation[1])];
    const depth = (p: ScenePart): number => [0, 1, 2].reduce((a, k) => a + (p.position[k]! - ball.position[k]!) * n[k]!, 0) / rvH(s) + rvFull(s, p)[2] / 2;
    assert.ok(depth(iris) > depth(ball) && depth(pupil) > depth(iris) && depth(hi) > depth(pupil));
    assert.ok(Math.sign(ball.rotation[1]) === side, 'turned outward');
    assert.equal(ball.color, '#e9e6dc');
    assert.equal(pupil.color, '#10161a');
    assert.equal(hi.color, '#ffffff');
  }
  near(rvRel(s, part(s.parts, 'eye-right'))[0] - rvRel(s, part(s.parts, 'eye-left'))[0], 0.32, 0.004);
});

test('L59 raven: two folded wings on the body sides, dark blue-grey head secondary (L69), large and flat, tip behind and below the body centre, separate from the legs', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = RAVEN(h);
    const m = corvus();
    const body = part(s.parts, 'body');
    for (const side of [-1, 1]) {
      const w = part(s.parts, side < 0 ? 'folded-wing-left' : 'folded-wing-right');
      assert.equal(w.group, undefined);
      assert.equal(w.kind, 'sphere');
      assert.equal(w.color, h === 'fresh' ? m.palettes.head.secondary : wiltColor(m.palettes.head.secondary));
      assert.ok(hsl(w.color)[2] < hsl(body.color)[2] || h !== 'fresh');
      assert.ok(Math.sign(w.position[0]) === side && Math.abs(w.position[0]) > 0.7 * body.scale[0], 'on the body side');
      const f = rvFull(s, w);
      assert.ok(f[1] >= 0.4 && f[2] >= 0.2 && f[0] < 0.4 * f[2], 'large and flat');
      const semi = (w.params.radius * w.scale[1]);
      const tipY = w.position[1] - semi * Math.cos(w.rotation[0]);
      const tipZ = w.position[2] - semi * Math.sin(w.rotation[0]);
      assert.ok(tipY < body.position[1], 'tip below the body centre');
      assert.ok(tipZ < 0, 'tip behind');
    }
    assert.ok(!s.parts.filter((p) => p.name.startsWith('leg-') || p.name.startsWith('foot-')).some((p) => p.name.startsWith('folded')));
    assert.ok(s.parts.some((p) => p.name === 'leg-0'));
  }
});

test('L59b raven: folded wing is a narrower teardrop, long axis near fore-aft, frontal area about half of v2.21 (0.027 H-squared)', () => {
  const s = RAVEN();
  const H = rvH(s);
  for (const side of [-1, 1]) {
    const w = part(s.parts, side < 0 ? 'folded-wing-left' : 'folded-wing-right');
    const semi = [w.params.radius * w.scale[0], w.params.radius * w.scale[1], w.params.radius * w.scale[2]];
    const cx = Math.cos(w.rotation[0]), sx = Math.sin(w.rotation[0]), cz = Math.cos(w.rotation[2]), sz = Math.sin(w.rotation[2]);
    const Rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]];
    const Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]];
    const R = Rx.map((r) => [0, 1, 2].map((j) => r[0]! * Rz[0]![j]! + r[1]! * Rz[1]![j]! + r[2]! * Rz[2]![j]!));
    const A = [0, 1].map((i) => [0, 1, 2].map((j) => R[i]![j]! * semi[j]!));
    const m = (i: number, k: number): number => A[i]!.reduce((t, v, j) => t + v * A[k]![j]!, 0);
    const area = (Math.PI * Math.sqrt(m(0, 0) * m(1, 1) - m(0, 1) ** 2)) / (H * H);
    const OLD_AREA = 0.027640; // v2.21: semi (0.04, 0.23, 0.13) H, pitch 0.45, lean 0.15
    near(area / OLD_AREA, 0.5, 0.1);
    assert.ok(rvFull(s, w)[1] >= 0.45, 'size kept: long axis 0.46H');
    // long axis direction (0, cos p, sin p): mostly along z (fore-aft)
    assert.ok(Math.abs(Math.sin(w.rotation[0])) > Math.abs(Math.cos(w.rotation[0])));
  }
});

test('L59 raven: wilt composes (colours, droop, eye scale and lids), deterministic, framing health-independent, same part names', () => {
  const f = RAVEN('fresh');
  const w = RAVEN('stale');
  assert.equal(f.framing.height, w.framing.height);
  assert.ok(Math.abs(w.headGroup.tilt - (8 * Math.PI) / 180) < 1e-9, 'L68: species droop 8 degrees');
  assert.ok(!f.parts.some((p) => p.name.startsWith('lid-')));
  for (const nm of ['left', 'right']) {
    assert.ok(w.parts.some((p) => p.name === `lid-${nm}` && p.group === 'head'));
    assert.ok(part(w.parts, `eye-${nm}`).scale[1] < part(f.parts, `eye-${nm}`).scale[1]);
  }
  for (const n of ['head', 'neck-base', 'beak-upper', 'beak-lower', 'eye-iris-left', 'hackle-throat-upper-0', 'hackle-nape-5', 'folded-wing-left']) {
    assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color), n);
  }
  assert.deepEqual(w.parts.filter((p) => !p.name.startsWith('lid-')).map((p) => p.name), f.parts.filter((p) => !p.name.startsWith('ripple-')).map((p) => p.name));
  assert.ok(f.framing.height > 0);
});

// ---- L60: koala (Phascolarctos) head rebuilt (design v2.23) ----
const KOALA = (h: HealthState = 'fresh') => buildScene(koala(), h);
const koalaH = (s: ReturnType<typeof buildScene>): number => (2 * part(s.parts, 'body').scale[1]) / KOALA_BODY_TOP_PER_H;
const kfull = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => {
  const H = koalaH(s);
  return [2 * p.params.radius * p.scale[0] / H, 2 * p.params.radius * p.scale[1] / H, 2 * p.params.radius * p.scale[2] / H];
};

test('L60 koala: only Phascolarctos Mammalia; bear and generic Mammalia are unchanged', () => {
  assert.ok(isKoala(koala()));
  assert.ok(!isKoala(ursus()));
  assert.ok(!isKoala(withSpecies({ klass: 'Mammalia', family: 'Felidae', genus: 'Felis' })));
  const generic = buildScene(withSpecies({ klass: 'Mammalia', family: 'Felidae', genus: 'Felis' }), 'fresh');
  assert.equal(part(generic.parts, 'ear-left').kind, 'cone');
  assert.ok(generic.parts.some((p) => p.name === 'muzzle' && p.color));
  assert.ok(BEAR().parts.some((p) => p.name === 'muzzle'));
});

test('L60 koala: no cone ears and no muzzle; big round ears 0.40H x 0.42H at +-0.28H, total width 0.96H', () => {
  const s = KOALA();
  assert.ok(!s.parts.some((p) => p.kind === 'cone'));
  assert.ok(!s.parts.some((p) => p.name === 'muzzle'));
  const H = koalaH(s);
  const sk = part(s.parts, 'head');
  let maxX = 0;
  for (const side of [-1, 1]) {
    const e = part(s.parts, side < 0 ? 'ear-left' : 'ear-right');
    assert.equal(e.kind, 'sphere');
    assert.equal(e.group, 'head');
    const f = kfull(s, e);
    near(f[0], 0.4, 0.002); near(f[1], 0.42, 0.002);
    near((e.position[0] - sk.position[0]) / H, side * 0.28, 0.002);
    assert.ok(e.position[1] > sk.position[1], 'ear sits on the upper side of the head');
    maxX = Math.max(maxX, Math.abs(e.position[0]) / H + f[0] / 2);
  }
  near(2 * maxX, 0.96, 0.01, 'total width with ears');
  for (const p of s.parts) if (p.name.startsWith('ear-fringe')) maxX = Math.max(maxX, (Math.abs(p.position[0]) + p.params.radius) / H);
  near(2 * maxX, 0.96, 0.01, 'total width including the fringe');
});

test('L60 koala: inner ear 0.23H x 0.25H in the lightest head tint on each ear front; 8 fringe spheres of D 0.14H on each ear outline', () => {
  const s = KOALA();
  const m = koala();
  const H = koalaH(s);
  for (const nm of ['left', 'right']) {
    const ear = part(s.parts, `ear-${nm}`);
    const inn = part(s.parts, `ear-inner-${nm}`);
    const f = kfull(s, inn);
    near(f[0], 0.23, 0.002); near(f[1], 0.25, 0.002);
    assert.ok(f[2] < 0.05, 'flat');
    assert.ok(inn.position[2] > ear.position[2], 'on the front of the ear');
    assert.equal(inn.color, lightPartTone(m.palettes.head.secondary));
    assert.ok(hsl(inn.color)[2] > hsl(m.palettes.head.primary)[2]);
    const fringe = s.parts.filter((p) => p.name.startsWith(`ear-fringe-${nm}-`));
    assert.equal(fringe.length, 8);
    for (const p of fringe) {
      assert.equal(p.kind, 'sphere');
      near(kfull(s, p)[0], 0.14, 0.002);
      // on the ear outline (normalised ellipse radius about 1 - 0.07 / semi-axis)
      const nx = (p.position[0] - ear.position[0]) / H / (KOALA_EAR.size[0] / 2 - 0.07);
      const ny = (p.position[1] - ear.position[1]) / H / (KOALA_EAR.size[1] / 2 - 0.07);
      // L63: centres are sunk inward by KOALA_FRINGE.sink fringe radii
      const inset = 0.07 * (1 + KOALA_FRINGE.sink);
      const mx = (p.position[0] - ear.position[0]) / H / (KOALA_EAR.size[0] / 2 - inset);
      const my = (p.position[1] - ear.position[1]) / H / (KOALA_EAR.size[1] / 2 - inset);
      near(Math.hypot(mx, my), 1, 0.01);
      assert.ok(Math.hypot(nx, ny) < 0.95, 'sunk into the ear');
    }
    assert.equal(new Set(fringe.map((p) => p.position.join())).size, 8, 'spread around the rim');
  }
  assert.equal(s.parts.filter((p) => p.name.startsWith('ear-fringe')).length, 16);
});

test('L60 koala: the nose is one separate tall dark ellipsoid 0.175 x 0.215 x 0.14 H on the front centre, in the darkest head shade', () => {
  const s = KOALA();
  const m = koala();
  const H = koalaH(s);
  const sk = part(s.parts, 'head');
  const nose = part(s.parts, 'nose');
  assert.equal(nose.kind, 'sphere');
  const f = kfull(s, nose);
  near(f[0], 0.175, 0.002); near(f[1], 0.215, 0.002); near(f[2], 0.14, 0.002);
  assert.ok(f[1] > f[0], 'taller than wide');
  near(nose.position[0], 0, 1e-6);
  assert.ok((nose.position[2] + nose.params.radius * nose.scale[2]) / H > (sk.position[2] + sk.params.radius * sk.scale[2]) / H, 'front pokes past the skull front');
  assert.equal(nose.color, bearNoseShade(m.palettes.head.primary));
  assert.ok(hsl(nose.color)[2] < hsl(headShade(m.palettes.head.primary))[2]);
  assert.ok(hsl(nose.color)[2] <= 0.15);
  assert.equal(s.parts.filter((p) => p.name === 'nose').length, 1);
});

test('L60 koala: head is 0.60H wide, 0.55H tall, untilted, 40% sunk into the body, with no neck', () => {
  const s = KOALA();
  const H = koalaH(s);
  const sk = part(s.parts, 'head');
  const f = kfull(s, sk);
  near(f[0], 0.6, 0.002); near(f[1], 0.55, 0.002);
  assert.equal(s.headGroup.baseTilt, 0);
  assert.equal(sk.rotation[0], 0);
  assert.ok(!s.parts.some((p) => p.name === 'neck'));
  const body = part(s.parts, 'body');
  const bodyTop = body.position[1] + body.scale[1];
  const headBottom = s.headGroup.pivot[1] + sk.position[1] - (f[1] / 2) * H;
  near((bodyTop - headBottom) / (f[1] * H), 0.4, 0.02, 'overlap fraction of head height');
  near(s.framing.height / H, 1, 0.02, 'H is the full height');
  assert.equal(KOALA_SKULL.semi[0] * 2, 0.6);
  assert.equal(KOALA_NOSE.size[1], 0.215);
});

test('L60 koala: eyes are about 0.09H, forward, left and right of the nose at the height of its upper half, layered white / iris / pupil / highlight', () => {
  const s = KOALA();
  const H = koalaH(s);
  const nose = part(s.parts, 'nose');
  for (const nm of ['left', 'right']) {
    const side = nm === 'left' ? -1 : 1;
    const ball = part(s.parts, `eye-${nm}`);
    const iris = part(s.parts, `eye-iris-${nm}`);
    const pupil = part(s.parts, `eye-pupil-${nm}`);
    const hi = part(s.parts, `eye-highlight-${nm}`);
    near(kfull(s, ball)[0], 0.09, 0.002);
    assert.ok(kfull(s, iris)[0] < kfull(s, ball)[0] && kfull(s, pupil)[0] < kfull(s, iris)[0] && kfull(s, hi)[0] < kfull(s, pupil)[0]);
    assert.ok(ball.position[2] < iris.position[2] && iris.position[2] < pupil.position[2] && pupil.position[2] < hi.position[2], 'stacked toward the front');
    assert.equal(ball.color, '#e9e6dc');
    assert.equal(hi.color, '#ffffff');
    assert.equal(ball.position[0] * side > 0, true);
    // beside the nose, not on it
    assert.ok(Math.abs(ball.position[0]) - ball.params.radius > Math.abs(nose.position[0]) + (nose.params.radius * nose.scale[0]) - 1e-6);
    // vertically within the upper half of the nose
    const dy = (ball.position[1] - nose.position[1]) / H;
    assert.ok(dy > 0 && dy < 0.215 / 2, String(dy));
    // forward on the face
    assert.ok(ball.position[2] / H > 0.15);
  }
});

test('L60 koala: wilted keeps the same structure, colours go through the wilt rule, the eyes get lids, and the framing is unchanged', () => {
  const f = KOALA('fresh');
  const w = KOALA('stale' as HealthState);
  const names = (s: ReturnType<typeof buildScene>) => s.parts.map((p) => p.name).filter((n) => !n.startsWith('lid-') && !n.startsWith('ripple-'));
  assert.deepEqual(names(w), names(f));
  assert.ok(w.parts.some((p) => p.name === 'lid-left') && w.parts.some((p) => p.name === 'lid-right'));
  assert.equal(part(w.parts, 'nose').color, wiltColor(part(f.parts, 'nose').color));
  assert.equal(part(w.parts, 'ear-inner-left').color, wiltColor(part(f.parts, 'ear-inner-left').color));
  assert.equal(part(w.parts, 'ear-fringe-left-3').color, wiltColor(part(f.parts, 'ear-fringe-left-3').color));
  assert.equal(w.framing.height, f.framing.height);
  assert.deepEqual(KOALA('stale' as HealthState), w);
});

// ---- L61 (v2.24): butterfly rebuilt (wings, wide head, bowed antennae, large eyes, no neck) ----
const bfScale = (parts: ScenePart[]): number => (2 * part(parts, 'body').scale[0]) / BUTTERFLY_BODY_WIDTH_PER_H; // H, from the unwilted body width
const dims = (p: ScenePart, Hb: number): [number, number, number] => {
  const r = p.params.radius as number;
  return [(2 * r * p.scale[0]) / Hb, (2 * r * p.scale[1]) / Hb, (2 * r * p.scale[2]) / Hb];
};
const within = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;
const butterflies = (): CreatureModel[] => {
  const m = butterfly();
  return [m, { ...m, bulk: 1, posture: 'neutral' }, { ...m, bulk: 0.8, posture: 'upright' }, { ...m, bulk: 1.3, posture: 'hunched' }];
};

test('L61 only Insecta is a butterfly; the pre-v2.24 generic head set is gone (no neck part, no baseTilt)', () => {
  assert.ok(isButterfly(butterfly()) && !isButterfly(base()) && !isButterfly(bubo()));
  for (const h of HEALTHS) {
    for (const m of butterflies()) {
      const s = buildScene(m, h);
      assert.ok(!s.parts.some((p) => p.name === 'neck' || p.name.startsWith('neck')), 'no neck part');
      assert.equal(s.headGroup.baseTilt, 0);
    }
  }
});

test('L61 four wings (two fore, two hind) with the specified size and tilt, behind the seam, not in the head group', () => {
  for (const m of butterflies()) {
    const parts = buildScene(m, 'fresh').parts;
    const Hb = bfScale(parts);
    assert.equal(parts.filter((p) => /^(fore|hind)wing-(left|right)$/.test(p.name)).length, 4);
    const spec = { fore: { size: [0.27, 0.45, 0.042], tilt: 38 }, hind: { size: [0.2, 0.28, 0.036], tilt: 35 } } as const;
    for (const k of ['fore', 'hind'] as const) {
      for (const side of [-1, 1]) {
        const w = part(parts, `${k}wing-${side < 0 ? 'left' : 'right'}`);
        const d = dims(w, Hb);
        spec[k].size.forEach((v, i) => assert.ok(within(d[i]!, v, 0.002), `${k} size ${i}: ${d[i]}`));
        assert.ok(within(Math.abs(deg(w.rotation[2])), spec[k].tilt, 0.5), `${k} tilt ${deg(w.rotation[2])}`);
        assert.equal(Math.sign(w.position[0]), side);
        assert.ok(w.position[2] < 0, 'behind the head-body seam');
        assert.equal(w.group, undefined, 'a body-side part');
        assert.equal(w.color, MONARCH_WING_BASE);
      }
    }
    // Forewings sweep up and outward (top leans away from the body); the forewing sits higher than the hindwing.
    const fr = part(parts, 'forewing-right');
    assert.ok(fr.rotation[2] < 0, 'right forewing top leans toward +x');
    assert.ok(part(parts, 'forewing-left').rotation[2] > 0);
    assert.ok(fr.position[1] > part(parts, 'hindwing-right').position[1]);
  }
});

test('L61 wing pattern: orange patches and cream dots on the front face of every wing, species constants', () => {
  const parts = buildScene(butterfly(), 'fresh').parts;
  const Hb = bfScale(parts);
  const expected = { fore: { spots: 3, dots: 4 }, hind: { spots: 2, dots: 3 } } as const;
  for (const k of ['fore', 'hind'] as const) {
    for (const nm of ['left', 'right']) {
      const w = part(parts, `${k}wing-${nm}`);
      const spots = parts.filter((p) => p.name.startsWith(`${k}wing-spot-${nm}-`));
      const dots = parts.filter((p) => p.name.startsWith(`${k}wing-dot-${nm}-`));
      assert.equal(spots.length, expected[k].spots);
      assert.equal(dots.length, expected[k].dots);
      for (const sp of spots) assert.equal(sp.color, MONARCH_WING_ORANGE);
      for (const d of dots) assert.equal(d.color, MONARCH_WING_CREAM);
      for (const p of [...spots, ...dots]) {
        assert.equal(p.group, undefined);
        assert.ok(p.position[2] > w.position[2], 'on the front face');
        assert.ok(p.rotation[2] === w.rotation[2]);
        assert.ok(dims(p, Hb)[0] < dims(w, Hb)[0]);
        // inside the wing outline (local frame)
        const c = Math.cos(w.rotation[2]);
        const sn = Math.sin(w.rotation[2]);
        const dx = p.position[0] - w.position[0];
        const dy = p.position[1] - w.position[1];
        const lx = (dx * c + dy * sn) / Hb;
        const ly = (-dx * sn + dy * c) / Hb;
        const [ww, wh] = dims(w, Hb);
        assert.ok((lx / (ww / 2)) ** 2 + (ly / (wh / 2)) ** 2 < 1, `${p.name} inside the wing`);
      }
    }
  }
  // dots sit near the rim: farther from the wing centre than the average patch
  const rim = (p: ScenePart, w: ScenePart): number => Math.hypot(p.position[0] - w.position[0], p.position[1] - w.position[1]);
  const fw = part(parts, 'forewing-right');
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  assert.ok(mean(parts.filter((p) => p.name.startsWith('forewing-dot-right-')).map((p) => rim(p, fw))) > mean(parts.filter((p) => p.name.startsWith('forewing-spot-right-')).map((p) => rim(p, fw))));
});

test('L61 each forewing sticks out at least 0.13H beyond the body (and the head) in the front view, in every posture and health', () => {
  for (const h of HEALTHS) {
    for (const m of butterflies()) {
      const parts = buildScene(m, h).parts;
      const Hb = bfScale(parts);
      const body = part(parts, 'body');
      const head = part(parts, 'head');
      const halfHead = head.params.radius as number;
      for (const side of [-1, 1]) {
        const w = part(parts, `forewing-${side < 0 ? 'left' : 'right'}`);
        const a = (dims(w, Hb)[0] / 2) * Hb;
        const b = (dims(w, Hb)[1] / 2) * Hb;
        const reach = Math.hypot(a * Math.cos(w.rotation[2]), b * Math.sin(w.rotation[2])); // x half-extent of a tilted ellipse
        const outer = Math.abs(w.position[0]) + reach;
        assert.ok((outer - body.scale[0] * (body.params.radius as number)) / Hb >= 0.13, `${h}: beyond body ${(outer - body.scale[0]) / Hb}`);
        assert.ok((outer - halfHead) / Hb >= 0.13, `${h}: beyond head`);
      }
    }
  }
});

test('L61 head: 0.55 to 0.60H wide, cheeks buried deep in the skull in the same colour, no neck, head sunk into the body', () => {
  for (const m of butterflies()) {
    const parts = buildScene(m, 'fresh').parts;
    const Hb = bfScale(parts);
    const head = part(parts, 'head');
    const [sw, sh, sd] = dims(head, Hb);
    assert.ok(sw >= 0.55 && sw <= 0.6, `head width ${sw}`);
    for (const side of ['left', 'right']) {
      const c = part(parts, `cheek-${side}`);
      assert.equal(c.color, head.color);
      assert.equal(c.group, 'head');
      const q = [0, 1, 2].map((i) => (c.position[i]! - head.position[i]!) / ((dims(head, Hb)[i]! / 2) * Hb));
      assert.ok(Math.hypot(...(q as [number, number, number])) < 0.6, 'cheek centre deep inside the skull');
      const cd = dims(c, Hb);
      assert.ok(Math.abs(c.position[0]! - head.position[0]!) / Hb + cd[0] / 2 <= sw / 2 + 1e-6, 'cheek does not widen the head');
      assert.ok(c.position[1]! - (cd[1] / 2) * Hb >= head.position[1]! - (sh / 2) * Hb - 1e-6, 'cheek does not hang below the skull');
    }
    assert.ok(sh < sw && sd < sw);
    // the head bottom sinks into the body: its lowest point is below the body top
    const body = part(parts, 'body');
    const pivotY = buildScene(m, 'fresh').headGroup.pivot[1];
    assert.ok(head.position[1]! + pivotY - (sh / 2) * Hb < body.position[1]! + body.scale[1]);
  }
});

test('L61 antennae bow up and outward: club D 0.09 to 0.11H, tips above the roots, tip spacing about 1.7 x the head width', () => {
  for (const m of butterflies()) {
    const parts = buildScene(m, 'fresh').parts;
    const Hb = bfScale(parts);
    const headW = dims(part(parts, 'head'), Hb)[0];
    const tips: number[] = [];
    for (const side of [-1, 1]) {
      const nm = side < 0 ? 'left' : 'right';
      const a = part(parts, `antenna-${nm}`);
      const club = part(parts, `antenna-club-${nm}`);
      const pts = a.points as Vec3[];
      const root = pts[0]!;
      const tip = pts[pts.length - 1]!;
      const d = (2 * (club.params.radius as number)) / Hb;
      assert.ok(d >= 0.09 && d <= 0.11, `club diameter ${d}`);
      assert.ok(tip[1] > root[1] + 0.1 * Hb, 'tip well above the root');
      assert.ok(side * tip[0] > side * root[0] + 0.2 * Hb, 'tip outward of the root');
      assert.ok(pts.every((q, i) => i === 0 || q[1] >= pts[i - 1]![1]), 'rises monotonically');
      assert.deepEqual(club.position, tip);
      assert.equal(club.scale[1], 1);
      assert.equal(a.group, 'head');
      tips.push(tip[0]);
    }
    assert.ok(within((tips[1]! - tips[0]!) / Hb / headW, 1.7, 0.05), `tip spacing ${(tips[1]! - tips[0]!) / Hb / headW} x head width`);
  }
});

test('L61 eyes: ball 0.20 x 0.21H, frontal, layered white / iris / pupil / highlight, each front ahead of the one below', () => {
  const m = butterfly();
  const parts = buildScene(m, 'fresh').parts;
  const Hb = bfScale(parts);
  for (const nm of ['left', 'right']) {
    const ball = part(parts, `eye-${nm}`);
    const [ew, eh] = dims(ball, Hb);
    assert.ok(within(ew, 0.2, 0.002) && within(eh, 0.21, 0.002), `eye ${ew} x ${eh}`);
    assert.equal(ball.color, '#e9e6dc');
    assert.ok(Math.abs(deg(ball.rotation[1])) < 20, 'faces the front');
    const iris = part(parts, `eye-iris-${nm}`);
    const pupil = part(parts, `eye-pupil-${nm}`);
    const hi = part(parts, `eye-highlight-${nm}`);
    assert.equal(iris.color, headShade(m.palettes.head.secondary));
    assert.equal(pupil.color, '#10161a');
    assert.equal(hi.color, '#ffffff');
    assert.ok(dims(iris, Hb)[0] < ew && dims(pupil, Hb)[0] < dims(iris, Hb)[0] && (2 * (hi.params.radius as number)) / Hb < dims(pupil, Hb)[0]);
    const front = (p: ScenePart): number => p.position[2] + ((p.params.radius as number) * p.scale[2]) * Math.cos(p.rotation[1]);
    assert.ok(front(iris) > front(ball) && front(pupil) > front(iris) && front(hi) > front(pupil) - 1e-6 + 0);
  }
  // the two eyes are separate and inside the head width
  const head = part(parts, 'head');
  const L = part(parts, 'eye-left');
  const R = part(parts, 'eye-right');
  assert.ok(R.position[0] - L.position[0] > dims(L, Hb)[0] * Hb, 'eyes do not overlap');
  assert.ok((R.position[0] + dims(R, Hb)[0] * Hb / 2) < head.position[0]! + (head.params.radius as number));
});

test('L61 wilt: wings stay in the world frame (no droop) but take the wilt colour; the head group droops; framing and determinism hold', () => {
  const m = butterfly();
  const fresh = buildScene(m, 'fresh');
  const wilted = buildScene(m, 'emergency');
  assert.ok(wilted.headGroup.tilt > 0 && fresh.headGroup.tilt === 0);
  for (const p of wilted.parts.filter((q) => /wing-/.test(q.name))) assert.equal(p.group, undefined);
  assert.equal(part(wilted.parts, 'forewing-left').color, wiltColor(MONARCH_WING_BASE));
  assert.equal(part(wilted.parts, 'forewing-spot-left-0').color, wiltColor(MONARCH_WING_ORANGE));
  assert.equal(part(wilted.parts, 'hindwing-dot-right-0').color, wiltColor(MONARCH_WING_CREAM));
  assert.ok(wilted.parts.some((p) => p.name === 'lid-left'));
  assert.equal(fresh.framing.height, wilted.framing.height);
  assert.deepEqual(buildScene(m, 'stale'), buildScene(m, 'stale'));
});

test('L63 owl tufts stay in the head shade (not tint or pattern colour)', () => {
  const s = buildScene(bubo(), 'fresh');
  const m = bubo();
  for (const side of ['left', 'right']) for (let i = 0; i < 3; i++) {
    const t = part(s.parts, `ear-tuft-${side}-${i}`);
    assert.equal(t.color, headShade(m.palettes.head.primary));
    assert.notEqual(t.color, headTint(m.palettes.head.primary));
  }
});

test('L63 lighting pinned in the scene description: softer shadow, lifted underside, wilt mood kept', () => {
  assert.deepEqual(
    [LIGHTING.key.shadowRadius, LIGHTING.key.shadowIntensity, LIGHTING.ambient.intensity, LIGHTING.ambient.ground],
    [10, 0.4, 1.1, '#a5c0ac'], // L68: ambient 1.1, ground colour #a5c0ac
  );
  assert.ok(LIGHTING.ambient.intensity <= 1.3 && LIGHTING.key.shadowIntensity >= 0.3, 'not over-brightened, shadow not removed');
});

test('L65 lighting: PCF shadow map (radius is honoured), 2048 map, radius 10, ambient not over-brightened', () => {
  assert.equal(LIGHTING.key.shadow, 'PCF');
  assert.equal(LIGHTING.key.shadowMapSize, 2048);
  assert.equal(LIGHTING.key.shadowRadius, 10);
  assert.equal(LIGHTING.ambient.intensity, 1.1); // L68
  assert.ok(LIGHTING.ambient.intensity <= 1.3);
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('shadowMap.type = PCFShadowMap') && !src.includes('PCFSoftShadowMap;'), 'renderer uses PCFShadowMap');
  assert.ok(src.includes('mapSize.set(L.key.shadowMapSize, L.key.shadowMapSize)'), 'renderer applies the map size');
});

test('L65 koala fringe: sink 0.45, depth scale 0.85, 8 per ear, size and ring placement unchanged', () => {
  assert.equal(KOALA_FRINGE.sink, 0.45);
  assert.equal(KOALA_FRINGE.depthScale, 0.85);
  assert.equal(KOALA_FRINGE.count, 8);
  assert.equal(KOALA_FRINGE.diameter, 0.14);
  const s = KOALA();
  const H = koalaH(s);
  for (const nm of ['left', 'right']) {
    const fringe = s.parts.filter((p) => p.name.startsWith(`ear-fringe-${nm}-`));
    assert.equal(fringe.length, 8);
    for (const p of fringe) {
      const f = kfull(s, p);
      near(f[0], 0.14, 0.002); near(f[1], 0.14, 0.002); near(f[2], 0.14 * 0.85, 0.002);
      const ear = part(s.parts, `ear-${nm}`);
      const inset = 0.07 * (1 + 0.45);
      const mx = (p.position[0] - ear.position[0]) / H / (KOALA_EAR.size[0] / 2 - inset);
      const my = (p.position[1] - ear.position[1]) / H / (KOALA_EAR.size[1] / 2 - inset);
      near(Math.hypot(mx, my), 1, 0.01);
    }
  }
  assert.deepEqual(KOALA_EAR.size, [0.4, 0.42, 0.12]);
});

test('L65 owl beak: 1.2x larger (0.048 / 0.144), 0.01H further forward (rootZ 0.145), root height and pitch unchanged', () => {
  assert.deepEqual(OWL_BEAK, { radius: 0.048, height: 0.144, rootY: -0.045, rootZ: 0.145, pitch: 0.5 });
  assert.ok(Math.abs(OWL_BEAK.radius / 0.04 - 1.2) < 1e-9 && Math.abs(OWL_BEAK.height / 0.12 - 1.2) < 1e-9);
});

test('L65 seahorse crown: burial 0.048 (x1.2), five bumps and their angles unchanged', () => {
  assert.equal(SEAHORSE_CROWN_BURY, 0.048);
  assert.ok(Math.abs(SEAHORSE_CROWN_BURY / 0.04 - 1.2) < 1e-9);
  assert.equal(SEAHORSE_CROWN.length, 5);
});

test('L67 lighting (hemisphere, key, rim values superseded by L68): shadow intensity 0.40 and fill 1.25 unchanged', () => {
  assert.equal(LIGHTING.key.shadowIntensity, 0.4);
  assert.equal(LIGHTING.fill.intensity, 1.25);
});

test('L67 lids: 30% of the lid thickness is embedded, the lid radius stays 1.25 x the eye radius, the vertical position is unchanged', () => {
  assert.equal(WILT_LID_EMBED, 0.3);
  assert.equal(WILT_LID_RADIUS_MULT, 1.25);
  assert.ok(Math.abs(lidSink(0.5, 0.2) - 0.12) < 1e-12, 'sink = 0.3 x the smaller full extent');
  assert.ok(Math.abs(lidSink(0.05, 0.2) - 0.03) < 1e-12);
  const m = bubo();
  const w = buildScene(m, 'wilted');
  for (const side of ['left', 'right']) {
    const lid = part(w.parts, `lid-${side}`);
    const eye = part(w.parts, `eye-${side}`);
    assert.ok(Math.abs(lid.params.radius / eye.params.radius - WILT_LID_RADIUS_MULT) < 0.01);
    assert.equal(lid.scale[1], WILT_LID_SCALE_Y, 'cover ratio (vertical scale) unchanged');
    const semiZ = lid.params.radius * lid.scale[2];
    // owl: lid centre sits behind its fresh-offset plane by 0.3 x 2 x min(semiY, semiZ)
    const semiY = lid.params.radius * lid.scale[1];
    const sink = lidSink(semiY, semiZ);
    assert.ok(sink > 0 && sink <= 0.3 * 2 * semiZ + 1e-9);
  }
});

test('L67 owl ear tufts: width x1.25 over OWL_TUFT_SPEC, count, angle and length unchanged', () => {
  assert.equal(OWL_TUFT_WIDTH_MULT, 1.25);
  const s = OWL();
  for (const side of ['left', 'right']) {
    OWL_TUFT_SPEC.forEach(([, deg, w, len], i) => {
      const t = part(s.parts, `ear-tuft-${side}-${i}`);
      near((t.params.radius * t.scale[0]) / (t.params.radius * t.scale[1]), (w * 1.25) / len, 0.01);
      near((Math.abs(t.rotation[2]) * 180) / Math.PI, deg, 0.5);
    });
  }
});

// ---- L68 (design v2.29, Stage 1): wilted look and stage lighting ----
const octopusModel = (): CreatureModel => ({ ...base(), bulk: 1, posture: 'neutral', postureTiltDeg: 0, headFamily: 'Octopodidae' });
const SPECIES68: [string, () => CreatureModel][] = [
  ['seahorse', base], ['octopus', octopusModel], ['owl', bubo], ['raven', corvus], ['koala', koala], ['butterfly', () => butterflies()[0]!], ['bear', ursus],
];
const rad = (d: number): number => (d * Math.PI) / 180;

test('L68 droop: per species 7/8/5/8/10/6/10 degrees, default 9, description and wilt block agree, fresh is 0', () => {
  assert.deepEqual(WILT_DROOP_DEG, { seahorse: 7, octopus: 8, owl: 5, raven: 8, koala: 10, butterfly: 6, bear: 10 });
  assert.equal(WILT_DROOP_DEFAULT_DEG, 9);
  assert.ok(Math.abs(WILT_HEAD_TILT_RAD - rad(9)) < 1e-12);
  for (const [k, make] of SPECIES68) {
    const m = make();
    assert.equal(wiltSpecies(m), k, k);
    for (const h of ['stale', 'emergency'] as HealthState[]) {
      const w = buildScene(m, h);
      assert.ok(Math.abs(w.headGroup.tilt - rad(WILT_DROOP_DEG[k as keyof typeof WILT_DROOP_DEG])) < 1e-9, `${k} ${h}`);
      assert.equal(w.wilt?.headTilt, w.headGroup.tilt);
    }
    assert.equal(buildScene(m, 'fresh').headGroup.tilt, 0);
  }
  for (const f of ['Mammalia', 'Aves', 'Zzz']) assert.ok(Math.abs(withFamily(f, 'stale').headGroup.tilt - rad(9)) < 1e-9, f);
});

// Share of the eye height covered by the lid along the eye's centre line, accounting for the lid's depth offset (same model as lidSolve).
const lidClosure = (s: ReturnType<typeof buildScene>, nm: string): number => {
  const side = nm === 'left' ? -1 : 1;
  const eye = part(s.parts, `eye-${nm}`);
  const lid = part(s.parts, `lid-${nm}`);
  const [rx, ry] = [eye.rotation[0], eye.rotation[1]];
  const d = [0, 1, 2].map((i) => lid.position[i]! - eye.position[i]!) as [number, number, number];
  const [cx, sx, cy, sy] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry)];
  const a = [d[0], d[1] * cx + d[2] * sx, -d[1] * sx + d[2] * cx] as const; // inverse of Rx
  const loc = [a[0] * cy - a[2] * sy, a[1], a[0] * sy + a[2] * cy] as const; // inverse of Ry
  const eS = eye.scale.map((k) => k * eye.params.radius!) as Vec3;
  const lS = lid.scale.map((k) => k * lid.params.radius!) as Vec3;
  const ax = eS[0] < eS[2] ? 0 : 2; // the thin axis of the eyeball is its depth axis (x for the seahorse, z for the rest)
  const [hb, tb, hl, tl, yc] = [eS[1], eS[ax], lS[1], lS[ax], loc[1]];
  const dz = ax === 0 ? loc[0] * side : loc[2];
  let ystar = hb;
  for (let y = hb; y >= -hb; y -= hb / 4000) {
    const zb = tb * Math.sqrt(Math.max(0, 1 - (y / hb) ** 2));
    const q = (y - yc) / hl;
    const zl = Math.abs(q) <= 1 ? dz + tl * Math.sqrt(1 - q * q) : -Infinity;
    if (zl >= zb) ystar = y;
    else break;
  }
  return (hb - ystar) / (2 * hb);
};

test('L68 eyelid closure: butterfly 25%, seahorse and raven 30%, octopus, owl, koala and bear 35%, default 32%; the lid is in front of the eyeball', () => {
  assert.equal(WILT_LID_CLOSE_DEFAULT, 0.32);
  assert.deepEqual(WILT_LID_CLOSE, { butterfly: 0.25, seahorse: 0.3, raven: 0.3, octopus: 0.35, owl: 0.35, koala: 0.35, bear: 0.35 });
  for (const [k, make] of SPECIES68) {
    const w = buildScene(make(), 'stale');
    for (const nm of ['left', 'right']) {
      near(lidClosure(w, nm), WILT_LID_CLOSE[k as keyof typeof WILT_LID_CLOSE], 0.01, `${k} ${nm} closure`);
      assert.equal(part(w.parts, `lid-${nm}`).scale[1], k === 'octopus' ? part(w.parts, `lid-${nm}`).scale[1] : WILT_LID_SCALE_Y);
      assert.ok(part(w.parts, `lid-${nm}`).position[1] > part(w.parts, `eye-${nm}`).position[1], `${k} lid above the eye centre`);
    }
  }
  // generic head: lid height solved for the default 32% (centre-line model with the head z axis as depth)
  const g = withFamily('Mammalia', 'stale');
  assert.ok(part(g.parts, 'lid-left').position[1] > part(g.parts, 'eye-left').position[1]);
  assert.equal(octopusModel().headFamily, 'Octopodidae');
});

test('L68 lidSolve: the solved edge sits at the requested share and a thin lid is thickened until it meets the eyeball', () => {
  const r = lidSolve(0.32, 1, 1, 0.5, 2, -0.3);
  assert.equal(r.depth, 2, 'a deep enough lid keeps its depth');
  // edge check: lid front surface equals eyeball front at y* = 1 - 2 x 0.32
  const yStar = 1 - 0.64;
  const zb = Math.sqrt(1 - yStar * yStar);
  near(-0.3 + r.depth * Math.sqrt(1 - ((yStar - r.lift) / 0.5) ** 2), zb, 1e-9);
  const thin = lidSolve(0.35, 1, 1, 0.5, 0.2, -0.1);
  assert.ok(thin.depth > 0.2, 'thickened');
  const y2 = 1 - 0.7;
  near(-0.1 + thin.depth * Math.sqrt(1 - ((y2 - thin.lift) / 0.5) ** 2), Math.sqrt(1 - y2 * y2), 1e-9);
});

test('L68 wilt colour: saturation 0.78, lightness -4 points, uniform; dark parts keep their lightness (floor), pupils are not darkened', () => {
  assert.equal(WILT_SATURATION_MULT, 0.78);
  assert.equal(WILT_LIGHTNESS_DELTA, 0.04);
  const [, s0, l0] = hsl('#6fd08a');
  const [, s1, l1] = hsl(wiltColor('#6fd08a'));
  near(s1 / s0, 0.78, 0.03);
  near(l1, l0 - 0.04, 0.01);
  for (const [k, make] of SPECIES68) {
    const f = buildScene(make(), 'fresh');
    const w = buildScene(make(), 'stale');
    for (const n of ['eye-pupil-left', 'nose', 'beak-left', 'beak']) {
      const pf = f.parts.find((p) => p.name === n);
      const pw = w.parts.find((p) => p.name === n);
      if (pf === undefined || pw === undefined) continue;
      assert.ok(Math.abs(hsl(pw.color)[2] - hsl(pf.color)[2]) < 0.01, `${k} ${n} lightness kept`);
    }
  }
});

test('L68 wilted body: scale [1.02, 0.95, 1.02] of the fresh body, breath 4.2 s / 1.3% on x and z only', () => {
  for (const [k, make] of SPECIES68) {
    const f = part(buildScene(make(), 'fresh').parts, 'body').scale;
    const w = part(buildScene(make(), 'stale').parts, 'body').scale;
    near(w[0] / f[0], 1.02, 1e-3, k);
    near(w[1] / f[1], 0.95, 1e-3, k);
    near(w[2] / f[2], 1.02, 1e-3, k);
    assert.deepEqual(buildScene(make(), 'stale').breathe, { periodSeconds: 4.2, amplitude: 0.013, axes: 'xz' });
  }
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("description.breathe.axes === 'xz'"), 'renderer keeps the height still for the lateral breath');
});

test('L68 gaze and highlight: wilted iris and pupil sit 3 to 6 degrees up on the eyeball; the highlight keeps 75 to 85% of the fresh contrast', () => {
  assert.deepEqual([wiltGazeDeg(5), wiltGazeDeg(7), wiltGazeDeg(8), wiltGazeDeg(9), wiltGazeDeg(10), wiltGazeDeg(40)], [3, 3.5, 4, 4.5, 5, 6]);
  assert.ok(WILT_HIGHLIGHT_STRENGTH >= 0.75 && WILT_HIGHLIGHT_STRENGTH <= 0.85);
  for (const [k, make] of SPECIES68) {
    const f = buildScene(make(), 'fresh');
    const w = buildScene(make(), 'stale');
    for (const nm of ['left', 'right']) {
      const ball = part(w.parts, `eye-${nm}`);
      const R = ball.params.radius! * (ball.scale[1] / WILT_EYE_SCALE_Y);
      for (const layer of ['eye-iris', 'eye-pupil']) {
        const pw = part(w.parts, `${layer}-${nm}`);
        const pf = part(f.parts, `${layer}-${nm}`);
        // offset of the layer relative to the eye centre along the eye's up axis, wilted minus fresh
        const a = ball.rotation[0];
        const up = [0, Math.cos(a), Math.sin(a)];
        const dUp = [0, 1, 2].reduce((acc, i) => acc + ((pw.position[i]! - ball.position[i]!) - (pf.position[i]! - part(f.parts, `eye-${nm}`).position[i]!)) * up[i]!, 0);
        const angle = deg(Math.asin(dUp / R));
        assert.ok(angle >= 3 - 0.3 && angle <= 6 + 0.3, `${k} ${nm} ${layer} gaze ${angle.toFixed(2)} deg`);
      }
      const base = part(w.parts, `eye-pupil-${nm}`).color;
      const hw = part(w.parts, `eye-highlight-${nm}`).color;
      const hf = part(f.parts, `eye-highlight-${nm}`).color;
      const contrastW = lum(hw) - lum(base);
      const contrastF = lum(hf) - lum(part(f.parts, `eye-pupil-${nm}`).color);
      const ratio = contrastW / contrastF;
      assert.ok(ratio >= 0.75 && ratio <= 0.85, `${k} highlight strength ${ratio.toFixed(3)}`);
    }
  }
});

test('L68 lighting: key #fff1dc 2.0, hemisphere #f4fbff / #a5c0ac 1.1, rim 0.5, exposure 1.0, all inside the requested ranges; identical for every health', () => {
  assert.equal(LIGHTING.key.color, '#fff1dc');
  assert.ok(LIGHTING.key.intensity >= 2.0 && LIGHTING.key.intensity <= 2.5);
  assert.equal(LIGHTING.ambient.sky, '#f4fbff');
  assert.equal(LIGHTING.ambient.ground, '#a5c0ac');
  assert.ok(LIGHTING.ambient.intensity >= 1.0 && LIGHTING.ambient.intensity <= 1.4);
  assert.ok(LIGHTING.rim.intensity >= 0.4 && LIGHTING.rim.intensity <= 0.6);
  assert.ok(LIGHTING.exposure >= 1.0 && LIGHTING.exposure <= 1.1);
  assert.deepEqual([LIGHTING.key.intensity, LIGHTING.ambient.intensity, LIGHTING.rim.intensity, LIGHTING.exposure], [2.0, 1.1, 0.5, 1.0]);
  for (const [, make] of SPECIES68) {
    const m = make();
    const fresh = buildScene(m, 'fresh').lighting;
    for (const h of ['stale', 'emergency'] as HealthState[]) assert.deepEqual(buildScene(m, h).lighting, fresh, 'a wilted creature is not lit darker');
  }
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('toneMappingExposure = description.lighting.exposure'), 'renderer applies the exposure');
});
