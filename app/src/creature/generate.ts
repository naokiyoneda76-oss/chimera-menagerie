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
import {
  APPENDAGE_HUE_DEG,
  APPENDAGE_LIGHTNESS_DELTA,
  BODY_BASE_HSL,
  CORAL_HSL,
  HEAD_HUE_LEAN_DEG,
  HEAD_HUE_SEED_DEG,
  HEAD_LIGHTNESS_DELTA,
  HEAD_SATURATION_DELTA,
  HEAT_FULL_C,
  HEAT_PULL_MAX,
  HEAT_START_C,
  LIGHT_PART_LIGHTNESS_DELTA,
  LIGHT_PART_SATURATION_DELTA,
  RAVEN_HSL,
  type Hsl,
} from './color-rules.ts';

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

// --- Weather seed: body plan, bulk, posture, mood, limbs, pattern, body palette (fixed base per plan, heat pull) ---

const BODY_PLAN: Record<BodyPlanClass, CreatureModel['bodyPlan']> = {
  clear: 'smooth',
  cloud: 'puffy',
  fog: 'blurred',
  rain: 'droplet',
  snow: 'crystalline',
  thunderstorm: 'jagged',
};

type WeatherPart = Pick<CreatureModel, 'bodyPlan' | 'bulk' | 'posture' | 'postureTiltDeg' | 'mood' | 'limbs' | 'pattern'> & {
  palette: Palette;
  bodyHsl: Hsl; // the body colour after the heat pull; the parent of the head colours
};

// Share (0 to HEAT_PULL_MAX) by which the body colour is pulled toward coral. Integer temperature, so it is deterministic.
export function heatPull(temperatureC: number): number {
  return HEAT_PULL_MAX * clamp((temperatureC - HEAT_START_C) / (HEAT_FULL_C - HEAT_START_C), 0, 1);
}

function towardCoral(base: Hsl, k: number): Hsl {
  const dh = ((CORAL_HSL[0] - base[0] + 540) % 360) - 180; // shortest signed hue distance
  return [(base[0] + dh * k + 360) % 360, base[1] + (CORAL_HSL[1] - base[1]) * k, base[2] + (CORAL_HSL[2] - base[2]) * k];
}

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

  // L69: the body colour is the fixed base of its body plan, pulled toward coral when hot. Mood no longer shifts saturation or lightness.
  const bodyHsl = towardCoral(BODY_BASE_HSL[bodyPlan], heatPull(q.temperatureC));
  const [bh, bs, bl] = bodyHsl;
  const palette: Palette = {
    primary: hsl(bh, bs, bl),
    secondary: hsl(bh + APPENDAGE_HUE_DEG, bs, bl - APPENDAGE_LIGHTNESS_DELTA), // legs
    accent: hsl(bh - APPENDAGE_HUE_DEG, bs, bl + APPENDAGE_LIGHTNESS_DELTA), // wings and sails
  };
  return { bodyPlan, bulk, posture, postureTiltDeg, mood, limbs, pattern, palette, bodyHsl };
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

// --- Species seed: head family, display name inputs; the head palette is derived from the body colour (L69) ---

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

function speciesPart(sp: SpeciesValues | EmergencySpeciesValues, cityLabel: string, bodyHsl: Hsl): {
  headFamily: string;
  genus: string | null;
  displayName: string;
  palette: Palette;
} {
  const rng = stream(deriveSpeciesSeed(sp), 'species');
  const headFamily = headFamilyOf(sp);
  const genus = present(sp.genus) ? sp.genus.trim() : null;
  return {
    headFamily,
    genus,
    displayName: `${present(sp.genus) ? sp.genus : sp.canonicalName} ${cityLabel}`,
    palette: headFamily === 'Aves' && genus === 'Corvus' ? ravenPalette() : headPalette(bodyHsl, (rng() * 2 - 1) * HEAD_HUE_SEED_DEG),
  };
}

// Head colours from the body colour. The seed only gives hueMicro (within +-HEAD_HUE_SEED_DEG); everything else is fixed.
function headPalette(body: Hsl, hueMicro: number): Palette {
  const hh = body[0] + HEAD_HUE_LEAN_DEG + hueMicro;
  const hs = body[1] + HEAD_SATURATION_DELTA;
  const hl = body[2] + HEAD_LIGHTNESS_DELTA;
  return {
    primary: hsl(hh, hs, hl),
    secondary: hsl(body[0] + APPENDAGE_HUE_DEG, body[1], body[2] - APPENDAGE_LIGHTNESS_DELTA), // ears, muzzle
    accent: hsl(hh, hs + LIGHT_PART_SATURATION_DELTA, hl + LIGHT_PART_LIGHTNESS_DELTA), // light part (generic beak)
  };
}

// Corvus keeps its dark blue-grey species colours; the weather colour shows on the body surface only.
function ravenPalette(): Palette {
  return { primary: hsl(...RAVEN_HSL.primary), secondary: hsl(...RAVEN_HSL.secondary), accent: hsl(...RAVEN_HSL.accent) };
}

export function generateCreature(slices: FeedSlices, city: CityPreset): CreatureModel {
  const weather = weatherPart(slices.weather.values);
  const seismic = seismicPart(slices.seismic.values);
  const species = speciesPart(slices.species.values, city.label, weather.bodyHsl);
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
