import type { EmergencySpeciesValues, SeismicValues, WeatherValues } from '../types.ts';

// Built-in emergency constants (Contract 2 / task 4.1). Used when a snapshot
// slice is missing or invalid. Timestamps that must be "set at substitution
// time" are placeholders here; the loader replaces them with its nowUtc.
export const EMERGENCY_FEED_VALUES: {
  weather: WeatherValues;
  seismic: SeismicValues;
  species: EmergencySpeciesValues;
} = {
  weather: {
    temperatureC: 15,
    humidityPct: 50,
    weatherCode: 1,
    windSpeedKmh: 5,
    windDirectionDeg: 0,
    precipitationMm: 0,
    observedAtUtc: '1970-01-01T00:00:00Z', // set at substitution time
  },
  seismic: {
    eventCount: 0,
    maxMagnitude: null,
    anyTsunami: false,
    generatedAtUtc: '1970-01-01T00:00:00Z', // set at substitution time
  },
  species: {
    scientificName: 'Felis catus',
    canonicalName: 'Felis catus',
    usageKey: 2435099,
    matchType: 'EMERGENCY',
    klass: 'Mammalia',
    family: 'Felidae',
    phylum: 'Chordata',
    genus: 'Felis',
    resolvedAtUtc: null,
  },
};
