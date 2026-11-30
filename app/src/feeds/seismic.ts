import type { SeismicValues } from '../types.ts';
import { fetchJson } from './http.ts';
import { assertValidNormalized } from './validate.ts';

const USGS_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson';

export function normalizeSeismic(response: any): SeismicValues {
  const features = response?.features;
  if (!Array.isArray(features)) throw new Error('seismic payload missing features array');
  const generated = response?.metadata?.generated;
  if (typeof generated !== 'number' || !Number.isFinite(generated)) throw new Error('unparseable seismic generated time');
  const generatedDate = new Date(generated);
  if (Number.isNaN(generatedDate.getTime())) throw new Error('unparseable seismic generated time');

  let maxMagnitude: number | null = null;
  let anyTsunami = false;
  for (const f of features) {
    const props = f?.properties;
    if (typeof props !== 'object' || props === null) throw new Error('seismic feature missing properties');
    if (typeof props.mag !== 'number' || !Number.isFinite(props.mag)) throw new Error('seismic feature mag is not a finite number');
    if (maxMagnitude === null || props.mag > maxMagnitude) maxMagnitude = props.mag;
    if (props.tsunami === 1) anyTsunami = true;
  }
  return {
    eventCount: features.length,
    maxMagnitude,
    anyTsunami,
    generatedAtUtc: generatedDate.toISOString(),
  };
}

export async function fetchSeismic(): Promise<SeismicValues> {
  const response = await fetchJson(USGS_URL);
  const values = normalizeSeismic(response);
  assertValidNormalized('seismic', values);
  return values;
}
