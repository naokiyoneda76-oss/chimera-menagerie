// Refresh script (task 6.7): the ONLY writer of the production snapshot bundle.
//
// Usage: node scripts/refresh-snapshot-bundle.ts <runId>
//
// EXECUTION PRECONDITION: refresh runs are SINGLE-EXECUTION. Two runs must never
// execute concurrently because they share previous/, the in-progress marker, the
// production bundle directory and the raw archive. A run started while the marker
// exists treats it as an interrupted run and recovers first. No locking is added.
//
// Procedure (Contract 2): startup recovery -> read ONLY scripts/staging/<runId>/
// -> validate candidates + coverage -> generate manifest -> pre-commit
// load-equivalence check -> detect kind -> backup (verified) -> write marker ->
// copy four files -> clear marker. Failures before the marker abort without
// touching the bundle and without recover(); failures after it run recover(kind).
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CityPreset, SnapshotBundle } from '../app/src/types.ts';
import { CITIES } from '../app/src/data/cities.ts';
import { loadSnapshot } from '../app/src/care/snapshot.ts';
import { isIso8601, validateNormalized } from '../app/src/feeds/validate.ts';

export type RunKind = 'first' | 'migration' | 'update';

export const BUNDLE_FILES = ['weather.json', 'seismic.json', 'species.json', 'manifest.json'] as const;
const CANDIDATE_FILES = ['weather.json', 'seismic.json', 'species.json'] as const;

export interface Paths {
  bundleDir: string; // app/src/data/snapshots
  rawArchiveDir: string; // app/src/data/snapshots-previous-raw
  stagingRoot: string; // scripts/staging (holds <runId>/, previous/ and the marker)
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function defaultPaths(root: string = REPO_ROOT): Paths {
  return {
    bundleDir: join(root, 'app', 'src', 'data', 'snapshots'),
    rawArchiveDir: join(root, 'app', 'src', 'data', 'snapshots-previous-raw'),
    stagingRoot: join(root, 'scripts', 'staging'),
  };
}

const previousDir = (p: Paths) => join(p.stagingRoot, 'previous');
const markerPath = (p: Paths) => join(p.stagingRoot, 'in-progress.json');

// Test-only fault injection points. Production passes none.
export interface FaultHooks {
  backupCreate?: () => void; // while the backup copy is being created
  backupVerify?: () => void; // while the backup copy is being verified
  beforeCopy?: (fileIndex: number, fileName: string) => void; // before each bundle file copy
  recoverStep?: (fileName: string) => void; // while recover(kind) restores a file
  onRecover?: (kind: RunKind) => void; // called whenever recover(kind) starts
}

// Throwing this from a hook simulates the process dying: nothing is caught or cleaned up.
export class SimulatedProcessDeath extends Error {}

export interface RunOptions {
  runId: string;
  paths?: Paths;
  now?: () => string;
  cities?: CityPreset[];
  hooks?: FaultHooks;
}

export type RunResult =
  | { ok: true; kind: RunKind; runId: string; recoveredInterruptedRun: RunKind | null }
  | {
      ok: false;
      phase: 'startup-recovery' | 'validation' | 'backup' | 'copy';
      error: string;
      // untouched: bundle not modified; restored: recover(kind) succeeded; unknown: recover failed, marker kept
      bundleState: 'untouched' | 'restored' | 'unknown';
    };

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// ---------- validation ----------

function validateManifestShape(m: unknown): string | null {
  if (!isRecord(m)) return 'manifest must be an object';
  if (typeof m.bundle !== 'string' || m.bundle === '') return 'manifest.bundle must be a non-empty string';
  if (typeof m.schemaVersion !== 'number') return 'manifest.schemaVersion must be a number';
  if (!isIso8601(m.fetchedAtUtc)) return 'manifest.fetchedAtUtc must be ISO 8601';
  if (!isRecord(m.sources)) return 'manifest.sources must be an object';
  return null;
}

// Schema check of a full four-document set (normalized Contract 2 format only).
export function validateBundleDocuments(b: { weather: unknown; seismic: unknown; species: unknown; manifest: unknown }): string | null {
  if (!isRecord(b.weather) || !isRecord(b.weather.cities)) return 'weather.json must be { cities: {...} }';
  for (const [id, v] of Object.entries(b.weather.cities)) {
    const r = validateNormalized('weather', v);
    if (r) return `weather.cities.${id}: ${r}`;
  }
  const s = validateNormalized('seismic', b.seismic);
  if (s) return `seismic.json: ${s}`;
  if (!Array.isArray(b.species)) return 'species.json must be an array';
  for (const [i, rec] of b.species.entries()) {
    const r = validateNormalized('species', rec);
    if (r) return `species[${i}]: ${r}`;
  }
  return validateManifestShape(b.manifest);
}

// City/species coverage: every city id keyed in weather; every speciesName matches exactly one record.
export function validateCoverage(
  b: { weather: { cities: Record<string, unknown> }; species: Array<{ canonicalName: string }> },
  cities: CityPreset[],
): string | null {
  for (const city of cities) {
    if (!Object.hasOwn(b.weather.cities, city.id)) return `weather.json has no key for city ${city.id}`;
    const n = b.species.filter((r) => r.canonicalName === city.speciesName).length;
    if (n !== 1) return `species.json has ${n} records for ${city.speciesName} (city ${city.id}), expected exactly 1`;
  }
  return null;
}

// Pre-commit load-equivalence check: the real loader, all cities, ONE evaluation
// instant, every slice must resolve to 'snapshot'.
export function loadEquivalenceCheck(bundle: SnapshotBundle, cities: CityPreset[], evaluationInstantUtc: string): string | null {
  for (const city of cities) {
    const { slices, manifestFetchedAtUtc } = loadSnapshot(city, bundle, evaluationInstantUtc);
    for (const feed of ['weather', 'seismic', 'species'] as const) {
      if (slices[feed].source !== 'snapshot') {
        return `load-equivalence: ${city.id} ${feed} slice resolves to '${slices[feed].source}'`;
      }
    }
    if (manifestFetchedAtUtc === null) return `load-equivalence: ${city.id} manifest recording date unavailable`;
  }
  return null;
}

// ---------- kind detection and file helpers ----------

// Reads the four files of a directory; null if any is missing or unparseable.
function readBundleDir(dir: string): { weather: unknown; seismic: unknown; species: unknown; manifest: unknown } | null {
  try {
    return {
      weather: readJson(join(dir, 'weather.json')),
      seismic: readJson(join(dir, 'seismic.json')),
      species: readJson(join(dir, 'species.json')),
      manifest: readJson(join(dir, 'manifest.json')),
    };
  } catch {
    return null;
  }
}

export function detectKind(paths: Paths): RunKind {
  if (!BUNDLE_FILES.some((f) => existsSync(join(paths.bundleDir, f)))) return 'first';
  const current = readBundleDir(paths.bundleDir);
  if (current !== null && validateBundleDocuments(current) === null) return 'update';
  return 'migration'; // existing files are not the normalized schema (Day-0 RAW format)
}

function existingBundleFiles(dir: string): string[] {
  return BUNDLE_FILES.filter((f) => existsSync(join(dir, f)));
}

// Copy `files` from src to dst (a fresh directory) and verify byte equality.
function copyAndVerify(srcDir: string, dstDir: string, files: string[], hooks: FaultHooks | undefined): void {
  rmSync(dstDir, { recursive: true, force: true });
  mkdirSync(dstDir, { recursive: true });
  hooks?.backupCreate?.();
  for (const f of files) copyFileSync(join(srcDir, f), join(dstDir, f));
  hooks?.backupVerify?.();
  for (const f of files) {
    if (!readFileSync(join(srcDir, f)).equals(readFileSync(join(dstDir, f)))) throw new Error(`backup integrity check failed for ${f}`);
  }
}

// Build the backup in a temporary sibling directory, verify it, then move it into place.
function makeBackup(srcDir: string, finalDir: string, files: string[], hooks: FaultHooks | undefined): void {
  const tmp = `${finalDir}.tmp`;
  try {
    copyAndVerify(srcDir, tmp, files, hooks);
    rmSync(finalDir, { recursive: true, force: true });
    renameSync(tmp, finalDir);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true }); // discard any partial backup
    throw e;
  }
}

function writeMarker(paths: Paths, kind: RunKind, runId: string): void {
  mkdirSync(paths.stagingRoot, { recursive: true });
  const tmp = `${markerPath(paths)}.tmp`;
  writeFileSync(tmp, JSON.stringify({ kind, runId }) + '\n');
  renameSync(tmp, markerPath(paths));
}

// ---------- recovery ----------

// The ONE recovery procedure, used both at startup (marker found) and in-process.
export function recover(kind: RunKind, paths: Paths, hooks?: FaultHooks): void {
  hooks?.onRecover?.(kind);
  if (kind === 'first') {
    // Back to the no-bundle state; a later run generates afresh.
    for (const f of BUNDLE_FILES) {
      hooks?.recoverStep?.(f);
      rmSync(join(paths.bundleDir, f), { force: true });
    }
    return;
  }
  const source = kind === 'migration' ? paths.rawArchiveDir : previousDir(paths);
  const files = existingBundleFiles(source);
  if (files.length === 0) throw new Error(`recover(${kind}): nothing to restore from ${source}`);
  if (kind === 'update' && files.length !== BUNDLE_FILES.length) throw new Error(`recover(update): ${source} is incomplete`);
  mkdirSync(paths.bundleDir, { recursive: true });
  for (const f of BUNDLE_FILES) rmSync(join(paths.bundleDir, f), { force: true });
  for (const f of files) {
    hooks?.recoverStep?.(f);
    copyFileSync(join(source, f), join(paths.bundleDir, f));
  }
}

// Startup recovery: if a marker exists, run recover(kind) before anything else; clear the marker only afterwards.
export function startupRecovery(paths: Paths, hooks?: FaultHooks): { recovered: RunKind | null; error?: string } {
  if (!existsSync(markerPath(paths))) return { recovered: null };
  try {
    const marker = readJson(markerPath(paths));
    if (!isRecord(marker) || !['first', 'migration', 'update'].includes(marker.kind as string)) {
      throw new Error('in-progress marker is unreadable');
    }
    const kind = marker.kind as RunKind;
    recover(kind, paths, hooks);
    rmSync(markerPath(paths), { force: true });
    return { recovered: kind };
  } catch (e) {
    return { recovered: null, error: errMsg(e) }; // marker kept: retried at next startup
  }
}

// ---------- main procedure ----------

const SAFE_RUN_ID = /^[0-9A-Za-z][0-9A-Za-z._:-]{0,63}$/;

export function refreshBundle(opts: RunOptions): RunResult {
  const paths = opts.paths ?? defaultPaths();
  const now = opts.now ?? (() => new Date().toISOString());
  const cities = opts.cities ?? CITIES;
  const hooks = opts.hooks;
  const { runId } = opts;

  // Startup recovery comes before anything else (and before previous/ is touched).
  const startup = startupRecovery(paths, hooks);
  if (startup.error !== undefined) {
    return { ok: false, phase: 'startup-recovery', error: `recovery failed, bundle state unknown: ${startup.error}`, bundleState: 'unknown' };
  }

  // Phase 1: everything before the marker. Failures abort, bundle untouched, no recover().
  let kind: RunKind;
  let bundle: SnapshotBundle;
  try {
    if (!SAFE_RUN_ID.test(runId) || runId.includes('..') || runId === 'previous') throw new Error('runId must be a safe single path segment');
    const runDir = join(paths.stagingRoot, runId);
    for (const f of CANDIDATE_FILES) {
      if (!existsSync(join(runDir, f))) throw new Error(`missing candidate ${f} in ${runDir}; refusing to commit`);
    }
    const weather = readJson(join(runDir, 'weather.json'));
    const seismic = readJson(join(runDir, 'seismic.json'));
    const species = readJson(join(runDir, 'species.json'));
    const manifest = {
      bundle: runId,
      schemaVersion: 1,
      fetchedAtUtc: now(),
      sources: { weather: 'Open-Meteo', seismic: 'USGS', species: 'GBIF' },
    };
    const invalid = validateBundleDocuments({ weather, seismic, species, manifest });
    if (invalid) throw new Error(`candidate validation failed: ${invalid}`);
    const coverage = validateCoverage(
      { weather: (weather as { cities: Record<string, unknown> }), species: species as Array<{ canonicalName: string }> },
      cities,
    );
    if (coverage) throw new Error(`candidate coverage failed: ${coverage}`);
    bundle = { weather, seismic, species, manifest } as SnapshotBundle;
    const equivalence = loadEquivalenceCheck(bundle, cities, now()); // ONE evaluation instant
    if (equivalence) throw new Error(`candidate refused: ${equivalence}`);

    kind = detectKind(paths);
  } catch (e) {
    return { ok: false, phase: 'validation', error: errMsg(e), bundleState: 'untouched' };
  }

  // Backup (still before the marker): a failure discards the partial backup and aborts.
  try {
    if (kind === 'update') makeBackup(paths.bundleDir, previousDir(paths), [...BUNDLE_FILES], hooks);
    else if (kind === 'migration') makeBackup(paths.bundleDir, paths.rawArchiveDir, existingBundleFiles(paths.bundleDir), hooks);
  } catch (e) {
    return { ok: false, phase: 'backup', error: errMsg(e), bundleState: 'untouched' };
  }

  // Marker: only after the backup exists and is verified ('first' has no backup).
  try {
    writeMarker(paths, kind, runId);
  } catch (e) {
    return { ok: false, phase: 'backup', error: `could not write in-progress marker: ${errMsg(e)}`, bundleState: 'untouched' };
  }

  // Phase 2: after the marker. Failures run recover(kind).
  try {
    mkdirSync(paths.bundleDir, { recursive: true });
    const runDir = join(paths.stagingRoot, runId);
    const sources: Record<string, string | Buffer> = {
      'weather.json': readFileSync(join(runDir, 'weather.json')),
      'seismic.json': readFileSync(join(runDir, 'seismic.json')),
      'species.json': readFileSync(join(runDir, 'species.json')),
      'manifest.json': JSON.stringify(bundle.manifest, null, 2) + '\n',
    };
    BUNDLE_FILES.forEach((f, i) => {
      hooks?.beforeCopy?.(i, f);
      writeFileSync(join(paths.bundleDir, f), sources[f]!);
    });
    // Read back what was committed.
    const committed = readBundleDir(paths.bundleDir);
    if (committed === null || validateBundleDocuments(committed) !== null) throw new Error('committed bundle failed read-back validation');
  } catch (e) {
    if (e instanceof SimulatedProcessDeath) throw e; // the process "died": the marker stays for the next startup
    try {
      recover(kind, paths, hooks);
      rmSync(markerPath(paths), { force: true });
      return { ok: false, phase: 'copy', error: errMsg(e), bundleState: 'restored' };
    } catch (recoverError) {
      // Marker KEPT; the bundle is not asserted usable.
      return {
        ok: false,
        phase: 'copy',
        error: `${errMsg(e)}; recover(${kind}) also failed (${errMsg(recoverError)}); bundle state unknown, marker kept`,
        bundleState: 'unknown',
      };
    }
  }
  rmSync(markerPath(paths), { force: true });
  return { ok: true, kind, runId, recoveredInterruptedRun: startup.recovered };
}

// ---------- CLI ----------

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const runId = process.argv[2];
  if (!runId) {
    console.error('usage: node scripts/refresh-snapshot-bundle.ts <runId>');
    process.exit(2);
  }
  const result = refreshBundle({ runId });
  if (result.ok) {
    console.log(`committed bundle ${result.runId} (kind: ${result.kind})`);
  } else {
    console.error(`refresh failed in phase ${result.phase}: ${result.error} (bundle: ${result.bundleState})`);
    process.exit(1);
  }
}
