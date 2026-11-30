// Task 6.7 tests. Everything runs in temporary directories with generated test
// candidates; the production bundle is never touched.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CITIES } from '../app/src/data/cities.ts';
import { SPECIES_SEED_LIST } from '../app/src/data/species-seed-list.ts';
import {
  BUNDLE_FILES,
  SimulatedProcessDeath,
  defaultPaths,
  refreshBundle,
  startupRecovery,
  type FaultHooks,
  type Paths,
  type RunKind,
} from './refresh-snapshot-bundle.ts';

const NOW = '2026-12-01T00:00:00.000Z';
const now = () => NOW;

interface Env {
  paths: Paths;
}

function newEnv(): Env {
  return { paths: defaultPaths(mkdtempSync(join(tmpdir(), 'chimera-refresh-'))) };
}

interface CandidateOptions {
  temperatureC?: number;
  observedAtUtc?: string;
  dropCity?: string;
  dropSpeciesFor?: string;
  precipitationMm?: number;
  skip?: Array<'weather' | 'seismic' | 'species'>;
}

// Writes a generated candidate set into <stagingRoot>/<runId>/.
function stage(env: Env, runId: string, o: CandidateOptions = {}): void {
  const dir = join(env.paths.stagingRoot, runId);
  mkdirSync(dir, { recursive: true });
  const cities: Record<string, unknown> = {};
  for (const c of CITIES) {
    if (c.id === o.dropCity) continue;
    cities[c.id] = {
      temperatureC: o.temperatureC ?? 12,
      humidityPct: 60,
      weatherCode: 3,
      windSpeedKmh: 8,
      windDirectionDeg: 270,
      precipitationMm: o.precipitationMm ?? 0,
      observedAtUtc: o.observedAtUtc ?? '2026-11-30T23:50:00.000Z',
    };
  }
  const species = SPECIES_SEED_LIST.filter((n) => n !== o.dropSpeciesFor).map((n, i) => ({
    scientificName: `${n} L.`,
    canonicalName: n,
    usageKey: 100 + i,
    matchType: 'EXACT',
    klass: n === 'Hippocampus kuda' ? null : 'Mammalia',
    family: 'Fam',
    phylum: 'Chordata',
    genus: n.split(' ')[0],
    resolvedAtUtc: '2026-11-30T23:55:00.000Z',
  }));
  const seismic = { eventCount: 3, maxMagnitude: 5.2, anyTsunami: false, generatedAtUtc: '2026-11-30T23:58:00.000Z' };
  if (!o.skip?.includes('weather')) writeFileSync(join(dir, 'weather.json'), JSON.stringify({ cities }));
  if (!o.skip?.includes('seismic')) writeFileSync(join(dir, 'seismic.json'), JSON.stringify(seismic));
  if (!o.skip?.includes('species')) writeFileSync(join(dir, 'species.json'), JSON.stringify(species));
}

function installRaw(env: Env): void {
  mkdirSync(env.paths.bundleDir, { recursive: true });
  writeFileSync(join(env.paths.bundleDir, 'weather.json'), '{ "tokyo": { "current": { "time": "2026-11-29T00:00" } } }\n');
  writeFileSync(join(env.paths.bundleDir, 'seismic.json'), '{ "type": "FeatureCollection", "features": [] }\n');
  writeFileSync(join(env.paths.bundleDir, 'species.json'), '[ { "usageKey": 1 } ]\n');
  writeFileSync(join(env.paths.bundleDir, 'manifest.json'), '{ "bundle": "raw", "purpose": "Day 0" }\n');
}

function installNormalized(env: Env): void {
  stage(env, 'seed-run', { temperatureC: 5 });
  const r = refreshBundle({ runId: 'seed-run', paths: env.paths, now });
  assert.equal(r.ok, true);
}

// Puts the environment into the pre-run state for a kind and returns it.
function prepare(env: Env, kind: RunKind): void {
  if (kind === 'migration') installRaw(env);
  if (kind === 'update') installNormalized(env);
}

function snapshotDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).sort()) out[f] = readFileSync(join(dir, f), 'utf8');
  return out;
}

const marker = (env: Env) => join(env.paths.stagingRoot, 'in-progress.json');
const bundleState = (env: Env) => snapshotDir(env.paths.bundleDir);
const KINDS: RunKind[] = ['first', 'migration', 'update'];

function crashAtThirdFile(): FaultHooks {
  return {
    beforeCopy: (i) => {
      if (i === 2) throw new SimulatedProcessDeath('process died mid-copy');
    },
  };
}
function throwAtThirdFile(extra: FaultHooks = {}): FaultHooks {
  return {
    ...extra,
    beforeCopy: (i) => {
      if (i === 2) throw new Error('injected copy failure');
    },
  };
}

// The state recover(kind) must leave behind.
function assertRestored(env: Env, kind: RunKind, original: Record<string, string>): void {
  if (kind === 'first') assert.deepEqual(bundleState(env), {}, 'no-bundle state');
  else assert.deepEqual(bundleState(env), original, `${kind}: restored byte-for-byte`);
}

describe('successful runs', () => {
  for (const kind of KINDS) {
    it(`${kind}: commits four files, manifest generated, marker cleared`, () => {
      const env = newEnv();
      prepare(env, kind);
      const original = bundleState(env);
      stage(env, 'run-1', { temperatureC: 20 });
      const r = refreshBundle({ runId: 'run-1', paths: env.paths, now });
      assert.deepEqual(r, { ok: true, kind, runId: 'run-1', recoveredInterruptedRun: null });
      assert.deepEqual(Object.keys(bundleState(env)).sort(), [...BUNDLE_FILES].sort());
      const manifest = JSON.parse(bundleState(env)['manifest.json']!);
      assert.deepEqual(manifest, {
        bundle: 'run-1',
        schemaVersion: 1,
        fetchedAtUtc: NOW,
        sources: { weather: 'Open-Meteo', seismic: 'USGS', species: 'GBIF' },
      });
      assert.equal(JSON.parse(bundleState(env)['weather.json']!).cities.tokyo.temperatureC, 20);
      assert.equal(existsSync(marker(env)), false);
      if (kind === 'migration') assert.deepEqual(snapshotDir(env.paths.rawArchiveDir), original, 'raw archived as-is');
      if (kind === 'update') assert.deepEqual(snapshotDir(join(env.paths.stagingRoot, 'previous')), original);
    });
  }
});

describe('interruption mid-copy (process death)', () => {
  for (const kind of KINDS) {
    it(`${kind}: re-run recovers per branch, then completes`, () => {
      const env = newEnv();
      prepare(env, kind);
      const original = bundleState(env);
      stage(env, 'run-1', { temperatureC: 20 });
      assert.throws(() => refreshBundle({ runId: 'run-1', paths: env.paths, now, hooks: crashAtThirdFile() }), SimulatedProcessDeath);
      assert.equal(existsSync(marker(env)), true);
      assert.equal(JSON.parse(readFileSync(marker(env), 'utf8')).kind, kind);
      assert.notDeepEqual(bundleState(env), original, 'bundle is half-copied at the crash');

      // Startup recovery alone: branch-specific restore, then the marker is cleared.
      const rec = startupRecovery(env.paths);
      assert.equal(rec.recovered, kind);
      assertRestored(env, kind, original);
      assert.equal(existsSync(marker(env)), false);

      // Interrupt again and let the run itself do the startup recovery and then complete.
      assert.throws(() => refreshBundle({ runId: 'run-1', paths: env.paths, now, hooks: crashAtThirdFile() }), SimulatedProcessDeath);
      const r = refreshBundle({ runId: 'run-1', paths: env.paths, now });
      assert.deepEqual(r, { ok: true, kind, runId: 'run-1', recoveredInterruptedRun: kind });
      assert.equal(JSON.parse(bundleState(env)['manifest.json']!).bundle, 'run-1');
      assert.equal(existsSync(marker(env)), false);
    });
  }
});

describe('exception injection at the copy step', () => {
  for (const kind of KINDS) {
    it(`${kind}: recover(kind) restores, then a re-run completes`, () => {
      const env = newEnv();
      prepare(env, kind);
      const original = bundleState(env);
      stage(env, 'run-1');
      const recovered: RunKind[] = [];
      const r = refreshBundle({ runId: 'run-1', paths: env.paths, now, hooks: throwAtThirdFile({ onRecover: (k) => recovered.push(k) }) });
      assert.equal(r.ok, false);
      if (!r.ok) {
        assert.equal(r.phase, 'copy');
        assert.equal(r.bundleState, 'restored');
      }
      assert.deepEqual(recovered, [kind]);
      assertRestored(env, kind, original);
      assert.equal(existsSync(marker(env)), false);
      const again = refreshBundle({ runId: 'run-1', paths: env.paths, now });
      assert.equal(again.ok, true);
    });
  }
});

describe('backup-phase failures (before the marker)', () => {
  for (const kind of ['update', 'migration'] as const) {
    for (const stageName of ['backupCreate', 'backupVerify'] as const) {
      it(`${kind}: failure in ${stageName} leaves the bundle byte-identical, recover not called, re-run completes`, () => {
        const env = newEnv();
        prepare(env, kind);
        const original = bundleState(env);
        const backupDir = kind === 'update' ? join(env.paths.stagingRoot, 'previous') : env.paths.rawArchiveDir;
        const backupBefore = snapshotDir(backupDir);
        stage(env, 'run-1', { temperatureC: 20 });
        let recoverCalls = 0;
        const hooks: FaultHooks = {
          onRecover: () => recoverCalls++,
          [stageName]: () => {
            throw new Error('injected backup failure');
          },
        };
        const r = refreshBundle({ runId: 'run-1', paths: env.paths, now, hooks });
        assert.equal(r.ok, false);
        if (!r.ok) {
          assert.equal(r.phase, 'backup');
          assert.equal(r.bundleState, 'untouched');
        }
        assert.deepEqual(bundleState(env), original);
        assert.equal(recoverCalls, 0);
        assert.equal(existsSync(marker(env)), false);
        assert.deepEqual(snapshotDir(backupDir), backupBefore, 'existing backup not overwritten by a partial one');
        assert.equal(existsSync(`${backupDir}.tmp`), false, 'partial backup discarded');
        assert.equal(refreshBundle({ runId: 'run-1', paths: env.paths, now }).ok, true);
      });
    }
  }
});

describe('recover(kind) itself fails', () => {
  for (const kind of KINDS) {
    it(`${kind}: marker kept, state unknown, next startup retries`, () => {
      const env = newEnv();
      prepare(env, kind);
      const original = bundleState(env);
      stage(env, 'run-1');
      const hooks = throwAtThirdFile({
        recoverStep: () => {
          throw new Error('injected recover failure');
        },
      });
      const r = refreshBundle({ runId: 'run-1', paths: env.paths, now, hooks });
      assert.equal(r.ok, false);
      if (!r.ok) {
        assert.equal(r.bundleState, 'unknown');
        assert.match(r.error, /unknown/);
      }
      assert.equal(existsSync(marker(env)), true, 'marker kept');
      assert.equal(JSON.parse(readFileSync(marker(env), 'utf8')).kind, kind);

      // A startup whose recovery fails again keeps the marker and refuses to run.
      const blocked = refreshBundle({ runId: 'run-1', paths: env.paths, now, hooks: { recoverStep: () => { throw new Error('still failing'); } } });
      assert.equal(blocked.ok, false);
      if (!blocked.ok) assert.equal(blocked.phase, 'startup-recovery');
      assert.equal(existsSync(marker(env)), true);

      // Next startup retries recovery before anything else, and succeeds.
      const retry = startupRecovery(env.paths);
      assert.equal(retry.recovered, kind);
      assertRestored(env, kind, original);
      assert.equal(existsSync(marker(env)), false);
      assert.equal(refreshBundle({ runId: 'run-1', paths: env.paths, now }).ok, true);
    });
  }
});

describe('refusals before anything is touched', () => {
  function assertRefused(env: Env, runId: string, pattern: RegExp, original: Record<string, string>): void {
    const r = refreshBundle({ runId, paths: env.paths, now });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.phase, 'validation');
      assert.equal(r.bundleState, 'untouched');
      assert.match(r.error, pattern);
    }
    assert.deepEqual(bundleState(env), original);
    assert.equal(existsSync(marker(env)), false);
  }

  it('load-equivalence: a reference time more than 5 minutes in the future is refused, bundle untouched', () => {
    for (const kind of KINDS) {
      const env = newEnv();
      prepare(env, kind);
      const original = bundleState(env);
      stage(env, 'bad', { observedAtUtc: '2026-12-01T00:10:00.000Z' }); // 10 minutes ahead of NOW
      assertRefused(env, 'bad', /load-equivalence: \w+ weather slice resolves to 'emergency'/, original);
    }
  });
  it('a reference time exactly 5 minutes ahead is accepted (clock-skew tolerance)', () => {
    const env = newEnv();
    stage(env, 'edge', { observedAtUtc: '2026-12-01T00:05:00.000Z' });
    assert.equal(refreshBundle({ runId: 'edge', paths: env.paths, now }).ok, true);
  });
  it('missing candidate is refused', () => {
    const env = newEnv();
    installRaw(env);
    const original = bundleState(env);
    stage(env, 'partial', { skip: ['species'] });
    assertRefused(env, 'partial', /missing candidate species\.json/, original);
  });
  it('mixed-run candidates are never combined', () => {
    const env = newEnv();
    installRaw(env);
    const original = bundleState(env);
    stage(env, 'run-a', { skip: ['weather'] });
    stage(env, 'run-b', { skip: ['seismic', 'species'] });
    assertRefused(env, 'run-a', /missing candidate weather\.json/, original);
    assertRefused(env, 'run-b', /missing candidate seismic\.json/, original);
  });
  it('unsafe runIds are refused', () => {
    const env = newEnv();
    for (const bad of ['../x', 'a/b', '..', 'previous']) {
      const r = refreshBundle({ runId: bad, paths: env.paths, now });
      assert.equal(r.ok, false, bad);
    }
  });
  it('semantic validation failure (negative precipitation) is refused', () => {
    const env = newEnv();
    stage(env, 'neg', { precipitationMm: -1 });
    assertRefused(env, 'neg', /candidate validation failed.*precipitationMm/, {});
  });
  it('city coverage failure is refused', () => {
    const env = newEnv();
    stage(env, 'nocity', { dropCity: 'naha' });
    assertRefused(env, 'nocity', /no key for city naha/, {});
  });
  it('species coverage failure is refused', () => {
    const env = newEnv();
    stage(env, 'nospecies', { dropSpeciesFor: 'Bubo bubo' });
    assertRefused(env, 'nospecies', /0 records for Bubo bubo/, {});
  });
});

describe('CLI', () => {
  it('exits with status 2 and usage when no runId is given', () => {
    const r = spawnSync(process.execPath, [new URL('./refresh-snapshot-bundle.ts', import.meta.url).pathname], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /usage/);
  });
});
