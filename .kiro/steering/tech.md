# Tech

## Contracts (single source of truth)

The three contracts below are defined ONLY here. Other documents (steering, specs) reference them by name and must not restate their rules. Contract 4 (implementation task order) is defined canonically in the chimera-core spec tasks.md.

### Contract 1 — Health state decision

Reference times (defined here and nowhere else):
- Weather: the reference time is the valid time of the modeled current values (the response current.time converted to UTC using utc_offset_seconds).
- Seismic: the reference time is the feed generation time (metadata.generated, UTC).
- Species: the reference time is the time the city's scientific name was resolved via species/match (the resolution/fetch time). Semantics differ per feed: weather describes the modeled world at its valid time, seismic describes when the feed was generated, and the GBIF taxonomy backbone is a reference database rather than a live observation feed — species freshness measures only how long ago WE resolved the name; a resolution time is a lookup time, never an observation time of the species. The care rhythm applies the same 30-minute clock to the species resolution time, but UI wording must phrase species age as time since resolution, never as an observation time. 'How new our acquisition is' and 'what time the data describes' are different things; the decision table uses each feed's reference time as defined here.

After any evaluation, each feed contributes one slice whose source is live, snapshot, or emergency. The health state is decided by applying these rules in order:
1. If any slice source is emergency, the state is emergency.
2. Else if any slice source is snapshot, the state is stale.
3. Else (all slices live): if any slice's reference time is strictly older than 30 minutes, the state is stale; otherwise the state is fresh. Exactly 30 minutes is fresh; older than 30 minutes is stale.

Partial failure: the Feed action resolves each feed independently. A failed feed (network error, non-200 status, 8-second timeout, or payload failing validation) falls back per-feed to that feed's snapshot slice; if that slice is missing or fails schema validation, it falls back to the built-in emergency constant for that feed. Successful feeds use their live values. The state is then decided by the table over the resulting slices.

While a Feed is in progress, the displayed creature and its state do not change; the previous evaluation stays on screen with a loading indicator. The state changes only when the new evaluation completes. Periodic re-evaluation is suspended while a Feed is in progress: neither the 60-second timer nor the tab-visibility re-evaluation runs during a fetch, so the displayed state cannot change mid-Feed even if a reference time crosses the 30-minute boundary during the fetch. When the Feed completes and its result is applied, the health state is evaluated from the new slices at completion time, and the periodic schedule then resumes.

**Re-evaluation is monotonic (worsening only).** A periodic or visibility re-evaluation may keep the displayed health state or move it to a worse one (fresh → stale, fresh → emergency, stale → emergency); it NEVER improves it. A stale or emergency display becomes fresh ONLY when a new Feed result is applied. This holds even if the clock moves backwards (device clock correction, or a test clock being restored): re-evaluating with an earlier 'now' must not revive the creature.

**Data-age indicator.** The data-age indicator is computed from real reference times only; emergency substitution instants are excluded. If every slice is emergency, the indicator states that the age is unavailable. The indicator never displays a negative age.

**Future reference times.** A reference time up to 5 minutes in the future (relative to the evaluation instant) is clamped to age 0 (clock-skew tolerance). A reference time MORE than 5 minutes in the future makes that slice's timestamp invalid: on the live path the slice is treated as a fetch failure (per-feed fallback per this contract); in the snapshot loader it is a stage-2 validation failure for that record/slice (Contract 2). On the live path the check runs in `executeFeed` after `sampledNow` is sampled: each FULFILLED slice whose reference time is more than 5 minutes ahead of `sampledNow` is diverted to the fallback path exactly as if its fetch had failed; a slice 5 minutes or less ahead is accepted with its age clamped to 0. Re-evaluation applies the same future check to the displayed slices: a slice more than 5 minutes ahead of the evaluation instant cannot support 'fresh', so health evaluates to at best 'stale'; the slice itself and its labels are unchanged, and ages display clamped at 0. (Example: fresh at 12:00, clock corrected back to 11:50, re-evaluation gives stale, with no slice replacement and no revival.)

**One clock.** All health evaluations use the single now-provider held by the care controller; no module reads the system clock directly for health evaluation or data-age display. The controller's update notification carries the evaluation instant (`evaluatedAtUtc`), and the UI computes every displayed data age from that same instant, so the health state and the age display can never disagree about 'now'. Production injects the real clock; tests and demo rehearsal substitute the provider.

Interface rule: because a Feed's evaluation instant (completion time) does not exist until the fetch settles, the Feed path receives the now-PROVIDER itself, never a pre-sampled instant. `executeFeed` samples the provider exactly once, immediately after its parallel fetch settles, and uses that single instant for the health evaluation, the fallback loader call, and the update's `evaluatedAtUtc`. `displayFromSnapshot` is synchronous, so it receives the sampled instant directly. Feed-layer functions that must stamp a completion time (the species resolver's `resolvedAtUtc`) receive the same provider. `normalizeSpecies` never reads a clock and returns a SpeciesDraft with `resolvedAtUtc: null` (Contract 2); `resolveSpecies` replaces it by calling its provider at the moment its own fetch settles, before returning.

Operation sequence (race guard): a monotonically increasing sequence number is taken by every Feed start AND by every city change. Only the latest sequence's outcome may be applied. A Feed result that finishes after a newer sequence number was taken (by a later Feed or by a city change) is discarded entirely: it must not update the creature, the health state, the specimen label, the data-age indicator, or the loading indicator. A city change therefore invalidates any in-flight Feed; the newly selected city's snapshot display is the latest operation and owns the screen and the loading state.

Periodic re-evaluation (every 60 seconds, and when the tab becomes visible again) (suspended while a Feed is in progress — see above) recomputes slice ages from the displayed slices' reference times with no network access. Only the all-live case can change this way (fresh becomes stale when a reference time crosses 30 minutes). Snapshot and emergency slices keep their sources, so a stale or emergency display never becomes fresh without a Feed; recovery to fresh happens only through a Feed whose result is all-live and within the threshold.

Initial display and city change: slices come from the snapshot bundle, so the state is stale by this table (the creature is born wilted). If a snapshot slice is missing or invalid, that feed uses the emergency constant and the state is emergency.

### Contract 2 — Snapshot bundle schema (normalized only)

The bundle files store ONLY the app's normalized value types, never raw API responses:
- weather.json: an object { cities: { <cityId>: WeatherValues } }, where WeatherValues = { temperatureC: number, humidityPct: number, weatherCode: number, windSpeedKmh: number, windDirectionDeg: number, precipitationMm: number, observedAtUtc: string (UTC ISO 8601) }.
- seismic.json: SeismicValues = { eventCount: number, maxMagnitude: number | null, anyTsunami: boolean, generatedAtUtc: string (UTC ISO 8601) }.
- species.json: an array of SpeciesValues records indexed by canonicalName, where SpeciesValues = { scientificName: string, canonicalName: string, usageKey: number, matchType: string, klass: string | null, family: string | null, phylum: string | null, genus: string | null, resolvedAtUtc: string (UTC ISO 8601, non-null) }. resolvedAtUtc is the instant the name was resolved via species/match during the staging validation pass.

  Two species value types exist. The INTERMEDIATE type, SpeciesDraft, has the same fields with `resolvedAtUtc` always null before stamping; it is produced by `normalizeSpecies`, which never reads a clock. The COMMITTED type, SpeciesValues, has a non-null ISO string `resolvedAtUtc`; it is produced by `resolveSpecies` after stamping the draft with its own fetch-settle time, and it is the only type stored in bundles. The statement 'null resolvedAtUtc means emergency' applies only to committed values in bundles and loader output: the built-in emergency constant, which was never resolved, is the only species value carrying `resolvedAtUtc: null` in loader output, and a SpeciesDraft never leaves the feed layer. A city's record is the one whose canonicalName equals the city's speciesName.
- manifest.json: { bundle: string, schemaVersion: number, fetchedAtUtc: string, sources: object } — the PRODUCTION bundle's manifest.json is generated only by scripts/refresh-snapshot-bundle.ts, never hand-edited; the Phase 4 test fixture under app/src/data/snapshots-test/ is hand-authored test data and is not the production bundle.

Writers and readers: the MCP refresh_* tools stage candidates in exactly this normalized format; scripts/refresh-snapshot-bundle.ts is the only writer of the live bundle. loadSnapshot validates ONLY this normalized schema; it never runs the live-API normalizers on bundle data. A slice that fails validation is treated as missing and falls back to the emergency constant for that feed.

Bundle commit procedure: candidates are staged under scripts/staging/; the refresh script validates schemas and city/species coverage, generates manifest.json, runs the pre-commit load-equivalence check below, and replaces all four files as one set. If validation fails before the marker is written, the existing bundle stays untouched.

Phased failure rule (identical in task 6.7). (1) Failures BEFORE the in-progress marker is written (candidate validation failure, backup creation failure, backup integrity check failure) abort the run WITHOUT touching the current bundle and WITHOUT calling `recover(kind)`; any partial backup is discarded. (2) The in-progress marker is written ONLY after the backup has been created AND its integrity verified: for 'update', the `previous/` copy is complete and readable; for 'migration', the raw archive copy is complete and readable; for 'first', no backup exists and the marker records that. (3) Failures AFTER the marker is written (during the bundle copy/swap) run `recover(kind)`. (4) If `recover(kind)` itself fails, the marker is KEPT so the next startup retries recovery; the current bundle state is then reported as unknown rather than assumed good.

**Pre-commit load-equivalence check.** Before the atomic swap, the refresh procedure runs a load-equivalent validation of the CANDIDATE bundle: for all 7 cities, using ONE evaluation instant, it applies the loader's full validation (the schema ladder, the shared semantic validation, AND Contract 1's future-time rule for reference times) and confirms every slice resolves to source 'snapshot' (none to 'emergency'). Only a candidate passing this check may replace the existing bundle.

Display rule: snapshot data is always labeled with the recording date (manifest fetchedAtUtc) and the source state 'snapshot'; it is never presented as live data. Emergency constants are labeled as built-in placeholder data, not as recorded data.

Species reference time: a species slice's reference time is its record's resolvedAtUtc (for a live slice, the instant that feed's own fetch completed, recorded by the feed layer; for a snapshot slice, the resolvedAtUtc stored in the record). The manifest fetchedAtUtc is the bundle recording date used for display; it is NOT the species reference time. For the emergency species constant (resolvedAtUtc: null), the slice reference time is the moment of substitution, and the label must present that species as built-in placeholder data with no resolution time — a substitution time or a bundle recording time must never be shown as a resolution time.

**The snapshot loader is a total function: it never throws.** If the bundle itself is structurally unusable (not an object carrying the four documents), the loader returns all three slices built from the emergency constants and `manifestFetchedAtUtc: null`. `FeedResult.manifestFetchedAtUtc` is therefore `string | null`; when it is null, no recording date exists and the label states that the recording date is unavailable instead of showing a date. A bundle failure must never discard successfully fetched live slices: the Feed path uses the loader only for per-feed fallback slices and this metadata, under the same total-function guarantee.

**Validation ladder.** The loader validates in stages, and every stage's outcome is fixed: (0) Outer shape — the bundle is not an object, or any of the four documents is missing or not of the expected container type (weather/seismic/manifest objects, species array): the WHOLE bundle is unusable → all three slices emergency, manifestFetchedAtUtc: null. (1) Per-document content — a document whose container is right but whose content fails the Contract 2 schema (including value ranges): only that feed is substituted with its emergency constant; the other feeds are unaffected. (2) Per-record — individual species records that are not objects or fail the schema are skipped; if no valid record matches the city's speciesName, the species feed alone is substituted. (3) Manifest — if manifest.fetchedAtUtc is missing or not a parseable ISO 8601 string, manifestFetchedAtUtc is null (recording date unavailable) while otherwise-valid slices are kept. The loader never throws at any stage.

**Validation layers (which layer enforces which rule).** (a) RAW payload rules are enforced by the feed-layer normalizers on live API responses: a raw payload with missing fields, wrong types, an unparseable timestamp, an unknown weather_code, or a non-finite number is rejected and treated as a fetch failure (per-feed fallback per Contract 1). (b) NORMALIZED-schema rules (the ranges and relations below, such as negative precipitation, eventCount -1 or non-integer, eventCount 0 with maxMagnitude present, Infinity) are enforced by the shared normalized validation step defined next, on every path.

**Shared normalized validation.** One shared semantic validation step checks NORMALIZED values: every number finite, the ranges below, eventCount/maxMagnitude consistency, and weather_code present in the weather-code table. It is applied on EVERY path: (1) live: each fetcher's normalized result passes it before `executeFeed` accepts the slice, and a failing slice is treated as a fetch failure (per-feed fallback per Contract 1); (2) snapshot: the loader's validation ladder applies it per record/slice, and a violation is substituted per the ladder; (3) MCP candidates: the refresh script applies it before commit. Implementing tasks (tasks.md): the fetchers in Phase 1 (tasks 1.2, 1.4, 1.6) call it, `executeFeed` (task 5.9) applies it before accepting each fulfilled slice, the loader (task 4.3) applies it in its ladder, and the refresh script (task 6.7) applies it to the staged candidates.

**Weather-code table (single definition).** Every allowed Open-Meteo WMO weather code maps to exactly one body-plan class:

| Body-plan class | weather_code values |
|---|---|
| clear | 0 |
| cloud | 1, 2, 3 |
| fog | 45, 48 |
| rain | 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82 |
| snow | 71, 73, 75, 77, 85, 86 |
| thunderstorm | 95, 96, 99 |

Any code not in this table is invalid (a semantic validation failure). The shared normalized validation step and the body-plan generation BOTH use this one table (tasks 1.2 and 2.4); creature-design.md references it and keeps no list of its own.

Normalized value ranges (validation fails outside them): relative humidity 0–100; wind speed ≥ 0; temperature −90 to 60 (°C); every timestamp field must parse as ISO 8601. Every numeric field must be a finite number (NaN or Infinity is a validation failure). Precipitation must be ≥ 0. Seismic eventCount must be a non-negative integer; eventCount = 0 requires maxMagnitude to be null, and eventCount > 0 requires maxMagnitude to be present. A weather_code not in the weather-code table is a validation failure of that payload/slice. Out-of-range values are validation failures and follow the same fallback path as missing fields.

Staging run-id contract: the orchestrating Kiro session generates one runId (an ISO timestamp string) per refresh run and passes it to all three `refresh_*` MCP tools as an argument and to `scripts/refresh-snapshot-bundle.ts` as a CLI argument. Each refresh tool writes its candidate ONLY into `scripts/staging/<runId>/`. The script reads ONLY that directory and refuses to commit unless all three candidates are present in it — candidates from different runs can therefore never be mixed. Atomicity scope: the replace procedure guarantees the committed bundle is never left half-replaced by a step failure WHEN the run completes normally OR `recover(kind)` succeeds; if `recover(kind)` itself fails, the bundle is NOT asserted usable: the marker is kept, the state is reported as unknown, and the next startup retries recovery before anything else. The procedure does not guarantee against process termination mid-copy — recovery in that case is re-running the script, and the git-committed bundle remains the ultimate fallback. Recovery order: the refresh script writes an in-progress marker before copying. The marker records the run kind: `{ kind: 'first' | 'migration' | 'update', runId }`. ONE recovery procedure, `recover(kind)`, is used by BOTH paths: whenever a run aborts, whether the process died (detected via the marker at startup, before anything else and in particular before saving the current bundle into `previous/`) or an exception occurred mid-run (caught in-process), the SAME `recover(kind)` runs. kind 'first' → delete the partially copied bundle files and return to the no-bundle state (a later run proceeds with a fresh generation); kind 'migration' → restore the bundle directory from `app/src/data/snapshots-previous-raw/`; kind 'update' → restore from `scripts/staging/previous/`. Only after `recover(kind)` completes is the marker cleared. `previous/` may only be overwritten with a validated, complete bundle. Execution precondition: refresh runs are SINGLE-EXECUTION. Two refresh runs must never execute concurrently, because they share `previous/`, the in-progress marker, the production bundle directory and the raw archive. A run started while the marker exists treats it as an interrupted run per the recovery rules; operators and automation must not launch a second run while one is in progress. No locking machinery is added; this is a stated precondition.

First-run and migration cases: the script distinguishes three cases before replacing anything. (1) First generation: no bundle exists yet, so there is nothing to archive. (2) Migration: the existing files in `app/src/data/snapshots/` are the Day-0 RAW API format, not the normalized schema. Before replacing anything, the script archives the raw files AS-IS into `app/src/data/snapshots-previous-raw/`. This archive is explicitly EXEMPT from the rule that `previous/` holds only validated bundles, because the app never loads it; it exists only so a failed first migration can be undone by copying the raw files back and re-running. (3) Regular update: a validated normalized bundle exists and is saved into `scripts/staging/previous/` as described above. The validated-only rule for `previous/` applies from the first validated normalized bundle onward.

### Contract 3 — Seeds and part responsibility

Each part is generated ONLY from its own feed's values — the quantized seed derived from them AND that feed's categorical fields (e.g., species klass/genus, weather code). No part reads another feed's values. The integrated seed influences only the specimen ID.
- Weather seed, derived from quantized weather values (weatherCode; temperature rounded to the nearest 1 degree; humidity in 10% buckets; wind speed in the stitching-map ranges [0,10), [10,30), [30,60), [60,∞) km/h (half-open ranges; a boundary value belongs to the higher range); wind direction in 45-degree sectors; precipitation bucketed as none (0 mm) / light (0 < p ≤ 2 mm) / heavy (p > 2 mm) — the same three categories and the same boundaries as the pattern mapping), drives: body plan and element, bulk and mood, limbs/wings, pattern.
- Seismic seed, derived from quantized seismic values (maxMagnitude rounded to 0.1, null treated as no event; event count bucketed; anyTsunami flag), drives: aura, tremor.
- Species seed, derived from species identity (usageKey and canonicalName), drives: head silhouette family (via the klass, then family, then phylum fallback chain when klass is null) and the display name (genus + city label).
- The health state (Contract 1) drives: color saturation, posture and droop, aura visibility, and whether idle animation runs. Health is never derived from a feed seed.
- An integrated seed (a hash of all quantized values) exists ONLY as the specimen's individual ID string; it never influences shape, color, or any visual property.
- Per-part independence: changing one feed's values must not change another feed's parts (for example, a weather-only change leaves aura and head byte-identical).

Guarantee scope for per-part independence (four layers): (1) CreatureModel fields — each part's model fields are computed only from its own feed's values — the quantized seed derived from them and that feed's categorical fields — per Contract 3. (2) SVG part fragments — under the same health state and the same render conditions, one feed's part fragment is byte-identical regardless of the other feeds' values. (3) Final rendered output — the health state, which is decided from ALL slices' sources and ages per Contract 1, may change the global rendering of every part at once (saturation, droop, aura visibility, animation on/off); that is a health effect, not a leak between feeds, and it is outside the independence guarantee. (4) Specimen ID — a deterministic identifier derived from the QUANTIZED inputs of all feeds; it is NOT guaranteed to change when raw values change within the same quantization bucket, and no collision-freedom is claimed; it is an identifier only and never a visual property.

**Colors are per-part.** Each part's colors are derived from that part's own feed seed: body, limbs and pattern colors come from the weather seed; head colors derived from the body colour, with the species seed giving only a hue micro difference of at most 5 degrees (L69, design v2.30; Corvus keeps a fixed dark blue-grey); aura colors from the seismic seed. The only elements shared across parts are the line style and the rendering language — never a shared color palette. Per-part independence at the SVG level holds for the aura (seismic only), the body (weather only) and the head shape and name (species only); since v2.30 the head colour also follows the weather through the body colour, so a weather change can change the head fragment's colours.

- Wilt rendering responsibility: the SVG renderer owns the wilt shape changes — drooped ears and limbs, a slightly shrunk body, desaturation, aura removed — driven by the health state. These are shape changes, not only a vertical offset.

## Stack
- Vite + TypeScript SPA in `/app`. No backend, no build-time secrets,
  no API keys anywhere (all three feeds are keyless).
- Static hosting: GitHub Pages, deployed from the built SPA as a project
  site under `/<repo>/`. The Vite build MUST set `base: '/<repo>/'`
  (absolute asset paths without the base break).
- Rendering: generative inline SVG (no canvas, no image assets) so a
  creature is fully determined by its seed and can be re-rendered anywhere.

## Data feeds (verified live 2026-11-28/29 — CORS `Access-Control-Allow-Origin: *` on all three; browser-based re-verification from the built app is a mandatory implementation-phase task)
| Feed | Endpoint | Key | Drives |
|---|---|---|---|
| Weather | `https://api.open-meteo.com/v1/forecast` (current: temperature_2m, relative_humidity_2m, weather_code, wind_speed_10m, wind_direction_10m, precipitation) | none (free tier, non-commercial, <10k calls/day, CC-BY 4.0 attribution required) | body plan, mood, limbs/wings (wind), pattern (precipitation) |
| Earthquakes | `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson` | none | aura, tremor (max magnitude, count, significance) |
| Species | `https://api.gbif.org/v1/species/match?name=<scientificName>` | none | head silhouette, name seed |

Rules learned from verification (do not re-derive):
- GBIF species seed = a FIXED list of scientific names resolved with
  `species/match`. Never use `species/search` for seeds: it is full-text
  search and returns unrelated taxa.
- For some names the class rank is absent from the match response
  (measured on Day 0 for Hippocampus kuda); our normalizer represents a
  missing rank as `klass: null`, and seed logic falls back to
  family/phylum when a rank is missing.
- Open-Meteo `current.time` is a LOCAL time string in the requested
  timezone with no offset. The feed layer converts it to a UTC instant
  using the response's `utc_offset_seconds`. ALL timestamps inside the app
  (weather observedAtUtc, seismic generatedAtUtc, species resolvedAtUtc) are UTC ISO
  8601 instants.
- Open-Meteo without a `timezone` parameter returns GMT timestamps; pass
  the city's timezone explicitly.
- USGS feed can legitimately contain 0 features on a quiet day; the
  generator must handle an empty seismic input.

## Determinism
Determinism is defined by Contract 3 (seeds and part responsibility): each part is generated only from its own feed's values — the quantized seed derived from them and that feed's categorical fields — per Contract 3, and the same feed values plus the same city identity always produce the identical creature. No Math.random() anywhere in generation.

## Fallback (a design feature, not a hack)
- The snapshot bundle lives in `app/src/data/snapshots/` (weather.json,
  seismic.json, species.json, manifest.json) and is
  IMPORTED into the build. Vite bundles the JSON into the JS, so after the
  page has loaded the fallback needs no network request at all.
- The app's initial display and every city change render from the snapshot
  (the creature is born wilted); live data arrives only via the Feed action.
- Per-feed fallback inside the Feed action: live → snapshot slice → built-in emergency constant, decided by Contract 1. There is no last-good cache.
- Bundle refresh is a pipeline, not hand edits: the MCP `refresh_*` tools
  only stage candidates in the normalized bundle format defined by Contract 2; `scripts/refresh-snapshot-bundle.ts` validates
  schemas and city/species coverage, generates `manifest.json`, and commits
  all four files as one set. If a failure occurs before the in-progress marker is written, the existing bundle stays
  untouched; after the marker is written, the bundle is restored by `recover(kind)` (Contract 2), and if `recover(kind)` itself fails the bundle is not asserted usable (marker kept, state reported unknown, recovery retried at next startup). The PRODUCTION bundle's `manifest.json` is never hand-edited (the Phase 4 test fixture under `app/src/data/snapshots-test/` is hand-authored test data and is not the production bundle).

## MCP servers (to be built in Kiro sessions during the implementation phase)
Three MCP servers (`weather-mcp`, `seismic-mcp`, `species-mcp`) wired via
`.kiro/settings/mcp.json`. These are Kiro development-workflow tools; the
browser app fetches the APIs directly at runtime (no backend).

The `refresh_*` tools stage candidates only; `scripts/refresh-snapshot-bundle.ts`
is the only writer of the live bundle. It validates all candidates, generates
`manifest.json`, and commits the four files as one set. The committed files on
disk are the artifact; after any commit, `loadSnapshot` must succeed for every
preset city (verified by the contract tests in the specs' tasks).

### Tool contracts

**weather-mcp**
- `get_current_weather({ cityId: string })` → `WeatherValues` for that preset
  city (fetched with the city's coordinates and timezone, normalized,
  `observedAtUtc` in UTC).  
  **Success**: city found, API returns valid payload, normalized values returned.  
  **Failure**: unknown `cityId` → explicit error; API error or malformed payload → error.
- `refresh_weather_snapshot({ runId: string })` → stages a candidate `weather.json`
  covering ALL preset cities, keyed by `city.id`; returns the covered city IDs and the fetch
  time.  
  It writes its candidate ONLY into `scripts/staging/<runId>/` (per Contract 2's staging run-id contract).  
  **Success**: all cities fetched and normalized, candidate staged.  
  **Failure**: if any city fails, the candidate is rejected and the failed city
  IDs are returned.

**seismic-mcp**
- `get_seismic_summary({})` → `SeismicValues` (`eventCount`, `maxMagnitude`,
  `anyTsunami`, `generatedAtUtc` in UTC). A legitimately empty feed is a **success**:
  `eventCount: 0`, `maxMagnitude: null`, `anyTsunami: false`.  
  **Failure**: HTTP error or malformed payload.
- `refresh_seismic_snapshot({ runId: string })` → stages a candidate `seismic.json` from the
  same aggregation; returns `featureCount` and `generatedAtUtc`.  
  It writes its candidate ONLY into `scripts/staging/<runId>/` (per Contract 2's staging run-id contract).  
  **Success**: feed fetched, aggregated, candidate staged.  
  **Failure**: HTTP error or malformed payload.

**species-mcp**
- `resolve_species({ scientificName: string })` → `{ values: SpeciesValues,
  matchType, fallbackChain }` where `fallbackChain` records which ranks were
  used (class → family → phylum) when a rank was missing.  
  **Success**: GBIF resolves the name, normalized values returned.  
  **Failure**: API error, malformed payload, or no match found.
- `validate_species_seed_list({})` → `{ total: 22, exact: <count>, results:
  per-name matchType / usageKey / failure reason }`. **PASS condition**: every
  seed name resolves EXACT (a missing class rank, represented as `klass: null`,
  is acceptable and is not a failure). This tool writes nothing.  
  **Failure**: any name does not resolve EXACT, or API error.
- `refresh_species_snapshot({ runId: string })` → stages a candidate `species.json` built from
  the same validation pass, ONLY when all 22 names pass; reuses the validation
  results instead of fetching twice.  
  It writes its candidate ONLY into `scripts/staging/<runId>/` (per Contract 2's staging run-id contract).  
  **Success**: all names EXACT, candidate staged.  
  **Failure**: any name fails validation; candidate is not staged.

### Hooks

**Trigger semantics (fact-checked)**: Kiro hooks with a file-save trigger fire
when the KIRO AGENT saves or changes matching files during a session. Manual
saves in the editor do NOT trigger them. Whether each trigger behaves as
documented in the current Kiro version must be verified by experiment in the
implementation phase; where a trigger cannot be relied on, the same check runs
as an npm script.

**check-mcp-contracts** (agent file save: `mcp/*/src/**/*.ts`,
`.kiro/settings/mcp.json`, `app/src/types.ts`): boot each server from
`mcp.json`, compare `tools/list` names and input schemas with the contracts
above, call tools with external APIs stubbed to fixed responses and assert the
return shapes.

**check-city-snapshot-coverage** (agent file save: `app/src/data/cities.ts`,
`app/src/care/snapshot.ts`): every preset `city.id` has a `weather.json` key;
every `city.speciesName` matches exactly one `species.json` record; manifest
batch is consistent.

**check-creature-svg** (agent file save: `app/src/creature/seed.ts`,
`app/src/creature/generate.ts`, `app/src/render/svg.ts`): determinism (same
inputs twice → byte-identical SVG), empty seismic → no aura and tremor 0,
`klass: null` → head generated via family/phylum fallback.

**check-care-loop-recovery** (after the care-loop tasks of the chimera-core spec complete):
cold start with the three external feeds blocked renders the wilted snapshot
creature for every city in the fixture bundle (verification against the production bundle for all 7 cities is Phase 9's job); one-feed failure behaves per Contract 1 (per-feed fallback to the snapshot slice, then the emergency constant); a
successful all-live Feed (all reference times within 30 minutes, no invalid future times) restores the fresh creature; otherwise the creature stays wilted per the applicable case.

**Failure handling for every hook**: the check exits non-zero and prints the
offending file and field; the failure is a defect to fix before the work
proceeds, not a warning to ignore.

## Repository hygiene
- `/.kiro` lives at the repo root and is NEVER added to .gitignore
  (hackathon rules: hiding it can disqualify the submission).
- MIT license at repo root.
