import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FeedResult, FeedSlices } from '../types.ts';
import { evaluateHealth, OperationSequence, reevaluate } from './state.ts';

const NOW = '2026-11-30T12:00:00.000Z';
const minAgo = (m: number, from = NOW): string => new Date(Date.parse(from) - m * 60000).toISOString();

function slices(
  sources: ['live' | 'snapshot' | 'emergency', 'live' | 'snapshot' | 'emergency', 'live' | 'snapshot' | 'emergency'],
  ages: [number, number, number] = [1, 1, 1],
): FeedSlices {
  return {
    weather: { values: {} as never, source: sources[0], referenceTimeUtc: minAgo(ages[0]) },
    seismic: { values: {} as never, source: sources[1], referenceTimeUtc: minAgo(ages[1]) },
    species: { values: {} as never, source: sources[2], referenceTimeUtc: minAgo(ages[2]) },
  };
}
const live = (ages?: [number, number, number]): FeedSlices => slices(['live', 'live', 'live'], ages);
const resultOf = (s: FeedSlices, health: FeedResult['health']): FeedResult => ({
  slices: s,
  health,
  cityId: 'tokyo',
  model: { marker: 'same-model' } as never,
  manifestFetchedAtUtc: null,
});

test('5.2 all live within 30 minutes -> fresh', () => {
  assert.equal(evaluateHealth(live([1, 10, 29]), NOW), 'fresh');
});
test('5.3 all live, one exactly 30 minutes old -> fresh', () => {
  assert.equal(evaluateHealth(live([1, 30, 5]), NOW), 'fresh');
});
test('5.4 all live, one 31 minutes old -> stale', () => {
  assert.equal(evaluateHealth(live([1, 31, 5]), NOW), 'stale');
});
test('5.5 any snapshot (no emergency) -> stale regardless of reference times', () => {
  assert.equal(evaluateHealth(slices(['live', 'snapshot', 'live'], [0, 0, 0]), NOW), 'stale');
  assert.equal(evaluateHealth(slices(['snapshot', 'snapshot', 'snapshot'], [999, 999, 999]), NOW), 'stale');
});
test('5.6 any emergency -> emergency regardless of others', () => {
  assert.equal(evaluateHealth(slices(['live', 'live', 'emergency'], [0, 0, 0]), NOW), 'emergency');
  assert.equal(evaluateHealth(slices(['snapshot', 'emergency', 'live'], [99, 0, 0]), NOW), 'emergency');
  assert.equal(evaluateHealth(slices(['emergency', 'emergency', 'emergency']), NOW), 'emergency');
});

test('future reference times: up to 5 minutes is fresh (clamped), beyond is at best stale', () => {
  assert.equal(evaluateHealth(live([-5, 1, 1]), NOW), 'fresh');
  assert.equal(evaluateHealth(live([-5.02, 1, 1]), NOW), 'stale');
});

test('monotonic guard: never improves, only worsens; same model; unchanged returns same object', () => {
  const freshAt29 = resultOf(live([29, 1, 1]), 'fresh');
  const worse = reevaluate(freshAt29, minAgo(-2));
  assert.equal(worse.health, 'stale');
  assert.equal(worse.model, freshAt29.model);
  assert.equal(worse.slices, freshAt29.slices);
  // stale display with all-live fresh slices never improves
  const stale = resultOf(live([1, 1, 1]), 'stale');
  assert.equal(reevaluate(stale, NOW), stale);
  assert.equal(reevaluate(stale, NOW).health, 'stale');
  // emergency stays emergency even when the slices would evaluate better
  const emergency = resultOf(live([1, 1, 1]), 'emergency');
  assert.equal(reevaluate(emergency, NOW).health, 'emergency');
  // stale -> emergency is allowed (worsening)
  const staleWithEmergency = resultOf(slices(['live', 'emergency', 'live']), 'stale');
  assert.equal(reevaluate(staleWithEmergency, NOW).health, 'emergency');
  // unchanged health returns the same object
  const fresh = resultOf(live(), 'fresh');
  assert.equal(reevaluate(fresh, NOW), fresh);
});

test('5.17 rollback re-evaluation: fresh at 12:00, clock back to 11:50 -> stale, slices unchanged, no revival', () => {
  const t1200 = '2026-11-30T12:00:00.000Z';
  const s: FeedSlices = {
    weather: { values: {} as never, source: 'live', referenceTimeUtc: t1200 },
    seismic: { values: {} as never, source: 'live', referenceTimeUtc: t1200 },
    species: { values: {} as never, source: 'live', referenceTimeUtc: t1200 },
  };
  const r = resultOf(s, 'fresh');
  const back = reevaluate(r, '2026-11-30T11:50:00.000Z');
  assert.equal(back.health, 'stale');
  assert.equal(back.slices, r.slices);
  assert.equal(back.slices.weather.referenceTimeUtc, t1200);
  assert.equal(back.model, r.model);
  // restoring the clock does not revive it
  assert.equal(reevaluate(back, '2026-11-30T12:01:00.000Z').health, 'stale');
});

test('5.7 operation sequence is monotonic and only the latest is current', () => {
  const seq = new OperationSequence();
  const a = seq.next();
  const b = seq.next();
  assert.ok(b > a);
  assert.equal(seq.isLatest(a), false);
  assert.equal(seq.isLatest(b), true);
});
