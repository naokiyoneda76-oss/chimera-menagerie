# Chimera Core — Requirements

## Introduction

The chimera-core feature is the merged specification for Chimera Menagerie: it covers both creature generation (stitching a single monster from three planetary data feeds) and the care loop (the Feed action that re-fetches live data and revives the creature).

The creature is a visual representation of real-world conditions right now: its body plan maps to weather patterns (Open-Meteo), its aura pulses with seismic activity (USGS M4.5+ past day), and its head reflects a fixed species assigned to that city and resolved against the GBIF taxonomy backbone. Every visual element is deterministic: identical feed values plus the same city identity always produce the identical creature.

The health state is decided by **Contract 1** in `.kiro/steering/tech.md` (health state decision table, reference-time definitions, partial failure, periodic re-evaluation, initial display). The snapshot bundle format is defined by **Contract 2** in `tech.md` (normalized schemas, writers and readers, bundle commit procedure, display rules). Seeds and part responsibility are defined by **Contract 3** in `tech.md` (which feed drives which parts, per-part independence, wilt rendering responsibility).

**There is NO last-good cache** anywhere in this design. The per-feed fallback priority is: live result → snapshot slice → built-in emergency constant. The snapshot bundle is imported into the build (no runtime download); after the page has loaded, rendering from snapshot data needs no network request at all. On first load and on every city change, the creature is generated from the bundled snapshot for that city and shown wilted; live fetching happens only through the Feed action.

This feature must work in-browser with no backend, no API keys, and render entirely from generated SVG. It must handle edge cases gracefully (empty earthquake feeds, missing GBIF taxonomic ranks, stale data) and remain testable throughout the hackathon judging period.

## Requirements

### REQ-1: City Selection and Initial Display

**User Story**: As a visitor, I want to select a city so that I see a creature generated from that location's planetary data, starting from the recorded snapshot bundle and shown wilted until I feed it live data.

**Acceptance Criteria**:

1.1. WHEN the app first loads THEN the system SHALL generate the creature from the bundled snapshot for the selected city and render it in the wilted state.

1.2. WHEN the visitor selects a different city THEN the system SHALL generate the creature from the bundled snapshot for that city and render it in the wilted state.

1.3. The system SHALL NOT fetch live data on load or on city change; live fetching happens only via the Feed action (REQ-8).

1.4. The UI SHALL make clear the creature was born from a recorded snapshot, showing the recording date (from `manifest.json` `fetchedAtUtc`) and that feeding it live data revives it only when all three feeds return live data AND every reference time is within 30 minutes. Otherwise it stays wilted, the copy states the four non-revival cases distinctly: (a) old live data: all feeds returned live data but some reference time is older than 30 minutes, so the creature stays wilted because the data is OLD (health stale), no snapshot or emergency fallback is involved, and the copy says the data is old; (b) failed-feed fallback: a feed failed, so that slice falls back to its snapshot or the emergency constant, and the copy reflects the fallback; (c) clock inconsistency: all slices are live and not old, but re-evaluation demoted the health to stale because a reference time lies in the future relative to the (corrected) clock, and the copy states that the device clock appears to have changed and that feeding again restores freshness only if the (re-)Feed returns all-live data with all reference times within 30 minutes and no invalid future times (otherwise the creature stays wilted per the applicable case); it does NOT say the data is old and does NOT mention a fallback; (d) guard-held stale: the health is stale ONLY because the monotonic guard is holding a demotion (e.g. the clock was corrected back and has since returned to normal), so no slice is old, failed, or more than 5 minutes in the future (an INVALID future time); branch (d) is selected whenever the candidate health computed from the current slices is fresh but the displayed health is stale (i.e. the demotion is held only by the monotonic guard), regardless of which earlier event caused the demotion; the copy states that the creature stays wilted until the next successful Feed, and it does NOT blame old data, a failure, or the clock. Exception: if no recording could be loaded (every slice is emergency), the copy states the creature was born from built-in placeholder data and no recording date is shown. If the bundle's recording date is unavailable (manifest fetchedAtUtc missing or invalid), the label states that the recording date is unavailable and shows no date, while snapshot slices are still shown as snapshot.

1.5. The snapshot bundle SHALL be imported from `app/src/data/snapshots/` into the build, so after the page has loaded the initial creature needs no network request.

1.6. IF a snapshot slice for the selected city is missing or fails schema validation THEN the system SHALL fall back to the built-in emergency constant for that feed, and the health state SHALL be emergency per Contract 1.

### REQ-2: Weather Mapping to Body Plan, Mood, Limbs, and Pattern

**User Story**: As a visitor, I want the creature's body to reflect current weather conditions so that I can see the data visualized as physical form.

**Acceptance Criteria**:

2.1. WHEN `weather_code` indicates clear conditions THEN the system SHALL render a smooth round body silhouette.

2.2. WHEN `weather_code` indicates cloud conditions THEN the system SHALL render a puffy segmented body silhouette.

2.3. WHEN `weather_code` indicates fog conditions THEN the system SHALL render a blurred, layered outline body silhouette.

2.4. WHEN `weather_code` indicates rain conditions THEN the system SHALL render a droplet body silhouette.

2.5. WHEN `weather_code` indicates snow conditions THEN the system SHALL render a faceted/crystalline body silhouette.

2.6. WHEN `weather_code` indicates thunderstorm conditions THEN the system SHALL render a jagged, spiked body silhouette.

2.7. WHEN `temperature_2m` is warmer THEN the system SHALL render a larger, upright body posture.

2.8. WHEN `temperature_2m` is colder THEN the system SHALL render a compact, hunched body posture. Posture rule: the CreatureModel determines the creature's NATURAL posture from its data inputs (including temperature, e.g. hunched when cold). Health modifies it: fresh renders the natural posture as-is; stale or emergency applies the wilt deformation ON TOP of the natural posture.

2.9. IF `relative_humidity_2m` is provided THEN the system SHALL incorporate it into the bulk/mood calculation alongside temperature.

2.10. WHEN `wind_speed_10m` indicates calm conditions THEN the system SHALL render stubby legs.

2.11. WHEN `wind_speed_10m` indicates breezy conditions THEN the system SHALL render long limbs.

2.12. WHEN `wind_speed_10m` indicates storm conditions THEN the system SHALL render wings or sails.

2.13. IF `wind_direction_10m` is provided THEN the system SHALL tilt the creature's posture according to the wind direction.

2.14. WHEN `precipitation` is zero or absent THEN the system SHALL render a plain hide pattern.

2.15. WHEN `precipitation` is light THEN the system SHALL render a speckled pattern.

2.16. WHEN `precipitation` is heavy THEN the system SHALL render stripes or drip patterns.

### REQ-3: Seismic Mapping to Aura and Tremor

**User Story**: As a visitor, I want the creature's aura and movement to reflect recent earthquake activity so that I can see planetary unrest visualized.

**Acceptance Criteria**:

3.1. WHEN the USGS feed contains one or more earthquake events THEN the system SHALL identify the event with the strongest magnitude.

3.2. WHEN the strongest magnitude is identified THEN the system SHALL set the aura size and color heat proportional to that magnitude.

3.3. WHEN the USGS feed contains multiple events THEN the system SHALL set the tremor animation amplitude based on the event count.

3.4. WHEN any earthquake event in the feed has a tsunami flag THEN the system SHALL add a halo ring to the aura.

3.5. WHEN the USGS feed is empty (zero features) THEN the system SHALL render no aura and set tremor amplitude to exactly 0.

3.6. WHEN the USGS feed is empty THEN the system SHALL NOT fail or display an error; the creature SHALL render with no aura and no tremor. (Idle breathing is a separate mood-driven motion and is not governed by this requirement.)

### REQ-4: Species Mapping to Head Silhouette and Name

**User Story**: As a visitor, I want the creature's head and name to be derived from real biodiversity data so that the creature feels like a hybrid of real life forms.

**Acceptance Criteria**:

4.1. WHEN generating a creature THEN the system SHALL select one scientific name from a fixed seed list of species.

4.2. WHEN a scientific name is selected THEN the system SHALL resolve it using the GBIF `species/match` endpoint (NOT `species/search`). Exception: on initial load and on city change the species comes from the snapshot bundle with NO network call; live GBIF resolution happens only through the Feed action.

4.3. WHEN the GBIF response includes a taxonomic `class` field THEN the system SHALL map that class to a head silhouette family (Mammalia, Aves, Reptilia, Amphibia, Actinopterygii, Cephalopoda, Insecta, Arachnida, etc.).

4.4. IF the matched record has no class rank (represented as `klass: null` by our normalization) THEN the system SHALL fall back to the `family` or `phylum` field for head silhouette selection.

4.5. WHEN the GBIF response includes a `genus` field THEN the system SHALL stitch the creature's display name from the genus plus the selected city name (e.g., "Hippocampus Tokyo").

4.6. IF the genus is unavailable THEN the system SHALL fall back to the matched record's canonicalName as the name seed.

4.7. WHEN generating a creature THEN the system SHALL pass the city's identity (its id and its label) as an explicit input to the generation function, and the display name SHALL be stitched from the genus plus the city label.

4.8. The species freshness used by Contract 1 is the resolution time of the scientific name via `species/match` (the resolution/fetch time). The GBIF taxonomy backbone is a reference database, not a live observation feed; the resolution time records when WE looked the name up, never an observation of the species, and species freshness measures only how long ago that lookup happened. The care rhythm applies the same 30-minute clock to the species resolution time, but UI wording MUST phrase species age as time since resolution, never as an observation time. No document or label may describe the species slice as observed or live wildlife of the city.

### REQ-5: Determinism and Per-Part Independence

**User Story**: As a hackathon judge, I want identical feed inputs to produce the identical creature so that I can verify the generation is reproducible and not randomized.

**Acceptance Criteria**:

5.1. WHEN two generation runs receive identical weather data THEN the system SHALL produce byte-identical SVG body plans, moods, limbs, and patterns, under identical health state and render conditions (the CreatureModel guarantee is unchanged, see REQ-5.6).

5.2. WHEN two generation runs receive identical seismic data THEN the system SHALL produce byte-identical auras and tremor amplitudes, under identical health state and render conditions (the CreatureModel guarantee is unchanged, see REQ-5.6).

5.3. WHEN two generation runs receive identical species data for the same city THEN the system SHALL produce byte-identical head silhouettes and display names, under identical health state and render conditions (the CreatureModel guarantee is unchanged, see REQ-5.6).

5.4. The system SHALL NOT use `Math.random()` or any other source of non-determinism in the generation pipeline.

5.5. WHEN feed values are quantized (rounded temperature, wind speed ranges, magnitude buckets) THEN the system SHALL apply consistent quantization rules across all runs.

5.6. Identical (feed values, city identity) SHALL produce an identical CreatureModel. Byte-identical SVG is guaranteed only under identical (feed values, city identity, health state, render conditions).

5.7. Each body part SHALL be generated ONLY from its own feed's seed per Contract 3, with the guarantee scoped in four layers: (1) CreatureModel fields — each part's model fields are computed only from its own feed's values — the quantized seed derived from them and that feed's categorical fields — per Contract 3; (2) SVG part fragments — under the same health state and the same render conditions, WHEN only the weather values change THEN the aura and head fragments SHALL remain byte-identical, WHEN only the seismic values change THEN the body and head fragments SHALL remain byte-identical, and WHEN only the species values change THEN the body and aura fragments SHALL remain byte-identical; (3) final rendered output — the health state, decided from ALL slices per Contract 1, MAY change the global rendering of every part at once (saturation, droop, aura visibility, animation); that is a health effect, not a leak between feeds, and is outside this guarantee; (4) the specimen ID is derived from the quantized inputs of all feeds (REQ-5.8) and is not part of this guarantee.

5.8. The integrated seed (a hash of all quantized values) SHALL be used ONLY as the specimen's individual ID string; it SHALL NOT influence shape, color, or any visual property. The specimen ID is a deterministic identifier derived from the QUANTIZED inputs; it is NOT guaranteed to change when raw values change within the same quantization bucket, and no collision-freedom is claimed.

### REQ-6: Rendering as Generated SVG and Single Creature

**User Story**: As a visitor, I want the creature to render instantly in the browser without loading external images so that the experience is fast and self-contained, and I want to see one creature at a time so that my focus remains on the current planetary snapshot.

**Acceptance Criteria**:

6.1. WHEN the creature is rendered THEN the system SHALL generate inline SVG markup.

6.2. The system SHALL NOT load external image assets (PNG, JPG, etc.) for any part of the creature.

6.3. The system SHALL NOT use HTML Canvas; all rendering SHALL be SVG.

6.4. The creature stage SHALL be at least min(90vw, 560px) wide on a 1280x720 viewport, and the creature SHALL occupy at least 60% of the stage height.

6.5. WHEN a creature is generated THEN the system SHALL display exactly one creature on the screen.

6.6. The system SHALL NOT render a collection or gallery of multiple creatures.

6.7. WHEN the visitor selects a different city THEN the system SHALL replace the current creature with a new one, not add to a collection.

### REQ-7: Per-Part Provenance and Specimen Label

**User Story**: As a visitor, I want to see which data source each part of the creature came from, so that the stitching is legible.

**Acceptance Criteria**:

7.1. The specimen label SHALL state that body, mood, limbs and pattern come from Open-Meteo weather for the selected city.

7.2. The label SHALL state that aura and tremor come from USGS earthquake data.

7.3. The label SHALL state that the head and name come from the GBIF-resolved species, showing its scientific name.

7.4. The label SHALL show each feed's source state as `live`, `snapshot`, or `emergency` (never `cache`; there is no last-good cache).

7.5. The label SHALL show the reference time of each feed, using the reference-time kinds defined in Contract 1: weather model valid time (observedAtUtc), seismic feed generation time (generatedAtUtc), species resolution time (resolvedAtUtc). Exception: for an emergency slice, no real reference time exists and none is displayed; the substitution instant is never shown under a reference-time-kind label.

7.6. WHEN a feed's slice is from the snapshot bundle THEN the label SHALL show the bundle recording date (from `manifest.json` `fetchedAtUtc`) for that feed. If the bundle's recording date is unavailable (manifest fetchedAtUtc missing or invalid), the label states that the recording date is unavailable and shows no date, while snapshot slices are still shown as snapshot.

7.7. WHEN a feed's slice is the built-in emergency constant THEN the label SHALL state it is built-in placeholder data, not recorded or live data.

### REQ-8: Feed Action

**User Story**: As a visitor, I want to feed the creature so that I can refresh its data and see how it changes with new planetary conditions.

**Acceptance Criteria**:

8.1. WHEN a visitor triggers the feed action THEN the system SHALL re-fetch weather data from Open-Meteo for the current city with the city's timezone parameter.

8.2. WHEN a visitor triggers the feed action THEN the system SHALL re-fetch earthquake data from the USGS M4.5+ past-day GeoJSON feed.

8.3. WHEN a visitor triggers the feed action THEN the system SHALL re-fetch species data from GBIF for the current city's species seed.

8.4. WHEN the feed action is in progress THEN the system SHALL display a loading state indicator.

8.5. WHEN the feed action is in progress THEN the system SHALL keep the previous creature visible on screen (not blank or hide it).

8.6. WHEN all three feeds return successfully THEN the system SHALL regenerate the creature from the new feed values.

8.7. The system SHALL provide exactly one care action; no other care interactions SHALL be in scope.

### REQ-9: Health State and Recovery

**User Story**: As a visitor, I want to see the creature revive when fed fresh data and wilt when data ages, so that I can observe the planet's data aging over a viewing session.

**Acceptance Criteria**:

9.1. The health state SHALL be decided by Contract 1 in `.kiro/steering/tech.md` applied over the three feed slices (live, snapshot, or emergency).

9.2. WHEN a Feed action completes with all three feeds returning live values AND all reference times are at most 30 minutes old THEN the creature SHALL be fresh: full color palette, the creature's natural posture (as determined by the CreatureModel from its data inputs, including temperature, e.g. hunched when cold) rendered as-is with limb positions, aura restored if the seismic data has events, idle animation restored.

9.3. WHEN a Feed action completes with any feed having failed THEN the failed feed SHALL fall back per Contract 1 (snapshot slice, then built-in emergency constant) and the creature SHALL NOT be fresh.

9.4. Recovery to the fresh appearance SHALL NOT require a page reload; feeding with fresh data SHALL be sufficient.

9.5. WHEN recovery occurs THEN the transition from wilted to fresh SHALL be visually clear (the creature revives).

9.6. WHEN weather data is fetched THEN the system SHALL record the valid time of the modeled current values (the response's `current.time`, interpreted using `utc_offset_seconds` from the response).

9.7. WHEN seismic data is fetched THEN the system SHALL record the feed generation time from `metadata.generated` in the USGS feed.

9.8. WHEN species data is fetched THEN the system SHALL record the resolution time (the time the city's scientific name was resolved via `species/match`).

9.9. The system SHALL display a data-age indicator showing the age of the oldest reference timestamp, computed from real reference times only (emergency substitution instants are excluded; if every slice is emergency, the indicator states the age is unavailable), phrased 'as of X min ago' (never 'observed'); the specimen label SHALL name each timestamp's kind (weather model valid time, seismic feed generation time, species resolution time).

9.10. The 30-minute threshold is a deliberate design choice giving the demo a legible rhythm (a creature visibly ages within a viewing session). Note that 15 minutes is the model data time step while the underlying forecast models update on multi-hour cycles, so the threshold is NOT an allowance for a missed update cycle.

9.11. All feed timestamps SHALL be normalized to UTC ISO 8601 by the feed layer (weather local time converted using the response's `utc_offset_seconds`), and staleness SHALL be computed on instants, independent of the viewer's timezone.

### REQ-10: Wilted Rendering

**User Story**: As a visitor, I want to see an obvious visual change when data goes stale or falls back so that I know the creature needs feeding.

**Acceptance Criteria**:

10.1. WHEN the health state is stale or emergency THEN the system SHALL render the creature with a desaturated color palette.

10.2. WHEN the health state is stale or emergency THEN the system SHALL render drooped ears and limbs and a slightly shrunk body (shape changes, not only a vertical offset).

10.3. WHEN the health state is stale or emergency THEN the system SHALL remove the aura.

10.4. WHEN the health state is stale or emergency THEN the system SHALL display a visible "data is stale" or fallback cue in the UI.

10.5. WHEN the creature is rendered from snapshot fallback data THEN the system SHALL render the creature in the wilted state.

10.6. The wilted state SHALL be obvious at a glance; subtle visual differences are NOT sufficient.

10.7. WHEN the creature is in the wilted state THEN idle animation (if any) SHALL be stopped.

10.8. WHEN the health state is emergency (at least one part rendered from the built-in emergency constants) THEN the system SHALL render the creature wilted as in stale, and the specimen label SHALL additionally state that the affected part uses built-in placeholder data, not recorded or live data.

### REQ-11: Snapshot Fallback

**User Story**: As a hackathon judge, I want the demo to always show a creature even when live feeds are unreachable so that I can evaluate the submission without network dependencies.

**Acceptance Criteria**:

11.1. WHEN a weather feed fetch fails (network error, non-200 status, or malformed payload) THEN the system SHALL load weather data from the bundled snapshot slice for that city; if that slice is missing or fails schema validation, the system SHALL use the built-in emergency constant for weather.

11.2. WHEN a seismic feed fetch fails (network error, non-200 status, or malformed payload) THEN the system SHALL load seismic data from the bundled snapshot slice; if that slice is missing or fails schema validation, the system SHALL use the built-in emergency constant for seismic.

11.3. WHEN a species feed fetch fails (network error, non-200 status, or malformed payload) THEN the system SHALL load species data from the bundled snapshot record for that city; if that record is missing or fails schema validation, the system SHALL use the built-in emergency constant for species.

11.4. WHEN any feed is loaded from the snapshot bundle THEN the system SHALL render the creature in the wilted state per Contract 1.

11.5. The system SHALL NOT display an error screen or blank creature area when feeds fail.

11.6. The snapshot bundle SHALL be located in `app/src/data/snapshots/` and SHALL contain the normalized value types defined by Contract 2 in `.kiro/steering/tech.md`: `weather.json` (object `{ cities: { <cityId>: WeatherValues } }`), `seismic.json` (SeismicValues), `species.json` (array of SpeciesValues records indexed by canonicalName), and `manifest.json` with metadata including `fetchedAtUtc`, `sources`, `bundle`, and `schemaVersion`. The bundle format stores ONLY the app's normalized value types, never raw API responses.

11.7. The demo SHALL never show a dead or blank creature area; fallback rendering is a design feature, not a failure mode. This guarantee covers external API outages and a fully offline viewer after the app has loaded; if the page itself cannot load, that is outside the guarantee.

### REQ-12: Periodic Re-evaluation

**User Story**: As a visitor, I want the creature to reflect data age accurately while I view it, so that I see it wilt when data crosses the staleness threshold.

**Acceptance Criteria**:

12.1. WHILE the page remains open THEN the system SHALL re-evaluate the creature's health every 60 seconds using the displayed data's timestamps, without any network access.

12.2. WHEN re-evaluation finds the data has crossed the staleness threshold THEN the system SHALL transition the creature to the wilted state and update the data-age indicator.

12.3. The system SHALL also re-evaluate when the tab becomes visible again.

### REQ-13: Fetch Robustness

**User Story**: As a visitor, I want the app to handle network issues cleanly so that slow or malformed responses do not break the experience.

**Acceptance Criteria**:

13.1. Each feed fetch SHALL time out after 8 seconds, and a timeout SHALL be treated as a fetch failure.

13.2. A payload that fails validation (missing or wrongly typed required fields, or an unparseable timestamp) SHALL be treated as a fetch failure.

13.3. WHEN feed requests overlap (e.g. a city change during a feed action) THEN only the latest request's result SHALL update the UI.

### REQ-14: First-Screen Comprehension

**User Story**: As a first-time visitor, I want to understand why the creature looks wilted and what I should do next without watching a video or reading external documentation, so that the app is self-explanatory.

**Acceptance Criteria**:

14.1. WHEN the app first loads THEN the specimen label and the copy next to the Feed button SHALL state that the creature was born from a recorded snapshot and show the recording date (from `manifest.json` `fetchedAtUtc`). Exception: if no recording could be loaded (every slice is emergency), the copy states the creature was born from built-in placeholder data and no recording date is shown. If the bundle's recording date is unavailable (manifest fetchedAtUtc missing or invalid), the label states that the recording date is unavailable and shows no date, while snapshot slices are still shown as snapshot.

14.2. The UI copy SHALL state conditionally that feeding the creature revives it WHEN all three feeds return live data AND every reference time is within 30 minutes (a re-Feed that returns failures or old data leaves the creature wilted per the corresponding case below); otherwise the creature stays wilted, the copy distinguishes the four non-revival cases distinctly: (a) old live data: all feeds returned live data but some reference time is older than 30 minutes, so the creature stays wilted because the data is OLD (health stale), no snapshot or emergency fallback is involved, and the copy says the data is old; (b) failed-feed fallback: a feed failed, so that slice falls back to its snapshot or the emergency constant, and the copy reflects the fallback; (c) clock inconsistency: all slices are live and not old, but re-evaluation demoted the health to stale because a reference time lies in the future relative to the (corrected) clock, and the copy states that the device clock appears to have changed and that feeding again restores freshness only if the (re-)Feed returns all-live data with all reference times within 30 minutes and no invalid future times (otherwise the creature stays wilted per the applicable case); it does NOT say the data is old and does NOT mention a fallback; (d) guard-held stale: the health is stale ONLY because the monotonic guard is holding a demotion (e.g. the clock was corrected back and has since returned to normal), so no slice is old, failed, or more than 5 minutes in the future (an INVALID future time); branch (d) is selected whenever the candidate health computed from the current slices is fresh but the displayed health is stale (i.e. the demotion is held only by the monotonic guard), regardless of which earlier event caused the demotion; the copy states that the creature stays wilted until the next successful Feed, and it does NOT blame old data, a failure, or the clock.

14.3. A first-time viewer with no prior context SHALL be able to tell from the first screen alone why the creature looks wilted (its data is a recording, not live) and what action brings it back (Feed, which revives it only when all three feeds return live data with every reference time within 30 minutes). Exception: if every slice is emergency (all-emergency birth), the first screen states that the creature was born from built-in placeholder data rather than a recording, and that Feed brings live data and may revive it only under that same condition.
