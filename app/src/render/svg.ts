import type { CreatureModel, HealthState } from '../types.ts';
import { escapeHtml } from './escape.ts';
import { STAGE_BACKGROUND } from './stage.ts';

// One rendering language: every shape uses the same ink stroke, round joins and
// the same dashed stitch seam. Fresh and wilted differ only by saturation,
// posture/droop and aura, never by drawing style.

type Palette = CreatureModel['palettes']['body'];

const INK = '#1b2a22';
const STALE_CUE_COLOR = '#2b4338'; // L68: dark text on the light stage gradient (contrast checked in design.md v2.29)
const WILT_DESATURATION = 0.6;
const WILT_BODY_SCALE = 0.9;
const STROKE = `stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;
const SEAM = `fill="none" stroke="${INK}" stroke-width="2" stroke-dasharray="6 4" stroke-linecap="round"`;

const n = (x: number): string => String(Math.round(x * 100) / 100);

// Blend a #rrggbb colour with its luma grayscale by `factor` (0 = unchanged, 1 = gray).
function desaturate(hex: string, factor: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const gray = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = (c: number): string => Math.round(c + (gray - c) * factor).toString(16).padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

function tone(p: Palette, wilted: boolean): Palette {
  if (!wilted) return p;
  return {
    primary: desaturate(p.primary, WILT_DESATURATION),
    secondary: desaturate(p.secondary, WILT_DESATURATION),
    accent: desaturate(p.accent, WILT_DESATURATION),
  };
}

// --- Body silhouettes (local coordinates, centred on 0,0, radius about 70) ---

function bodyShape(plan: CreatureModel['bodyPlan'], p: Palette): string {
  const fill = `fill="${p.primary}" ${STROKE}`;
  switch (plan) {
    case 'smooth':
      return `<ellipse cx="0" cy="0" rx="70" ry="64" ${fill}/>`;
    case 'puffy':
      return (
        `<g ${fill}><circle cx="-38" cy="8" r="34"/><circle cx="0" cy="-14" r="40"/><circle cx="38" cy="8" r="34"/>` +
        `<circle cx="0" cy="26" r="34"/></g>`
      );
    case 'blurred':
      return (
        `<ellipse cx="0" cy="0" rx="76" ry="68" fill="${p.secondary}" fill-opacity="0.35" ${STROKE} stroke-dasharray="2 6"/>` +
        `<ellipse cx="0" cy="0" rx="62" ry="56" fill="${p.primary}" fill-opacity="0.6" ${STROKE} stroke-dasharray="4 5"/>` +
        `<ellipse cx="0" cy="0" rx="46" ry="42" fill="${p.primary}" ${STROKE}/>`
      );
    case 'droplet':
      return `<path d="M0 -78 C 30 -34 70 -8 70 26 C 70 56 38 70 0 70 C -38 70 -70 56 -70 26 C -70 -8 -30 -34 0 -78 Z" ${fill}/>`;
    case 'crystalline':
      return `<path d="M-30 -66 L30 -66 L70 -10 L40 62 L-40 62 L-70 -10 Z" ${fill}/><path d="M-30 -66 L0 -10 L30 -66 M-70 -10 L0 -10 L70 -10 M0 -10 L-40 62 M0 -10 L40 62" fill="none" ${STROKE} stroke-width="2"/>`;
    case 'jagged':
      return `<path d="M0 -80 L16 -50 L48 -64 L44 -30 L78 -14 L52 6 L72 40 L38 40 L34 72 L8 52 L-14 76 L-26 46 L-60 58 L-52 24 L-80 8 L-50 -12 L-62 -46 L-28 -38 Z" ${fill}/>`;
  }
}

// --- Limbs ---

function legs(count: number, long: boolean, wilted: boolean, p: Palette): string {
  const c = Math.max(2, count);
  const len = long ? 62 : 24;
  const parts: string[] = [];
  for (let i = 0; i < c; i++) {
    const x = c === 1 ? 0 : -48 + (96 * i) / (c - 1);
    const out = x < 0 ? -1 : 1;
    const hipY = 52;
    // Natural: straight down. Wilted: knee bent outward, foot dragging low.
    const kneeX = wilted ? x + out * 14 : x;
    const kneeY = hipY + len / 2;
    const footX = wilted ? x + out * 26 : x;
    const footY = wilted ? hipY + len * 0.8 : hipY + len;
    parts.push(
      `<path d="M${n(x)} ${hipY} L${n(kneeX)} ${n(kneeY)} L${n(footX)} ${n(footY)}" fill="none" stroke="${p.secondary}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/>` +
        `<circle cx="${n(kneeX)}" cy="${n(kneeY)}" r="4" ${SEAM}/>`,
    );
  }
  return parts.join('');
}

function sails(kind: 'sails' | 'wings', sailCount: number, count: number, wilted: boolean, p: Palette): string {
  const c = Math.max(2, sailCount > 0 ? sailCount : count);
  const parts: string[] = [];
  for (let i = 0; i < c; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const row = Math.floor(i / 2);
    const y = -30 + row * 26;
    const baseX = side * 62;
    const reach = kind === 'wings' ? 56 : 44;
    // Wilted: tip angled down, with a bent joint.
    const tipX = baseX + side * (wilted ? reach * 0.7 : reach);
    const tipY = wilted ? y + 52 : y - 34;
    const jointX = baseX + side * (wilted ? 34 : 30);
    const jointY = wilted ? y + 14 : y - 12;
    parts.push(
      `<path d="M${baseX} ${y} L${n(jointX)} ${n(jointY)} L${n(tipX)} ${n(tipY)} L${baseX} ${y + 22} Z" fill="${p.accent}" ${STROKE}/>` +
        `<path d="M${baseX} ${y} L${n(jointX)} ${n(jointY)}" ${SEAM}/>`,
    );
  }
  return parts.join('');
}

function limbs(model: CreatureModel, wilted: boolean, p: Palette): string {
  const l = model.limbs;
  if (l.type === 'sails' || l.type === 'wings') return sails(l.type, l.sailCount, l.count, wilted, p);
  return legs(l.count, l.type === 'long', wilted, p);
}

// --- Pattern (clipped to the body silhouette) ---

function pattern(kind: CreatureModel['pattern'], p: Palette): string {
  if (kind === 'plain') return '';
  if (kind === 'speckles') {
    const dots: string[] = [];
    for (let i = 0; i < 14; i++) {
      const x = ((i * 37) % 120) - 60;
      const y = ((i * 53) % 110) - 55;
      dots.push(`<circle cx="${x}" cy="${y}" r="${3 + (i % 3)}" fill="${p.accent}"/>`);
    }
    return `<g clip-path="url(#body-clip)">${dots.join('')}</g>`;
  }
  const bars: string[] = [];
  for (let i = -4; i <= 4; i++) {
    bars.push(`<path d="M${i * 16 - 8} -80 L${i * 16 + 8} 80" stroke="${p.accent}" stroke-width="7" stroke-linecap="round"/>`);
  }
  return `<g clip-path="url(#body-clip)">${bars.join('')}</g>`;
}

// Silhouette-only clip so the pattern never leaks outside the body.
function clip(plan: CreatureModel['bodyPlan'], p: Palette): string {
  return `<clipPath id="body-clip">${bodyShape(plan, p).replace(/ fill="[^"]*"/g, '').replace(/ stroke[-a-z]*="[^"]*"/g, '')}</clipPath>`;
}

const BREATHE_SECONDS: Record<CreatureModel['mood'], number> = { bright: 3, calm: 5, gloomy: 7, electric: 2 };

// Body fragment: depends ONLY on weather-derived model fields, the body palette and health.
function renderBody(model: CreatureModel, wilted: boolean): string {
  const p = tone(model.palettes.body, wilted);
  // Natural posture first (hunched = compact, upright = tall), then wilt on top.
  const postureY = { upright: 1.08, neutral: 1, hunched: 0.86 }[model.posture];
  const postureX = { upright: 1, neutral: 1, hunched: 1.06 }[model.posture];
  const s = model.bulk * (wilted ? WILT_BODY_SCALE : 1);
  const droopY = wilted ? 8 : 0;
  const transform =
    `translate(200 ${n(255 + droopY)}) rotate(${n(model.postureTiltDeg)}) scale(${n(s * postureX)} ${n(s * postureY)})`;
  const inner = limbs(model, wilted, p) + bodyShape(model.bodyPlan, p) + pattern(model.pattern, p);
  // The neck seam where the body meets the head is part of the weather-driven body.
  const bodyGroup = wilted
    ? `<g data-part="body">${inner}</g>`
    : `<g data-part="body" class="breathe" style="animation-duration:${BREATHE_SECONDS[model.mood]}s">${inner}</g>`;
  return `<g data-fragment="body" transform="${transform}"><defs>${clip(model.bodyPlan, p)}</defs>${bodyGroup}</g>`;
}

// --- Head silhouettes keyed by taxonomic family ---

function appendage(kind: 'ear' | 'antenna' | 'fin', side: number, x: number, y: number, wilted: boolean, p: Palette): string {
  const len = kind === 'antenna' ? 34 : 26;
  // Natural: tip points up and out. Wilted: tip angled down.
  const tipX = x + side * (wilted ? len * 0.9 : len * 0.5);
  const tipY = wilted ? y + len * 0.7 : y - len;
  const tag = kind === 'antenna'
    ? `<path d="M${x} ${y} L${n(tipX)} ${n(tipY)}" fill="none" ${STROKE}/>`
    : `<path d="M${x - side * 10} ${y + 4} L${n(tipX)} ${n(tipY)} L${x + side * 12} ${y + 8} Z" fill="${p.secondary}" ${STROKE}/>`;
  return tag;
}

function headShape(family: string, wilted: boolean, p: Palette): string {
  const base = `fill="${p.primary}" ${STROKE}`;
  const eyes = (y: number): string =>
    `<circle cx="-14" cy="${y}" r="4" fill="${INK}"/><circle cx="14" cy="${y}" r="4" fill="${INK}"/>`;
  switch (family) {
    case 'Mammalia':
      return appendage('ear', -1, -26, -34, wilted, p) + appendage('ear', 1, 26, -34, wilted, p) +
        `<ellipse cx="0" cy="0" rx="38" ry="34" ${base}/>${eyes(-6)}<ellipse cx="0" cy="12" rx="10" ry="7" fill="${p.accent}" ${STROKE}/>`;
    case 'Aves':
      return `<circle cx="0" cy="0" r="34" ${base}/>${eyes(-8)}<path d="M-8 4 L0 ${wilted ? 28 : 22} L8 4 Z" fill="${p.accent}" ${STROKE}/>` +
        appendage('fin', 1, 6, -34, wilted, p);
    case 'Reptilia':
      return `<path d="M-34 -16 Q0 -34 34 -16 L58 4 L34 24 Q0 30 -34 20 Z" ${base}/>${eyes(-10)}` +
        appendage('fin', -1, -20, -28, wilted, p);
    case 'Amphibia':
      return `<ellipse cx="0" cy="6" rx="48" ry="26" ${base}/><circle cx="-24" cy="-14" r="10" ${base}/><circle cx="24" cy="-14" r="10" ${base}/>` +
        `<circle cx="-24" cy="-14" r="4" fill="${INK}"/><circle cx="24" cy="-14" r="4" fill="${INK}"/>`;
    case 'Actinopterygii':
      return `<path d="M-44 0 Q-10 -36 30 -14 L50 0 L30 14 Q-10 36 -44 0 Z" ${base}/><circle cx="-14" cy="-6" r="4" fill="${INK}"/>` +
        appendage('fin', 1, 0, -22, wilted, p);
    case 'Cephalopoda':
      return `<path d="M-36 10 Q-36 -40 0 -40 Q36 -40 36 10 Z" ${base}/>${eyes(-8)}` +
        [-24, -8, 8, 24].map((x) => `<path d="M${x} 10 Q${x + 6} ${wilted ? 24 : 20} ${x - 4} ${wilted ? 40 : 30}" fill="none" ${STROKE}/>`).join('');
    case 'Insecta':
      return appendage('antenna', -1, -10, -22, wilted, p) + appendage('antenna', 1, 10, -22, wilted, p) +
        `<circle cx="0" cy="0" r="26" ${base}/>${eyes(-4)}`;
    case 'Arachnida':
      return `<ellipse cx="0" cy="0" rx="34" ry="26" ${base}/>${eyes(-6)}<path d="M-8 12 L-4 26 M8 12 L4 26" fill="none" ${STROKE}/>`;
    default:
      return `<ellipse cx="0" cy="0" rx="36" ry="32" ${base}/>${eyes(-6)}` + appendage('fin', 1, 20, -30, wilted, p);
  }
}

// Head fragment: depends ONLY on headFamily, the head palette and health.
function renderHead(model: CreatureModel, wilted: boolean): string {
  const p = tone(model.palettes.head, wilted);
  // Fixed anchor; the dashed neck seam shows where the head is stitched to the body.
  return (
    `<g data-fragment="head" data-family="${escapeHtml(model.headFamily)}" transform="translate(200 ${wilted ? 128 : 120})">` +
    `<path d="M-30 40 Q0 52 30 40" ${SEAM}/>${headShape(model.headFamily, wilted, p)}</g>`
  );
}

// Aura fragment: depends ONLY on model.aura and the aura palette. Empty when absent or wilted.
function renderAura(model: CreatureModel, drawn: boolean): string {
  const a = model.aura;
  if (!drawn || a === null) return '';
  const p = model.palettes.aura;
  const r = 100 + a.size * 90;
  const halo = a.hasHalo
    ? `<circle cx="200" cy="215" r="${n(r + 18)}" fill="none" stroke="${p.accent}" stroke-width="4" stroke-dasharray="3 7"/>`
    : '';
  return (
    `<g data-fragment="aura">` +
    `<circle cx="200" cy="215" r="${n(r)}" fill="${p.primary}" fill-opacity="${n(0.15 + 0.3 * a.colorHeat)}" stroke="${p.secondary}" stroke-width="2" stroke-dasharray="6 4"/>` +
    `<circle cx="200" cy="215" r="${n(r * 0.7)}" fill="${p.accent}" fill-opacity="${n(0.1 + 0.2 * a.colorHeat)}"/>${halo}</g>`
  );
}

export interface SvgFragments {
  body: string;
  head: string;
  aura: string;
}

export function renderFragments(model: CreatureModel, health: HealthState): SvgFragments {
  const wilted = health !== 'fresh';
  return {
    body: renderBody(model, wilted),
    head: renderHead(model, wilted),
    aura: renderAura(model, !wilted),
  };
}

// Tremor only runs when fresh and the model has an aura with a non-zero amplitude.
export function tremorAmplitude(model: CreatureModel, health: HealthState): number {
  return health === 'fresh' && model.aura !== null ? model.aura.tremorAmplitude : 0;
}

function styles(amplitude: number): string {
  const a = n(amplitude);
  const tremor = amplitude > 0
    ? `@keyframes tremor{0%,100%{transform:translate(0,0)}25%{transform:translate(${a}px,${n(-amplitude / 2)}px)}75%{transform:translate(${n(-amplitude)}px,${n(amplitude / 2)}px)}}` +
      `.tremor{animation:tremor 0.12s linear infinite}`
    : '';
  return (
    tremor +
    `@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}` +
    `.breathe{transform-box:fill-box;transform-origin:50% 100%;animation-name:breathe;animation-timing-function:ease-in-out;animation-iteration-count:infinite}` +
    `@media (prefers-reduced-motion: reduce){.tremor,.breathe{animation:none}}`
  );
}

export function renderSvg(model: CreatureModel, health: HealthState): string {
  const wilted = health !== 'fresh';
  const f = renderFragments(model, health);
  const amplitude = tremorAmplitude(model, health);
  const tremorClass = amplitude > 0 ? ' class="tremor"' : '';
  const cue = wilted
    ? `<text x="200" y="388" text-anchor="middle" font-family="serif" font-size="14" fill="${STALE_CUE_COLOR}">data is stale</text>`
    : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" role="img" data-health="${health}" aria-label="${escapeHtml(model.displayName)}">` +
    `<title>${escapeHtml(model.displayName)}</title>` +
    // L68: the same vertical stage gradient as the three.js scene, drawn as the first element so PNG capture includes it.
    `<defs><linearGradient id="stage-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${STAGE_BACKGROUND.top}"/><stop offset="1" stop-color="${STAGE_BACKGROUND.bottom}"/></linearGradient></defs>` +
    `<rect data-fragment="stage" x="0" y="0" width="400" height="400" fill="url(#stage-bg)"/>` +
    `<style>${styles(amplitude)}</style>` +
    `<g${tremorClass}>${f.aura}${f.body}${f.head}</g>${cue}</svg>`
  );
}
