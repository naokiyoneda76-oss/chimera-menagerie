// Seed derivation (Contract 3). One independent u32 seed per feed, derived ONLY
// from that feed's quantized values. The integrated seed is a specimen ID
// string only and never influences shape or color.
import type { EmergencySpeciesValues, FeedSlices, SeismicValues, SpeciesValues, WeatherValues } from '../types.ts';

// FNV-1a (32-bit) over a string's UTF-16 code units.
export function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// Mulberry32 seeded PRNG: returns values in [0, 1). No Math.random anywhere.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Quantization (Contract 3) ---

export interface QuantizedWeather {
  weatherCode: number;
  temperatureC: number; // nearest 1 degree C
  humidityPct: number; // nearest 10%
  windBucket: 0 | 1 | 2 | 3; // [0,10), [10,30), [30,60), [60,inf)
  windSector: number; // 0..7, 45-degree sectors centered on N, NE, E, ...
  precipBucket: 0 | 1 | 2; // none (0), light (0 < p <= 2), heavy (p > 2)
}

export interface QuantizedSeismic {
  magnitudeTenths: number; // maxMagnitude rounded to 0.1 as integer tenths; null is the -1 sentinel
  countBucket: 0 | 1 | 2 | 3 | 4; // 0, 1-5, 6-10, 11-20, 21+
  anyTsunami: boolean;
}

// Math.round(-0.4) is -0; normalize so identical buckets stringify identically.
const norm = (n: number): number => (n === 0 ? 0 : n);

export function quantizeWeather(w: WeatherValues): QuantizedWeather {
  const wind = w.windSpeedKmh;
  const windBucket = wind >= 60 ? 3 : wind >= 30 ? 2 : wind >= 10 ? 1 : 0;
  const deg = ((w.windDirectionDeg % 360) + 360) % 360;
  const p = w.precipitationMm;
  return {
    weatherCode: w.weatherCode,
    temperatureC: norm(Math.round(w.temperatureC)),
    humidityPct: norm(Math.round(w.humidityPct / 10) * 10),
    windBucket,
    windSector: Math.floor((deg + 22.5) / 45) % 8,
    precipBucket: p > 2 ? 2 : p > 0 ? 1 : 0,
  };
}

export function quantizeSeismic(s: SeismicValues): QuantizedSeismic {
  const c = s.eventCount;
  return {
    magnitudeTenths: s.maxMagnitude === null ? -1 : norm(Math.round(s.maxMagnitude * 10)),
    countBucket: c >= 21 ? 4 : c >= 11 ? 3 : c >= 6 ? 2 : c >= 1 ? 1 : 0,
    anyTsunami: s.anyTsunami,
  };
}

export function quantizeSpecies(sp: SpeciesValues | EmergencySpeciesValues): { usageKey: number; nameHash: number } {
  return { usageKey: sp.usageKey, nameHash: fnv1a(sp.canonicalName) };
}

const weatherKey = (q: QuantizedWeather): string =>
  `weather|${q.weatherCode}|${q.temperatureC}|${q.humidityPct}|${q.windBucket}|${q.windSector}|${q.precipBucket}`;
const seismicKey = (q: QuantizedSeismic): string =>
  `seismic|${q.magnitudeTenths}|${q.countBucket}|${q.anyTsunami ? 1 : 0}`;
const speciesKey = (q: { usageKey: number; nameHash: number }): string => `species|${q.usageKey}|${q.nameHash}`;

export function deriveWeatherSeed(values: WeatherValues): number {
  return fnv1a(weatherKey(quantizeWeather(values)));
}

export function deriveSeismicSeed(values: SeismicValues): number {
  return fnv1a(seismicKey(quantizeSeismic(values)));
}

export function deriveSpeciesSeed(values: SpeciesValues | EmergencySpeciesValues): number {
  return fnv1a(speciesKey(quantizeSpecies(values)));
}

// Specimen ID only (hex string). Never used for shape or color.
export function deriveIntegratedSeed(slices: FeedSlices): string {
  const key = [
    weatherKey(quantizeWeather(slices.weather.values)),
    seismicKey(quantizeSeismic(slices.seismic.values)),
    speciesKey(quantizeSpecies(slices.species.values)),
  ].join('/');
  return fnv1a(key).toString(16).padStart(8, '0');
}
