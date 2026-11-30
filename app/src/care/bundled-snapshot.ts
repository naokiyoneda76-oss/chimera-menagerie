import type { SnapshotBundle } from '../types.ts';
import weather from '../data/snapshots/weather.json' with { type: 'json' };
import seismic from '../data/snapshots/seismic.json' with { type: 'json' };
import species from '../data/snapshots/species.json' with { type: 'json' };
import manifest from '../data/snapshots/manifest.json' with { type: 'json' };

// The ONLY module that imports the production bundle JSON. The loader and the
// care functions receive the bundle as an argument. The files are written only by
// scripts/refresh-snapshot-bundle.ts in the normalized Contract 2 format. The first
// refresh run committed the normalized bundle on 2026-11-30, so the JSON now
// type-checks against SnapshotBundle directly (no cast).
export const BUNDLED_SNAPSHOT_BUNDLE: SnapshotBundle = { weather, seismic, species, manifest };
