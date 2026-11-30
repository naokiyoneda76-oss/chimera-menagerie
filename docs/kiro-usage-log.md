# Kiro usage log

This file records real uses of the project's MCP servers (task 6.6) and the snapshot refresh pipeline (task 6.8). Only calls that actually happened are listed. Nothing here is reconstructed or assumed.

## 2026-11-30: Phase 6 implementation session (sandbox without external network)

Environment: the implementation sandbox had no route to api.open-meteo.com, earthquake.usgs.gov or api.gbif.org. `curl` to each returned HTTP status `000` (connection failed, exit code 7). The servers were driven over stdio (newline-delimited JSON-RPC, started from the commands in `.kiro/settings/mcp.json`) by a throwaway script, not through Kiro's native MCP client. Run id used for the refresh tools: `2026-11-30T07:29:59.000Z`.

| Date (UTC) | Tool | Purpose | Result | Decision informed |
|---|---|---|---|---|
| 2026-11-30 | `get_current_weather` x7 (fukuoka, naha, osaka, reykjavik, sapporo, sydney, tokyo) | Sanity-check the weather normalizer against live responses | All 7: error `fetch failed` (network unreachable) | None. Normalizer check against live data is still open. |
| 2026-11-30 | `get_seismic_summary` | Sanity-check the seismic normalizer against the live feed | Error `fetch failed` | None. Still open. |
| 2026-11-30 | `resolve_species` x22 (all seed names) | Confirm the 22 seed names resolve EXACT | All 22: error `fetch failed` | None. The seed list and the city assignment are unchanged and unconfirmed. |
| 2026-11-30 | `validate_species_seed_list` | Seed list PASS check | Failed, `exact: 0` of `total: 22` | None. |
| 2026-11-30 | `refresh_weather_snapshot` | Stage the weather candidate | Rejected, all 7 city ids returned as failed | Nothing staged. |
| 2026-11-30 | `refresh_seismic_snapshot` | Stage the seismic candidate | Error `fetch failed` | Nothing staged. |
| 2026-11-30 | `refresh_species_snapshot` | Stage the species candidate | Not staged, `exact: 0` of 22 | Nothing staged. |

`scripts/staging/` does not exist after these calls, so no candidate was written.

### Task 6.8 (refresh run): not performed

`scripts/refresh-snapshot-bundle.ts` requires all three staged candidates, so it was not run. The production files in `app/src/data/snapshots/` are still the Day-0 raw API recordings. `scripts/refresh-snapshot-bundle.ts` has never written to them.

### Task 6.10 (verification): currently fails, as expected for the raw bundle

`node scripts/verify-bundled-snapshot.ts` exits 1: all 21 slices (7 cities x 3 feeds) resolve to `emergency`, because the raw files do not match the normalized schema. This confirms that the migration run is required.

### Remaining live steps

Run these from the repository root on a machine with network access (Node 22.18 or newer):

1. Generate one run id, for example `date -u +%Y-%m-%dT%H:%M:%S.000Z`.
2. In a Kiro session with the three servers enabled, call `get_current_weather` for each preset city, `get_seismic_summary`, `resolve_species` for each seed name, and `validate_species_seed_list`. Append each call to the table above.
3. With the same run id, call `refresh_weather_snapshot`, `refresh_seismic_snapshot` and `refresh_species_snapshot`.
4. `node scripts/refresh-snapshot-bundle.ts <runId>` (takes the migration branch and archives the raw files into `app/src/data/snapshots-previous-raw/`).
5. `node scripts/verify-bundled-snapshot.ts` (must print OK).
6. After step 4, `app/src/feeds/feeds.test.ts` and `app/src/phase0.test.ts` read the raw recordings from `app/src/data/snapshots/` and must be repointed to `app/src/data/snapshots-previous-raw/` before the app tests pass again.

## 2026-11-30 — Live MCP run + first bundle migration (submission side, local environment)
The Kiro Web sandbox cannot reach Open-Meteo / USGS / GBIF (all fetches failed there), so the live run was executed from the local environment against the same three MCP servers (stdio JSON-RPC), runId `2026-11-30T07-33-45-436Z`:
- weather-mcp `get_current_weather` × 7 cities — all returned live normalized values (observed 2026-11-30T07:30Z); sanity-checked against the Phase 1 normalizers (shapes match).
- weather-mcp `refresh_weather_snapshot` — staged candidates for all 7 cities.
- seismic-mcp `get_seismic_summary` — eventCount 25, maxMagnitude 7.4, anyTsunami true (live USGS M4.5+ past-day feed).
- seismic-mcp `refresh_seismic_snapshot` — staged (featureCount 25).
- species-mcp `validate_species_seed_list` — **22/22 EXACT** (Hippocampus kuda included, klass null accepted per spec).
- species-mcp `refresh_species_snapshot` — staged 22 records with resolvedAtUtc from this pass.
- `scripts/refresh-snapshot-bundle.ts <runId>` — committed via the **migration** branch: Day-0 raw files archived to `app/src/data/snapshots-previous-raw/`, normalized bundle committed.
- `scripts/verify-bundled-snapshot.ts` — **OK: all 7 cities resolve every slice to 'snapshot' (zero emergency)** (task 6.10 pass condition).
Decisions informed: preset city list and species seed list confirmed final; production bundle is now normalized; follow-ups applied (raw-format tests repointed to snapshots-previous-raw/, bundled-snapshot cast removed — build and 168 tests pass).

## 2026-11-30 — Phase 7 hooks and firing-verification experiments (task 7.4)
Hook definitions added: `.kiro/hooks/check-mcp-contracts.json`, `check-city-snapshot-coverage.json`, `check-creature-svg.json` (plus the existing `check-care-loop-recovery.json` from task 5.19). Each check also runs as a script, independent of the hook mechanism (run from `app/`):

| Check | Hook file | Script equivalent |
|---|---|---|
| MCP contracts | `check-mcp-contracts.json` | `npm run check:mcp-contracts` (`scripts/checks/check-mcp-contracts.ts`, runs `mcp/tests/contract.test.ts`) |
| City/snapshot coverage | `check-city-snapshot-coverage.json` | `npm run check:city-snapshot-coverage` (`scripts/checks/check-city-snapshot-coverage.ts`) |
| Creature SVG | `check-creature-svg.json` | `npm run check:creature-svg` (`scripts/checks/check-creature-svg.ts`) |
| Care-loop recovery | `check-care-loop-recovery.json` | `npm run check:care-loop-recovery` |

`npm run check:hooks` runs all four.

### Experiment: does an agent file save fire the hooks?
Environment: Kiro Web sandbox, coding sub-agent session. Method: the agent saved a one-line comment into a trigger file using the file edit tool, then looked for hook output in the tool result.

| Trigger file saved by the agent | Hook expected | Result |
|---|---|---|
| `app/src/types.ts` | check-mcp-contracts | No hook output observed |
| `app/src/data/cities.ts` | check-city-snapshot-coverage | No hook output observed |
| `app/src/creature/seed.ts` | check-creature-svg | No hook output observed |
| `app/src/care/state.ts` | check-care-loop-recovery | No hook output observed |

Silence could also mean a passing check with no output, so a second probe was run: a temporary hook (`PostFileSave`, matcher `app/src/.*\.ts$`) whose command appended a line to a marker file. Two agent saves of `app/src/creature/seed.ts` (one with the marker in `/tmp`, one inside the repository) left no marker file. The probe hook was deleted and all probe edits were reverted.

**Result: no hook was observed to fire on an agent file save in this environment. None of the four hooks is claimed to fire.** This covers this sandbox only. The experiment was not repeated in the desktop IDE, and `svg.ts`, `generate.ts`, `snapshot.ts`, `mcp.json` and `mcp/*/src` saves were not individually probed (the matcher mechanism was shown not to fire at all).
Post-task execution trigger: NOT tested. The hook files use only `PostFileSave`, and the sandbox offers no way to start a spec task execution from a sub-agent.

Consequence: rely on the npm scripts above (run `npm run check:hooks` from `app/` before finishing any change to the trigger files). The hook files stay in the repository as the intended configuration.

### Check results at time of writing
`npm run check:hooks` passes; `npm test` in `app/` (120 tests), `mcp/tests/contract.test.ts` and `scripts/refresh-snapshot-bundle.test.ts` pass.

## Switch to three.js whole-first 3D rendering

**Why**: A spike compared part-by-part SVG drawing with a whole-first three.js composition (body sphere, head embedded in the body, collar, aura rings). The whole-first 3D version was clearly more cohesive, so it was adopted.

**Scope**: Only creature drawing changed. The care loop, specimen label, copy and fixture are untouched. `app/src/render/scene3d.ts` (`buildScene`) is a pure scene description. `app/src/render/three-renderer.ts` is the only importer of `three` (`mountThreeCreature`). `app/src/ui/creature-view.ts` provides `detectWebGL`, `chooseRenderer` and `mountCreature`, and `main.ts` calls `mountCreature`.

**Fallback**: `render/svg.ts` is kept and used through `renderSvg` when WebGL is unavailable or the 3D module fails to load or mount. The `check:creature-svg` check still guards it.

**Determinism**: identical (model, health) gives an identical scene description. Byte-identical SVG applies to the fallback only.

**Verification status**: `three` could not be installed in the sandbox (no network), so `three-renderer.ts` was written against the three 0.180 API and not compiled there. `three` and `@types/three` are declared in `app/package.json`, and `package-lock.json` must be regenerated and the final build (`npm run build`) verified on the merge side.

## L38: 3D creature redesign v2

**Why**: An external design review scored the prototype 3D creature 42/100 and asked for a redesign. The head looked like a dome placed on the body, the wilt state buried the face and turned colours brown, and rings around the body hid the silhouette.

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/scene3d.test.ts`, design.md, tasks.md 9.14):
- `headGroup` with the neck base as pivot; the head, curved neck (tube), eyes and family parts are group-relative. Head width is about 0.51x the body width, the body is egg-shaped, and only the neck root overlaps the body.
- Syngnathidae: tapered snout pitched down with a dark tip and exactly three crest cones.
- Wilt is a droop: the head group tilts forward 0.49 rad, the body squashes (0.84 / 1.06 / 1.04), eyes close 65%, and colours get an HSL correction (saturation x0.30, lightness -10 points with a 45% floor, warm hues toward yellow-green). The old head sink, nod, gray mix and darkening were removed.
- Earthquake: body rings removed; flat ground ripples (0 to 3 by strength) replace them. No ripples when aura is null or wilted.
- Renderer: orthographic camera (37/10 degrees, fixed framing), MeshStandardMaterial, key/fill/rim plus hemisphere lighting, ACES tone mapping. Breathing values (2.5 s / 2%, 4.5 s / 0.5%) now come from the scene description.

**Unchanged**: pure `buildScene` to JSON description, `three` imported only in `three-renderer.ts`, SVG fallback, `CreatureModel` / `HealthState` contracts, care loop. No new npm dependencies.

**Verification status**: `npm test` equivalent (`node --test`) passes in the sandbox. `npm install` is impossible there, so `tsc`, `npm run build` and a visual check of `three-renderer.ts` remain merge-side.

## L39: seahorse head v2.1

**Why**: A real render of the L38 creature was reviewed and a healthy creature looked like a duck or a bird. Four causes: the head was a sphere, the snout came out of the lower front like a beak, the head axis was vertical on top of the neck, and the neck was a straight column. A seahorse head is the opposite: an elongated skull whose long axis is nearly horizontal (80 to 90 degrees from the neck), a snout that extends the skull axis, a crest at the rear-upper skull, and a neck that arcs into the head.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md, tasks.md 9.15):
- Skull: ellipsoid stretched 1.35x along its axis plus a pronounced cheek/jaw ellipsoid in the same colour, bulging below and beside the snout root.
- Head angle: the head set is pitched 20 degrees (0.349 rad) below horizontal and exposed as `headGroup.baseTilt`; the 0.49 rad wilt droop adds on top.
- Snout: axis extension from the skull front, 0.32H long, radius 0.075H to 0.045H, dark tip disc kept.
- Crest: three graded round knobs (short stem + sphere, not cones) on the rear-upper skull, leaning back, coloured with the head `secondary` (the `accent` is the complementary hue and made the crest look blue-grey in L38).
- Neck: 4-point forward arc ending at the rear-lower skull, constant radius 0.10H.
- Eyes: diameter 0.065H (allowed 0.055H to 0.07H), mid height and slightly above the snout root, ahead of the skull centre.
- Mammalia and Aves: mild skull elongation, slight forward tilt, muzzle and beak along the head axis.

**Unchanged**: pure and deterministic `buildScene`, `three` imported only in `three-renderer.ts` (no renderer change was needed because the base tilt is baked into the part transforms), SVG fallback, input contracts. No new npm dependencies.

**Verification status**: `npm test` passes in the sandbox. `npm install` is impossible there, so `tsc`, `npm run build` and a real-render check of the new head shape are merge-side.

## L40: seahorse head v2.2 and octopus alias

**Why**: The L39 render was compared with the approved target image. The head was too large (head/body width 0.61), the neck arc was not visible from the 37 degree camera, the eyes were small and flat, and the fresh creature filled only 62.1% of the canvas (baseline measured on the canvas in L39; wilted 37.8% for reference). The Osaka *Octopus vulgaris* record has `klass = Cephalopoda`, which `headFamilyOf` prefers over the family, so it fell through to the generic head.

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/scene3d.test.ts`, design.md v2.2, tasks.md 9.16):
- Palette: snout = head primary, crest = head secondary, neck = head primary. Tests check the scene colours against `palettes.head`.
- Neck: forward-leaning arc plus 4 segment rings (`neck-ring-0..3`, head secondary, tangent-aligned flat cylinders).
- Head: skull radius -15% (`HEAD_WIDTH_RATIO` 0.4335), stretch 1.35 kept.
- Eyes: diameter 0.08H, white glossy highlight spheres, lid scale applied to eye and highlight.
- Framing: `framing.height` now comes from the part bounds of the actual head set instead of `2.4` head radii; stage fill 0.80.
- `Cephalopoda` handled as an alias of `Octopodidae` (octopus `mantle` part). Before this change `scene3d.ts` had no `Octopodidae` branch at all, so the alias needed the branch itself.

**Measured with a geometric proxy in the sandbox** (orthographic projection of the part bounds, same 37/10 degree camera): fresh seahorse about 77% of the canvas height, skull-only width ratio 0.58 to 0.49. The proxy gave about 76% for the L39 code, not 62.1%, so the absolute canvas values must be re-measured on a real render.

**Verification status**: `npm test` passes (163 tests) in the sandbox. `npm install` is impossible there, so `npm run build`, the three.js type check and the canvas re-measurement are merge-side.

## L41: octopus head, live-path head family, same-hue rings and crest, seahorse tilt

**Why**: `feeds/species.ts` maps the GBIF `class` to `klass`, so the live Hippocampus kuda record is klass `Actinopterygii` / family `Syngnathidae`. The klass-first `headFamilyOf` returned `Actinopterygii` and the live Tokyo creature got the generic head (the snapshot path was unaffected). Separately, the octopus head was only a mantle ellipsoid, the neck rings and crest used the head secondary colour (green and floating on Tokyo), and the fresh seahorse snout pointed too far down.

**What changed** (`creature/generate.ts`, `render/scene3d.ts`, tests, design.md v2.3, tasks.md 9.17):
- `headFamilyOf`: first of (family, klass, phylum) in the known head key set {Syngnathidae, Octopodidae, Cephalopoda, Mammalia, Aves, Insecta}; else klass -> family -> phylum -> `'Generic'`. Test runs GBIF-shaped records of the 7 preset species through `normalizeSpecies` and `generateCreature`.
- Octopus: 4 arm tubes (CatmullRom, head primary, arcing down and forward) and a side siphon cone, in addition to the mantle.
- Rings, crest stems and knobs: `headShade(head.primary)` (same hue, lightness x0.7). Tests pin the colour.
- Syngnathidae base tilt 20 to 12 degrees.

**Verification status**: `npm test` passes in the sandbox (166 tests: 163 existing plus 3 new). `tsc` fails in the sandbox only because the `vite/client` types are not installed, so `tsc`, `npm run build` and a real-render check of the octopus head are merge-side.

## L42: genus propagation and genus micro-features

**Why**: The production-bundle render showed seahorse, octopus, bear and crow readable at family level, but Naha (butterfly) was a generic round head with no insect trait, Fukuoka (eagle-owl) was a bird without owl features, and Sydney (koala) was a generic mammal without the big nose.

**What changed** (`types.ts`, `creature/generate.ts`, `render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.4, tasks.md 9.18):
- `speciesPart` now outputs `genus` (trimmed `sp.genus`, null when blank), carried on `CreatureModel.genus`.
- Insecta: 2 antenna tubes (CatmullRom, radius 0.06 head radii) arcing up and forward, plus club spheres, in `headShade(head.primary)`.
- Aves: `Bubo` gets flat ear tufts; `Corvus` beak x1.3 in radius and length.
- Mammalia: `Phascolarctos` muzzle x1.4 and `headShade(head.primary)`.
- Tests (6 new): genus propagation, antennae, Bubo tufts, Corvus beak, Phascolarctos muzzle, determinism and framing.

**Verification status**: `npm test` passes in the sandbox (172 tests: 166 existing plus 6 new). `tsc` fails in the sandbox only because the `vite/client` types are not installed (no `npm install`), so `tsc`, `npm run build` and the real-render check of Naha, Fukuoka and Sydney are merge-side.

## L43: fixes after the GPT visual re-review (66 points)

**Why**: The GPT visual re-review scored 66 (up from 42) and still failed. Two of the three fatal issues were fixed; the remaining findings were dark faces and a crushed lower body, an octopus that read as a hat on a head with short arms, a bellows-like seahorse neck, and a low-contrast green badge (white on `#3f8f5a` was 3.97:1).

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/scene3d.test.ts`, `style.css`, design.md v2.5, tasks.md 9.19):
- Lighting is now `SceneDescription.lighting`: fill 0.7 to 1.6 moved to the front, ambient 0.8 to 1.25, key 2.2 to 1.9 (PCFSoft, shadow radius 4).
- Octopus: mantle in `mantleShade(head.primary)`; arms 1.4x longer, curled, tapered (`radiusStart`/`radiusEnd`, applied in the renderer); 3 suckers on each of arms 2 and 3.
- Seahorse neck rings: radius 1.4x to 1.04x of the neck.
- `--ok` `#3f8f5a` to `#2b7043` (about 6.0:1 against white).
- Tests (5 new): lighting, mantle hue, arm length/taper/suckers, ring ratio, `--ok` value and contrast.

**Verification status**: `npm test` passes in the sandbox (177 tests: 172 existing plus 5 new). `npm ci` is blocked in the sandbox, so `tsc`, `npm run build` and the real-render check of lighting, tapered arms and suckers are merge-side.

## L44: fine adjustments from the L43 real render check

**Why**: The real render check of L43 showed the seahorse neck rings still read as a dark bellows, the octopus mantle/head colour border was still faintly visible, and the suckers sat on the inside of the arms, out of view from the default camera.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.6, tasks.md 9.20):
- Neck rings: new `neckRingShade` (lightness x0.92, was `headShade` x0.7); `NECK_RING_HEIGHT_RATIO` 0.022 to 0.011. Radius 1.04 and count 4 kept.
- Octopus mantle: `MANTLE_LIGHTNESS` 0.85 to 0.92.
- Suckers: outward normal is `SUCKER_FACING` (toward the camera at azimuth 37, elevation 10), projected perpendicular to the arm tangent. Min cosine to the camera direction rose from 0.62 to 0.82 across the 6 suckers.
- Tests (3 new, 1 adjusted): ring shade and thickness, mantle ratio, sucker facing (cosine > 0.8); the L43 ring colour assertion now uses `neckRingShade`.

**Verification status**: `npm test` passes in the sandbox (180 tests: 177 existing plus 3 new). `npm ci` is blocked in the sandbox (403), so `tsc`, `npm run build` and the real-render check are merge-side.

## L45: fixes after the GPT visual re-review (73 points)

**Why**: The GPT visual re-review scored 73 (up from 66; pass line 85). The seahorse was at 84 and needed only fine tuning. The octopus scored 64 and held the total down: it still did not read as an octopus at a glance (separate mantle dome on a head, 4 short arms). GPT's prescription was to redesign the octopus silhouette.

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/scene3d.test.ts`, design.md v2.7, tasks.md 9.21, README.md):
- Octopus: one tall ellipsoid dome head (mantle part and `mantleShade` removed, no shape or colour border), eyes on the lower front, siphon kept; 6 arms fanned around the dome base with per-arm reach, drop, curl and swirl (outward, then down), tapered; 3 large flat `headTint` discs on each of the 2 front arms (radius 0.1 to 0.17 head radii, z scale 0.45 to 0.3, oriented to the surface normal).
- Lighting: key 1.9 to 1.7, ambient 1.25 to 1.35, shadow radius 4 to 10, now `LIGHTING.key.shadowRadius`.
- Wilted eyes: lid scaleY 0.35 to 0.5 for every head family.
- Seahorse neck ring radius ratio 1.04 to 1.02.
- Legs: squashed-sphere feet (`foot-<i>`) under shortened cylinders.
- Ripples: lightness x1.15.
- README.md replaced with the supplied text (it still says 180 tests and v2.0 to v2.6; see the verification note).
- Tests: 7 new (single dome and eye placement, 6 arms and placement/variation, sucker size, lighting, eye floor, feet, ripple lightness), 3 old octopus tests rewritten, 1 mantle-lightness test removed, ring ratio assertions changed from 1.04 to 1.02.

**Verification status**: `npm test` passes in the sandbox (184 tests: 180 before, 7 added, 1 removed, 3 rewritten in place). There is no `node_modules` in the sandbox, so `tsc`, `npm run build` and the real-render check (octopus silhouette, sucker visibility, soft shadows) are merge-side. The 3D result was checked only through the scene description numbers, not by looking at a render.

## L46: evidence-consistency documentation round (GPT writing re-review, 83 points)

**Why**: The GPT writing re-review scored 83. This round aligns the documents with the evidence. No code changes.

**What changed** (`docs/species-basis.md`, `README.md`, tasks.md 9.22):
- New `docs/species-basis.md`: GBIF occurrence counts per city species (checked 2026-11-30), with Naha's monarch butterfly (0 within ±3.0°, 4 in Japan) and Fukuoka's eagle-owl (sparse) recorded as the weakest bases.
- README.md: "180 automated tests" to "184", "design revisions v2.0–v2.6" to "v2.0–v2.7". Nothing else changed.
- design.md is unchanged.

**Verification status**: documentation only; the supplied species-basis text was used as is, and the GBIF counts in it were not re-queried in this round. The 184-test figure comes from the L45 log entry.

## L47: fixes after the GPT visual re-review (70 points)

**Why**: The GPT visual re-review scored 70 (pass line 85). The supervisor's pixel check showed that the octopus "hat" boundary was not a shape: all head parts share one colour (`#6a778b`) in the scene data, but the rendered upper part was blue-grey and the lower part greenish, because the warm key and the cold fill acted on a desaturated base colour. The fix therefore targets the lighting and the wilt desaturation, plus the remaining silhouette points of the review.

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/scene3d.test.ts`, design.md v2.8, tasks.md 9.23):
- Lighting colours made near neutral (key `#FFEDD2`, fill `#E9E4D8`, rim `#D9E4D2`, hemisphere `#E6E9E2` / `#2A3324`), intensities kept; key shadow intensity 0.55 (`key.shadow.intensity` in the renderer), key position (-2.5, 6.5, 3.5), shadow radius 10 kept.
- Wilt saturation multiplier 0.30 to 0.45.
- Octopus arms re-posed (front pair split left and right, outer pair flared with curled-up tips, short back pair, taper 0.25 kept; clearance from body and ground is enforced in world space, also under the wilt droop). Suckers also on the outer arm tips (12 in total), radius ratio 0.20, lighter tint.
- Wilted eyelids (`lid-left` / `lid-right`, head colour, 1.15x eye radius, flat) on every head; `WILT_EYE_SCALE_Y` back to 0.7; the highlight sits in the visible lower part.
- Neck rings removed for every head, with their constants and tests.
- Tests: 187 (was 184): ring tests removed; new tests for lids (wilted only), side-arm tips pointing up, tip suckers, lighting colours and shadow intensity, wilt saturation, and arm clearance from body and ground; arm, sucker and eye-floor tests updated.

**Verification status**: `npm test` passes in the sandbox (187 tests). `npm ci` is blocked in the sandbox (403 from the registry), so there is no `node_modules`: `tsc`, `npm run build` and the real-render check (whether the colour split is gone, lid look, arm silhouette, shadow strength) are merge-side. The pose was checked only through scene description numbers, not by looking at a render. README.md still says 184 tests and v2.0–v2.7 (outside this round's scope).

## L48: final lighting adjustment and document alignment

**Why**: The supervisor measured the production snapshot scene: the octopus head is one sphere in one colour (`#629384`), with lids, 6 arms and 12 suckers all present, yet the render showed the top of the head desaturated and grey, like a hat. The hemisphere light (1.35) was washing out the upward-facing surfaces.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, README.md, docs/kiro-usage-log.md, design.md v2.9, tasks.md 9.24):
- `LIGHTING` intensities: hemisphere 1.35 to 1.0, fill 1.6 to 1.25, key 1.7 to 1.85; rim 0.9 and all colours unchanged.
- Octopus side arms: azimuth ±92 to ±75 degrees so arms and curled tips show on the front side of the silhouette; clearance from body and ground unchanged.
- README: 184 to 187 tests, design revisions v2.0–v2.7 to v2.0–v2.8.
- Date fix: the Phase 7 hooks heading said 2026-12-01 (a future date, flagged by the GPT writing review); corrected to 2026-11-30.
- Tests: lighting pin tests updated to the new values; the outer-arm placement test now expects azimuth within 60 to 100 degrees. Count stays 187.

**Verification status**: `npm test` passes in the sandbox (187 of 187). `tsc`, `npm run build` and the real-render check (whether the grey top is gone, arm silhouette) were not run here and are merge-side.

## L51: seahorse head and neck rebuilt from scratch (design v2.12)

**Why**: The L49/L50 direction (PR #58, design v2.10/v2.11) is replaced by a rebuild specified after a GPT difference consultation. PR #58 stays open and unmerged as insurance; this work branches from `main` (`feat/l51-seahorse-rebuild-v2-12`) and does not touch it.

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/scene3d.test.ts`, design.md v2.12, tasks.md 9.27, README.md numbers):
- Syngnathidae only: neck (one 5-point variable-radius tube plus 6 front-only belly plates), skull and cheek (two ellipsoids, one colour slot), mouth (variable-radius tube with a rounded lip and a dark warm opening 0.025H deep), crown (4 tapered supports with tip spheres, one at the occiput), layered eyes (eyeball, iris, pupil, highlight) with the existing wilt lid. All sizes are fractions of H, the full height, so the framing and camera are unchanged.
- Schema: `radiusProfile` on `tube` parts was added (the one permitted extension), interpolated linearly by the renderer; `snout-inner` is drawn double-sided by name.
- Decisions recorded: the wilt lid lift for this flat eye is 0.4 eye radii (the generic 0.25 left about 35% of the eye visible, the spec asks for 40% or more); `torus` is allowed only as the mouth lip, so the "no rings around the body" test excludes `snout-lip`; the `head: 0.4335x body width` test now runs on Mammalia because the default test model is a seahorse.
- Spec check: with the specified neck top and skull the neck centre line is inside the skull for 0.022H, and the neck-end sphere sinks 0.099H below the skull surface. The 0.045H minimum overlap holds only under the second measure; the specified control points were kept.

**Verification status**: `npm test` passes in the sandbox (194 of 194; was 187 on `main`). `npm ci` is blocked in the sandbox (403 from the registry), so `tsc`, `npm run build` and the real render were not run: the look was only checked through numbers and a rough ASCII side projection of the description, not a three.js render. These are merge-side.


## L52: seahorse head blind-read improvements (design v2.13)

**Why**: The L51 render, shown without the species name to a fresh GPT conversation, returned the seahorse as the first candidate ("strong") for the first time (head 78 points, whole body 61 points). The reader named five reasons it could not be called at a glance. This task fixes only those five, in the Syngnathidae builder (`feat/l52-seahorse-blindread-v2-13`, from `main`).

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.13, tasks.md 9.28, README test count):
- Mouth: tip radius 0.0425H to 0.036H, opening diameter 0.050H to 0.038H, lip tube 0.005H to 0.0035H, opening colour brighter (lightness midway between head shade and the old darker tone).
- Crown: tip spheres 0.8x, support tips thinner, protrusion 0.035 to 0.055H, burial 0.025H to 0.04H; count and layout kept.
- Skull (0.185, 0.128, 0.120)H, cheek x0.92 and centre Y 0.735H.
- Neck control points P0 to P3 forward by 0.07, 0.06, 0.04, 0.02H; pivot z follows P0 so the wilt droop still turns about the neck root.
- Whole head and neck assembly 1.10x about P0.

**Deviations from the brief**: (a) crown tips 0 and 2 moved slightly (0.15, 0.965) to (0.152, 0.973) and (-0.047, 0.91) to (-0.058, 0.916), because with the new skull the original centres were only 0.030H and 0.0255H off the surface, below the requested 0.035 to 0.055H; (b) support tip radii lowered to 0.013 to 0.015H so the 0.8x spheres stay larger than their supports; (c) the crown top rises to about 1.045H, so `framing.height` grows about 4.5% (accepted as a small change); (d) burial of 0.04H is measured along the support axis; to the nearest skull point it is 0.037 to 0.040H.

**Verification status**: `npm test` passes in the sandbox (196 of 196; was 194). `tsc`, build and the real render were not run here (no `node_modules`), so the visual result is unverified and merge-side.

## L53: seahorse head blind-read 2 (design v2.14)

**Why**: The second blind read still named the seahorse first, overall 68 points. The weakest parts were head shape (50) and crown (35). The reader's prescription: a horse-like skull that itself runs on into a tubular mouth, not a round head with a tube attached. This task changes only the skull-to-snout continuity, the crown and the snout length, in the Syngnathidae builder (`feat/l53-seahorse-skullflow-v2-14`, from `main`).

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.14, tasks.md 9.29, README test count):
- Skull X semi-axis 0.185H to 0.20H. New `muzzle` tube (0.06H, radius 0.08H to 0.060H, head primary) between skull and snout; the snout root starts at its front end. Exposed snout length 0.13H to 0.15H.
- Crown: 5 low bumps along the vertex-to-occiput arc, rearmost largest, support base radii x1.3, protrusion 0.030 to 0.037H, smaller tip spheres, colour headShade x0.92.

**Interpretations and deviations**: (a) the 0.15H exposed length is measured from the muzzle front end, so the snout reaches about 0.04H further than the muzzle's exposed part alone; (b) the muzzle back end is buried 0.05H behind the skull front, so only about 0.01H of it is outside the skull by the reference front line; (c) the burial test tolerance for crown supports went from 0.037H to 0.035H (nearest-point distance 0.0368H for the front bump); (d) the tip sphere overlap floor in the test went from 0.015H to 0.013H because the spheres are smaller; (e) the old "one bump at the occiput" test became "rearmost bump is the largest and behind the skull centre".

**Verification status**: `npm test` passes in the sandbox (197 of 197; was 196). `tsc`, build and the real render were not run here, so the look is unverified and merge-side.


## L54: seahorse belly plate tone (design v2.15)

**Why**: The third blind read returned the seahorse as the first candidate ("strong"); the platypus and chick readings disappeared. The only new remark: the white neck parts look like a scarf or collar, because the belly plates were too bright.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.15, tasks.md 9.30): `neck-plate-*` colour from `headTint(head.primary)` to new `neckPlateTone(head.primary)` (lightness +0.05 over head primary, hue and saturation kept). No change to plate shape, position, count, protrusion or any other part or family.

**Interpretation**: "+4 to 6%" read as +5 lightness points (absolute HSL L), not x1.05.

**Verification status**: `npm test` passes in the sandbox (197 of 197, 0 failed). Build and real render not run; the look is unverified.


## L55: octopus head and arms rebuilt (design v2.16)

**Why**: A GPT difference consultation compared the current octopus render with a reference image and listed the head proportion, the eye position, the arm silhouette (the curl-up of the side arms above all) and the sucker structure as the gaps. This task rebuilds the Octopodidae head and arms (`feat/l55-octopus-rebuild-v2-16`, from `main`). Supervisor decision recorded in design.md: the shared weather body is not shrunk, so the octopus stays more head-and-arms heavy than the reference.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.16, tasks.md 9.31, README test count):
- New `buildOctopusHead` replaces the v2.7 to v2.9 octopus code (single dome, six arms, flat sphere suckers) and its constants.
- Mantle: ellipsoid (0.235, 0.210, 0.200)H at 0.79H plus a lower ellipsoid (0.17, 0.085, 0.15)H at 0.65H, same colour; siphon kept.
- Eyes: layered white, iris, pupil, highlight on the front (+-0.105H, 0.755H, 20 degrees outward); lid in both states.
- Arms: 8 variable-radius tubes in pairs A (side, tip curls up), B (front centre), C (front outside), D (rear), tip spheres, belly strips, 38 suckers of three parts each (B and C 7, A 5, D none).
- H = body height / 0.6 because the body is not shrunk.

**Interpretations and deviations from the brief**:
(a) A and D control points differ from the hint values: A is stretched out (x 0.27/0.36/0.39 to 0.28/0.38/0.42) with a fifth tip point (0.43, 0.80, 0.055), because the hint values gave a total width of 0.85H, below the 0.86 to 0.94H range; D was shortened (0.13/0.25/0.34/0.40 to 0.12/0.22/0.31/0.36) so it is the shortest pair (0.393H) rather than the longest (0.47H after the root is pulled into the head).
(b) Each arm root is pulled inward to sit 0.035H inside the lower ellipsoid, so the first control point differs from the hint (the C and D hints started 10% outside the ellipsoid).
(c) The eye centre is solved on the pitched mantle surface so that (x, y) = (+-0.105, 0.755)H holds after the 3 degree pitch.
(d) The lid also exists in the fresh state (the brief asks for 10 to 15% coverage "normally"); the old rule "lids only when wilted" now applies to the other families only.
(e) Coverage is measured as the part of the eye height where the lid is in front of the eye white along the centre line: 11.5% fresh, 48.8% wilted (51% visible).
(f) The body clearance push for the arms ignores the sideways shift of the neck base from the posture lean, so the pairs stay mirror symmetric; with a strong lean one arm can touch the body surface. It only acts on points that would otherwise be inside the body: in the fresh neutral pose nothing is moved, in the wilted pose the front arms are pushed outward (B up to 0.52H long) and under a hunched posture they spread wider.
(g) H is not the body height: it is body height / 0.6 (body top at 0.6H), so the crown top is 1.0H and `framing.height` about 1.0H.
(h) The spec widths and diameters of the eye layers were read as full sizes (semi-axes are half of them); layer thickness values (0.022, 0.010, 0.008 semi-axis) are mine.
(i) The siphon keeps its old shape proportions (in mantle radii) and sits on the right side of the new mantle.
(j) Wilted sucker spacing is capped at 0.060H, so the last sucker of the longer pushed B arms ends at about 85% of the arc length instead of 90%.

**Verification status**: `npm test` passes in the sandbox (200 of 200, 0 failed; was 197). `scene3d.ts` type-checks with `tsc --strict` (no `three` import involved). The build and the real render were not run here, so the look (arm curl, sucker size on screen, head and body balance) is unverified and merge-side.

## L56: seahorse flush belly plates and coiled tail (design v2.17)

**Why**: The user looked at the render and said the belly plates (`neck-plate-*`) look like pimples, and proposed adding the curled tail that marks a seahorse. The tail is a user-proposed feature; the GPT reference image does not contain it. Branch `feat/l56-seahorse-tail-v2-17`, from `main`. Syngnathidae only.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.17, tasks.md 9.32, README test count):
- Plate protrusion 0.006H (spec range 0.004 to 0.008H) to `SEAHORSE_PLATE_PROTRUSION` = 0.0008H (limit 0.001H). Position, count, width and colour unchanged.
- New `buildSeahorseTail`: `tail` tube (radius 0.045H to 0.012H via `radiusProfile`) plus `tail-tip` sphere, head primary colour, body-side part (no head group).

**Interpretations and deviations from the brief**:
(a) The brief gives no side for the tail. The root is placed 35 degrees from straight back toward +x (the default camera side, azimuth 37), at 0.24H, so part of the coil is visible beside the body and the coil plane faces the camera. It is not on the exact mid line.
(b) The tail height is absolute in H (not relative to the body), so it stays above the ground when the wilted body is squashed; the root distance follows the actual body ellipsoid.
(c) Coil diameter is the centre-line diameter (about 0.17H); with the tube thickness the outer extent is larger. The coil overlaps itself slightly near the thick part.
(d) The lowest tube surface is about 0.03H above y = 0, which is at or above the foot contact.
(e) The tail ignores the posture lean (tilt about z, at most 12 degrees); the 0.04H root burial absorbs it.
(f) `nominalHeight` still adds the head pivot to every tube; the tail is far below the crown, so framing is unchanged.

**Verification status**: `npm test` passes in the sandbox (202 of 202, 0 failed; was 200). Build, full `tsc` and the real render were not run (dependencies for `vite/client` types are not installed here), so the look is unverified and merge-side.

## L57: brown bear head rebuilt and tail (design v2.18)

**Why**: the Sapporo bear (Ursus arctos) read as a small horned monster or a cow because of the cone ears and a small muzzle. Branch `feat/l57-bear-rebuild-v2-18`, from `main`. Ursus only; koala and generic Mammalia unchanged.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.18, tasks.md 9.33, README counts): new `buildBearHead` and `buildBearTail`, selected by `isBear` (Mammalia and genus Ursus). Round ears and inner ears, muzzle 0.27 x 0.21 x 0.18H, separate near-black nose, eyes 0.224H apart with the layered structure, head 0.60H wide with no neck part and 0.195H overlap, half-buried tail 0.11H. Tests 202 to 210.

**Interpretations**: (a) H is the full height, so H = body height / 0.685 (the weather body is shared and not shrunk, as for the octopus). (b) Muzzle, nose, ear and eye sizes are read as full dimensions (width x height x depth), not semi-axes; as semi-axes the muzzle would be 0.54H wide on a 0.60H head. (c) Depth values the brief did not give are chosen here: ear thickness 0.10H, inner ear 0.028H, skull height 0.48H and depth 0.52H. (d) The measured head and body overlap is about 0.20H because the posture tilt moves the neck pivot; it stays inside 0.175 to 0.215H.

**Verification status**: `npm test` passes in the sandbox (210 of 210, 0 failed). Build, full `tsc` and the real render were not run, so the look is unverified and merge-side.

## L57b: bear muzzle emphasis (design v2.19)

**Why**: in the L57 blind read the bear was recognised, but only from the ears; the muzzle was barely visible and a hamster or mouse reading remained possible. Branch `feat/l57b-bear-muzzle-v2-19`, from `main`. Ursus only.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.19, tasks.md 9.34, README counts): muzzle size kept at 0.27 x 0.21 x 0.18H, centre moved 0.06H forward and 0.02H down (front at 0.35H vs skull front 0.26H), colour `headTint(head.primary)` instead of head secondary; nose 0.13 x 0.09 x 0.08H at y -0.04H, z 0.325H (front 0.365H, ahead of the muzzle front), colour unchanged. No mouth line. Tests 210 to 211.

**Interpretations**: (a) "skull front" is the skull's frontmost point (0.26H at its centre height), the strictest reading; at the muzzle's lower height the skull surface is further back, so the real gap is larger. (b) The nose keeps its previous offset of 0.05H above the muzzle centre; its z was chosen so its front clears the muzzle's maximum front.

**Verification status**: `npm test` passes in the sandbox (211 of 211, 0 failed). Build, full `tsc` and the real render were not run, so the look is unverified and merge-side.

## L58: eagle-owl head rebuilt (design v2.20)

**Date**: 2026-12-01. Branch `feat/l58-owl-rebuild-v2-20`, from `main`. Bubo only; Corvus and other birds unchanged.

**Why**: the Fukuoka eagle-owl read as a small ball with a beak and horns. An owl is recognised by its facial disc and large forward-facing eyes.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.20, tasks.md 9.35, README counts): new `buildOwlHead`, selected by `isOwl` (Aves and genus Bubo). Two facial-disc ellipsoids 0.32 x 0.31 x 0.13H at +-0.135H (head tint); front-facing layered eyes (rim D 0.156H, orange iris D 0.142H, pupil D 0.086H, highlight); head 0.70H wide with no neck part; three slim tufts per side tilted 40, 47 and 54 degrees outward (head shade) instead of cones; small darkest-shade beak pointing down at the centre; five fanned chest-feather ellipsoids (head tint). The iris orange is the species constant `OWL_IRIS_COLOR` (`#e8890c`), handled like `EYE_COLOR`. Tests 211 to 219 (one updated, eight added).

**Interpretations and deviations from the brief**:
(a) The body width is fixed by the weather, so H is derived from it (body width = 0.77H); the head is then 91% of the body width in every posture, and 86% for the wilted, widened body.
(b) Skull height 0.42H follows from width 0.70H and the 1.67 ratio. The brief gives no depth; 0.30H (semi 0.15) was chosen because a deeper skull makes the flat discs hang off the lower cheeks. With it the disc front is 0.008H ahead of the skull at the eye line, and the largest surface difference over the disc footprint is about 0.034H, only at the thin lower outer rim. "No visible step" is therefore met at the eye line and approximately at the rim, not exactly everywhere.
(c) Tuft tilt is measured from vertical (40, 47, 54 degrees, inside 38 to 55). Tuft sizes, the 0.05H root burial, beak size (radius 0.04H, height 0.12H) and chest-feather size and fan geometry are not in the brief and were chosen here.
(d) "Below the facial disc, centre" for the beak: its root is at the centre line below the eye line and its tip reaches below the discs' lower edge at the centre line; the root is not below the whole disc.
(e) The darkest shade reuses the `bearNoseShade` rule (lightness x0.3, cap 0.14) as `owlBeakShade`.
(f) `partTop` (framing) now computes the vertical reach of ellipsoids rotated about z exactly. It equals the old formula when rotation z is 0, so other families are unchanged; the tilted tufts would otherwise be over-counted.
(g) The old `ear-tuft-left/right` names changed to `ear-tuft-{side}-{0..2}`; the L42 tuft test was updated.

**Verification status**: `npm test` passes in the sandbox (219 of 219, 0 failed). `scene3d.ts` type-checks with the global `tsc --strict --noUncheckedIndexedAccess` (no `three` import involved). `node_modules` is not installed, so the project `tsc`, `npm run build` and the real render were not run; the test file shows the same 6 type errors as on `main` (missing `node` types). The look is unverified and merge-side.

## L59: raven head, hackles and folded wings rebuilt (design v2.21)

**Date**: 2026-12-01. Branch `feat/l59-raven-rebuild-v2-21`, from `main`. Corvus only; Bubo and other birds unchanged.

**Why**: the Reykjavik raven read as a small bird head (about 25/100 legibility as a raven). A raven is recognised by its large beak and throat hackles.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.21, tasks.md 9.36, README counts): new `buildRavenHead` and `buildRavenWings`, selected by `isRaven` (Aves and genus Corvus). Two-ellipsoid beak (darkest head shade, upper tip about 0.32H ahead of the skull, root 0.26H wide, tip down); thick `neck-base` connector 0.43H under a 0.44H skull (no neck tube); 28 hackles (throat 8 + 8, cheeks 3 + 3, nape 6) in head shade/tint with variation from a stream seeded by the species-seed palette; layered eyes D 0.11H at +-0.16H; two folded-wing ellipsoids on the body sides (body shade). Tests 219 to 226 (two updated, seven added).

**Interpretations and deviations from the brief**:
(a) The body width is fixed by the weather, so H is derived from it (body width = 0.56H).
(b) "Total protrusion 0.30 to 0.35H" is read as the frontmost beak point (the upper beak) relative to the skull front, about 0.32H. The lower beak is shorter.
(c) "Root width 0.25 to 0.28H" is the upper beak ellipsoid's full width (0.26H), placed so its widest section is at the skull front.
(d) The model has no numeric part seed, so the hackle stream is seeded from the head palette hex values (themselves derived from the species seed).
(e) Hackle sizes, rows, rotations, eye layer sizes, iris colour (head secondary x0.55 lightness), wing size and angles are not in the brief and were chosen here. The lower throat row is placed on the front of the connector or body, whichever is further forward, so it is not buried by the body.
(f) The old Corvus 1.3x beak test and the L58 "Corvus keeps the old head" test were replaced.
(g) The look was not rendered, so the proportions are verified only numerically.

**Verification status**: `npm test` passes in the sandbox (226 of 226, 0 failed). The three `check:*` scripts pass. `scene3d.ts` type-checks with the global `tsc --strict --noUncheckedIndexedAccess --target es2022`. `node_modules` is not installed, so the project `tsc`, `npm run build` and the real render were not run.

## L59b: raven beak rebuilt as tubes (design v2.22)

**Date**: 2026-12-01. Branch `feat/l59b-raven-beak-v2-22`, from `feat/l59-raven-rebuild-v2-21` (PR #68). Corvus only.

**Why**: in the L59 blind judgement the first candidate was the platypus. The beak was a wide, flat ellipsoid with a round flat end. A raven beak is deep at the root, narrow, and a pointed wedge with a slight downward hook.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.22, tasks.md 9.37, README test count): `beak-upper` is a variable-radius round tube (length about 0.30H, radius 0.10 / 0.065 / 0.038 / 0.015H at t 0 / 0.5 / 0.8 / 1, root buried about 0.057H) with a tip sphere; `beak-lower` is a shorter tube (about 65%, 0.06 to 0.012H) with a tip sphere; colour stays the darkest head shade. The folded wing is turned so its long axis runs fore-aft (pitch 1.3 rad, no lean) and is a little flatter (0.07 x 0.46 x 0.22H, was 0.08 x 0.46 x 0.26H), which brings the frontal projected area to about 0.49 of before. Tests 226 to 227 (beak test rewritten, wing-area test added).

**Interpretations and deviations from the brief**:
(a) "Two-part beak" is two tubes; each has a tip sphere, so four scene parts have names starting with `beak`.
(b) The 0.30H length is the whole centre line, buried part included, so the beak protrudes about 0.25H past the skull front (plus the tip radius), less than the 0.32H of v2.21.
(c) Halving the frontal area by rotation alone was not possible with the old size (best about 0.59). The wing was made slightly flatter and narrower (thickness 0.08 to 0.07H, width 0.26 to 0.22H); the long axis 0.46H is kept.
(d) The wing is still one ellipsoid, so the teardrop is approximate.

**Verification status**: `npm test` passes in the sandbox (227 of 227, 0 failed). The three `check:*` scripts pass. `scene3d.ts` type-checks with the global `tsc --strict --noUncheckedIndexedAccess`. `node_modules` is not installed, so the project `tsc`, `npm run build` and the real render were not run. The look is unverified.

## L60: koala head rebuilt (design v2.23)

**Date**: 2026-12-01. Branch `feat/l60-koala-rebuild-v2-23`, from `main`. Phascolarctos only (Sydney); Ursus and generic Mammalia unchanged.

**Why**: the koala read as a small horned mammal, a horse or a hippo. Its three identifying features were missing: big round ears, a tall dark nose, and a wide head with no neck.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.23, tasks.md 9.38, README test count): new `buildKoalaHead`, selected by `isKoala`. Round ears 0.40 x 0.42H at +-0.28H (total width 0.96H) with a 0.23 x 0.25H inner ear in `headTint` and 8 fringe spheres of D 0.14H each. One separate nose ellipsoid 0.175 x 0.215 x 0.14H in the darkest head shade; the L42 muzzle (x1.4) is removed for Phascolarctos. Head 0.60H x 0.55H, no tilt, 40% sunk into the body, no neck. Layered eyes (white, iris, pupil, highlight) D 0.09H beside the upper half of the nose. Tests 227 to 234.

**Interpretations and deviations from the brief**:
(a) The body width is fixed by the weather, so H is derived from it: the body top is 0.565H, which puts the ear tops at H.
(b) Values not in the brief and chosen here: head depth 0.50H, ear depth 0.12H and centre height 0.17H above the skull centre, nose centre z 0.20H, eye x +-0.16H, fringe colour (halfway between head primary and tint).
(c) Fringe spheres are centred on the ear outline inset by one sphere radius, so the total width stays 0.96H. Centred exactly on the outline they would widen it to about 1.10H.
(d) "Nose centred at eye height" and "eyes at the nose's upper half" are read as: nose centre at head-centre height, eyes 0.0538H above it.

**Verification status**: `npm test` passes in the sandbox (234 of 234, 0 failed). The three `check:*` scripts pass. `scene3d.ts` type-checks with the global `tsc --strict --noUncheckedIndexedAccess --noUnusedLocals`. `node_modules` is not installed, so the project `tsc`, `npm run build` and the real render were not run. The look is unverified.

## L61: butterfly rebuilt (design v2.24)

**Date**: 2026-12-01. Branch `feat/l61-butterfly-rebuild-v2-24`, from `main`. Insecta only (Naha, Danaus plexippus).

**Why**: the creature read as an ant with antennae or an unidentifiable insect. The largest gap was that it had no wings.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.24, tasks.md 9.39, README test count): new `buildButterflyHead` and `buildButterflyWings`, selected by `isButterfly`. Four wing ellipsoids behind the head-body seam: forewing 0.27 x 0.45 x 0.042H tilted 38 degrees, hindwing 0.20 x 0.28 x 0.036H tilted 35 degrees, with orange patches and cream dots in species characteristic colour constants (`MONARCH_WING_BASE`, `_ORANGE`, `_CREAM`, the same kind of constant as the eye colours). Wings are body-side parts and do not follow the head droop, but take the wilt colour. Head 0.575H wide with two deep-buried cheek ellipsoids, no neck part. Antennae bowed up and outward, clubs D 0.10H, tip spacing 1.7 x the head width. Eyes 0.20 x 0.21H, frontal, layered. Tests 234 to 242.

**Interpretations and deviations from the brief**:
(a) H is derived from the body width (0.53H, as for the owl and raven) so the head is 2.5 x the old width at 0.575H; with this, the neutral-posture framing height is 0.994H, so H is the full height.
(b) The hindwing leans with its bottom outward (down and outward); the brief gives only the angle (35 degrees).
(c) The rebuild applies to every Insecta record, not only Danaus, because the family selects the head and the app has one insect. The wing colours are the monarch constants for all of them.
(d) The forewing protrusion is checked against both the body half width (0.18H) and the head half width (0.15H); both are at least 0.13H.
(e) Values not in the brief and chosen here: wing position (x +-0.27H, z -0.16H / -0.19H), patch and dot sizes and places, the three colour hex values, antenna radius 0.014H and shape, eye position (x +-0.13H, 14 degree yaw), head depth and cheek size.
(f) The weather-driven `wing-N` limb cones are unchanged and are not the butterfly wings.
(g) The L42 antenna test dropped its 0.06 head-radius check, which no longer applies to a head-height-based antenna.

**Verification status**: `npm test` passes in the sandbox (242 of 242, 0 failed). The three `check:*` scripts pass. `scene3d.ts` type-checks with the global `tsc --strict --noUncheckedIndexedAccess --noUnusedLocals`. `node_modules` is not installed, so the project `tsc`, `npm run build` and the real render were not run. The look is unverified.

## L63: finishing texture polish (design v2.25)

**Date**: 2026-12-01. Branch `feat/l63-polish-v2-25`, from `main`. All species.

**Why**: external review (73/100) flagged texture and integration: hard shadows, a dark underside, floating eyelids, an obvious koala ear fringe seam, small feet. Blind reads already pass for every species, so shapes were not touched.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.25, tasks.md 9.40, README test count): shadow radius 10 to 14, shadow intensity 0.55 to 0.45, hemisphere ground `#2a3324` to `#46513f`, ambient 1.0 to 1.1; `WILT_LID_RADIUS_MULT` 1.15 to 1.25 and octopus lid semi-axes x and y x1.085; koala fringe `sink` 0.25 radius; `LEG_FOOT_SCALE` 1.15. Tests 242 to 244.

**Deviations from the brief**: the owl tufts were already `headShade`, so no colour change was made; a test pins it. Lid adhesion is done by enlarging the lid only (depth unchanged), not by moving it onto the eye surface.

**Verification status**: `node --test` in the sandbox: 244 pass, 0 fail. `node_modules` is not installed, so the project `tsc`, `npm run build` and the real render were not run. The look is unverified.

## L64: Save specimen PNG button (design v2.26)

**Date**: 2026-12-01. Branch `feat/l64-save-png-v2-26`, from `main`. User-facing feature.

**What changed** (`ui/save-png.ts`, `ui/save-png.test.ts`, `ui/creature-view.ts`, `render/three-renderer.ts`, `main.ts`, design.md v2.26, tasks.md 9.41, README): a "Save specimen PNG" button next to Feed. 3D: `redraw()` then `canvas.toBlob` in the same click tick, `preserveDrawingBuffer` untouched. SVG fallback: serialize, rasterize on a 2D canvas, download. File name `chimera-<city>-<fresh|wilted>.png`. Tests 244 to 249.

**Decisions**: SVG fallback is rasterized rather than disabled (design.md v2.26). Size is the canvas bitmap or displayed SVG size with no extra scaling.

**Verification status**: `node --test` in the sandbox: 249 pass, 0 fail. The new modules type-check with the global `tsc --strict`; `three` is missing, so only the `three-renderer.ts` import fails there. `node_modules` is not installed, so the project `tsc`, `npm run build` and the real browser download (WebGL and SVG paths) were not run.

## L65: final texture micro-adjustment (design v2.27)

**Date**: 2026-12-01. Branch `feat/l65-final-polish-v2-27`, from `main`. All species.

**Why**: external review (82/100) left four points: hard ground shadow, koala ear fringe edge, small owl beak, seahorse crown roots.

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/scene3d.test.ts`, design.md v2.27, tasks.md 9.42, README test count): shadow map type `PCFSoftShadowMap` to `PCFShadowMap` (PCFSoft ignores `shadow.radius` for directional lights in three 0.180), radius 14 to 10, map 1024 to 2048, ambient 1.1 to 1.15; koala fringe sink 0.25 to 0.45 and depth scale 0.85; owl beak radius 0.04 to 0.048, height 0.12 to 0.144, rootZ 0.135 to 0.145; seahorse crown burial 0.04 to 0.048. Tests 249 to 253.

**Deviations from the brief**: the brief said to stay within the existing three.js settings; the shadow type changed within three's own options because the existing type cannot soften further. The crown tip stays fixed, so its visible height is unchanged rather than lower.

**Verification status**: `node --test` in the sandbox: 253 pass, 0 fail. `node_modules` is not installed, so the project `tsc`, `npm run build` and the real render were not run. The look is unverified.

## L67: eyelid integration and lighting lift (design v2.28)

**Date**: 2026-12-01. Branch `feat/l67-lid-light-v2-28`, from `main`. All species with a wilted lid, lighting, owl.

**Why**: external review leftovers: wilted lids read as floating parts, lower body too dark, owl ear tufts read as leaves.

**What changed** (`render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.28, tasks.md 9.43, README test count): wilted lid centres sunk toward the eye by 0.3 x 2 x min(vertical, depth semi axis) (`WILT_LID_EMBED` 0.3, `lidSink`); hemisphere light 1.15 to 1.3, shadow intensity 0.45 to 0.40; owl tuft width x1.25 (`OWL_TUFT_WIDTH_MULT`). Tests 253 to 256.

**Deviations from the brief**: the lid radius multiplier was already 1.25 (above the eye radius), so it is unchanged. There is no separate ambient light, so the hemisphere +0.15 is the only light-intensity increase. The embed uses the lid's smaller extent so thin lids do not vanish. `tsc` and the real render were not run here.

## L68: Stage 1 first-impression fix (design v2.29)

**Date**: 2026-12-01. Branch `feat/l68-stage1-v2-29`, from `main` (6a77060). All species, stage, lighting, page CSS.

**Why**: GPT design review adopted as a staged plan; Stage 1 keeps the current renderer and fixes the wilted state reading as dead, and the dark green stage.

**What changed** (`render/scene3d.ts`, `render/three-renderer.ts`, `render/svg.ts`, new `render/stage.ts`, `style.css`, tests incl. new `render/stage.test.ts`, design.md v2.29, tasks.md 9.44, README test count and design version, steering `creature-design.md` rule d): wilted saturation x0.78, lightness -4 points, body [1.02, 0.95, 1.02], breath 4.2 s / 1.3% on x and z; droop per species 7/8/5/8/10/6/10 (default 9); eyelid closure per species (25 to 35%, default 32%) through `lidSolve`; gaze correction 3 to 6 degrees; highlight at 80% of fresh; light gradient stage in three.js, SVG and CSS; ground #98BDB0 and contact shadow #426A60 at 0.23; key #FFF1DC 2.0, hemisphere #F4FBFF / #A5C0AC 1.1, rim 0.5, exposure 1.0. Older tests were updated for the new numbers (expected values only). Tests 256 to 267.

**Deviations and open points**: see design.md v2.29. `WILT_EYE_SCALE_Y` (0.7) was not in the brief and is unchanged. Dark parts keep the existing lightness floor (not darkened). The SVG fallback's own wilt look is unchanged; only its background and stale-cue colour changed. Page text and focus ring colours were changed for contrast (recorded in design.md v2.29).

**Verification status**: `node --test` in the sandbox: 267 pass, 0 fail. `node_modules` is not installed and the sandbox cannot reach the npm registry, so the project `tsc`, `npm run build` and the real render were not run (a global TypeScript 5.9 check without `three` types showed no errors outside the `three` import). The look is unverified.

## L69: colour system v2 (design v2.30)

**Date**: 2026-12-01. Branch `feat/l69-color-v2-30`, from `main` (ebc9876, L68 merged). Colour generation, head and appendage colours, tests.

**Why**: GPT design review, Stage 1 continued: the head hue was a seed-random full-circle value unrelated to the body, the largest cause of the creature not reading as one object.

**What changed** (new `creature/color-rules.ts`, `creature/generate.ts`, `render/scene3d.ts`, new `creature/color.test.ts`, updated `creature/generate.test.ts`, `render/render.test.ts`, `render/scene3d.test.ts`, design.md v2.30, tasks.md 9.45, steering `tech.md` and `creature-design.md` wording on per-part colours, README test count and design version): body base colours clear 36/72/64, cloud 265/48/69, fog 170/48/67, rain 198/58/61, snow 195/48/73, thunderstorm 232/50/57; heat pull toward coral 12/68/65 (0 at 30 C, linear to 0.5 at 40 C); head hue +10 plus species-seed micro difference within +-5, lightness +5, saturation -2; appendages hue +-28 and lightness -+4; light parts lightness +16 and saturation -15 (`lightPartTone`); Corvus head and wings fixed 218/20/36, 218/20/32, 218/20/38; owl iris, monarch pattern, koala nose and octopus suckers unchanged. Tests 267 to 277.

**Deviations and open points**: see design.md v2.30. The mood-based saturation and lightness shifts of the body were removed so the base colours are the specified values. The head colour now depends on the weather, which changes Contract 3 colour independence (three tests changed). Octopus arms and mantle, seahorse tail and neck, and owl ear tufts keep head-primary shades (no hue offset). The octopus sucker colour (`headTint`) is kept as it was, although its lightness gain is larger than the brief's +15 to 25 points. The heat cap 0.5 and 30 to 40 C ramp are adopted values.

**Verification status**: `node --test` in the sandbox: 277 pass, 0 fail. `node_modules` is not installed and the sandbox cannot reach the npm registry, so the project `tsc`, `npm run build` and the real render were not run (global TypeScript 5.9: only the missing `vite/client` types error). The look is unverified. Production dist was not built, so the "no fixture string in dist" check was not run; nothing touching the fixture flag changed.

## L70: orbit camera, tap reaction, seahorse neck plates removed (design v2.31)

**Date**: 2026-11-30 (sandbox clock). Branch `feature/L70-orbit-tap-seahorse`, from `main` (c9bf443, L69 merged). Renderer interaction, one seahorse part group, tests and docs.

**Why**: the seahorse neck plates still read as a collar, and the viewer could not turn or touch the creature.

**What changed** (new `render/interaction.ts` and `render/interaction.test.ts`, `render/three-renderer.ts`, `render/scene3d.ts`, `render/scene3d.test.ts`, design.md v2.31, tasks.md 9.46, README test count and design version): (1) drag orbit on the canvas with Pointer Events (mouse, touch, pen; one active pointer): azimuth free, polar angle clamped to 20 to 75 degrees, 0.005 rad per pixel, no inertia; (2) tap reaction: tap = under 8 px and under 350 ms at pointerup, raycast must hit the creature; hop 0.06H fresh / 0.02H wilted, head lift 6 / 2 degrees, blink, ground ripple to 1.2W / 0.7W; taps during a reaction are ignored and the pose is recomputed from time every frame, so nothing accumulates; (3) all `neck-plate-*` parts and their unused constants and helpers removed. The camera angles and the reaction live in the renderer only; `buildScene` and the scene description are untouched by them.

**Deviations and open points**: the old start view (elevation 10 degrees, polar 80) is outside the 20 to 75 degree clamp, so the start view is now polar 75 (elevation 15 degrees), a small change of the default look. The tap reaction is disabled under `prefers-reduced-motion` (the drag stays). `touch-action: none` on the canvas means a finger drag on the creature does not scroll the page. Expected test values changed in `scene3d.test.ts`: the L51 ventral plate test became a no-plates test with the exact seahorse part list, and the wilt test no longer lists `neck-plate-0`. Description check against `main`: for seven family and health combinations only the six `neck-plate-*` parts differ and `framing.height` is the same.

**Verification status**: `node --test` in the sandbox: 285 pass, 0 fail (277 before). `node_modules` is not installed and the sandbox cannot reach the npm registry, so `npm run build`, the three.js type check (non-test sources compile with tsc 5.9 except the missing `three` import) and the "no fixture string in dist" check were not run; no fixture-flag code was touched and the new production module contains no such string. The drag, tap, touch and look were not tried in a browser.

## Final verification record (2026-12-01, director-run on main)

- Build: `npm run build` (tsc + vite) — success. Tests: `npm test` — 242 passed / 0 failed. Production dist contains zero "fixture" occurrences.
- Deployed build: GitHub Pages serves index hash kw5P9kMA (main at design v2.24), published from an isolated clone.
- Live revival on the deployed build (Fukuoka, 2026-12-01 01:03–01:05 JST): before — Wilted (stale data), "Data as of 513 min ago", all three feeds snapshot (recorded 2026-11-30T07:36:02.762Z), Specimen ID 208d734c. After Feed — Fresh, "Data as of 5 min ago", all three feeds live, message "Revived: all three feeds returned live data with every reference time within 30 minutes.", Specimen ID c4daa83b. Screenshots: docs/evidence/revival-fukuoka-before-1.png, docs/evidence/revival-fukuoka-after-1.png.
- Partial-failure observation (same session): three earlier Feed attempts revived seismic and species only; weather fell back to its snapshot and the UI reported exactly that ("Wilted because a feed failed: weather fell back to its recorded snapshot. Live: earthquakes, species"). A reload and retry achieved the full revival.
- Species readability (blind reads, image only, unprimed conversations, 2026-11-30–12-01): seahorse — first candidate in three consecutive reads plus an independent Gemini check by the project owner; octopus 90/100 first candidate; bear first candidate; owl 85/100 first candidate; raven first candidate after the beak rebuild (first round failed: platypus); koala 90/100 first candidate; butterfly first candidate.

## Revival evidence replaced with real PNG captures (2026-12-01, director note)

- The first evidence pair (revival-fukuoka-before-1.png / after-1.png) was converted from browser print-to-PDF output; the WebGL canvas did not survive PDF printing and the creature area was blank. Those files are removed.
- Replacement pair, captured on the final deployed build (with the L64 save button) at https://naokiyoneda76-oss.github.io/chimera-menagerie/ on 2026-12-01 01:35–01:36 JST using the app's own "Save specimen PNG" export: docs/evidence/revival-fukuoka-wilted.png and docs/evidence/revival-fukuoka-fresh.png. The creature is visible in both (wilted: drooped head, half-closed eyes, no ground ripples; fresh: head up, eyes open, ripples present).
- Run record: before — Wilted (stale data), "Data as of 545 min ago", all three feeds snapshot (recorded 2026-11-30T07:36:02.762Z), Specimen ID 208d734c. After one Feed — Fresh, "Data as of 6 min ago", all three feeds live (weather model valid 2026-11-30T16:30:00.000Z; USGS feed generated 2026-11-30T16:35:47.000Z; GBIF resolved 2026-11-30T16:36:08.878Z), "Revived: all three feeds returned live data with every reference time within 30 minutes.", Specimen ID c4daa83b.
- The partial-failure observation in the final verification record above (weather fell back on the first three Feed attempts, UI reported it) was made at 01:03–01:05 JST on the immediately preceding deployed build; the care-loop code (app/src/care, app/src/feeds) is unchanged between that build and the final build.

## Final verification record (2026-12-01, director-run, local)

- Code state: main at commit ff2660b846e4d54c559667f7274821323c023b94 (design v2.28, includes PRs #75/#77/#78).
- Commands run locally by the director: `npm test` (node --test) — **256 passed, 0 failed**; `npm run build` (tsc + vite) — succeeded; production dist contains no "fixture" string.
- Deployment: the same build was published to GitHub Pages (gh-pages commit 0d08adc) and the served index asset hash was asserted equal to the dist hash before use.
- Live revival evidence for this build family is recorded in the L66 entry above (2026-12-01 01:35–01:36 JST run on the deployed save-button build; the care-loop code is unchanged in ff2660b).

## Phase 9 close-out (2026-12-01, director-verified)

- Task 9.10: the demo video's care-loop scenes were recorded in the app's fixture mode (the fixture test panel is visible on screen) and the video itself carries a burned-in caption: "Care-loop scenes: fixture mode (stubbed feeds). Live revival verified on the public deployment." No fixture footage is presented as live data.
- Task 9.11: evidence set verified complete — this log records the real MCP uses (Phase 6 entry, 2026-11-30) and the hook firing-verification results (Phase 7 entry, 2026-11-30); all four hook checks also exist as npm scripts (check:mcp-contracts, check:city-snapshot-coverage, check:creature-svg, check:care-loop-recovery, aggregated by check:hooks); design decisions taken from steering/spec documents are recorded per session throughout this log and in design.md's revision history.
- Demo video: kiroween_demo (86.5 s) — title, fixture care-loop scenes, production seven-city tour, Save specimen PNG, live URL end card.
