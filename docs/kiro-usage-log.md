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
