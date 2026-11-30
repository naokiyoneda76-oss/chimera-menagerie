// HTML/SVG text escaping for every externally sourced string (GBIF, Open-Meteo,
// USGS, snapshot files). Safe for both element content and quoted attributes.
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
