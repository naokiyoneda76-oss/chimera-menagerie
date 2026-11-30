# Chimera Core — Tasks

## Contract 4 — Implementation task order (canonical)

The tasks in this file are executed in the order written. The order is one-directional: (1) common types and city presets, (2) feed layer, (3) generation, (4) rendering, (5) snapshot loading, (6) care-loop orchestration, (7) MCP servers and snapshot bundle production, (8) hooks, (9) UI integration and first-screen copy, (10) integration verification. No task may depend on the output of a later phase; if a task seems to need something from a later phase, that is a defect in this file, fixed by moving the task — never by a forward reference. The Stage 1 final checks in the last section are the completion conditions of the whole spec. All other documents reference this order by name (Contract 4) and do not restate it.

---

## Phase 0 — Common types and presets

- [ ] 0.1 Create `app/src/types.ts` with the canonical type definitions: `WeatherValues`, `SeismicValues`, `SpeciesValues` (all matching Contract 2 normalized schemas exactly), `FeedSlice<T>`, `FeedSlices`, `SnapshotBundle` (the four parsed snapshot documents per Contract 2), `HealthState`, `FeedResult`, `CreatureModel`, `CityPreset`. Per Contract 2, `SpeciesValues` includes `resolvedAtUtc: string | null` (the species/match resolution instant; null only for the emergency constant), and `FeedResult` includes `manifestFetchedAtUtc: string | null` (null when no bundle could be loaded). (REQ-9, REQ-13)

- [ ] 0.2 Create `app/src/data/cities.ts` exporting `CITIES: CityPreset[]` with the 7 preset cities that have recorded snapshot coverage: Fukuoka, Naha, Osaka, Reykjavik, Sapporo, Sydney, Tokyo. Each city has `id`, `label`, `latitude`, `longitude`, `timezone`, `speciesName` chosen from the fixed 22-name species seed list (task 0.4) for thematic fit, with Tokyo assigned Hippocampus kuda. (REQ-9, REQ-13)

- [ ] 0.3 Create `app/src/constants.ts` exporting shared constants: `STALENESS_THRESHOLD_MINUTES = 30`, `FEED_TIMEOUT_MS = 8000`. (REQ-9, REQ-13)

- [ ] 0.4 Create `app/src/data/species-seed-list.ts` exporting `SPECIES_SEED_LIST: string[]` with exactly these 22 scientific names (the fixed species seed list; city `speciesName` values in task 0.2 are chosen from it, and the MCP validation in task 6.3 resolves all of it): 'Ailuropoda melanoleuca', 'Ambystoma mexicanum', 'Aptenodytes forsteri', 'Bubo bubo', 'Canis lupus', 'Chamaeleo calyptratus', 'Corvus corax', 'Danaus plexippus', 'Dendrobates tinctorius', 'Hippocampus kuda', 'Hippopotamus amphibius', 'Loxodonta africana', 'Octopus vulgaris', 'Ornithorhynchus anatinus', 'Panthera tigris', 'Phascolarctos cinereus', 'Pteropus vampyrus', 'Ramphastos toco', 'Struthio camelus', 'Ursus arctos', 'Varanus komodoensis', 'Vulpes vulpes'. (REQ-4, REQ-13)

---

## Phase 1 — Feed layer

- [ ] 1.1 Create `app/src/feeds/weather.ts` with `fetchWeather(city: CityPreset): Promise<WeatherValues>` calling Open-Meteo `/v1/forecast` with the city's coordinates and timezone, an 8-second timeout via `AbortController`, and validating required fields (`temperature_2m`, `relative_humidity_2m`, `weather_code`, `wind_speed_10m`, `wind_direction_10m`, `utc_offset_seconds`). Throw on HTTP error, timeout, or missing/wrongly typed fields. (REQ-1, REQ-4, REQ-9, REQ-13)

- [ ] 1.2 Create `normalizeWeather(response: any, timezone: string): WeatherValues` converting the raw Open-Meteo payload to the Contract 2 normalized schema. Convert `current.time` (local time string) to UTC ISO 8601 using the response's `utc_offset_seconds` and store as `observedAtUtc`. Default missing `precipitation` to 0. A missing precipitation is NOT an error and never causes a fallback. Throw on unparseable timestamp. (REQ-1, REQ-4, REQ-9, REQ-13)

- [ ] 1.3 Create `app/src/feeds/seismic.ts` with `fetchSeismic(): Promise<SeismicValues>` calling USGS `/earthquakes/feed/v1.0/summary/4.5_day.geojson`, an 8-second timeout via `AbortController`, and validating the GeoJSON structure. Throw on HTTP error, timeout, or malformed payload. (REQ-1, REQ-4, REQ-9, REQ-13)

- [ ] 1.4 Create `normalizeSeismic(response: any): SeismicValues` aggregating the USGS GeoJSON feed to the Contract 2 normalized schema: count features, find max magnitude (null for empty feed), check if any feature has `tsunami === 1`, extract `metadata.generated` as `generatedAtUtc` (UTC ISO 8601). Handle the empty-feed case (zero features) as success: `eventCount: 0`, `maxMagnitude: null`, `anyTsunami: false`. Throw on unparseable timestamp. (REQ-1, REQ-4, REQ-9, REQ-13)

- [ ] 1.5 Create `app/src/feeds/species.ts` with `resolveSpecies(scientificName: string): Promise<SpeciesValues>` calling GBIF `/v1/species/match?name=<scientificName>`, an 8-second timeout via `AbortController`, and validating required fields. Throw on HTTP error, timeout, no match found, or malformed payload. A GBIF response whose `matchType` is not `EXACT` is treated as a failure (throw), the same adoption standard as the MCP seed-list validation: a non-exact match must never silently change the creature's species. (REQ-1, REQ-4, REQ-9, REQ-13)

- [ ] 1.6 Create `normalizeSpecies(response: any): SpeciesValues` extracting the GBIF `species/match` response to the Contract 2 normalized schema: `scientificName`, `canonicalName`, `usageKey`, `matchType`, `klass` (normalize missing `class` rank as `klass: null`), `family`, `phylum`, `genus`. All nullable ranks are acceptable. Throw on missing required fields. The normalizer also records `resolvedAtUtc` as the instant the match response is received — that feed's own completion time, captured per feed, never the completion time of a parallel batch. (REQ-1, REQ-4, REQ-9, REQ-13)

- [ ] 1.7 Write fixture tests for the feed layer: fixed raw payloads produce the expected normalized values; invalid payloads (missing required fields, wrongly typed fields, unparseable timestamps) throw errors. Test case: a Reykjavik weather payload viewed from a Tokyo timezone normalizes to the correct UTC instant via `utc_offset_seconds`. Test case: an empty USGS feed (zero features) normalizes to `eventCount: 0`, `maxMagnitude: null`, `anyTsunami: false` without error. Test case: a GBIF `species/match` response with missing `class` rank normalizes to `klass: null`. (REQ-1, REQ-4, REQ-9, REQ-13)

---

## Phase 2 — Generation

- [ ] 2.1 Create `app/src/creature/seed.ts` with `deriveWeatherSeed(values: WeatherValues): number`, `deriveSeismicSeed(values: SeismicValues): number`, `deriveSpeciesSeed(values: SpeciesValues): number`, applying the Contract 3 quantization rules: weather (weatherCode as-is; temperatureC rounded to nearest 1°C; humidityPct to nearest 10%; windSpeedKmh bucketed [0,10), [10,30), [30,60), [60,∞) (half-open ranges; a boundary value belongs to the higher bucket); windDirectionDeg in 45° sectors; precipitationMm bucketed none (0), light (0 < p ≤ 2), heavy (p > 2) — the same three categories and boundaries as the pattern mapping in task 2.4); seismic (maxMagnitude rounded to 0.1, null as -1 sentinel; eventCount bucketed 0, 1–5, 6–10, 11–20, 21+; anyTsunami as-is); species (usageKey as-is; canonicalName hashed to u32). Combine quantized values with FNV-1a hash to produce a single u32 seed per feed. (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.2 Create `mulberry32(seed: number): () => number` as the seeded PRNG (returns a function that produces deterministic pseudo-random values in [0, 1)). No Math.random() anywhere in generation. (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.3 Create `deriveIntegratedSeed(slices: FeedSlices): string` hashing all quantized values from all three feeds to produce a hex string specimen ID. This seed is used ONLY for the specimen ID string (displayed in the label), never for shape or color. (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.4 Create `app/src/creature/generate.ts` with `generateCreature(slices: FeedSlices, city: CityPreset): CreatureModel` as a pure function. Per Contract 3, the weather seed drives: body plan (weatherCode → smooth/puffy/blurred/droplet/crystalline/jagged), bulk (temperature, humidity → scale factor), posture (temperature → upright/neutral/hunched), postureTiltDeg (windDirectionDeg), limbs (windSpeedKmh → stubby/long/sails/wings, count, sailCount), pattern (precipitationMm → plain/speckles/stripes: precipitationMm = 0 → plain; 0 < precipitationMm <= 2 → speckles; precipitationMm > 2 → stripes), mood (temperature, humidity → bright/calm/gloomy/electric). The seismic seed drives: aura (maxMagnitude → size, colorHeat; anyTsunami → hasHalo; eventCount → tremorAmplitude), or `aura: null` when `eventCount === 0` and `maxMagnitude === null`. The species seed drives: headFamily (klass → family → phylum fallback when klass is null), displayName (genus + city.label; fallback to canonicalName + city.label if genus is null). Generate palettes per part per Contract 3: body, limbs and pattern colors from the weather seed (body plan and mood select within the weather palette); head colors from tones derived from the species seed; aura colors from the seismic seed. No single shared palette colors all parts. Compute specimenId from `deriveIntegratedSeed(slices)`. (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.5 Write tests for determinism: identical inputs to `generateCreature` twice produce byte-identical `CreatureModel` output. (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.6 Write tests for per-part independence: changing only `slices.weather.values` leaves `model.aura` and `model.headFamily`/`model.displayName` byte-identical; changing only `slices.seismic.values` leaves body/limbs/pattern and head byte-identical; changing only `slices.species.values` leaves body/limbs/pattern and aura byte-identical. (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.7 Write test for empty seismic feed: when `seismic.values.eventCount === 0` and `seismic.values.maxMagnitude === null`, `generateCreature` sets `model.aura = null` and `model.aura` is absent (not an aura with zero size). (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.8 Write test for missing class rank: when `species.values.klass === null`, `generateCreature` falls back to `species.values.family`, then `species.values.phylum`, and produces a valid head family (never blank or missing). (REQ-2, REQ-3, REQ-4, REQ-5)

- [ ] 2.9 Write test for display name: when `species.values.genus` is non-null, `model.displayName === genus + ' ' + city.label`. When genus is null, `model.displayName === canonicalName + ' ' + city.label`. (REQ-2, REQ-3, REQ-4, REQ-5)

---

## Phase 3 — Rendering

- [ ] 3.1 Create `app/src/render/svg.ts` with `renderSvg(model: CreatureModel, health: HealthState): string` returning inline SVG markup. Render body plan (smooth/puffy/blurred/droplet/crystalline/jagged silhouettes per weatherCode mapping in creature-design.md), limbs (stubby/long/sails/wings per windSpeedKmh), pattern (plain/speckles/stripes per precipitationMm), head silhouette (per headFamily from klass/family/phylum), aura (if `model.aura` is non-null and `health === 'fresh'`), visible stitch seams at part joins (dashed seam lines or patch edges). One line style and one rendering language across all parts; colors come from the model's per-part palettes (weather palette for body/limbs/pattern, species tones for the head, seismic palette for the aura). (REQ-6, REQ-7, REQ-10)

- [ ] 3.2 Implement wilt rendering in `renderSvg` driven by `HealthState`: when `health === 'stale'` or `health === 'emergency'`, apply desaturation (blend palette with grayscale, factor 0.6), drooped ears and limbs (shape changes: ear tips angled down, limb joints bent), shrunk body (scale 0.9), remove aura (do not render `model.aura` even if non-null), set tremor amplitude to 0, stop idle animation. When `health === 'fresh'`, render full color palette, upright posture and limb positions, aura (if non-null), tremor animation with `model.aura.tremorAmplitude`, idle breathing animation. (REQ-6, REQ-7, REQ-10)

- [ ] 3.3 Implement tremor (seismic-driven, amplitude from `model.aura.tremorAmplitude`, exactly 0 when `model.aura` is null) and idle breathing (mood-driven, runs only when `health === 'fresh'`) as distinct CSS animations or SMIL animations. Both honor `prefers-reduced-motion`: when the user requests reduced motion, animations are disabled. (REQ-6, REQ-7, REQ-10)

- [ ] 3.4 Create `app/src/render/label.ts` with `renderSpecimenLabel(result: FeedResult): string` (the recording date is read from `result.manifestFetchedAtUtc`; when it is null, the label states that the recording date is unavailable and shows no date) returning an HTML fragment. Display: creature stitched name (`model.displayName`); specimen ID (`model.specimenId`); per-part provenance (body/mood/limbs/pattern from Open-Meteo weather with reference time kind "model valid time" showing `weather.observedAtUtc`; aura/tremor from USGS earthquakes with reference time kind "feed generated" showing `seismic.generatedAtUtc`; head/name from GBIF species with reference time kind "resolved" showing the species record's `resolvedAtUtc`, phrased as "time since resolution" never as "observation time"; for an emergency species slice, state built-in placeholder data and show NO resolution time); source state per slice (`live`, `snapshot`, `emergency`); for snapshot slices, show the recording date (`manifestFetchedAtUtc`); for emergency slices, label as "built-in placeholder data" (never "recorded" or "live"). (REQ-6, REQ-7, REQ-10) (The rendering-size verification that used to sit in this phase moved to task 8.7, after UI integration.)

- [ ] 3.5 Write test: SVG fragment independence — with health state and rendering conditions fixed, changing only the seismic values leaves the body and head SVG fragments byte-identical; changing only the species values leaves the body and aura fragments byte-identical; changing only the weather values leaves the head and aura fragments byte-identical. (REQ-5, REQ-6)

---

## Phase 4 — Snapshot loading

- [ ] 4.1 Create `app/src/care/constants.ts` exporting `EMERGENCY_FEED_VALUES: { weather: WeatherValues; seismic: SeismicValues; species: SpeciesValues }` with hard-coded plausible values per Contract 2 field names: weather (temperatureC: 15, humidityPct: 50, weatherCode: 1, windSpeedKmh: 5, windDirectionDeg: 0, precipitationMm: 0, observedAtUtc set at substitution time); seismic (eventCount: 0, maxMagnitude: null, anyTsunami: false, generatedAtUtc set at substitution time); species (scientificName: 'Felis catus', canonicalName: 'Felis catus', usageKey: 2435099, matchType: 'EMERGENCY', klass: 'Mammalia', family: 'Felidae', phylum: 'Chordata', genus: 'Felis', `resolvedAtUtc: null`). (REQ-11)

- [ ] 4.2 Create a fixture snapshot bundle in `app/src/data/snapshots-test/` (weather.json, seismic.json, species.json, manifest.json) using the Contract 2 normalized format, covering at least Tokyo and Reykjavik. This fixture is used by tests only; the real bundle is produced in Phase 6. (REQ-11) Fixture species records include a `resolvedAtUtc` timestamp each, like real Contract 2 records.

- [ ] 4.3 Create `app/src/care/snapshot.ts` with `loadSnapshot(city: CityPreset, bundle: SnapshotBundle)` — the bundle is a REQUIRED argument and snapshot.ts imports NO JSON files (the production bundle object is assembled by `care/bundled-snapshot.ts`, created in task 6.10), returning `{ slices: FeedSlices; manifestFetchedAtUtc: string | null }` — production callers pass the production bundle; tests import the fixture JSON files from '../data/snapshots-test/' and pass them explicitly as the `bundle` argument. This parameter is the only bundle-switching mechanism. Extract the city's weather slice (`weatherData.cities[city.id]`), the shared seismic slice (entire `seismicData`), and the species slice (`speciesData.find(r => r.canonicalName === city.speciesName)`). Validate ONLY the Contract 2 normalized schema (never run the live-API normalizers on bundle data). Build `FeedSlices`: weather slice with `source: 'snapshot'`, `referenceTimeUtc: weatherValues.observedAtUtc`; seismic slice with `source: 'snapshot'`, `referenceTimeUtc: seismicValues.generatedAtUtc`; species slice with `source: 'snapshot'`, `referenceTimeUtc: <the species record's resolvedAtUtc>`. If any slice is missing or fails validation, replace it with the emergency constant for that feed with `source: 'emergency'`, `referenceTimeUtc: new Date().toISOString()`. Return `{ slices, manifestFetchedAtUtc: manifestData.fetchedAtUtc }`. loadSnapshot NEVER throws: if the bundle is structurally unusable (not an object carrying the four documents), it returns all three slices from the emergency constants with `source: 'emergency'` and `manifestFetchedAtUtc: null`. The Phase 4 tests run the same loader with the fixture bundle passed as the `bundle` argument. (REQ-11)

- [ ] 4.4 Write test: valid fixture bundle for Tokyo → `loadSnapshot(tokyo)` returns all slices with `source: 'snapshot'`, weather `referenceTimeUtc` equals `weatherValues.observedAtUtc`, seismic `referenceTimeUtc` equals `seismicValues.generatedAtUtc`, species `referenceTimeUtc` equals the species record's `resolvedAtUtc`. (REQ-11)

- [ ] 4.5 Write test: fixture bundle with one corrupted slice (e.g., weather slice missing `temperatureC` field) → `loadSnapshot` replaces only that feed with the emergency constant with `source: 'emergency'`; the other two slices remain `source: 'snapshot'`. (REQ-11)

- [ ] 4.6 Write test: fixture bundle with missing weather key for a city → `loadSnapshot` replaces weather with the emergency constant; seismic and species remain from snapshot. (REQ-11)

- [ ] 4.7 Write test: fixture bundle with no species match for a city's `speciesName` → `loadSnapshot` replaces species with the emergency constant; weather and seismic remain from snapshot. (REQ-11)

- [ ] 4.8 Write test: manifest `fetchedAtUtc` is carried in the FeedResult and `renderSpecimenLabel` displays it as the recording date; with a structurally unusable bundle the label instead states the recording date is unavailable. (REQ-11)


---

## Phase 5 — Care-loop orchestration

- [ ] 5.1 Create `app/src/care/state.ts` with `evaluateHealth(slices: FeedSlices, nowUtc: string): HealthState` as a pure function applying Contract 1's decision table from tech.md (defined only there). Also create `reevaluate(current: FeedResult, nowUtc: string): FeedResult` in the same file: it computes `evaluateHealth(current.slices, nowUtc)` and applies Contract 1's monotonic guard — the returned health may only keep `current.health` or worsen it (fresh → stale/emergency, stale → emergency) and NEVER improves it, even if `nowUtc` is earlier than a previous evaluation; it returns a `FeedResult` with the updated health and the SAME `model` (no regeneration — wilt is applied by the renderer from the health state). (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.2 Write test: all-live slices with all reference times within 30 minutes → `evaluateHealth` returns `'fresh'`. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.3 Write test: all-live slices with one reference time exactly 30 minutes old → `evaluateHealth` returns `'fresh'`. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.4 Write test: all-live slices with one reference time strictly older than 30 minutes (e.g., 31 minutes) → `evaluateHealth` returns `'stale'`. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.5 Write test: any slice `source === 'snapshot'` → `evaluateHealth` returns `'stale'` regardless of reference times. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.6 Write test: any slice `source === 'emergency'` → `evaluateHealth` returns `'emergency'` regardless of other slices' sources or reference times. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.7 Implement the operation sequence (Contract 1 race guard): a single monotonic sequence counter, owned by the care controller (task 5.8), is incremented on each `executeFeed` call AND on each city change (`displayFromSnapshot`). Only the result carrying the latest sequence number may update the creature, the health state, the specimen label, the data-age indicator, or the loading indicator. A superseded Feed result is discarded entirely, including any loading-state change it would have caused. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.8 Create `app/src/care/controller.ts` with a `CareLoopController` that owns: constructed with `{ bundle: SnapshotBundle, nowUtc: () => string }` (production injects the committed bundle and the real clock; tests inject the fixture bundle and an offset provider), and the currently displayed `FeedResult`, the operation sequence counter (task 5.7), the 60-second periodic re-evaluation timer, the `visibilitychange` re-evaluation handler, and the loading flag. It exposes `selectCity(city)`, `feed()`, and an `onUpdate(result, { loading, evaluatedAtUtc })` callback, where `evaluatedAtUtc` is the exact instant used for that update's health evaluation (the UI computes all data ages from it) that `main.ts` (Phase 8) subscribes to. Periodic and visibility re-evaluation recompute health from the displayed slices' `referenceTimeUtc` values using `reevaluate(displayed, <the now-provider's current value>)` from `care/state.ts` with no network access; only the all-live case can change this way (fresh becomes stale when a reference time crosses 30 minutes), and a stale or emergency display never becomes fresh without a Feed. Per Contract 1, re-evaluation is SUSPENDED while a Feed is in progress (neither the timer nor the visibility handler runs during a fetch), when a Feed completes and its result is applied, the new slices are evaluated at completion time; a superseded (discarded) result triggers no re-evaluation, and the 60-second schedule resumes from completion. When a Feed settles — applied, superseded, or ended abnormally — the controller always clears that operation's loading flag. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.9 Create `app/src/care/feed.ts` with `displayFromSnapshot(city: CityPreset, bundle: SnapshotBundle, nowUtc: string): FeedResult` calling `loadSnapshot(city, bundle)` and evaluating health at the passed `nowUtc` — the bundle parameter is how tests inject the Phase 4 fixture bundle, then `generateCreature(slices, city)`, then `evaluateHealth(slices, nowUtc)`, returning the FeedResult `{ slices, health, cityId: city.id, model, manifestFetchedAtUtc }`, where `manifestFetchedAtUtc` comes from loadSnapshot's return value and is what the label shows as the recording date. A city change also takes the next operation sequence number (task 5.7), which invalidates any in-flight Feed. This is the only path for initial display and city changes. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.10 Create `executeFeed(city: CityPreset, bundle: SnapshotBundle, nowUtc: string): Promise<FeedResult>` (health evaluated at the passed `nowUtc`) as the only live-fetch path. Fetch the three feeds in parallel with `Promise.allSettled` and 8-second timeouts via `AbortController`. Per-feed fallback per Contract 1: a failed feed (network error, non-200, timeout, or validation failure) takes that feed's slice from `loadSnapshot(city, bundle)` (which itself substitutes the emergency constant when that slice is missing or invalid) — it must NOT reuse the currently displayed slices (there is no last-good cache). For successful feeds, record `source: 'live'` and the feed-specific `referenceTimeUtc` (weather `observedAtUtc`, seismic `generatedAtUtc`, species `values.resolvedAtUtc` — the instant that feed's own fetch completed, recorded by the feed layer when that fetch settled, NOT the completion time of the whole parallel batch). executeFeed calls `loadSnapshot(city, bundle)` once per invocation: it supplies the fallback slices above and the `manifestFetchedAtUtc`. Generate the creature from the resulting slices, evaluate health, and return the FeedResult `{ slices, health, cityId: city.id, model, manifestFetchedAtUtc }`. Whether the result is applied is decided by the monotonic sequence check in task 5.7 before any UI update. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.11 Write test: visibility re-evaluation goes through the controller — hiding and re-showing the tab triggers a no-network re-evaluation of the displayed slices, and no re-evaluation happens while a Feed is in progress. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.12 Implement loading indicator: the loading indicator is rendered from the controller's loading flag: it is shown while the LATEST operation is a Feed in progress, the previous creature stays visible (not blanked or hidden), and the displayed state changes only when the new evaluation completes. A superseded Feed must not set or clear the indicator; a city change clears it (the snapshot display is synchronous). The flag lives in the controller (task 5.8); the indicator's DOM rendering is wired in task 8.3. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.13 Write tests: (a) a Feed result superseded by a second Feed is discarded entirely and changes nothing; (b) a Feed result superseded by a CITY CHANGE is discarded entirely — after the city change, the late Feed result updates neither the creature, the health state, the specimen label, the data-age indicator, nor the loading indicator; the screen keeps showing the newly selected city's snapshot creature. Test (b) passes the Phase 4 fixture bundle (task 4.2) to `displayFromSnapshot` via its bundle argument, so it does not depend on the production bundle. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.14 Write test: re-evaluation crossing the threshold with no network (a fresh all-live creature with one reference time moving from 29 minutes to 31 minutes ago) → health changes from `'fresh'` to `'stale'`, aura is removed, idle animation stops, desaturation applies. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.15 Write test: boundary crossing during a fetch — start from a fresh all-live display whose oldest reference time is 29 minutes old, begin a Feed, let the reference time cross 30 minutes while the fetch is still in progress: the displayed health state does NOT change during the fetch (re-evaluation suspended, Contract 1); when the Feed completes, the state is evaluated from the new slices at completion time. (REQ-8, REQ-9, REQ-12, REQ-13)

- [ ] 5.16 Create `.kiro/hooks/check-care-loop-recovery.json` defining the check-care-loop-recovery hook. This definition is created HERE, as the final task of the care-loop phase, so that its post-care-loop-completion trigger is armed before the care-loop tasks complete (creating it after the phase it watches would mean the event it listens for has already passed). The hook verifies, using ONLY the Phase 4 fixture bundle and the care/SVG functions (no browser UI, no production bundle): cold start renders the wilted snapshot creature for every city IN THE FIXTURE bundle; one-feed failure behaves per Contract 1 (per-feed fallback to the snapshot slice, then the emergency constant); a successful Feed restores the fresh creature. Verification against the production bundle (all 7 cities) and the real browser UI is Phase 9's job, not this hook's. On failure, exit non-zero and print the offending scenario and expected vs actual state. (tech.md Hooks)

- [ ] 5.17 Write test: structurally unusable bundle (e.g., null, or an object missing documents) → `displayFromSnapshot` returns an all-emergency creature WITHOUT throwing, and `executeFeed` with all three live fetches succeeding still returns a result built from the live slices (health computed from them) with `manifestFetchedAtUtc: null` — a bundle failure never discards live data. (REQ-8, REQ-9, REQ-11)

- [ ] 5.18 Write test: clock-restore monotonicity — after a fresh display has gone stale via an advanced (offset) clock, restoring the provider to real time and re-evaluating keeps the display stale; only an applied Feed result can make it fresh again. (REQ-8, REQ-12)

---

## Phase 6 — MCP servers and snapshot bundle production

- [ ] 6.1 Create `mcp/weather-mcp/` as a TypeScript MCP server implementing the two tools per the contracts in tech.md: `get_current_weather({ cityId: string })` and `refresh_weather_snapshot({})`. `get_current_weather` fetches Open-Meteo for the given preset city (looked up from a copy of `CITIES` in the server), normalizes the response to `WeatherValues`, returns the normalized values. `refresh_weather_snapshot` fetches all preset cities in parallel, normalizes each, stages a candidate `weather.json` under `scripts/staging/` in the Contract 2 format (`{ cities: { <cityId>: WeatherValues } }`), returns the covered city IDs and the fetch time. (REQ-11; tech.md MCP contracts)

- [ ] 6.2 Create `mcp/seismic-mcp/` as a TypeScript MCP server implementing the two tools per the contracts in tech.md: `get_seismic_summary({})` and `refresh_seismic_snapshot({})`. `get_seismic_summary` fetches the USGS M4.5+ past-day GeoJSON, normalizes to `SeismicValues`, returns the normalized values. A legitimately empty feed (zero features) is success: `eventCount: 0`, `maxMagnitude: null`, `anyTsunami: false`. `refresh_seismic_snapshot` fetches the same feed, normalizes, stages a candidate `seismic.json` under `scripts/staging/` in the Contract 2 format (a single `SeismicValues` object), returns `featureCount` and `generatedAtUtc`. (REQ-11; tech.md MCP contracts)

- [ ] 6.3 Create `mcp/species-mcp/` as a TypeScript MCP server implementing the three tools per the contracts in tech.md: `resolve_species({ scientificName: string })`, `validate_species_seed_list({})`, `refresh_species_snapshot({})`. `resolve_species` calls GBIF `species/match` for the given name, normalizes to `SpeciesValues`, returns `{ values, matchType, fallbackChain }` where `fallbackChain` records which ranks were used (class → family → phylum) when a rank was missing. `validate_species_seed_list` resolves all 22 names of the fixed species seed list (`SPECIES_SEED_LIST` from task 0.4), returns `{ total: 22, exact: <count>, results: per-name matchType / usageKey / failure reason }`. PASS condition: every name resolves EXACT (a missing class rank, `klass: null`, is acceptable and not a failure). This tool writes nothing. `refresh_species_snapshot` runs the same validation pass, stages a candidate `species.json` under `scripts/staging/` in the Contract 2 format (an array of `SpeciesValues` records), where each staged record carries that name's `resolvedAtUtc` from this validation pass, ONLY when all names pass, returns the validation summary. (REQ-11; tech.md MCP contracts)

- [ ] 6.4 Wire `.kiro/settings/mcp.json` to reference the three MCP servers (`weather-mcp`, `seismic-mcp`, `species-mcp`). (REQ-11; tech.md MCP contracts)

- [ ] 6.5 Write contract tests in `mcp/tests/` (or per-server): boot each server from `mcp.json`, call `tools/list` and verify the tool names and input schemas match the contracts in tech.md, call each tool with external APIs stubbed to fixed responses and assert the return shapes match the contracts. (REQ-11; tech.md MCP contracts)

- [ ] 6.6 MCP in real use (evidence tasks): inside Kiro sessions, actually call `get_current_weather` for every preset city, `get_seismic_summary`, and `resolve_species` for every seed name, and use the results to (a) sanity-check the Phase 1 normalizers against live responses and (b) confirm the final preset city and species lists. Record every such use in `docs/kiro-usage-log.md` in the repo (date, tool, purpose, decision it informed). (REQ-11; tech.md MCP contracts)

- [ ] 6.7 Create `scripts/refresh-snapshot-bundle.ts` as a Node script. Load the three staged candidates from `scripts/staging/` (weather.json, seismic.json, species.json). Validate that each matches the Contract 2 normalized schema; validate city/species coverage (every preset `city.id` has a `weather.json` key; every `city.speciesName` matches exactly one `species.json` record). Generate `manifest.json` with `{ bundle: '<bundle-name>', schemaVersion: 1, fetchedAtUtc: '<now-UTC-ISO8601>', sources: { weather: 'Open-Meteo', seismic: 'USGS', species: 'GBIF' } }`. Copy the four files to `app/src/data/snapshots/` as one atomic set (replace all four together). If any step fails, the existing bundle stays untouched. (REQ-11; tech.md MCP contracts) Replacement procedure (the atomicity guarantee is scoped to this procedure): stage each run's candidates in a fresh per-run directory `scripts/staging/<run-id>/` (stale staging directories are never read); validate all four files as one set; keep a copy of the currently committed bundle at `scripts/staging/previous/`; copy the validated set into `app/src/data/snapshots/`; if any step before or during the copy fails, restore from `previous/` so the committed bundle is never left half-replaced.

- [ ] 6.8 Run the refresh pipeline: call the three MCP `refresh_*` tools to stage candidates, then run `scripts/refresh-snapshot-bundle.ts` to validate and commit all four files as one set, replacing the current raw-API-format recordings with the normalized bundle. (REQ-11; tech.md MCP contracts)

- [ ] 6.9 After the bundle is committed, verify `loadSnapshot(city)` succeeds for every preset city. (REQ-11; tech.md MCP contracts)
- [ ] 6.10 Create `app/src/care/bundled-snapshot.ts` importing the four committed JSON files from `app/src/data/snapshots/` and exporting `BUNDLED_SNAPSHOT_BUNDLE: SnapshotBundle`. This is the ONLY module that imports the production bundle JSON; the loader and the care functions receive the bundle as an argument. (REQ-11)

---

## Phase 7 — Hooks

- [ ] 7.1 Create `.kiro/hooks/check-mcp-contracts.json` defining a hook with a file-save trigger on `mcp/*/src/**/*.ts`, `.kiro/settings/mcp.json`, `app/src/types.ts`. The hook boots each server from `mcp.json`, compares `tools/list` names and input schemas with the contracts in tech.md, calls tools with external APIs stubbed to fixed responses, and asserts the return shapes match the contracts. On failure, exit non-zero and print the offending tool name and field. (tech.md Hooks)

- [ ] 7.2 Create `.kiro/hooks/check-city-snapshot-coverage.json` defining a hook with a file-save trigger on `app/src/data/cities.ts`, `app/src/care/snapshot.ts`. The hook verifies: every preset `city.id` has a `weather.json` key; every `city.speciesName` matches exactly one `species.json` record; manifest batch is consistent. On failure, exit non-zero and print the offending city and field. (tech.md Hooks)

- [ ] 7.3 Create `.kiro/hooks/check-creature-svg.json` defining a hook with a file-save trigger on `app/src/creature/seed.ts`, `app/src/creature/generate.ts`, `app/src/render/svg.ts`. The hook tests: determinism (same inputs twice → byte-identical SVG), empty seismic → no aura and tremor 0, `klass: null` → head generated via family/phylum fallback. On failure, exit non-zero and print the offending test case and diff. (tech.md Hooks)

Note: the `check-care-loop-recovery` hook definition is created in task 5.16, at the end of the care-loop phase, so its post-completion trigger is armed before the event it watches.

- [ ] 7.4 Firing-verification experiments: confirm by experiment which triggers actually fire in this Kiro version (agent file save; post-task execution). Record the results in `docs/kiro-usage-log.md`. Any check whose trigger cannot be relied on also exists as an npm script. Documents must not claim a hook fires until its experiment passes. (tech.md Hooks) This includes the check-care-loop-recovery hook created in task 5.16.

---

## Phase 8 — UI integration and first-screen copy

- [ ] 8.1 Create `app/src/main.ts` as the entry point assembling the single page and subscribing to the care controller (task 5.8) which main.ts constructs with `BUNDLED_SNAPSHOT_BUNDLE` (task 6.10) and the real-clock now-provider: main.ts renders whatever the controller emits via `onUpdate` and owns no timer, sequence counter, or loading state itself: city picker dropdown (populated from `CITIES`), creature stage (SVG container), Feed button, specimen label (rendered by `renderSpecimenLabel`), data-age indicator (phrased 'as of X min ago', computed from the oldest reference timestamp using the `evaluatedAtUtc` carried by onUpdate as 'now' — never a separately read clock). (REQ-7, REQ-14)

- [ ] 8.2 Wire the city picker: on selection change, call the controller's `selectCity(selectedCity)` — main.ts never calls `displayFromSnapshot` directly. The controller runs `displayFromSnapshot`, stores the returned FeedResult as its displayed result (so later re-evaluation runs over the new city's slices), takes the next operation sequence number (task 5.7) — thereby invalidating any in-flight Feed: a late Feed result for the previous city updates nothing on screen — and emits the result via `onUpdate`; main.ts renders the creature from the snapshot bundle in the wilted state and updates the specimen label showing the recording date (`manifestFetchedAtUtc`). (REQ-7, REQ-14)

- [ ] 8.3 Wire the Feed button: on click, call the controller's `feed()` (which runs `executeFeed(selectedCity)`). While the controller's loading flag is set, display the loading indicator and keep the previous creature visible. On each controller update, re-render the creature, health state, specimen label, and data-age indicator. A superseded Feed result produces no update at all (task 5.7). (REQ-7, REQ-14)

- [ ] 8.4 Write first-screen copy per REQ-14: the specimen label and the copy next to the Feed button state that the creature was born from a recorded snapshot, show the recording date (from `manifest.json` `fetchedAtUtc`), and state that feeding live data revives it. Use phrasing like "Born from recorded data (snapshot from YYYY-MM-DD). Feed to revive with live planetary data." (REQ-7, REQ-14) If every slice is emergency (no recording could be loaded), the copy must NOT claim the creature was born from a recording; it states the creature was born from built-in placeholder data and that feeding live data revives it. The three cases (snapshot / partial emergency / all emergency) use distinct, truthful copy.

- [ ] 8.5 Add Open-Meteo CC-BY 4.0 attribution in the page footer or label area: "Weather data by Open-Meteo.com, licensed CC-BY 4.0." (REQ-7, REQ-14)

- [ ] 8.6 Copy verification: screenshot the first screen and verify a first-time viewer can extract three facts from it alone: (1) the creature was born from a recording, with its date; (2) it is wilted because the data is recorded rather than live; (3) the Feed action brings live data and revives it. If any fact is not legible, revise the copy and label layout. (REQ-7, REQ-14)

- [ ] 8.7 Verify rendering size in the assembled page (moved from Phase 3, where the assembled page did not yet exist): on a 1280x720 viewport, the creature stage is at least `min(90vw, 560px)` wide and the creature occupies at least 60% of the stage height. (REQ-6, REQ-7, REQ-10)
- [ ] 8.8 Verify submission assets: MIT LICENSE present at the repo root; README carries the framing, the Kiro feature table and the Open-Meteo CC-BY 4.0 attribution; `.gitignore` does NOT list `.kiro`; the Vite base path is configured for the GitHub Pages project site; `npm run build` passes. (REQ-13, REQ-14)

---

## Phase 9 — Integration verification

- [ ] 9.1 Core experience walkthrough step (1): cold start with the three feeds blocked (simulate by stubbing fetch to reject or return non-200) → verify a wilted snapshot creature renders for every preset city, with the specimen label showing `source: 'snapshot'` and the recording date. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11)

- [ ] 9.2 Core experience walkthrough step (2): Feed with live network (un-stub fetch) → verify the creature becomes fresh (full color, upright posture, aura if seismic data has events, idle animation) and the specimen label shows `source: 'live'` for all three feeds with their reference times. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11) The expected health in this step is COMPUTED from the actual reference times the live responses carry (fresh only when all are within 30 minutes); the deterministic fresh-transition guarantee itself is covered by the stubbed-response tests in Phase 5.

- [ ] 9.3 Core experience walkthrough step (3): Feed with one or more feeds blocked → verify failed feeds fall back per Contract 1 (snapshot slice, then emergency constant), the creature is not fresh (wilted), and no error screen appears. The specimen label shows the per-feed source states (`snapshot` or `emergency` for failed feeds, `live` for successful feeds). (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11)

- [ ] 9.4 Core experience walkthrough step (4): re-Feed with live data (un-stub fetch) after the step-3 failure → verify the creature returns to fresh (full color, upright posture, aura if seismic data has events, idle animation) and the specimen label shows all feeds `source: 'live'` again. This step restores the fresh state so that step 5 can observe freshness decay FROM fresh. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11) The expected health in this step is COMPUTED from the actual reference times the live responses carry (fresh only when all are within 30 minutes); the deterministic fresh-transition guarantee itself is covered by the stubbed-response tests in Phase 5.

- [ ] 9.5 Substitute the care controller's now-provider (defined in task 5.8) with an offset provider (e.g., +31 minutes) for tests and demo rehearsal. The provider substitution is the ONLY clock mechanism: production wiring always injects the real clock, health evaluation and the data-age display both read the same provider value via evaluatedAtUtc, and production freshness logic is never modified for tests or the demo. The fixture allows reproducing the freshness-decay step (task 9.6) on demand without waiting 30 minutes. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11)

- [ ] 9.6 Core experience walkthrough step (5): freshness decay without network (use the test-only clock fixture to advance the test clock so that the oldest reference time crosses the 30-minute boundary (e.g. +31 minutes from the step-4 Feed)) → verify the creature wilts when the oldest reference time crosses 30 minutes (desaturation, drooped limbs, aura removed, idle animation stopped), and the data-age indicator shows the age computed from the oldest reference time at the advanced clock (the expected value is calculated from the slices' reference times plus the clock offset — it is NOT a fixed '31 min ago'). (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11)

- [ ] 9.7 Core experience walkthrough step (6): restore the test clock to real time, then re-Feed with live data → verify the creature revives to fresh (full color, upright posture, aura if seismic data has events, idle animation restored) and the specimen label shows all feeds `source: 'live'` with updated reference times. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11) The expected health in this step is COMPUTED from the actual reference times the live responses carry (fresh only when all are within 30 minutes); the deterministic fresh-transition guarantee itself is covered by the stubbed-response tests in Phase 5.

- [ ] 9.8 Browser verification: from the built app in a real browser (not a test fixture), re-verify the CORS behavior of all three feeds (mandatory per tech.md). Open the built app, open browser DevTools Network tab, trigger Feed, confirm all three API requests succeed with CORS `Access-Control-Allow-Origin: *` headers. If any feed is blocked by CORS, that is a blocker. Record the verification date and browser in `docs/kiro-usage-log.md`. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11)

- [ ] 9.9 Contrast check: verify label and indicator text meet 4.5:1 contrast in both fresh and wilted states using a contrast checker tool. If contrast is insufficient, adjust text or background colors. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11)

- [ ] 9.10 Label any demo footage of the wilted state produced with the test-only clock fixture as a labeled rehearsal (e.g., "time advanced +31 min via test fixture for demo"), not falsified data. (REQ-1, REQ-8, REQ-9, REQ-10, REQ-11)
- [ ] 9.11 Verify the Kiro evidence set is complete in the repo: `docs/kiro-usage-log.md` records the real MCP uses (task 6.6) and the hook firing-verification results (task 7.4), and every check whose hook trigger could not be verified also exists as an npm script. (REQ-11, REQ-13)

---

## Completion conditions (Stage 1 final checks)

The spec is complete only when ALL of these hold:

1. `npm run build` (in `app/`) passes with no errors, producing a deployable static bundle.
2. The built app opens in a browser and renders a creature with no login and no cost.
3. The MIT license file is present at the repo root.
4. `.kiro` is NOT listed in `.gitignore`.
5. The README carries:
   - The framing ("a playful front-end for real planetary data")
   - A table of Kiro features and what each one does in this project
   - The Open-Meteo CC-BY 4.0 attribution
6. The Kiro evidence set is complete in the repo: the usage log records real MCP tool uses and hook firing-verification results (tasks 6.6, 7.4, 9.11).
7. The Phase 9 walkthrough passes end to end in this order: (1) cold start → wilted snapshot creature; (2) Feed with live network → fresh creature; (3) Feed with feeds blocked → per-feed fallback, no error screen; (4) re-Feed with live data → fresh again; (5) freshness decay without network (test clock advanced past the boundary) → creature wilts; (6) test clock restored to real time + re-Feed with live data → creature revives to fresh; and the browser CORS verification passes for all three feeds.
