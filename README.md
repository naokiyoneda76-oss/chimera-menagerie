# Chimera Menagerie

A living creature stitched from real planetary data — weather for its body, earthquakes for the ripples and tremors beneath it, and species occurrence records for its head and name.

Built for Kiroween's Frankenstein category, Chimera Menagerie is a playful front-end for real planetary data.

## What it does

Chimera Menagerie deterministically generates creatures for seven cities: Tokyo, Osaka, Sapporo, Fukuoka, Naha, Reykjavik and Sydney.

Each creature is stitched together from three data feeds:

| Data feed | What it shapes |
| --- | --- |
| Open-Meteo | The creature's body, based on weather data |
| USGS | Ripples and tremors beneath the creature, based on earthquake data |
| GBIF | The creature's head and name, based on species occurrence records |

As the data grows stale, the creature wilts. Feed brings it back to life, and "Save specimen PNG" downloads the specimen you are looking at as `chimera-<city>-<fresh|wilted>.png`. Data failure becomes part of the care experience rather than an error screen.

The app is built with TypeScript and three.js, rendering from a pure, deterministic scene description, with an SVG fallback.

## Build and test

Build:

```sh
npm run build
```

Run the 277 automated tests:

```sh
npm test
```

### Fixture mode

Set `VITE_FIXTURE=1` to build in fixture mode:

```sh
VITE_FIXTURE=1 npm run build
```

## How we used Kiro

| Kiro feature | How we used it | Why it worked | Evidence in repo |
| --- | --- | --- | --- |
| Specs (.kiro/specs) | Requirements, design and tasks for the whole creature system, versioned through design v2.30 | Every session coded against the same contract | `.kiro/specs/chimera-core/` |
| Steering (.kiro/steering) | Four standing rule files: product.md, tech.md, structure.md, creature-design.md (the value-to-part stitching map) | Sessions inherited the same design law across 50+ sessions | `.kiro/steering/` |
| Kiro Web agent sessions | One scoped task per session, each producing a PR verified (build + tests + screenshots) before merge | Small, reviewable steps | Merged PRs list on GitHub |
| Custom MCP servers | weather-mcp / seismic-mcp / species-mcp in `mcp/` — built with Kiro; the recorded snapshot bundle was produced by running them locally over stdio JSON-RPC (the Kiro Web sandbox cannot reach the external APIs); the app calls the APIs directly at runtime | The snapshot bundle every creature is born from was produced by these tools | `mcp/`, `.kiro/settings/mcp.json` |
| Hooks | Four hook definitions with check scripts | Scripts run and pass; hooks did not fire on agent save in Kiro Web — recorded plainly | `.kiro/hooks/` |
| Usage log | Every session, decision and correction logged | Claims can be audited | `docs/kiro-usage-log.md` |

## Data sources and attribution

- **Open-Meteo** — weather data, licensed under CC BY 4.0.
- **USGS (U.S. Geological Survey)** — earthquake data.
- **GBIF (Global Biodiversity Information Facility)** — species occurrence records.

## Verification scope

- Live API fetch = verified (2026-11-30 refresh)
- Creature generation from live data = verified
- Per-feed failure fallback in browser = verified live
- Live Feed revival in a real browser = verified 2026-11-30 on the public deployment (https://naokiyoneda76-oss.github.io/chimera-menagerie/): Wilted (288 min old, all snapshot) → Feed → Fresh (3 min old, all live)

## License

MIT
