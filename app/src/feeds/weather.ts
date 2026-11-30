import type { CityPreset, WeatherValues } from '../types.ts';
import { fetchJson } from './http.ts';
import { assertValidNormalized, WEATHER_CODE_CLASS } from './validate.ts';

const REQUIRED = [
  'temperature_2m',
  'relative_humidity_2m',
  'weather_code',
  'wind_speed_10m',
  'wind_direction_10m',
] as const;

const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

// Open-Meteo current.time is local time with no offset; convert to a UTC instant.
function localTimeToUtc(time: unknown, utcOffsetSeconds: number): string {
  const m = typeof time === 'string' ? LOCAL_TIME.exec(time) : null;
  if (!m) throw new Error('unparseable weather timestamp');
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const local = Date.UTC(y, mo - 1, d, h, mi);
  // Reject out-of-range components that Date.UTC would silently roll over.
  if (Number.isNaN(local) || new Date(local).toISOString().slice(0, 16) !== time) {
    throw new Error('unparseable weather timestamp');
  }
  const date = new Date(local - utcOffsetSeconds * 1000);
  return date.toISOString();
}

// RAW payload rules: missing/mistyped fields, unknown weather_code, non-finite
// numbers and unparseable timestamps all throw. `timezone` is the requested
// timezone; the conversion itself uses the response's utc_offset_seconds.
export function normalizeWeather(response: any, _timezone: string): WeatherValues {
  const current = response?.current;
  if (typeof current !== 'object' || current === null) throw new Error('weather payload missing current');
  const offset = response.utc_offset_seconds;
  if (typeof offset !== 'number' || !Number.isFinite(offset)) throw new Error('weather payload missing utc_offset_seconds');
  for (const k of REQUIRED) {
    if (typeof current[k] !== 'number' || !Number.isFinite(current[k])) {
      throw new Error(`weather payload field ${k} missing or not a finite number`);
    }
  }
  let precipitationMm = 0; // optional: a missing precipitation is not an error
  if (current.precipitation !== undefined && current.precipitation !== null) {
    if (typeof current.precipitation !== 'number' || !Number.isFinite(current.precipitation)) {
      throw new Error('weather payload field precipitation is not a finite number');
    }
    precipitationMm = current.precipitation;
  }
  if (!WEATHER_CODE_CLASS.has(current.weather_code)) throw new Error('unknown weather_code');
  return {
    temperatureC: current.temperature_2m,
    humidityPct: current.relative_humidity_2m,
    weatherCode: current.weather_code,
    windSpeedKmh: current.wind_speed_10m,
    windDirectionDeg: current.wind_direction_10m,
    precipitationMm,
    observedAtUtc: localTimeToUtc(current.time, offset),
  };
}

export async function fetchWeather(city: CityPreset): Promise<WeatherValues> {
  const params = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,precipitation',
    timezone: city.timezone,
  });
  const response = await fetchJson(`https://api.open-meteo.com/v1/forecast?${params.toString()}`);
  const values = normalizeWeather(response, city.timezone);
  assertValidNormalized('weather', values);
  return values;
}
