import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { readFileSync } from 'node:fs';
import { NECK_RADIUS_RATIO, SEAHORSE_NECK_RADIUS_RATIO, NECK_BAND_COUNT, SEAHORSE_BASE_TILT_RAD, SEAHORSE_NECK_VISIBLE_RATIO, headShadeBy } from './scene3d.ts';
import { sampleCurve, buildScene, headShade, SUCKER_FACING, headTint, LIGHTING, ARM_TIP_RADIUS_RATIO, WILT_SATURATION_MULT, WILT_LID_RADIUS_MULT, SUCKER_TIP_ARMS, WILT_HEAD_TILT_RAD, wiltColor, STAGE_FILL, RIPPLE_STAGE_FRACTION, WILT_EYE_SCALE_Y, OCTOPUS_ARMS, OCTOPUS_ARM_COUNT, OCTOPUS_DOME_STRETCH_Y, SUCKER_ARMS, SUCKER_RADIUS_RATIO, SUCKER_FLATNESS, LEG_FOOT_SQUASH, RIPPLE_LIGHTNESS_MULT } from './scene3d.ts';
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
  assert.ok(!fresh.parts.some((p) => p.name.startsWith('aura') || p.kind === 'torus'));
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

test('wilted: droop 0.49 rad about the neck base, no sink param, body squash, eyes closed, no aura', () => {
  const m = { ...base(), aura: aura(true) };
  const fresh = buildScene(m, 'fresh');
  const fb = part(fresh.parts, 'body').scale;
  for (const h of ['stale', 'emergency'] as HealthState[]) {
    const w = buildScene(m, h);
    assert.equal(w.wilted, true);
    assert.ok(Math.abs(w.headGroup.tilt - 0.49) < 1e-9);
    assert.equal(w.wilt?.headTilt, 0.49);
    assert.deepEqual(w.wilt && [w.wilt.saturationMult, w.wilt.lightnessDelta, w.wilt.lightnessFloor], [0.45, 0.1, 0.45]);
    assert.ok(!JSON.stringify(w).toLowerCase().includes('sink'));
    // The head keeps its own rotation; the droop lives on the group.
    assert.deepEqual(part(w.parts, 'head').rotation, [w.headGroup.baseTilt, 0, 0]);
    for (const e of ['eye-left', 'eye-right']) assert.equal(part(w.parts, e).scale[1], WILT_EYE_SCALE_Y);
    const wb = part(w.parts, 'body').scale;
    assert.ok(Math.abs(wb[0] / fb[0] - 1.06) < 1e-3 && Math.abs(wb[1] / fb[1] - 0.84) < 1e-3 && Math.abs(wb[2] / fb[2] - 1.04) < 1e-3);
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

test('wilt colours: saturation x0.45, lightness down but floored, hue kept, never browner', () => {
  const colours = ['#ff2000', '#00ff40', '#2040ff', '#e0b030', '#c06020', '#a0d040', '#f0f0a0', '#802020'];
  for (const c of colours) {
    const m = { ...base(), palettes: { ...base().palettes, body: { primary: c, secondary: c, accent: c } } };
    const f = hsl(part(buildScene(m, 'fresh').parts, 'body').color);
    const w = hsl(part(buildScene(m, 'stale').parts, 'body').color);
    assert.ok(Math.abs(w[1] - f[1] * WILT_SATURATION_MULT) < 0.03, `${c} saturation ${w[1]} vs ${f[1] * 0.45}`);
    assert.ok(w[2] <= f[2] + 0.01, `${c} never brighter`);
    assert.ok(Math.abs(w[2] - Math.max(f[2] - 0.1, Math.min(f[2], 0.45))) < 0.02, `${c} lightness ${w[2]}`);
    const dh = ((w[0] - f[0] + 540) % 360) - 180;
    const warm = f[0] >= 345 || f[0] < 60;
    if (warm) assert.ok(dh >= -3 && dh <= 15 + 3, `${c} warm hue shift ${dh}`); // toward yellow-green only
    else assert.ok(Math.abs(dh) <= 4, `${c} hue kept ${dh}`);
  }
});

test('head: 0.4335x body width (0.51 x 0.85), clear of the body, only the neck root overlaps', () => {
  const m = { ...base(), bulk: 1.3, posture: 'neutral' as const, postureTiltDeg: 0 };
  const s = buildScene(m, 'fresh');
  const body = part(s.parts, 'body');
  const head = part(s.parts, 'head');
  // L49: a seahorse skull is 0.92 of the head radius; its cheeks (half-width 1.0 head radius) keep the head width at 0.4335.
  const sea = m.headFamily === 'Syngnathidae';
  assert.ok(Math.abs((2 * head.params.radius) / (2 * body.scale[0]) - 0.4335 * (sea ? 0.92 : 1)) < 1e-3);
  if (sea) {
    const cheek = part(s.parts, 'cheek');
    assert.ok(Math.abs((2 * cheek.params.radius * cheek.scale[0]) / (2 * body.scale[0]) - 0.4335) < 2e-3);
  }
  assert.equal(head.group, 'head');
  const bodyTop = body.position[1] + body.scale[1];
  const headBottom = s.headGroup.pivot[1] + head.position[1] - 1.1 * head.params.radius; // skull is tilted, 1.1 covers its lowest point
  assert.ok(headBottom > bodyTop, 'head does not sink into the body');
  const neck = part(s.parts, 'neck');
  assert.equal(neck.kind, 'tube');
  assert.ok(neck.points && neck.points.length === 4);
  assert.ok(Math.abs(neck.params.radius - (sea ? SEAHORSE_NECK_RADIUS_RATIO : NECK_RADIUS_RATIO) * 2 * body.scale[1]) < 1e-3);
  assert.deepEqual(neck.points?.[0], [0, 0, 0]); // the root sits at the pivot, inside the body top
  assert.ok(s.headGroup.pivot[1] < bodyTop && s.headGroup.pivot[1] > body.position[1]);
  // Egg body: narrower top, fuller bottom.
  assert.ok(body.params.topTaper > 0 && body.params.bottomFull > 0);
});

test('breathing: fresh 2.5 s / 2%, wilted 4.5 s / 0.5%, regardless of mood', () => {
  const m = base();
  for (const mood of ['bright', 'gloomy', 'electric'] as const) {
    assert.deepEqual(buildScene({ ...m, mood }, 'fresh').breathe, { periodSeconds: 2.5, amplitude: 0.02 });
    assert.deepEqual(buildScene({ ...m, mood }, 'stale').breathe, { periodSeconds: 4.5, amplitude: 0.005 });
  }
});

test('headFamily variants differ and unknown falls back to head and eyes', () => {
  const names = (f: string): string => withFamily(f).parts.map((p) => p.name + ':' + p.kind).join(',');
  const syn = names('Syngnathidae');
  const mam = names('Mammalia');
  const ave = names('Aves');
  const gen = names('Zzz');
  assert.equal(new Set([syn, mam, ave, gen]).size, 4);
  assert.ok(syn.includes('snout:cylinder') && syn.includes('crest-0:sphere') && syn.includes('crest-stem-0:cylinder'));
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

test('Syngnathidae: elongated tilted skull, axial snout, rear-upper crest, small eyes, pivot defined', () => {
  const s = withFamily('Syngnathidae');
  const H = 2 * part(s.parts, 'body').scale[1];
  const head = part(s.parts, 'head');
  const bt = s.headGroup.baseTilt;
  // Skull: non-uniform scale (long axis z) and the base tilt, 12 degrees (L41), allowed 0.15 to 0.30 rad.
  assert.ok(Math.abs(head.scale[2] / head.scale[0] - 1.5) < 1e-3 && head.scale[1] === 0.85, `skull scale ${head.scale}`);
  assert.ok(bt >= 0.15 && bt <= 0.30, `base tilt ${bt}`);
  assert.ok(Math.abs(bt - (9 * Math.PI) / 180) < 1e-3);
  assert.equal(s.wilted, false);
  assert.equal(s.headGroup.tilt, 0);
  assert.deepEqual(head.rotation, [bt, 0, 0]);
  // Cheek: smaller ellipsoid, same colour, overlapping the rear-lower skull.
  const cheek = part(s.parts, 'cheek');
  assert.equal(cheek.color, head.color);
  assert.ok(cheek.params.radius < head.params.radius);
  const rel = [0, 1, 2].map((i) => cheek.position[i] as number - (head.position[i] as number));
  assert.ok(Math.hypot(...rel) < head.params.radius * 1.5 + cheek.params.radius, 'cheek overlaps skull');
  const axisY = -Math.sin(bt);
  const axisZ = Math.cos(bt);
  assert.ok((rel[1] as number) < 0, 'cheek sits below the skull centre');
  assert.ok(cheek.params.radius >= 0.6 * head.params.radius, 'cheek is pronounced');
  assert.ok(cheek.scale[0] > 1, 'cheek bulges sideways');
  // Snout: long, thin, along the skull axis from the front end.
  const snout = part(s.parts, 'snout');
  assert.equal(snout.group, 'head');
  assert.ok(Math.abs(snout.params.height / H - 0.36) < 0.005);
  assert.ok(Math.abs(snout.params.radiusBottom / H - 0.075) < 0.002 && Math.abs(snout.params.radiusTop / H - 0.045) < 0.002);
  assert.ok(Math.abs(snout.rotation[0] - Math.PI / 2 - bt) < 1e-3); // axis = skull axis, pitched down by the base tilt
  const front = [head.position[1] + axisY * head.params.radius * head.scale[2], head.position[2] + axisZ * head.params.radius * head.scale[2]];
  const root = [snout.position[1] - (axisY * snout.params.height) / 2, snout.position[2] - (axisZ * snout.params.height) / 2];
  assert.ok(Math.hypot(root[0] as number - (front[0] as number), root[1] as number - (front[1] as number)) < 0.1 * H, 'snout starts at the front of the skull');
  assert.ok(snout.position[1] <= head.position[1] && snout.position[2] > head.position[2]); // forward, not up
  assert.ok(lum(part(s.parts, 'snout-tip').color) < 40);
  // Crest (L49): four round knobs (short stem + sphere) in a fan behind the skull centre, centre largest, in a head colour (never the accent).
  const crest = s.parts.filter((p) => /^crest-\d$/.test(p.name));
  const stems = s.parts.filter((p) => p.name.startsWith('crest-stem-'));
  assert.equal(crest.length, 4);
  assert.equal(stems.length, 4);
  assert.deepEqual(crest.map((c) => c.kind), ['sphere', 'sphere', 'sphere', 'sphere']);
  assert.deepEqual(stems.map((c) => c.kind), ['cylinder', 'cylinder', 'cylinder', 'cylinder']);
  const kr = crest.map((c) => c.params.radius / H);
  assert.ok(Math.max(...kr) > 1.4 * Math.min(...kr) && Math.max(kr[1] as number, kr[2] as number) === Math.max(...kr), `knob sizes ${kr}`);
  assert.ok(crest.some((c) => c.position[0] < 0) && crest.some((c) => c.position[0] > 0), 'knobs fan out to both sides');
  assert.ok(crest.every((c) => c.position[2] < head.position[2] && c.position[1] > head.position[1] - 0.1 * head.params.radius));
  // Palette (L41): skull, cheek and snout use head primary, crest knobs and stems use a darker shade of head primary.
  const hp = base().palettes.head;
  assert.equal(head.color, hp.primary);
  assert.equal(part(s.parts, 'snout').color, hp.primary);
  assert.ok([...crest, ...stems].every((c) => c.color === headShadeBy(hp.primary, 0.9)));
  // Eyes: diameter 0.055 H to 0.07 H, on the sides, mid height and above the snout root, ahead of the skull centre.
  for (const e of ['eye-left', 'eye-right']) {
    const eye = part(s.parts, e);
    const d = (2 * eye.params.radius) / H;
    assert.ok(Math.abs(d - 0.08) < 0.001, `eye diameter ${d}`);
    assert.ok(eye.position[1] >= head.position[1] - 0.001, 'eye at or above skull mid height');
    assert.ok(Math.abs(eye.position[0]) > 0.6 * head.params.radius);
  }
  assert.ok(part(s.parts, 'eye-left').position[0] < 0 && part(s.parts, 'eye-right').position[0] > 0);
  assert.equal(s.headGroup.pivot.length, 3);
  // Neck ends at the rear-lower skull, behind the skull centre and below it.
  const pts = part(s.parts, 'neck').points as Vec3[];
  const end = pts[3] as Vec3;
  assert.ok(end[2] < head.position[2] && end[1] < head.position[1]);
});

test('base tilt composes with the wilt droop for every family without breaking the description', () => {
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Zzz']) {
    const fresh = withFamily(f, 'fresh');
    const wilted = withFamily(f, 'stale');
    assert.equal(wilted.headGroup.baseTilt, fresh.headGroup.baseTilt);
    assert.ok(Math.abs(wilted.headGroup.tilt - 0.49) < 1e-9);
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
  for (const n of ['crest-0', 'crest-1', 'crest-2', 'crest-3']) assert.equal(part(s.parts, n).color, headShadeBy(primary, 0.9));
  assert.notEqual(secondary, headShade(primary));
  // The shade is a primary-derived colour: same hue, lower lightness.
  const [h0, , l0] = hsl(primary);
  const [h1, , l1] = hsl(headShade(primary));
  assert.ok(l1 < l0 - 0.05 && Math.min(Math.abs(h1 - h0), 360 - Math.abs(h1 - h0)) < 8, `shade ${headShade(primary)} of ${primary}`);
  assert.ok(s.parts.filter((p) => p.name.startsWith('crest') || p.name === 'snout').every((p) => !Object.values(m.palettes.body).includes(p.color)));
});

test('neck: forward arc, a smooth tube in the head primary, and no segment rings (L47)', () => {
  const m = base();
  const s = buildScene({ ...m, headFamily: 'Syngnathidae' }, 'fresh');
  const pts = part(s.parts, 'neck').points as Vec3[];
  const hr = part(s.parts, 'head').params.radius;
  const top = pts.reduce((a, q) => (q[1] > a[1] ? q : a));
  assert.ok(top[2] - (pts[0] as Vec3)[2] > 0.5 * hr, 'arc apex is well ahead of the base (+z)');
  assert.ok(pts.every((q, i) => i === 0 || q[2] >= (pts[i - 1] as Vec3)[2]), 'z advances along the neck');
  assert.equal(part(s.parts, 'neck').color, m.palettes.head.primary);
  assert.ok(!s.parts.some((p) => p.name.startsWith('neck-ring')), 'no neck rings');
});

test('eyes: diameter 0.08H, glossy highlight up and forward, lid scale applies to the whole eye', () => {
  const s = buildScene({ ...base(), headFamily: 'Syngnathidae' }, 'fresh');
  const H = 2 * part(s.parts, 'body').scale[1];
  for (const side of ['left', 'right']) {
    const eye = part(s.parts, `eye-${side}`);
    const hl = part(s.parts, `eye-highlight-${side}`);
    assert.ok(Math.abs((2 * eye.params.radius) / H - 0.08) < 1e-3);
    assert.equal(hl.color, '#ffffff');
    assert.ok(hl.params.radius < 0.4 * eye.params.radius);
    assert.ok(hl.position[1] > eye.position[1] && hl.position[2] > eye.position[2], 'offset up and forward');
    assert.ok(Math.abs(hl.position[0]) > Math.abs(eye.position[0]), 'offset outward');
    assert.equal(hl.group, 'head');
  }
  const w = buildScene({ ...base(), headFamily: 'Syngnathidae' }, 'stale');
  for (const side of ['left', 'right']) {
    assert.equal(part(w.parts, `eye-${side}`).scale[1], WILT_EYE_SCALE_Y);
    assert.equal(part(w.parts, `eye-highlight-${side}`).scale[1], WILT_EYE_SCALE_Y);
  }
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

test('octopus head: 6 arm tubes hang from the dome base in head primary, plus a side siphon cone', () => {
  for (const f of ['Octopodidae', 'Cephalopoda']) {
    const m = { ...base(), headFamily: f };
    const s = buildScene(m, 'fresh');
    const hr = part(s.parts, 'head').params.radius;
    const arms = s.parts.filter((p) => /^arm-\d$/.test(p.name));
    assert.equal(arms.length, 6);
    for (const a of arms) {
      const pts = a.points as Vec3[];
      assert.equal(a.kind, 'tube');
      assert.equal(a.group, 'head');
      assert.equal(a.color, m.palettes.head.primary);
      assert.ok(pts.length >= 3);
      assert.ok(pts[pts.length - 1]![1] < pts[0]![1], 'arm ends lower than it starts');
      assert.ok(a.params.radius < 0.3 * hr);
    }
    const siphon = part(s.parts, 'siphon');
    assert.equal(siphon.kind, 'cone');
    assert.ok(Math.abs(siphon.position[0]) > 0.7 * hr, 'siphon on the side');
  }
  assert.ok(!buildScene(base(), 'fresh').parts.some((p) => p.name === 'siphon'));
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

test('L42 Insecta gets two antenna tubes (radius about 0.06 head radii, head shade) with club spheres; other families do not', () => {
  const m = butterfly();
  const parts = buildScene(m, 'fresh').parts;
  const head = part(parts, 'head');
  const hr = (head.params as { radius: number }).radius;
  for (const side of ['left', 'right']) {
    const a = part(parts, `antenna-${side}`);
    const club = part(parts, `antenna-club-${side}`);
    assert.equal(a.kind, 'tube');
    assert.equal(a.color, headShade(m.palettes.head.primary));
    assert.equal(club.color, headShade(m.palettes.head.primary));
    assert.ok(Math.abs((a.params as { radius: number }).radius / hr - 0.06) < 0.005);
    assert.ok((a.points as Vec3[]).length >= 4);
    assert.ok((club.params as { radius: number }).radius > (a.params as { radius: number }).radius);
  }
  assert.ok(!buildScene(base(), 'fresh').parts.some((p) => p.name.startsWith('antenna')));
});

test('L42 Bubo gets two flat ear tufts in the head shade; other birds do not', () => {
  const m = bubo();
  const parts = buildScene(m, 'fresh').parts;
  for (const side of ['left', 'right']) {
    const t = part(parts, `ear-tuft-${side}`);
    assert.equal(t.kind, 'cone');
    assert.equal(t.color, headShade(m.palettes.head.primary));
    assert.ok(t.scale[2] < t.scale[0]); // flattened
  }
  assert.ok(!buildScene(corvus(), 'fresh').parts.some((p) => p.name.startsWith('ear-tuft')));
});

test('L42 Corvus beak is 1.3x thicker and longer than a generic bird beak', () => {
  const generic = part(buildScene(withSpecies({ klass: 'Aves', family: 'Phasianidae', genus: 'Gallus' }), 'fresh').parts, 'beak').params as { radius: number; height: number };
  const crow = part(buildScene(corvus(), 'fresh').parts, 'beak').params as { radius: number; height: number };
  assert.ok(Math.abs(crow.radius / generic.radius - 1.3) < 0.01);
  assert.ok(Math.abs(crow.height / generic.height - 1.3) < 0.01);
});

test('L42 Phascolarctos muzzle is 1.4x with a dark head shade; other mammals keep the secondary colour', () => {
  const k = koala();
  const plain = withSpecies({ klass: 'Mammalia', family: 'Felidae', genus: 'Felis' });
  const km = part(buildScene(k, 'fresh').parts, 'muzzle');
  const pm = part(buildScene(plain, 'fresh').parts, 'muzzle');
  assert.ok(Math.abs((km.params as { radius: number }).radius / (pm.params as { radius: number }).radius - 1.4) < 0.01);
  assert.equal(km.color, headShade(k.palettes.head.primary));
  assert.equal(pm.color, plain.palettes.head.secondary);
});

test('L42 genus micro-features are deterministic and keep the framing health-independent', () => {
  for (const m of [butterfly(), bubo(), corvus(), koala()]) {
    assert.deepEqual(buildScene(m, 'fresh'), buildScene(m, 'fresh'));
    assert.equal(buildScene(m, 'fresh').framing.height, buildScene(m, 'stale' as HealthState).framing.height);
  }
});

test('L43 lighting: fill and ambient are strong, key stays the PCFSoft shadow caster, the description is stable', () => {
  const s = buildScene(base(), 'fresh');
  assert.deepEqual(s.lighting, LIGHTING);
  assert.ok(s.lighting.fill.intensity >= 1.2, 'frontal fill raised from 0.7');
  assert.ok(s.lighting.ambient.intensity >= 1.0, 'ambient raised from 0.8');
  assert.ok(s.lighting.fill.intensity > s.lighting.rim.intensity);
  assert.ok(s.lighting.fill.position[2] > 0, 'fill lights the front (+z, toward the viewer)');
  assert.equal(s.lighting.key.shadow, 'PCFSoft');
  assert.deepEqual(buildScene(base(), 'stale').lighting, s.lighting);
});

test('L45 octopus head is one smooth dome: no mantle part, one tall ellipsoid, face on its lower front', () => {
  for (const f of ['Octopodidae', 'Cephalopoda']) {
    const m = { ...base(), headFamily: f };
    const s = buildScene(m, 'fresh');
    assert.ok(!s.parts.some((p) => p.name === 'mantle'), 'no separate mantle');
    const heads = s.parts.filter((p) => p.kind === 'sphere' && p.group === 'head' && !/^(eye|sucker|foot)/.test(p.name));
    assert.deepEqual(heads.map((p) => p.name), ['head'], 'the dome is the only head-sized sphere');
    const head = part(s.parts, 'head');
    assert.equal(head.color, m.palettes.head.primary, 'a single colour for the whole head');
    assert.equal(head.scale[1], OCTOPUS_DOME_STRETCH_Y);
    assert.ok(head.scale[1] > 1.2 && head.scale[0] === 1 && head.scale[2] === 1, 'tall dome (vertically elongated ellipsoid)');
    for (const side of ['left', 'right']) {
      const eye = part(s.parts, `eye-${side}`);
      const rel: Vec3 = [eye.position[0] - head.position[0], eye.position[1] - head.position[1], eye.position[2] - head.position[2]];
      const hr = head.params.radius;
      assert.ok(rel[1] < 0, 'eyes in the lower half of the dome');
      assert.ok(rel[2] > 0.25 * hr, 'eyes on the front');
      const e = (rel[0] / hr) ** 2 + (rel[1] / (hr * head.scale[1])) ** 2 + (rel[2] / hr) ** 2;
      assert.ok(e > 0.85 && e < 1.05, `eye sits on the dome surface (${e.toFixed(2)})`);
    }
    assert.equal(part(s.parts, 'siphon').kind, 'cone', 'siphon kept');
  }
});

test('L45 octopus arms: 6 around the base, outward then down, varied length and curvature, tapered', () => {
  const m = { ...base(), headFamily: 'Octopodidae' };
  const s = buildScene(m, 'fresh');
  const head = part(s.parts, 'head');
  const hr = head.params.radius;
  assert.equal(OCTOPUS_ARM_COUNT, 6);
  assert.equal(OCTOPUS_ARMS.length, 6);
  const len = (pts: Vec3[]): number => pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pts[i]![0], q[1] - pts[i]![1], q[2] - pts[i]![2]), 0);
  const lens: number[] = [];
  const bends: number[] = [];
  const az: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = part(s.parts, `arm-${i}`);
    const pts = a.points as Vec3[];
    assert.ok(a.params.radiusEnd! < a.params.radiusStart! * 0.3 && a.params.radiusEnd! > 0, 'tapers toward the tip');
    assert.ok(Math.abs(a.params.radiusEnd! - a.params.radiusStart! * ARM_TIP_RADIUS_RATIO) < 1e-3);
    const horiz = (q: Vec3): number => Math.hypot(q[0] - head.position[0], q[2] - head.position[2]);
    const tip = pts[pts.length - 1]!;
    // outward first: the horizontal distance grows over the first half; then down: the tip is the lowest point
    assert.ok(horiz(pts[2]!) > horiz(pts[0]!), 'arm goes outward from the dome base');
    if (i === 2 || i === 3) {
      assert.ok(tip[1] > pts[2]![1], `side arm ${i} tip curls up`);
      assert.ok(pts[1]![1] > pts[2]![1] && pts[0]![1] > pts[2]![1], 'side arm hangs down before the curl');
    } else {
      assert.ok(pts.every((q) => q[1] >= tip[1] - 1e-9) || pts[2]![1] > tip[1], 'arm ends by going down');
      assert.ok(pts[1]![1] > tip[1] && pts[0]![1] > tip[1], 'arm hangs down toward the tip');
    }
    lens.push(len(pts) / hr);
    const chord = Math.hypot(tip[0] - pts[0]![0], tip[1] - pts[0]![1], tip[2] - pts[0]![2]);
    bends.push(chord / len(pts));
    az.push((Math.atan2(tip[0] - head.position[0], tip[2] - head.position[2]) * 180) / Math.PI);
  }
  assert.ok(Math.max(...lens) - Math.min(...lens) > 0.25, `lengths vary (${lens.map((x) => x.toFixed(2))})`);
  assert.ok(Math.max(...bends) - Math.min(...bends) > 0.02, `curvature varies (${bends.map((x) => x.toFixed(3))})`);
  assert.ok(lens.slice(0, 4).every((x) => x > 2.5), 'front and side arms are long enough to read as arms');
  assert.ok(lens[4]! < lens[0]! && lens[5]! < lens[1]! && lens[4]! < lens[2]! && lens[5]! < lens[3]!, 'back arms are the short ones');
  assert.ok(lens[4]! > 1.5 && lens[5]! > 1.5);
  // placement: front-left, front-right, left-outer, right-outer, back-left, back-right
  const [fl, fr, lo, ro, bl, br] = az as [number, number, number, number, number, number];
  assert.ok(fl < 0 && fl > -80 && fr > 0 && fr < 80, 'front pair in front, left and right');
  assert.ok(lo < -60 && lo > -100 && ro > 60 && ro < 100, 'outer pair on the front side (L48: phi +-75)');
  assert.ok(bl < -110 && br > 110, 'back pair behind, left and right');
  assert.equal(new Set(az.map((x) => Math.round(x))).size, 6, 'six distinct directions');
});

test('L45/L47 octopus suckers: 3 large flat tinted discs on each front arm and on each side arm tip', () => {
  const m = { ...base(), headFamily: 'Octopodidae' };
  const s = buildScene(m, 'fresh');
  const hr = part(s.parts, 'head').params.radius;
  assert.deepEqual([...SUCKER_ARMS], [0, 1]);
  const suckers = s.parts.filter((p) => p.name.startsWith('sucker-'));
  assert.equal(suckers.length, 12);
  assert.deepEqual([...SUCKER_TIP_ARMS], [2, 3]);
  assert.equal(SUCKER_RADIUS_RATIO, 0.2);
  for (const arm of [...SUCKER_ARMS, ...SUCKER_TIP_ARMS]) assert.equal(suckers.filter((p) => p.name.startsWith(`sucker-${arm}-`)).length, 3);
  for (const arm of [4, 5]) assert.equal(suckers.filter((p) => p.name.startsWith(`sucker-${arm}-`)).length, 0);
  // side-arm suckers sit on the curled-up tip: in the last third of the arm, above the lowest control point
  for (const arm of SUCKER_TIP_ARMS) {
    const pts = part(s.parts, `arm-${arm}`).points as Vec3[];
    const low = Math.min(...pts.map((q) => q[1]));
    for (const k of suckers.filter((p) => p.name.startsWith(`sucker-${arm}-`))) {
      assert.ok(k.position[1] > low + 0.02, `${k.name} above the arm's lowest point`);
      assert.ok(Math.abs(k.position[0]) > Math.abs(pts[2]![0]) - 0.05, `${k.name} on the outer tip part`);
    }
  }
  const armR = part(s.parts, 'arm-0').params.radius;
  for (const k of suckers) {
    assert.equal(k.kind, 'sphere');
    assert.equal(k.group, 'head');
    assert.equal(k.color, headTint(m.palettes.head.primary));
    assert.ok(k.scale[2] <= SUCKER_FLATNESS + 1e-9 && k.scale[2] < 0.5 * k.scale[0], 'flat disc');
    assert.ok(k.params.radius >= 0.12 * hr, `large enough to read (${(k.params.radius / hr).toFixed(3)} head radii)`);
    assert.ok(k.params.radius >= 0.6 * armR, 'about the width of the arm or wider');
    assert.ok(k.params.radius <= SUCKER_RADIUS_RATIO * hr + 1e-3 && k.params.radius > 0.17 * hr * 0.75);
  }
  assert.ok(hsl(headTint(m.palettes.head.primary))[2] > hsl(m.palettes.head.primary)[2], 'lighter than the arm');
  assert.ok(!buildScene(base(), 'fresh').parts.some((p) => p.name.startsWith('sucker-')));
});

test('L47 lighting: neutral colours, shadow intensity 0.55, higher key, intensities unchanged', () => {
  const L = buildScene(base(), 'fresh').lighting;
  assert.equal(L.key.color, '#ffedd2');
  assert.equal(L.fill.color, '#e9e4d8');
  assert.equal(L.rim.color, '#d9e4d2');
  assert.equal(L.ambient.sky, '#e6e9e2');
  assert.equal(L.ambient.ground, '#2a3324');
  assert.deepEqual([L.key.intensity, L.fill.intensity, L.rim.intensity, L.ambient.intensity], [1.85, 1.25, 0.9, 1.0]);
  assert.equal(L.key.shadowIntensity, 0.55);
  assert.equal(L.key.shadowRadius, 10);
  assert.deepEqual(L.key.position, [-2.5, 6.5, 3.5]);
  // the fill is no longer a cold blue: its blue channel does not exceed red by more than a few levels
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  assert.ok(ch(L.fill.color, 2) - ch(L.fill.color, 0) <= 0, 'fill is neutral to warm');
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('key.shadow.intensity = L.key.shadowIntensity'), 'renderer applies the shadow intensity');
});

test('L48 lighting: shadow radius 10, key 1.85, ambient 1.0', () => {
  const s = buildScene(base(), 'fresh');
  assert.equal(s.lighting.key.shadowRadius, 10);
  assert.equal(s.lighting.key.intensity, 1.85);
  assert.equal(s.lighting.ambient.intensity, 1.0);
  assert.equal(s.lighting.key.shadow, 'PCFSoft');
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('key.shadow.radius = L.key.shadowRadius'), 'renderer applies the description value');
});

test('L47 wilted eyes: scaleY floor back at 0.7 for every head family', () => {
  assert.equal(WILT_EYE_SCALE_Y, 0.7);
  for (const f of ['Syngnathidae', 'Octopodidae', 'Mammalia', 'Aves', 'Insecta', 'Zzz']) {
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

test('L44 octopus suckers sit on the camera-facing side of the arms', () => {
  const m = { ...base(), headFamily: 'Octopodidae' };
  const s = buildScene(m, 'fresh');
  const cam = SUCKER_FACING;
  assert.ok(Math.abs(Math.hypot(...cam) - 1) < 1e-6);
  const suckers = s.parts.filter((p) => p.name.startsWith('sucker-'));
  assert.equal(suckers.length, 12);
  for (const k of suckers) {
    const [, arm] = k.name.split('-');
    const a = part(s.parts, `arm-${arm}`);
    const ctrl = a.points as Vec3[];
    const pts: Vec3[] = [];
    for (let u = 0; u <= 400; u++) pts.push(sampleCurve(ctrl, u / 400)[0]);
    // nearest centre-line point approximates the arm axis at the sucker
    const c = pts.reduce((b, q) => (Math.hypot(q[0] - k.position[0], q[1] - k.position[1], q[2] - k.position[2]) < Math.hypot(b[0] - k.position[0], b[1] - k.position[1], b[2] - k.position[2]) ? q : b));
    const d: Vec3 = [k.position[0] - c[0], k.position[1] - c[1], k.position[2] - c[2]];
    const dl = Math.hypot(...d) || 1;
    const cos = (d[0] * cam[0] + d[1] * cam[1] + d[2] * cam[2]) / dl;
    assert.ok(cos > 0.8, `${k.name} faces the default camera (cos ${cos.toFixed(2)})`);
  }
});

test('L47 wilt saturation multiplier is 0.45; lightness behaviour is unchanged', () => {
  assert.equal(WILT_SATURATION_MULT, 0.45);
  const [, s0, l0] = hsl('#6fd08a');
  const [h1, s1, l1] = hsl(wiltColor('#6fd08a'));
  assert.ok(Math.abs(s1 / s0 - 0.45) < 0.05, `saturation ratio ${s1 / s0}`);
  assert.ok(Math.abs(l1 - (l0 - 0.1)) < 0.01);
  assert.ok(Math.abs(h1 - hsl('#6fd08a')[0]) < 3);
});

test('L47 eyelids: lid parts only when wilted, head colour, flat sphere over the upper half of each eye, highlight stays visible', () => {
  for (const f of ['Syngnathidae', 'Octopodidae', 'Mammalia', 'Aves', 'Insecta', 'Zzz']) {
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
        assert.equal(WILT_LID_RADIUS_MULT, 1.15);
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

test('L47 octopus pose: front arms split left/right, side arms flare wide and curl up, back arms short, nothing through the body or under the ground', () => {
  const m = { ...base(), headFamily: 'Octopodidae' };
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = buildScene(m, h);
    const head = part(s.parts, 'head');
    const body = part(s.parts, 'body');
    const hr = head.params.radius;
    const [px, py, pz] = s.headGroup.pivot;
    const tilt = s.headGroup.tilt;
    // world position of a head-frame point (head group tilted about x at the pivot)
    const world = (q: Vec3): Vec3 => [px + q[0], py + q[1] * Math.cos(tilt) - q[2] * Math.sin(tilt), pz + q[1] * Math.sin(tilt) + q[2] * Math.cos(tilt)];
    const armPts = (i: number): Vec3[] => (part(s.parts, `arm-${i}`).points as Vec3[]);
    // front pair: roots are apart (not collapsed in the centre) and tips are further apart still
    const [fl, fr] = [armPts(0), armPts(1)];
    assert.ok(fr[0]![0] - fl[0]![0] > 0.8 * hr, 'front roots are apart');
    assert.ok(fr[3]![0] - fl[3]![0] > 3 * hr, 'front tips are well apart');
    assert.ok(fl[3]![0] < fl[0]![0] && fr[3]![0] > fr[0]![0], 'front arms spread outward');
    // side pair: stand far out, tip above the previous control point
    for (const [i, sign] of [[2, -1], [3, 1]] as const) {
      const p = armPts(i);
      assert.ok(p[3]![1] > p[2]![1], `arm-${i} last control point is above the one before`);
      assert.ok(sign * (p[2]![0] - head.position[0]) > 2.5 * hr, `arm-${i} flares wide`);
      assert.ok(sign * (p[3]![0] - head.position[0]) > sign * (p[2]![0] - head.position[0]), 'tip keeps going outward');
    }
    // back pair is shorter than every other arm
    const plen = (p: Vec3[]): number => p.slice(1).reduce((a, q, k) => a + Math.hypot(q[0] - p[k]![0], q[1] - p[k]![1], q[2] - p[k]![2]), 0);
    const backMax = Math.max(plen(armPts(4)), plen(armPts(5)));
    for (const i of [0, 1, 2, 3]) assert.ok(plen(armPts(i)) > backMax, `arm-${i} longer than the back arms`);
    // taper kept
    for (let i = 0; i < 6; i++) {
      const a = part(s.parts, `arm-${i}`);
      assert.ok(Math.abs(a.params.radiusEnd! / a.params.radiusStart! - ARM_TIP_RADIUS_RATIO) < 0.01);
    }
    // not through the body, not under the ground (control points; tube radius at that point included)
    for (let i = 0; i < 6; i++) {
      const a = part(s.parts, `arm-${i}`);
      const pts = a.points as Vec3[];
      pts.forEach((q, k) => {
        const w = world(q);
        const rad = a.params.radiusStart! * (1 + (ARM_TIP_RADIUS_RATIO - 1) * (k / 3));
        assert.ok(w[1] - rad >= -1e-6, `${h} arm-${i} point ${k} above ground (${(w[1] - rad).toFixed(3)})`);
        if (k > 0) {
          const e = ((w[0] - body.position[0]) / body.scale[0]) ** 2 + ((w[1] - body.position[1]) / body.scale[1]) ** 2 + ((w[2] - body.position[2]) / body.scale[2]) ** 2;
          assert.ok(e >= 0.9, `${h} arm-${i} point ${k} outside the body (e=${e.toFixed(2)})`);
        }
      });
    }
  }
});

test('L50 seahorse: long neck (visible about 0.30 H), base tilt 9 degrees, no belly patch on any family', () => {
  assert.equal(SEAHORSE_BASE_TILT_RAD, (9 * Math.PI) / 180);
  const s = withFamily('Syngnathidae');
  const body = part(s.parts, 'body');
  const H = 2 * body.scale[1];
  const head = part(s.parts, 'head');
  const skullBottom = s.headGroup.pivot[1] + head.position[1] - head.params.radius * head.scale[1];
  const visible = (skullBottom - (body.position[1] + body.scale[1])) / H;
  assert.ok(Math.abs(visible - SEAHORSE_NECK_VISIBLE_RATIO) < 0.03, `visible neck ${visible} H`);
  const pts = part(s.parts, 'neck').points as Vec3[];
  assert.ok((pts[3] as Vec3)[2] > 0 && (pts[3] as Vec3)[1] > 0.3 * H, 'neck rises and holds the head forward');
  for (const f of ['Syngnathidae', 'Mammalia', 'Aves', 'Octopodidae', 'Zzz']) {
    assert.ok(!withFamily(f).parts.some((p) => p.name === 'belly-patch'), f);
  }
});

test('L49 seahorse: thin neck, three flush colour bands, mouth rim, four-knob coronet', () => {
  const s = withFamily('Syngnathidae');
  const H = 2 * part(s.parts, 'body').scale[1];
  assert.equal(SEAHORSE_NECK_RADIUS_RATIO, 0.055);
  const neck = part(s.parts, 'neck');
  assert.ok(Math.abs(neck.params.radius / H - SEAHORSE_NECK_RADIUS_RATIO) < 1e-3);
  // Waist: neck diameter against the body width stays under 0.35.
  assert.ok((2 * neck.params.radius) / (2 * part(s.parts, 'body').scale[0]) < 0.35);
  const hp = base().palettes.head.primary;
  assert.equal(NECK_BAND_COUNT, 3);
  for (let i = 0; i < 3; i++) {
    const band = part(s.parts, `neck-band-${i}`);
    assert.equal(band.kind, 'cylinder');
    assert.ok(Math.abs(band.params.radiusTop / neck.params.radius - 1.02) < 0.01);
    assert.ok(Math.abs(band.params.height / H - 0.006) < 0.001);
    assert.equal(band.color, headShadeBy(hp, 0.94));
  }
  const rim = part(s.parts, 'snout-rim');
  assert.equal(rim.color, headShade(hp));
  assert.ok(part(s.parts, 'snout-tip').params.radiusTop < rim.params.radiusTop, 'dark opening sits inside the rim');
  assert.equal(s.parts.filter((p) => /^crest-\d$/.test(p.name)).length, 4);
  assert.ok(withFamily('Mammalia').parts.every((p) => !p.name.startsWith('neck-band') && p.name !== 'snout-rim'));
});
