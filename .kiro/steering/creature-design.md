# Creature design rules

## Stitching map (feed value → body part)

**Body plan / element** ← Open-Meteo `weather_code`, classified by the single weather-code table in Contract 2 (tech.md), which this file references and does not restate. Each class renders as:
- clear → smooth round body
- cloud → puffy segments
- fog → blurred, layered outline
- rain → droplet body
- snow → faceted/crystalline
- thunderstorm → jagged, spiked silhouette

**Bulk / mood** ← `temperature_2m` and `relative_humidity_2m`:
- warmer = larger, upright
- colder = compact, hunched

**Limbs / wings** ← `wind_speed_10m` + `wind_direction_10m`:
- calm = stubby legs
- breezy = long limbs
- storm = wings/sails
- Direction tilts the whole posture.

**Pattern** ← `precipitation`:
- none = plain hide
- light = speckles
- heavy = stripes/drips

**Aura / tremor** ← USGS feed:
- Strongest magnitude sets aura size and color heat.
- Event count sets tremor amplitude (seismic-driven motion).
- A tsunami-flagged event adds a halo ring.
- Empty feed = no aura, tremor amplitude exactly 0.

**Head + name** ← GBIF species (resolved via species/match):
- The taxonomic class picks the head silhouette family (Mammalia, Aves, Reptilia, Amphibia, Actinopterygii, Cephalopoda, Insecta, Arachnida, ...; fall back to family, then phylum, when the class rank is missing, represented as klass: null by our normalization).
- The creature's display name is stitched from the species genus + the city label.

## Consistency axis (how Design is judged)

The creature must read as ONE stitched specimen in a single visual language, never a collage of styles.

Rules:
- (a) Visible stitch seams where parts from different feeds join (dashed seam lines / patch edges) — the Frankenstein stitching is shown, not hidden.
- (b) One line style and one rendering language across all parts, body plans and both health states; palettes are per-part (Contract 3: weather seed for body/limbs/pattern, head derived from the body colour with a species-seed hue micro difference (L69, v2.30), seismic seed for aura); fresh vs wilted differ ONLY by saturation, posture and aura, never by drawing style.
- (c) A specimen-label motif frames the creature: its stitched name, the three data sources, and data age are always presented in the same label style (like a museum specimen tag). The label states the per-part provenance in words: body / mood / limbs / pattern from the city's weather (Open-Meteo); aura / tremor from earthquakes (USGS); head / name from the resolved species (GBIF, showing its scientific name); plus each feed's source state (live / snapshot / emergency) and reference time.
- (d) The page keeps one botanical-lab tone (L68, design v2.29: pale mint vertical gradient `#E1F0E8` to `#A6CBBF` shared by the creature stage and the page, dark ink text with at least 4.5:1 contrast, parchment label) in every state.
- (e) Tremor (seismic-driven, amplitude from event count, exactly 0 when the seismic feed is empty) and idle breathing (mood-driven, runs only in the fresh state) are distinct motions. Both respect the user's `prefers-reduced-motion` setting (animation off when reduced motion is requested).

## Health states

The health state itself (fresh / stale / emergency) is decided ONLY by Contract 1 in tech.md; this file defines how each state LOOKS, never when it applies.

**Fresh**:
- Full color, aura active, idle animation on.

**Stale / wilted**:
- Desaturated palette; drooped ears and limbs; the body slightly shrunk; aura gone; a visible "data is stale" cue.
- These are shape changes (drooping, shrinking), not only a vertical offset — wilting must be obvious at a glance; it is a demo beat, not a subtle state.
- Idle animation stopped.

**Emergency** (at least one part rendered from the built-in emergency constants):
- Same wilted rendering as stale, and the specimen label additionally states that the affected part uses built-in placeholder data, not recorded or live data.

Recovery to the fresh appearance happens only under Contract 1 (a Feed result that is all-live and within the freshness threshold).

## Hard rules
- Deterministic: identical inputs render the identical creature.
- One creature, centered, readable at video-recording size (the demo video is shot from this screen).
- No external image assets; everything is generated SVG.
