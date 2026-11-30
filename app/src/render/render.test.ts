import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedResult, FeedSlices, HealthState, SeismicValues, SpeciesValues, WeatherValues } from '../types.ts';
import { renderFragments, renderSvg } from './svg.ts';
import { renderSpecimenLabel } from './label.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';

const species: SpeciesValues = {
  scientificName: 'Hippocampus kuda Bleeker, 1852',
  canonicalName: 'Hippocampus kuda',
  usageKey: 2379235,
  matchType: 'EXACT',
  klass: 'Actinopterygii',
  family: 'Syngnathidae',
  phylum: 'Chordata',
  genus: 'Hippocampus',
  resolvedAtUtc: T,
};
const weather: WeatherValues = { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T };
const seismic: SeismicValues = { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T };

const slices = (w: Partial<WeatherValues> = {}, s: Partial<SeismicValues> = {}, sp: Partial<SpeciesValues> = {}): FeedSlices => ({
  weather: { values: { ...weather, ...w }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { ...seismic, ...s }, source: 'live', referenceTimeUtc: T },
  species: { values: { ...species, ...sp }, source: 'live', referenceTimeUtc: T },
});
const model = (sl: FeedSlices = slices()): CreatureModel => generateCreature(sl, tokyo);
const result = (sl: FeedSlices, health: HealthState = 'fresh', fetched: string | null = T): FeedResult => ({
  slices: sl,
  health,
  cityId: 'tokyo',
  model: model(sl),
  manifestFetchedAtUtc: fetched,
});

const HEALTHS: HealthState[] = ['fresh', 'stale', 'emergency'];

test('renderSvg is byte-identical for identical inputs, per health state', () => {
  for (const h of HEALTHS) {
    assert.equal(renderSvg(model(), h), renderSvg(model(), h));
  }
});

test('every body plan, limb type, pattern and head family renders without error', () => {
  const m = model();
  const plans: CreatureModel['bodyPlan'][] = ['smooth', 'puffy', 'blurred', 'droplet', 'crystalline', 'jagged'];
  const limbs: CreatureModel['limbs']['type'][] = ['stubby', 'long', 'sails', 'wings'];
  const patterns: CreatureModel['pattern'][] = ['plain', 'speckles', 'stripes'];
  const families = ['Mammalia', 'Aves', 'Reptilia', 'Amphibia', 'Actinopterygii', 'Cephalopoda', 'Insecta', 'Arachnida', 'Generic', 'Other'];
  const bodies = new Set<string>();
  for (const bodyPlan of plans) bodies.add(renderFragments({ ...m, bodyPlan }, 'fresh').body);
  assert.equal(bodies.size, plans.length);
  for (const type of limbs) {
    for (const pattern of patterns) {
      const svg = renderSvg({ ...m, limbs: { ...m.limbs, type }, pattern }, 'fresh');
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
    }
  }
  const heads = new Set(families.slice(0, 9).map((headFamily) => renderFragments({ ...m, headFamily }, 'fresh').head));
  assert.equal(heads.size, 9);
});

test('fresh renders aura, tremor and breathing; null aura is not drawn', () => {
  const svg = renderSvg(model(), 'fresh');
  assert.ok(svg.includes('data-fragment="aura"'));
  assert.ok(svg.includes('class="tremor"'));
  assert.ok(svg.includes('class="breathe"'));
  const none = model(slices({}, { eventCount: 0, maxMagnitude: null, anyTsunami: false }));
  assert.equal(none.aura, null);
  const noAura = renderSvg(none, 'fresh');
  assert.ok(!noAura.includes('data-fragment="aura"'));
  assert.ok(!noAura.includes('class="tremor"'));
  assert.ok(!noAura.includes('@keyframes tremor'));
  assert.ok(noAura.includes('class="breathe"'));
});

test('stale and emergency: wilt on top of natural posture, no aura, no tremor, no breathing', () => {
  const m = model();
  assert.ok(m.aura !== null);
  const fresh = renderSvg(m, 'fresh');
  for (const h of ['stale', 'emergency'] as const) {
    const w = renderSvg(m, h);
    assert.ok(!w.includes('data-fragment="aura"'));
    assert.ok(!w.includes('class="tremor"'));
    assert.ok(!w.includes('class="breathe"'));
    assert.ok(w.includes('data is stale'));
    assert.notEqual(w, fresh);
    // Wilt keeps the natural posture scale (bulk x posture) and multiplies by 0.9.
    assert.ok(renderFragments(m, h).body !== renderFragments(m, 'fresh').body);
  }
  assert.equal(renderSvg(m, 'stale').replace('data-health="stale"', ''), renderSvg(m, 'emergency').replace('data-health="emergency"', ''));
  assert.ok(!fresh.includes('data is stale'));
  // Hunched natural posture stays distinct from upright under wilt.
  const hunched = renderFragments({ ...m, posture: 'hunched' }, 'stale').body;
  const upright = renderFragments({ ...m, posture: 'upright' }, 'stale').body;
  assert.notEqual(hunched, upright);
});

test('wilt desaturates colours towards gray (factor 0.6)', () => {
  const m: CreatureModel = { ...model(), palettes: { ...model().palettes, body: { primary: '#ff0000', secondary: '#ff0000', accent: '#ff0000' } } };
  const fresh = renderFragments(m, 'fresh').body;
  const wilt = renderFragments(m, 'stale').body;
  assert.ok(fresh.includes('#ff0000'));
  assert.ok(!wilt.includes('#ff0000'));
  // gray = 0.299*255 = 76.2; r = 255 + (76.2-255)*0.6 = 148 (0x94); g,b = 76.2*0.6 = 46 (0x2e)
  assert.ok(wilt.includes('#942e2e'));
});

test('animations honor prefers-reduced-motion and run only when allowed', () => {
  const svg = renderSvg(model(), 'fresh');
  assert.ok(svg.includes('@media (prefers-reduced-motion: reduce){.tremor,.breathe{animation:none}}'));
  assert.ok(svg.includes('@keyframes tremor'));
  assert.ok(svg.includes('@keyframes breathe'));
  assert.ok(svg.includes('class="tremor"') && svg.includes('class="breathe"'));
});

test('tremor amplitude comes from model.aura.tremorAmplitude', () => {
  const m = model();
  const a = { ...(m.aura as NonNullable<CreatureModel['aura']>), tremorAmplitude: 2 };
  assert.ok(renderSvg({ ...m, aura: a }, 'fresh').includes('translate(2px,-1px)'));
  const zero = renderSvg({ ...m, aura: { ...a, tremorAmplitude: 0 } }, 'fresh');
  assert.ok(!zero.includes('class="tremor"'));
});

test('fragment independence (3.5): seismic change leaves body and head identical', () => {
  const a = renderFragments(model(slices()), 'fresh');
  const b = renderFragments(model(slices({}, { eventCount: 40, maxMagnitude: 7.4, anyTsunami: false })), 'fresh');
  assert.equal(a.body, b.body);
  assert.equal(a.head, b.head);
  assert.notEqual(a.aura, b.aura);
});

test('fragment independence (3.5): species change leaves body and aura identical', () => {
  const a = renderFragments(model(slices()), 'fresh');
  const b = renderFragments(
    model(slices({}, {}, { canonicalName: 'Bubo bubo', scientificName: 'Bubo bubo (Linnaeus, 1758)', klass: 'Aves', genus: 'Bubo', usageKey: 2497553 })),
    'fresh',
  );
  assert.equal(a.body, b.body);
  assert.equal(a.aura, b.aura);
  assert.notEqual(a.head, b.head);
});

test('fragment independence (3.5): weather change leaves head and aura identical', () => {
  const a = renderFragments(model(slices()), 'fresh');
  const b = renderFragments(model(slices({ temperatureC: -5, weatherCode: 95, windSpeedKmh: 70, precipitationMm: 12, windDirectionDeg: 270 })), 'fresh');
  assert.equal(a.head, b.head);
  assert.equal(a.aura, b.aura);
  assert.notEqual(a.body, b.body);
});

test('fragment independence holds in wilted state too', () => {
  const a = renderFragments(model(slices()), 'stale');
  const b = renderFragments(model(slices({ temperatureC: -5, weatherCode: 95 }, { eventCount: 0, maxMagnitude: null, anyTsunami: false })), 'stale');
  assert.equal(a.head, b.head);
});

test('hostile species strings are escaped in SVG', () => {
  const evil = '<script>"&</script>';
  const svg = renderSvg({ ...model(), displayName: evil, headFamily: evil }, 'fresh');
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('&lt;script&gt;&quot;&amp;&lt;/script&gt;'));
});

// --- Label ---

const TAGS = new Set(['div', 'h2', 'p', 'ul', 'li', 'span', 'em']);
const tagNames = (html: string): string[] => [...html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)/g)].map((m) => (m[1] as string).toLowerCase());

test('label: hostile species strings display literally and create no elements', () => {
  const hostile = '<img src=x onerror=alert(1)> & "q" <b>';
  const sl = slices({}, {}, { scientificName: hostile, canonicalName: hostile, genus: hostile, family: hostile });
  const r = result(sl);
  r.model = { ...r.model, displayName: `${hostile} Tokyo` };
  const html = renderSpecimenLabel(r);
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>'));
  assert.ok(!html.includes('onerror=alert(1)>'));
  const escaped = '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot; &lt;b&gt;';
  assert.ok(html.includes(`${escaped} Tokyo`));
  assert.ok(html.includes(`<em>${escaped}</em>`));
  // Only the label's own known elements exist.
  for (const t of tagNames(html)) assert.ok(TAGS.has(t), `unexpected element ${t}`);
  // Unescaping the text yields the literal hostile string.
  const unescaped = escaped.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  assert.equal(unescaped, hostile);
});

test('label: live slices show reference-time kinds and source live', () => {
  const html = renderSpecimenLabel(result(slices()));
  assert.ok(html.includes('model valid time'));
  assert.ok(html.includes('feed generated'));
  assert.ok(html.includes('time since resolution'));
  assert.ok(!html.includes('observation time'));
  assert.equal((html.match(/source: live/g) ?? []).length, 3);
  assert.ok(html.includes('Open-Meteo') && html.includes('USGS') && html.includes('GBIF'));
  assert.ok(html.includes('Hippocampus kuda Bleeker, 1852'));
  assert.ok(html.includes(model().specimenId));
});

test('label: snapshot slices show recording date; null date states unavailable', () => {
  const sl = slices();
  sl.weather.source = 'snapshot';
  const withDate = renderSpecimenLabel(result(sl, 'stale', '2025-02-03T04:05:06Z'));
  assert.ok(withDate.includes('recorded 2025-02-03T04:05:06Z'));
  const noDate = renderSpecimenLabel(result(sl, 'stale', null));
  assert.ok(noDate.includes('recording date unavailable'));
  assert.ok(!noDate.includes('2025-02-03'));
  assert.ok(!noDate.includes('recorded '));
});

for (const feed of ['weather', 'seismic', 'species'] as const) {
  test(`label: emergency ${feed} slice shows placeholder wording and no reference-time kind`, () => {
    const sl = slices();
    sl[feed].source = 'emergency';
    sl[feed].referenceTimeUtc = '2030-05-05T05:05:05Z';
    const html = renderSpecimenLabel(result(sl, 'emergency'));
    assert.ok(html.includes('source: emergency (built-in placeholder data)'));
    assert.ok(!html.includes('2030-05-05'));
    const kind = { weather: 'model valid time', seismic: 'feed generated', species: 'time since resolution' }[feed];
    assert.ok(!html.includes(kind));
    // The other two feeds keep their kinds.
    for (const k of ['model valid time', 'feed generated', 'time since resolution']) if (k !== kind) assert.ok(html.includes(k));
    assert.ok(!html.includes('source: live (') && !html.includes('recorded'));
  });
}
