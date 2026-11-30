import type { CityPreset, WeatherValues } from '../../../app/src/types.ts';
import { fetchJson } from '../../../app/src/feeds/http.ts';
import { normalizeWeather } from '../../../app/src/feeds/weather.ts';
import { assertValidNormalized } from '../../../app/src/feeds/validate.ts';
import { CITIES } from '../../shared/cities.ts';
import { ToolFailure, type ToolDefinition } from '../../shared/server.ts';
import { assertSafeRunId, stageCandidate } from '../../shared/staging.ts';

// OPEN_METEO_BASE_URL lets contract tests point the server at a local stub.
const baseUrl = () => process.env.OPEN_METEO_BASE_URL ?? 'https://api.open-meteo.com';

async function fetchCityWeather(city: CityPreset): Promise<WeatherValues> {
  const params = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,precipitation',
    timezone: city.timezone,
  });
  const response = await fetchJson(`${baseUrl()}/v1/forecast?${params.toString()}`);
  const values = normalizeWeather(response, city.timezone);
  assertValidNormalized('weather', values);
  return values;
}

export const tools: ToolDefinition[] = [
  {
    name: 'get_current_weather',
    description: 'Fetch current Open-Meteo weather for a preset city and return normalized WeatherValues (observedAtUtc in UTC).',
    inputSchema: {
      type: 'object',
      properties: { cityId: { type: 'string', description: 'Preset city id (for example "tokyo")' } },
      required: ['cityId'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const city = CITIES.find((c) => c.id === args.cityId);
      if (!city) throw new ToolFailure(`unknown cityId: ${String(args.cityId)}`);
      return fetchCityWeather(city);
    },
  },
  {
    name: 'refresh_weather_snapshot',
    description:
      'Fetch all preset cities and stage a candidate weather.json ({ cities: { <cityId>: WeatherValues } }) ONLY under scripts/staging/<runId>/. If any city fails the candidate is rejected and the failed city ids are returned.',
    inputSchema: {
      type: 'object',
      properties: { runId: { type: 'string', description: 'Refresh run id (ISO timestamp) shared by all three refresh tools' } },
      required: ['runId'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const runId = assertSafeRunId(args.runId);
      const settled = await Promise.allSettled(CITIES.map((c) => fetchCityWeather(c)));
      const cities: Record<string, WeatherValues> = {};
      const failedCityIds: string[] = [];
      const errors: Record<string, string> = {};
      settled.forEach((r, i) => {
        const city = CITIES[i]!;
        if (r.status === 'fulfilled') cities[city.id] = r.value;
        else {
          failedCityIds.push(city.id);
          errors[city.id] = r.reason instanceof Error ? r.reason.message : String(r.reason);
        }
      });
      if (failedCityIds.length > 0) {
        throw new ToolFailure('candidate rejected: some cities failed', { failedCityIds, errors });
      }
      const fetchedAtUtc = new Date().toISOString();
      const stagedPath = stageCandidate(runId, 'weather.json', { cities });
      return { coveredCityIds: Object.keys(cities), fetchedAtUtc, stagedPath };
    },
  },
];
