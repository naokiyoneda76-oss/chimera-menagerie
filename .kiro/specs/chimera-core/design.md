# Chimera Core — Design

## Overview

Chimera Core is the merged specification for Chimera Menagerie, combining creature generation (stitching a single monster from three planetary data feeds) and the care loop (the Feed action that re-fetches live data and revives the creature) into a single implementation track.

The creature is a visual representation of real-world conditions right now: its body plan maps to weather patterns (Open-Meteo), its aura pulses with seismic activity (USGS M4.5+ past day), and its head reflects a fixed species assigned to that city and resolved against the GBIF taxonomy backbone. Every visual element is deterministic: identical feed values plus the same city identity always produce the identical creature.

This design implements the three contracts defined in `.kiro/steering/tech.md`:
- **Contract 1** (Health state decision): reference-time definitions for each feed, the decision table over slices (live/snapshot/emergency), partial failure behavior, periodic re-evaluation, and initial display rules.
- **Contract 2** (Snapshot bundle schema): normalized value types only, never raw API responses; writers and readers; bundle commit procedure; display rules.
- **Contract 3** (Seeds and part responsibility): weather seed drives body plan/mood/limbs/pattern; seismic seed drives aura/tremor; species seed drives head/name; health state drives saturation/posture/aura visibility; per-part independence; wilt rendering responsibility.

There is **NO last-good cache** in this design. The per-feed fallback priority is: live result → snapshot slice → built-in emergency constant. The snapshot bundle is imported into the build (no runtime download); after the page has loaded, rendering from snapshot data needs no network request at all.

**Module Map Summary**:
```
app/src/
├── types.ts               # Canonical types: WeatherValues, SeismicValues, SpeciesValues,
│                          # FeedSlice<T>, FeedSlices, SnapshotBundle, HealthState, FeedResult, CreatureModel
├── data/
│   ├── cities.ts          # CityPreset: id, label, coordinates, timezone, speciesName
│   └── snapshots/         # weather.json, seismic.json, species.json, manifest.json
│                          # (bundled via JSON imports, normalized format per Contract 2)
├── feeds/
│   ├── weather.ts         # fetchWeather(city) + normalizeWeather(response)
│   ├── seismic.ts         # fetchSeismic() + normalizeSeismic(response)
│   └── species.ts         # resolveSpecies(scientificName, nowProvider) + normalizeSpecies(response)
├── ui/
│   └── creature-view.ts   # detectWebGL, chooseRenderer, mountCreature (dynamic import of three-renderer, SVG fallback)
├── creature/
│   ├── seed.ts            # deriveWeatherSeed / deriveSeismicSeed / deriveSpeciesSeed (one independent seed per feed) + mulberry32 PRNG
│   └── generate.ts        # generateCreature(values, city) → CreatureModel
├── render/
│   ├── scene3d.ts         # buildScene(model, health) → pure, JSON-able scene description (no three, no DOM)
│   ├── three-renderer.ts  # mountThreeCreature(container, model, health): the only importer of 'three'
│   ├── svg.ts             # renderSvg(model, health) → SVG string; fallback when WebGL is unavailable
│   └── label.ts           # renderSpecimenLabel(result) → HTML fragment
└── care/
    ├── snapshot.ts        # pure loader: loadSnapshot(city, bundle, nowUtc) takes the bundle and the clock as arguments (imports no JSON, reads no clock)
    ├── bundled-snapshot.ts # imports the four production snapshot JSON files and exports BUNDLED_SNAPSHOT_BUNDLE (wired in Phase 6)
    ├── feed.ts            # displayFromSnapshot(city, bundle, nowUtc), executeFeed(city, bundle, nowProvider) → FeedResult
    ├── state.ts           # evaluateHealth(slices, now) → HealthState, reevaluate(current, now)
    ├── controller.ts        # CareLoopController: owns the displayed FeedResult, the operation sequence counter,
    │                          # the 60-second timer, visibility re-evaluation, and the loading flag; emits updates via callback
    └── constants.ts       # EMERGENCY_FEED_VALUES constant per Contract 1
```

**Dependency Direction**: `types.ts` ← `feeds/`, `creature/`, `care/`; `render/` depends on creature output only; `care/` orchestrates feeds + creature + render inputs. No module imports 'upwards'. `main.ts` assembles the UI (city picker, Feed button, DOM rendering) and subscribes to the care controller's update callback; the re-evaluation timer, the operation sequence, and the loading state live in `care/controller.ts`, NOT in `main.ts`.

---

## Architecture

### types.ts (Canonical Types)

All shared types are defined here and imported by other modules. Per Contract 2, the normalized value types match exactly:

```typescript
// Feed normalized value types (Contract 2)
interface WeatherValues {
  temperatureC: number;
  humidityPct: number;
  weatherCode: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  precipitationMm: number;
  observedAtUtc: string; // UTC ISO 8601
}

interface SeismicValues {
  eventCount: number;
  maxMagnitude: number | null; // null for empty feed
  anyTsunami: boolean;
  generatedAtUtc: string; // UTC ISO 8601
}

interface SpeciesValues {
  scientificName: string;
  canonicalName: string;
  usageKey: number;
  matchType: string;
  klass: string | null; // "class" is reserved; null when rank is missing
  family: string | null;
  phylum: string | null;
  genus: string | null;
  resolvedAtUtc: string; // instant of the species/match resolution (non-null)
}

// Intermediate type produced by normalizeSpecies (never reads a clock); same fields as SpeciesValues, resolvedAtUtc is ALWAYS null before stamping
type SpeciesDraft = Omit<SpeciesValues, 'resolvedAtUtc'> & { resolvedAtUtc: null };

// The built-in emergency species constant (never resolved)
type EmergencySpeciesValues = Omit<SpeciesValues, 'resolvedAtUtc'> & { resolvedAtUtc: null };

// Feed slice wrapper with source and reference time
interface FeedSlice<T> {
  values: T;
  source: 'live' | 'snapshot' | 'emergency';
  referenceTimeUtc: string; // ISO 8601
}

// Feed slices bundle
interface FeedSlices {
  weather: FeedSlice<WeatherValues>;
  seismic: FeedSlice<SeismicValues>;
  species: FeedSlice<SpeciesValues | EmergencySpeciesValues>;
}

// Snapshot bundle (Contract 2): the four parsed snapshot JSON documents
interface SnapshotBundle {
  weather: { cities: Record<string, WeatherValues> };
  seismic: SeismicValues;
  species: SpeciesValues[];
  manifest: { bundle: string; schemaVersion: number; fetchedAtUtc: string; sources: { weather: string; seismic: string; species: string } };
}

// Health state (Contract 1)
type HealthState = 'fresh' | 'stale' | 'emergency';

// Feed result (output of displayFromSnapshot and executeFeed)
interface FeedResult {
  slices: FeedSlices;
  health: HealthState;
  cityId: string;
  model: CreatureModel;
  manifestFetchedAtUtc: string | null; // bundle recording date from loadSnapshot (display metadata)
}

// Creature model (output of generateCreature)
interface CreatureModel {
  bodyPlan: 'smooth' | 'puffy' | 'blurred' | 'droplet' | 'crystalline' | 'jagged';
  bulk: number; // scale factor derived from temperature/humidity
  posture: 'upright' | 'neutral' | 'hunched'; // derived from temperature
  postureTiltDeg: number; // derived from wind direction
  mood: 'bright' | 'calm' | 'gloomy' | 'electric';
  limbs: {
    type: 'stubby' | 'long' | 'sails' | 'wings';
    count: number;
    sailCount: number;
  };
  pattern: 'plain' | 'speckles' | 'stripes';
  aura: {
    size: number;
    colorHeat: number; // 0–1 scale
    hasHalo: boolean; // tsunami flag
    tremorAmplitude: number;
  } | null; // null when seismic feed is empty
  headFamily: string; // taxonomic class or family/phylum fallback
  displayName: string; // genus + city label
  genus: string | null; // trimmed genus or null (v2.4)
  palettes: {
    body: { primary: string; secondary: string; accent: string }; // weather seed — body, limbs, pattern
    head: { primary: string; secondary: string; accent: string }; // species seed — head tones
    aura: { primary: string; secondary: string; accent: string }; // seismic seed — aura
  };
  specimenId: string; // integrated seed hash as hex string (display only, never influences shape/color)
}

// City preset
interface CityPreset {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  timezone: string;
  speciesName: string; // fixed scientific name from seed list
}
```

**Reference Time Semantics (Contract 1)**:
- **Weather**: `referenceTimeUtc` equals `values.observedAtUtc` (the model valid time, converted from Open-Meteo's local `current.time` using `utc_offset_seconds`).
- **Seismic**: `referenceTimeUtc` equals `values.generatedAtUtc` (the feed generation time from `metadata.generated`).
- **Species**: `referenceTimeUtc` equals `values.resolvedAtUtc` (live: the instant that feed's own fetch completed; snapshot: the resolvedAtUtc stored in the bundle record). For the emergency constant, `resolvedAtUtc` is null: the slice `referenceTimeUtc` is the moment of substitution, and the label shows no resolution time for it (built-in placeholder data). The manifest `fetchedAtUtc` is display metadata (the bundle recording date), never the species reference time.

### data/cities.ts

Fixed city presets with assigned species seeds:

```typescript
export const CITIES: CityPreset[] = [
  {
    id: 'tokyo',
    label: 'Tokyo',
    latitude: 35.6762,
    longitude: 139.6503,
    timezone: 'Asia/Tokyo',
    speciesName: 'Hippocampus kuda' // seahorse
  },
  // ... 6 more cities — the preset cities are exactly the 7 with recorded snapshot coverage: fukuoka, naha, osaka, reykjavik, sapporo, sydney, tokyo
];
```

Coverage guarantee: every `CityPreset.id` has a weather record in `weather.json`; every `CityPreset.speciesName` matches exactly one `species.json` record by `canonicalName`. This is enforced by the bundle commit script and verified by the `check-city-snapshot-coverage` hook.

### feeds/ (Fetchers and Normalizers)

Each module exports two functions:
- `fetch*()`: Fetches the raw API response with an 8-second timeout, validates required fields, throws on HTTP error or malformed payload.
- `normalize*()`: Transforms the raw response into the normalized value type per Contract 2, converting timestamps to UTC ISO 8601.

**feeds/weather.ts**:
```typescript
async function fetchWeather(city: CityPreset): Promise<WeatherValues>;
function normalizeWeather(response: any, timezone: string): WeatherValues;
```

Normalization rules:
- Convert `current.time` (local time string) to UTC using the response's `utc_offset_seconds`: `observedAtUtc = current.time - utc_offset_seconds`.
- `precipitation` is OPTIONAL in the Open-Meteo response: a missing `current.precipitation` defaults to `0` in the normalized `WeatherValues` (where `precipitationMm` remains a required field, filled by the default when absent). A missing `precipitation` is NOT a validation failure and never causes a fallback.
- Validate required fields: `current.temperature_2m`, `current.relative_humidity_2m`, `current.weather_code`, `current.wind_speed_10m`, `current.wind_direction_10m` (all numeric). `current.precipitation` is not in this list; if present it must be numeric.

**feeds/seismic.ts**:
```typescript
async function fetchSeismic(): Promise<SeismicValues>;
function normalizeSeismic(response: any): SeismicValues;
```

Normalization rules:
- Empty feed (zero features): `eventCount: 0`, `maxMagnitude: null`, `anyTsunami: false` (success, not error).
- Aggregate: count features, find max magnitude, check if any feature has `tsunami === 1`.
- Extract `metadata.generated` as `generatedAtUtc` (already UTC).

**feeds/species.ts**:
```typescript
async function resolveSpecies(scientificName: string, nowProvider: () => string): Promise<SpeciesValues>;
// Replaces the normalized record's resolvedAtUtc (null) with nowProvider() called at the moment its own fetch settles, before returning (Contract 1 interface rule).
function normalizeSpecies(response: any): SpeciesDraft;
```

Normalization rules:
- Use `species/match` endpoint (NOT `species/search`).
- Missing `class` rank: normalize as `klass: null`; selection falls back to `family` → `phylum` → generic.
- Extract: `usageKey`, `scientificName`, `canonicalName`, `matchType`, `klass`, `family`, `phylum`, `genus`.
- `normalizeSpecies` NEVER reads a clock: it returns the record with `resolvedAtUtc: null`. `resolveSpecies` replaces it by calling its `nowProvider` at the moment its own fetch settles, before returning — that feed's own completion time, captured per feed, never the completion time of a parallel batch.

### creature/ (Seed and Generation)

**creature/seed.ts**:
```typescript
function deriveWeatherSeed(weather: WeatherValues): number;
function deriveSeismicSeed(seismic: SeismicValues): number;
function deriveSpeciesSeed(species: SpeciesValues | EmergencySpeciesValues): number;
function mulberry32(seed: number): () => number; // Seeded PRNG
```

Quantization rules (Contract 3, weather seed):
- `weatherCode`: as-is
- `temperatureC`: round to nearest 1°C
- `humidityPct`: round to nearest 10%
- `windSpeedKmh`: bucket into half-open ranges [0,10), [10,30), [30,60), [60,∞)
- `windDirectionDeg`: bucket into 45° sectors
- `precipitationMm`: bucket (none: p = 0, light: 0 < p ≤ 2, heavy: p > 2)

Quantization rules (Contract 3, seismic seed):
- `maxMagnitude`: round to nearest 0.1 (null treated as -1 sentinel)
- `eventCount`: bucket (0, 1–5, 6–10, 11–20, 21+)
- `anyTsunami`: as-is (boolean)

Quantization rules (Contract 3, species seed):
- `usageKey`: as-is
- `canonicalName`: hash to u32

Each function produces its own u32 seed via FNV-1a hash over that feed's quantized values only. Each part of `generateCreature` draws randomness ONLY from its own feed's seed via a dedicated mulberry32 stream. The integrated seed (hash of all quantized values) is used ONLY for the specimen ID string, never for shape/color.

**creature/generate.ts**:
```typescript
function generateCreature(slices: FeedSlices, city: CityPreset): CreatureModel;
```

Inputs: `slices.weather.values`, `slices.seismic.values`, `slices.species.values`, `city.label`.

Per-part responsibility (Contract 3):
- **Weather seed** → body plan, bulk, posture, mood, limbs, pattern
- **Seismic seed** → aura (size, color heat, halo), tremor amplitude
- **Species seed** → head family (klass → family → phylum fallback), display name (genus + city label)
- **Per-part palettes (Contract 3)**: palettes are per-part, not one shared palette. Body, limbs and pattern colors are derived from the weather seed (body plan and mood select within the weather palette); head colors are derived from the body colour with a species-seed hue micro difference (v2.30; before that, from the species seed alone); aura colors derive from the seismic seed. The only elements shared across parts are line style and rendering language.
- **Health state** (computed separately) → saturation, droop shape changes, aura visibility, animation on/off — ALL applied by the renderer from the health state alone; `generateCreature` does not model wilt and takes no health input.

Determinism guarantee: identical (feed values, city identity) → identical `CreatureModel`; identical `(model, health)` → identical scene description from `buildScene` (deep-equal, JSON round-trip safe). Byte-identical SVG applies to the fallback renderer only (`render/svg.ts`, identical model and health). No `Math.random()` anywhere.

### render/ (3D scene, SVG fallback and Label)

**render/scene3d.ts**: `buildScene(model: CreatureModel, health: HealthState): SceneDescription` is pure and returns plain JSON-able parts (kind `sphere|torus|cylinder|cone|tube|ring`, name, position, scale, rotation, color `#rrggbb`, opacity, extra params). It imports neither `three` nor DOM globals, uses no `Math.random` and no clock. The v2.1 design (L39: skull shape and head angle, on top of the L38 v2 composition) is composed as follows. The L38 review rendered a healthy seahorse as a duck or bird because the head was a sphere, the snout hung from its lower front, the head axis was vertical and the neck was a straight column; v2.1 reverses each of these.
- **Body**: an egg-shaped sphere on the ground (scale from bulk and posture factors, tilted by the posture angle). Params `topTaper` and `bottomFull` tell the renderer to narrow the top and fill the bottom.
- **headGroup**: `headGroup: { pivot, tilt, baseTilt }` where `tilt` is the wilt droop, `baseTilt` is the resting downward pitch of the head's long axis (already baked into the head part positions and rotations, so the renderer needs no extra group), and the pivot is the neck base, slightly inside the body top. Head parts (`group: 'head'`: neck, head, eyes, snout, crest, ears, beak) are positioned relative to the pivot. The head width is about 0.51x the body width and it does not sink into the body; only the neck root overlaps. The neck is a `tube` part with a 3 to 4 point centre line (constant radius 0.10x body height) that the renderer turns into a Catmull-Rom tube. v2.1 neck: 4 points, base at the body top, rising and arcing forward (light S) and ending at the rear-lower skull.
- **Head variants by `headFamily`**: Syngnathidae (v2.1; replaced for the seahorse by the v2.12 rebuild below, which supersedes the Syngnathidae description in this paragraph): the skull is an ellipsoid stretched 1.35x along its long axis (forehead, jaw line, back of head), plus a pronounced cheek/jaw ellipsoid (0.7 head radii, widened sideways, elongated along the axis) in the same colour, bulging below and beside the snout root and overlapping the lower skull (declared contact), so the head reads as a face and not a ball plus a tube. The whole head set (skull, snout, eyes, crest) is pitched so the long axis points 20 degrees (0.349 rad, allowed 0.26 to 0.44) below horizontal; the snout points forward and slightly down, never up. The wilt droop (0.49 rad on `headGroup.tilt`) adds on top of this base pitch. Snout: a continuation of the skull axis from its front end, length 0.32H, radius 0.075H at the root to 0.045H at the tip, with a dark tip disc nearly flush with the end. Crest: three round knobs (a short stem cylinder plus a sphere, knob radius 0.025H, 0.04H, 0.032H, graded in size) on the rear-upper skull, leaning back, stems buried in the skull, coloured with the head `secondary` palette colour (never `accent`, which is the complementary hue and floated blue-grey in L38). Eyes: diameter 0.065H (allowed 0.055H to 0.07H, specimen style), on the skull sides near mid height and a little above the snout-root line, ahead of the skull centre. Mammalia: ears, plus a muzzle along a mildly stretched (1.15x), slightly forward-tilted (0.12 rad) skull. Aves: beak along a mildly stretched (1.12x), slightly tilted (0.14 rad) skull. Every other family and unknown strings: neck, head and eyes only, structure unchanged. Limbs follow `model.limbs`.
- **Earthquake**: no ring around the body. `ripples` are flat `ring` parts (`ripple-0..2`) on the ground, 0 to 3 by strength band of `aura.size` (below 0.35: 0, then 1, 2, 3 at 0.35, 0.5, 0.75). Radius and opacity come from `aura.size` and `aura.colorHeat`; colour blends brass `#8a7a3a` to `#d4aa4a` by `colorHeat`. None when `aura` is null or wilted. Body tremor is unchanged.
- **v2.2 (L40, closer to the approved target image)**: changes on top of v2.1, all inside `buildScene`:
  - Palette: skull, cheek and snout use the head `primary`; crest knobs and stems use the head `secondary`; the neck uses the head `primary` so head and neck separate from the body colour.
  - Neck (Syngnathidae): a forward-leaning arc, 4 points with z advancing faster than y near the end (`endZ` 1.7 head radii), so the arc is visible from the 37 degree camera. 4 segment rings (`neck-ring-0..3`, flat cylinders 1.4x the neck radius, 0.022H high, axis along the curve tangent, head `secondary`) sit along the curve (uniform Catmull-Rom sampled in `buildScene`).
  - Head size: `HEAD_WIDTH_RATIO` 0.51 to 0.4335 (skull radius -15%); skull stretch stays 1.35. Target head/body width ratio about 0.50 (L39 measured 0.61).
  - Eyes: diameter 0.08H. Each eye has a white glossy highlight sphere (`eye-highlight-left/right`, radius 0.3x the eye, offset up, forward and outward). The wilt lid scale (0.35 on y) applies to the eye and its highlight, and the highlight offset scales with it.
  - Framing: `framing.height` is the real top of the fresh, ripple-free creature, measured from the part bounds of the family's head (`nominalHeight`), not `2.4` head radii. It is identical for every health. `STAGE_FILL` and the renderer's `CREATURE_STAGE_FRACTION` are 0.80, so the fresh creature fills about 77 to 80% of the canvas height (L39 measured 62.1%).
  - Octopus: `headFamily` `'Cephalopoda'` is an alias of `'Octopodidae'` (`headFamilyOf` prefers `klass`, so the Osaka record arrives as `Cephalopoda`). Both add a `mantle` ellipsoid in the head `secondary` behind and above the skull on a generic skull.
  - The L39 input contracts, determinism, `three` isolation and SVG fallback are unchanged.
- **v2.3 (L41, octopus head and live-path fix)**: changes on top of v2.2:
  - `headFamilyOf` (`creature/generate.ts`): returns the first of (family, klass, phylum) that is in the known head key set {Syngnathidae, Octopodidae, Cephalopoda, Mammalia, Aves, Insecta}, which mirrors the `scene3d.ts` part table. Otherwise the old klass -> family -> phylum -> `'Generic'` fallback. Bug fixed: `feeds/species.ts` maps the GBIF `class` to `klass`, so the live Hippocampus kuda record is klass `Actinopterygii` / family `Syngnathidae`; the old klass-first rule returned `Actinopterygii` and Tokyo got the generic head on the live path (the snapshot path was fine). Osaka now resolves to `Octopodidae` (family) instead of `Cephalopoda`; both stay handled.
  - Octopus (`Octopodidae`, `Cephalopoda`): besides `mantle`, four short arm `tube` parts (`arm-0..3`, head primary, radius 0.2 head radii, 4-point Catmull-Rom arcing down and forward from the head base, spread sideways) and a small `siphon` cone on the side of the mantle.
  - Neck rings, crest stems and crest knobs use `headShade(head.primary)`: the same hue with lightness x0.7, instead of head `secondary` (which turned green next to Tokyo's head and floated).
  - Syngnathidae base tilt 20 degrees to 12 degrees (`SEAHORSE_BASE_TILT_RAD`, 0.209 rad): the fresh snout is closer to horizontal. Allowed range now 0.15 to 0.30 rad.
- **v2.4 (L42, genus propagation and genus micro-features)**: changes on top of v2.3:
  - `CreatureModel.genus: string | null` (`speciesPart` in `creature/generate.ts`): the trimmed `sp.genus`, `null` when absent or blank. It is display-neutral (`displayName` is unchanged) and only selects micro-features in `buildScene`.
  - Insecta (`antenna-left/right` tubes plus `antenna-club-left/right` spheres): two thin Catmull-Rom antennae (radius 0.06 head radii) arcing from the top of the head up and forward, each ending in a club sphere (0.14 head radii); all in `headShade(head.primary)`. Fixes the Naha butterfly reading as a generic round head.
  - Aves: genus `Bubo` adds `ear-tuft-left/right`, flattened cones (z scale 0.45) on the upper skull in `headShade`; genus `Corvus` scales the beak radius and length by 1.3 (`BEAK_CORVUS_SCALE`), keeping the beak base at the root. Fixes the Fukuoka eagle-owl not reading as an owl.
  - Mammalia: genus `Phascolarctos` scales the muzzle radius by 1.4 (`MUZZLE_KOALA_SCALE`) and colours it `headShade(head.primary)` (a dark nose). Fixes the Sydney koala reading as a generic mammal.
  - Pure `buildScene`, determinism, framing (health-independent), `three` isolation, SVG fallback and input contracts are unchanged.
- **v2.5 (L43, fixes after the GPT visual re-review scored 66)**: changes on top of v2.4:
  - Lighting is part of the scene description (`SceneDescription.lighting`, constant `LIGHTING`): hemisphere ambient sky `#E8F1E8` / ground `#7A8470` at 1.25 (was 0.8, ground `#59614D`), key `#FFF0D8` at 1.9 (was 2.2, still the only shadow caster, `PCFSoft`, shadow radius 4 for a softer penumbra), fill `#E4EEF6` at 1.6 (was 0.7) moved to the front at (3, 1.5, 5), rim 0.9. Dark creatures keep a readable face and eyes, and the lower body no longer crushes to black. `three-renderer.ts` reads these values instead of hard-coding them.
  - Octopus: `mantle` is `mantleShade(head.primary)` (same hue, lightness x0.85) instead of head secondary, removing the hat-like colour border. Arms are about 1.4x longer (centre line in head radii: (-0.6, 0.3), (-0.95, 1.0), (-1.5, 1.7), (-2.25, 1.95)), curl down at the tip, and taper: the arm `tube` params carry `radiusStart` (0.2 head radii) and `radiusEnd` (x0.25, `ARM_TIP_RADIUS_RATIO`); `radius` stays as the start radius. `three-renderer.ts` scales each tube ring about its curve point when `radiusEnd` is set. The two front arms (`arm-2`, `arm-3`, the +x side facing the camera) each carry 3 suckers (`sucker-<arm>-<k>`): flattened spheres (z scale 0.45) in `headTint(head.primary)` (same hue, lighter) sitting on the arm surface.
  - Seahorse neck rings: `NECK_RING_RADIUS_MULT` 1.4 to 1.04, so the 4 rings stay as thin bands instead of a bellows. The rings themselves are kept.
  - `style.css`: `--ok` `#3F8F5A` to `#2B7043` (white text contrast 3.97 to about 6.0, WCAG 4.5:1).
  - Pure `buildScene`, determinism, framing, `three` isolation, SVG fallback and input contracts are unchanged.
- **v2.6 (L44, fine adjustments found in the real render check of L43)**: changes on top of v2.5:
  - Seahorse neck rings: colour is `neckRingShade(head.primary)` (same hue, lightness x0.92, `NECK_RING_LIGHTNESS`) instead of `headShade` (x0.7, which read as a dark bellows). Axial thickness `NECK_RING_HEIGHT_RATIO` 0.022 to 0.011 of body height (half). Radius ratio 1.04 and count 4 are kept. Crest stems/knobs, antennae and other parts still use `headShade`.
  - Octopus mantle: `MANTLE_LIGHTNESS` 0.85 to 0.92, so the colour border with the head is even less visible.
  - Octopus suckers: the outward normal is now `SUCKER_FACING`, the unit vector toward the default camera (azimuth 37, elevation 10 degrees), made perpendicular to the arm tangent, instead of the fixed (0.8, 0, 0.35). Suckers sit on the front side seen from the camera. Arms 2 and 3, 3 suckers each, are kept.
  - Pure `buildScene`, determinism, framing, `three` isolation, SVG fallback and input contracts are unchanged.
- **v2.7 (L45, fixes after the GPT visual re-review scored 73; the octopus scored 64 and is the main target)**: changes on top of v2.6:
  - Octopus head is one smooth tall dome: the separate `mantle` part and `mantleShade` / `MANTLE_LIGHTNESS` are removed. The `head` sphere is an ellipsoid with y scale `OCTOPUS_DOME_STRETCH_Y` 1.35 (centre raised so the dome bottom stays where a round head's would be), so there is no shape border and no colour border. The eyes sit on the lower front of the dome surface (eye height -0.2, forward 0.4 head radii). The siphon cone is kept.
  - Octopus arms: 6 (`OCTOPUS_ARMS`, was 4), fanned around the dome base in the order front-left (`arm-0`), front-right (`arm-1`), left-outer, right-outer, back-left, back-right (azimuth about -38, 38, -92, 92, -148, 145 degrees from +z toward +x). Each arm goes outward from the base and then hangs down; reach (1.55 to 2.45 head radii), drop (1.8 to 2.8), tip curl and a small sideways swirl differ per arm, so lengths and curvatures vary. Points beyond the root are pushed outside the body surface and kept above the ground, so arms drape over the body instead of through it. The taper (`radiusStart` / `radiusEnd`, `ARM_TIP_RADIUS_RATIO` 0.25) is kept.
  - Octopus suckers: still 3 each on the two front arms, now `arm-0` and `arm-1` (`SUCKER_ARMS`), but large flat discs: radius `SUCKER_RADIUS_RATIO` 0.17 of the head radius (tapering a little along the arm; was 0.1), z scale `SUCKER_FLATNESS` 0.3, `headTint` colour, on the camera side of the arm (`SUCKER_FACING`). The disc is rotated so its thin axis follows the outward normal (pitch and yaw, not yaw only).
  - Lighting: key 1.9 to 1.7, hemisphere ambient 1.25 to 1.35, key shadow radius 4 to 10 (new `LIGHTING.key.shadowRadius`, read by `three-renderer.ts`). Fill 1.6 and rim 0.9 unchanged. Note: with `PCFSoftShadowMap` in three 0.180 the `shadow.radius` value may have little visible effect; the softer look then comes mainly from the lower key and higher ambient. Checking this is part of the merge-side real render check.
  - Wilted eyes: `WILT_EYE_SCALE_Y` 0.35 to 0.5 for every head family (a half-closed round eye instead of a thin slit; the highlight uses the same scale).
  - Seahorse neck rings: `NECK_RING_RADIUS_MULT` 1.04 to 1.02 (count 4, thickness and shade kept).
  - Legs: each leg ends in a squashed sphere `foot-<i>` (y scale `LEG_FOOT_SQUASH` 0.5, radius = leg bottom radius, resting on the ground). The `leg-<i>` cylinder now starts at the foot centre, so its length is shorter by the cap height.
  - Ripples: lightness x`RIPPLE_LIGHTNESS_MULT` 1.15 (about 15% lighter) on the brass colour, for more contrast with the background `#14261b`. Opacity unchanged.
  - Pure `buildScene`, determinism, framing (health-independent), `three` isolation, SVG fallback and input contracts are unchanged.
- **v2.8 (L47, fixes after the GPT visual re-review scored 70)**: changes on top of v2.7:
  - Diagnosis (pixel check by the supervisor): the octopus "hat" boundary was not a shape. All head parts have the same colour (`#6a778b`) in the scene data, but in the rendered pixels the upper part came out blue-grey and the lower part greenish. The warm key light and the cold fill light acted on a desaturated base colour and produced two different apparent colours. The fix is to make the light colours near neutral and to desaturate less when wilted.
  - Lighting colours (`LIGHTING`): key `#FFEDD2`, fill was `#E4EEF6` (cold) and is now neutral `#E9E4D8`, rim `#D9E4D2`, hemisphere sky `#E6E9E2` and ground `#2A3324`. Intensities unchanged (key 1.7, fill 1.6, rim 0.9, hemisphere 1.35).
  - Shadow: new `LIGHTING.key.shadowIntensity` 0.55, read by `three-renderer.ts` as `key.shadow.intensity` (three 0.180). Key position (-3, 5, 4) to (-2.5, 6.5, 3.5), so the contact shadow is shorter. `shadowRadius` 10 kept.
  - Wilt colour: saturation multiplier 0.30 to 0.45 (`WILT_SATURATION_MULT`), so the base hue survives under light. Lightness change (-10 points, floor 45%) unchanged.
  - Octopus arms (`OCTOPUS_ARMS` now lists four control points `prof` per arm): the front pair (azimuth +-38) starts off-centre and spreads left and right over the front of the body; the outer pair (+-92) stands far out from the body side (about 3 head radii), hangs, and the last control point is above the one before (tip curls up); the back pair is short, with tips that only just show at the silhouette edge. Taper (tip ratio 0.25) kept. Control points are kept clear of the body surface and above the ground in world space, including the wilt droop.
  - Octopus suckers: besides the three on each front arm, the outer arms carry three on the curled-up tip (`SUCKER_TIP_ARMS` 2 and 3, curve parameters `SUCKER_TIP_T`), facing the camera side. Radius ratio `SUCKER_RADIUS_RATIO` 0.17 to 0.20; `headTint` is lighter (lightness x1.5 plus 0.08, was x1.35 plus 0.05). 12 suckers in total.
  - Wilted eyelids: when wilted, every head gets `lid-left` and `lid-right`, a flat sphere in the (wilted) head primary colour, radius `WILT_LID_RADIUS_MULT` 1.15 of the eye radius, y scale 0.4, centred slightly above and outward of the eye, covering the upper half. Fresh heads have no lid. `WILT_EYE_SCALE_Y` returns from 0.5 to 0.7. The highlight moves to the lower, uncovered part of the eye when wilted.
  - Neck rings removed for every head: no `neck-ring-*` parts; `NECK_RING_COUNT`, `NECK_RING_RADIUS_MULT`, `NECK_RING_HEIGHT_RATIO`, `NECK_RING_LIGHTNESS` and `neckRingShade` are deleted. The neck is a smooth tube only (the seahorse still showed a bellows look).
  - Pure `buildScene`, determinism, framing (health-independent), `three` isolation, SVG fallback and input contracts are unchanged.
- **v2.9 (L48, final lighting adjustment and document alignment)**: changes on top of v2.8:
  - Diagnosis (supervisor measurement on the production snapshot): the octopus head is one sphere with one colour (`#629384`, greenish), with lids, 6 arms and 12 suckers present. In the render only the top of the head lost saturation and looked grey, like a separate hat. Cause: the hemisphere light (1.35) washed out the upward-facing surfaces.
  - `LIGHTING` intensities (colours unchanged): hemisphere 1.35 to 1.0, fill 1.6 to 1.25, key 1.7 to 1.85, rim 0.9 kept. Weaker ambient-type light and a stronger key model the whole head by direction instead of flattening its top.
  - Octopus side arms (`OCTOPUS_ARMS` 2 and 3): azimuth +-92 to +-75 degrees, so the arms and their curled-up tips show on the front side of the silhouette. Profile, tip curl, 3 tip suckers each, length and taper unchanged; the world-space clearance loop still keeps the arms outside the body and above the ground.
  - Pure `buildScene`, determinism, framing, `three` isolation, SVG fallback and input contracts are unchanged.
- **v2.12 (L51, seahorse head and neck rebuilt from scratch)**: changes on top of v2.9. The L49/L50 direction (design v2.10/v2.11, PR #58) is replaced by this rebuild, which came out of a GPT difference consultation; PR #58 stays open and unmerged as insurance, and nothing from it is used here. Only the Syngnathidae builder changes: body, legs, feet, ripples, lighting, camera and every other family are untouched.
  - **Units and frame**: `H` is the full creature height (sole to crown top), `H = SEAHORSE_HEIGHT_PER_BODY (1.5715) x body height`, the height the earlier body layout gave a neutral seahorse. Spec X is the facing direction, Y up, Z sideways; in the scene description they are z, y, x. `framing.height` equals `H`: the highest crown sphere top is exactly `H`, so the camera framing does not move.
  - **Schema extension (the only one)**: `ScenePart.radiusProfile?: { t, radius }[]` on `tube` parts, `t` the arc-length fraction 0 to 1. `three-renderer.ts` interpolates it linearly per ring (48 rings instead of 24 for profile tubes) and falls back to `radiusStart`/`radiusEnd` or `radius` when it is absent. Used by `neck`, `snout` and `snout-inner` only.
  - **Neck**: one `tube` through five Catmull-Rom points (X, Y, r in H): (0.000, 0.470, 0.120), (-0.035, 0.530, 0.090), (-0.065, 0.600, 0.066), (-0.055, 0.670, 0.065), (+0.015, 0.740, 0.075). The root is inside the body and is the head group pivot (0.47H, following the body top when it sinks in wilt); the top is buried in the rear-lower skull. No cylinders, seams or rings (no `neck-band`/`neck-ring` parts). Six flat ellipsoid belly plates (`neck-plate-0..5`, `headTint(head.primary)`) sit on the front side of the neck only: height 0.04H, width 0.17H at the bottom to 0.10H at the top, protrusion 0.006H, spacing 0.04H along the centre line.
  - **Skull and cheek**: the upper/lower two-stage split is gone. `head` is one ellipsoid with semi-axes (0.160, 0.135, 0.125)H at (0.120, 0.810, 0) and `cheek` one with (0.112, 0.071, 0.108)H at (0.177, 0.745, 0); both use head primary, so there is no seam colour, and the cheek centre lies deep inside the skull. The skull centre is 0.12H (earlier about 0.23H) from the neck root plane, nearer the body. Both are pitched down 6 degrees (`headGroup.baseTilt`, allowed 0 to 10). Note on overlap: with the specified neck top (0.015, 0.740) and skull, the neck centre line is inside the skull for 0.022H and the neck-end sphere (radius 0.075H) sinks 0.099H below the skull surface; the 0.045H minimum is met under the second measure only.
  - **Mouth** (`snout` tube, head primary): pitched 3 degrees down, independent of the skull axis; 0.13H exposed plus 0.035H buried in the skull and cheek; radius profile 0.060H, 0.047H, 0.030H, 0.032H, 0.0425H at 0, 25, 50, 75, 100% (the tip flares). The opening is a rounded `snout-lip` torus, a `snout-inner` tube (open, drawn double-sided by name in the renderer) and a `snout-floor` disc 0.025H below the tip, in `mouthInnerColor` (head shade darkened once more, hue pulled halfway toward orange), never a flush black disc.
  - **Crown**: four tapered supports (`crest-stem-i`, base radius 0.028 to 0.038H, tip radius 0.016 to 0.020H, base 0.03H below the skull surface, running radially from the skull centre) ending in tip spheres `crest-i` at (X, Y, r) = (+0.150, 0.965, 0.022), (+0.048, 0.975, 0.025), (-0.047, 0.910, 0.027), (-0.100, 0.810, 0.023); the last sits at the occiput. The support ends at the sphere centre, so support and sphere overlap by the sphere radius. All in `headShade(head.primary)`.
  - **Eyes**: a group per side: `eye-<side>` (eyeball, semi-axes 0.050, 0.055, 0.026H, neutral white), `eye-iris-<side>` (0.037, 0.039, 0.012H, `headShade(head.secondary)`, 0.008H ahead), `eye-pupil-<side>` (0.025, 0.027, 0.008H, the dark eye constant) and `eye-highlight-<side>` (radius 0.009H). Centre (0.175, 0.810, +-0.102)H, diameter 0.110H, normal turned 18 degrees from the side toward the front. Wilt reuses the L47 mechanism: eyeball, iris and pupil get y scale `WILT_EYE_SCALE_Y`, `lid-<side>` (1.15x radius, y scale 0.4, shaped to the flat eye) is added and the highlight drops to the uncovered lower part. For this flat eye the lid lift is `SEAHORSE_LID_LIFT` 0.4 eye radii (the generic 0.25 hid more than 60% of it); at least 40% of the eye face stays visible, checked by sampling in a test.
  - **Wilt**: the droop is unchanged (0.49 rad about the neck root, on the whole head group); the body-top sink moves the pivot with it. Colours go through the same `wiltColor`.
  - **Tests**: the L41 to L48 seahorse-specific tests (skull, cheek, 0.32H snout with tip disc, three crest knobs, 0.08H eyes, neck arc) are replaced by structure tests: neck radius profile root > middle, no band/ring parts, belly plates on the front only, skull and cheek in one colour slot, mouth pitch at most 5 degrees, 4 crown parts with one at the occiput, eye diameter ratios and yaw, wilted eye visibility, schema field whitelist. 187 to 194 tests. `tsc`, build and the real-render check are merge-side (no `node_modules` in the sandbox).
- **v2.13 (L52, seahorse head blind-read improvements)**: changes on top of v2.12. The L51 render, shown to a fresh GPT conversation without the species name, returned the seahorse as the first candidate for the first time (head 78 points, whole body 61 points). That reader named five remaining reasons it could not be called at a glance; v2.13 answers exactly those five and nothing else. Only the Syngnathidae builder changes; body, legs, feet, ripples, lighting, camera and every other family are untouched. Coordinates are as in v2.12 (H based, X front, Y up, Z sideways). Numbers below are in v2.12 spec units; the assembly scale (item 5) multiplies them on output.
  1. **Mouth tip (read as a trumpet or nozzle)**: tip radius 0.0425H to 0.036H (`SEAHORSE_MOUTH_PROFILE`, last point); opening diameter about 0.050H to 0.038H (`SEAHORSE_MOUTH_OPENING`); `snout-lip` tube radius 0.005H to 0.0035H (`SEAHORSE_LIP_TUBE`). `mouthInnerColor` lightness is now midway between `headShade` and the old darker tone (hue pull toward orange and saturation floor unchanged), so the opening no longer reads as a black circle. Colours still follow the palette derivation rules.
  2. **Crown (read as separate spheres and rods)**: tip sphere radii 0.8x (0.0176, 0.020, 0.0216, 0.0184H); support tip radii lowered to 0.013 to 0.015H so the sphere stays larger than its support; burial depth 0.025H to 0.04H (`SEAHORSE_CROWN_BURY`); the tip centre stands 0.035 to 0.055H off the skull surface (`SEAHORSE_CROWN_PROTRUSION`; measured 0.038, 0.0435, 0.038, 0.0365H). Count (4) and layout (vertex to occiput) are kept; to reach the protrusion range on the longer skull, tip 0 moved from (0.150, 0.965) to (0.152, 0.973) and tip 2 from (-0.047, 0.910) to (-0.058, 0.916); tips 1 and 3 are unchanged.
  3. **Skull (read as a sphere)**: semi-axes (0.160, 0.135, 0.125)H to (0.185, 0.128, 0.120)H, centre (0.120, 0.810) unchanged. Cheek semi-axes x0.92 to (0.1030, 0.0653, 0.0994)H, centre Y 0.745 to 0.735H.
  4. **Neck (curve hidden behind the body)**: control points P0 to P3 move forward in X by 0.07, 0.06, 0.04, 0.02H (`SEAHORSE_NECK_FORWARD`) to (0.070, 0.470), (0.025, 0.530), (-0.025, 0.600), (-0.035, 0.670); P4 (0.015, 0.740) and the radius profile are unchanged. Belly plates still follow the curve through the existing arc-length placement. Because P0 moved, the head group pivot moves with it (pivot z = 0.07H) so the wilt droop still turns about the neck root.
  5. **Assembly scale (head too small against the body)**: the whole head and neck assembly is enlarged 1.10x about P0 (`SEAHORSE_ASSEMBLY_SCALE`): every offset from P0 and every size is multiplied. The crown top moves from H to about 1.045H, so `framing.height` (computed from the geometry) rises by about 4.5%; this is the accepted small framing change.
  - **Tests**: the pinned values above (mouth tip radius and opening, crown protrusion, burial and radii, skull and cheek radii, neck forward offsets, assembly scale) are asserted; helper conversions in `scene3d.test.ts` use the scaled unit. 194 to 196 tests. `tsc`, build and the real render check are merge-side.
- **v2.14 (L53, seahorse head blind-read 2)**: changes on top of v2.13. The second blind read (render shown without the species name) again returned the seahorse as the first candidate, with overall legibility up to 68 points. By part the weakest were head shape (50 points) and crown (35 points); the reader's prescription was to move from "a round head with a tube attached" to "a horse-like skull that itself runs on into a tubular mouth". v2.14 answers exactly that prescription. Only the Syngnathidae builder changes; neck, belly plates, eyes, cheek, body, other families, lighting and camera are untouched. Coordinates as in v2.12 (H based, X front, Y up, Z sideways), in spec units before the 1.10x assembly scale.
  1. **Skull to snout continuity**: skull semi-axis X 0.185H to 0.20H (Y 0.128 and Z 0.120 kept, centre (0.120, 0.810) kept). A new `muzzle` tube (`SEAHORSE_MUZZLE_*`) sits between the skull front and the snout: 0.06H long, head primary colour, radius 0.08H at its back end (deep inside the skull, 0.05H behind the skull front surface, where the skull cross-section is about as wide) tapering linearly to 0.060H, which is the snout root radius. The snout root now starts at the muzzle front end (0.01H inside it) instead of 0.035H inside the skull, so there is no step. Exposed snout length 0.13H to 0.15H (`SEAHORSE_MOUTH_EXPOSED`), measured from the muzzle front end. Tip radius, opening diameter and lip are as in v2.13.
  2. **Crown as a low crown-like mass**: 5 bumps (was 4) placed on the skull ellipse at 55, 80, 105, 132 and 160 degrees from the front axis, so they follow the arc from the vertex to the occiput; the rearmost is the largest. Support base radii about 1.3x (0.039 to 0.052H), support tip radii 0.011 to 0.014H, tip spheres smaller (0.014 to 0.019H, was 0.0176 to 0.0216H), tip centre 0.030 to 0.037H off the skull surface (allowed 0.025 to 0.040H, `SEAHORSE_CROWN_PROTRUSION`). Colour is `headShade(head.primary)` with lightness x0.92 (`crownShade`), derived from the palette as before.
- **Tests (v2.14)**: muzzle existence, taper (back radius > front radius, front equals the snout root radius 0.060H), length 0.06H, crown count 5 and protrusion within the cap, snout exposed length 0.15H, skull X 0.20H and the crown colour are pinned. 196 to 197 tests. `tsc`, build and the real render check are merge-side.
- **v2.15 (L54, seahorse belly plate tone)**: changes on top of v2.14. Third blind read: first candidate seahorse, "strong"; the platypus and chick readings are gone; the only new remark is that the white neck parts look like a scarf or collar. The plates were `headTint` (lightness x1.5 plus 0.08), bright enough to read as a separate ornament. v2.15 changes colour only, for Syngnathidae only: `neck-plate-*` use `neckPlateTone(head.primary)`, the head primary with lightness +0.05 (`SEAHORSE_PLATE_LIGHTNESS_DELTA`), hue and saturation from the palette unchanged. Plate shape, position, count (6) and protrusion are unchanged, as is every other part. Octopus suckers keep `headTint` (as of v2.16 the sucker rim and the belly strip). Test: plate colour equals `neckPlateTone`, lightness delta 4 to 6 points over head primary, hue and saturation kept, darker than the old tint.
- **v2.16 (L55, octopus head and arms rebuilt)**: changes on top of v2.15. This is a rebuild of the Octopodidae head and arms (alias `Cephalopoda`) based on a GPT difference consultation (a comparison of the current render with a reference image, which listed the head proportion, eye position, arm silhouette and sucker structure as the gaps). It replaces the v2.7/v2.8/v2.9 octopus description above (single tall dome, six arms, flat sphere suckers; `OCTOPUS_ARMS`, `OCTOPUS_DOME_STRETCH_Y`, `SUCKER_*` and `ARM_TIP_RADIUS_RATIO` are removed). Only the octopus builder (`buildOctopusHead`) changes; the seahorse, the other families, lighting, camera, ripples, legs and the care loop are untouched. **Supervisor decision, difference from the reference: the body (weather-derived, shared by every species) is NOT shrunk.** The reference image has a small body; here the body keeps its size and the head and arms are sized to it, so the octopus looks more head-and-arms heavy than the reference. Spec frame: H = full height (ground to crown top), X = left/right, Y = up, Z = front, which is the scene frame as it is (x, y, z); the octopus front is +z, the direction of the default camera and of the seahorse. Because the body is not shrunk, H follows from it: the body top is at `OCTOPUS_BODY_TOP_PER_H` = 0.6H, so H = body height / 0.6 (the crown top is at 1.0H and `framing.height` is about 1.0H). The head group pivot stays the neck base (body top minus `NECK_ROOT_SINK`), so the whole assembly drops and droops with the wilt exactly as before.
  1. **Head (mantle)**: main ellipsoid `head`, semi-axes (0.235, 0.210, 0.200)H, centre Y 0.79H, pitched 3 degrees (`OCTOPUS_TILT_RAD`, allowed 0 to 5). Lower ellipsoid `head-lower`, semi-axes (0.17, 0.085, 0.15)H, centre Y 0.65H, same colour and pitch, which widens the arm roots; at its widest it lies inside the mantle, so there is no step. Head width 0.47H. No neck part. The siphon cone is kept with its old proportions, now placed on the right side of the new mantle.
  2. **Eyes**: four layers per side on the mantle front surface, centre x = +-0.105H, y = 0.755H (the z is solved so the centre lies on the pitched mantle surface), normal turned 20 degrees outward from the front (`OCTOPUS_EYE.yaw`, allowed 15 to 25). White 0.085H wide x 0.075H high (`eye-*`), iris D 0.055H, pupil D 0.036H, highlight D 0.010H, each thinner than the one below; the same layering as the new seahorse eye. The lid (`lid-*`, flat ellipsoid in the head colour) exists in both states: fresh it covers the top 10 to 15% of the eye (measured about 11.5%), wilted it sits lower and still leaves at least 40% visible (measured 51% visible, 48.8% covered), on top of the eye scaleY `WILT_EYE_SCALE_Y` 0.7. Eye white uses the existing `EYE_BALL_COLOR`, pupil `EYE_COLOR`, highlight `EYE_HIGHLIGHT_COLOR`; iris is `headShade(head.secondary)`.
  3. **Arms**: eight `tube` parts `arm-0..7` (`OCTOPUS_ARM_PAIRS` A A B B C C D D; even index left, odd right, mirrored in x), each with `radiusProfile` root 0.070H, middle 0.050H (t = 0.5), tip 0.0175H, closed by a sphere `arm-tip-*` of the tip radius. Lengths 0.39 to 0.52H (spec 0.38 to 0.55), total width incl. radius about 0.90H (spec 0.86 to 0.94). Centre lines are `OCTOPUS_ARM_SPEC` (right arm, left mirrored). A: out to the side with a slight dip, then the tip curls up (last point above the one before). B: hangs down the front centre. C: hangs down the front outside and flares out. D: from behind out to the sides, the shortest pair. The root point is pulled inward until it sits 0.035H (`OCTOPUS_ROOT_OVERLAP`, allowed 0.025 to 0.045) inside the lower ellipsoid. Arms keep clear of the body and the ground in world space (also under the wilt droop, which swings the front arms back toward the body); this pushes points outward only when needed, ignores the lean from the posture tilt so the pairs stay symmetric, and does not change the fresh neutral pose.
  4. **Suckers**: one row per arm on the belly side, each of three parts: `sucker-<arm>-<k>-base` (thin cylinder disc, radius 0.025H), `-rim` (torus, ring radius 0.017H, tube 0.008H, outer diameter 0.050H) and `-dish` (cylinder, radius 0.010H, lower than the rim top). Counts: B and C 7 each, A 5 each, D none (38 in total, 114 parts). Placed along 15 to 90% of the arc length, step 0.048 to 0.060H (the step is `(0.9 - 0.15) x length / (n - 1)` clamped to that range), size shrinking linearly to 0.6x at the last one. Belly direction per pair (`OCTOPUS_ARM_SPEC.belly`): A inner and up, B front, C front and outward. Colours from the head primary: rim `headTint`, dish `headShade(headShade())`, base the 50% mix of the two.
  5. **Belly strip**: `arm-strip-*`, one tube per arm in `headTint(head.primary)`, radius 0.6 x the local arm radius (width 60% of the diameter, spec 55 to 65%), centre 0.64 x the arm radius from the axis, so 80% of the strip is buried; arc range 10 to 95%. The suckers sit on its top.
  - Colour rules: no new hex literals; everything derives from the head palette through `col()` (so wilt desaturation applies). Schema: unchanged since v2.12 (`radiusProfile` is now used by the octopus too). The arm curve for placing suckers and the strip is computed with the same centripetal Catmull-Rom that three.js builds (`arcCurve`), so the parts sit on the drawn tube.
  - **Tests (v2.16)**: arm count and pair types, mirror symmetry, root, middle and tip radii, tip spheres, length, total width and root overlap; head radii, centre, pitch, lower ellipsoid, width and framing; eye layer sizes, position on the surface, yaw and layering; lid coverage fresh and wilted; sucker counts per pair, three parts, sizes, spacing, range, shrink, colours and belly side; strip width, burial and sucker seat; wilt composition and clearance of body and ground. The old octopus tests are replaced. 197 to 200 tests. `tsc`, build and the real render check are merge-side.
- **v2.17 (L56, seahorse flush belly plates and coiled tail)**: changes on top of v2.16, Syngnathidae only; coordinates and the H reference (the assembly H, as for the head parts) are unchanged. (1) **Belly plates flush with the neck.** The user pointed out by eye that the `neck-plate-*` plates "look like pimples". The protrusion above the neck surface drops from 0.004 to 0.008H (0.006H in code) to `SEAHORSE_PLATE_PROTRUSION` = 0.0008H (limit 0.001H), so the plates read as a colour band. Position, count (6), width and colour (`neckPlateTone`) are unchanged. (2) **New part `tail`** (plus the tip sphere `tail-tip`). This is an added feature the user proposed (the curled tail that marks a seahorse); the GPT reference image does not have it, so it is not derived from the reference. One variable-radius tube (`radiusProfile`, root 0.045H to tip 0.012H, closed by a sphere of 0.012H) leaves the lower back of the body at `SEAHORSE_TAIL_ROOT_Y` = 0.24H, in the direction 35 degrees from straight back toward the +x side (the side of the default camera, so part of the coil shows beside the body and the coil plane faces the camera). The first control point sits `SEAHORSE_TAIL_ROOT_BURY` = 0.04H inside the body surface (at least 0.02H required), then the tube runs out and down (quadratic Bezier, horizontal at the root, vertical at the coil start) and curls forward in a spiral of 1.25 turns (centre-line radius 0.10H to 0.02H, centre-line diameter about 0.17H, `SEAHORSE_TAIL_COIL`). The coil centre height is 0.14H, so the lowest tube surface is about 0.03H above the ground (the foot rests at 0). Colour: head primary (`col(head.primary)`), different from the body. The tail is not in the head group: it is a body-side part at world coordinates, so it does not follow the wilt droop; the wilt colour correction applies as for every part. Its height is absolute in H, so it stays above the ground when the body is squashed; the root distance follows the actual body ellipsoid (posture, wilt scale). The coil overlaps itself slightly where the tube is thickest (the tube is fused, not a flaw). **Tests (v2.17)**: plate protrusion at most 0.001H; `tail` exists, tapers (root radius > tip radius, monotonic profile), colour equals head primary and differs from the body, root buried at least 0.02H and inside the wilted body too, no point below ground including tube radius, coil diameter 0.15 to 0.20H, curls back toward the body, part of it outside the body silhouette from the default camera, no head group, wilt colour rule, no tail on other families; the profile-field test now lists `tail`. 200 to 202 tests. `tsc`, build and the real render check are merge-side.
- **v2.18 (L57, brown bear head rebuilt and tail)**: changes on top of v2.17, `Mammalia` with `genus === 'Ursus'` only (Sapporo). Koala (`Phascolarctos`) and generic Mammalia are unchanged. **H** = full height of the creature (ground to the top of the ears); the shared body is not shrunk, so H = body height / `BEAR_BODY_TOP_PER_H` (0.685). Coordinates follow the scene frame (x left/right, y up, +z front). Sizes are full dimensions in H. (1) **Ears**: the cone ears are gone. Each ear is an ellipsoid 0.20H wide x 0.21H high x 0.10H thick, centre at x = +-0.21H on the upper side of the skull (on the skull surface, so the lower half is buried); inner ear: flat ellipsoid of diameter 0.12H on the ear front, colour `headTint(head.primary)`. (2) **Muzzle** ellipsoid 0.27 x 0.21 x 0.18H (about twice the old one), head secondary. **Nose**: separate part `nose`, ellipsoid 0.11 x 0.078 x 0.07H, on the front of the upper half of the muzzle, colour `bearNoseShade(head.primary)` (head primary lightness x0.3, capped at 0.14: near-black brown). (3) **Eyes** centres 0.224H apart (x = +-0.112H, was 0.33H), diameter 0.085H, layers eye / eye-iris / eye-pupil / eye-highlight as for the seahorse and octopus; wilted: eye scaleY and a `lid-*` sphere as before. (4) **Head**: skull semi-axes (0.30, 0.24, 0.26)H, so width 0.60H, no pitch, **no `neck` part**; the head bottom sinks `BEAR_HEAD_OVERLAP` = 0.195H below the body top (allowed 0.175 to 0.215H; measured about 0.20H with the posture tilt) so no neck column shows. (5) **Tail** (from the back-view reference): `tail` sphere of diameter 0.11H, colour `headShade(body.primary)`, centred on the lower back surface of the body (0.45 of the half height below the centre) so half is buried; body-side part (not in the head group). Palette-derived colours, determinism, wilt composition (`col`, head group droop), the framing from real geometry and all other families are unchanged. **Tests (v2.18)**: only Ursus is a bear; no cone parts; ear size and position, lower half buried; inner ear size, position, tint; muzzle size; nose separate, darker than the head shade; eye spacing, diameter and layers; head width 0.60H, no neck, overlap range; ears reach H; tail size, colour, half buried; wilt composition, determinism, framing. 202 to 210 tests. `tsc`, build and the real render check are merge-side.
- **v2.19 (L57b, bear muzzle emphasis)**: changes on top of v2.18, `Mammalia` with `genus === 'Ursus'` only; nothing else changes. Reason: in the L57 blind read the bear was read as a bear but only from the ears; the muzzle was barely visible, leaving room for a hamster or mouse reading. (1) **Muzzle**: size unchanged at 0.27 x 0.21 x 0.18H; centre moved 0.06H forward and 0.02H down (y -0.07 to -0.09H, z 0.20 to 0.26H), so its front is at 0.35H against the skull front at 0.26H (protrusion 0.09H, required at least 0.08H). Colour changes from head secondary to `headTint(head.primary)` (a lighter tint of the head primary, so it reads as a mouth-area surface). (2) **Nose**: enlarged from 0.11 x 0.078 x 0.07H to 0.13 x 0.09 x 0.08H, centre y -0.04H, z 0.325H (front 0.365H, ahead of the muzzle front 0.35H); colour still `bearNoseShade(head.primary)`. (3) No mouth line (the scene has no line part). **Tests (v2.19)**: muzzle front at least 0.08H ahead of the skull front; nose front ahead of the muzzle front; muzzle colour is `headTint` and lighter than the skull; nose size updated. 210 to 211 tests. `tsc`, build and the real render check are merge-side.
- **v2.20 (L58, eagle-owl head rebuilt)**: changes on top of v2.19, `Aves` with `genus === 'Bubo'` only (Fukuoka). `Corvus` and other birds are unchanged. Reason: the Bubo head read as a small ball with a beak and horns; an owl is recognised by the facial disc and the large forward-facing eyes. **H** = owl scale, derived from the shared body width (the weather body is not shrunk): body width = `OWL_BODY_WIDTH_PER_H` (0.77) x H, so a 0.70H head is 0.70 / 0.77 = 91% of the body width in every posture (spec 85 to 97%; 86% when the wilted body widens by 1.06). Coordinates follow the scene frame (x left/right, y up, +z front); sizes are full dimensions in H. The old Bubo `ear-tuft-left/right` cones and the pink-accent forward beak are gone for Bubo. (1) **Head**: skull semi-axes (0.35, 0.21, 0.15)H, so width 0.70H, height 0.42H (width / height 1.667), depth 0.30H, no pitch (`baseTilt` 0), **no `neck` part**; the head bottom sinks `OWL_HEAD_OVERLAP` = 0.12H below the body top. (2) **Facial disc**: two flat ellipsoids `facial-disc-left/right`, 0.32 x 0.31 x 0.13H, centres x = +-0.135H (they overlap at the centre line, a heart-shaped base), colour `headTint(head.primary)`. Centre z 0.082H puts the front 0.008H ahead of the skull at the eye line while the rims sink into it; the largest surface difference over the footprint is about 0.034H, only at the thin lower outer rim (a flat ellipsoid cannot follow the skull curvature further). (3) **Eyes**: not yawed (rotation 0, facing +z), flat discs on the facial disc at x = +-0.135H, y = 0.02H: `eye-*` dark rim D 0.156H (`EYE_COLOR`), `eye-iris-*` D 0.142H, `eye-pupil-*` D 0.086H (`EYE_COLOR`), `eye-highlight-*` D 0.03H; layer centres at -0.008, +0.002, +0.012H from the disc front surface with thickness 0.04, 0.034, 0.026H so each layer front is ahead of the one below. The iris colour is the species constant `OWL_IRIS_COLOR` = `#e8890c` (orange), treated like `EYE_COLOR` / `EYE_BALL_COLOR`: a fixed constant, not palette-derived, and wilt (`col`) still applies. (4) **Ear tufts**: `ear-tuft-{left,right}-{0,1,2}`, three slim ellipsoids per side (widths 0.07 / 0.065 / 0.06H, lengths 0.26 / 0.24 / 0.22H, thickness 0.04H), tilted outward 40 / 47 / 54 degrees from vertical (spec 38 to 55), lower end `OWL_TUFT_BURY` = 0.05H inside the skull, colour `headShade(head.primary)`. (5) **Beak**: `beak` cone, radius 0.04H, height 0.12H, at x = 0 below the eye line, tip down and 0.5 rad forward, root buried in the face, colour `owlBeakShade` (the darkest head-primary shade, the same rule as `bearNoseShade`: lightness x0.3, capped at 0.14); its tip reaches below the facial discs at the centre line. (6) **Chest feathers**: `chest-feather-0..4`, five flat ellipsoids 0.18 x 0.22 x 0.06H fanned (28 degree steps, centred on the fan pivot 0.14H ahead of the skull centre, 0.06H below it, radius 0.14H), colour `headTint(head.primary)`, head group, to cover the head-body seam. Wilt composes as before: every colour goes through `col`, the head group droops, eye layers scale in y by `WILT_EYE_SCALE_Y` and a `lid-*` sphere in the disc tint covers the top. Also `partTop` (framing) now uses the exact vertical reach of an ellipsoid rotated about z, which equals the old formula when rotation z is 0; only the tilted tufts are affected. Determinism and the framing from real geometry are unchanged. **Tests (v2.20)**: only Bubo is an owl; facial disc size, position, tint and step; eye diameters, facing, layering and iris colour; no cone tufts (only the beak is a cone), tuft count, tilt, burial; beak colour, direction, size; head width ratios, no neck, overlap; five chest feathers; wilt, determinism, framing. 211 to 219 tests. `tsc`, build and the real render check are merge-side.
- **v2.21 (L59, raven rebuilt)**: changes on top of v2.20, `Aves` with `genus === 'Corvus'` only (Reykjavik). `Bubo` and other birds are unchanged. Reason: the Corvus head read as a small bird head (about 25/100 legibility as a raven); a raven is recognised by its large beak and throat hackles. **H** = raven scale, derived from the shared body width (not shrunk): body width = `CORVUS_BODY_WIDTH_PER_H` (0.56) x H. Scene frame and full-size dimensions in H as in v2.20. The old Corvus 1.3x pink-accent cone beak and the `neck` tube are gone for Corvus. (1) **Head**: skull semi-axes (0.22, 0.19, 0.21)H, width 0.44H, no pitch (`baseTilt` 0); the head bottom sinks `CORVUS_HEAD_OVERLAP` = 0.06H below the body top. (2) **Connector** `neck-base`: one thick ellipsoid, semi-axes (0.215, 0.14, 0.18)H (width 0.43H), centre (0, -0.16, 0.01)H from the skull centre, head primary; it overlaps the skull and the body. (3) **Beak**: `beak-upper` (0.26 x 0.12 x 0.57H, centre y -0.025, z 0.25H, pitch 0.10 rad) and `beak-lower` (0.19 x 0.07 x 0.52H, y -0.095, z 0.235H, pitch 0.07 rad), both pitched tip down; the upper tip is about 0.32H ahead of the skull front (spec 0.30 to 0.35H; the lower beak is shorter), root width 0.26H; colour `ravenBeakShade` (same rule as `bearNoseShade`: lightness x0.3, cap 0.14). (4) **Eyes**: ball D 0.11H at x = +-0.16H (spacing 0.32H), y 0.04H, on the skull surface with the normal turned outward by the surface angle; layers `eye-*` (white), `eye-iris-*` (D 0.075H, head secondary at 0.55 lightness), `eye-pupil-*` (D 0.045H, `EYE_COLOR`), `eye-highlight-*`, each front ahead of the one below; wilt: y scale `WILT_EYE_SCALE_Y` and a `lid-*` in the head primary. (5) **Hackles**: 28 flat ellipsoids `hackle-*`, about 0.085 x 0.12 x 0.03H: throat upper 8 and lower 8 on the connector/body front, cheeks 3 per side, nape 6. Colour is `headShade` or `headTint` of the head primary, chosen per feather; size (+-15%) and angle (about +-0.1 rad) vary by a stream seeded from the species-seed palette (`fnv1a` + `mulberry32`, no `Math.random`). (6) **Folded wings** `folded-wing-left/right`: world-space (not head group) ellipsoids 0.08 x 0.46 x 0.26H on the body sides at 0.93 of the body half width, pitched 0.45 rad so the tip is behind and below the body centre, leaning 0.15 rad toward the body, colour `headShade(body.primary)`; separate from the legs. Wilt composes as before: every colour goes through `col`, the head group droops, the wings follow the (shrunk, widened) body. Determinism and framing from real geometry are unchanged. **Tests (v2.21)**: raven selection; beak parts, colour, protrusion, root width, pitch; connector width and overlaps; hackle total 28, groups, colours, variation; eye size, spacing, layers; wing existence, colour, tip; wilt, determinism, framing. 219 to 226 tests (two updated, seven added). `tsc` (project), build and the real render check are merge-side.
- **v2.22 (L59b, raven beak rebuilt as tubes)**: changes on top of v2.21, `Aves` with `genus === 'Corvus'` only. **Why**: in the L59 blind judgement the first candidate was the platypus. The two-ellipsoid beak was wide and flat (0.26H wide, 0.12H high) with a rounded flat end, which reads as a bill. A raven beak is deep at the root, narrow, and a wedge that ends in a point with a slight downward hook. Ellipsoids cannot taper to a point with a round section, so the beak is now built from tubes. (1) **Upper beak** `beak-upper`: one variable-radius tube (`radiusProfile`, round section so width equals height). Centre line from inside the skull forward, bending gently down, length about 0.30H, root buried about 0.057H in the skull (at least 0.05H). Radius 0.10H at the root, 0.065H at t 0.5, 0.038H at t 0.8, 0.015H at the tip; `beak-upper-tip` is a sphere of the tip radius closing the end. (2) **Lower beak** `beak-lower`: a shorter tube under the upper one, length about 65% of the upper (about 0.195H), radius 0.06H at the root to 0.012H at the tip, closed by `beak-lower-tip`. (3) **Colour**: both beak parts and both tip spheres use `ravenBeakShade` (darkest head shade, unchanged). (4) **Folded wings**: size 0.07 x 0.46 x 0.22H (long axis kept at 0.46H, flatter and a little narrower), pitched 1.3 rad about x so the long axis runs nearly fore-aft with the flat face along the body side (tip behind and below the body centre), no lean. The frontal (x-y) projected area is about 0.49 of v2.21 (0.0276 H-squared), so it no longer reads as a disc from the front. The wing stays one ellipsoid, so the teardrop is an approximation. Palette rules and determinism unchanged. **Tests (v2.22)**: the beak test now checks two tubes plus tip spheres, the radius profile, tip radius, length ratio, root burial, protrusion and colour; a new wing test checks the frontal area ratio; the throat hackle, eye, connector and wing-existence tests are unchanged. 226 to 227 tests. `tsc` (project), build and the real render are merge-side.
- **v2.23 (L60, koala head rebuilt)**: changes on top of v2.22, `Mammalia` with `genus === 'Phascolarctos'` only (Sydney). `Ursus` and generic `Mammalia` are unchanged. **Why**: the koala read as a small horned mammal, a horse or a hippo. Its three identifying features were missing: big round ears, a tall dark nose, and a wide head with no neck. New `buildKoalaHead`, selected by `isKoala`, in units of H (full height, ground to the ear tops; the body top is at `KOALA_BODY_TOP_PER_H` = 0.565H, so H follows from the shared body). Head-local frame as the bear (origin at the skull centre, +z front). (1) **Ears**: the cone ears are removed. Each side has a round ellipsoid 0.40H wide x 0.42H high (0.12H deep) centred at x +-0.28H, 0.17H above the skull centre, head primary colour; outer edges at +-0.48H, so the width with ears is 0.96H. Inner ear: ellipsoid 0.23H x 0.25H (flat) on the ear front in `headTint` (the lightest head tint). Fringe: 8 spheres of D 0.14H per ear (`ear-fringe-<side>-<i>`, 45 degrees apart from 22.5), centres on the ear outline inset by one sphere radius so they do not widen the 0.96H total, colour halfway between head primary and `headTint`. (2) **Nose**: the L42 muzzle (sphere x1.4) is deleted for Phascolarctos. A single `nose` ellipsoid 0.175H wide x 0.215H high x 0.14H deep sits on the front centre (y 0, centre z 0.20H, front at 0.27H, 0.02H ahead of the skull front), colour `bearNoseShade(head.primary)` (head primary lightness x0.3, capped at 0.14: near-black brown). (3) **Head**: skull 0.60H wide x 0.55H high x 0.50H deep, tilt 0 (`baseTilt` 0), no neck part, 40% of the head height (0.22H) sunk into the body so no neck shows. (4) **Eyes**: D 0.09H, at x +-0.16H (beside the nose, clear of its 0.0875H half width), height = nose centre + 0.0538H (centre of the nose's upper half), on the skull surface. Same layering as the seahorse and octopus: white (`#e9e6dc`), iris (head secondary shade), pupil, highlight, all as ellipsoids stacked forward. Wilted: the same parts through `wiltColor`, eye scaleY 0.7 and a lid per eye as the bear; the head group tilt droop applies as before. Palette rules and determinism unchanged. **Tests (v2.23)**: the L42 koala muzzle test and the L57 koala assertions (cone ear, neck, muzzle) were replaced; new tests cover no cones/no muzzle, ear size and position and the 0.96H width, inner ear tint, 8 fringe spheres per ear on the outline, the independent tall dark nose, head size/tilt/overlap/no neck, eye layers and position, and wilt composition. 227 to 234 tests. `tsc` (project), build and the real render are merge-side; the look is unverified.
- **v2.24 (L61, butterfly rebuilt)**: changes on top of v2.23, `Insecta` only (Naha, Danaus plexippus; the selector `isButterfly` is the head family, so every Insecta record takes this path). Other families are unchanged. **Why**: the Insecta creature read as an ant with antennae or an unidentifiable insect; the biggest gap was that it had no wings. New `buildButterflyHead` and `buildButterflyWings` replace the old generic head set and the `Insecta` switch case. **H** = full height (ground to the antenna club tops in the neutral posture; the framing height is 0.994H for Naha), derived from the shared body width, which is not shrunk: body width = `BUTTERFLY_BODY_WIDTH_PER_H` (0.53) x H. Scene frame: x left/right, y up, +z front; sizes are full dimensions in H unless noted. (1) **Wings (new)**: four flat ellipsoids `forewing-left/right` and `hindwing-left/right`, in the world frame (no head group), behind the head-body seam (z -0.16H and -0.19H, at x +-0.27H, forewing 0.10H above and hindwing 0.13H below the seam, which is the middle of the head overlap zone under the body top). Forewing 0.27 x 0.45 x 0.042H tilted 38 degrees from vertical, top leaning outward; hindwing 0.20 x 0.28 x 0.036H tilted 35 degrees, bottom leaning outward (the spec gives the angle only; sweeping the hindwing down and outward is the reading chosen here). The forewing outer edge sticks out 0.18H beyond the body half width (0.265H) in the front view, and 0.15H beyond the head half width (spec: at least 0.13H); the test checks both in four posture/bulk cases and all health states. (2) **Pattern**: orange ellipsoid patches on the front face (forewing 3, hindwing 2, 0.02H thick) and cream dots near the rim (forewing 4, D 0.036H; hindwing 3, D 0.03H), named `forewing-spot-*`, `forewing-dot-*` and so on, all in the wing frame so they follow the tilt. (3) **Species characteristic colour constants**: `MONARCH_WING_BASE` `#3b2314` (dark brown), `MONARCH_WING_ORANGE` `#e8731a`, `MONARCH_WING_CREAM` `#f3e7bd` are species characteristic colour constants (種の特徴色定数), the same kind of fixed constant as `EYE_COLOR`, `EYE_BALL_COLOR` and `OWL_IRIS_COLOR`. They are the only wing colours allowed outside the palette-derived rules; every other butterfly colour is still derived from the palette. The wilt correction (`col`) applies to them. (4) **Head**: skull semi-axes (0.2875, 0.20, 0.23)H, width 0.575H (about 2.5 x the old 0.23H), `baseTilt` 0; two `cheek-left/right` ellipsoids 0.30 x 0.24 x 0.34H in the head primary at x +-0.13H, y -0.07H, whose centres lie well inside the skull and which neither widen nor lower the outline, so no dividing line shows. **No neck part**: the head bottom sinks `BUTTERFLY_HEAD_OVERLAP` = 0.14H into the body top. (5) **Antennae**: a tube of radius 0.014H per side in `headShade(head.primary)`, rising and bowing outward (roots at x +-0.08H, 0.17H above the skull centre; the tip is 0.36H above it, 0.19H above the root, and rises monotonically); the club is a sphere D 0.10H at the tip; the tip x is 1.7 x the head width / 2, so the tip spacing is 1.7 x the head width (0.98H). (6) **Eyes**: ball 0.20 x 0.21H (depth 0.07H) at x +-0.13H, y +0.02H, normal turned 14 degrees outward (frontal), layers white (`#e9e6dc`), iris (`headShade(head.secondary)`, 0.15 x 0.158H), pupil (`EYE_COLOR`, 0.09 x 0.095H) and highlight (D 0.034H), each front ahead of the one below. (7) **Wilt**: the wings are body-side parts, so they do not follow the head droop (the head group tilt applies to the head, cheeks, antennae and eyes only); their colours go through `col`, and their positions follow the shrunk body seam. The eyes scale in y by `WILT_EYE_SCALE_Y` with a `lid-*` in the head primary, as in v2.20 to v2.23. Determinism and the framing from real geometry are unchanged. The weather limb `wing-N` cones (limb type `wings`) are not a butterfly part and are left as they were. **Tests (v2.24)**: butterfly selection and no neck; four wings with size, tilt, position and no group; pattern counts, colours, face placement and outline; front-view protrusion of at least 0.13H in four posture/bulk cases and three health states; head width, cheek burial, overlap; antenna club size, tip above root, tip spacing 1.7 x; eye size, facing, layering; wilt colours and no droop. The L42 antenna test was updated (the 0.06 head-radius check is replaced). 234 to 242 tests. `tsc` (project), build and the real render are merge-side; the look is unverified.
- **v2.25 (L63, finishing texture polish)**: changes on top of v2.24, texture and fine tuning only; no species silhouette, size or placement changes (blind reads pass for every species). **Why**: external review (73/100) on texture and integration. (1) **Lighting (all species)**: shadows read as hard and the lower body as too dark. All changes are inside the existing `LIGHTING` description and the existing three.js settings (`PCFSoftShadowMap`, `HemisphereLight`), pinned in tests. `key.shadowRadius` 10 to 14 (wider penumbra, applied as `key.shadow.radius`); `key.shadowIntensity` 0.55 to 0.45 (lighter shadow, `LightShadow.intensity`); hemisphere `ambient.ground` `#2a3324` to `#46513f` and `ambient.intensity` 1.0 to 1.1 (lifts surfaces that face down; the ground colour has the larger effect there, the intensity lifts everything about 10%). Key (1.85), fill (1.25), rim (0.9), sky colour and all positions are unchanged. Rationale for the size of the step: the ground term only reaches downward-facing normals, so the underside rises by roughly 0.07 per channel x 1.1 while upward faces gain only the 10% intensity; the total stays moderate so the wilted desaturation and lightness drop still read as a dull creature. The limits are asserted: ambient intensity at most 1.2 and shadow intensity at least 0.3. (2) **Eyelids (all species)**: `WILT_LID_RADIUS_MULT` 1.15 to 1.25 (lid sphere radius / eye radius); the lid depth stays the same because each species derives the lid z scale from this constant, so the lid gets wider and wraps the eye instead of floating as a small ellipsoid. The octopus lid (own constant) `OCTOPUS_LID.semi` [0.047, 0.04, 0.026] to [0.051, 0.0435, 0.026] (x and y x1.085, the same ratio as 1.25/1.15, depth and y/x ratio kept). Eye layers, sizes, lift and out offsets are unchanged. (3) **Koala ear fringe**: `KOALA_FRINGE.sink` = 0.25 (new): each sphere centre moves inward by 0.25 of its radius (0.0175H) along the outline inset, so the join with the ear is buried. Ear size, position and the count of 8 per ear are unchanged. (4) **Owl ear tufts**: the tufts were already in `headShade(head.primary)` (the L42/L58 rule), so the requested colour is already in place and nothing was changed; a test pins that they are the shade and not the tint. Shape and angle are unchanged. (5) **Feet (all species)**: `LEG_FOOT_SCALE` = 1.15 (new): `footR` 0.13 to 0.1495 x bulk; the leg bottom radius follows it. The foot x/z positions are unchanged; the foot centre y is `footR x LEG_FOOT_SQUASH` so it still rests on the ground, which moves it up by 0.0098 x bulk. Determinism and colour derivation rules are unchanged. **Tests (v2.25)**: lighting values and ground colour pinned (L43/L48 tests updated, new L63 test), lid radius ratio 1.25, koala fringe outline test uses the sunk inset, foot radius 0.13 x 1.15 x bulk, owl tuft colour. 242 to 244 tests. `tsc` (project), build and the real render are merge-side; the look is unverified.
- **v2.26 (L64, Save specimen PNG)**: a user-facing addition on top of v2.25; scene description, generation, Feed, city switching and determinism are unchanged. (1) A "Save specimen PNG" button sits in the `feed-row` next to Feed. (2) 3D path: the click handler calls `redraw()` on the active three.js mount (one `renderer.render`) and, in the same synchronous tick, `canvas.toBlob('image/png')`, so the WebGL drawing buffer is still populated; `preserveDrawingBuffer` stays off. (3) SVG fallback path (chosen: rasterize, not button-side disable): the displayed inline SVG is cloned, given explicit pixel width/height from its displayed size, serialized with `XMLSerializer`, loaded as a `data:image/svg+xml` image and drawn on a 2D canvas of that size; the SVG has no external assets, so the canvas is not tainted. Rasterizing was preferred because it keeps the button working in every mode and costs about 40 lines; an async image load is acceptable there because no GL buffer is involved. (4) File name `chimera-<cityId>-<fresh|wilted>.png`, from the current `FeedResult`: `health === 'fresh'` gives `fresh`, `stale` and `emergency` give `wilted`. (5) Size: the canvas bitmap as is, or the displayed SVG size, with no extra scaling (on a high-DPI display the existing renderer's pixel ratio of up to 2 already makes the canvas bitmap larger than its CSS size; nothing is added). (6) Logic lives in `ui/save-png.ts` (pure, DOM-free except the `browser*` helpers); `three-renderer.ts` only exposes `redraw` and `canvas` on its mount. Failures show a message in `#save-note`; the control works in fixture mode because it reads the displayed result. Tests pin the file names for all cities and health states and the redraw-then-capture order (5 tests).
- **v2.27 (L65, final texture micro-adjustment)**: changes on top of v2.26; junctions and shadow only, no species silhouette, size or placement change (blind reads pass for every species). **Why**: external review (82/100) left four points. (1) **Shadow (all species)**: L63 raised `shadowRadius` to 14, but three 0.180 does not use `shadow.radius` with `PCFSoftShadowMap` for directional lights (it is a fixed kernel; confirmed in [three.js forum discussion](https://discourse.threejs.org/t/webgpu-shadow-tests-and-findings/82561/6)), so L45 and L63 had no visible effect on the penumbra, which is why the shadow still read as hard. Options compared: VSMShadowMap (blurs strongly, but light bleeding and artifacts on thin parts like tufts and tubes), a larger PCFSoft map (still a fixed kernel, little change), and `PCFShadowMap`, which honours `radius` in 0.180. Chosen: `PCFShadowMap`, `LIGHTING.key.shadow` `'PCFSoft'` to `'PCF'`, `shadowRadius` 14 to 10 (14 on a 9-tap kernel would band), new `shadowMapSize` 2048 (was a hard-coded 1024; halves the texel size so the wider kernel stays smooth). `shadowIntensity` stays 0.45. The `package.json` range `^0.180.0` stays below 0.181, where the PCF types changed. Ambient intensity 1.1 to 1.15 (kept at or below 1.2); colours, key, fill and rim unchanged. (2) **Koala ear fringe**: `KOALA_FRINGE.sink` 0.25 to 0.45 and new `depthScale` 0.85 (z scale of each sphere; x and y stay 0.14H). Ear size and position and count 8 are unchanged. (3) **Owl beak**: `OWL_BEAK.radius` 0.04 to 0.048 and `height` 0.12 to 0.144 (x1.2), `rootZ` 0.135 to 0.145 (+0.01H forward); `rootY`, pitch, facial discs and eyes unchanged. (4) **Seahorse crown**: `SEAHORSE_CROWN_BURY` 0.04 to 0.048 (x1.2). The tip sphere stays where it is and the stem base moves deeper into the skull, so bump count and angles are unchanged and the visible height stays the same or very slightly lower. Colours follow the existing palette rules and determinism is unchanged. **Tests (v2.27)**: lighting updated (PCF, 10, 1.15, map 2048, renderer source checks), koala sink and depth scale, owl beak constants, crown burial; the owl beak size ceilings in the L58 test relaxed to 0.12 (width) and 0.15 (height). 249 to 253 tests. `tsc` (project), build and the real render are merge-side; the look is unverified.
- **v2.28 (L67, eyelid integration and lighting lift)**: changes on top of v2.27; no species silhouette, size or placement change. **Why**: the last external review said the wilted lids read as separate parts floating on the eyeball, the lower body was too dark, and the owl ear tufts looked like leaves. (1) **Lids (all species with a wilted lid)**: new `WILT_LID_EMBED` 0.3 and `lidSink(semiY, semiZ)` = 0.3 x 2 x min(vertical, depth semi axis). Each wilted lid centre moves that distance toward the eye centre along the eye normal (z for head-aligned eyes, the eye normal for seahorse, octopus, raven and butterfly), so about 30% of the lid thickness is inside the eyeball. The vertical position, scale and so the wilted cover ratio are unchanged. Taking the smaller extent keeps thin lids (octopus, owl, bear) from sinking behind the eyeball. `WILT_LID_RADIUS_MULT` stays 1.25: the lid radius is already larger than the eye radius, so no further widening was applied. (2) **Lighting**: the scene has no separate ambient light, only the hemisphere light, so `LIGHTING.ambient.intensity` 1.15 to 1.3 (+0.15) covers both asks; `shadowIntensity` 0.45 to 0.40. Key, fill, rim and all colours unchanged; palette rules and determinism unchanged. (3) **Owl tufts**: new `OWL_TUFT_WIDTH_MULT` 1.25 applied to the tuft width at build time; `OWL_TUFT_SPEC`, count, angles and positions unchanged. **Tests (v2.28)**: lighting values, lid embed constant, `lidSink`, lid radius and cover ratio, tuft width ratio; older lighting pins updated; the L58 slimness bound relaxed (length > 2.4 x width, width < 0.1). 253 to 256 tests. `tsc` (project), build and the real render are merge-side; the look is unverified.
- **v2.29 (L68, Stage 1: first-impression fix)**: changes on top of v2.28; no species silhouette, size or placement change, and generation is untouched (same input gives the same scene description). **Why**: the GPT design review said the wilted state reads as dead and the dark green stage hides the creature. Stage 1 keeps the renderer and changes the wilted numbers, the stage and the lights. All numbers below are fixed values from the brief unless marked "adopted" (a value I chose inside a given range). (1) **Wilted look (scene description)**: `WILT_SATURATION_MULT` 0.45 to 0.78; `WILT_LIGHTNESS_DELTA` 0.10 to 0.04 (4 points), uniform over the body; `WILT_LIGHTNESS_FLOOR` stays 0.45, so dark parts (pupil, nose, beak) are still not darkened (the existing species-feature exception, unchanged: they go through the same `wiltColor`); `WILT_BODY_SCALE` [1.06, 0.84, 1.04] to [1.02, 0.95, 1.02]; `BREATHE_WILTED` 4.5 s / 0.5% to 4.2 s / 1.3%, and `breathe` gets a new field `axes` ('xyz' fresh as before, 'xz' wilted): the wilted breath scales only x and z of the body (the lateral breath), the height stays still; `three-renderer.ts` applies it. **Droop per species** (`WILT_DROOP_DEG`, resolved by `wiltSpecies(model)` with the same dispatch order as the head builders, written to `headGroup.tilt` and `wilt.headTilt`): seahorse 7, octopus 8, owl 5, raven 8, koala 10, butterfly 6, bear 10, default 9 degrees (was 28 for all; `WILT_HEAD_TILT_RAD` now means the 9 degree default). (2) **Eyelid closure per species** (`WILT_LID_CLOSE`, default `WILT_LID_CLOSE_DEFAULT` 0.32): butterfly 25%, seahorse and raven 30%, octopus, owl, koala, bear 35%. Definition used: the share of the eye height (top to bottom of the squashed eyeball, `WILT_EYE_SCALE_Y` 0.7 unchanged) above the visible lid edge, measured along the eye centre line where the lid front is ahead of the eyeball front. New `lidSolve(close, eyeHy, eyeTz, lidHy, lidTz, dz)` returns the lid centre height ("lift") for that edge and, when the lid is too thin to come in front of the eyeball at the edge (the L67 embed left the koala, bear and octopus lids almost hidden, 0 to 6% before), raises the lid depth semi axis until the edge meets the lid at a 0.8 depth ratio; every builder calls it, replacing the old fixed lifts (`WILT_LID_LIFT` removed, `OCTOPUS_LID.liftWilted` removed, `liftFresh` kept). Measured with the test's own metric before and after: seahorse 0.34, octopus 0.06, owl 0.54, raven 0.56, koala 0.00, butterfly 0.15, bear 0.03, to 0.300, 0.350, 0.350, 0.300, 0.350, 0.250, 0.350 (within 0.001). The L67 embed (`WILT_LID_EMBED` 0.3), lid radius 1.25 x eye radius and lid vertical scale 0.4 are unchanged. (3) **Gaze correction** (`applyWiltEyes`, all species, after the head is built): the iris and pupil move up on the eyeball by R sin(theta) along the eye's own up axis, R = unsquashed eyeball half height, theta = `wiltGazeDeg(droop)` = half the droop clamped to 3 to 6 degrees (seahorse 3.5, octopus 4, owl 3, raven 4, koala 5, butterfly 3, bear 5, default 4.5). **Highlight**: the wilted highlight colour is the layer under it (pupil, else eyeball) blended 0.8 (`WILT_HIGHLIGHT_STRENGTH`, range 0.75 to 0.85) toward the fresh highlight white, so it keeps 80% of the fresh contrast; its position is not moved by the gaze correction (a reflection stays with the light). The generic head (no iris or pupil layer, not one of the seven city species) has no gaze correction. (4) **Stage**: new `render/stage.ts` (no imports) holds `STAGE_BACKGROUND` { top #E1F0E8, bottom #A6CBBF }, `STAGE_GROUND_COLOR` #98BDB0, `STAGE_CONTACT_SHADOW` { #426A60, opacity 0.23 (adopted, range 0.18 to 0.28) }. three.js: the background is a vertical gradient texture (2 x 256 canvas, sRGB, not tone mapped); the ground plane is #98BDB0; a flat soft ellipse (radial alpha mask, 1.25 x the body half width) in #426A60 sits just above the ground; the key light's shadow settings are unchanged. SVG fallback: a `linearGradient` (vertical) and a full-size `<rect data-fragment="stage">` are the first drawn elements, so the PNG export includes them; the SVG's own wilt (desaturation 0.6, scale 0.9) is not part of the scene description and is unchanged. The "data is stale" cue colour `#c9c3a8` to `#2b4338`. (5) **Lighting** (`LIGHTING`, health independent: a test asserts that stale and emergency lighting equal fresh): key #FFEDD2 1.85 to #FFF1DC 2.0 (adopted; range 2.0 to 2.5, the lowest, because the lighter hemisphere ground and the light ground add light); hemisphere sky #E6E9E2 to #F4FBFF, ground #46513F to #A5C0AC, intensity 1.3 to 1.1 (adopted; range 1.0 to 1.4); rim 0.9 to 0.5 (adopted; range 0.4 to 0.6); exposure 1.0 (adopted; range 1.0 to 1.1), new `LIGHTING.exposure` used by the renderer. Fill (#E9E4D8 1.25), all positions and the shadow settings (PCF, radius 10, intensity 0.40, map 2048) are unchanged. (6) **Page CSS** follows the new stage: the page background and `.stage` use the same vertical gradient (`--stage-top`, `--stage-bottom`), `color-scheme: light`. Text colours adjusted for contrast: new `--text` #14281f and `--text-muted` #2b4338 replace parchment and the old muted green on the light page (h1, tagline, data age, feed copy, copy cases, loading, error note, sources, footer); the focus ring changed from parchment to `--ink-2` (parchment is 1.06:1 on the light page); the feed-copy panel background became white at 35% and the specimen-label shadow lighter. Unchanged because they sit on their own dark or parchment backgrounds: select and input (parchment on #14281f), buttons (parchment on #2f5a45; hover #3b6f56), badges (white on #2b7043 and #b3452f), specimen label (#2b2417 on #efe6cc). Contrast ratios (WCAG 2.x), worst case on the darkest gradient colour #A6CBBF unless noted: text 8.81, muted 6.07, feed-copy text 10.85 and muted 7.48 (white 35% over #A6CBBF), error note text 6.59 (warn 25% over #A6CBBF), SVG stale cue 6.07, fresh badge 6.00, stale badge 5.51, button 6.32, button hover 4.69, select and input 12.46, label 12.33, label id at opacity 0.75 5.94; on the lightest colour #E1F0E8: text 13.18, muted 9.08. All at least 4.5:1, pinned by a test that reads `style.css`. Steering `creature-design.md` rule (d) was updated to the new tone. **Tests (v2.29)**: wilt numbers, lighting values, breathing and body scale updated in older tests; new L68 tests for droop per species, closure per species and `lidSolve`, colour rules, gaze and highlight strength, lighting ranges and health independence, stage constants, SVG gradient and the CSS contrast table (new file `render/stage.test.ts`). 256 to 267 tests. `tsc` (project, with the project's own TypeScript) and `npm run build` were not run: `node_modules` is not installed and the sandbox cannot reach the npm registry (checked with a global TypeScript 5.9 and no `three`/`vite` types: no errors outside the `three` import in `three-renderer.ts`). The look is unverified (no real render).
- **v2.30 (L69, Stage 1 continued: colour system v2)**: changes on top of v2.29; no species silhouette, size or placement change, and wilt, lighting and stage are untouched. **Why**: the GPT design review named the head colour (a seed-random hue over the full circle, unrelated to the body) as the largest cause of the creature not reading as one object. The head and appendage colours are now derived from the weather body colour, and the weather palette itself is rebuilt from colourful base colours. All numbers live in `creature/color-rules.ts` (no imports; shared by `generate.ts` and `render/scene3d.ts`). (1) **Body base colour** (fresh HSL, replaces `BODY_HUE` and the old per-mood saturation and lightness shifts): smooth (clear) 36 / 72 / 64 honey gold, puffy (cloud) 265 / 48 / 69 lavender, blurred (fog) 170 / 48 / 67 mint, droplet (rain) 198 / 58 / 61 aqua blue, crystalline (snow) 195 / 48 / 73 ice blue, jagged (thunderstorm) 232 / 50 / 57 blue violet. The old +-12 degree random hue jitter is gone, so the body palette uses no random numbers (the weather stream still drives the limb counts). (2) **Heat**: in the same block as the mood calculation, `heatPull(temperatureC)` (quantized integer temperature, so deterministic) is 0 up to 30 C, rises linearly to `HEAT_PULL_MAX` 0.5 at 40 C and stays there. The base colour moves that share of the way toward coral 12 / 68 / 65 (hue by the shorter way round the circle; saturation and lightness linearly). The 0.5 cap and the 30 to 40 C ramp are adopted values (the brief gave only "30 C and above, stronger"). Wilt (saturation x0.78, lightness -4 points, v2.29) is applied by `col()` on top of the new colours, unchanged. (3) **Head** (the body colour after the heat pull is the parent): primary = body hue + 10 (fixed lean) + species-seed micro difference in [-5, +5), saturation -2, lightness +5 (rules: hue within 20, lightness +3 to +7, saturation -8 to +5). The species seed is used only for that hue micro difference. The old rule (head hue from the seed over 0 to 360) is removed. (4) **Appendages** (legs and feet = body secondary, wings and sails = body accent, generic ears and bear and koala ears = head secondary): hue +28 for secondary and -28 for accent relative to the body (rule: 20 to 35), lightness -4 and +4 (rule: -8 to +8), saturation unchanged. The complement accent (+180 degrees) is no longer used for any palette except the seismic aura, which is unchanged. Bear tail: `headShade(body.secondary)`. Koala ear fringe: mix of head secondary and its light tone. (5) **Light parts** (owl facial disc and chest feathers, bear muzzle and inner ears, koala inner ears; `lightPartTone` in `scene3d.ts`, `head.accent` for the generic beak): lightness +16 and saturation -15 points over the part's parent colour (rules: +12 to +20 and -10 to -20); inner ears are relative to the ear colour (head secondary), the others to the head primary. `headTint` (lightness x1.5 + 0.08, cap 0.88) stays for the octopus suckers and the raven hackles. (6) **Species exceptions kept**: owl iris orange `#e8890c`, butterfly monarch wing pattern constants, koala nose (darkest head shade, lightness <= 0.14) and the octopus suckers (`headTint`, unchanged formula) are not touched. **Corvus (raven) exception**: the head palette is fixed dark blue-grey, primary 218 / 20 / 36, secondary 218 / 20 / 32, accent 218 / 20 / 38 (rule: hue about 218, saturation about 20%, lightness 30 to 40%), whatever the weather; the folded wings now use head secondary (they used the body primary's shade, which would have turned them weather-coloured); the raven has no separate tail feather part. The weather colour shows on the body surface only. (7) **Contract 3 change (important)**: the head colour now depends on the weather (through the body colour) as well as the species seed, so "a weather change leaves the head identical" no longer holds for colours. It still holds for head family, display name and shape, and a weather change still leaves the aura identical; a seismic change still leaves body and head identical; a species change still leaves body and aura identical. The same input still gives the same colours (determinism). The three tests that pinned head independence from weather were changed accordingly (generate.test.ts, render.test.ts x2). **Not changed (open)**: the octopus arms and mantle, the seahorse tail and neck, and the owl ear tufts keep the head primary or its shades (hue difference 0), so ear, arm and tail rules (20 to 35 degrees) apply only to the parts listed in (4); no real render was possible to judge the look of hue-offset parts on those species. **Tests**: new `creature/color.test.ts` (10 tests: exact base table, heat pull, head rules over 240 seeds, appendage rules, light parts, Corvus, species exceptions, wilt on top, determinism); six scene3d tests (bear inner ear, muzzle, tail; owl disc and chest; raven wings; koala inner ear) and three independence tests updated for the new colours. 267 to 277 tests. `tsc` (project) and `npm run build` were not run: `node_modules` is not installed and the sandbox cannot reach the npm registry (global TypeScript 5.9: only the missing `vite/client` types error). The look is unverified (no real render).
- **v2.31 (L70, orbit camera, tap reaction, seahorse neck plates removed)**: changes on top of v2.30; the six other species, colours, wilt, lighting and the care loop are untouched. **Why**: three requests in one task. The ventral neck plates still read as a collar on the seahorse, and the viewer could not turn or touch the creature. (1) **Orbit camera (`render/interaction.ts` + `three-renderer.ts`)**: dragging with the mouse, a finger or a pen (Pointer Events, one active pointer, `touch-action: none` on the canvas so the drag does not scroll the page) turns the creature around its centre. Azimuth is free; polar angle (from the vertical) is clamped to 20 to 75 degrees (`ORBIT_POLAR_MIN`, `ORBIT_POLAR_MAX`); sensitivity 0.005 rad per pixel (`ORBIT_SENSITIVITY`); no inertia. Dragging right turns the creature to the right, dragging down looks more from above. The camera stays orthographic with the same fixed framing, and the lights stay fixed in the world. **Adopted value**: the old start view (elevation 10 degrees = polar 80) lies outside the 20 to 75 clamp, so the start polar angle is 75 degrees (elevation 15 degrees), the nearest allowed view; the start azimuth stays 37 degrees. Saving a PNG captures the current view. (2) **Tap reaction**: a press that ends (`pointerup`) less than 8 px (straight line from `pointerdown`, `TAP_MAX_MOVE_PX`) and less than 350 ms (`TAP_MAX_MS`) after it starts is a tap; a drag never reacts. A tap counts only if a three.js raycast from the pointer hits a creature part (not the ground, the stage or the earthquake ripples). The reaction lasts 700 ms (`REACTION_MS`): a hop of 0.06H fresh / 0.02H wilted (H = `framing.height`, `sin` curve), the head lifted by 6 / 2 degrees against the droop (`headGroup.rotation.x = tilt - lift`), a blink of the eye parts (`eye*` y scale down to 0.1 and back between 20 and 45% of the run), and a white ring on the ground growing to a maximum radius of 1.2W fresh / 0.7W wilted (W = body width, 2 x body scale x) while fading from opacity 0.55. **No accumulation**: every value is set absolutely each frame from the reaction's progress (`reactionPose`, a pure function of time), a tap during a reaction is ignored (`TapReaction.start` returns false), so repeated taps can neither stack nor restart it; at the end every value returns to rest. The animation loop runs only while a reaction is active (or while breathing or tremor already run). With `prefers-reduced-motion` the tap reaction is disabled (adopted: the drag still works, because it is user driven). (3) **Boundary**: the camera angles and the reaction are presentation state outside the scene description. `buildScene` does not import `interaction.ts`, the description has no camera or reaction field, the model and the health state are never written, and the same input still gives the same description (pinned by a test). `interaction.ts` has no `three` import, so node tests cover it. (4) **Seahorse neck plates removed**: the whole "Ventral plates" block in `buildSeahorseHead` (`neck-plate-0..5`) is deleted, with the now unused constants `SEAHORSE_PLATE_*`, `SEAHORSE_PLATE_LIGHTNESS_DELTA`, `neckPlateTone` and the helper `uAtArc`. The neck is the smooth `neck` tube only (unchanged points and radius profile). Crown, mouth, eyes, coiled tail and legs are byte-identical in the description (checked against v2.30 for seven families, fresh and wilted: only the six `neck-plate-*` parts differ, `framing.height` is unchanged). This supersedes the plate sentences in v2.12 to v2.17 above (v2.15 tone, v2.17 flush placement). **Tests (v2.31)**: the L51 plate test is replaced by a no-plates test pinning the exact seahorse part list; the plate name no longer appears in the neck and wilt tests; new `render/interaction.test.ts` (8 tests: sensitivity, clamp, camera offset, tap thresholds, reaction magnitudes, blink and ripple, no accumulation, description determinism and boundary). 277 to 285 tests. **Not verified here**: `node_modules` is missing and the sandbox cannot reach the npm registry, so `npm run build` (tsc with three types and vite), the dist "fixture" check and a real browser run of the drag, tap and touch behaviour were not done (only the `three` import fails the TypeScript check of the non-test sources).
- **Animation values** are in the description: `breathe` is 2.5 s / 2% (all axes) when fresh and 4.2 s / 1.3% (x and z only, v2.29) when wilted; `tremorAmplitude` as before. `framing.height` is the nominal creature height, identical for every health.

**render/three-renderer.ts**: the only module that imports `three`; it is loaded by `ui/creature-view.ts` through dynamic `import()`. `mountThreeCreature` turns the scene description into meshes: head parts go into a `Group` at `headGroup.pivot` with `rotation.x = tilt`, the neck is a `TubeGeometry` of a `CatmullRomCurve3` (v2.12: rings scaled by `radiusProfile` when a tube has one), ripples are `RingGeometry` lying on the ground. Camera: `OrthographicCamera`, starting azimuth 37 degrees and polar angle 75 degrees (elevation 15 degrees; 10 degrees before v2.31), orbited by the user since v2.31 (see the v2.31 entry), fixed framing (creature height about 78% of the stage, taken from `framing.height`, so it does not change with health or ripples). Materials: `MeshStandardMaterial`, roughness 0.82 for body and head, 0.30 for eyes, metalness 0. Lights come from `description.lighting` (v2.29 values): key `#FFF1DC` 2.0, the only shadow caster (PCFShadowMap, shadow intensity 0.40); fill `#E9E4D8` 1.25 at the front; rim `#D9E4D2` 0.5; `HemisphereLight` 1.1 (sky `#F4FBFF`, ground `#A5C0AC`). ACESFilmic tone mapping, exposure from `lighting.exposure` (1.0), sRGB output. Background: vertical gradient `#E1F0E8` (top) to `#A6CBBF` (bottom), ground `#98BDB0` (receives shadows), plus a soft contact-shadow ellipse `#426A60` at 0.23 opacity (all from `render/stage.ts`, v2.29). The canvas has `role="img"`, and its `aria-label` is set with `setAttribute` (never through HTML). Animation: breathing from `description.breathe` and a tiny tremor from the aura tremor amplitude (fresh with aura only). Both stop under `prefers-reduced-motion: reduce`, in which case a single static frame is drawn. `dispose` cancels the frame loop and releases geometries, materials and the renderer.

**ui/creature-view.ts**: `detectWebGL` and `chooseRenderer` decide between `'three'` and `'svg'`; `mountCreature` falls back to `renderSvg` when WebGL is missing, the import fails or construction throws.

**render/svg.ts** is kept as the WebGL-unavailable fallback and keeps the rules below. The REQ-9.2 posture rule holds in both renderers: fresh renders the natural posture as-is, and wilt is applied on top.

**3D wilt rules** (health !== 'fresh', droop plus desaturation, never brown, never a buried face): `headGroup` tilts forward 0.49 rad (28 degrees) about the neck base (the old head sink and nod parameters are gone); body scale factors after posture are scaleY 0.84, scaleX 1.06, scaleZ 1.04; eye parts get local scaleY 0.7 (v2.8) plus a `lid-left` / `lid-right` eyelid sphere over the upper half of each eye, and eyes and snout stay visible; colours get an HSL correction after the base colour (saturation x0.45 since v2.8, lightness -10 points never raised toward the 45% floor, hue kept, warm hues shifted toward yellow-green by at most 15 degrees); no ripples; breathing slows to 4.5 s / 0.5%; tremor 0.


**render/svg.ts**:
```typescript
function renderSvg(model: CreatureModel, health: HealthState): string;
```

Wilt rendering responsibility (Contract 3): The SVG renderer owns the wilt shape changes, driven by `health`:
- If `health === 'stale'` or `health === 'emergency'`:
  - Desaturate palette (blend with grayscale, factor 0.6)
  - Apply droop as shape changes (drooped limb/ear shapes, slightly shrunk body), applied ON TOP of the natural posture from `model.posture`
  - Remove aura (do not render `model.aura`)
  - Set tremor amplitude to 0
  - Stop idle animation (no breathing transform)
- If `health === 'fresh'`:
  - Full color palette
  - Natural posture from `model.posture` rendered as-is, and limb positions
  - Render aura if `model.aura` is non-null
  - Apply tremor and idle breathing animations

**render/label.ts**:
```typescript
function renderSpecimenLabel(result: FeedResult): string;
```

The function reads `result.manifestFetchedAtUtc`; there is no separate date parameter.

Displays:
- Creature stitched name: `model.displayName`
- Escaping rule: every externally sourced string (from GBIF, Open-Meteo or USGS responses or snapshot files, including `scientificName`, `canonicalName`, `genus`, `family` and any `displayName` derived from them) is HTML-escaped before insertion into HTML or SVG markup, OR inserted via `textContent` / DOM text nodes only. This applies to `render/label.ts` and `render/svg.ts`.
- Feed provenance (per Contract 1 reference time kinds):
  - **Weather**: "model valid time" (observedAtUtc)
  - **Seismic**: "feed generated" (generatedAtUtc)
  - **Species**: for `live` and `snapshot` slices, show the record's `resolvedAtUtc` as the resolution time (phrased as "time since resolution"). For an `emergency` species slice, show NO resolution time and label it "built-in placeholder data"; the slice's `referenceTimeUtc` is never presented as a resolution time.
- Source state per slice: `live`, `snapshot`, `emergency`. For an emergency slice, the label shows the source state 'emergency' and does NOT present the slice's `referenceTimeUtc` under a reference-time-kind label ("model valid time", "feed generated"): it is a substitution instant, not a model valid time or feed generation time.
- Guard note: when the displayed health is worse than the slices' ages alone would imply (the monotonic guard is holding the state), the label or indicator adds a short note that the creature stays wilted until the next Feed. This is the fourth explanation branch of REQ-14.2: when the health is stale ONLY because the guard is holding a demotion (e.g. the clock was corrected back and has since returned to normal, so no slice is old, failed, or more than 5 minutes in the future (an INVALID future time); branch (d) is selected whenever the candidate health computed from the current slices is fresh but the displayed health is stale, i.e. the demotion is held only by the monotonic guard, regardless of which earlier event caused the demotion), the copy states that the creature stays wilted until the next successful Feed, and it does NOT blame old data, a failure, or the clock.
- For snapshot: show recording date (`result.manifestFetchedAtUtc`). When `manifestFetchedAtUtc` is null, the label states that the recording date is unavailable and shows no date.
- For emergency: label as "built-in placeholder data"

### care/ (Orchestration, Health, Snapshot Loading)

**care/constants.ts**:
```typescript
export const EMERGENCY_FEED_VALUES: { weather: WeatherValues; seismic: SeismicValues; species: EmergencySpeciesValues };
```

Hard-coded plausible values used when a snapshot slice is missing/invalid. Guarantees the creature area is never blank.

**care/snapshot.ts**:
```typescript
function loadSnapshot(city: CityPreset, bundle: SnapshotBundle, nowUtc: string): { slices: FeedSlices; manifestFetchedAtUtc: string | null };
```

`SnapshotBundle` is `{ weather, seismic, species, manifest }` — the four parsed JSON documents. snapshot.ts imports NO JSON files and receives the bundle purely as an argument; the production bundle object is assembled by `care/bundled-snapshot.ts`. Tests import the fixture JSON files from '../data/snapshots-test/' and pass them explicitly as `bundle`. This parameter is the ONLY bundle-switching mechanism; there is no environment variable or path switch.

`loadSnapshot` NEVER throws: if the bundle is structurally unusable (not an object carrying the four documents), it returns all three slices from `EMERGENCY_FEED_VALUES` with `source: 'emergency'` and `manifestFetchedAtUtc: null`.

Implements Contract 2:
1. The bundle arrives as the `bundle` argument; this module imports no JSON. Production callers pass the object assembled by `care/bundled-snapshot.ts` (which imports the four files from '../data/snapshots/'); tests pass fixture imports.
2. Extract the city's weather slice: `weatherData.cities[city.id]` (if the key is missing, that feed alone is substituted per step 7 — loadSnapshot does not throw for a missing or invalid slice).
3. Extract the shared seismic slice: entire `seismic.json`.
4. Extract the species slice: `speciesData.find(r => r.canonicalName === city.speciesName)` (if there is no match, that feed alone is substituted per step 7).
5. Validate ONLY the normalized schema (never run live normalizers on bundle data).
6. Build `FeedSlices`: each slice has `source: 'snapshot'`, `referenceTimeUtc` from the slice's own recorded timestamp (weather: `observedAtUtc`; seismic: `generatedAtUtc`; species: `speciesValues.resolvedAtUtc`).
7. If any slice is missing/invalid, substitute the emergency constant for that feed with `source: 'emergency'` and `referenceTimeUtc` set to the `nowUtc` argument passed to loadSnapshot (the caller's evaluation instant) — the loader never reads the system clock.

Validation follows Contract 2's validation ladder exactly (stages 0–3, defined in the Snapshot Loading section): the extraction steps above run only on documents that have passed their ladder stage — a stage-0 outer-shape failure returns all-emergency slices with `manifestFetchedAtUtc: null` before any extraction; per-document and per-record failures substitute only that feed or record; an invalid manifest `fetchedAtUtc` yields `manifestFetchedAtUtc: null` while otherwise-valid slices are kept.

**care/state.ts**:
```typescript
function evaluateHealth(slices: FeedSlices, nowUtc: string): HealthState;
function reevaluate(current: FeedResult, nowUtc: string): FeedResult;
```

`evaluateHealth` applies Contract 1's decision table from tech.md (the table is defined only there), computing slice ages in minutes from each slice's referenceTimeUtc.

`reevaluate`: Works without network access. (a) It computes the candidate health via `evaluateHealth(current.slices, nowUtc)`, then applies Contract 1's monotonic guard: the returned health may only keep the current state or move to a worse one (fresh → stale/emergency, stale → emergency). It NEVER improves the displayed state, even if the supplied `nowUtc` is earlier than a previous evaluation. (b) It does NOT regenerate the creature: it returns a `FeedResult` carrying the SAME `CreatureModel` as the input (the model is health-independent; the renderer applies wilt from the health state), with only the `health` field updated. (c) It therefore needs no `CityPreset` and no `generateCreature` call. If the guarded health equals the current health, it returns `current` unchanged.

**care/controller.ts** (`CareLoopController`):

- The controller is constructed with `{ bundle: SnapshotBundle, nowUtc: () => string }` and passes the bundle into `displayFromSnapshot` / `executeFeed`. For a Feed, the controller passes its now-provider ITSELF into `executeFeed` (not a sampled string); `executeFeed` samples it once after the fetch settles (Contract 1: applied results are evaluated at completion time, never at click/start time), and that instant becomes the update's `evaluatedAtUtc`. For `displayFromSnapshot` (synchronous), the controller samples the provider and passes the instant.
- The controller's public interface is `selectCity(city)`, `feed()`, `reevaluateNow()` and the `onUpdate` callback. `reevaluateNow()` runs the periodic re-evaluation path immediately; while a Feed is in progress it is a NO-OP (Contract 1's hold rule: it never interrupts or pre-empts a Feed).
- The update callback signature is `onUpdate(result, { loading, evaluatedAtUtc, errorNote })`, where `evaluatedAtUtc` is the exact instant used for that update's health evaluation and `errorNote: string | null` is null on normal updates and carries a short error note when a Feed ended abnormally. The UI computes all data ages from `evaluatedAtUtc`.
- When the LATEST Feed settles (applied or ended abnormally), the controller clears that operation's loading flag. A superseded Feed that settles has zero side effects, for BOTH normal and abnormal (exception) endings: it does not touch the shared loading flag, the re-evaluation timer, `evaluatedAtUtc`, and emits no update.
- If the latest Feed ends abnormally (an unexpected exception, not an ordinary per-feed failure), the controller keeps the previously retained slices, clears the loading flag, resumes the re-evaluation schedule from the settle moment, and RE-EVALUATES the retained slices at the settle instant (the monotonic guard applies, so health can only stay or worsen). It emits the update with THAT `evaluatedAtUtc` and `errorNote` set, so the UI can show that the Feed failed while the previous creature remains, with its state and data age correct for the settle instant.
- Test clock and production isolation: in fixture mode the page shows a small test panel (fixture mode only) with an offset-minutes input and an Apply button. Apply sets the offset provider's offset and then calls the controller's `reevaluateNow()`; setting the offset back to 0 and pressing Apply restores real time. In fixture mode the test panel also has a feed-outcome selector (all-live / weather-fails / seismic-fails / species-fails) that chooses which stubbed responses the next Feed returns. The fixture bootstrap (fixture bundle import, test panel, offset provider) is included ONLY in a test build (build-time flag `VITE_FIXTURE=1`); the production build does not contain the fixture path at all, and `?fixture=1` has no effect there.

**care/feed.ts**:
```typescript
function displayFromSnapshot(city: CityPreset, bundle: SnapshotBundle, nowUtc: string): FeedResult;
async function executeFeed(city: CityPreset, bundle: SnapshotBundle, nowProvider: () => string): Promise<FeedResult>;
```

**displayFromSnapshot** (initial load and city change):
1. Call `loadSnapshot(city, bundle, nowUtc)` to get `{ slices, manifestFetchedAtUtc }`. The `bundle` parameter is how tests inject the Phase 4 fixture bundle; production callers pass the bundle from `care/bundled-snapshot.ts`.
2. Call `evaluateHealth(slices, nowUtc)` using the passed `nowUtc` (not a locally read clock) → health state (always `'stale'` or `'emergency'` per Contract 1, since slices are from snapshot).
3. Call `generateCreature(slices, city)` → model.
4. Return `{ slices, health, cityId: city.id, model, manifestFetchedAtUtc }`, where `manifestFetchedAtUtc` comes from the `loadSnapshot` return value. The renderer will apply wilt.

No rescue branch is needed here: `loadSnapshot` is a total function (it never throws), so a structurally unusable bundle simply yields all-emergency slices with `manifestFetchedAtUtc: null`, which evaluate to 'emergency'.

**executeFeed** (the Feed action, the ONLY live-fetch path):
1. Fetch all three feeds in parallel with 8-second timeouts: `Promise.allSettled([fetchWeather(city), fetchSeismic(), resolveSpecies(city.speciesName, nowProvider)])`. The species fetch is called with the same `nowProvider` passed to `executeFeed`.
1b. Sample `nowProvider()` exactly once, immediately after the fetch settles; this instant (`sampledNow`) is used for the fallback `loadSnapshot(city, bundle, sampledNow)` call in step 2/2b and for the health evaluation in step 4 (Contract 1: applied results are evaluated at completion time).
2. For each feed independently, resolve per Contract 1's partial-failure rule. Each FULFILLED slice is first checked, after `sampledNow` is sampled: (i) it must pass the shared normalized validation (Contract 2); (ii) its reference time is checked against the future rule: more than 5 minutes ahead of `sampledNow` → that slice is diverted to the fallback path exactly as if its fetch had failed; 5 minutes or less → age clamped to 0. A slice failing either check is handled as Rejected below.
   - Fulfilled (and passing both checks) → build slice with `source: 'live'`, `referenceTimeUtc` from the fetch (weather: `observedAtUtc`; seismic: `generatedAtUtc`; species: `values.resolvedAtUtc`, the instant that feed's own fetch completed, recorded by the feed layer when that fetch settled — not the completion time of the whole parallel batch).
   - Rejected (network error, timeout, malformed payload, or a fulfilled slice that failed the checks above) → load snapshot slice for that city/feed via `loadSnapshot(city, bundle, sampledNow)` and extract that feed's slice; if snapshot slice is missing/invalid, substitute the emergency constant with `source: 'emergency'`.
2b. Call `loadSnapshot(city, bundle, sampledNow)` once per invocation: it supplies the fallback slices used above AND the `manifestFetchedAtUtc` carried in the returned FeedResult (display metadata, available even when all three feeds succeed live). A bundle failure can never discard a successfully fetched live slice, because the loader is total and is used only for per-feed fallback slices and the manifest metadata.
3. Merge the three resolved slices into `FeedSlices`.
4. Call `evaluateHealth(slices, sampledNow)` → health state. `sampledNow` is the single instant sampled in step 1b (Contract 1: applied results are evaluated at completion time, never at click/start time). That instant becomes the update's `evaluatedAtUtc`.
5. Call `generateCreature(slices, city)` → model.
6. Return `{ slices, health, cityId: city.id, model, manifestFetchedAtUtc }`. The renderer will apply wilt if `health !== 'fresh'`.

Race guard: the operation sequence defined by Contract 1. Every `executeFeed` call AND every city change (`displayFromSnapshot` via the care controller) takes the next sequence number. When a Feed finishes, if its sequence is no longer the latest, its result is discarded entirely — no creature, health, label, data-age, or loading-indicator update. A city change therefore invalidates any in-flight Feed.

Timeout: each fetch is wrapped with an 8-second `AbortController` timeout; a timeout triggers rejection.

Malformed payload = failure: the normalizers validate required fields and throw on malformed data or unparseable timestamps; a throw is treated as rejection.

---

## Data Flow

**Two entry points**:

1. **displayFromSnapshot(city, bundle, nowUtc)**: Initial load and city change. No network access. Builds slices from the snapshot bundle (or emergency constants if snapshot is invalid). Evaluates health (always `'stale'` or `'emergency'`). Generates creature. Applies wilt via renderer. Returns `FeedResult`.

2. **executeFeed(city, bundle, nowProvider)**: The Feed action. The ONLY live-fetch path. Fetches three feeds in parallel. Resolves each feed per Contract 1 (live → snapshot slice → emergency constant). Evaluates health. Generates creature. Applies wilt if health is not fresh. Returns `FeedResult`.

**Common path after slices are resolved**:
- `FeedSlices` → `evaluateHealth(slices, now)` → `HealthState`
- `FeedSlices` + `city` → `generateCreature(slices, city)` → `CreatureModel`
- `model` + `health` → `mountCreature` → three.js canvas (wilt applied by `buildScene`), or `renderSvg(model, health)` → SVG string when WebGL is unavailable
- `result` → `renderSpecimenLabel(result)` → HTML label
- `main.ts` mounts the creature view (canvas or fallback SVG) and injects the label into DOM, updates data-age indicator. Ages are computed from the `evaluatedAtUtc` carried by the controller's `onUpdate` notification (the same instant used for that update's health evaluation), never from a separately read clock.

**Re-evaluation (periodic, no network)**:
- `reevaluate(current, now)` recomputes health from displayed slices' reference times. The candidate health passes Contract 1's monotonic guard (it can only stay the same or get worse, never improve). If health worsens, returns a new `FeedResult` with the SAME `CreatureModel` and only `health` updated (no creature regeneration; the renderer applies wilt from the health state). If unchanged, returns `current` (data-age indicator text still refreshes). The timer and the visibility handler live in the care controller, and both are suspended while a Feed is in progress (Contract 1).

---

## Health Evaluation (Implements Contract 1)

**care/state.ts** exposes `evaluateHealth(slices: FeedSlices, nowUtc: string): HealthState`, a pure function that applies Contract 1's decision table from tech.md (the table is defined only there).

**Slice-age computation**:
```typescript
const ageMinutes = (Date.parse(nowUtc) - Date.parse(slice.referenceTimeUtc)) / 60000;
```

(Boundary behavior — including the exactly-30-minutes case — is defined by Contract 1 and is not restated here.)

Future reference times (Contract 1): a reference time up to 5 minutes after `nowUtc` yields a negative raw age that is clamped to 0; a reference time more than 5 minutes after `nowUtc` makes that slice's timestamp invalid (live path: the slice is diverted to the fallback path in `executeFeed` as if its fetch had failed; snapshot loader: a stage-2 validation failure for that record/slice). Re-evaluation applies the same future check to the displayed slices: a slice more than 5 minutes ahead of the evaluation instant cannot support 'fresh' (health evaluates to at best 'stale'); the slice itself and its labels are unchanged and ages display clamped at 0. The data-age indicator never displays a negative age.

**Re-evaluation**:
- A 60-second timer in the care controller (`care/controller.ts`) calls `reevaluate(current, nowUtc)`.
- Also re-evaluate when the tab becomes visible again (`visibilitychange` event).
- `reevaluate` calls `evaluateHealth(current.slices, nowUtc)` with the new time to get a candidate health, then applies Contract 1's monotonic guard: the result keeps the current state or moves to a worse one, and never improves, even if `nowUtc` is earlier than a previous evaluation. It does not regenerate the creature (same `CreatureModel`, only `health` updated), so it needs no `CityPreset`.
- Only the all-live case can change state this way (fresh → stale when a reference time crosses 30 minutes).
- Snapshot and emergency slices keep their sources, so a stale or emergency display never becomes fresh without a Feed.
- Recovery to fresh happens only through a Feed whose result is all-live and within the threshold.
- Suspension during a Feed (Contract 1): while a Feed is in progress, neither the timer nor the visibility handler runs re-evaluation, so the displayed state cannot change mid-Feed even if a reference time crosses the 30-minute boundary during the fetch. When the Feed completes, the controller evaluates the new slices at completion time and the 60-second schedule resumes.

---

## Snapshot Loading (Implements Contract 2)

**care/snapshot.ts**: `loadSnapshot(city: CityPreset, bundle: SnapshotBundle, nowUtc: string): { slices: FeedSlices; manifestFetchedAtUtc: string | null }`

Total function: `loadSnapshot` never throws at any stage. It implements Contract 2's validation ladder exactly; every stage's outcome is fixed. The bundle arrives as the `bundle` argument; this module imports no JSON (production callers pass the object assembled by `care/bundled-snapshot.ts`, tests pass fixture imports). Validation covers ONLY the normalized schema (never run the live-API normalizers on bundle data), including Contract 2's normalized value ranges and ISO 8601 timestamp parsing.

**Stage 0 — Outer shape.** If the bundle is not an object, or any of the four documents is missing or not of the expected container type (weather/seismic/manifest objects, species array), the WHOLE bundle is unusable: all three slices are built from `EMERGENCY_FEED_VALUES` with `source: 'emergency'`, and `manifestFetchedAtUtc` is `null`.

**Stage 1 — Per-document content.** For each feed whose container is right but whose content fails the Contract 2 schema (including value ranges), only that feed is substituted with its emergency constant; the other feeds are unaffected.
- **Weather**: extract `weather.cities[city.id]` (a missing key fails this feed only). Required: `temperatureC`, `humidityPct`, `weatherCode`, `windSpeedKmh`, `windDirectionDeg`, `precipitationMm`, `observedAtUtc`, correctly typed and in range.
- **Seismic**: the entire seismic document, shared by all cities. Required: `eventCount`, `maxMagnitude` (number or null), `anyTsunami`, `generatedAtUtc`.

**Stage 2 — Per-record (species).** Records in the species array that are not objects or fail the `SpeciesValues` schema are skipped. The city's record is the valid record whose `canonicalName === city.speciesName`; if no valid record matches, the species feed alone is substituted. Required fields: `scientificName`, `canonicalName`, `usageKey`, `matchType`, `klass`, `family`, `phylum`, `genus`, `resolvedAtUtc` (nullable ranks are valid; for bundle records `resolvedAtUtc` must be a parseable non-null ISO 8601 string, because null is valid ONLY in the built-in emergency constant, which is code, not bundle data). A record or slice whose reference time is more than 5 minutes after `nowUtc` fails this stage (Contract 1, future reference times); up to 5 minutes ahead is tolerated and clamped to age 0 at evaluation.

**Stage 3 — Manifest.** If `manifest.fetchedAtUtc` is missing or not a parseable ISO 8601 string, `manifestFetchedAtUtc` is `null` (recording date unavailable) while otherwise-valid slices are kept. Otherwise `manifestFetchedAtUtc` is `manifest.fetchedAtUtc`.

**Slice construction.**
- Valid slices have `source: 'snapshot'` and `referenceTimeUtc` from the slice's own recorded timestamp: weather `observedAtUtc`; seismic `generatedAtUtc`; species `resolvedAtUtc` (the record's stored resolution time, NOT the manifest time).
- Substituted slices have `source: 'emergency'`, `values` from `EMERGENCY_FEED_VALUES[feed]`, and `referenceTimeUtc` set to the `nowUtc` argument (the caller's evaluation instant). The loader never reads the system clock.

**Bundle recording date**: `manifest.fetchedAtUtc` is display metadata only (the specimen label shows it as the recording date for snapshot slices). It is never a slice reference time and never used for control flow.

**Display rule (Contract 2)**: Snapshot data is always labeled with the recording date and the source state `'snapshot'`; it is never presented as live data. Emergency constants are labeled as built-in placeholder data, not as recorded data.

## Seed derivation and generation (implements Contract 3)

**creature/seed.ts** derives three independent part seeds exactly as Contract 3 defines:

**Weather seed** (derived from quantized weather values):
- `weatherCode`: as-is (WMO code)
- `temperatureC`: rounded to nearest 1°C
- `humidityPct`: rounded to nearest 10%
- `windSpeedKmh`: bucketed into half-open ranges matching the stitching map ([0,10) calm, [10,30) breezy, [30,60) windy, [60,∞) storm)
- `windDirectionDeg`: bucketed into 45° sectors (N, NE, E, SE, S, SW, W, NW)
- `precipitationMm`: bucketed (none: p = 0, light: 0 < p ≤ 2, heavy: p > 2)

**Seismic seed** (derived from quantized seismic values):
- `maxMagnitude`: rounded to nearest 0.1 (null treated as -1 sentinel for empty feed)
- `eventCount`: bucketed (0, 1–5, 6–10, 11–20, 21+)
- `anyTsunami`: as-is (boolean)

**Species seed** (derived from species identity):
- `usageKey`: as-is (GBIF integer ID)
- `canonicalName`: hash to u32

The quantized values are combined using FNV-1a hash to produce a single u32 seed per feed. An integrated seed (hash of all quantized values from all three feeds) exists ONLY as the specimen's individual ID string (displayed in the specimen label); it never influences shape, color, or any visual property.

**creature/generate.ts** exposes `generateCreature(slices: FeedSlices, city: CityPreset): CreatureModel`, a pure function. The stitching map reference (the value-to-part mapping table) lives in `.kiro/steering/creature-design.md`; this design only fixes seed responsibility and the function contract.

**Head family selection** (species seed responsibility):
1. If `species.values.klass` is non-null, map `klass` to a head silhouette family (Mammalia, Aves, Reptilia, Amphibia, Actinopterygii, Cephalopoda, Insecta, Arachnida, etc.).
2. Else if `species.values.klass` is null, fall back to `species.values.family` and map it to a head silhouette family.
3. Else if `family` is also null or unrecognized, fall back to `species.values.phylum` and map it to a generic head silhouette family.
4. Else use a generic fallback head.

**Display name** (species seed responsibility):
- Stitch from `species.values.genus` + `city.label` (e.g., "Hippocampus Tokyo").
- If `genus` is null or empty, fall back to `species.values.canonicalName` + `city.label`.

**Per-part independence guarantee**: changing only the weather values must leave the aura and head byte-identical; changing only the seismic values must leave the body/limbs/pattern and head byte-identical; changing only the species values must leave the body/limbs/pattern and aura byte-identical.

---

## Rendering

**render/scene3d.ts** + **render/three-renderer.ts** render `CreatureModel` + `HealthState` as a three.js 3D scene. **render/svg.ts** renders the same inputs to inline SVG and serves as the fallback when WebGL is unavailable.

**Visual elements**:
- Stitch seams at part joins (dashed seam lines or patch edges where body, head, aura, and limbs connect).
- One line style and one rendering language across all parts, body plans and both health states. Palettes are per-part (weather for body/limbs/pattern, species for head, seismic for aura), not one shared palette.
- Specimen label (via `render/label.ts`) with per-part provenance: body/mood/limbs/pattern from the city's weather (Open-Meteo), aura/tremor from earthquakes (USGS), head/name from the resolved species (GBIF, showing its scientific name).
- Each feed's source state (`live`, `snapshot`, or `emergency`) and reference-time kind (weather model valid time, seismic feed generation time, species resolution time).
- The bundle recording date (from `manifest.json` `fetchedAtUtc`) when any slice is from the snapshot.
- A placeholder-data note when any slice is emergency: "built-in placeholder data" (never "recorded" or "live").

**Wilt rendering responsibility** (Contract 3): The SVG renderer owns the wilt shape changes, driven by `HealthState`:

WHEN `health === 'stale'` OR `health === 'emergency'`:
- Desaturate palette (blend with grayscale, factor ~0.6).
- Apply droop: drooped ears and limbs (shape changes: ear tips angled down, limb joints bent), body scale reduced to 0.9, applied ON TOP of the natural posture from `model.posture`.
- Remove aura (do not render `model.aura` even if non-null).
- Set tremor amplitude to 0 (no seismic-driven motion).
- Stop idle animation (no breathing transform).

WHEN `health === 'fresh'`:
- Full color palettes from `model.palettes` (per part).
- Natural posture from `model.posture` rendered as-is, with limb positions. Posture rule: the CreatureModel determines the creature's NATURAL posture from its data inputs (including temperature, e.g. hunched when cold). Health modifies it: fresh renders the natural posture as-is; stale or emergency applies the wilt deformation ON TOP of the natural posture.
- Render aura if `model.aura` is non-null (size, colorHeat, halo ring if `hasHalo`).
- Apply tremor animation with amplitude from `model.aura.tremorAmplitude` (seismic-driven, distinct from idle breathing).
- Apply idle breathing animation (mood-driven, slow expansion/contraction).

**Animation and accessibility**:
- Tremor (seismic-driven, amplitude from `model.aura.tremorAmplitude`, exactly 0 when seismic feed is empty) and idle breathing (mood-driven, runs only when `health === 'fresh'`) are distinct motions.
- Both motions honor `prefers-reduced-motion`: when the user has requested reduced motion, animations are disabled.

---

## Emergency constants

**care/constants.ts** defines `EMERGENCY_FEED_VALUES` using exactly the Contract 2 field names:

**WeatherValues** (emergency):
```typescript
{
  temperatureC: 15,
  humidityPct: 50,
  weatherCode: 1, // cloud (per Contract 2's table)
  windSpeedKmh: 5, // calm
  windDirectionDeg: 0, // north
  precipitationMm: 0, // none
  observedAtUtc: '<nowUtc>' // the nowUtc argument passed to loadSnapshot (the loader never reads the system clock)
}
```

**SeismicValues** (emergency):
```typescript
{
  eventCount: 0,
  maxMagnitude: null,
  anyTsunami: false,
  generatedAtUtc: '<nowUtc>' // the nowUtc argument passed to loadSnapshot (the loader never reads the system clock)
}
```

**EmergencySpeciesValues** (emergency):
```typescript
{
  scientificName: 'Felis catus',
  canonicalName: 'Felis catus',
  usageKey: 2435099, // GBIF usage key for Felis catus
  matchType: 'EMERGENCY',
  klass: 'Mammalia',
  family: 'Felidae',
  phylum: 'Chordata',
  genus: 'Felis',
  resolvedAtUtc: null // never resolved — built-in placeholder
}
```

Emergency slices are always labeled as "built-in placeholder data" in the specimen label, never as recorded or live data.

---

## Correctness properties

The implementation must satisfy these properties (verified by the hooks and testable by inspection):

**(a) Determinism**: Identical `(slices: FeedSlices, city: CityPreset)` inputs to `generateCreature` → byte-identical `CreatureModel` → identical scene description (with the same `HealthState`); byte-identical SVG for the fallback renderer. No `Math.random()` anywhere in generation.

**(b) Per-part independence**: Changing one feed's values leaves the other feeds' parts byte-identical. Example: changing only `slices.weather.values` leaves `model.aura` and `model.headFamily` / `model.displayName` byte-identical. This is the Contract 3 guarantee that each part is generated ONLY from its own feed's values — the quantized seed derived from them and that feed's categorical fields — per Contract 3.

**(c) State uniqueness**: For any `FeedSlices` and instant `nowUtc`, `evaluateHealth(slices, nowUtc)` returns exactly one state per Contract 1 (the decision table rules are exhaustive and mutually exclusive).

**(d) Empty seismic feed**: When `seismic.values.eventCount === 0` and `seismic.values.maxMagnitude === null`, `generateCreature` sets `model.aura = null` and the renderer produces no aura SVG and tremor amplitude exactly 0. This is a success case, not an error.

**(e) Missing class rank**: When `species.values.klass === null`, `generateCreature` still yields a head via the family → phylum fallback chain. The head is never blank or missing.

**(f) Creature area never blank**: Any combination of feed failures (including all three feeds failing) still produces a rendered creature. Worst case: all three emergency slices → a creature with the emergency body plan, no aura, and the emergency head (Felis catus). The health state is `'emergency'` and the creature is rendered wilted, but it is rendered.

---

## Error handling

**Fetch failures** (network error, non-200 status, 8-second timeout, or payload failing validation) are per-feed and follow Contract 1's fallback:
1. Attempt live fetch.
2. On failure, load that feed's snapshot slice for the current city.
3. If the snapshot slice is missing or fails schema validation, substitute the emergency constant for that feed with `source: 'emergency'` and `referenceTimeUtc` set to the moment of substitution.

**Snapshot validation failures**: `loadSnapshot` validates ONLY the normalized schema (never runs the live-API normalizers on bundle data). A slice that fails validation is treated as missing and falls back to the emergency constant for that feed.

**No error screens**: The system never displays an error screen or blank creature area. Fallback rendering is a design feature, not a failure mode. The worst case (all three feeds fail and all snapshot slices are missing/invalid) produces a creature rendered entirely from the emergency constants, in the wilted state with `health === 'emergency'`. The specimen label states that all parts use built-in placeholder data.

---

## Traceability

Mapping each requirement from `requirements.md` to the design section(s) that realize it:

| Requirement | Design Section(s) |
|---|---|
| REQ-1 (City Selection and Initial Display) | care/feed.ts (`displayFromSnapshot`), care/snapshot.ts (`loadSnapshot`), care/state.ts (`evaluateHealth`), Data Flow (displayFromSnapshot entry point) |
| REQ-2 (Weather Mapping to Body Plan, Mood, Limbs, and Pattern) | Seed derivation and generation (weather seed quantization, stitching map reference), creature/generate.ts (body plan, bulk, posture, limbs, pattern from weather seed) |
| REQ-3 (Seismic Mapping to Aura and Tremor) | Seed derivation and generation (seismic seed quantization), creature/generate.ts (aura size, colorHeat, halo, tremorAmplitude from seismic seed), Correctness properties (d) |
| REQ-4 (Species Mapping to Head Silhouette and Name) | Seed derivation and generation (species seed, head family fallback chain, display name), creature/generate.ts (headFamily, displayName), Correctness properties (e) |
| REQ-5 (Determinism and Per-Part Independence) | Seed derivation and generation (quantization rules, integrated seed), creature/generate.ts (pure function), Correctness properties (a, b) |
| REQ-6 (Rendering as Generated SVG and Single Creature) | render/scene3d.ts + render/three-renderer.ts (3D canvas), render/svg.ts (inline SVG fallback, no external assets), Architecture (types.ts CreatureModel, one creature at a time) |
| REQ-7 (Per-Part Provenance and Specimen Label) | render/label.ts (`renderSpecimenLabel`), Rendering (specimen label content, source states, reference-time kinds, bundle recording date, emergency placeholder note) |
| REQ-8 (Feed Action) | care/feed.ts (`executeFeed`), feeds/ (fetch and normalize functions), Data Flow (executeFeed entry point) |
| REQ-9 (Health State and Recovery) | care/state.ts (`evaluateHealth`, `reevaluate`), Health Evaluation (Contract 1 decision table, reference-time definitions, re-evaluation without network access), types.ts (reference time semantics) |
| REQ-10 (Wilted Rendering) | render/scene3d.ts and render/svg.ts (wilt shape changes), Rendering (wilt rendering responsibility per Contract 3), Correctness properties (health state drives saturation, posture, droop, aura visibility, idle animation) |
| REQ-11 (Snapshot Fallback) | care/snapshot.ts (`loadSnapshot`), care/feed.ts (`executeFeed` per-feed fallback), Emergency constants (EMERGENCY_FEED_VALUES), Snapshot Loading (bundle format, validation, emergency substitution), Correctness properties (f) |
| REQ-12 (Periodic Re-evaluation) | care/state.ts (`reevaluate`), Health Evaluation (re-evaluation rules), Data Flow (re-evaluation path) |
| REQ-13 (Fetch Robustness) | feeds/ (8-second timeout, payload validation), care/feed.ts (race guard: monotonic request sequence), Error handling (fetch failures, snapshot validation failures) |
| REQ-14 (First-Screen Comprehension) | render/label.ts (snapshot recording date, source states), Rendering (specimen label content), Data Flow (displayFromSnapshot sets health to stale/emergency, label explains the state) |
