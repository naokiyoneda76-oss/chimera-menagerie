import type { SpeciesValues } from '../../../app/src/types.ts';
import { SPECIES_SEED_LIST } from '../../../app/src/data/species-seed-list.ts';
import { fetchJson } from '../../../app/src/feeds/http.ts';
import { normalizeSpecies } from '../../../app/src/feeds/species.ts';
import { assertValidNormalized } from '../../../app/src/feeds/validate.ts';
import { ToolFailure, type ToolDefinition } from '../../shared/server.ts';
import { assertSafeRunId, stageCandidate } from '../../shared/staging.ts';

// GBIF_BASE_URL lets contract tests point the server at a local stub.
const baseUrl = () => process.env.GBIF_BASE_URL ?? 'https://api.gbif.org';

// Ranks tried for the head family, in order (class -> family -> phylum), ending
// at the rank that was actually used. A missing class gives ['class', 'family'].
export function fallbackChainFor(v: Pick<SpeciesValues, 'klass' | 'family' | 'phylum'>): string[] {
  const chain: string[] = ['class'];
  if (v.klass !== null) return chain;
  chain.push('family');
  if (v.family !== null) return chain;
  chain.push('phylum');
  return chain;
}

// One species/match call. resolvedAtUtc is stamped when this call's own fetch settles.
async function matchSpecies(scientificName: string): Promise<SpeciesValues> {
  const response = await fetchJson(`${baseUrl()}/v1/species/match?name=${encodeURIComponent(scientificName)}`);
  const resolvedAtUtc = new Date().toISOString();
  const draft = normalizeSpecies(response); // throws on a no-match / malformed payload
  const values: SpeciesValues = { ...draft, resolvedAtUtc };
  assertValidNormalized('species', values);
  return values;
}

interface SeedResult {
  name: string;
  ok: boolean;
  matchType: string | null;
  usageKey: number | null;
  failure: string | null;
}

// The single validation pass over the seed list; its values are reused by the refresh tool.
async function validateSeedList(): Promise<{ results: SeedResult[]; values: SpeciesValues[]; exact: number }> {
  const settled = await Promise.allSettled(SPECIES_SEED_LIST.map((n) => matchSpecies(n)));
  const results: SeedResult[] = [];
  const values: SpeciesValues[] = [];
  settled.forEach((r, i) => {
    const name = SPECIES_SEED_LIST[i]!;
    if (r.status === 'rejected') {
      results.push({ name, ok: false, matchType: null, usageKey: null, failure: r.reason instanceof Error ? r.reason.message : String(r.reason) });
    } else if (r.value.matchType !== 'EXACT') {
      results.push({ name, ok: false, matchType: r.value.matchType, usageKey: r.value.usageKey, failure: `matchType is ${r.value.matchType}, expected EXACT` });
    } else if (r.value.canonicalName !== name) {
      results.push({ name, ok: false, matchType: r.value.matchType, usageKey: r.value.usageKey, failure: `canonicalName ${r.value.canonicalName} does not equal the seed name` });
    } else {
      results.push({ name, ok: true, matchType: r.value.matchType, usageKey: r.value.usageKey, failure: null });
      values.push(r.value);
    }
  });
  return { results, values, exact: values.length };
}

export const tools: ToolDefinition[] = [
  {
    name: 'resolve_species',
    description: 'Resolve a scientific name via GBIF species/match and return { values, matchType, fallbackChain }.',
    inputSchema: {
      type: 'object',
      properties: { scientificName: { type: 'string', description: 'Scientific name, for example "Hippocampus kuda"' } },
      required: ['scientificName'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const values = await matchSpecies(String(args.scientificName));
      return { values, matchType: values.matchType, fallbackChain: fallbackChainFor(values) };
    },
  },
  {
    name: 'validate_species_seed_list',
    description: 'Resolve all 22 seed names. PASS only when every name is EXACT (klass null is acceptable). Writes nothing.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    handler: async () => {
      const { results, exact } = await validateSeedList();
      const summary = { total: SPECIES_SEED_LIST.length, exact, results };
      if (exact !== SPECIES_SEED_LIST.length) throw new ToolFailure('seed list validation failed: not every name is EXACT', summary);
      return summary;
    },
  },
  {
    name: 'refresh_species_snapshot',
    description: 'Run the seed-list validation pass and, only when all 22 names are EXACT, stage a candidate species.json (array of SpeciesValues) ONLY under scripts/staging/<runId>/.',
    inputSchema: {
      type: 'object',
      properties: { runId: { type: 'string', description: 'Refresh run id (ISO timestamp) shared by all three refresh tools' } },
      required: ['runId'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const runId = assertSafeRunId(args.runId);
      const { results, values, exact } = await validateSeedList();
      const summary = { total: SPECIES_SEED_LIST.length, exact, results };
      if (exact !== SPECIES_SEED_LIST.length) {
        throw new ToolFailure('candidate not staged: not every name is EXACT', summary);
      }
      const stagedPath = stageCandidate(runId, 'species.json', values);
      return { ...summary, stagedPath };
    },
  },
];
