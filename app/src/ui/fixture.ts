import type { CareLoopController } from '../care/controller.ts';
import type { executeFeed as ExecuteFeed } from '../care/feed.ts';
import { loadSnapshot } from '../care/snapshot.ts';
import { evaluateHealth } from '../care/state.ts';
import { resolveSpecies } from '../feeds/species.ts';
import { generateCreature } from '../creature/generate.ts';
import type { FeedSlice, FeedSlices, SnapshotBundle, SpeciesValues } from '../types.ts';
import weatherJson from '../data/snapshots-test/weather.json' with { type: 'json' };
import seismicJson from '../data/snapshots-test/seismic.json' with { type: 'json' };
import speciesJson from '../data/snapshots-test/species.json' with { type: 'json' };
import manifestJson from '../data/snapshots-test/manifest.json' with { type: 'json' };

// TEST-BUILD ONLY (VITE_FIXTURE=1, page opened with ?fixture=1). main.ts imports
// this module dynamically behind a build-time constant, so the production build
// contains none of it: no fixture bundle, no offset provider, no test panel.

const PANEL_CSS = `
.fixture-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px dashed var(--muted);
  border-radius: 6px;
  font-size: 0.85rem;
}

.fixture-panel h2 {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
}

.fixture-panel button {
  padding: 4px 14px;
  font-size: 0.9rem;
}

.fixture-panel input {
  width: 6em;
}
`;

export const FIXTURE_BUNDLE = {
  weather: weatherJson,
  seismic: seismicJson,
  species: speciesJson,
  manifest: manifestJson,
} as unknown as SnapshotBundle;

// Runs the production species path (GBIF match response -> normalizeSpecies ->
// resolveSpecies) against a stubbed GBIF endpoint; resolvedAtUtc comes from nowProvider.
async function resolveSpeciesStubbed(
  name: string,
  bundle: SnapshotBundle,
  nowProvider: () => string,
  fail: boolean,
): Promise<SpeciesValues> {
  const recorded = bundle.species.find((s) => s.canonicalName === name || s.scientificName === name);
  const match = {
    scientificName: recorded?.scientificName ?? name,
    canonicalName: recorded?.canonicalName ?? name,
    usageKey: recorded?.usageKey ?? 1,
    matchType: 'EXACT',
    class: recorded?.klass ?? undefined,
    family: recorded?.family ?? undefined,
    phylum: recorded?.phylum ?? undefined,
    genus: recorded?.genus ?? undefined,
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    if (String(input).startsWith('https://api.gbif.org/v1/species/match')) {
      return fail ? new Response('{}', { status: 500 }) : new Response(JSON.stringify(match), { status: 200 });
    }
    return realFetch(input as never, init as never);
  }) as typeof fetch;
  try {
    return await resolveSpecies(name, nowProvider);
  } finally {
    globalThis.fetch = realFetch;
  }
}

export type FeedOutcome = 'all-live' | 'weather-fails' | 'seismic-fails' | 'species-fails';

export interface Fixture {
  bundle: SnapshotBundle;
  nowUtc: () => string;
  executeFeed: typeof ExecuteFeed;
  mountPanel: (controller: CareLoopController) => void;
}

export function createFixture(): Fixture {
  let offsetMinutes = 0;
  let outcome: FeedOutcome = 'all-live';
  const nowUtc = (): string => new Date(Date.now() + offsetMinutes * 60_000).toISOString();

  // Stubbed Feed: the chosen outcome decides which parts come back live (stamped
  // with the single sampled instant); a failed part falls back to its snapshot slice.
  const executeFeed: typeof ExecuteFeed = async (city, bundle, nowProvider) => {
    const sampledNow = nowProvider();
    const fallback = loadSnapshot(city, bundle, sampledNow);
    const weatherValues = bundle.weather.cities[city.id];
    const speciesResult = await Promise.allSettled([
      resolveSpeciesStubbed(city.speciesName, bundle, nowProvider, outcome === 'species-fails'),
    ]);
    const live = <T>(values: T, referenceTimeUtc: string): FeedSlice<T> => ({ values, source: 'live', referenceTimeUtc });

    const slices: FeedSlices = {
      weather:
        outcome === 'weather-fails' || weatherValues === undefined
          ? fallback.slices.weather
          : live({ ...weatherValues, observedAtUtc: sampledNow }, sampledNow),
      seismic:
        outcome === 'seismic-fails'
          ? fallback.slices.seismic
          : live({ ...bundle.seismic, generatedAtUtc: sampledNow }, sampledNow),
      species:
        speciesResult[0].status === 'fulfilled'
          ? live(speciesResult[0].value, speciesResult[0].value.resolvedAtUtc as string)
          : fallback.slices.species,
    };
    return {
      slices,
      health: evaluateHealth(slices, sampledNow),
      cityId: city.id,
      model: generateCreature(slices, city),
      manifestFetchedAtUtc: fallback.manifestFetchedAtUtc,
    };
  };

  const mountPanel = (controller: CareLoopController): void => {
    // The host element and its styles are created here, so the production page
    // template and stylesheet carry no trace of the test panel.
    const host = document.createElement('div');
    host.id = 'fixture-host';
    const footer = document.querySelector('.footer');
    if (footer !== null && footer.parentNode !== null) footer.parentNode.insertBefore(host, footer);
    else document.body.appendChild(host);
    const style = document.createElement('style');
    style.textContent = PANEL_CSS;
    document.head.appendChild(style);

    const panel = document.createElement('section');
    panel.className = 'fixture-panel';
    panel.setAttribute('data-testid', 'fixture-panel');

    const title = document.createElement('h2');
    title.textContent = 'Test panel (fixture mode)';

    const offsetLabel = document.createElement('label');
    offsetLabel.textContent = 'Clock offset (minutes) ';
    const offsetInput = document.createElement('input');
    offsetInput.type = 'number';
    offsetInput.value = '0';
    offsetInput.id = 'fixture-offset';
    offsetLabel.appendChild(offsetInput);

    const apply = document.createElement('button');
    apply.type = 'button';
    apply.id = 'fixture-apply';
    apply.textContent = 'Apply';
    apply.addEventListener('click', () => {
      const v = Number(offsetInput.value);
      offsetMinutes = Number.isFinite(v) ? v : 0;
      controller.reevaluateNow(); // no-op while a Feed is in progress
    });

    const outcomeLabel = document.createElement('label');
    outcomeLabel.textContent = 'Next Feed outcome ';
    const select = document.createElement('select');
    select.id = 'fixture-outcome';
    for (const o of ['all-live', 'weather-fails', 'seismic-fails', 'species-fails'] as const) {
      const opt = document.createElement('option');
      opt.value = o;
      opt.textContent = o;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      outcome = select.value as FeedOutcome;
    });
    outcomeLabel.appendChild(select);

    panel.append(title, offsetLabel, apply, outcomeLabel);
    host.appendChild(panel);
  };

  return { bundle: FIXTURE_BUNDLE, nowUtc, executeFeed, mountPanel };
}
