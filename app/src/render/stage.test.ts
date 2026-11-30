import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateCreature } from '../creature/generate.ts';
import { CITIES } from '../data/cities.ts';
import type { CityPreset, FeedSlices } from '../types.ts';
import { renderSvg } from './svg.ts';
import { STAGE_BACKGROUND, STAGE_CONTACT_SHADOW, STAGE_GROUND_COLOR } from './stage.ts';

// L68 (design v2.29): light stage shared by the three.js scene, the SVG fallback and the page CSS.
const T = '2025-01-01T00:00:00Z';
const slices: FeedSlices = {
  weather: { values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Hippocampus kuda Bleeker, 1852', canonicalName: 'Hippocampus kuda', usageKey: 1, matchType: 'EXACT', klass: 'Actinopterygii', family: 'Syngnathidae', phylum: 'Chordata', genus: 'Hippocampus', resolvedAtUtc: T },
    source: 'live',
    referenceTimeUtc: T,
  },
};
const model = () => generateCreature(slices, CITIES.find((c) => c.id === 'tokyo') as CityPreset);
const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('L68 stage constants: gradient #E1F0E8 to #A6CBBF, ground #98BDB0, contact shadow #426A60 at 18 to 28% opacity', () => {
  assert.deepEqual(STAGE_BACKGROUND, { top: '#E1F0E8', bottom: '#A6CBBF' });
  assert.equal(STAGE_GROUND_COLOR, '#98BDB0');
  assert.equal(STAGE_CONTACT_SHADOW.color, '#426A60');
  assert.ok(STAGE_CONTACT_SHADOW.opacity >= 0.18 && STAGE_CONTACT_SHADOW.opacity <= 0.28);
});

test('L68 three.js scene uses the shared stage constants; the dark green is gone from the renderer and the page', () => {
  const src = read('./three-renderer.ts');
  assert.ok(src.includes('STAGE_BACKGROUND.top') && src.includes('STAGE_BACKGROUND.bottom'), 'gradient background');
  assert.ok(src.includes('STAGE_GROUND_COLOR') && src.includes('STAGE_CONTACT_SHADOW.color') && src.includes('STAGE_CONTACT_SHADOW.opacity'));
  for (const old of ['#14261b', '#1a3020']) assert.ok(!src.toLowerCase().includes(old), `${old} removed`);
  const css = read('../style.css').toLowerCase();
  for (const old of ['#1d3a2d', '#0f2119']) assert.ok(!css.includes(old), `${old} removed from the stage`);
  assert.ok(css.includes('--stage-top: #e1f0e8') && css.includes('--stage-bottom: #a6cbbf'), 'the page uses the scene colours');
});

test('L68 SVG fallback draws the same vertical gradient first, for every health, and the stale cue is dark text', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as const) {
    const svg = renderSvg(model(), h);
    assert.ok(svg.includes('stop-color="#E1F0E8"') && svg.includes('stop-color="#A6CBBF"'), h);
    assert.ok(svg.includes('x1="0" y1="0" x2="0" y2="1"'), 'vertical');
    assert.ok(svg.indexOf('data-fragment="stage"') < svg.indexOf('data-fragment="body"'), 'background is drawn before the creature');
    if (h !== 'fresh') assert.ok(svg.includes('fill="#2b4338">data is stale'));
  }
});

// ---- page text contrast (WCAG 2.x) on the new light background ----
const lin = (c: number): number => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const lumi = (h: string): number => {
  const [r, g, b] = rgb(h);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: string, b: string): number => {
  const [hi, lo] = [lumi(a), lumi(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const over = (fg: string, bg: string, alpha: number): string =>
  '#' + rgb(fg).map((v, i) => Math.round(v * alpha + rgb(bg)[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('');

test('L68 page contrast: every text colour on the stage gradient and on its own background is at least 4.5:1', () => {
  const css = read('../style.css');
  const v = (name: string): string => {
    const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
    assert.ok(m, `--${name} defined`);
    return m[1]!;
  };
  const [top, bottom] = [v('stage-top'), v('stage-bottom')];
  const [text, muted] = [v('text'), v('text-muted')];
  const pairs: [string, string, string][] = [
    ['text on the gradient top', text, top], ['text on the gradient bottom', text, bottom],
    ['muted on the gradient top', muted, top], ['muted on the gradient bottom', muted, bottom],
    ['feed-copy text (white 35% over the gradient)', text, over('#ffffff', bottom, 0.35)],
    ['feed-copy muted', muted, over('#ffffff', bottom, 0.35)],
    ['error note text (warn 25% over the gradient)', text, over(v('warn'), bottom, 0.25)],
    ['fresh badge', '#ffffff', v('ok')], ['stale badge', '#ffffff', v('warn')],
    ['button', v('parchment'), v('moss')], ['button hover', v('parchment'), '#3b6f56'],
    ['select and input', v('parchment'), v('ink-2')],
    ['specimen label', v('parchment-text'), v('parchment')],
    ['label id (opacity 0.75)', over(v('parchment-text'), v('parchment'), 0.75), v('parchment')],
    ['SVG stale cue on the gradient bottom', '#2b4338', bottom],
  ];
  for (const [name, fg, bg] of pairs) assert.ok(ratio(fg, bg) >= 4.5, `${name}: ${ratio(fg, bg).toFixed(2)}:1`);
  // the old light-on-dark text colours are not used on the light page
  assert.ok(!/\.(tagline|data-age|sources|footer|loading|copy-cases)[^}]*var\(--parchment\)/s.test(css));
  assert.ok(css.includes('hover:not(:disabled)') && css.includes('#3b6f56'), 'hover colour used in the pair list is the real one');
});
