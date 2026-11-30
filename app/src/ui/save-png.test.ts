import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../data/cities.ts';
import {
  saveCanvasPng,
  saveSpecimenPng,
  saveSvgPng,
  specimenFileName,
  type SvgRasterDeps,
} from './save-png.ts';

const BLOB = { size: 3 } as unknown as Blob;

test('specimenFileName: every city, fresh only when health is fresh', () => {
  assert.equal(specimenFileName('fukuoka', 'stale'), 'chimera-fukuoka-wilted.png');
  assert.equal(specimenFileName('fukuoka', 'fresh'), 'chimera-fukuoka-fresh.png');
  assert.equal(specimenFileName('tokyo', 'emergency'), 'chimera-tokyo-wilted.png');
  for (const c of CITIES) {
    assert.equal(specimenFileName(c.id, 'fresh'), `chimera-${c.id}-fresh.png`);
    assert.equal(specimenFileName(c.id, 'stale'), `chimera-${c.id}-wilted.png`);
    assert.equal(specimenFileName(c.id, 'emergency'), `chimera-${c.id}-wilted.png`);
  }
});

test('saveCanvasPng redraws first, captures in the same tick, then downloads', async () => {
  const log: string[] = [];
  let tickOpen = true;
  const source = {
    redraw: () => log.push('redraw'),
    canvas: {
      toBlob: (cb: (b: Blob | null) => void, type?: string) => {
        log.push(`toBlob:${type}:${tickOpen ? 'same-tick' : 'later'}`);
        cb(BLOB);
      },
    },
  };
  const p = saveCanvasPng(source, 'chimera-fukuoka-wilted.png', (b, n) => log.push(`download:${n}:${b === BLOB}`));
  tickOpen = false; // anything after the synchronous part of the call counts as a later tick
  await p;
  assert.deepEqual(log, ['redraw', 'toBlob:image/png:same-tick', 'download:chimera-fukuoka-wilted.png:true']);
});

test('saveCanvasPng rejects and does not download when encoding fails', async () => {
  let downloaded = false;
  const source = { redraw: () => {}, canvas: { toBlob: (cb: (b: Blob | null) => void) => cb(null) } };
  await assert.rejects(saveCanvasPng(source, 'x.png', () => { downloaded = true; }));
  assert.equal(downloaded, false);
});

function svgDeps(log: string[]): SvgRasterDeps {
  return {
    loadImage: async (src) => { log.push(`load:${src.startsWith('data:image/svg+xml')}`); return { width: 400, height: 400, image: 'IMG' }; },
    createCanvas: (w, h) => {
      log.push(`canvas:${w}x${h}`);
      return { drawImage: (i) => log.push(`draw:${String(i)}`), toBlob: (cb) => { log.push('toBlob'); cb(BLOB); } };
    },
    download: (_b, n) => log.push(`download:${n}`),
  };
}

test('saveSvgPng rasterizes at the displayed size with no scaling', async () => {
  const log: string[] = [];
  await saveSvgPng('<svg/>', 412.4, 300.6, 'chimera-tokyo-fresh.png', svgDeps(log));
  assert.deepEqual(log, ['load:true', 'canvas:412x301', 'draw:IMG', 'toBlob', 'download:chimera-tokyo-fresh.png']);
});

test('saveSpecimenPng prefers the 3D canvas and falls back to SVG', async () => {
  const log: string[] = [];
  const source = { redraw: () => log.push('redraw'), canvas: { toBlob: (cb: (b: Blob | null) => void) => { log.push('toBlob'); cb(BLOB); } } };
  const base = { fileName: 'a.png', download: (_b: Blob, n: string) => log.push(`dl:${n}`), svgDeps: svgDeps(log) };
  await saveSpecimenPng({ ...base, source, svg: { markup: '<svg/>', width: 400, height: 400 } });
  assert.deepEqual(log, ['redraw', 'toBlob', 'dl:a.png']);
  log.length = 0;
  await saveSpecimenPng({ ...base, source: null, svg: { markup: '<svg/>', width: 400, height: 400 } });
  assert.equal(log[0], 'load:true');
  await assert.rejects(saveSpecimenPng({ ...base, source: null, svg: null }));
});
