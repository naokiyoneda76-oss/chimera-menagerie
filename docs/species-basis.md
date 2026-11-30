# Species selection basis

Each city's head species is a preset chosen during design-stage research. The
pairing is fixed in `app/src/data/cities.ts`; at runtime the app resolves the
species' taxonomy through GBIF (species/match) and does not query occurrence
records. This document records the occurrence evidence behind the presets.

Occurrence counts were checked on 2026-11-30 against the GBIF occurrence API
(`api.gbif.org/v1/occurrence/search`, taxonKey from species/match, latitude /
longitude bounding box around the city, limit=0):

| City | Species | GBIF taxonKey | Occurrence records |
| --- | --- | --- | --- |
| Tokyo | Hippocampus kuda | 5201037 | 3 within ±1.5° of the city; 208 in Japan |
| Osaka | Octopus vulgaris | 2289671 | 2 within ±0.5° |
| Sapporo | Ursus arctos | 2433433 | 5 within ±0.5° |
| Fukuoka | Bubo bubo | 5959092 | 64 within ±3.0°; only 6 in Japan (sparse) |
| Naha | Danaus plexippus | 5133088 | 0 within ±3.0°; 4 in Japan |
| Reykjavik | Corvus corax | 2482492 | 7,804 within ±0.5° |
| Sydney | Phascolarctos cinereus | 2440012 | 25,556 within ±0.5° |

Notes:

- Six of the seven species have occurrence records inside their city's region.
- Fukuoka's Eurasian eagle-owl has regional records (Kyushu, ±3.0°) but GBIF
  coverage in Japan is sparse (6 records nationwide).
- Naha's monarch butterfly is a known vagrant to Okinawa; GBIF holds only four
  records for Japan. It is the weakest occurrence basis of the seven and is
  recorded here as such.
