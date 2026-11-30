// Shared normalized validation step (Contract 2). One function used by every
// path: the fetchers, executeFeed, the snapshot loader and the refresh script.
// Returns null when the value is valid, otherwise a short reason string.

// Weather-code table (Contract 2, single definition). Body-plan generation
// (task 2.4) uses the same table.
export type BodyPlanClass = 'clear' | 'cloud' | 'fog' | 'rain' | 'snow' | 'thunderstorm';

const CODES_BY_CLASS: Record<BodyPlanClass, readonly number[]> = {
  clear: [0],
  cloud: [1, 2, 3],
  fog: [45, 48],
  rain: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82],
  snow: [71, 73, 75, 77, 85, 86],
  thunderstorm: [95, 96, 99],
};

export const WEATHER_CODE_CLASS: ReadonlyMap<number, BodyPlanClass> = new Map(
  (Object.entries(CODES_BY_CLASS) as [BodyPlanClass, readonly number[]][]).flatMap(([cls, codes]) =>
    codes.map((c): [number, BodyPlanClass] => [c, cls]),
  ),
);

const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function isIso8601(v: unknown): v is string {
  return typeof v === 'string' && ISO_8601.test(v) && !Number.isNaN(Date.parse(v));
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function validateWeather(v: Record<string, unknown>): string | null {
  for (const k of ['temperatureC', 'humidityPct', 'weatherCode', 'windSpeedKmh', 'windDirectionDeg', 'precipitationMm']) {
    if (!isFiniteNumber(v[k])) return `${k} must be a finite number`;
  }
  const temperatureC = v.temperatureC as number;
  const humidityPct = v.humidityPct as number;
  if (temperatureC < -90 || temperatureC > 60) return 'temperatureC out of range';
  if (humidityPct < 0 || humidityPct > 100) return 'humidityPct out of range';
  if ((v.windSpeedKmh as number) < 0) return 'windSpeedKmh must be >= 0';
  if ((v.precipitationMm as number) < 0) return 'precipitationMm must be >= 0';
  if (!WEATHER_CODE_CLASS.has(v.weatherCode as number)) return 'weatherCode not in weather-code table';
  if (!isIso8601(v.observedAtUtc)) return 'observedAtUtc must be ISO 8601';
  return null;
}

function validateSeismic(v: Record<string, unknown>): string | null {
  const { eventCount, maxMagnitude, anyTsunami } = v;
  if (!isFiniteNumber(eventCount) || !Number.isInteger(eventCount) || eventCount < 0) {
    return 'eventCount must be a non-negative integer';
  }
  if (maxMagnitude !== null && !isFiniteNumber(maxMagnitude)) return 'maxMagnitude must be a finite number or null';
  if (eventCount === 0 && maxMagnitude !== null) return 'eventCount 0 requires maxMagnitude null';
  if (eventCount > 0 && maxMagnitude === null) return 'eventCount > 0 requires maxMagnitude';
  if (typeof anyTsunami !== 'boolean') return 'anyTsunami must be boolean';
  if (!isIso8601(v.generatedAtUtc)) return 'generatedAtUtc must be ISO 8601';
  return null;
}

function validateSpecies(v: Record<string, unknown>): string | null {
  for (const k of ['scientificName', 'canonicalName', 'matchType']) {
    if (typeof v[k] !== 'string' || v[k] === '') return `${k} must be a non-empty string`;
  }
  if (!isFiniteNumber(v.usageKey)) return 'usageKey must be a finite number';
  for (const k of ['klass', 'family', 'phylum', 'genus']) {
    if (v[k] !== null && typeof v[k] !== 'string') return `${k} must be a string or null`;
  }
  if (!isIso8601(v.resolvedAtUtc)) return 'resolvedAtUtc must be ISO 8601 (non-null)';
  return null;
}

export type NormalizedKind = 'weather' | 'seismic' | 'species';

export function validateNormalized(kind: NormalizedKind, values: unknown): string | null {
  if (!isRecord(values)) return `${kind} values must be an object`;
  switch (kind) {
    case 'weather':
      return validateWeather(values);
    case 'seismic':
      return validateSeismic(values);
    case 'species':
      return validateSpecies(values);
  }
}

export function assertValidNormalized(kind: NormalizedKind, values: unknown): void {
  const reason = validateNormalized(kind, values);
  if (reason !== null) throw new Error(`invalid normalized ${kind}: ${reason}`);
}
