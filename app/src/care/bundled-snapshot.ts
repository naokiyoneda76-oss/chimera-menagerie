import type { SnapshotBundle } from '../types.ts';
import weather from '../data/snapshots/weather.json' with { type: 'json' };
import seismic from '../data/snapshots/seismic.json' with { type: 'json' };
import species from '../data/snapshots/species.json' with { type: 'json' };
import manifest from '../data/snapshots/manifest.json' with { type: 'json' };

// The ONLY module that imports the production bundle JSON. The loader and the
// care functions receive the bundle as an argument. The files are written only by
// scripts/refresh-snapshot-bundle.ts in the normalized Contract 2 format; the cast
// is needed because the Day-0 raw recordings do not match the type until the
// first refresh run commits the normalized bundle.
export const BUNDLED_SNAPSHOT_BUNDLE = { weather, seismic, species, manifest } as unknown as SnapshotBundle;
