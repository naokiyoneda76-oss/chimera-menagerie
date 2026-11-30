// Contract tests (task 6.5): boot each server from .kiro/settings/mcp.json, check
// tools/list names and input schemas against tech.md, and call every tool with the
// external APIs replaced by a local HTTP stub.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { CITIES as APP_CITIES } from '../../app/src/data/cities.ts';
import { CITIES as MCP_CITIES } from '../shared/cities.ts';
import { SPECIES_SEED_LIST } from '../../app/src/data/species-seed-list.ts';
import { validateNormalized } from '../../app/src/feeds/validate.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const mcpConfig = JSON.parse(readFileSync(join(REPO_ROOT, '.kiro', 'settings', 'mcp.json'), 'utf8'));

// ---- external API stub -------------------------------------------------------
const stub = {
  failCityLatitudes: new Set<string>(),
  seismic: 'normal' as 'normal' | 'empty' | 'http500' | 'malformed',
  gbifOverrides: new Map<string, unknown>(), // name -> response body (or 'http500')
  gbifRequests: 0,
};

function weatherBody() {
  return {
    utc_offset_seconds: 32400,
    current: {
      time: '2026-12-01T09:00',
      temperature_2m: 12.5,
      relative_humidity_2m: 60,
      weather_code: 3,
      wind_speed_10m: 8.2,
      wind_direction_10m: 270,
      precipitation: 0,
    },
  };
}

function seismicBody() {
  return {
    metadata: { generated: Date.parse('2026-12-01T00:00:00Z') },
    features: [
      { properties: { mag: 4.7, tsunami: 0 } },
      { properties: { mag: 6.1, tsunami: 1 } },
    ],
  };
}

function gbifBody(name: string) {
  const genus = name.split(' ')[0];
  const body: Record<string, unknown> = {
    usageKey: 1000 + name.length,
    scientificName: `${name} Linnaeus, 1758`,
    canonicalName: name,
    matchType: 'EXACT',
    phylum: 'Chordata',
    class: 'Mammalia',
    family: 'Fam',
    genus,
  };
  if (name === 'Hippocampus kuda') delete body.class; // real GBIF omits the class rank
  return body;
}

let stubServer: Server;
let stubUrl = '';

before(async () => {
  stubServer = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/v1/forecast') {
      if (stub.failCityLatitudes.has(url.searchParams.get('latitude') ?? '')) return send(500, { error: 'boom' });
      return send(200, weatherBody());
    }
    if (url.pathname === '/usgs') {
      if (stub.seismic === 'http500') return send(500, {});
      if (stub.seismic === 'malformed') return send(200, { nope: true });
      if (stub.seismic === 'empty') return send(200, { metadata: { generated: Date.parse('2026-12-01T00:00:00Z') }, features: [] });
      return send(200, seismicBody());
    }
    if (url.pathname === '/v1/species/match') {
      stub.gbifRequests++;
      const name = url.searchParams.get('name') ?? '';
      const override = stub.gbifOverrides.get(name);
      if (override === 'http500') return send(500, {});
      if (override !== undefined) return send(200, override);
      return send(200, gbifBody(name));
    }
    send(404, {});
  });
  await new Promise<void>((r) => stubServer.listen(0, '127.0.0.1', r));
  const addr = stubServer.address();
  stubUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
after(() => new Promise<void>((r) => stubServer.close(() => r())));

// ---- stdio MCP client ---------------------------------------------------------
class McpClient {
  child: ChildProcessWithoutNullStreams;
  nextId = 1;
  waiters = new Map<number, (m: any) => void>();

  constructor(serverKey: string, env: Record<string, string>) {
    const cfg = mcpConfig.mcpServers[serverKey];
    this.child = spawn(cfg.command, cfg.args, { cwd: REPO_ROOT, env: { ...process.env, ...cfg.env, ...env } });
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const msg = JSON.parse(line);
      this.waiters.get(msg.id)?.(msg);
    });
  }
  request(method: string, params?: unknown): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolveMsg) => {
      this.waiters.set(id, resolveMsg);
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }
  notify(method: string) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
  }
  async init() {
    const r = await this.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    this.notify('notifications/initialized');
    return r;
  }
  async call(name: string, args: Record<string, unknown>): Promise<{ isError: boolean; body: any }> {
    const r = await this.request('tools/call', { name, arguments: args });
    assert.ok(r.result, `no result for ${name}: ${JSON.stringify(r)}`);
    return { isError: r.result.isError === true, body: JSON.parse(r.result.content[0].text) };
  }
  close() {
    this.child.stdin.end();
  }
}

async function withServer<T>(serverKey: string, stagingRoot: string, fn: (c: McpClient) => Promise<T>): Promise<T> {
  const client = new McpClient(serverKey, {
    OPEN_METEO_BASE_URL: stubUrl,
    USGS_FEED_URL: `${stubUrl}/usgs`,
    GBIF_BASE_URL: stubUrl,
    CHIMERA_STAGING_ROOT: stagingRoot,
  });
  try {
    await client.init();
    return await fn(client);
  } finally {
    client.close();
  }
}

function tmpStaging(): string {
  return mkdtempSync(join(tmpdir(), 'chimera-staging-'));
}

const RUN_ID = '2026-12-01T00:00:00.000Z';

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true }).map(String).sort();
}

// ---- tests ----------------------------------------------------------------------
describe('mcp.json wiring and shared data', () => {
  it('references the three servers', () => {
    assert.deepEqual(Object.keys(mcpConfig.mcpServers).sort(), ['seismic-mcp', 'species-mcp', 'weather-mcp']);
  });
  it('the server CITIES copy equals app CITIES', () => {
    assert.deepEqual(MCP_CITIES, APP_CITIES);
  });
});

describe('tools/list matches tech.md', () => {
  const expected: Record<string, Record<string, string[]>> = {
    'weather-mcp': { get_current_weather: ['cityId'], refresh_weather_snapshot: ['runId'] },
    'seismic-mcp': { get_seismic_summary: [], refresh_seismic_snapshot: ['runId'] },
    'species-mcp': { resolve_species: ['scientificName'], validate_species_seed_list: [], refresh_species_snapshot: ['runId'] },
  };
  for (const [serverKey, tools] of Object.entries(expected)) {
    it(serverKey, async () => {
      await withServer(serverKey, tmpStaging(), async (c) => {
        const r = await c.request('tools/list');
        const listed = r.result.tools as any[];
        assert.deepEqual(listed.map((t) => t.name).sort(), Object.keys(tools).sort());
        for (const t of listed) {
          assert.equal(t.inputSchema.type, 'object');
          assert.deepEqual([...t.inputSchema.required].sort(), tools[t.name]);
          assert.deepEqual(Object.keys(t.inputSchema.properties).sort(), tools[t.name]);
          for (const p of Object.values<any>(t.inputSchema.properties)) assert.equal(p.type, 'string');
        }
      });
    });
  }
  it('initialize reports the server name', async () => {
    const client = new McpClient('weather-mcp', {});
    try {
      const r = await client.init();
      assert.equal(r.result.serverInfo.name, 'weather-mcp');
      assert.ok(r.result.capabilities.tools);
    } finally {
      client.close();
    }
  });
});

describe('weather-mcp', () => {
  it('get_current_weather returns normalized WeatherValues in UTC', async () => {
    await withServer('weather-mcp', tmpStaging(), async (c) => {
      const r = await c.call('get_current_weather', { cityId: 'tokyo' });
      assert.equal(r.isError, false);
      assert.equal(validateNormalized('weather', r.body), null);
      assert.equal(r.body.observedAtUtc, '2026-12-01T00:00:00.000Z'); // 09:00 local at +09:00
      assert.equal(r.body.temperatureC, 12.5);
    });
  });
  it('unknown cityId is an explicit error', async () => {
    await withServer('weather-mcp', tmpStaging(), async (c) => {
      const r = await c.call('get_current_weather', { cityId: 'atlantis' });
      assert.equal(r.isError, true);
      assert.match(r.body.error, /unknown cityId/);
    });
  });
  it('missing required argument is an error', async () => {
    await withServer('weather-mcp', tmpStaging(), async (c) => {
      const r = await c.call('get_current_weather', {});
      assert.equal(r.isError, true);
    });
  });
  it('refresh_weather_snapshot stages all cities only under scripts/staging/<runId>/', async () => {
    const root = tmpStaging();
    await withServer('weather-mcp', root, async (c) => {
      const r = await c.call('refresh_weather_snapshot', { runId: RUN_ID });
      assert.equal(r.isError, false);
      assert.deepEqual([...r.body.coveredCityIds].sort(), APP_CITIES.map((x) => x.id).sort());
      assert.equal(typeof r.body.fetchedAtUtc, 'string');
      assert.deepEqual(filesUnder(root), [RUN_ID, `${RUN_ID}/weather.json`]);
      const staged = JSON.parse(readFileSync(join(root, RUN_ID, 'weather.json'), 'utf8'));
      assert.deepEqual(Object.keys(staged), ['cities']);
      assert.deepEqual(Object.keys(staged.cities).sort(), APP_CITIES.map((x) => x.id).sort());
      for (const v of Object.values(staged.cities)) assert.equal(validateNormalized('weather', v), null);
    });
    rmSync(root, { recursive: true, force: true });
  });
  it('partial city failure rejects the candidate and returns failed city ids', async () => {
    const root = tmpStaging();
    stub.failCityLatitudes.add(String(APP_CITIES.find((x) => x.id === 'naha')!.latitude));
    try {
      await withServer('weather-mcp', root, async (c) => {
        const r = await c.call('refresh_weather_snapshot', { runId: RUN_ID });
        assert.equal(r.isError, true);
        assert.deepEqual(r.body.failedCityIds, ['naha']);
        assert.deepEqual(filesUnder(root), []);
      });
    } finally {
      stub.failCityLatitudes.clear();
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('rejects unsafe runIds and writes nothing', async () => {
    const root = tmpStaging();
    await withServer('weather-mcp', root, async (c) => {
      for (const bad of ['../evil', 'a/b', '..', 'previous', '/abs']) {
        const r = await c.call('refresh_weather_snapshot', { runId: bad });
        assert.equal(r.isError, true, bad);
      }
      assert.deepEqual(filesUnder(root), []);
    });
    rmSync(root, { recursive: true, force: true });
  });
});

describe('seismic-mcp', () => {
  it('get_seismic_summary aggregates the feed', async () => {
    await withServer('seismic-mcp', tmpStaging(), async (c) => {
      const r = await c.call('get_seismic_summary', {});
      assert.equal(r.isError, false);
      assert.deepEqual(r.body, { eventCount: 2, maxMagnitude: 6.1, anyTsunami: true, generatedAtUtc: '2026-12-01T00:00:00.000Z' });
    });
  });
  it('an empty feed is a success', async () => {
    stub.seismic = 'empty';
    try {
      await withServer('seismic-mcp', tmpStaging(), async (c) => {
        const r = await c.call('get_seismic_summary', {});
        assert.equal(r.isError, false);
        assert.equal(r.body.eventCount, 0);
        assert.equal(r.body.maxMagnitude, null);
        assert.equal(r.body.anyTsunami, false);
      });
    } finally {
      stub.seismic = 'normal';
    }
  });
  for (const mode of ['http500', 'malformed'] as const) {
    it(`${mode} is a failure for both tools and stages nothing`, async () => {
      const root = tmpStaging();
      stub.seismic = mode;
      try {
        await withServer('seismic-mcp', root, async (c) => {
          assert.equal((await c.call('get_seismic_summary', {})).isError, true);
          assert.equal((await c.call('refresh_seismic_snapshot', { runId: RUN_ID })).isError, true);
          assert.deepEqual(filesUnder(root), []);
        });
      } finally {
        stub.seismic = 'normal';
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
  it('refresh_seismic_snapshot stages seismic.json only under the runId directory', async () => {
    const root = tmpStaging();
    await withServer('seismic-mcp', root, async (c) => {
      const r = await c.call('refresh_seismic_snapshot', { runId: RUN_ID });
      assert.equal(r.isError, false);
      assert.equal(r.body.featureCount, 2);
      assert.equal(r.body.generatedAtUtc, '2026-12-01T00:00:00.000Z');
      assert.deepEqual(filesUnder(root), [RUN_ID, `${RUN_ID}/seismic.json`]);
      const staged = JSON.parse(readFileSync(join(root, RUN_ID, 'seismic.json'), 'utf8'));
      assert.equal(validateNormalized('seismic', staged), null);
    });
    rmSync(root, { recursive: true, force: true });
  });
});

describe('species-mcp', () => {
  it('resolve_species returns values, matchType and fallbackChain', async () => {
    await withServer('species-mcp', tmpStaging(), async (c) => {
      const r = await c.call('resolve_species', { scientificName: 'Corvus corax' });
      assert.equal(r.isError, false);
      assert.equal(r.body.matchType, 'EXACT');
      assert.equal(validateNormalized('species', r.body.values), null);
      assert.equal(r.body.values.klass, 'Mammalia');
      assert.deepEqual(r.body.fallbackChain, ['class']);
    });
  });
  it('a missing class rank gives klass null and a fallback chain', async () => {
    await withServer('species-mcp', tmpStaging(), async (c) => {
      const r = await c.call('resolve_species', { scientificName: 'Hippocampus kuda' });
      assert.equal(r.isError, false);
      assert.equal(r.body.values.klass, null);
      assert.deepEqual(r.body.fallbackChain, ['class', 'family']);
    });
  });
  it('no match and HTTP errors are failures', async () => {
    stub.gbifOverrides.set('Nonexistent name', { matchType: 'NONE' });
    stub.gbifOverrides.set('Broken name', 'http500');
    try {
      await withServer('species-mcp', tmpStaging(), async (c) => {
        assert.equal((await c.call('resolve_species', { scientificName: 'Nonexistent name' })).isError, true);
        assert.equal((await c.call('resolve_species', { scientificName: 'Broken name' })).isError, true);
      });
    } finally {
      stub.gbifOverrides.clear();
    }
  });
  it('validate_species_seed_list passes when all 22 names are EXACT and writes nothing', async () => {
    const root = tmpStaging();
    await withServer('species-mcp', root, async (c) => {
      const r = await c.call('validate_species_seed_list', {});
      assert.equal(r.isError, false);
      assert.equal(r.body.total, 22);
      assert.equal(r.body.exact, 22);
      assert.equal(r.body.results.length, 22);
      assert.deepEqual(r.body.results.map((x: any) => x.name), SPECIES_SEED_LIST);
      for (const x of r.body.results) {
        assert.equal(x.matchType, 'EXACT');
        assert.equal(typeof x.usageKey, 'number');
      }
      assert.deepEqual(filesUnder(root), []);
    });
    rmSync(root, { recursive: true, force: true });
  });
  it('a non-EXACT name fails validation and refresh stages nothing', async () => {
    const root = tmpStaging();
    stub.gbifOverrides.set('Canis lupus', { ...gbifBody('Canis lupus'), matchType: 'FUZZY' });
    try {
      await withServer('species-mcp', root, async (c) => {
        const v = await c.call('validate_species_seed_list', {});
        assert.equal(v.isError, true);
        assert.equal(v.body.total, 22);
        assert.equal(v.body.exact, 21);
        const bad = v.body.results.find((x: any) => x.name === 'Canis lupus');
        assert.equal(bad.matchType, 'FUZZY');
        assert.match(bad.failure, /EXACT/);
        const r = await c.call('refresh_species_snapshot', { runId: RUN_ID });
        assert.equal(r.isError, true);
        assert.deepEqual(filesUnder(root), []);
      });
    } finally {
      stub.gbifOverrides.clear();
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('refresh_species_snapshot stages 22 records with per-name resolvedAtUtc, one fetch per name', async () => {
    const root = tmpStaging();
    await withServer('species-mcp', root, async (c) => {
      stub.gbifRequests = 0;
      const r = await c.call('refresh_species_snapshot', { runId: RUN_ID });
      assert.equal(r.isError, false);
      assert.equal(stub.gbifRequests, 22); // validation results are reused, no double fetching
      assert.equal(r.body.exact, 22);
      assert.deepEqual(filesUnder(root), [RUN_ID, `${RUN_ID}/species.json`]);
      const staged = JSON.parse(readFileSync(join(root, RUN_ID, 'species.json'), 'utf8'));
      assert.equal(staged.length, 22);
      assert.deepEqual(staged.map((x: any) => x.canonicalName), SPECIES_SEED_LIST);
      for (const rec of staged) {
        assert.equal(validateNormalized('species', rec), null);
        assert.equal(rec.matchType, 'EXACT');
      }
    });
    rmSync(root, { recursive: true, force: true });
  });
});
