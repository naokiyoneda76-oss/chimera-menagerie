import type { CityPreset, FeedResult, SnapshotBundle } from '../types.ts';
import { displayFromSnapshot, executeFeed } from './feed.ts';
import { OperationSequence, reevaluate } from './state.ts';

export const REEVALUATION_INTERVAL_MS = 60_000;

export interface UpdateInfo {
  loading: boolean;
  evaluatedAtUtc: string; // the exact instant used for this update's health evaluation
  errorNote: string | null;
}
export type UpdateCallback = (result: FeedResult, info: UpdateInfo) => void;

export interface ControllerOptions {
  bundle: SnapshotBundle;
  nowUtc: () => string;
  onUpdate?: UpdateCallback;
  // Test seam: replaces the live Feed path (defaults to executeFeed).
  executeFeed?: typeof executeFeed;
}

// Owns the displayed result, the operation sequence, the 60-second re-evaluation
// timer, the visibilitychange handler and the loading flag (Contract 1).
export class CareLoopController {
  onUpdate: UpdateCallback | null;
  private readonly bundle: SnapshotBundle;
  private readonly now: () => string;
  private readonly runFeed: typeof executeFeed;
  private readonly sequence = new OperationSequence();
  private city: CityPreset | null = null;
  private displayed: FeedResult | null = null;
  private evaluatedAtUtc: string | null = null;
  private loading = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private scheduleOwner = 0;
  private scheduleStartCount = 0;
  private readonly visibilityHandler = (): void => this.handleVisibilityChange();

  constructor(options: ControllerOptions) {
    this.bundle = options.bundle;
    this.now = options.nowUtc;
    this.onUpdate = options.onUpdate ?? null;
    this.runFeed = options.executeFeed ?? executeFeed;
    const doc = (globalThis as { document?: { addEventListener?: (t: string, h: () => void) => void } }).document;
    doc?.addEventListener?.('visibilitychange', this.visibilityHandler);
  }

  get result(): FeedResult | null {
    return this.displayed;
  }
  get isLoading(): boolean {
    return this.loading;
  }
  get lastEvaluatedAtUtc(): string | null {
    return this.evaluatedAtUtc;
  }
  // Sequence number of the operation that (re)started the re-evaluation schedule.
  get scheduleOwnerSequence(): number {
    return this.scheduleOwner;
  }
  get scheduleStarts(): number {
    return this.scheduleStartCount;
  }
  get scheduleActive(): boolean {
    return this.timer !== null;
  }

  // City change (and initial display): takes the next sequence number, which
  // invalidates any in-flight Feed; the snapshot display is synchronous.
  selectCity(city: CityPreset): void {
    const seq = this.sequence.next();
    this.city = city;
    this.loading = false;
    const nowUtc = this.now();
    this.displayed = displayFromSnapshot(city, this.bundle, nowUtc);
    this.evaluatedAtUtc = nowUtc;
    this.startSchedule(seq);
    this.emit(this.displayed, nowUtc, null);
  }

  async feed(): Promise<void> {
    const city = this.city;
    if (city === null || this.displayed === null) return;
    const seq = this.sequence.next();
    this.loading = true;
    this.stopSchedule(); // re-evaluation is suspended while a Feed is in progress
    this.emit(this.displayed, this.evaluatedAtUtc ?? this.now(), null);

    let sampled: string | null = null;
    const recording = (): string => {
      sampled = this.now();
      return sampled;
    };
    let result: FeedResult;
    try {
      result = await this.runFeed(city, this.bundle, recording);
    } catch {
      if (!this.sequence.isLatest(seq)) return; // superseded: zero side effects
      const settledAt = this.now();
      this.displayed = reevaluate(this.displayed, settledAt);
      this.loading = false;
      this.evaluatedAtUtc = settledAt;
      this.startSchedule(seq);
      this.emit(this.displayed, settledAt, 'Feed failed; showing the previous creature.');
      return;
    }
    if (!this.sequence.isLatest(seq)) return; // superseded: discarded entirely
    // executeFeed's final provider call is its single post-settle sample.
    const evaluatedAt = sampled ?? this.now();
    this.displayed = result;
    this.loading = false;
    this.evaluatedAtUtc = evaluatedAt;
    this.startSchedule(seq);
    this.emit(result, evaluatedAt, null);
  }

  // Periodic/visibility path: no network. A no-op while a Feed is in progress.
  reevaluateNow(): void {
    if (this.loading || this.displayed === null) return;
    const nowUtc = this.now();
    this.displayed = reevaluate(this.displayed, nowUtc);
    this.evaluatedAtUtc = nowUtc;
    this.emit(this.displayed, nowUtc, null);
  }

  handleVisibilityChange(): void {
    const doc = (globalThis as { document?: { visibilityState?: string } }).document;
    if (doc?.visibilityState !== undefined && doc.visibilityState !== 'visible') return;
    this.reevaluateNow();
  }

  dispose(): void {
    this.stopSchedule();
    const doc = (globalThis as { document?: { removeEventListener?: (t: string, h: () => void) => void } }).document;
    doc?.removeEventListener?.('visibilitychange', this.visibilityHandler);
  }

  private startSchedule(owner: number): void {
    this.stopSchedule();
    this.scheduleOwner = owner;
    this.scheduleStartCount += 1;
    this.timer = setInterval(() => this.reevaluateNow(), REEVALUATION_INTERVAL_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }

  private stopSchedule(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private emit(result: FeedResult, evaluatedAtUtc: string, errorNote: string | null): void {
    this.onUpdate?.(result, { loading: this.loading, evaluatedAtUtc, errorNote });
  }
}
