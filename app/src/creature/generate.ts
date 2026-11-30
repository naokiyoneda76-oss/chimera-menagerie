// Creature generation (Contract 3). Pure function: each part reads ONLY its
// own feed's values (quantized seed plus that feed's categorical fields).
// Health and wilt are NOT modeled here; the renderer applies them (Phase 3).
import type { BodyPlanClass } from '../feeds/validate.ts';
import { WEATHER_CODE_CLASS } from '../feeds/validate.ts';
import type { CityPreset, CreatureModel, FeedSlices, SeismicValues, SpeciesValues, EmergencySpeciesValues, WeatherValues } from '../types.ts';
import {
  deriveIntegratedSeed,
  deriveSeismicSeed,
  deriveSpeciesSeed,
  deriveWeatherSeed,
  fnv1a,
  mulberry32,
  quantizeSeismic,
  quantizeWeather,
} from './seed.ts';

type Palette = { primary: string; secondary: string; accent: string };

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round = (n: number, digits: number): number => {
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r;
};

// A dedicated mulberry32 stream per part, drawn only from that part's feed seed.
const stream = (seed: number, part: string): (() => number) => mulberry32(fnv1a(`${seed}:${part}`));

function hsl(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp(s, 0, 100) / 100;
  const ll = clamp(l, 0, 100) / 100;
  const a = ss * Math.min(ll, 1 - ll);
  const f = (n: number): string => {
    const k = (n + hh / 30) % 12;
    const c = ll - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function makePalette(baseHue: number, sat: number, light: number, rng: () => number): Palette {
  const jitter = (): number => (rng() - 0.5) * 24;
  return {
    primary: hsl(baseHue + jitter(), sat, light),
    secondary: hsl(baseHue + 30 + jitter(), sat - 10, light - 14),
    accent: hsl(baseHue + 180 + jitter(), sat + 5, light + 12),
  };
}

// --- Weather seed: body plan, bulk, posture, mood, limbs, pattern, body palette ---

const BODY_PLAN: Record<BodyPlanClass, CreatureModel['bodyPlan']> = {
  clear: 'smooth',
  cloud: 'puffy',
  fog: 'blurred',
  rain: 'droplet',
  snow: 'crystalline',
  thunderstorm: 'jagged',
};

const BODY_HUE: Record<CreatureModel['bodyPlan'], number> = {
  smooth: 45,
  puffy: 200,
  blurred: 150,
  droplet: 215,
  crystalline: 185,
  jagged: 275,
};

type WeatherPart = Pick<CreatureModel, 'bodyPlan' | 'bulk' | 'posture' | 'postureTiltDeg' | 'mood' | 'limbs' | 'pattern'> & {
  palette: Palette;
};

function weatherPart(w: WeatherValues): WeatherPart {
  const q = quantizeWeather(w);
  const rng = stream(deriveWeatherSeed(w), 'weather');
  // Validators reject codes outside the table upstream; 'clear' is only a defensive default.
  const cls = WEATHER_CODE_CLASS.get(q.weatherCode) ?? 'clear';
  const bodyPlan = BODY_PLAN[cls];

  const bulk = round(0.8 + 0.4 * clamp((q.temperatureC + 10) / 50, 0, 1) + 0.1 * (q.humidityPct / 100), 3);
  const posture = q.temperatureC >= 22 ? 'upright' : q.temperatureC <= 8 ? 'hunched' : 'neutral';
  const postureTiltDeg = round(Math.sin((q.windSector * 45 * Math.PI) / 180) * 12, 1);

  let mood: CreatureModel['mood'];
  if (q.temperatureC >= 28 && q.humidityPct >= 60) mood = 'electric';
  else if (q.humidityPct >= 80 || q.temperatureC <= 3) mood = 'gloomy';
  else if (q.temperatureC >= 18) mood = 'bright';
  else mood = 'calm';

  let limbs: CreatureModel['limbs'];
  switch (q.windBucket) {
    case 0:
      limbs = { type: 'stubby', count: 2 + Math.floor(rng() * 3), sailCount: 0 };
      break;
    case 1:
      limbs = { type: 'long', count: 2 + Math.floor(rng() * 3), sailCount: 0 };
      break;
    case 2:
      limbs = { type: 'sails', count: 2, sailCount: 1 + Math.floor(rng() * 3) };
      break;
    default:
      limbs = { type: 'wings', count: 2, sailCount: 0 };
  }

  const pattern = q.precipBucket === 0 ? 'plain' : q.precipBucket === 1 ? 'speckles' : 'stripes';

  const moodShift = { bright: [15, 8], calm: [0, 0], gloomy: [-10, -12], electric: [20, 0] }[mood];
  const palette = makePalette(BODY_HUE[bodyPlan], 55 + moodShift[0], 52 + moodShift[1], rng);
  return { bodyPlan, bulk, posture, postureTiltDeg, mood, limbs, pattern, palette };
}

// --- Seismic seed: aura (size, heat, halo, tremor), aura palette ---

const TREMOR_BY_BUCKET = [0, 0.5, 1, 2, 3.5] as const;

function seismicPart(s: SeismicValues): { aura: CreatureModel['aura']; palette: Palette } {
  const q = quantizeSeismic(s);
  const rng = stream(deriveSeismicSeed(s), 'seismic');
  const heat = q.magnitudeTenths < 0 ? 0 : clamp(q.magnitudeTenths / 10 / 8, 0, 1);
  const palette = makePalette(240 - 240 * heat, 70, 55, rng);
  if (s.eventCount === 0 && s.maxMagnitude === null) return { aura: null, palette };
  const mag = q.magnitudeTenths < 0 ? 0 : q.magnitudeTenths / 10;
  return {
    aura: {
      size: round(0.3 + 0.7 * clamp(mag / 9, 0, 1), 3),
      colorHeat: round(heat, 3),
      hasHalo: q.anyTsunami,
      tremorAmplitude: TREMOR_BY_BUCKET[q.countBucket],
    },
    palette,
  };
}

// --- Species seed: head family, display name inputs, head palette ---

const present = (s: string | null): s is string => s !== null && s.trim() !== '';

// Head keys that scene3d.ts (buildScene) has a dedicated part table for. Keep in sync with its `HEAD_SHAPES` and
// the `switch (model.headFamily)` cases there: Syngnathidae, Octopodidae/Cephalopoda, Mammalia, Aves; Insecta is
// listed because it has its own antenna parts (v2.4).
const KNOWN_HEAD_KEYS: ReadonlySet<string> = new Set(['Syngnathidae', 'Octopodidae', 'Cephalopoda', 'Mammalia', 'Aves', 'Insecta']);

// (family, klass, phylum): the first value that is a known head key. GBIF maps a seahorse to
// class Actinopterygii / family Syngnathidae, so a klass-first rule would hide the family and fall back to the
// generic head on the live path. With no known key: klass -> family -> phylum -> generic. Never blank.
function headFamilyOf(sp: SpeciesValues | EmergencySpeciesValues): string {
  for (const v of [sp.family, sp.klass, sp.phylum]) {
    if (present(v) && KNOWN_HEAD_KEYS.has(v.trim())) return v.trim();
  }
  if (present(sp.klass)) return sp.klass.trim();
  if (present(sp.family)) return sp.family.trim();
  if (present(sp.phylum)) return sp.phylum.trim();
  return 'Generic';
}

function speciesPart(sp: SpeciesValues | EmergencySpeciesValues, cityLabel: string): {
  headFamily: string;
  genus: string | null;
  displayName: string;
  palette: Palette;
} {
  const rng = stream(deriveSpeciesSeed(sp), 'species');
  const baseHue = Math.floor(rng() * 360);
  return {
    headFamily: headFamilyOf(sp),
    genus: present(sp.genus) ? sp.genus.trim() : null,
    displayName: `${present(sp.genus) ? sp.genus : sp.canonicalName} ${cityLabel}`,
    palette: makePalette(baseHue, 45, 58, rng),
  };
}

export function generateCreature(slices: FeedSlices, city: CityPreset): CreatureModel {
  const weather = weatherPart(slices.weather.values);
  const seismic = seismicPart(slices.seismic.values);
  const species = speciesPart(slices.species.values, city.label);
  return {
    bodyPlan: weather.bodyPlan,
    bulk: weather.bulk,
    posture: weather.posture,
    postureTiltDeg: weather.postureTiltDeg,
    mood: weather.mood,
    limbs: weather.limbs,
    pattern: weather.pattern,
    aura: seismic.aura,
    headFamily: species.headFamily,
    genus: species.genus,
    displayName: species.displayName,
    palettes: { body: weather.palette, head: species.palette, aura: seismic.palette },
    specimenId: deriveIntegratedSeed(slices),
  };
}
