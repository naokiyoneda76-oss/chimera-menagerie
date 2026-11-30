# Chimera Menagerie

A creature-care web app where a monster is stitched together from live public
data about the planet right now — its body is the weather, its aura is the
earthquake feed, its head and name come from real species data.
**This creature is alive because the planet is.**

Built with Kiro for **Kiroween 2026** (Frankenstein category).

> Status: in preparation. The application code is written in Kiro sessions;
> this repository currently holds the project scaffold, the recorded data
> snapshot bundle, and draft steering documents (marked DRAFT in
> `.kiro/steering/`).

## How it works

1. Pick a city. The app fetches three keyless public feeds from the browser:
   - **Weather** — Open-Meteo (body plan, mood, limbs from wind, pattern
     from precipitation)
   - **Earthquakes** — USGS M4.5+ past-day GeoJSON (aura and tremor)
   - **Species** — GBIF `species/match` against a fixed scientific-name
     seed list (head silhouette, name seed)
2. A deterministic seed turns those values into a generative SVG creature:
   same data, same creature.
3. **Feed** the creature = re-fetch the data. Let the data go stale and the
   creature visibly wilts. A recorded snapshot bundle
   (`app/public/snapshots/`) ships with the app, so it always renders —
   on snapshot data it renders in its wilted state.

## Run locally

```bash
cd app
npm install
npm run dev
```

## Repository layout

- `app/` — Vite + TypeScript SPA (static, no backend, no API keys)
- `mcp/` — MCP servers used during development (`weather-mcp`, `seismic-mcp`)
- `.kiro/` — steering, specs, hooks and MCP settings produced by the Kiro
  workflow (kept visible on purpose; see the hackathon rules)

## Data sources and attribution

- Weather data by Open-Meteo.com, licensed CC-BY 4.0.
- Earthquake data: U.S. Geological Survey (USGS) GeoJSON feeds, public domain.
- Species taxonomy: GBIF (gbif.org), GBIF Backbone Taxonomy.

## Disclosure

The SPA scaffold was generated from the standard Vite starter template
(vanilla-ts), which the hackathon rules explicitly allow. All application
code beyond the starter template is written during the submission period
in Kiro sessions.

## License

MIT — see `LICENSE`.
