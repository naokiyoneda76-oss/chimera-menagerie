import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { createFixture } from './fixture.ts';

const minuteOf = (iso: string): string => iso.slice(0, 16);

const covered = CITIES.filter((c) => createFixture().bundle.weather.cities[c.id] !== undefined);
assert.ok(covered.length > 0);
for (const city of covered) {
  test(`fixture all-live Feed resolves species live with run-time stamp (${city.id})`, async () => {
    const fx = createFixture();
    const before = Date.now();
    const result = await fx.executeFeed(city, fx.bundle, fx.nowUtc);
    const after = Date.now();
    const sp = result.slices.species;
    assert.equal(sp.source, 'live');
    assert.equal(result.slices.weather.source, 'live');
    assert.equal(result.slices.seismic.source, 'live');
    const t = Date.parse(sp.values.resolvedAtUtc as string);
    assert.ok(t >= before && t <= after);
    assert.ok([minuteOf(new Date(before).toISOString()), minuteOf(new Date(after).toISOString())].includes(minuteOf(sp.values.resolvedAtUtc as string)));
    assert.notEqual(sp.values.resolvedAtUtc, fx.bundle.species[0]!.resolvedAtUtc);
  });
}

test('fixture species-fails falls back to snapshot species and restores fetch', async () => {
  const fx = createFixture();
  const realFetch = globalThis.fetch;
  const select = { value: 'species-fails' };
  void select;
  // Switch outcome through the panel-free path: mount is DOM-bound, so drive via a fake DOM.
  const listeners: Array<() => void> = [];
  const els: any[] = [];
  const mk = (): any => {
    const e: any = { children: [], style: {}, setAttribute() {}, appendChild(c: any) { this.children.push(c); return c; }, append() {}, addEventListener(n: string, f: () => void) { if (n === 'change') listeners.push(f); }, insertBefore() {} };
    els.push(e);
    return e;
  };
  (globalThis as any).document = { createElement: () => mk(), querySelector: () => null, body: mk(), head: mk() };
  try {
    fx.mountPanel({ reevaluateNow() {} } as never);
    const sel = els.find((e) => e.id === 'fixture-outcome');
    sel.value = 'species-fails';
    listeners.forEach((f) => f());
    const result = await fx.executeFeed(covered[0]!, fx.bundle, fx.nowUtc);
    assert.notEqual(result.slices.species.source, 'live');
    assert.equal(result.slices.weather.source, 'live');
    assert.equal(globalThis.fetch, realFetch);
  } finally {
    delete (globalThis as any).document;
  }
});
