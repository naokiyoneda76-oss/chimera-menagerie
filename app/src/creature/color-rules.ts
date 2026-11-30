// Colour system v2 (L69, design v2.30). Numbers only, no imports, so generate.ts and render/scene3d.ts share one source.
// The body colour comes from the weather; the head and the appendages are derived from it (the body is the parent colour).

export type Hsl = readonly [h: number, s: number, l: number]; // degrees, percent, percent

// Fresh body base colour per body plan (HSL).
export const BODY_BASE_HSL = {
  smooth: [36, 72, 64], // clear: honey gold
  puffy: [265, 48, 69], // cloud: lavender
  blurred: [170, 48, 67], // fog: mint
  droplet: [198, 58, 61], // rain: aqua blue
  crystalline: [195, 48, 73], // snow: ice blue
  jagged: [232, 50, 57], // thunderstorm: blue violet
} as const satisfies Record<string, Hsl>;

// Heat: from HEAT_START_C the body colour moves toward coral. The pull is linear from 0 at HEAT_START_C to HEAT_PULL_MAX at
// HEAT_FULL_C and above (hue by the shortest way, saturation and lightness linearly).
export const CORAL_HSL: Hsl = [12, 68, 65];
export const HEAT_START_C = 30;
export const HEAT_FULL_C = 40;
export const HEAT_PULL_MAX = 0.5; // adopted: at 40 C and above the colour is halfway to coral

// Head (relative to the body colour). The species seed is used only for the hue micro difference.
export const HEAD_HUE_LEAN_DEG = 10; // fixed hue lean of the head (limit +-20)
export const HEAD_HUE_SEED_DEG = 5; // seed micro difference, +-5 at most
export const HEAD_LIGHTNESS_DELTA = 5; // allowed +3 to +7
export const HEAD_SATURATION_DELTA = -2; // allowed -8 to +5

// Appendages (ears, wings, arms, tail, legs): hue difference 20 to 35 degrees, lightness -8 to +8.
export const APPENDAGE_HUE_DEG = 28;
export const APPENDAGE_LIGHTNESS_DELTA = 4; // used with the sign of the part: secondary -4, accent +4

// Light parts (chest, facial disc, inner ear): lightness +12 to +20, saturation -10 to -20 (points, relative to the head primary).
export const LIGHT_PART_LIGHTNESS_DELTA = 16;
export const LIGHT_PART_SATURATION_DELTA = -15;

// Corvus keeps its species colours: dark blue-grey head and wings (hue about 218, saturation about 20%, lightness 30 to 40%).
export const RAVEN_HSL = { primary: [218, 20, 36], secondary: [218, 20, 32], accent: [218, 20, 38] } as const satisfies Record<string, Hsl>;
