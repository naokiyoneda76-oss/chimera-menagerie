import type { CityPreset } from '../../app/src/types.ts';

// Server-side copy of the preset cities (task 6.1). A contract test asserts it
// stays identical to app/src/data/cities.ts.
export const CITIES: CityPreset[] = [
  { id: 'fukuoka', label: 'Fukuoka', latitude: 33.5902, longitude: 130.4017, timezone: 'Asia/Tokyo', speciesName: 'Bubo bubo' },
  { id: 'naha', label: 'Naha', latitude: 26.2124, longitude: 127.6809, timezone: 'Asia/Tokyo', speciesName: 'Danaus plexippus' },
  { id: 'osaka', label: 'Osaka', latitude: 34.6937, longitude: 135.5023, timezone: 'Asia/Tokyo', speciesName: 'Octopus vulgaris' },
  { id: 'reykjavik', label: 'Reykjavik', latitude: 64.1466, longitude: -21.9426, timezone: 'Atlantic/Reykjavik', speciesName: 'Corvus corax' },
  { id: 'sapporo', label: 'Sapporo', latitude: 43.0618, longitude: 141.3545, timezone: 'Asia/Tokyo', speciesName: 'Ursus arctos' },
  { id: 'sydney', label: 'Sydney', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney', speciesName: 'Phascolarctos cinereus' },
  { id: 'tokyo', label: 'Tokyo', latitude: 35.6762, longitude: 139.6503, timezone: 'Asia/Tokyo', speciesName: 'Hippocampus kuda' },
];
