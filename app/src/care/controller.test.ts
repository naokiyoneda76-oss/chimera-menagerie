import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import { renderSvg } from '../render/svg.ts';
import type { CityPreset, FeedResult, FeedSlices, SnapshotBundle } from '../types.ts';
import { CareLoopController, type UpdateInfo } from './controller.ts';
import { loadSnapshot } from './snapshot.ts';
import weatherJson from '../data/snapshots-test/weather.json' with { type: 'json' };
import seismicJson from '../data/snapshots-test/seismic.json' with { type: 'json' };
import speciesJson from '../data/snapshots-test/species.json' with { type: 'json' };
import manifestJson from '../data/snapshots-test/manifest.json' with { type: 'json' };

const bundle = (): SnapshotBundle =>
  structuredClone({ weather: weatherJson, seismic: seismicJson, species: speciesJson, manifest: manifestJson }) as unknown as SnapshotBundle;
const tokyo: CityPreset = CITIES.find((c) => c.id === 'tokyo')!;
const reykjavik: CityPreset = CITIES.find((c) => c.id === 'reykjavik')!;

const T0 = Date.parse('2026-11-30T12:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();
const MIN = 60000;

// Controllable clock (offset provider).
function makeClock(start = T0) {
  let t = start;
  return { now: () => iso(t), set: (ms: number) => void (t = ms), advanceMin: (m: number) => void (t += m * MIN) };
}

// A live (all-fresh at `refMs`) result for a city, built from the fixture values.
function liveResult(city: CityPreset, refMs: number, nowMs = refMs): { result: FeedResult; evaluatedAt: string } {
  const snap = loadSnapshot(city, bundle(), iso(nowMs)).slices;
  const ref = iso(refMs);
  const slices: FeedSlices = {
    weather: { values: { ...snap.weather.values, observedAtUtc: ref }, source: 'live', referenceTimeUtc: ref },
    seismic: { values: { ...snap.seismic.values, generatedAtUtc: ref }, source: 'live', referenceTimeUtc: ref },
    species: { values: { ...(snap.species.values as object), resolvedAtUtc: ref } as never, source: 'live', referenceTimeUtc: ref },
  };
  return {
    result: { slices, health: 'fresh', cityId: city.id, model: generateCreature(slices, city), manifestFetchedAtUtc: manifestJson.fetchedAtUtc },
    evaluatedAt: iso(nowMs),
  };
}

interface Deferred<T> { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}

type Event = { result: FeedResult; info: UpdateInfo };
function setup(executeFeedImpl: (city: CityPreset, b: SnapshotBundle, now: () => string) => Promise<FeedResult>, clock = makeClock()) {
  const events: Event[] = [];
  const c = new CareLoopController({
    bundle: bundle(),
    nowUtc: clock.now,
    onUpdate: (result, info) => events.push({ result, info }),
    executeFeed: executeFeedImpl,
  });
  return { c, clock, events };
}

// A Feed stub that samples the provider (like executeFeed) after a gate opens
// and returns an all-live result referencing `refMs`.
function gatedFeed(city: CityPreset, refMs: () => number) {
  const gate = deferred<void>();
  const fn = async (_c: CityPreset, _b: SnapshotBundle, now: () => string): Promise<FeedResult> => {
    await gate.promise;
    now(); // the single post-settle sample
    return liveResult(city, refMs()).result;
  };
  return { fn, open: () => gate.resolve() };
}

test('selectCity shows the snapshot creature (wilted, stale) and reports evaluatedAtUtc', () => {
  const { c, events, clock } = setup(async () => { throw new Error('unused'); });
  c.selectCity(tokyo);
  assert.equal(events.length, 1);
  assert.equal(events[0]!.result.health, 'stale');
  assert.equal(events[0]!.info.evaluatedAtUtc, clock.now());
  assert.equal(events[0]!.info.loading, false);
  assert.equal(events[0]!.info.errorNote, null);
  c.dispose();
});

test('loading flag: shown while Feed in progress with previous creature retained; cleared on apply', async () => {
  const g = gatedFeed(tokyo, () => T0);
  const { c, events } = setup(g.fn);
  c.selectCity(tokyo);
  const before = c.result;
  const p = c.feed();
  assert.equal(c.isLoading, true);
  assert.equal(events.at(-1)!.info.loading, true);
  assert.equal(events.at(-1)!.result, before); // previous creature stays visible
  g.open();
  await p;
  assert.equal(c.isLoading, false);
  assert.equal(events.at(-1)!.info.loading, false);
  assert.equal(events.at(-1)!.result.health, 'fresh');
  c.dispose();
});

test('feed uses the instant sampled by executeFeed as evaluatedAtUtc', async () => {
  const clock = makeClock();
  const { c, events } = setup(async (_c, _b, now) => {
    clock.advanceMin(3);
    now();
    return liveResult(tokyo, T0).result;
  }, clock);
  c.selectCity(tokyo);
  await c.feed();
  assert.equal(events.at(-1)!.info.evaluatedAtUtc, iso(T0 + 3 * MIN));
  assert.equal(c.lastEvaluatedAtUtc, iso(T0 + 3 * MIN));
  c.dispose();
});

test('5.13a Feed superseded by a second Feed is discarded entirely (normal and abnormal endings)', async () => {
  const gates = [deferred<FeedResult>(), deferred<FeedResult>()];
  let i = 0;
  const { c, events } = setup(() => gates[i++]!.promise);
  c.selectCity(tokyo);
  const p1 = c.feed();
  const p2 = c.feed();
  const countBefore = events.length;
  const startsBefore = c.scheduleStarts;
  const evalBefore = c.lastEvaluatedAtUtc;
  gates[0]!.resolve(liveResult(tokyo, T0).result); // stale Feed #1 settles normally
  await p1;
  assert.equal(events.length, countBefore);
  assert.equal(c.isLoading, true); // loading flag untouched
  assert.equal(c.result!.health, 'stale');
  assert.equal(c.scheduleStarts, startsBefore);
  assert.equal(c.scheduleActive, false);
  assert.equal(c.lastEvaluatedAtUtc, evalBefore);
  gates[1]!.resolve(liveResult(tokyo, T0).result);
  await p2;
  assert.equal(c.result!.health, 'fresh');

  // abnormal ending of a superseded Feed
  const g2 = [deferred<FeedResult>(), deferred<FeedResult>()];
  let j = 0;
  const s2 = setup(() => g2[j++]!.promise);
  s2.c.selectCity(tokyo);
  const q1 = s2.c.feed();
  const q2 = s2.c.feed();
  const n = s2.events.length;
  g2[0]!.reject(new Error('boom'));
  await q1;
  assert.equal(s2.events.length, n);
  assert.equal(s2.c.isLoading, true);
  assert.equal(s2.c.scheduleActive, false);
  g2[1]!.resolve(liveResult(tokyo, T0).result);
  await q2;
  c.dispose();
  s2.c.dispose();
});

test('5.13b Feed superseded by a CITY CHANGE is discarded; screen keeps the new city snapshot; timer belongs to the city change', async () => {
  for (const ending of ['normal', 'abnormal'] as const) {
    const d = deferred<FeedResult>();
    const { c, events } = setup(() => d.promise);
    c.selectCity(tokyo);
    const p = c.feed();
    c.selectCity(reykjavik); // supersedes
    const shown = c.result!;
    const count = events.length;
    const owner = c.scheduleOwnerSequence;
    const starts = c.scheduleStarts;
    const evalAt = c.lastEvaluatedAtUtc;
    assert.equal(c.isLoading, false); // city change clears the indicator
    if (ending === 'normal') d.resolve(liveResult(tokyo, T0).result);
    else d.reject(new Error('late failure'));
    await p;
    assert.equal(events.length, count);
    assert.equal(c.result, shown);
    assert.equal(c.result!.cityId, 'reykjavik');
    assert.equal(c.result!.health, 'stale');
    assert.equal(c.isLoading, false);
    assert.equal(c.lastEvaluatedAtUtc, evalAt);
    assert.equal(c.scheduleOwnerSequence, owner);
    assert.equal(c.scheduleStarts, starts);
    assert.equal(c.scheduleActive, true);
    c.dispose();
  }
});

test('5.14 re-evaluation crossing 30 minutes with no network: fresh -> stale, aura removed, idle stops, desaturation applies', () => {
  const clock = makeClock();
  const { c, events } = setup(async () => { throw new Error('no network'); }, clock);
  c.selectCity(tokyo);
  // install a fresh all-live display whose oldest reference time is 29 minutes old
  const fresh = liveResult(tokyo, T0 - 29 * MIN, T0).result;
  (c as unknown as { displayed: FeedResult }).displayed = fresh;
  const freshSvg = renderSvg(fresh.model, 'fresh');
  assert.ok(freshSvg.includes('data-fragment="aura"') && /<g data-fragment="aura"><circle/.test(freshSvg));
  clock.advanceMin(2); // now 31 minutes old
  c.reevaluateNow();
  const out = events.at(-1)!.result;
  assert.equal(out.health, 'stale');
  assert.equal(out.model, fresh.model); // same model, not regenerated
  const staleSvg = renderSvg(out.model, out.health);
  assert.ok(!/<g data-fragment="aura"><circle/.test(staleSvg), 'aura removed');
  assert.ok(!staleSvg.includes('class="tremor"'), 'idle animation stopped');
  assert.ok(staleSvg.includes('data is stale'));
  assert.notEqual(staleSvg, freshSvg);
  assert.equal(events.at(-1)!.info.evaluatedAtUtc, clock.now());
  c.dispose();
});

test('5.15 boundary crossing during a Feed: displayed state does not change; new slices evaluated at completion', async () => {
  const clock = makeClock();
  const g = gatedFeed(tokyo, () => Date.parse(clock.now()) - 1 * MIN);
  const { c, events } = setup(g.fn, clock);
  c.selectCity(tokyo);
  const fresh = liveResult(tokyo, T0 - 29 * MIN, T0).result;
  (c as unknown as { displayed: FeedResult }).displayed = fresh;
  const p = c.feed();
  const n = events.length;
  clock.advanceMin(2); // reference time crosses 30 minutes mid-fetch
  c.reevaluateNow(); // suspended
  c.handleVisibilityChange(); // suspended
  assert.equal(events.length, n);
  assert.equal(c.result, fresh);
  assert.equal(c.result!.health, 'fresh');
  g.open();
  await p;
  assert.equal(events.at(-1)!.result.health, 'fresh'); // evaluated from the new slices at completion time
  assert.equal(events.at(-1)!.info.evaluatedAtUtc, clock.now());
  assert.notEqual(events.at(-1)!.result, fresh);
  c.dispose();
});

test('5.11 visibility re-evaluation goes through the controller, no network, suspended during a Feed', async () => {
  const listeners = new Map<string, () => void>();
  const fakeDoc = {
    visibilityState: 'visible',
    addEventListener: (t: string, h: () => void) => void listeners.set(t, h),
    removeEventListener: (t: string) => void listeners.delete(t),
  };
  (globalThis as { document?: unknown }).document = fakeDoc;
  try {
    const clock = makeClock();
    const g = gatedFeed(tokyo, () => T0);
    const { c, events } = setup(g.fn, clock);
    assert.ok(listeners.has('visibilitychange'));
    c.selectCity(tokyo);
    (c as unknown as { displayed: FeedResult }).displayed = liveResult(tokyo, T0 - 29 * MIN, T0).result;

    fakeDoc.visibilityState = 'hidden';
    clock.advanceMin(2);
    listeners.get('visibilitychange')!();
    assert.equal(c.result!.health, 'fresh'); // hidden: nothing happens
    fakeDoc.visibilityState = 'visible';
    const n = events.length;
    listeners.get('visibilitychange')!();
    assert.equal(events.length, n + 1);
    assert.equal(c.result!.health, 'stale');

    // during a Feed: no re-evaluation
    (c as unknown as { displayed: FeedResult }).displayed = liveResult(tokyo, T0 - 29 * MIN, T0).result;
    const p = c.feed();
    const m = events.length;
    listeners.get('visibilitychange')!();
    assert.equal(events.length, m);
    assert.equal(c.result!.health, 'fresh');
    g.open();
    await p;
    c.dispose();
    assert.equal(listeners.has('visibilitychange'), false);
  } finally {
    delete (globalThis as { document?: unknown }).document;
  }
});

test('reevaluateNow is a no-op while a Feed is in progress', async () => {
  const g = gatedFeed(tokyo, () => T0);
  const { c, events, clock } = setup(g.fn);
  c.selectCity(tokyo);
  const p = c.feed();
  const n = events.length;
  clock.advanceMin(45);
  c.reevaluateNow();
  assert.equal(events.length, n);
  g.open();
  await p;
  c.dispose();
});

test('5.17 clock restore: after going stale via an advanced clock, restoring the clock keeps it stale; only a Feed makes it fresh', async () => {
  const clock = makeClock();
  let ref = T0;
  const { c, events } = setup(async (_c, _b, now) => { now(); return liveResult(tokyo, ref).result; }, clock);
  c.selectCity(tokyo);
  await c.feed();
  assert.equal(c.result!.health, 'fresh');
  clock.advanceMin(40); // offset clock
  c.reevaluateNow();
  assert.equal(c.result!.health, 'stale');
  clock.set(T0); // restore real time
  c.reevaluateNow();
  assert.equal(c.result!.health, 'stale');
  assert.equal(events.at(-1)!.result.health, 'stale');
  ref = T0;
  await c.feed();
  assert.equal(c.result!.health, 'fresh');
  c.dispose();
});

test('5.17b controller rollback: fresh at 12:00, clock corrected to 11:50 -> stale, slices unchanged', async () => {
  const clock = makeClock();
  const { c } = setup(async (_c, _b, now) => { now(); return liveResult(tokyo, T0).result; }, clock);
  c.selectCity(tokyo);
  await c.feed();
  const slices = c.result!.slices;
  clock.set(T0 - 10 * MIN);
  c.reevaluateNow();
  assert.equal(c.result!.health, 'stale');
  assert.equal(c.result!.slices, slices);
  c.dispose();
});

test('abnormal latest Feed end: previous slices kept, re-evaluated at settle instant (fresh at 29 min, abort at 31 min -> stale) with errorNote', async () => {
  const clock = makeClock();
  const { c, events } = setup(async () => { clock.advanceMin(2); throw new Error('aborted'); }, clock);
  c.selectCity(tokyo);
  const fresh = liveResult(tokyo, T0 - 29 * MIN, T0).result;
  (c as unknown as { displayed: FeedResult }).displayed = fresh;
  await c.feed();
  const last = events.at(-1)!;
  assert.equal(last.result.health, 'stale');
  assert.equal(last.result.slices, fresh.slices);
  assert.equal(last.result.model, fresh.model);
  assert.equal(typeof last.info.errorNote, 'string');
  assert.equal(last.info.loading, false);
  assert.equal(last.info.evaluatedAtUtc, iso(T0 + 2 * MIN));
  assert.equal(c.isLoading, false);
  assert.equal(c.scheduleActive, true); // schedule resumed
  c.dispose();
});

test('production executeFeed default path is wired (controller without stub falls back to snapshot-only when fetch fails)', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{}', { status: 500 })) as typeof fetch;
  try {
    const c = new CareLoopController({ bundle: bundle(), nowUtc: makeClock().now });
    c.selectCity(tokyo);
    await c.feed();
    assert.equal(c.result!.health, 'stale');
    for (const k of ['weather', 'seismic', 'species'] as const) assert.equal(c.result!.slices[k].source, 'snapshot');
    c.dispose();
  } finally {
    globalThis.fetch = realFetch;
  }
});
