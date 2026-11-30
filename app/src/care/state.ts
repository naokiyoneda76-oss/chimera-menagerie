import type { FeedResult, FeedSlices, HealthState } from '../types.ts';
import { STALENESS_THRESHOLD_MINUTES } from '../constants.ts';

// Health evaluation (Contract 1, tech.md). Pure: no clock is read here; the
// caller supplies the single evaluation instant.

const FUTURE_TOLERANCE_MINUTES = 5; // Contract 1: clock-skew tolerance

const SEVERITY: Record<HealthState, number> = { fresh: 0, stale: 1, emergency: 2 };

export function evaluateHealth(slices: FeedSlices, nowUtc: string): HealthState {
  const all = [slices.weather, slices.seismic, slices.species];
  if (all.some((s) => s.source === 'emergency')) return 'emergency';
  if (all.some((s) => s.source === 'snapshot')) return 'stale';
  // All live: age in minutes; a negative age up to 5 minutes is clamped to 0.
  const now = Date.parse(nowUtc);
  for (const s of all) {
    const ageMinutes = (now - Date.parse(s.referenceTimeUtc)) / 60000;
    if (Number.isNaN(ageMinutes)) return 'stale'; // no usable instant: cannot support 'fresh'
    if (ageMinutes < -FUTURE_TOLERANCE_MINUTES) return 'stale'; // too far in the future
    if (ageMinutes > STALENESS_THRESHOLD_MINUTES) return 'stale'; // exactly 30 is fresh
  }
  return 'fresh';
}

// Re-evaluation with the monotonic guard: health may stay or worsen, never
// improve, even if nowUtc is earlier than a previous evaluation. The model is
// not regenerated; only `health` changes.
export function reevaluate(current: FeedResult, nowUtc: string): FeedResult {
  const candidate = evaluateHealth(current.slices, nowUtc);
  const guarded = SEVERITY[candidate] > SEVERITY[current.health] ? candidate : current.health;
  if (guarded === current.health) return current;
  return { ...current, health: guarded };
}

// Operation sequence (Contract 1 race guard). Every Feed start and every city
// change takes the next number; only the latest operation's outcome may apply.
export class OperationSequence {
  private latest = 0;
  next(): number {
    this.latest += 1;
    return this.latest;
  }
  current(): number {
    return this.latest;
  }
  isLatest(seq: number): boolean {
    return seq === this.latest;
  }
}
