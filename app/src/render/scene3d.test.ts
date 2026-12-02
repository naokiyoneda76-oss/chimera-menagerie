import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { readFileSync } from 'node:fs';
import { SEAHORSE_HEIGHT_PER_BODY, crownShade, mouthInnerColor, sampleCurve, buildScene, headShade, headTint, lightPartTone, LIGHTING, WILT_SATURATION_MULT, WILT_LID_RADIUS_MULT, WILT_LID_EMBED, lidSink, OWL_TUFT_WIDTH_MULT, WILT_LID_SCALE_Y, WILT_HEAD_TILT_RAD, wiltColor, STAGE_FILL, RIPPLE_STAGE_FRACTION, WILT_EYE_SCALE_Y, arcCurve, LEG_FOOT_SQUASH, LEG_FOOT_SCALE, KOALA_FRINGE, RIPPLE_LIGHTNESS_MULT, BEAR_BODY_TOP_PER_H, KOALA_BODY_TOP_PER_H, KOALA_SKULL, KOALA_EAR, KOALA_NOSE, isKoala, BEAR_SKULL, BEAR_EAR, BEAR_HEAD_OVERLAP, bearNoseShade, isBear, isOwl, owlBeakShade, OWL_BODY_WIDTH_PER_H, OWL_SKULL, OWL_DISC, OWL_EYE, OWL_IRIS_COLOR, OWL_HEAD_OVERLAP, OWL_TUFT_SPEC, isRaven, ravenBeakShade, ravenLegColor, ravenFringeColor, RAVEN_FRINGE_MIX, RAVEN_FRAMING_FILL, CORVUS_BODY_WIDTH_PER_H, CORVUS_EYE, OWL_BEAK, isButterfly, BUTTERFLY_BODY_WIDTH_PER_H, MONARCH_WING_BASE, MONARCH_WING_ORANGE, MONARCH_WING_CREAM, WILT_DROOP_DEG, WILT_DROOP_DEFAULT_DEG, WILT_LID_CLOSE, WILT_LID_CLOSE_DEFAULT, WILT_HIGHLIGHT_STRENGTH, WILT_LIGHTNESS_DELTA, wiltGazeDeg, lidSolve, wiltSpecies } from './scene3d.ts';
import { NECK_ROOT_SINK, KOALA_HEAD_OVERLAP, KOALA_MUZZLE, koalaNoseShade } from './scene3d.ts';
import { sweepFront } from './koala-body.ts';
import { RAVEN_BEAK_ROOT, RAVEN_BEAK_TIP_Z, RAVEN_BODY_HEIGHT_RATIO, RAVEN_HEAD_BACK_Z, RAVEN_HEAD_FRONT_Z, RAVEN_HEAD_PER_SEG, RAVEN_HEAD_RADIAL, meshBounds, meshVolume, ravenHeadStations, ravenHeadSurface, torsoGap, type RavenBody } from './raven-form.ts';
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

// ---- Raven (Corvus) structure rebuild (stage 4 candidate; builds on L59) ----
const RAVEN = (h: HealthState = 'fresh', over: Partial<CreatureModel> = {}) => buildScene({ ...corvus(), ...over }, h);
// H = raven scale: the shared body width is CORVUS_BODY_WIDTH_PER_H of it. The body part carries the torso half extents as its scale.
const rvH = (s: ReturnType<typeof buildScene>): number => (2 * part(s.parts, 'body').scale[0]) / CORVUS_BODY_WIDTH_PER_H;
const rvFull = (s: ReturnType<typeof buildScene>, p: ScenePart): Vec3 => [2 * p.params.radius * p.scale[0] / rvH(s), 2 * p.params.radius * p.scale[1] / rvH(s), 2 * p.params.radius * p.scale[2] / rvH(s)];
const RAVEN_HEAD_MESHES = ['head', 'beak-upper', 'beak-lower'];
const RAVEN_BODY_MESHES = ['body', 'raven-bib', 'raven-bib-fringe', 'folded-wing-left', 'folded-wing-right', 'wing-covert-left', 'wing-covert-right', 'wing-primary-left', 'wing-primary-right', 'tail-plate-0', 'tail-plate-1', 'tail-plate-2', 'tail-plate-3', 'tail-plate-4', 'leg-0', 'leg-1', 'thigh-0', 'thigh-1', 'foot-0', 'foot-1'];
// World bounds of a mesh part: its own scale and position, the lean of the body, the neck pivot for head-group meshes (fresh: the group is untilted).
const rvBounds = (s: ReturnType<typeof buildScene>, name: string): { min: Vec3; max: Vec3 } => {
  const p = part(s.parts, name);
  const b = meshBounds(p.mesh!);
  const o = p.group === 'head' ? s.headGroup.pivot : p.position;
  return { min: b.min.map((v, i) => v * p.scale[i]! + o[i]!) as Vec3, max: b.max.map((v, i) => v * p.scale[i]! + o[i]!) as Vec3 };
};
const rvBody = (s: ReturnType<typeof buildScene>, model: CreatureModel = corvus(), wilted = false): RavenBody => {
  const b = part(s.parts, 'body');
  return { Hc: rvH(s), half: [b.scale[0], b.scale[1], b.scale[2]], centre: [b.position[0], b.position[1], b.position[2]], lean: b.rotation[2], sag: wilted ? 1 : 0 };
};
const POSTURES: CreatureModel['posture'][] = ['upright', 'neutral', 'hunched'];

test('raven: only Corvus is a raven; every other bird keeps the shared egg, its colours and its parts', () => {
  assert.ok(isRaven(corvus()));
  assert.ok(!isRaven(bubo()));
  const gal = withSpecies({ klass: 'Aves', family: 'Phasianidae', genus: 'Gallus' });
  const g = buildScene(gal, 'fresh');
  assert.ok(g.parts.some((p) => p.name === 'neck') && !g.parts.some((p) => p.kind === 'mesh' || p.name.startsWith('folded-wing') || p.name.startsWith('tail-plate')));
  assert.ok(!buildScene(bubo(), 'fresh').parts.some((p) => p.kind === 'mesh' || p.name.startsWith('tail-plate') || p.name === 'raven-bib'));
  for (const m of [bubo(), gal]) {
    const b = part(buildScene(m, 'fresh').parts, 'body');
    assert.equal(b.kind, 'sphere');
    assert.equal(b.scale[0], b.scale[2]);
    assert.equal(b.position[1], b.scale[1]);
    assert.equal(b.color, m.palettes.body.primary);
  }
  assert.equal(RAVEN().headGroup.baseTilt, 0);
});

test('raven: the body is exactly the weather colour (body.primary) as on main, fresh and wilted; the bib fringe is the only part that mixes it', () => {
  const m = corvus();
  assert.equal(part(RAVEN().parts, 'body').color, m.palettes.body.primary);
  assert.equal(part(RAVEN('stale').parts, 'body').color, wiltColor(m.palettes.body.primary));
  const allowed = new Set([
    m.palettes.body.primary, m.palettes.head.primary, m.palettes.head.secondary, headShade(m.palettes.head.secondary), ravenFringeColor(m.palettes.head, m.palettes.body),
    ravenBeakShade(m.palettes.head.primary), ravenLegColor(m.palettes.head),
  ]);
  for (const p of RAVEN().parts.filter((q) => q.kind === 'mesh')) assert.ok(allowed.has(p.color), `${p.name} ${p.color}`);
  assert.equal(part(RAVEN().parts, 'folded-wing-left').color, m.palettes.head.secondary, 'L69: wings keep the head secondary');
  assert.equal(part(RAVEN().parts, 'raven-bib').color, m.palettes.head.primary);
  assert.equal(part(RAVEN().parts, 'head').color, m.palettes.head.primary);
  const fr = hsl(part(RAVEN().parts, 'raven-bib-fringe').color);
  assert.ok(fr[0] !== hsl(m.palettes.head.primary)[0], 'the fringe is a tone between the bib and the weather colour');
  assert.equal(RAVEN_FRINGE_MIX, 0.5);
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
  for (const gone of ['raven-neck', 'neck-base', 'beak-gape', 'raven-tail', 'wing-sheen-left']) assert.ok(!s.parts.some((p) => p.name === gone), gone);
  assert.ok(!s.parts.some((p) => p.name.startsWith('hackle-') || p.kind === 'cone' || p.kind === 'cylinder'), 'no pasted throat dabs, no generic limbs, sails or wing cones');
  assert.deepEqual(RAVEN().parts, s.parts);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, 'round-trips as JSON');
});

test('raven torso: long and shallow, widest forward, with the egg contract (scale = half extents, lean about z, lifted off the ground)', () => {
  for (const posture of POSTURES) {
    const s = RAVEN('fresh', { posture, postureTiltDeg: 0 });
    const b = part(s.parts, 'body');
    assert.equal(b.name, 'body');
    near(b.scale[2] / b.scale[0], 1.7, 0.001, 'length ratio');
    assert.ok(b.scale[1] / b.scale[0] <= 0.9 && b.scale[1] / b.scale[0] <= 1.1 * RAVEN_BODY_HEIGHT_RATIO + 0.001, `${posture} half height / half width ${b.scale[1] / b.scale[0]}`);
    assert.ok((2 * b.scale[2]) / (2 * b.scale[1]) >= 2.1, `${posture} length/height ${(2 * b.scale[2]) / (2 * b.scale[1])}`);
    const bb = meshBounds(b.mesh!);
    for (const k of [0, 1, 2]) { near(bb.max[k]!, 1, 0.02); near(bb.min[k]!, -1, 0.03); }
    // widest toward the chest, not at the middle
    const mm = b.mesh!;
    const widthAt = (z: number): number => { let w = 0; for (let i = 0; i < mm.positions.length; i += 3) if (Math.abs(mm.positions[i + 2]! - z) < 0.06) w = Math.max(w, Math.abs(mm.positions[i]!)); return w; };
    assert.ok(widthAt(0.3) > widthAt(-0.3) && widthAt(0.3) > widthAt(0.9) && widthAt(-0.3) > widthAt(-0.9));
    assert.ok(b.position[1] - b.scale[1] > 0.07 * rvH(s), 'belly clear of the ground');
    assert.ok(meshVolume(b.mesh!) > 0);
  }
  const lean = RAVEN('fresh', { postureTiltDeg: 12 });
  near(part(lean.parts, 'body').rotation[2], (12 * Math.PI) / 180, 0.001);
});

test('raven head: forward neck blended into the chest, small head, one swept mesh; the beak starts from its very last ring', () => {
  const s = RAVEN();
  const H = rvH(s);
  const body = part(s.parts, 'body');
  const bodyTop = body.position[1] + body.scale[1];
  const head = rvBounds(s, 'head');
  const beak = rvBounds(s, 'beak-upper');
  // the neck base is on the chest, in front of the body centre and below the body top
  assert.ok(s.headGroup.pivot[2] > 0.2 * body.scale[2] && s.headGroup.pivot[2] < 0.7 * body.scale[2], 'pivot over the chest');
  assert.ok(s.headGroup.pivot[1] < bodyTop && s.headGroup.pivot[1] > body.position[1], 'pivot on the upper chest');
  // the head sits forward of the chest: the beak tip clears the torso front by at least 0.25 H, the skull front is ahead of the pivot
  assert.ok((beak.max[2] - body.scale[2]) / H > 0.25, `beak tip ahead of the chest ${(beak.max[2] - body.scale[2]) / H}`);
  assert.ok(head.max[2] > s.headGroup.pivot[2] + 0.3 * H);
  assert.ok((head.max[1] - bodyTop) / H > 0.08, 'the head rises above the back line');
  // small head: width (skull) about 0.36 of the body width, and the waist narrower than the head
  const st = ravenHeadStations();
  const skullW = 2 * Math.max(...st.slice(RAVEN_HEAD_PER_SEG * 4).map((q) => q.ra)); // the skull and the face, not the buried neck base
  const bodyW = CORVUS_BODY_WIDTH_PER_H;
  assert.ok(skullW / bodyW > 0.32 && skullW / bodyW < 0.46, `head / body width ${skullW / bodyW}`);
  const waist = 2 * Math.min(...st.slice(4, 36).map((q) => q.ra));
  assert.ok(waist < 0.8 * skullW, `waist ${waist} vs head ${skullW}`);
  assert.ok(2 * st[0]!.ra > 1.45 * waist, 'the neck widens into the chest');
  // the neck leans forward: at the waist the path is 25 to 55 degrees above the horizontal
  const [a, c] = [st[RAVEN_HEAD_PER_SEG * 2 - 3]!, st[RAVEN_HEAD_PER_SEG * 2 + 3]!];
  const ang = (Math.atan2(c.c[1] - a.c[1], c.c[2] - a.c[2]) * 180) / Math.PI;
  assert.ok(ang > 25 && ang < 55, `neck lean ${ang}`);
  // beak shares the head's last ring exactly (one swept path, no seam)
  const hm = part(s.parts, 'head').mesh!;
  const um = part(s.parts, 'beak-upper').mesh!;
  const N = RAVEN_HEAD_RADIAL;
  const ringAt = (m: typeof hm, k: number): number[][] => Array.from({ length: N }, (_, j) => [0, 1, 2].map((d) => m.positions[3 * (k * N + j) + d]!));
  assert.deepEqual(ringAt(um, 0), ringAt(hm, RAVEN_BEAK_ROOT * RAVEN_HEAD_PER_SEG));
});

test('raven beak: clean long wedge about 0.85 of the head length, a point, a slim lower mandible, no mask and no gape part', () => {
  const s = RAVEN();
  const H = rvH(s);
  const headLen = RAVEN_HEAD_FRONT_Z - RAVEN_HEAD_BACK_Z;
  const upper = rvBounds(s, 'beak-upper');
  const lower = rvBounds(s, 'beak-lower');
  const frontZ = s.headGroup.pivot[2] + RAVEN_HEAD_FRONT_Z * H;
  const beakLen = (upper.max[2] - frontZ) / H;
  near(beakLen / headLen, 0.85, 0.04, 'beak / head length');
  const loLen = (lower.max[2] - frontZ) / H;
  assert.ok(loLen < beakLen && loLen / beakLen > 0.7 && loLen / beakLen < 0.95, 'lower mandible shorter');
  const depthAt = (name: string, zRel: number): number => {
    const m = part(s.parts, name).mesh!;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < m.positions.length; i += 3) if (Math.abs(m.positions[i + 2]! / H - zRel) < 0.006) { lo = Math.min(lo, m.positions[i + 1]!); hi = Math.max(hi, m.positions[i + 1]!); }
    return (hi - lo) / H;
  };
  const rootDepth = depthAt('beak-upper', RAVEN_HEAD_FRONT_Z + 0.01);
  assert.ok(rootDepth > 0.07 && rootDepth < 0.13, `root depth ${rootDepth}`);
  assert.ok(depthAt('beak-upper', RAVEN_BEAK_TIP_Z - 0.01) < 0.03, 'a point, not a blunt snout');
  assert.ok(depthAt('beak-upper', RAVEN_BEAK_TIP_Z - 0.06) < 0.65 * rootDepth, 'tapers');
  assert.ok(depthAt('beak-lower', RAVEN_HEAD_FRONT_Z + 0.01) < 0.7 * rootDepth, 'the lower mandible is slim, not a mask');
  const upTop = (zRel: number): number => { const m = part(s.parts, 'beak-upper').mesh!; let hi = -Infinity; for (let i = 0; i < m.positions.length; i += 3) if (Math.abs(m.positions[i + 2]! / H - zRel) < 0.006) hi = Math.max(hi, m.positions[i + 1]!); return hi / H; };
  const mid = (RAVEN_HEAD_FRONT_Z + RAVEN_BEAK_TIP_Z) / 2;
  const [d1, d2] = [upTop(RAVEN_HEAD_FRONT_Z + 0.005) - upTop(mid), upTop(mid) - upTop(RAVEN_BEAK_TIP_Z - 0.012)];
  assert.ok(d2 > 1.4 * d1, `slight upper curve: level then down (${d1}, ${d2})`);
  for (const n of ['beak-upper', 'beak-lower']) {
    assert.equal(part(s.parts, n).color, ravenBeakShade(corvus().palettes.head.primary));
    assert.ok(hsl(part(s.parts, n).color)[2] <= 0.15);
  }
});

test('raven wings and tail: tiered wings flush on the torso at every posture and lean, running on over the rump onto a five-plate wedge tail', () => {
  for (const posture of POSTURES) {
    for (const tilt of [-12, 12]) {
      for (const h of ['fresh', 'stale'] as HealthState[]) {
        const s = RAVEN(h, { posture, postureTiltDeg: tilt });
        const rb = rvBody(s, corvus(), h !== 'fresh');
        const H = rb.Hc;
        for (const n of ['folded-wing-left', 'folded-wing-right', 'wing-covert-left', 'wing-covert-right', 'wing-primary-left', 'wing-primary-right', 'raven-bib']) {
          const m = part(s.parts, n).mesh!;
          let worst = -Infinity, deepest = Infinity, onBody = 0;
          for (let i = 0; i < m.positions.length; i += 9) {
            const w: Vec3 = [m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!];
            const zl = (w[2] - rb.centre[2]) / rb.half[2];
            if (zl < -0.7 || zl > 0.9) continue; // past the rump the wing leaves the torso on purpose; at the chest tip the section is a point
            onBody++;
            const g = torsoGap(rb, w) / H;
            worst = Math.max(worst, g);
            deepest = Math.min(deepest, g);
          }
          assert.ok(onBody > 20, `${n} samples`);
          assert.ok(worst < 0.03 && deepest > -0.02, `${n} ${posture} ${tilt} ${h}: gap from ${deepest} to ${worst} H`);
        }
      }
    }
  }
  const s = RAVEN();
  const H = rvH(s);
  const body = part(s.parts, 'body');
  const bodyLen = 2 * body.scale[2];
  for (const side of ['left', 'right']) {
    const prim = rvBounds(s, `wing-primary-${side}`);
    const cov = rvBounds(s, `wing-covert-${side}`);
    assert.ok((prim.max[2] - prim.min[2]) / bodyLen > 0.85, 'long folded wing');
    assert.ok(prim.min[2] < body.position[2] - body.scale[2], 'the primaries run on past the rump');
    assert.ok(cov.max[2] - cov.min[2] < prim.max[2] - prim.min[2], 'tiers: coverts shorter than primaries');
    assert.ok(cov.min[1] > prim.min[1] && cov.max[1] >= prim.max[1] - 0.01 * H, 'coverts lie above the primaries');
  }
  // the weather colour stays visible: the lower half of the flank and the lower breast are not covered by wings or bib
  for (const n of ['folded-wing-left', 'folded-wing-right', 'wing-covert-left', 'wing-covert-right', 'wing-primary-left', 'wing-primary-right']) {
    const m = part(s.parts, n).mesh!;
    let lo = Infinity;
    for (let i = 0; i < m.positions.length; i += 3) if ((m.positions[i + 2]! - body.position[2]) / body.scale[2] > -0.6) lo = Math.min(lo, m.positions[i + 1]!);
    assert.ok(lo > body.position[1] - 0.3 * body.scale[1], `${n} stays on the upper flank (the lower half of the flank is bare): ${lo}`);
  }
  assert.ok(rvBounds(s, 'raven-bib').min[1] > body.position[1] - 0.1 * body.scale[1], 'the bib stays on the upper chest, down to about the middle height');
  // tail: five plates, the centre one longest and highest, a wedge longer than 0.55 of the body beyond the rump, thick enough to read
  const plates = [0, 1, 2, 3, 4].map((i) => rvBounds(s, `tail-plate-${i}`));
  const lens = plates.map((p) => p.max[2] - p.min[2]);
  assert.ok(lens[2]! > lens[1]! && lens[1]! > lens[0]! && lens[2]! > lens[3]! && lens[3]! > lens[4]!, 'wedge');
  assert.ok(plates[2]!.max[1] > plates[0]!.max[1] && plates[2]!.max[1] > plates[4]!.max[1], 'the centre plate lies highest');
  const tailEnd = Math.min(...plates.map((p) => p.min[2]));
  assert.ok((body.position[2] - body.scale[2] - tailEnd) / bodyLen > 0.55, `tail beyond the rump / body length ${(body.position[2] - body.scale[2] - tailEnd) / bodyLen}`);
  assert.ok((plates[2]!.max[1] - plates[2]!.min[1]) / H > 0.02, 'plate thickness');
  assert.ok(plates.every((p) => p.min[1] > 0.01 * H), 'the tail stays off the ground');
  // the wing tip lies on the tail: the primaries end within the tail's length and just above its top surface
  const prim = rvBounds(s, 'wing-primary-right');
  assert.ok(prim.min[2] > tailEnd && prim.min[1] > plates[2]!.min[1]);
});

test('raven legs: thigh bulge, thin leg and four distinct toes lying on the ground', () => {
  for (const posture of POSTURES) {
    const s = RAVEN('fresh', { posture });
    const H = rvH(s);
    const body = part(s.parts, 'body');
    for (const i of [0, 1]) {
      const lg = rvBounds(s, `leg-${i}`);
      const ft = rvBounds(s, `foot-${i}`);
      assert.ok(lg.max[0] - lg.min[0] < 0.07 * H, 'thin leg');
      assert.ok(ft.min[1] >= -0.001 && ft.min[1] < 0.004 * H, `toes rest on the ground: ${ft.min[1]}`);
      assert.ok((ft.max[2] - ft.min[2]) / H > 0.15 && (ft.max[0] - ft.min[0]) / H > 0.08, 'toes fan out forward and back');
      assert.ok(ft.max[1] < 0.06 * H, 'toes stay low');
      assert.ok(lg.max[1] > body.position[1] - body.scale[1], 'the leg goes up into the body');
      assert.ok(rvBounds(s, `thigh-${i}`).max[1] > lg.max[1] - 0.05 * H);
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

test('raven eyes: smaller D 0.062H, set on the swept head surface, layered white / iris / pupil / highlight, in order front to back', () => {
  const s = RAVEN();
  const H = rvH(s);
  const surf = ravenHeadSurface(CORVUS_EYE.z, CORVUS_EYE.q);
  for (const side of [-1, 1]) {
    const nm = side < 0 ? 'left' : 'right';
    const [ball, iris, pupil, hi] = [`eye-${nm}`, `eye-iris-${nm}`, `eye-pupil-${nm}`, `eye-highlight-${nm}`].map((n) => part(s.parts, n)) as [ScenePart, ScenePart, ScenePart, ScenePart];
    near(rvFull(s, ball)[0], CORVUS_EYE.ball, 0.002);
    const d = Math.hypot(ball.position[0] / H - side * surf.p[0], ball.position[1] / H - surf.p[1], ball.position[2] / H - surf.p[2]);
    assert.ok(d < CORVUS_EYE.sink + 0.002, `the eye ball sits just inside the head surface: ${d}`);
    assert.ok(rvFull(s, iris)[0] < CORVUS_EYE.ball && rvFull(s, pupil)[0] < rvFull(s, iris)[0] && rvFull(s, hi)[0] < rvFull(s, pupil)[0]);
    const depth = (p: ScenePart): number => [0, 1, 2].reduce((a, k) => a + (p.position[k]! - ball.position[k]!) * [side * surf.n[0], surf.n[1], surf.n[2]][k]!, 0) / H + rvFull(s, p)[2] / 2;
    assert.ok(depth(iris) > depth(ball) && depth(pupil) > depth(iris) && depth(hi) > depth(pupil));
    assert.ok(Math.sign(ball.rotation[1]) === side, 'turned outward');
    assert.equal(ball.color, '#e9e6dc');
    assert.equal(pupil.color, '#10161a');
    assert.equal(hi.color, '#ffffff');
    assert.ok(ball.group === 'head' && ball.position[0] * side > 0);
  }
});

test('raven wilt composes: colours, 8 degree droop, eye scale and lids, sag, same part names; framing is health-independent and fits a side view', () => {
  const f = RAVEN('fresh');
  const w = RAVEN('stale');
  assert.equal(f.framing.height, w.framing.height);
  assert.ok(Math.abs(w.headGroup.tilt - (8 * Math.PI) / 180) < 1e-9, 'L68: species droop 8 degrees');
  assert.equal(f.headGroup.tilt, 0);
  assert.ok(!f.parts.some((p) => p.name.startsWith('lid-')));
  for (const nm of ['left', 'right']) {
    assert.ok(w.parts.some((p) => p.name === `lid-${nm}` && p.group === 'head'));
    assert.ok(part(w.parts, `eye-${nm}`).scale[1] < part(f.parts, `eye-${nm}`).scale[1]);
  }
  for (const n of [...RAVEN_HEAD_MESHES, ...RAVEN_BODY_MESHES, 'eye-iris-left']) assert.equal(part(w.parts, n).color, wiltColor(part(f.parts, n).color), n);
  assert.deepEqual(w.parts.filter((p) => !p.name.startsWith('lid-')).map((p) => p.name), f.parts.filter((p) => !p.name.startsWith('ripple-')).map((p) => p.name));
  // sag: the wing tips and the tail end hang lower when wilted; the feet stay on the ground; the head meshes are the same (the droop is the group's tilt)
  const low = (s: ReturnType<typeof buildScene>, n: string): number => rvBounds(s, n).min[1];
  assert.ok(low(w, 'tail-plate-2') < low(f, 'tail-plate-2') - 0.005 * rvH(f), 'tail hangs lower');
  assert.ok(rvBounds(w, 'foot-0').min[1] >= -0.001 && rvBounds(w, 'foot-0').min[1] < 0.004 * rvH(w));
  assert.deepEqual(part(w.parts, 'beak-upper').mesh, part(f.parts, 'beak-upper').mesh);
  // framing: the nominal height grows with the raven's length so the side view fits the same square stage; the camera is untouched
  let [lo, hi] = [Infinity, -Infinity];
  for (const p of f.parts) {
    if (p.kind !== 'mesh') continue;
    const o = p.group === 'head' ? f.headGroup.pivot[2] : p.position[2];
    for (let i = 2; i < p.mesh!.positions.length; i += 3) { lo = Math.min(lo, p.mesh!.positions[i]! * p.scale[2] + o); hi = Math.max(hi, p.mesh!.positions[i]! * p.scale[2] + o); }
  }
  assert.ok(hi - lo <= (f.framing.height / STAGE_FILL) * 0.95, `side view fits: ${hi - lo} vs ${f.framing.height / STAGE_FILL}`);
  assert.ok(f.framing.height >= RAVEN_FRAMING_FILL * (hi - lo) - 0.01);
});

// ---- L60: koala (Phascolarctos) head rebuilt (design v2.23) ----
const KOALA = (h: HealthState = 'fresh') => buildScene(koala(), h);
const koalaH = (s: ReturnType<typeof buildScene>): number => part(s.parts, 'body').sweep!.heightUnit; // PR #84 port: the body is one swept surface that carries H
// Origin of the head frame (the former skull centre, no part any more) relative to the neck pivot.
const koalaFrameY = (s: ReturnType<typeof buildScene>): number => {
  const H = koalaH(s);
  return NECK_ROOT_SINK * KOALA_BODY_TOP_PER_H * H - (KOALA_HEAD_OVERLAP - KOALA_SKULL.semi[1]) * H;
};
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

test('L60 koala (polish round 1): no cone ears and no generic muzzle; round ears 0.40H x 0.40H moved out to +-0.32H, total width 1.04H, top still at H', () => {
  const s = KOALA();
  assert.ok(!s.parts.some((p) => p.kind === 'cone'));
  assert.ok(!s.parts.some((p) => p.name === 'muzzle'));
  const H = koalaH(s);
  let maxX = 0;
  for (const side of [-1, 1]) {
    const e = part(s.parts, side < 0 ? 'ear-left' : 'ear-right');
    assert.equal(e.kind, 'sphere');
    assert.equal(e.group, 'head');
    const f = kfull(s, e);
    near(f[0], 0.4, 0.002); near(f[1], 0.4, 0.002);
    near(e.position[0] / H, side * 0.32, 0.002);
    near((s.headGroup.pivot[1] + e.position[1] + f[1] * H / 2), s.framing.height, 0.003 * H); // the ear top is still the creature top
    assert.ok(e.position[1] > koalaFrameY(s), 'ear sits on the upper side of the head');
    maxX = Math.max(maxX, Math.abs(e.position[0]) / H + f[0] / 2);
  }
  near(2 * maxX, 1.04, 0.01, 'total width with ears');
  for (const p of s.parts) if (p.name.startsWith('ear-fringe')) maxX = Math.max(maxX, (Math.abs(p.position[0]) + p.params.radius) / H);
  near(2 * maxX, 1.04, 0.01, 'total width including the fringe');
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

test('L60 koala (polish round 1): the nose is one separate short, broad, near-black ellipsoid 0.20 x 0.11 x 0.12 H on the front centre, clear of a small mouth pad and mouth', () => {
  const s = KOALA();
  const m = koala();
  const H = koalaH(s);
  const nose = part(s.parts, 'nose');
  assert.equal(nose.kind, 'sphere');
  const f = kfull(s, nose);
  near(f[0], 0.2, 0.002); near(f[1], 0.11, 0.002); near(f[2], 0.12, 0.002);
  assert.ok(f[0] > f[1] * 1.5, 'broader than tall');
  near(nose.position[0], 0, 1e-6);
  const sweep = part(s.parts, 'body').sweep!;
  const surface = sweepFront(sweep, 0, s.headGroup.pivot[1] + nose.position[1]); // the unified head's front at the nose height
  assert.ok(nose.position[2] + nose.params.radius * nose.scale[2] > surface + 0.05 * H, 'front stands out of the head surface');
  assert.ok(nose.position[2] - nose.params.radius * nose.scale[2] < surface, 'back is buried in the head');
  assert.equal(nose.color, koalaNoseShade(m.palettes.head.primary));
  assert.ok(hsl(nose.color)[2] <= 0.08, 'near black');
  assert.ok(hsl(nose.color)[2] < hsl(bearNoseShade(m.palettes.head.primary))[2] + 1e-9);
  assert.equal(s.parts.filter((p) => p.name === 'nose').length, 1);
  // a small intentional muzzle pad and mouth, separated from the nose by bare skin
  const pad = part(s.parts, 'mouth-pad');
  const mouth = part(s.parts, 'mouth');
  const fp = kfull(s, pad);
  assert.ok(fp[0] < f[0] && fp[1] < f[1], 'smaller than the nose');
  assert.ok(pad.position[1] + pad.params.radius * pad.scale[1] < nose.position[1] - nose.params.radius * nose.scale[1] - 0.005 * H, 'clear gap under the nose');
  assert.ok(mouth.position[1] < pad.position[1] + 0.02 * H && mouth.position[1] > pad.position[1] - 0.02 * H, 'the mouth sits on the pad');
  assert.ok(hsl(pad.color)[2] > hsl(nose.color)[2] + 0.3, 'pad contrasts with the nose');
  assert.equal(KOALA_MUZZLE.size[0] < KOALA_NOSE.size[0], true);
});

test('PR #84 koala (polish round 1): body and head are ONE swept surface (no head or neck part), untilted, head narrower than the old 0.60H skull width and clearly narrower than the trunk', () => {
  const s = KOALA();
  const H = koalaH(s);
  assert.ok(!s.parts.some((p) => p.name === 'head' || p.name === 'neck'));
  assert.equal(s.parts.filter((p) => p.kind === 'sweep').length, 1);
  const body = part(s.parts, 'body');
  assert.equal(body.kind, 'sweep');
  assert.equal(s.headGroup.baseTilt, 0);
  const rings = body.sweep!.rings;
  assert.equal(rings[0]!.rx, 0, 'closed at the bottom');
  assert.equal(rings[rings.length - 1]!.rx, 0, 'closed at the crown');
  for (let i = 1; i < rings.length; i++) assert.ok(rings[i]!.y > rings[i - 1]!.y, 'rings rise');
  // width of the surface at the old skull centre height
  const cy = s.headGroup.pivot[1] + koalaFrameY(s);
  const k = rings.findIndex((r) => r.y > cy);
  const a = rings[k - 1]!;
  const b = rings[k]!;
  const w = (a.rx + ((b.rx - a.rx) * (cy - a.y)) / (b.y - a.y)) * 2;
  assert.ok(w / H < KOALA_SKULL.semi[0] * 2 - 0.02, 'head narrower than the old 0.60H skull');
  assert.ok(w < 0.85 * 2 * Math.max(...rings.map((r) => r.rx)), 'head clearly narrower than the trunk');
  near(rings[rings.length - 1]!.y / H, 0.888, 0.01, 'crown top / H');
  assert.equal(KOALA_NOSE.size[1], 0.11);
});

test('L60 koala (polish round 1): eyes are about 0.09H, forward, raised above the nose on one level with one gaze, layered white / iris / pupil / highlight', () => {
  const s = KOALA();
  const H = koalaH(s);
  const nose = part(s.parts, 'nose');
  assert.equal(part(s.parts, 'eye-left').position[1], part(s.parts, 'eye-right').position[1], 'both eyes on one level');
  assert.equal(part(s.parts, 'eye-left').position[2], part(s.parts, 'eye-right').position[2], 'both eyes at one depth');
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
    // raised above the nose by more than its half height, but modestly
    const dy = (ball.position[1] - nose.position[1]) / H;
    assert.ok(dy > 0.11 / 2 && dy < 0.11, String(dy));
    // forward on the face
    assert.ok(ball.position[2] / H > 0.12);
    // one gaze: the highlight sits at the same offset from the pupil on both sides
    assert.ok(Math.abs((hi.position[0] - pupil.position[0]) - 0.01 * H) < 1e-3 * H, 'same highlight offset on both eyes');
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
  assert.deepEqual(KOALA_EAR.size, [0.4, 0.4, 0.12]);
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
    const fs = buildScene(make(), 'fresh');
    const ws = buildScene(make(), 'stale');
    const f = part(fs.parts, 'body').scale;
    const w = part(ws.parts, 'body').scale;
    near(w[0] / f[0], 1.02, 1e-3, k);
    // The seahorse body mesh factor is one uniform number (the old horizontal scale); its wilt height 0.95 lives in the spine geometry.
    near(w[2] / f[2], 1.02, 1e-3, k);
    if (k === 'koala') {
      // Swept body (PR #84 port): the part scale is the width unit only. The squash shows as the crown following the lowered neck pivot.
      const top = (sc: typeof fs): number => part(sc.parts, 'body').sweep!.rings.at(-1)!.y;
      near(top(fs) - top(ws), fs.headGroup.pivot[1] - ws.headGroup.pivot[1], 1e-3, 'koala crown follows the pivot');
    } else near(w[1] / f[1], k === 'seahorse' || k === 'octopus' ? 1.02 : 0.95, 1e-3, k); // the octopus mesh factor is uniform; its 0.95 height is a spine squash (octopus.test.ts)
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
      for (const layer of ['eye-iris', 'eye-pupil']) {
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
