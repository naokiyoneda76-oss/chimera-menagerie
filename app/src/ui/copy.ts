import { STALENESS_THRESHOLD_MINUTES } from '../constants.ts';
import { evaluateHealth } from '../care/state.ts';
import type { FeedResult, FeedSlice } from '../types.ts';

// Pure first-screen copy and data-age logic (REQ-7, REQ-14, Contract 1).
// Nothing here reads a clock: every function receives the evaluation instant
// (the controller's evaluatedAtUtc). All returned strings are PLAIN TEXT and
// must be inserted with textContent (never innerHTML).

const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

type AnySlice = FeedSlice<unknown>;

function slicesOf(result: FeedResult): AnySlice[] {
  const { weather, seismic, species } = result.slices;
  return [weather, seismic, species];
}

// ---- Data age (Contract 1: real reference times only, never negative) ----

export interface DataAge {
  available: boolean;
  minutes: number | null;
  text: string;
}

export function computeDataAge(result: FeedResult, evaluatedAtUtc: string): DataAge {
  const now = Date.parse(evaluatedAtUtc);
  const real = slicesOf(result)
    .filter((s) => s.source !== 'emergency') // substitution instants are excluded
    .map((s) => Date.parse(s.referenceTimeUtc))
    .filter((t) => !Number.isNaN(t));
  if (real.length === 0 || Number.isNaN(now)) {
    return { available: false, minutes: null, text: 'Data age unavailable' };
  }
  const oldest = Math.min(...real);
  const minutes = Math.max(0, Math.floor((now - oldest) / 60000));
  return { available: true, minutes, text: `Data as of ${minutes} min ago` };
}

// ---- Recording date ----

// UTC calendar date (YYYY-MM-DD) of the bundle recording, or null when the
// manifest date is missing or invalid.
export function recordingDate(manifestFetchedAtUtc: string | null): string | null {
  if (manifestFetchedAtUtc === null) return null;
  const ms = Date.parse(manifestFetchedAtUtc);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

// ---- First-screen copy ----

// 'birth': the creature as displayed from the bundle (initial load or city
// change). 'fed': the latest applied update came from a Feed.
export type Phase = 'birth' | 'fed';

export type StatusKind =
  | 'birth-snapshot'
  | 'birth-snapshot-no-date'
  | 'birth-partial-emergency'
  | 'birth-all-emergency'
  | 'revived'
  | 'old-live-data' // (a)
  | 'failed-feed-fallback' // (b)
  | 'clock-inconsistency' // (c)
  | 'guard-held'; // (d)

export interface FirstScreenCopy {
  kind: StatusKind;
  born: string | null; // the "born from ..." statement (birth phase only)
  status: string; // why the creature looks the way it does right now
  revive: string; // the conditional revival statement (always present)
  cases: { id: 'a' | 'b' | 'c' | 'd'; text: string; active: boolean }[];
}

const REVIVE =
  `Feeding fetches live data. The creature revives only when all three feeds return live data ` +
  `and every reference time is within ${STALENESS_THRESHOLD_MINUTES} minutes. Otherwise it stays wilted:`;

const PART_NAME: Record<'weather' | 'seismic' | 'species', string> = {
  weather: 'weather',
  seismic: 'earthquakes',
  species: 'species',
};

function describeParts(result: FeedResult, pick: (s: AnySlice) => boolean): string {
  const names = (['weather', 'seismic', 'species'] as const).filter((k) => pick(result.slices[k])).map((k) => PART_NAME[k]);
  return names.join(', ');
}

// The 'would the current slices be fresh' check lives in state.ts; this only
// classifies WHY an all-live, stale display is stale.
function hasInvalidFutureTime(result: FeedResult, evaluatedAtUtc: string): boolean {
  const now = Date.parse(evaluatedAtUtc);
  return slicesOf(result).some((s) => Date.parse(s.referenceTimeUtc) - now > FUTURE_TOLERANCE_MS);
}

export function classify(result: FeedResult, evaluatedAtUtc: string, phase: Phase): StatusKind {
  const all = slicesOf(result);
  const allEmergency = all.every((s) => s.source === 'emergency');
  const anyEmergency = all.some((s) => s.source === 'emergency');
  const allLive = all.every((s) => s.source === 'live');

  if (phase === 'birth' && !allLive) {
    if (allEmergency) return 'birth-all-emergency';
    if (anyEmergency) return 'birth-partial-emergency';
    return recordingDate(result.manifestFetchedAtUtc) === null ? 'birth-snapshot-no-date' : 'birth-snapshot';
  }
  if (!allLive) return 'failed-feed-fallback';
  // All slices are live from here on.
  if (result.health === 'fresh') return 'revived';
  if (evaluateHealth(result.slices, evaluatedAtUtc) === 'fresh') return 'guard-held';
  if (hasInvalidFutureTime(result, evaluatedAtUtc)) return 'clock-inconsistency';
  return 'old-live-data';
}

function bornStatement(kind: StatusKind, result: FeedResult): string | null {
  const date = recordingDate(result.manifestFetchedAtUtc);
  switch (kind) {
    case 'birth-snapshot':
      return `Born from recorded data (snapshot from ${date} UTC).`;
    case 'birth-snapshot-no-date':
      return 'Born from recorded data (the recording date is unavailable).';
    case 'birth-partial-emergency': {
      const placeholder = describeParts(result, (s) => s.source === 'emergency');
      const when = date === null ? 'the recording date is unavailable' : `snapshot from ${date} UTC`;
      return `Born from recorded data (${when}), except for ${placeholder}, which is built-in placeholder data.`;
    }
    case 'birth-all-emergency':
      return 'Born from built-in placeholder data (no recording could be loaded).';
    default:
      return null;
  }
}

function statusText(kind: StatusKind, result: FeedResult): string {
  switch (kind) {
    case 'birth-snapshot':
    case 'birth-snapshot-no-date':
      return 'It is wilted because its data is recorded, not live.';
    case 'birth-partial-emergency':
      return 'It is wilted because its data is recorded or placeholder, not live.';
    case 'birth-all-emergency':
      return 'It is wilted because its data is built-in placeholder data, not live.';
    case 'revived':
      return `Revived: all three feeds returned live data with every reference time within ${STALENESS_THRESHOLD_MINUTES} minutes.`;
    case 'old-live-data':
      return (
        `Wilted because the live data is old: all three feeds returned live data, but a reference time is ` +
        `more than ${STALENESS_THRESHOLD_MINUTES} minutes old. No snapshot or placeholder is involved.`
      );
    case 'failed-feed-fallback': {
      const snap = describeParts(result, (s) => s.source === 'snapshot');
      const emer = describeParts(result, (s) => s.source === 'emergency');
      const live = describeParts(result, (s) => s.source === 'live');
      const bits: string[] = [];
      if (snap !== '') bits.push(`${snap} fell back to its recorded snapshot`);
      if (emer !== '') bits.push(`${emer} fell back to built-in placeholder data`);
      const liveNote = live === '' ? 'No feed returned usable live data.' : `Live: ${live}.`;
      return `Wilted because a feed failed: ${bits.join('; ')}. ${liveNote}`;
    }
    case 'clock-inconsistency':
      return (
        `Wilted because the device clock appears to have changed: a reference time lies in the future ` +
        `relative to the clock. Feeding again restores freshness only if the Feed returns all-live data with every ` +
        `reference time within ${STALENESS_THRESHOLD_MINUTES} minutes and no invalid future times.`
      );
    case 'guard-held':
      return (
        'Wilted until the next successful Feed. An earlier change of the device clock demoted it, ' +
        'and it stays wilted until a Feed succeeds.'
      );
  }
}

const CASE_TEXT = {
  a: `If the live data is old (more than ${STALENESS_THRESHOLD_MINUTES} minutes), it stays wilted and says the data is old.`,
  b: 'If a feed fails, that part falls back to its snapshot or placeholder and says so.',
  c: 'If the device clock appears to have changed, feeding again restores freshness only if all three feeds return live data within 30 minutes with no invalid future times.',
  d: 'If it is only held wilted by an earlier clock correction, it stays wilted until the next successful Feed.',
} as const;

const ACTIVE_CASE: Partial<Record<StatusKind, 'a' | 'b' | 'c' | 'd'>> = {
  'old-live-data': 'a',
  'failed-feed-fallback': 'b',
  'clock-inconsistency': 'c',
  'guard-held': 'd',
};

export function firstScreenCopy(result: FeedResult, evaluatedAtUtc: string, phase: Phase): FirstScreenCopy {
  const kind = classify(result, evaluatedAtUtc, phase);
  const activeId = ACTIVE_CASE[kind];
  return {
    kind,
    born: bornStatement(kind, result),
    status: statusText(kind, result),
    revive: REVIVE,
    cases: (['a', 'b', 'c', 'd'] as const).map((id) => ({ id, text: CASE_TEXT[id], active: id === activeId })),
  };
}
