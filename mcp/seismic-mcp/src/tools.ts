import type { SeismicValues } from '../../../app/src/types.ts';
import { fetchJson } from '../../../app/src/feeds/http.ts';
import { normalizeSeismic } from '../../../app/src/feeds/seismic.ts';
import { assertValidNormalized } from '../../../app/src/feeds/validate.ts';
import type { ToolDefinition } from '../../shared/server.ts';
import { assertSafeRunId, stageCandidate } from '../../shared/staging.ts';

// USGS_FEED_URL lets contract tests point the server at a local stub.
const feedUrl = () =>
  process.env.USGS_FEED_URL ?? 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson';

async function fetchSeismicValues(): Promise<SeismicValues> {
  const response = await fetchJson(feedUrl());
  const values = normalizeSeismic(response);
  assertValidNormalized('seismic', values);
  return values;
}

export const tools: ToolDefinition[] = [
  {
    name: 'get_seismic_summary',
    description: 'Fetch the USGS M4.5+ past-day feed and return normalized SeismicValues. An empty feed is a success (eventCount 0, maxMagnitude null).',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    handler: async () => fetchSeismicValues(),
  },
  {
    name: 'refresh_seismic_snapshot',
    description: 'Fetch and aggregate the same feed and stage a candidate seismic.json (a SeismicValues object) ONLY under scripts/staging/<runId>/.',
    inputSchema: {
      type: 'object',
      properties: { runId: { type: 'string', description: 'Refresh run id (ISO timestamp) shared by all three refresh tools' } },
      required: ['runId'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const runId = assertSafeRunId(args.runId);
      const values = await fetchSeismicValues();
      const stagedPath = stageCandidate(runId, 'seismic.json', values);
      return { featureCount: values.eventCount, generatedAtUtc: values.generatedAtUtc, stagedPath };
    },
  },
];
