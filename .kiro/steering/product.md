# Product: Chimera Menagerie (Kiroween 2026, Frankenstein category)

## What it is
A creature-care web app where a single monster is stitched together from three public data sources: the selected city's current weather, the planet's recent earthquakes (a global aggregate), and one fixed species per city resolved against a taxonomy database. The creature's body, mood, and health literally ARE real-world feeds: weather, earthquakes, and species data.

One line: "This creature is alive because the planet is."

## Core experience
1. **City selection**: The visitor picks a city. The creature they first see is stitched together from that city's recorded snapshot — real data recorded earlier, bundled into the app, with the label showing the recording date. The creature starts wilted. Feed is the one action that brings it back.

   The snapshot creature is deterministically generated from:
   - Weather (Open-Meteo): body plan, element, mood
   - Earthquakes (USGS M4.5+ past day): aura, tremor, agitation
   - Species (GBIF taxonomy lookup): head silhouette, name seed. Each city is assigned a fixed scientific name resolved via `species/match` — a taxonomy lookup, not a live feed of the city's current wildlife.
   - Wind (part of the weather feed): limbs, wings

2. **Care loop**: The creature is born from the recorded snapshot bundle that ships inside the built app: stitched together from real recorded data and already wilted, with the label showing the recording date. Feed is the one action: it re-fetches the live feeds, and fresh data visibly revives the creature — color, posture and aura return. Like Frankenstein's creature, it starts lifeless and is brought back by what it is fed. The snapshot is bundled into the build itself (no runtime download), so the demo survives external API outages and fully offline viewing after the page has loaded; if the page itself cannot load, no web app can render, and that case is outside the promise. The first screen explains this by itself, with no video or external instructions: the specimen label and the copy next to the Feed button state that the creature was born from a recorded snapshot (with its recording date) and that feeding it live data revives it.

3. **One creature on screen**: No collection, no multi-creature care.

## Audience and problem

**Audience**: Hackathon judges first; beyond them, anyone who enjoys ambient data art — people who would keep a 'living planet' creature open on a screen.

**Problem**: Planetary data is real, but abstract and invisible — weather models and earthquake feeds change constantly, and taxonomy records sit static in a database; for most people all of it stays as numbers on a dashboard, never something they can watch age and revive. This app gives those three sources one body, so their signals become something you can see age and revive. (The claim is scoped to what the data actually is: one city's weather, a global earthquake aggregate, and a fixed taxonomy resolution — not a live reading of the whole planet.)

## Who it is for, and the daily ritual

The intended user is anyone who glances at the planet's state once a day. The creature is a living almanac: each morning it is born wilted from the latest recorded snapshot of the real Earth (weather, seismic activity, species data), and feeding it live data is a small daily care ritual. Because the inputs are the real planet's data, no two days produce the same creature, and a day when the Earth is stormy or a feed is down is visibly a different day.

## The judge's 90 seconds

The intended first-run experience, using only the mechanics described above:
1. The first screen shows the wilted creature with its recording date and provenance labels, understandable without instructions.
2. One press of Feed.
3. The creature revives in color, posture and motion as fresh live data arrives.
4. The source/freshness display shows where each part came from.
5. The test clock (in the demo build) fast-forwards 30 minutes to show the wilt, and a second Feed revives it again.

## Out of scope
These are explicitly cut for the 3-day plan:
- Menagerie / collection wall of past creatures
- "Planet Vitals" dashboard mode
- ISS position and tides/moon feeds (feeds are capped at three)
- Extra care actions beyond feed/refresh
- Design polish beyond "coherent, not broken"

## Judging frame
- The app is free, runs in the browser, requires no login — choices made to keep the work testable by anyone during the judging period (ending 2027-01-30 06:00 JST).
- Stage 1 gate: Frankenstein theme fit + genuine, substantial use of Kiro.
- The Impact story is carried by framing ("a playful front-end for real planetary data"), not by extra screens.

## Tone
Playful and a little haunted (Kiroween), never horror-graphic. English UI.
