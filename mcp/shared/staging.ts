// Staging writer: refresh_* tools write their candidate ONLY into
// scripts/staging/<runId>/ (Contract 2 staging run-id contract).
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolFailure } from './server.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// STAGING_ROOT lets contract tests redirect staging to a temp directory.
export function stagingRoot(): string {
  return process.env.CHIMERA_STAGING_ROOT ?? join(REPO_ROOT, 'scripts', 'staging');
}

// The runId is an ISO timestamp in practice; it must be a single safe path segment.
const SAFE_RUN_ID = /^[0-9A-Za-z][0-9A-Za-z._:-]{0,63}$/;

export function assertSafeRunId(runId: unknown): string {
  if (typeof runId !== 'string' || !SAFE_RUN_ID.test(runId) || runId.includes('..') || runId === 'previous') {
    throw new ToolFailure('runId must be a safe single path segment (an ISO timestamp)');
  }
  return runId;
}

export function stageCandidate(runId: string, fileName: 'weather.json' | 'seismic.json' | 'species.json', document: unknown): string {
  assertSafeRunId(runId);
  const dir = join(stagingRoot(), runId);
  mkdirSync(dir, { recursive: true });
  const target = join(dir, fileName);
  const tmp = `${target}.tmp`;
  writeFileSync(tmp, JSON.stringify(document, null, 2) + '\n');
  renameSync(tmp, target);
  return target;
}
