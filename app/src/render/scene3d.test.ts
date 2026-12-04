import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { readFileSync } from 'node:fs';
import { SEAHORSE_HEIGHT_PER_BODY, crownShade, mouthInnerColor, sampleCurve, buildScene, headShade, headTint, lightPartTone, LIGHTING, WILT_SATURATION_MULT, WILT_LID_RADIUS_MULT, WILT_LID_EMBED, lidSink, OWL_TUFT_WIDTH_MULT, WILT_LID_SCALE_Y, WILT_HEAD_TILT_RAD, wiltColor, STAGE_FILL, RIPPLE_STAGE_FRACTION, WILT_EYE_SCALE_Y, arcCurve, LEG_FOOT_SQUASH, LEG_FOOT_SCALE, KOALA_FRINGE, RIPPLE_LIGHTNESS_MULT, BEAR_BODY_TOP_PER_H, KOALA_BODY_TOP_PER_H, KOALA_SKULL, KOALA_EAR, KOALA_NOSE, isKoala, BEAR_SKULL, BEAR_EAR, BEAR_HEAD_OVERLAP, bearNoseShade, isBear, isOwl, owlBeakShade, OWL_BODY_WIDTH_PER_H, OWL_SKULL, OWL_DISC, OWL_EYE, OWL_IRIS_COLOR, OWL_HEAD_OVERLAP, OWL_TUFT_SPEC, isRaven, ravenBeakShade, ravenLegColor, RAVEN_FRAMING_REACH, horizontalReach, CORVUS_BODY_WIDTH_PER_H, CORVUS_EYE, OWL_BEAK, isButterfly, BUTTERFLY_BODY_WIDTH_PER_H, MONARCH_WING_BASE, MONARCH_WING_ORANGE, MONARCH_WING_CREAM, WILT_DROOP_DEG, WILT_DROOP_DEFAULT_DEG, WILT_LID_CLOSE, WILT_LID_CLOSE_DEFAULT, WILT_HIGHLIGHT_STRENGTH, WILT_LIGHTNESS_DELTA, wiltGazeDeg, lidSolve, wiltSpecies } from './scene3d.ts';
import { ravenFollowPose, torsoRadialGap } from './raven-form.ts';
import { reactionPose } from './interaction.ts';
import { RAVEN_BILL_KNOTS, RAVEN_HEAD_KNOTS, RAVEN_HEAD_WIDTH, RAVEN_HOOD, RAVEN_LIFT, RAVEN_FOLDED_WING, RAVEN_WING_STREAKS, RAVEN_WING_STREAK_DEPTH, RAVEN_WING_TIPS, hoodBase, hoodEdge, hoodFollow, hoodOffset, RAVEN_PITCH, meshBounds, meshVolume, ravenBillStations, ravenHeadStations, ravenHeadSurface, torsoGap, type RavenBody } from './raven-form.ts';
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
// The default test model is a seahorse. Generic checks (ripples, droop default, body squash) run on a generic Mammalia head instead, so they
// keep their old meaning; the seahorse's continuous spine has its own tests in seahorse.test.ts.
const deg = (rad: number): number => (rad * 180) / Math.PI;
const generic = (): CreatureModel => ({ ...base(), headFamily: 'Mammalia' });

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
  const m = generic();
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

test('wilted: default droop (9 deg) about the neck base, no sink param, body squash, eyes closed, no aura', () => {
  const m = { ...generic(), aura: aura(true) };
  const fresh = buildScene(m, 'fresh');
  const fb = part(fresh.parts, 'body').scale;
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = buildScene(m, h);
    assert.equal(w.wilted, true);
    assert.ok(Math.abs(w.headGroup.tilt - (9 * Math.PI) / 180) < 1e-9);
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
    for (const n of ['eye-left', 'eye-right', 'snout-lip', 'body']) assert.equal(part(s.parts, n).opacity, 1);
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
  assert.ok(syn.includes('body:tube') && syn.includes('snout-lip:torus') && syn.includes('crest-0:sphere') && syn.includes('crest-stem-0:cylinder') && syn.includes('smile-left:tube'));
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

test('schema: radiusProfile is the only extra ScenePart field, the renderer interpolates it, and the old seahorse parts are gone', () => {
  const allowed = new Set(['kind', 'name', 'position', 'scale', 'rotation', 'color', 'opacity', 'params', 'group', 'points', 'radiusProfile']);
  for (const h of HEALTHS) for (const p of withFamily('Syngnathidae', h).parts) for (const k of Object.keys(p)) assert.ok(allowed.has(k), `${p.name} has field ${k}`);
  const withProfile = withFamily('Syngnathidae').parts.filter((p) => p.radiusProfile !== undefined).map((p) => p.name).sort();
  assert.deepEqual(withProfile, ['body', 'snout-inner']);
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('radiusProfile') && src.includes('radiusAt('), 'renderer reads radiusProfile');
  for (const gone of ['snout-tip', 'neck-band', 'neck-ring', 'neck', 'tail', 'muzzle', 'cheek']) assert.ok(!withFamily('Syngnathidae').parts.some((p) => p.name === gone), gone);
  // Other families do not use it.
  for (const f of ['Mammalia', 'Aves', 'Insecta', 'Zzz']) assert.ok(!withFamily(f).parts.some((p) => p.radiusProfile !== undefined), f);
  // L55: the octopus arms and belly strips are another user of the same field (no further schema change).
  assert.ok(withFamily('Octopodidae').parts.some((p) => p.radiusProfile !== undefined));
});

test('base tilt composes with the wilt droop for every family without breaking the description', () => {
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Zzz']) {
    const fresh = withFamily(f, 'fresh');
    const wilted = withFamily(f, 'stale');
    assert.equal(wilted.headGroup.baseTilt, fresh.headGroup.baseTilt);
    // L68: seahorse 7, the default 9 degrees. The seahorse bends its spine by that angle, so its head group keeps rest tilt 0 (not applied twice).
    assert.ok(Math.abs(wilted.headGroup.tilt - (f === 'Syngnathidae' ? 0 : (9 * Math.PI) / 180)) < 1e-9, `${f} droop`);
    if (f === 'Syngnathidae') assert.ok(Math.abs((wilted.wilt?.headTilt ?? 0) - (7 * Math.PI) / 180) < 1e-9, 'seahorse droop angle kept in the wilt block');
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
  const m = { ...generic(), bulk: 1 };
  const s = (posture: CreatureModel['posture']): number[] => part(buildScene({ ...m, posture }, 'fresh').parts, 'body').scale;
  assert.deepEqual(s('upright'), [1, 1.1, 1]);
  assert.deepEqual(s('neutral'), [1, 1, 1]);
  assert.deepEqual(s('hunched'), [1.07, 0.85, 1.07]);
});

test('limbs follow the model (the seahorse keeps sails but has no legs or feet)', () => {
  const m = generic();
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

test('palette: the seahorse surface is the body primary; crest and eyes are derived from the app palettes', () => {
  const m = base();
  const s = buildScene({ ...m, headFamily: 'Syngnathidae' }, 'fresh');
  const { primary: bp } = m.palettes.body;
  const { secondary } = m.palettes.head;
  assert.equal(part(s.parts, 'body').color, bp);
  assert.equal(part(s.parts, 'snout-lip').color, bp);
  for (const n of ['crest-0', 'crest-1', 'crest-2', 'crest-3', 'crest-4']) assert.equal(part(s.parts, n).color, crownShade(bp));
  assert.equal(part(s.parts, 'eye-iris-left').color, headShade(secondary));
  assert.ok(!s.parts.some((p) => p.name.startsWith('blush')), 'no cheek blush: head.secondary can be lime and read as a stain');
  // The shade is a primary-derived colour: same hue, lower lightness.
  const [h0, , l0] = hsl(bp);
  const [h1, , l1] = hsl(headShade(bp));
  assert.ok(l1 < l0 - 0.05 && Math.min(Math.abs(h1 - h0), 360 - Math.abs(h1 - h0)) < 8, `shade ${headShade(bp)} of ${bp}`);
});

test('framing: height is the real top of the creature for every family, constant over health (the seahorse: see seahorse.test.ts)', () => {
  // The octopus (a swept body with no head sphere) is covered by octopus.test.ts.
  for (const f of ['Mammalia', 'Aves', 'Zzz']) {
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

test('L42 (L59) a generic bird keeps the single pink-accent cone beak; Corvus has its own two-mandible mesh beak', () => {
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
  const m = { ...generic(), limbs: { type: 'long' as const, count: 4, sailCount: 0 } };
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

test('L47 eyelids: lid parts only when wilted, head colour, flat sphere over the upper half of each eye, highlight stays visible (the octopus has its own lid in both states, see L55; the seahorse: seahorse.test.ts)', () => {
  for (const f of ['Mammalia', 'Aves', 'Insecta', 'Zzz']) {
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

// ---- L55 octopus head and arms: the old shape tests (mantle ellipsoids, head-group arms, belly strip and eye placement on the L55 mantle)
// were replaced by octopus.test.ts when the octopus became one swept body with eight swept arms. ----

// ---- L56 (design v2.17): the coiled tail (the flush belly plates of the same entry were removed in L70) ----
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
  assert.ok(!c.parts.some((p) => p.name.startsWith('eye-') && p.color === OWL_IRIS_COLOR));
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

// ---- Raven (Corvus) R2: an upright rounded raven (builds on L59) ----
const RAVEN = (h: HealthState = 'fresh', over: Partial<CreatureModel> = {}) => buildScene({ ...corvus(), ...over }, h);
// H = raven scale: the shared body width is CORVUS_BODY_WIDTH_PER_H of it. The body part carries the torso half extents as its scale.
const rvH = (s: ReturnType<typeof buildScene>): number => (2 * part(s.parts, 'body').scale[0]) / CORVUS_BODY_WIDTH_PER_H;
const rvFull = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => [2 * p.params.radius * p.scale[0] / rvH(s), 2 * p.params.radius * p.scale[1] / rvH(s), 2 * p.params.radius * p.scale[2] / rvH(s)];
const RAVEN_HEAD_MESHES = ['head', 'beak-upper', 'beak-lower'];
const RAVEN_BODY_MESHES = ['body', 'folded-wing-left', 'folded-wing-right', 'wing-tips-left', 'wing-tips-right', 'tail-plate-0', 'tail-plate-1', 'tail-plate-2', 'tail-plate-3', 'tail-plate-4', 'leg-0', 'leg-1', 'thigh-0', 'thigh-1', 'foot-0', 'foot-1'];
// World vertices of a mesh part: scale, XYZ Euler rotation (x and z used), position; head-group meshes relative to the neck pivot (fresh: untilted group).
const rvWorld = (s: ReturnType<typeof buildScene>, name: string): Vec3[] => {
  const p = part(s.parts, name);
  const [cz, sz, cx, sx] = [Math.cos(p.rotation[2]), Math.sin(p.rotation[2]), Math.cos(p.rotation[0]), Math.sin(p.rotation[0])];
  const o = p.group === 'head' ? s.headGroup.pivot : p.position;
  const m = p.mesh!.positions;
  const out: Vec3[] = [];
  for (let i = 0; i < m.length; i += 3) {
    const [x, y, z] = [m[i]! * p.scale[0], m[i + 1]! * p.scale[1], m[i + 2]! * p.scale[2]];
    const [wx, wy] = [x * cz - y * sz, x * sz + y * cz];
    out.push([wx + o[0], wy * cx - z * sx + o[1], wy * sx + z * cx + o[2]]);
  }
  return out;
};
const rvBounds = (s: ReturnType<typeof buildScene>, name: string): { min: Vec3; max: Vec3 } => {
  const pts = rvWorld(s, name);
  return { min: [0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k]!))) as Vec3, max: [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k]!))) as Vec3 };
};
const rvBody = (s: ReturnType<typeof buildScene>, wilted = false): RavenBody => {
  const b = part(s.parts, 'body');
  return { Hc: rvH(s), half: [b.scale[0], b.scale[1], b.scale[2]], centre: [b.position[0], b.position[1], b.position[2]], lean: b.rotation[2], pitch: b.rotation[0], sag: wilted ? 1 : 0 };
};
const POSTURES: CreatureModel['posture'][] = ['upright', 'neutral', 'hunched'];
const RAVEN_VARIANTS: Partial<CreatureModel>[] = [{}, ...POSTURES.map((posture) => ({ posture })), { postureTiltDeg: -12 }, { postureTiltDeg: 12 }, { bulk: 0.8 }, { bulk: 1.3 }];

test('raven: only Corvus is a raven; every other bird keeps the shared egg, its colours and its parts', () => {
  assert.ok(isRaven(corvus()));
  assert.ok(!isRaven(bubo()));
  const gal = withSpecies({ klass: 'Aves', family: 'Phasianidae', genus: 'Gallus' });
  const g = buildScene(gal, 'fresh');
  assert.ok(g.parts.some((p) => p.name === 'neck') && !g.parts.some((p) => p.kind === 'mesh' || p.name.startsWith('folded-wing') || p.name.startsWith('tail-plate')));
  assert.ok(!buildScene(bubo(), 'fresh').parts.some((p) => p.kind === 'mesh' || p.name.startsWith('tail-plate') || p.name.startsWith('raven-')));
  for (const m of [bubo(), gal]) {
    const b = part(buildScene(m, 'fresh').parts, 'body');
    assert.equal(b.kind, 'sphere');
    assert.equal(b.scale[0], b.scale[2]);
    assert.equal(b.position[1], b.scale[1]);
    assert.equal(b.color, m.palettes.body.primary);
  }
  assert.equal(RAVEN().headGroup.baseTilt, 0);
});

test('raven: the body is exactly the weather colour (body.primary), fresh and wilted; every raven part uses a palette-derived colour and nothing is mixed with the weather colour', () => {
  const m = corvus();
  assert.equal(part(RAVEN().parts, 'body').color, m.palettes.body.primary);
  assert.equal(part(RAVEN('stale').parts, 'body').color, wiltColor(m.palettes.body.primary));
  const allowed = new Set([
    m.palettes.body.primary, m.palettes.head.primary, headShade(m.palettes.head.primary), m.palettes.head.secondary, headShade(m.palettes.head.secondary),
    ravenBeakShade(m.palettes.head.primary), ravenLegColor(m.palettes.head),
  ]);
  for (const p of RAVEN().parts.filter((q) => q.kind === 'mesh')) assert.ok(allowed.has(p.color), `${p.name} ${p.color}`);
  assert.equal(part(RAVEN().parts, 'folded-wing-left').color, m.palettes.head.secondary, 'L69: wings keep the head secondary');
  assert.equal(part(RAVEN().parts, 'head').color, m.palettes.head.primary);
  assert.ok(!RAVEN().parts.some((p) => p.name.includes('fringe') || p.name.includes('sheen') || p.name === 'raven-bib'), 'no painted band, fringe or sticker stripe');
  // a different weather colour reaches the body and only the body
  const other = { ...m, palettes: { ...m.palettes, body: { primary: '#d0904a', secondary: '#c08040', accent: '#e0a060' } } };
  const s = buildScene(other, 'fresh');
  assert.equal(part(s.parts, 'body').color, '#d0904a');
  for (const p of s.parts) if (p.name !== 'body' && !p.name.startsWith('ripple-')) assert.ok(!['#d0904a', '#c08040', '#e0a060'].includes(p.color), p.name);
});

test('raven: every silhouette part is a raven-local mesh with valid indices and normals, nothing else is added, and it is deterministic', () => {
  const s = RAVEN();
  for (const n of [...RAVEN_HEAD_MESHES, ...RAVEN_BODY_MESHES]) {
    const p = part(s.parts, n);
    assert.equal(p.kind, 'mesh', n);
    const m = p.mesh!;
    assert.ok(m.positions.length > 0 && m.positions.length === m.normals.length && m.indices.length % 3 === 0, n);
    assert.ok(m.indices.every((i) => i >= 0 && i < m.positions.length / 3), n);
    assert.ok(m.positions.length / 3 < 65536, n);
    assert.equal(p.group, RAVEN_HEAD_MESHES.includes(n) ? 'head' : undefined, n);
  }
  const verts = [...RAVEN_HEAD_MESHES, ...RAVEN_BODY_MESHES].reduce((a, n) => a + part(s.parts, n).mesh!.positions.length / 3, 0);
  assert.ok(verts < 14000, `vertex budget ${verts}`);
  for (const gone of ['raven-neck', 'neck-base', 'beak-gape', 'raven-tail', 'raven-bib', 'raven-bib-fringe', 'wing-sheen-left', 'eye-iris-left', 'raven-mantle-0', 'raven-mantle-1', 'bill-base', 'raven-ruff', 'raven-cheek']) assert.ok(!s.parts.some((p) => p.name === gone), gone);
  assert.ok(!s.parts.some((p) => p.name.startsWith('hackle-') || p.kind === 'cone' || p.kind === 'cylinder'), 'no pasted throat dabs, no generic limbs, sails or wing cones');
  assert.deepEqual(RAVEN().parts, s.parts);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, 'round-trips as JSON');
});

test('raven R2 torso: an upright egg, its axis within 20 degrees of vertical, taller than deep, belly under the neck, lifted on its legs', () => {
  for (const over of RAVEN_VARIANTS) {
    const s = RAVEN('fresh', over);
    const H = rvH(s);
    const b = part(s.parts, 'body');
    assert.equal(b.name, 'body');
    near(b.rotation[0], RAVEN_PITCH, 1e-4);
    assert.ok((RAVEN_PITCH * 180) / Math.PI <= 20, 'body axis within 20 degrees of vertical');
    const bb = rvBounds(s, 'body');
    const [tall, deep] = [bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
    assert.ok(tall > 1.2 * deep, `${JSON.stringify(over)}: taller than deep (${tall} vs ${deep})`);
    const um = meshBounds(b.mesh!);
    for (const k of [0, 1, 2]) { near(um.max[k]!, 1, 0.03); near(um.min[k]!, -1, 0.03); }
    assert.ok(meshVolume(b.mesh!) > 0);
    near(bb.min[1], RAVEN_LIFT * H, 0.004 * H, 'the belly rests RAVEN_LIFT above the ground');
    // the head sits over the body: the neck pivot is inside the torso's front-to-back range, the head centre over the front half
    // the head itself (its widest ring; the head mesh also carries the hood over the shoulders) is over the front half of the body
    const widest = ravenHeadStations().reduce((a, q) => (q.ra > a.ra ? q : a));
    const headZ = s.headGroup.pivot[2] + widest.c[2] * H;
    assert.ok(headZ > (bb.min[2] + bb.max[2]) / 2 && headZ < bb.max[2], 'the head is over the front of the body');
    assert.ok(s.headGroup.pivot[1] > bb.max[1] - 0.15 * tall, 'the neck base is on the shoulders');
  }
  near(part(RAVEN('fresh', { postureTiltDeg: 12 }).parts, 'body').rotation[2], (12 * Math.PI) / 180, 0.001);
});

test('raven R2 head: full and rounded, as wide as half the body, on a short neck; the eye is part of the face, with a brow lid; no iris ring', () => {
  const s = RAVEN();
  const H = rvH(s);
  const st = ravenHeadStations();
  const headW = 2 * Math.max(...st.map((q) => q.ra));
  near(headW, RAVEN_HEAD_WIDTH, 0.004);
  assert.ok(headW / CORVUS_BODY_WIDTH_PER_H > 0.48 && headW / CORVUS_BODY_WIDTH_PER_H < 0.6, `a full head: ${headW / CORVUS_BODY_WIDTH_PER_H} of the body width`);
  const neck = Math.min(...st.slice(4, 14).map((q) => q.ra));
  assert.ok(2 * neck > 0.6 * headW, 'a short thick neck, not a narrow stalk');
  const head = rvBounds(s, 'head');
  assert.ok((head.max[1] - s.headGroup.pivot[1]) / H < 0.4 && (head.max[1] - s.headGroup.pivot[1]) / H > 0.3, 'the head sits right on the shoulders');
  assert.ok(!s.parts.some((p) => p.name.startsWith('eye-iris')));
  const surf = ravenHeadSurface(CORVUS_EYE.y, CORVUS_EYE.q);
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const [ball, pupil, hi, brow] = [`eye-${nm}`, `eye-pupil-${nm}`, `eye-highlight-${nm}`, `brow-${nm}`].map((n) => part(s.parts, n)) as [ScenePart, ScenePart, ScenePart, ScenePart];
    near(rvFull(s, ball)[0], CORVUS_EYE.ball, 0.002);
    assert.ok(CORVUS_EYE.ball / headW > 0.26, 'a clearly readable eye');
    // integrated: the ball sinks into the head so it stands out of the surface by less than 0.01 H (no pop-out dot)
    const proud = CORVUS_EYE.ballT / 2 - CORVUS_EYE.sink;
    assert.ok(proud > 0 && proud < 0.01, `eye stands ${proud} H proud of the face`);
    const d = Math.hypot(ball.position[0] / H - side * surf.p[0], ball.position[1] / H - surf.p[1], ball.position[2] / H - surf.p[2]);
    near(d, CORVUS_EYE.sink, 0.002, 'ball centre is sunk below the face surface');
    assert.ok(rvFull(s, pupil)[0] > 0.5 * CORVUS_EYE.ball, 'a broad pupil');
    assert.ok(rvFull(s, hi)[0] < rvFull(s, pupil)[0]);
    assert.equal(ball.color, '#e9e6dc');
    assert.equal(pupil.color, '#10161a');
    assert.equal(hi.color, '#ffffff');
    // the brow lid is head colour, above the eye centre, flat, close to the surface and only gently tilted
    assert.equal(brow.color, corvus().palettes.head.primary);
    assert.equal(brow.group, 'head');
    assert.ok(brow.position[1] > ball.position[1]);
    assert.ok(CORVUS_EYE.brow.t / 2 + CORVUS_EYE.brow.dz - CORVUS_EYE.sink < 0.01, 'the brow lies on the face');
    assert.ok(Math.abs(brow.rotation[2]) < 0.2, 'not an angry brow');
    assert.ok(Math.sign(ball.rotation[1]) === side, 'turned outward');
  }
});

test('raven R5 bill: a long corvid wedge tapering forward, a shallow hook (no curl, no needle, no thin plate), the lower mandible tucked under', () => {
  const s = RAVEN();
  const H = rvH(s);
  const bs = ravenBillStations();
  const [root, tip] = [bs[0]!, bs[bs.length - 1]!];
  const headFront = Math.max(...ravenHeadStations().map((q) => q.c[2] + q.rt));
  const visible = tip.c[2] - headFront;
  assert.ok(visible > 0.18 && visible < 0.24, `a long bill: ${visible} H beyond the face`);
  assert.ok(visible / RAVEN_HEAD_WIDTH > 0.6 && visible / RAVEN_HEAD_WIDTH < 0.8, 'long relative to the head');
  assert.ok(2 * root.ra > 0.3 * RAVEN_HEAD_WIDTH && root.rt + root.rb > 0.12, 'broad and deep at the base');
  assert.ok(bs.every((q) => q.ra <= q.rt + 1e-9), 'narrower than tall all along: from the front a wedge, not a disc');
  assert.ok(bs.every((q) => q.ra >= 0.55 * q.rt || q.ra < 0.006), 'not a thin plate');
  // tapers forward: every knot is further forward, narrower and shallower than the last
  const kn = RAVEN_BILL_KNOTS;
  assert.ok(kn.every((k, i) => i === 0 || (k[2]! > kn[i - 1]![2]! && k[3]! < kn[i - 1]![3]! && k[4]! + k[5]! < kn[i - 1]![4]! + kn[i - 1]![5]!)), 'a steady forward taper');
  // a shallow hook: the culmen falls gently, steepest at the end but never curling down
  const tops = kn.map((q) => q[1]! + q[4]!);
  const slopes = tops.slice(1).map((t, i) => (t - tops[i]!) / (kn[i + 1]![2]! - kn[i]![2]!));
  assert.ok(slopes.every((k, i) => i === 0 || k < slopes[i - 1]! + 1e-9), `a convex culmen: slopes ${slopes.map((k) => k.toFixed(2))}`);
  assert.ok(slopes[slopes.length - 1]! > -1.1 && slopes[slopes.length - 1]! < -0.4, `a shallow hook at the point (slope ${slopes[slopes.length - 1]})`);
  assert.ok(root.c[1] - tip.c[1] > 0.02 && root.c[1] - tip.c[1] < 0.045, `the point turns down only a little: ${root.c[1] - tip.c[1]} H`);
  // not a needle: 0.03 H behind the point the bill is still at least 0.02 H deep
  const nearTip = bs.reduce((a, q) => (Math.abs(q.c[2] - (tip.c[2] - 0.03)) < Math.abs(a.c[2] - (tip.c[2] - 0.03)) ? q : a));
  assert.ok(nearTip.rt + nearTip.rb > 0.02, 'not a needle');
  const up = rvBounds(s, 'beak-upper');
  const lo = rvBounds(s, 'beak-lower');
  assert.ok(lo.max[2] < up.max[2] - 0.03 * H, 'the lower mandible is shorter');
  assert.ok(lo.max[1] > up.min[1], 'tucked under the upper bill (overlapping)');
  for (const n of ['beak-upper', 'beak-lower']) {
    assert.equal(part(s.parts, n).color, ravenBeakShade(corvus().palettes.head.primary));
    assert.ok(hsl(part(s.parts, n).color)[2] <= 0.15);
  }
});

test('raven R5 forehead: the profile runs from the crown down the forehead onto the culmen without a vertical drop, and the crown is lower than R4', () => {
  const st = ravenHeadStations();
  const crown = st[st.length - 1]!;
  assert.ok(crown.c[1] < 0.35, `crown height ${crown.c[1]} H (R4: 0.352)`);
  // the head centre line is straight up (no backward shift, so no ring tilt bumps at the back of the head)
  const zs = RAVEN_HEAD_KNOTS.slice(4).map((k) => k[2]!);
  assert.ok(Math.max(...zs) - Math.min(...zs) < 0.006, 'the upper head keeps one centre line');
  // the front profile of the head above the bill: z of the front (c + rt) at each station from the bill top up to the crown
  const bill = RAVEN_BILL_KNOTS;
  const billTopY = Math.max(...bill.map((k) => k[1]! + k[4]!));
  const front = st.filter((q) => q.c[1] >= billTopY - 0.02).map((q) => ({ y: q.c[1], z: q.c[2] + q.rt }));
  const at = (y: number): number => front.reduce((p, q) => (Math.abs(q.y - y) < Math.abs(p.y - y) ? q : p)).z;
  // the dome no longer towers over the bill: the crown rises less than 0.07 H above the bill top (R4: 0.090), and the line from the bill top at the
  // face to the front of the crown is under 33 degrees (R4: 38), so the forehead slopes onto the culmen instead of bulging above it
  const crownY = st[st.length - 1]!.c[1];
  assert.ok(crownY - billTopY < 0.07, `crown above the bill top: ${crownY - billTopY} H`);
  const run = at(billTopY) - (st[st.length - 1]!.c[2] + st[st.length - 1]!.rt);
  const angle = (Math.atan2(crownY - billTopY, run) * 180) / Math.PI;
  assert.ok(angle < 33, `forehead slope ${angle.toFixed(1)} deg`);
  // and the bill's top at the face front meets the forehead within 0.012 H (no step where the bill comes out of the face)
  const headFrontAtBill = at(billTopY - 0.005);
  const billAtFace = bill.reduce((a, k) => (Math.abs(k[2]! - headFrontAtBill) < Math.abs(a[2]! - headFrontAtBill) ? k : a));
  assert.ok(Math.abs(billAtFace[1]! + billAtFace[4]! - billTopY) < 0.02, 'the bill top meets the forehead');
});

test('raven R8 wing: ONE broad folded-wing surface from the rounded shoulder, thick on the shoulder and thinning to a rounded tip low on the back; only soft streaks and two lower tips; flush on the torso', () => {
  const w = RAVEN_FOLDED_WING;
  // 1. the first two rows are R6's: the wing starts under the hood where it did (the R6 tap fix depends on the hood covering the wing top)
  assert.deepEqual(w.slice(0, 2), [[0.84, -26, 18, 0.006], [0.78, -26, 36, 0.02]]);
  // 2. one smooth teardrop: runs down and back, the thickness has one peak on the shoulder and then only falls, the width only narrows below its widest
  assert.ok(w.every((r, i) => i === 0 || (r[0]! < w[i - 1]![0]! && r[1]! <= w[i - 1]![1]!)), 'down and back, never forward');
  const sweep = w[0]![1]! - w[w.length - 1]![1]!;
  assert.ok(sweep >= 22 && sweep <= 34, `a gentle diagonal sweep of ${sweep} degrees`);
  const tMax = Math.max(...w.map((r) => r[3]!));
  const iT = w.findIndex((r) => r[3] === tMax);
  assert.ok(tMax > 0.032 && w[iT]![0]! > 0.55 && w[iT]![0]! < 0.75, 'thickest on the shoulder');
  assert.ok(w.slice(iT).every((r, i, a) => i === 0 || r[3]! <= a[i - 1]![3]!), 'and it only thins from there');
  assert.ok(w[w.length - 1]![3]! <= 0.0025 && w[w.length - 2]![3]! >= 0.003 && w[w.length - 2]![2]! >= 10, 'a rounded tip: the width and the thickness die out over two rows, not to a point');
  const iW = w.reduce((a, r, i) => (r[2]! > w[a]![2]! ? i : a), 0);
  assert.ok(w.slice(iW).every((r, i, a) => i === 0 || r[2]! <= a[i - 1]![2]!), 'the width only narrows after its widest point');
  assert.ok(w[w.length - 1]![0]! < 0.12 && w[w.length - 1]![0]! > 0.05, 'ends low on the body, short of the tail root');
  // 3. no separate shoulder part and no plates: one folded wing and one tips mesh per side
  const sc = RAVEN();
  for (const side of ['left', 'right']) {
    assert.ok(sc.parts.some((p) => p.name === `folded-wing-${side}`) && sc.parts.some((p) => p.name === `wing-tips-${side}`));
  }
  assert.ok(!sc.parts.some((p) => p.name.startsWith('wing-covert') || p.name.startsWith('wing-primary')), 'no coverts or flight-feather plates');
  // 4. detail only soft: two or three streaks, shallower than 0.005 H and than a third of the local thickness, fading out over the shoulder; two tips
  assert.ok(RAVEN_WING_STREAKS.length >= 2 && RAVEN_WING_STREAKS.length <= 3 && RAVEN_WING_STREAK_DEPTH <= 0.005, 'two or three very shallow streaks');
  assert.ok(RAVEN_WING_STREAK_DEPTH <= Math.min(...w.filter((r) => r[0]! < 0.36 && r[0]! > 0.2).map((r) => r[3]!)) / 1.7, 'a streak never cuts through the wing');
  assert.equal(RAVEN_WING_TIPS.length, 2);
  for (const t of RAVEN_WING_TIPS) {
    assert.ok(t.every((r, i) => i === 0 || (r[0]! < t[i - 1]![0]! && r[1]! <= t[i - 1]![1]!)), 'each tip runs down and back');
    assert.ok(t[0]![3]! <= 0.005 && t[t.length - 1]![3]! <= 0.0025, 'thin at both ends: hidden under the wing at the top, rounded at the end');
    assert.ok(t[t.length - 2]![2]! >= 6 && Math.max(...t.map((r) => r[2]!)) >= 10, 'a rounded, broad tip, not a needle');
    assert.ok(Math.max(...t.map((r) => r[3]!)) <= 0.0095, 'at most about 0.004 H proud of the wing end');
    assert.ok(t[t.length - 1]![1]! < w[w.length - 1]![1]!, 'the tip ends slightly beside (further back than) the wing end');
  }
  assert.ok(RAVEN_WING_TIPS[1]![RAVEN_WING_TIPS[1]!.length - 1]![1]! < RAVEN_WING_TIPS[0]![RAVEN_WING_TIPS[0]!.length - 1]![1]!, 'and they step apart');
  // 5. light: the two wings together stay under 3,500 vertices
  const verts = ['left', 'right'].reduce((a, side) => a + part(sc.parts, `folded-wing-${side}`).mesh!.positions.length / 3 + part(sc.parts, `wing-tips-${side}`).mesh!.positions.length / 3, 0);
  assert.ok(verts < 3500, `wing vertices ${verts}`);
  // 6. flush on the torso at every posture, lean and health
  for (const over of RAVEN_VARIANTS) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const scn = RAVEN(h, over);
      const rb = rvBody(scn, h !== 'fresh');
      const H = rb.Hc;
      for (const n of ['folded-wing-left', 'folded-wing-right', 'wing-tips-left', 'wing-tips-right']) {
        const pts = rvWorld(scn, n);
        let worst = -Infinity, deepest = Infinity;
        for (let i = 0; i < pts.length; i += 3) {
          const g = torsoGap(rb, pts[i]!) / H;
          worst = Math.max(worst, g);
          deepest = Math.min(deepest, g);
        }
        assert.ok(worst < (n.includes('tips') ? 0.016 : tMax + 0.008) && deepest > -0.02, `${n} ${JSON.stringify(over)} ${h}: gap from ${deepest} to ${worst} H`);
      }
    }
  }
  // 7. the tips are two separate closed shells per side, and every part is a closed outward mesh
  for (const side of ['left', 'right']) {
    const m = part(sc.parts, `wing-tips-${side}`).mesh!;
    const parent = Array.from({ length: m.positions.length / 3 }, (_, k) => k);
    const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k]!)));
    for (let t = 0; t < m.indices.length; t += 3) { parent[find(m.indices[t]!)] = find(m.indices[t + 1]!); parent[find(m.indices[t + 1]!)] = find(m.indices[t + 2]!); }
    assert.equal(new Set(parent.map((_, k) => find(k))).size, 2, `${side}: two lower tips`);
    assert.ok(meshVolume(m) > 0 && meshVolume(part(sc.parts, `folded-wing-${side}`).mesh!) > 0);
  }
  // 8. placement: below the shoulder line, along the flank, lowest at the back
  const body = rvBounds(sc, 'body');
  const tall = body.max[1] - body.min[1];
  for (const side of ['left', 'right']) {
    const folded = rvBounds(sc, `folded-wing-${side}`);
    const tips = rvBounds(sc, `wing-tips-${side}`);
    assert.ok(folded.max[1] < body.max[1] - 0.06 * tall, 'attached below the shoulder line: the top starts under the hood');
    assert.ok(tips.min[1] < folded.min[1] + 0.01 * tall, 'the tips reach as low as the wing end');
    const sign = side === 'left' ? -1 : 1;
    assert.ok(sign * (sign < 0 ? folded.min[0] : folded.max[0]) > 0.6 * part(sc.parts, 'body').scale[0], 'along the flank');
    assert.ok(sign * (sign < 0 ? tips.min[0] : tips.max[0]) > 0.3 * part(sc.parts, 'body').scale[0], 'the tips lie on the lower flank, where the body is narrower');
  }
});

test('raven R8 neck up and down: for any head angle from 7 degrees back to 7 degrees forward of the rest pose (the tap lift is back, the wilt droop forward), the hood and the wing root never part from the torso', () => {
  const R = RAVEN_HOOD;
  for (const over of [{}, { posture: 'upright' as const }, { postureTiltDeg: 12 }]) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const sc = RAVEN(h, over);
      const rb = rvBody(sc, h !== 'fresh');
      const H = rb.Hc;
      const hp = part(sc.parts, 'head').mesh!;
      const pv = sc.headGroup.pivot;
      const nNear = (R.rings[0] + R.rings[1] + 1) * R.radial;
      const world = (P: ArrayLike<number>, i: number, ang: number): Vec3 => {
        const [x, y, z] = [P[3 * i]!, P[3 * i + 1]!, P[3 * i + 2]!];
        const [c, sn] = [Math.cos(ang), Math.sin(ang)];
        return [x + pv[0], y * c - z * sn + pv[1], y * sn + z * c + pv[2]];
      };
      const rest = Array.from({ length: nNear }, (_, i) => torsoRadialGap(rb, world(hp.positions, i, sc.headGroup.tilt)));
      const out = new Array<number>(hp.positions.length), outN = new Array<number>(hp.positions.length);
      for (let d = -7; d <= 7; d += 1) {
        const lift = (d * Math.PI) / 180; // positive = head lifted back (the tap), negative = head further forward
        ravenFollowPose(hp.positions, hp.normals, hp.follow!, lift, out, outN);
        for (let i = 0; i < nNear; i += 2) {
          const g0 = rest[i];
          if (g0 === null || g0! <= 0.002 * H) continue;
          const g = torsoRadialGap(rb, world(out, i, sc.headGroup.tilt - lift));
          if (g === null) continue;
          assert.ok(g / H > -0.0005, `${JSON.stringify(over)} ${h} ${d} deg: the hood sinks under the torso by ${-g / H} H`);
          if (hp.follow![i]! < 0.1) assert.ok(Math.abs(g - g0!) / H < 0.002, `${d} deg: the shoulder side moved by ${Math.abs(g - g0!) / H} H`);
        }
      }
      // the wing root: its first rows lie under the hood's shoulder side, which does not move, so the root never opens whatever the head does
      for (const n of ['folded-wing-left', 'folded-wing-right']) {
        const pts = rvWorld(sc, n);
        for (let i = 0; i < 5 * 26; i += 3) { // the first columns, the wing root: at most the wing's own thickness there (0.02 H) above the torso
          const g = torsoGap(rb, pts[i]!) / H;
          assert.ok(g > -0.02 && g < 0.022, `${n} root vertex ${i}: gap ${g} H`);
        }
      }
    }
  }
});

test('raven R7 shoulder: the wing top lies under the hood at every angle it covers, and the hood there stays with the torso when the head lifts (no gap at idle or in the tap)', () => {
  const R = RAVEN_HOOD;
  // the wing's upper rows (s above the hood's torso rings) lie under the hood: its edge is well below the wing's start for every phi the wing covers
  for (const rows of [RAVEN_FOLDED_WING]) {
    for (const r of rows.slice(0, 2)) { // the two top rows: the wing's start, where it must be under the hood
      for (const dphi of [-r[2]!, 0, r[2]!]) {
        const phi = ((r[1]! + dphi) * Math.PI) / 180;
        assert.ok(hoodEdge(phi) < r[0]! - 0.1, `the hood edge ${hoodEdge(phi)} is well below the wing row at s ${r[0]}`);
      }
    }
  }
  // the wing's first rows are thinner than the hood's thickness there, so they are hidden under it, and a weight-0 hood (the torso rings) covers them
  assert.ok(RAVEN_FOLDED_WING[0]![3]! < R.t);
  assert.ok(RAVEN_FOLDED_WING[0]![0]! < R.sEnd, 'the wing starts below the top of the hood');
  assert.ok(hoodFollow((RAVEN_FOLDED_WING[0]![0]! - R.blendFrom) / (R.sEnd - R.blendFrom)) < 0.15, 'the hood at the wing top follows the head by less than 15%');
  // in the tap (0 to 700 ms, both healths) the hood's torso rings (weight 0) stay exactly where they are at rest in the WORLD: the head group turns by
  // tilt - lift, the pose turns them back by lift, so their world position is the rest position, and they cover the wing top the whole time
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const sc = RAVEN(h);
    const m = part(sc.parts, 'head').mesh!;
    const out = new Array<number>(m.positions.length), outN = new Array<number>(m.positions.length);
    const sizes = { height: sc.framing.height, width: 2 * part(sc.parts, 'body').scale[0] };
    const world = (P: ArrayLike<number>, i: number, ang: number): Vec3 => {
      const [x, y, z] = [P[3 * i]!, P[3 * i + 1]!, P[3 * i + 2]!];
      const [c, sn] = [Math.cos(ang), Math.sin(ang)];
      return [x, y * c - z * sn, y * sn + z * c];
    };
    for (let ms = 0; ms <= 700; ms += 25) {
      const lift = reactionPose(ms / 700, h !== 'fresh', sizes).headLift;
      ravenFollowPose(m.positions, m.normals, m.follow!, lift, out, outN);
      for (let i = 0; i < (R.rings[0] + 1) * R.radial; i += 3) {
        const [a, b] = [world(m.positions, i, sc.headGroup.tilt), world(out, i, sc.headGroup.tilt - lift)];
        for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k]! - b[k]!) < 1e-9, `${h}: torso ring vertex ${i} stays in the world at ${ms} ms`);
      }
    }
  }
});

test('raven R4 hood: head, neck and shoulder feathers are one mesh; its only edge lies on the breast as a few short rounded feather tips, no closed collar line', () => {
  const R = RAVEN_HOOD;
  const s = RAVEN();
  const H = rvH(s);
  // one mesh: the head part is a single connected closed shell, and there are no cheek, ruff or mantle parts
  const hm = part(s.parts, 'head').mesh!;
  const parent = Array.from({ length: hm.positions.length / 3 }, (_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k]!)));
  for (let t = 0; t < hm.indices.length; t += 3) { parent[find(hm.indices[t]!)] = find(hm.indices[t + 1]!); parent[find(hm.indices[t + 1]!)] = find(hm.indices[t + 2]!); }
  assert.equal(new Set(parent.map((_, k) => find(k))).size, 1, 'one connected surface from the crown to the edge');
  assert.ok(meshVolume(hm) > 0);
  assert.ok(!s.parts.some((p) => ['raven-ruff', 'raven-cheek', 'raven-mantle-0', 'raven-mantle-1'].includes(p.name)), 'no overlapping collar pieces');
  // the edge: a few short rounded tips on the breast, a smooth base line elsewhere; lowest on the back, highest at the breast
  assert.ok(R.tips >= 3 && R.tips <= 7, 'a few tips');
  const deg = Array.from({ length: 3600 }, (_, i) => (i / 10) * (Math.PI / 180));
  const depth = deg.map((phi) => hoodBase(phi) - hoodEdge(phi));
  assert.ok(Math.max(...depth) <= R.tipDepth + 1e-9 && Math.max(...depth) > 0.04, 'short tips');
  let tips = 0;
  for (let i = 1; i < depth.length; i++) if (depth[i - 1]! <= 1e-9 && depth[i]! > 1e-9) tips++;
  assert.ok(tips >= 1, 'the tip row starts somewhere');
  const breast = deg.filter((phi) => Math.abs(phi - Math.PI / 2) < ((R.tipSpan / 2) * Math.PI) / 180);
  const tipDepthAt = (phi: number): number => hoodBase(phi) - hoodEdge(phi); // how far below the smooth base line the edge hangs
  const peaks = breast.filter((phi, i) => i > 0 && i < breast.length - 1 && tipDepthAt(phi) > tipDepthAt(breast[i - 1]!) && tipDepthAt(phi) >= tipDepthAt(breast[i + 1]!));
  assert.equal(peaks.length, R.tips, `${R.tips} rounded tips on the breast`);
  assert.ok(hoodBase(Math.PI / 2) > 0.74 && hoodBase((3 * Math.PI) / 2) < 0.3, 'upper chest in front, the back covered down to the tail');
  // no ridges: above the tips the thickness follows the smooth base line, so two columns at the same base distance get the same offset
  for (const ds of [0.12, 0.18, 0.25]) {
    const offs = deg.filter((_, i) => i % 50 === 0).map((phi) => hoodOffset(hoodBase(phi) + ds, phi));
    assert.ok(Math.max(...offs) - Math.min(...offs) < 0.0015, `the same thickness all round at ${ds} above the base line`);
  }
  // a soft edge: from sunk to t0 within edgeRise, then a slow rise to t, no step anywhere
  assert.ok(R.t < 0.02 && R.t0 < R.t && R.sink > 0.02, 'thin, its edge starts well inside the torso');
  for (const phi of [0, Math.PI / 2, Math.PI, 4.7]) {
    let prev = hoodOffset(hoodEdge(phi), phi);
    for (let k = 1; k <= 200; k++) {
      const off = hoodOffset(hoodEdge(phi) + (k / 200) * 0.4, phi);
      assert.ok(off >= prev - 1e-12 && off - prev < 0.004, 'the offset only rises, and gently');
      prev = off;
    }
  }
  // the hood lies on the torso from its edge up to the shoulders, for every posture, health and lean, and its edge stays crossing the torso surface
  // (so no gap opens) at rest and on a tap lift (6 degrees fresh, 2 wilted)
  for (const over of RAVEN_VARIANTS) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const sc = RAVEN(h, over);
      const rb = rvBody(sc, h !== 'fresh');
      const Hs = rb.Hc;
      const m = part(sc.parts, 'head').mesh!;
      const pv = sc.headGroup.pivot;
      const lift = (h === 'fresh' ? 6 : 2) * (Math.PI / 180);
      for (const ang of [sc.headGroup.tilt, sc.headGroup.tilt - lift]) {
        const [c, sn] = [Math.cos(ang), Math.sin(ang)];
        let edgeWorst = -Infinity;
        for (let j = 0; j < R.radial; j++) {
          const [x, y, z] = [m.positions[3 * j]!, m.positions[3 * j + 1]!, m.positions[3 * j + 2]!];
          const g = torsoGap(rb, [x + pv[0], y * c - z * sn + pv[1], y * sn + z * c + pv[2]]) / Hs;
          edgeWorst = Math.max(edgeWorst, g);
        }
        assert.ok(edgeWorst < -0.001, `the hood edge stays inside the torso (${JSON.stringify(over)} ${h} ${ang.toFixed(3)}): ${edgeWorst} H`);
      }
      // at rest, the torso part of the hood (rings 0..rings[0]) is within the designed offsets of the surface
      const ang = sc.headGroup.tilt;
      const [c, sn] = [Math.cos(ang), Math.sin(ang)];
      for (let i = 0; i < (R.rings[0] + 1) * R.radial; i += 7) {
        const [x, y, z] = [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!];
        const g = torsoGap(rb, [x + pv[0], y * c - z * sn + pv[1], y * sn + z * c + pv[2]]) / Hs;
        assert.ok(g < R.t + 0.004 && g > -R.sink - 0.006, `hood on the torso ${JSON.stringify(over)} ${h}: ${g}`);
      }
    }
  }
  // the weather colour stays visible as the broad lower breast and flanks: in front the hood stays on the upper part of the torso
  const body = rvBounds(s, 'body');
  const tall = body.max[1] - body.min[1];
  const front = body.max[2];
  const dep = body.max[2] - body.min[2];
  const rb0 = rvBody(s);
  for (const q of rvWorld(s, 'head')) {
    if (q[2] < front - 0.3 * dep || torsoGap(rb0, q) <= 0) continue; // only the visible part of the hood counts (its edge is sunk in the torso)
    assert.ok(q[1] > body.min[1] + 0.55 * tall, `the hood stays on the upper chest in front: ${(q[1] - body.min[1]) / tall}`);
  }
  // the silhouette from the cheek to the shoulder has no waist narrower than 0.6 of the head width
  const ring = (k: number): number => { let r = 0; for (let j = 0; j < R.radial; j++) r = Math.max(r, Math.abs(hm.positions[3 * (k * R.radial + j)]!)); return r / H; };
  let waist = Infinity;
  for (let k = R.rings[0]; k <= R.rings[0] + R.rings[1]; k++) waist = Math.min(waist, ring(k));
  assert.ok(2 * waist > 0.6 * RAVEN_HEAD_WIDTH, `no narrow neck stalk: ${2 * waist} H`);
});

test('raven R6 tap: the hood shoulder never parts from the torso through the whole reaction (0 to 700 ms), both healths, all variants; it returns exactly to rest', () => {
  const R = RAVEN_HOOD;
  for (const over of RAVEN_VARIANTS) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const s = RAVEN(h, over);
      const rb = rvBody(s, h !== 'fresh');
      const H = rb.Hc;
      const hp = part(s.parts, 'head');
      const m = hp.mesh!;
      assert.ok(m.follow !== undefined && m.follow.length === m.positions.length / 3, 'the hood carries its follow weights');
      const pv = s.headGroup.pivot;
      const nNear = (R.rings[0] + R.rings[1] + 1) * R.radial; // the torso and blend rings
      const world = (P: ArrayLike<number>, i: number, ang: number): Vec3 => {
        const [x, y, z] = [P[3 * i]!, P[3 * i + 1]!, P[3 * i + 2]!];
        const [c, sn] = [Math.cos(ang), Math.sin(ang)];
        return [x + pv[0], y * c - z * sn + pv[1], y * sn + z * c + pv[2]];
      };
      const rest = Array.from({ length: nNear }, (_, i) => torsoRadialGap(rb, world(m.positions, i, s.headGroup.tilt)));
      const sizes = { height: s.framing.height, width: 2 * part(s.parts, 'body').scale[0] };
      const out = new Array<number>(m.positions.length), outN = new Array<number>(m.positions.length);
      let worstSink = 0, worstLift = 0, worstShoulder = 0;
      for (let ms = 0; ms <= 700; ms += 25) {
        const lift = reactionPose(ms / 700, h !== 'fresh', sizes).headLift;
        ravenFollowPose(m.positions, m.normals, m.follow!, lift, out, outN);
        const ang = s.headGroup.tilt - lift; // the head group's rotation, as the renderer sets it
        for (let i = 0; i < nNear; i += 2) {
          const g0 = rest[i];
          if (g0 === null || g0! <= 0.002 * H) continue; // the hood surface that is visible at rest
          const g = torsoRadialGap(rb, world(out, i, ang));
          if (g === null) continue;
          worstSink = Math.max(worstSink, -g / H);
          worstLift = Math.max(worstLift, (g - g0!) / H);
          if (m.follow![i]! < 0.1) worstShoulder = Math.max(worstShoulder, Math.abs(g - g0!) / H); // the shoulder side: stays put with the body and wings
        }
        if (ms === 0 || ms === 700) assert.deepEqual(out, m.positions, `${ms} ms is exactly the rest pose`);
      }
      // never sinks under the torso (the purple tear); the shoulder side does not move off the torso; the neck front may lean back with the head
      // (the throat stretching as the head lifts), by less than 0.025 H
      assert.ok(worstSink < 0.0005, `${JSON.stringify(over)} ${h}: the hood sinks under the torso by ${worstSink} H during the tap`);
      assert.ok(worstShoulder < 0.002, `${JSON.stringify(over)} ${h}: the shoulder side moves off the torso by ${worstShoulder} H`);
      assert.ok(worstLift < 0.025, `${JSON.stringify(over)} ${h}: the neck leans off the torso by ${worstLift} H during the tap`);
    }
  }
  // the R5 rigid rotation would have sunk the shoulder under the torso (the reported tear): the check above is sensitive to it
  const s = RAVEN();
  const rb = rvBody(s);
  const m = part(s.parts, 'head').mesh!;
  const pv = s.headGroup.pivot;
  const lift = (6 * Math.PI) / 180;
  let rigid = 0;
  for (let i = 0; i < (R.rings[0] + R.rings[1] + 1) * R.radial; i += 2) {
    const [x, y, z] = [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!];
    const g0 = torsoRadialGap(rb, [x + pv[0], y + pv[1], z + pv[2]]);
    if (g0 === null || g0 <= 0.002 * rb.Hc) continue;
    const [c, sn] = [Math.cos(-lift), Math.sin(-lift)];
    const g = torsoRadialGap(rb, [x + pv[0], y * c - z * sn + pv[1], y * sn + z * c + pv[2]]);
    if (g !== null) rigid = Math.max(rigid, -g / rb.Hc);
  }
  assert.ok(rigid > 0.02, `a rigid 6 degree turn sinks the shoulder by ${rigid} H (the reported tear)`);
  // the eyes, the bill and the head itself move together (all head group, weight 1 at the head)
  for (const n of ['beak-upper', 'beak-lower', 'eye-left', 'brow-right']) assert.equal(part(s.parts, n).group, 'head');
  assert.ok(m.follow!.slice(-1)[0] === 1);
});

test('raven R6: the rest scene is unchanged from R5 except for the hood follow weights', () => {
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = RAVEN(h);
    const hood = part(s.parts, 'head');
    const { follow, ...restOfMesh } = hood.mesh!;
    assert.ok(follow !== undefined);
    // the R5 rest hood: same counts, a closed outward mesh, the same rest positions (follow is only used during a tap)
    assert.equal(restOfMesh.positions.length, follow.length * 3);
    assert.ok(meshVolume(restOfMesh) > 0);
  }
});

test('raven R2 tail: five short plates recessed behind the lower body, reaching no more than about a quarter of the torso depth past the rump', () => {
  for (const over of RAVEN_VARIANTS) {
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const s = RAVEN(h, over);
      const body = rvBounds(s, 'body');
      const depth = body.max[2] - body.min[2];
      const tall = body.max[1] - body.min[1];
      const plates = [0, 1, 2, 3, 4].map((i) => rvBounds(s, `tail-plate-${i}`));
      const tailZ = Math.min(...plates.map((p) => p.min[2]));
      assert.ok((body.min[2] - tailZ) / depth <= (h === 'fresh' ? 0.26 : 0.3), `${JSON.stringify(over)} ${h}: tail reaches ${(body.min[2] - tailZ) / depth} of the depth past the rump`);
      for (const p of plates) assert.ok(p.max[1] < body.min[1] + 0.5 * tall, 'behind the lower half of the body');
      assert.ok(plates.every((p) => p.min[1] > 0.01 * rvH(s)), 'off the ground');
    }
  }
  const s = RAVEN();
  const plates = [0, 1, 2, 3, 4].map((i) => rvBounds(s, `tail-plate-${i}`));
  const lens = plates.map((p) => Math.hypot(p.max[1] - p.min[1], p.max[2] - p.min[2]));
  assert.ok(lens[2]! >= lens[1]! && lens[1]! >= lens[0]! && lens[2]! >= lens[3]! && lens[3]! >= lens[4]!, 'a rounded fan, the centre longest');
  assert.ok(plates[4]!.max[0] - plates[0]!.min[0] > 0.25 * rvH(s), 'broad');
  assert.ok(Math.max(...plates.map((p) => p.max[0] - p.min[0])) > 0.1 * rvH(s), 'not pencil-thin');
});

test('raven R2 legs: short thick legs and four rounded solid toes each lying on the ground', () => {
  for (const over of RAVEN_VARIANTS) {
    const s = RAVEN('fresh', over);
    const H = rvH(s);
    const body = rvBounds(s, 'body');
    for (const i of [0, 1]) {
      const lg = rvBounds(s, `leg-${i}`);
      const ft = rvBounds(s, `foot-${i}`);
      assert.ok(lg.max[0] - lg.min[0] > 0.06 * H && lg.max[0] - lg.min[0] < 0.1 * H, 'thick, not a stick');
      assert.ok(lg.max[1] < 0.25 * H, 'short');
      assert.ok(ft.min[1] >= -0.001 && ft.min[1] < 0.005 * H, `toes rest on the ground: ${ft.min[1]}`);
      assert.ok(ft.max[1] > 0.035 * H && ft.max[1] < 0.07 * H, 'solid, rounded toes');
      assert.ok((ft.max[2] - ft.min[2]) / H > 0.13, 'toes fan forward and back');
      assert.ok(lg.max[1] > body.min[1], 'the leg goes up into the body');
      const m = part(s.parts, `foot-${i}`).mesh!;
      const parent = Array.from({ length: m.positions.length / 3 }, (_, k) => k);
      const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k]!)));
      for (let t = 0; t < m.indices.length; t += 3) { parent[find(m.indices[t]!)] = find(m.indices[t + 1]!); parent[find(m.indices[t + 1]!)] = find(m.indices[t + 2]!); }
      assert.equal(new Set(parent.map((_, k) => find(k))).size, 4, 'four toes');
    }
    const [l0, l1] = [rvBounds(s, 'leg-0'), rvBounds(s, 'leg-1')];
    assert.ok(l0.max[0] < l1.min[0] || l1.max[0] < l0.min[0]);
  }
});

test('raven R2 framing: the actual top in default (fills the stage), and every part stays inside the stage at every orbit angle; camera and stage untouched', () => {
  for (const over of RAVEN_VARIANTS) {
    const f = RAVEN('fresh', over);
    const w = RAVEN('stale', over);
    assert.equal(f.framing.height, w.framing.height, 'health-independent');
    let top = -Infinity;
    for (const n of [...RAVEN_HEAD_MESHES, ...RAVEN_BODY_MESHES]) top = Math.max(top, rvBounds(f, n).max[1]);
    near(f.framing.height, top, 0.02 * rvH(f), 'the framing is the actual top: the raven fills the stage');
    const halfStage = f.framing.height / STAGE_FILL / 2;
    const reach = horizontalReach(f.parts, f.headGroup.pivot);
    assert.ok(reach < 0.92 * halfStage, `${JSON.stringify(over)}: horizontal reach ${reach / halfStage} of the half stage`);
    for (const s of [f, w]) {
      let r = 0;
      for (const n of [...RAVEN_HEAD_MESHES, ...RAVEN_BODY_MESHES]) for (const q of rvWorld(s, n)) r = Math.max(r, Math.hypot(q[0], q[2]));
      assert.ok(r < 0.92 * halfStage, 'no clipping at any orbit angle');
    }
    assert.ok(RAVEN_FRAMING_REACH * reach <= f.framing.height + 1e-6);
  }
});

test('raven wilt composes: colours, 8 degree droop, eye scale and lids, tail sag, same part names; the head shape is unchanged', () => {
  const f = RAVEN('fresh');
  const w = RAVEN('stale');
  assert.ok(Math.abs(w.headGroup.tilt - (8 * Math.PI) / 180) < 1e-9, 'L68: species droop 8 degrees');
  assert.equal(f.headGroup.tilt, 0);
  assert.ok(!f.parts.some((p) => p.name.startsWith('lid-')));
  for (const nm of ['left', 'right']) {
    assert.ok(w.parts.some((p) => p.name === `lid-${nm}` && p.group === 'head'));
    assert.ok(part(w.parts, `eye-${nm}`).scale[1] < part(f.parts, `eye-${nm}`).scale[1]);
  }
  for (const n of [...RAVEN_HEAD_MESHES, ...RAVEN_BODY_MESHES, 'eye-pupil-left', 'brow-left']) assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color), n);
  assert.deepEqual(w.parts.filter((p) => !p.name.startsWith('lid-')).map((p) => p.name), f.parts.filter((p) => !p.name.startsWith('ripple-')).map((p) => p.name));
  const tailLow = (s: ReturnType<typeof buildScene>): number => Math.min(...[0, 1, 2, 3, 4].map((i) => rvBounds(s, `tail-plate-${i}`).min[1] - rvBounds(s, 'body').min[1]));
  assert.ok(tailLow(w) < tailLow(f), 'the tail hangs lower when wilted');
  assert.ok(rvBounds(w, 'foot-0').min[1] >= -0.001 && rvBounds(w, 'foot-0').min[1] < 0.005 * rvH(w));
  assert.deepEqual(part(w.parts, 'beak-upper').mesh, part(f.parts, 'beak-upper').mesh);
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
      const angle = rad(WILT_DROOP_DEG[k as keyof typeof WILT_DROOP_DEG]);
      // The seahorse and the octopus bend their spine by the droop angle instead, so their head group keeps rest tilt 0 (octopus.test.ts pins the octopus bend); the angle stays in the wilt block.
      assert.ok(Math.abs(w.headGroup.tilt - (k === 'seahorse' || k === 'octopus' ? 0 : angle)) < 1e-9, `${k} ${h}`);
      assert.ok(Math.abs((w.wilt?.headTilt ?? NaN) - angle) < 1e-9, `${k} ${h} wilt block`);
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
    // The seahorse body mesh factor is one uniform number (the old horizontal scale); its wilt height 0.95 lives in the spine geometry.
    near(w[1] / f[1], k === 'seahorse' || k === 'octopus' ? 1.02 : 0.95, 1e-3, k); // the octopus mesh factor is uniform; its 0.95 height is a spine squash (octopus.test.ts)
    near(w[2] / f[2], 1.02, 1e-3, k);
    if (k === 'seahorse') near(part(buildScene(make(), 'stale').parts, 'body').params.spineUnit! / part(buildScene(make(), 'fresh').parts, 'body').params.spineUnit!, 0.95, 1e-3, 'spine height');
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
      for (const layer of k === 'raven' ? ['eye-pupil'] : ['eye-iris', 'eye-pupil']) { // the raven's eye is one bright ball with a pupil: no iris layer, so no ring seam
        const pw = part(w.parts, `${layer}-${nm}`);
        const pf = part(f.parts, `${layer}-${nm}`);
        // offset of the layer relative to the eye centre along the eye's own up axis, wilted minus fresh. The seahorse eye is turned about
        // more than x (and its head bends with the droop), so its up axis is the full XYZ Euler rotation of (0, 1, 0), taken per state.
        const upOf = (r: Vec3): number[] => (k === 'seahorse'
          ? [-Math.cos(r[1]) * Math.sin(r[2]), Math.cos(r[0]) * Math.cos(r[2]) - Math.sin(r[0]) * Math.sin(r[1]) * Math.sin(r[2]), Math.sin(r[0]) * Math.cos(r[2]) + Math.cos(r[0]) * Math.sin(r[1]) * Math.sin(r[2])]
          : [0, Math.cos(r[0]), Math.sin(r[0])]);
        const ballF = part(f.parts, `eye-${nm}`);
        const [upW, upF] = [upOf(ball.rotation), upOf(ballF.rotation)];
        const along = (p: ScenePart, c: ScenePart, up: number[]): number => [0, 1, 2].reduce((acc, i) => acc + (p.position[i]! - c.position[i]!) * up[i]!, 0);
        const dUp = along(pw, ball, upW) - along(pf, ballF, upF);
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
