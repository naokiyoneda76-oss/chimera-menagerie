import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices } from '../types.ts';
import { chooseRenderer, detectWebGL, mountCreature, type MountDeps } from './creature-view.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices: FeedSlices = {
  weather: {
    values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T },
    source: 'live', referenceTimeUtc: T,
  },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: {
      scientificName: 'Hippocampus kuda Bleeker, 1852', canonicalName: 'Hippocampus kuda', usageKey: 2379235, matchType: 'EXACT',
      klass: 'Actinopterygii', family: 'Syngnathidae', phylum: 'Chordata', genus: 'Hippocampus', resolvedAtUtc: T,
    },
    source: 'live', referenceTimeUtc: T,
  },
};
const model: CreatureModel = generateCreature(slices, tokyo);

const fakeStage = (): HTMLElement => ({ innerHTML: '' }) as unknown as HTMLElement;

test('chooseRenderer picks three only when WebGL is available', () => {
  assert.equal(chooseRenderer(false), 'svg');
  assert.equal(chooseRenderer(true), 'three');
});

test('detectWebGL handles null, throwing and valid contexts', () => {
  const docWith = (getContext: (id: string) => unknown) => ({ createElement: () => ({ getContext }) }) as unknown as Pick<Document, 'createElement'>;
  assert.equal(detectWebGL(docWith(() => null)), false);
  assert.equal(detectWebGL(docWith(() => { throw new Error('no gl'); })), false);
  assert.equal(detectWebGL({ createElement: () => { throw new Error('no dom'); } } as unknown as Pick<Document, 'createElement'>), false);
  assert.equal(detectWebGL(docWith((id) => (id === 'webgl' ? {} : null))), true);
  assert.equal(detectWebGL(docWith(() => ({}))), true);
});

test('mountCreature falls back to SVG without WebGL', async () => {
  const stage = fakeStage();
  let loaded = false;
  const deps: MountDeps = { webgl: false, loadThree: async () => { loaded = true; throw new Error('unused'); } };
  assert.equal(await mountCreature(stage, model, 'fresh', deps), 'svg');
  assert.equal(loaded, false);
  assert.match(stage.innerHTML, /<svg/);
  assert.match(stage.innerHTML, /role="img"/);
  assert.ok(stage.innerHTML.includes(`aria-label="${model.displayName}"`));
});

test('mountCreature falls back to SVG when the loader or constructor throws', async () => {
  const a = fakeStage();
  assert.equal(await mountCreature(a, model, 'stale', { webgl: true, loadThree: async () => { throw new Error('chunk'); } }), 'svg');
  assert.match(a.innerHTML, /<svg/);
  const b = fakeStage();
  const deps: MountDeps = { webgl: true, loadThree: async () => ({ mountThreeCreature: () => { throw new Error('ctx lost'); } }) };
  assert.equal(await mountCreature(b, model, 'fresh', deps), 'svg');
  assert.match(b.innerHTML, /<svg/);
});

test('mountCreature uses the 3D mount without writing SVG and disposes it on the next mount', async () => {
  const stage = fakeStage();
  let disposed = 0;
  const deps: MountDeps = { webgl: true, loadThree: async () => ({ mountThreeCreature: () => ({ dispose: () => { disposed++; } }) }) };
  assert.equal(await mountCreature(stage, model, 'fresh', deps), 'three');
  assert.equal(stage.innerHTML, '');
  assert.equal(disposed, 0);
  await mountCreature(stage, model, 'fresh', deps);
  assert.equal(disposed, 1);
});

test('a stale in-flight mount is disposed and never overwrites a newer one', async () => {
  const stage = fakeStage();
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const log: string[] = [];
  const slow: MountDeps = {
    webgl: true,
    loadThree: async () => { await gate; return { mountThreeCreature: () => { log.push('slow-mounted'); return { dispose: () => log.push('slow-disposed') }; } }; },
  };
  const first = mountCreature(stage, model, 'fresh', slow);
  const second = await mountCreature(stage, model, 'stale', { webgl: false, loadThree: async () => { throw new Error('x'); } });
  assert.equal(second, 'svg');
  release();
  await first;
  assert.deepEqual(log, []);
  assert.match(stage.innerHTML, /<svg/);
});
