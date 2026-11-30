// Stage colours shared by the three.js scene and the SVG fallback (L68, design v2.29). No imports: pure constants.
// The old deep green stage (#14261b / #1a3020) is gone; both renderers draw the same vertical gradient.
export const STAGE_BACKGROUND = { top: '#E1F0E8', bottom: '#A6CBBF' } as const;
export const STAGE_GROUND_COLOR = '#98BDB0';
// Contact shadow under the creature: a flat dark-teal ellipse, opacity 18 to 28% (adopted 0.23, the middle of the range).
export const STAGE_CONTACT_SHADOW = { color: '#426A60', opacity: 0.23 } as const;
