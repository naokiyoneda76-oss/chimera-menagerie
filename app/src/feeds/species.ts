import type { SpeciesDraft, SpeciesValues } from '../types.ts';
import { fetchJson } from './http.ts';
import { assertValidNormalized } from './validate.ts';

function rank(v: unknown, name: string): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new Error(`species payload field ${name} is not a string`);
  return v;
}

// Never reads a clock: resolvedAtUtc is always null in the draft.
export function normalizeSpecies(response: any): SpeciesDraft {
  if (typeof response !== 'object' || response === null) throw new Error('species payload is not an object');
  for (const k of ['scientificName', 'canonicalName', 'matchType'] as const) {
    if (typeof response[k] !== 'string' || response[k] === '') throw new Error(`species payload missing ${k}`);
  }
  if (typeof response.usageKey !== 'number' || !Number.isFinite(response.usageKey)) {
    throw new Error('species payload missing usageKey');
  }
  return {
    scientificName: response.scientificName,
    canonicalName: response.canonicalName,
    usageKey: response.usageKey,
    matchType: response.matchType,
    klass: rank(response.class, 'class'),
    family: rank(response.family, 'family'),
    phylum: rank(response.phylum, 'phylum'),
    genus: rank(response.genus, 'genus'),
    resolvedAtUtc: null,
  };
}

export async function resolveSpecies(scientificName: string, nowProvider: () => string): Promise<SpeciesValues> {
  const url = `https://api.gbif.org/v1/species/match?name=${encodeURIComponent(scientificName)}`;
  const response = await fetchJson(url);
  const resolvedAtUtc = nowProvider(); // this feed's own fetch-settle time
  const draft = normalizeSpecies(response);
  if (draft.matchType !== 'EXACT') throw new Error(`species match is not EXACT (${draft.matchType})`);
  const values: SpeciesValues = { ...draft, resolvedAtUtc };
  assertValidNormalized('species', values);
  return values;
}
