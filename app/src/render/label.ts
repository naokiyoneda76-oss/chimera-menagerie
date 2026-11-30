import type { FeedResult, FeedSlice } from '../types.ts';
import { escapeHtml } from './escape.ts';

// Specimen label (museum tag). Every externally sourced string is HTML-escaped.

const PLACEHOLDER = 'built-in placeholder data';

function sourceNote(slice: FeedSlice<unknown>, manifestFetchedAtUtc: string | null): string {
  if (slice.source === 'emergency') return `source: emergency (${PLACEHOLDER})`;
  if (slice.source === 'snapshot') {
    const date = manifestFetchedAtUtc === null ? 'recording date unavailable' : `recorded ${escapeHtml(manifestFetchedAtUtc)}`;
    return `source: snapshot (${date})`;
  }
  return 'source: live';
}

function row(part: string, provenance: string, source: string, time: string | null): string {
  const t = time === null ? '' : `<span class="label-time">${time}</span>`;
  return `<li class="label-row"><span class="label-part">${part}</span> <span class="label-from">${provenance}</span> <span class="label-source">${source}</span>${t}</li>`;
}

export function renderSpecimenLabel(result: FeedResult): string {
  const { slices, model, manifestFetchedAtUtc } = result;
  const { weather, seismic, species } = slices;
  const rows: string[] = [];

  rows.push(
    row(
      'body / mood / limbs / pattern',
      'from the city\'s weather (Open-Meteo)',
      sourceNote(weather, manifestFetchedAtUtc),
      weather.source === 'emergency' ? null : `model valid time: ${escapeHtml(weather.values.observedAtUtc)}`,
    ),
  );
  rows.push(
    row(
      'aura / tremor',
      'from earthquakes (USGS)',
      sourceNote(seismic, manifestFetchedAtUtc),
      seismic.source === 'emergency' ? null : `feed generated: ${escapeHtml(seismic.values.generatedAtUtc)}`,
    ),
  );

  const sp = species.values;
  const resolvedAt = species.source === 'emergency' ? null : sp.resolvedAtUtc;
  rows.push(
    row(
      'head / name',
      `from the resolved species (GBIF): <em>${escapeHtml(sp.scientificName)}</em>`,
      sourceNote(species, manifestFetchedAtUtc),
      resolvedAt === null ? null : `time since resolution, resolved: ${escapeHtml(resolvedAt)}`,
    ),
  );

  const anySnapshot = [weather, seismic, species].some((s) => s.source === 'snapshot');
  const anyEmergency = [weather, seismic, species].some((s) => s.source === 'emergency');
  const notes: string[] = [];
  // A null recording date is always stated as unavailable, including when an unusable bundle left only emergency slices (Contract 2).
  if (anySnapshot || (anyEmergency && manifestFetchedAtUtc === null)) {
    notes.push(
      manifestFetchedAtUtc === null
        ? 'Snapshot recording date unavailable.'
        : `Snapshot recorded ${escapeHtml(manifestFetchedAtUtc)}.`,
    );
  }
  if (anyEmergency) notes.push(`Some parts use ${PLACEHOLDER}.`);

  return (
    `<div class="specimen-label">` +
    `<h2 class="label-name">${escapeHtml(model.displayName)}</h2>` +
    `<p class="label-id">Specimen ID: ${escapeHtml(model.specimenId)}</p>` +
    `<ul class="label-rows">${rows.join('')}</ul>` +
    notes.map((t) => `<p class="label-note">${t}</p>`).join('') +
    `</div>`
  );
}
