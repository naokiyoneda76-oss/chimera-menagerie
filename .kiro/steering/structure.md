# Structure

## Repository layout
```
/
├── .kiro/
│   ├── steering/     # product.md, tech.md, structure.md, creature-design.md
│   ├── specs/        # chimera-core/ only (requirements.md / design.md / tasks.md) — one merged spec
│   ├── hooks/        # check-mcp-contracts, check-city-snapshot-coverage, check-creature-svg, check-care-loop-recovery
│   │                 # (hook definitions are JSON; our convention is one file per hook, but that is a convention,
│   │                 #  not a schema requirement — the schema allows several definitions in one file)
│   └── settings/     # mcp.json wiring the MCP servers
├── app/              # Vite + TypeScript SPA (the deployable)
│   └── src/
│       ├── ...       # app source (written in Kiro sessions)
│       └── data/
│           └── snapshots/  # weather.json, seismic.json, species.json, manifest.json (bundled via JSON imports)
├── mcp/
│   ├── weather-mcp/  # MCP server: Open-Meteo tools
│   ├── seismic-mcp/  # MCP server: USGS tools
│   └── species-mcp/  # MCP server: GBIF species/match tools
├── scripts/
│   ├── refresh-snapshot-bundle.ts  # only writer of the snapshot bundle
│   └── staging/      # MCP refresh candidates
├── LICENSE           # MIT
└── README.md
```

## Conventions

**Specs before code**: Specs are written BEFORE the code they describe. This project has exactly one feature spec: `chimera-core`, which merges creature generation and the care loop so the implementation task order is a single one-directional sequence (defined canonically as Contract 4 in the spec's tasks.md). A feature folder under `.kiro/specs/` uses kebab-case.

**Single-page SPA**: The SPA is a single page: city picker, creature stage, feed button, data-age indicator. No router, no state library. Plain TypeScript modules organized under `app/src/` as `feeds/`, `creature/`, `render/`, `care/`, `types.ts`, `data/` (city presets).

**Snapshot files**: They live in `app/src/data/snapshots/` (weather.json, seismic.json, species.json, manifest.json). They are data, never hand-edited — and neither is manifest.json. The ONLY writer is `scripts/refresh-snapshot-bundle.ts`, which validates staged candidates and commits all four files as one set (generating manifest.json itself). The MCP `refresh_*` tools only stage candidates.

**Language**: All UI text in English. Comments in English.

**MCP servers**: Three MCP servers: `weather-mcp`, `seismic-mcp`, `species-mcp`. They expose 7 tools in total whose contracts are defined in tech.md. They refresh snapshots and validate the seed list for the Kiro workflow.

**Hooks**: Four hooks (listed above): `check-mcp-contracts`, `check-city-snapshot-coverage`, `check-creature-svg`, `check-care-loop-recovery`. File-save triggers fire on agent file saves during Kiro sessions; manual editor saves do not trigger hooks. Trigger behavior is verified by experiment in the implementation phase; any check whose trigger cannot be relied on also exists as an npm script.
