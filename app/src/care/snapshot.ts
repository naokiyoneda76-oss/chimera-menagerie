import type {
  CityPreset,
  FeedSlice,
  FeedSlices,
  SeismicValues,
  SnapshotBundle,
  SpeciesValues,
  WeatherValues,
} from '../types.ts';
import { EMERGENCY_FEED_VALUES } from './constants.ts';
import { isIso8601, validateNormalized } from '../feeds/validate.ts';

// Snapshot loader (Contract 2 validation ladder). Pure and total: it imports no
// JSON, reads no clock, and never throws. The bundle is a required argument.

const FUTURE_TOLERANCE_MS = 5 * 60 * 1000; // Contract 1: future reference-time rule

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function emergencySlices(nowUtc: string): FeedSlices {
  return {
    weather: emergencyWeather(nowUtc),
    seismic: emergencySeismic(nowUtc),
    species: emergencySpecies(nowUtc),
  };
}

function emergencyWeather(nowUtc: string): FeedSlice<WeatherValues> {
  return { values: { ...EMERGENCY_FEED_VALUES.weather, observedAtUtc: nowUtc }, source: 'emergency', referenceTimeUtc: nowUtc };
}
function emergencySeismic(nowUtc: string): FeedSlice<SeismicValues> {
  return { values: { ...EMERGENCY_FEED_VALUES.seismic, generatedAtUtc: nowUtc }, source: 'emergency', referenceTimeUtc: nowUtc };
}
function emergencySpecies(nowUtc: string): FeedSlices['species'] {
  return { values: { ...EMERGENCY_FEED_VALUES.species }, source: 'emergency', referenceTimeUtc: nowUtc };
}

// Contract 1 future rule with the loader's single evaluation instant: a
// reference time more than 5 minutes ahead of nowUtc is invalid. If nowUtc
// itself is unparseable there is no instant to compare against, so the check is skipped.
function isTooFarInFuture(referenceTimeUtc: string, nowUtc: string): boolean {
  const now = Date.parse(nowUtc);
  if (Number.isNaN(now)) return false;
  return Date.parse(referenceTimeUtc) - now > FUTURE_TOLERANCE_MS;
}

function validWeather(candidate: unknown, nowUtc: string): WeatherValues | null {
  if (validateNormalized('weather', candidate) !== null) return null;
  const v = candidate as WeatherValues;
  return isTooFarInFuture(v.observedAtUtc, nowUtc) ? null : v;
}
function validSeismic(candidate: unknown, nowUtc: string): SeismicValues | null {
  if (validateNormalized('seismic', candidate) !== null) return null;
  const v = candidate as SeismicValues;
  return isTooFarInFuture(v.generatedAtUtc, nowUtc) ? null : v;
}
function validSpecies(candidate: unknown, nowUtc: string): SpeciesValues | null {
  if (validateNormalized('species', candidate) !== null) return null;
  const v = candidate as SpeciesValues;
  return isTooFarInFuture(v.resolvedAtUtc, nowUtc) ? null : v;
}

function loadUnchecked(
  city: CityPreset,
  bundle: unknown,
  nowUtc: string,
): { slices: FeedSlices; manifestFetchedAtUtc: string | null } {
  // Stage 0: outer shape. Any failure makes the whole bundle unusable.
  if (!isRecord(bundle)) return { slices: emergencySlices(nowUtc), manifestFetchedAtUtc: null };
  const { weather, seismic, species, manifest } = bundle;
  if (!isRecord(weather) || !isRecord(seismic) || !Array.isArray(species) || !isRecord(manifest)) {
    return { slices: emergencySlices(nowUtc), manifestFetchedAtUtc: null };
  }

  // Stage 1: per-document content (weather city slice, seismic document).
  const cities = weather.cities;
  const weatherCandidate = isRecord(cities) && Object.hasOwn(cities, city.id) ? cities[city.id] : undefined;
  const weatherValues = validWeather(weatherCandidate, nowUtc);
  const seismicValues = validSeismic(seismic, nowUtc);

  // Stage 2: per-record. Invalid records are skipped; the first valid record
  // whose canonicalName equals the city's speciesName is used.
  let speciesValues: SpeciesValues | null = null;
  for (const record of species) {
    if (!isRecord(record) || record.canonicalName !== city.speciesName) continue;
    const ok = validSpecies(record, nowUtc);
    if (ok !== null) {
      speciesValues = ok;
      break;
    }
  }

  // Stage 3: manifest recording date.
  const fetched = manifest.fetchedAtUtc;
  const manifestFetchedAtUtc = isIso8601(fetched) ? fetched : null;

  return {
    slices: {
      weather: weatherValues
        ? { values: weatherValues, source: 'snapshot', referenceTimeUtc: weatherValues.observedAtUtc }
        : emergencyWeather(nowUtc),
      seismic: seismicValues
        ? { values: seismicValues, source: 'snapshot', referenceTimeUtc: seismicValues.generatedAtUtc }
        : emergencySeismic(nowUtc),
      species: speciesValues
        ? { values: speciesValues, source: 'snapshot', referenceTimeUtc: speciesValues.resolvedAtUtc }
        : emergencySpecies(nowUtc),
    },
    manifestFetchedAtUtc,
  };
}

export function loadSnapshot(
  city: CityPreset,
  bundle: SnapshotBundle,
  nowUtc: string,
): { slices: FeedSlices; manifestFetchedAtUtc: string | null } {
  // Totality guard: nothing above should throw (e.g. hostile getters or
  // proxies in a malformed bundle), but the contract is "never throws".
  try {
    return loadUnchecked(city, bundle, nowUtc);
  } catch {
    return { slices: emergencySlices(nowUtc), manifestFetchedAtUtc: null };
  }
}
