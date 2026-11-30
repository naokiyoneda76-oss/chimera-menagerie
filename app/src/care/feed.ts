import type {
  CityPreset,
  FeedResult,
  FeedSlice,
  FeedSlices,
  SeismicValues,
  SnapshotBundle,
  SpeciesValues,
  WeatherValues,
} from '../types.ts';
import { generateCreature } from '../creature/generate.ts';
import { fetchSeismic } from '../feeds/seismic.ts';
import { resolveSpecies } from '../feeds/species.ts';
import { validateNormalized, type NormalizedKind } from '../feeds/validate.ts';
import { fetchWeather } from '../feeds/weather.ts';
import { loadSnapshot } from './snapshot.ts';
import { evaluateHealth } from './state.ts';

const FUTURE_TOLERANCE_MS = 5 * 60 * 1000; // Contract 1: future reference-time rule

// Initial display and city change: synchronous, no network. The caller (the
// controller) takes the operation sequence number and samples the clock.
export function displayFromSnapshot(city: CityPreset, bundle: SnapshotBundle, nowUtc: string): FeedResult {
  const { slices, manifestFetchedAtUtc } = loadSnapshot(city, bundle, nowUtc);
  const model = generateCreature(slices, city);
  const health = evaluateHealth(slices, nowUtc);
  return { slices, health, cityId: city.id, model, manifestFetchedAtUtc };
}

// A fulfilled slice is accepted only if it passes the shared normalized
// validation and its reference time is not more than 5 minutes ahead of the
// single sampled instant (5:00 exactly is accepted; age is clamped to 0).
function acceptLive<T>(
  kind: NormalizedKind,
  outcome: PromiseSettledResult<T>,
  referenceTimeOf: (v: T) => string,
  sampledNowMs: number,
): FeedSlice<T> | null {
  if (outcome.status !== 'fulfilled') return null;
  const values = outcome.value;
  if (validateNormalized(kind, values) !== null) return null;
  const refMs = Date.parse(referenceTimeOf(values));
  if (Number.isNaN(refMs) || refMs - sampledNowMs > FUTURE_TOLERANCE_MS) return null;
  return { values, source: 'live', referenceTimeUtc: referenceTimeOf(values) };
}

// The Feed action: the only live-fetch path. Per-feed fallback is live ->
// snapshot slice -> emergency constant (never the displayed slices).
export async function executeFeed(
  city: CityPreset,
  bundle: SnapshotBundle,
  nowProvider: () => string,
): Promise<FeedResult> {
  const [weather, seismic, species] = await Promise.allSettled([
    fetchWeather(city), // each fetch carries its own 8-second AbortController timeout
    fetchSeismic(),
    resolveSpecies(city.speciesName, nowProvider),
  ]);
  const sampledNow = nowProvider(); // sampled exactly once, after the parallel fetch settles
  const sampledNowMs = Date.parse(sampledNow);

  const fallback = loadSnapshot(city, bundle, sampledNow); // once per invocation
  const slices: FeedSlices = {
    weather:
      acceptLive<WeatherValues>('weather', weather, (v) => v.observedAtUtc, sampledNowMs) ?? fallback.slices.weather,
    seismic:
      acceptLive<SeismicValues>('seismic', seismic, (v) => v.generatedAtUtc, sampledNowMs) ?? fallback.slices.seismic,
    species:
      acceptLive<SpeciesValues>('species', species, (v) => v.resolvedAtUtc, sampledNowMs) ?? fallback.slices.species,
  };

  const health = evaluateHealth(slices, sampledNow);
  const model = generateCreature(slices, city);
  return { slices, health, cityId: city.id, model, manifestFetchedAtUtc: fallback.manifestFetchedAtUtc };
}
