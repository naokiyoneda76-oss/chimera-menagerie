import type { HealthState } from '../types.ts';

// "Save specimen PNG" (L64, design v2.26). No 'three' import. The WebGL path
// redraws once and calls toBlob in the same synchronous tick, so the drawing
// buffer is still populated without preserveDrawingBuffer. The SVG fallback
// serializes the inline SVG and rasterizes it through an <img> and a 2D canvas.

export function specimenFileName(cityId: string, health: HealthState): string {
  return `chimera-${cityId}-${health === 'fresh' ? 'fresh' : 'wilted'}.png`;
}

export interface PngCanvas {
  toBlob(callback: (blob: Blob | null) => void, type?: string): void;
}

export interface CanvasSource {
  redraw(): void;
  canvas: PngCanvas;
}

export type Download = (blob: Blob, fileName: string) => void;

// Redraw first, then capture synchronously: toBlob snapshots the bitmap when called.
export async function saveCanvasPng(source: CanvasSource, fileName: string, download: Download): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => {
    source.redraw();
    source.canvas.toBlob(resolve, 'image/png');
  });
  if (blob === null) throw new Error('The canvas could not be encoded as PNG.');
  download(blob, fileName);
}

export interface SvgRasterDeps {
  loadImage(src: string): Promise<{ width: number; height: number; image: unknown }>;
  createCanvas(width: number, height: number): {
    drawImage(image: unknown): void;
    toBlob(callback: (blob: Blob | null) => void, type?: string): void;
  };
  download: Download;
}

export async function saveSvgPng(
  svgMarkup: string,
  width: number,
  height: number,
  fileName: string,
  deps: SvgRasterDeps,
): Promise<void> {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const loaded = await deps.loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`);
  const surface = deps.createCanvas(w, h);
  surface.drawImage(loaded.image);
  const blob = await new Promise<Blob | null>((resolve) => surface.toBlob(resolve, 'image/png'));
  if (blob === null) throw new Error('The SVG could not be encoded as PNG.');
  deps.download(blob, fileName);
}

export interface SaveContext {
  fileName: string;
  source: CanvasSource | null; // current 3D mount, or null when the SVG fallback is shown
  svg: { markup: string; width: number; height: number } | null;
  download: Download;
  svgDeps: SvgRasterDeps;
}

export async function saveSpecimenPng(ctx: SaveContext): Promise<void> {
  if (ctx.source !== null) return saveCanvasPng(ctx.source, ctx.fileName, ctx.download);
  if (ctx.svg !== null) return saveSvgPng(ctx.svg.markup, ctx.svg.width, ctx.svg.height, ctx.fileName, ctx.svgDeps);
  throw new Error('There is no specimen to save yet.');
}

// Browser wiring (not unit tested; needs a real DOM).
export function browserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const browserSvgDeps: SvgRasterDeps = {
  loadImage: (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.width, height: img.height, image: img });
      img.onerror = () => reject(new Error('The SVG image failed to load.'));
      img.src = src;
    }),
  createCanvas: (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('2D canvas is not available.');
    return {
      drawImage: (image) => ctx.drawImage(image as CanvasImageSource, 0, 0, width, height),
      toBlob: (cb, type) => canvas.toBlob(cb, type),
    };
  },
  download: browserDownload,
};

// Reads the displayed inline SVG from the stage: markup with explicit pixel size
// (the displayed size, no extra scaling) and the displayed width/height.
export function readStageSvg(stage: HTMLElement): { markup: string; width: number; height: number } | null {
  const svg = stage.querySelector('svg');
  if (svg === null) return null;
  const rect = svg.getBoundingClientRect();
  const width = rect.width > 0 ? rect.width : 400;
  const height = rect.height > 0 ? rect.height : 400;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('width', String(Math.round(width)));
  clone.setAttribute('height', String(Math.round(height)));
  return { markup: new XMLSerializer().serializeToString(clone), width, height };
}
