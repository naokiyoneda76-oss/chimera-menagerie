import test from 'node:test';
import assert from 'node:assert/strict';
import { displayFromSnapshot } from '../care/feed.ts';
import { reevaluate } from '../care/state.ts';
import { CITIES } from '../data/cities.ts';
import type { FeedResult, FeedSlice, SnapshotBundle } from '../types.ts';
import weatherJson from '../data/snapshots-test/weather.json' with { type: 'json' };
import seismicJson from '../data/snapshots-test/seismic.json' with { type: 'json' };
import speciesJson from '../data/snapshots-test/species.json' with { type: 'json' };
import manifestJson from '../data/snapshots-test/manifest.json' with { type: 'json' };
import { classify, computeDataAge, firstScreenCopy, recordingDate } from './copy.ts';

const bundle = (): SnapshotBundle =>
  structuredClone({ weather: weatherJson, seismic: seismicJson, species: speciesJson, manifest: manifestJson }) as unknown as SnapshotBundle;
const tokyo = CITIES.find((c) => c.id === 'tokyo')!;
const NOW = '2026-12-01T00:00:00Z';
const min = (m: number): string => new Date(Date.parse(NOW) + m * 60000).toISOString();

const birth = (b = bundle()): FeedResult => displayFromSnapshot(tokyo, b, NOW);

// All-live result whose reference times are the given minute offsets from NOW.
function live(offsets: [number, number, number], health: FeedResult['health'] = 'fresh'): FeedResult {
  const base = birth();
  const s = base.slices;
  return {
    ...base,
    health,
    slices: {
      weather: { ...s.weather, source: 'live', referenceTimeUtc: min(offsets[0]) } as FeedSlice<typeof s.weather.values>,
      seismic: { ...s.seismic, source: 'live', referenceTimeUtc: min(offsets[1]) } as FeedSlice<typeof s.seismic.values>,
      species: { ...s.species, source: 'live', referenceTimeUtc: min(offsets[2]) } as FeedSlice<typeof s.species.values>,
    },
  };
}

test('birth from snapshot states the recording date and the conditional revival', () => {
  const c = firstScreenCopy(birth(), NOW, 'birth');
  assert.equal(c.kind, 'birth-snapshot');
  assert.match(c.born!, /Born from recorded data \(snapshot from 2026-11-28 UTC\)/);
  assert.match(c.status, /recorded, not live/);
  assert.match(c.revive, /all three feeds return live data/);
  assert.match(c.revive, /within 30 minutes/);
  assert.equal(c.cases.length, 4);
  assert.ok(c.cases.every((x) => !x.active));
});

test('recording date unavailable claims no date', () => {
  const b = bundle();
  (b.manifest as { fetchedAtUtc: string }).fetchedAtUtc = 'not a date';
  const r = birth(b);
  const c = firstScreenCopy(r, NOW, 'birth');
  assert.equal(c.kind, 'birth-snapshot-no-date');
  assert.match(c.born!, /recording date is unavailable/);
  assert.doesNotMatch(c.born!, /\d{4}-\d{2}-\d{2}/);
  assert.equal(recordingDate(null), null);
  assert.equal(recordingDate('garbage'), null);
});

test('all-emergency birth does not claim a recording', () => {
  const r = birth({} as unknown as SnapshotBundle);
  const c = firstScreenCopy(r, NOW, 'birth');
  assert.equal(c.kind, 'birth-all-emergency');
  assert.match(c.born!, /built-in placeholder data/);
  assert.doesNotMatch(c.born!, /recorded data|snapshot from/);
  assert.match(c.revive, /all three feeds return live data/);
});

test('partial emergency birth names the placeholder part and the date', () => {
  const b = bundle();
  (b.seismic as unknown) = { ...b.seismic, eventCount: 'bad' };
  const r = birth(b);
  assert.ok(r.slices.seismic.source === 'emergency' && r.slices.weather.source === 'snapshot');
  const c = firstScreenCopy(r, NOW, 'birth');
  assert.equal(c.kind, 'birth-partial-emergency');
  assert.match(c.born!, /2026-11-28/);
  assert.match(c.born!, /except for earthquakes, which is built-in placeholder data/);
});

test('revived after an all-live feed within 30 minutes', () => {
  const c = firstScreenCopy(live([-1, -2, -3]), NOW, 'fed');
  assert.equal(c.kind, 'revived');
  assert.equal(c.born, null);
});

test('case (a): old live data says the data is old, no fallback', () => {
  const r = live([-45, -1, -1], 'stale');
  const c = firstScreenCopy(r, NOW, 'fed');
  assert.equal(c.kind, 'old-live-data');
  assert.match(c.status, /live data is old/);
  assert.doesNotMatch(c.status, /fell back|clock/);
  assert.deepEqual(c.cases.filter((x) => x.active).map((x) => x.id), ['a']);
});

test('case (b): failed feed reflects the fallback', () => {
  const r = birth();
  const mixed: FeedResult = { ...r, slices: { ...r.slices, weather: { ...r.slices.weather, source: 'live', referenceTimeUtc: NOW } as FeedSlice<typeof r.slices.weather.values> } };
  const c = firstScreenCopy(mixed, NOW, 'fed');
  assert.equal(c.kind, 'failed-feed-fallback');
  assert.match(c.status, /earthquakes, species fell back to its recorded snapshot/);
  assert.match(c.status, /Live: weather/);
  assert.doesNotMatch(c.status, /data is old|clock/);
  // All feeds failed after a Feed is also (b), not birth copy.
  assert.equal(classify(birth(), NOW, 'fed'), 'failed-feed-fallback');
});

test('case (c): future reference time reads as clock inconsistency, not old or fallback', () => {
  const r = reevaluate(live([0, 0, 0]), min(-30)); // clock corrected back 30 min
  assert.equal(r.health, 'stale');
  const c = firstScreenCopy(r, min(-30), 'fed');
  assert.equal(c.kind, 'clock-inconsistency');
  assert.match(c.status, /device clock appears to have changed/);
  assert.match(c.status, /no invalid future times/);
  assert.doesNotMatch(c.status, /is old|fell back/);
});

test('case (d): guard-held stale when candidate health is fresh again', () => {
  const stale = reevaluate(live([0, 0, 0]), min(-30));
  const c = firstScreenCopy(stale, NOW, 'fed'); // clock returned to normal, guard still holds
  assert.equal(c.kind, 'guard-held');
  assert.match(c.status, /until the next successful Feed/);
  assert.doesNotMatch(c.status, /is old|fell back/);
  assert.deepEqual(c.cases.filter((x) => x.active).map((x) => x.id), ['d']);
});

test('data age uses the oldest real reference time and the supplied instant', () => {
  assert.equal(computeDataAge(live([-10, -3, -25]), NOW).text, 'Data as of 25 min ago');
  assert.equal(computeDataAge(live([-10, -3, -25]), min(5)).text, 'Data as of 30 min ago');
});

test('data age is never negative (future time clamped to 0)', () => {
  assert.equal(computeDataAge(live([3, 2, 1]), NOW).text, 'Data as of 0 min ago');
});

test('data age excludes emergency slices; all-emergency is unavailable', () => {
  const b = bundle();
  (b.seismic as unknown) = { ...b.seismic, eventCount: 'bad' };
  const partial = birth(b);
  const age = computeDataAge(partial, NOW);
  assert.ok(age.available);
  const real = [partial.slices.weather, partial.slices.species].map((s) => Date.parse(s.referenceTimeUtc));
  assert.equal(age.minutes, Math.floor((Date.parse(NOW) - Math.min(...real)) / 60000));
  const none = computeDataAge(birth({} as unknown as SnapshotBundle), NOW);
  assert.equal(none.available, false);
  assert.equal(none.text, 'Data age unavailable');
});
