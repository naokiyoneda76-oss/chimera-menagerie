// Canonical types (design.md, "types.ts (Canonical Types)"). Normalized value
// types match the Contract 2 snapshot schemas exactly.

// Feed normalized value types (Contract 2)
export interface WeatherValues {
  temperatureC: number;
  humidityPct: number;
  weatherCode: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  precipitationMm: number;
  observedAtUtc: string; // UTC ISO 8601
}

export interface SeismicValues {
  eventCount: number;
  maxMagnitude: number | null; // null for empty feed
  anyTsunami: boolean;
  generatedAtUtc: string; // UTC ISO 8601
}

export interface SpeciesValues {
  scientificName: string;
  canonicalName: string;
  usageKey: number;
  matchType: string;
  klass: string | null; // "class" is reserved; null when rank is missing
  family: string | null;
  phylum: string | null;
  genus: string | null;
  resolvedAtUtc: string; // instant of the species/match resolution (non-null)
}

// Intermediate type produced by normalizeSpecies (never reads a clock); same fields as SpeciesValues, resolvedAtUtc is ALWAYS null before stamping
export type SpeciesDraft = Omit<SpeciesValues, 'resolvedAtUtc'> & { resolvedAtUtc: null };

// The built-in emergency species constant (never resolved)
export type EmergencySpeciesValues = Omit<SpeciesValues, 'resolvedAtUtc'> & { resolvedAtUtc: null };

// Feed slice wrapper with source and reference time
export interface FeedSlice<T> {
  values: T;
  source: 'live' | 'snapshot' | 'emergency';
  referenceTimeUtc: string; // ISO 8601
}

// Feed slices bundle
export interface FeedSlices {
  weather: FeedSlice<WeatherValues>;
  seismic: FeedSlice<SeismicValues>;
  species: FeedSlice<SpeciesValues | EmergencySpeciesValues>;
}

// Snapshot bundle (Contract 2): the four parsed snapshot JSON documents
export interface SnapshotBundle {
  weather: { cities: Record<string, WeatherValues> };
  seismic: SeismicValues;
  species: SpeciesValues[];
  manifest: { bundle: string; schemaVersion: number; fetchedAtUtc: string; sources: { weather: string; seismic: string; species: string } };
}

// Health state (Contract 1)
export type HealthState = 'fresh' | 'stale' | 'emergency';

// Feed result (output of displayFromSnapshot and executeFeed)
export interface FeedResult {
  slices: FeedSlices;
  health: HealthState;
  cityId: string;
  model: CreatureModel;
  manifestFetchedAtUtc: string | null; // bundle recording date from loadSnapshot (display metadata)
}

// Creature model (output of generateCreature)
export interface CreatureModel {
  bodyPlan: 'smooth' | 'puffy' | 'blurred' | 'droplet' | 'crystalline' | 'jagged';
  bulk: number; // scale factor derived from temperature/humidity
  posture: 'upright' | 'neutral' | 'hunched'; // derived from temperature
  postureTiltDeg: number; // derived from wind direction
  mood: 'bright' | 'calm' | 'gloomy' | 'electric';
  limbs: {
    type: 'stubby' | 'long' | 'sails' | 'wings';
    count: number;
    sailCount: number;
  };
  pattern: 'plain' | 'speckles' | 'stripes';
  aura: {
    size: number;
    colorHeat: number; // 0-1 scale
    hasHalo: boolean; // tsunami flag
    tremorAmplitude: number;
  } | null; // null when seismic feed is empty
  headFamily: string; // taxonomic class or family/phylum fallback
  displayName: string; // genus + city label
  genus: string | null; // normalized (trimmed) genus, null when absent or blank; selects genus micro-features in the 3D head
  palettes: {
    body: { primary: string; secondary: string; accent: string }; // weather seed: body, limbs, pattern
    head: { primary: string; secondary: string; accent: string }; // species seed: head tones
    aura: { primary: string; secondary: string; accent: string }; // seismic seed: aura
  };
  specimenId: string; // integrated seed hash as hex string (display only, never influences shape/color)
}

// City preset
export interface CityPreset {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  timezone: string;
  speciesName: string; // fixed scientific name from seed list
}
