import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, wiltColor, OWL_IRIS_COLOR, WILT_DROOP_DEG, WILT_LID_CLOSE, type ScenePart } from './scene3d.ts';
import {
  OWL_BEAK_84, OWL_EYE, OWL_FACE, OWL_TORSO, OWL_NEUTRAL_HEIGHT, OWL_SCALE, OWL_TESSELLATION, OWL_TUFT_TIP_TOP, OWL_YB, OwlEyeball, OwlFeathers, OwlFoot, OwlLid, OwlPlume, OwlSpine, OwlSurface,
  owlBodyRange, owlChestZ, owlEyeSpecOf, owlFaceField, OWL_CAPE_DROOP, owlCapeLayout, owlDiscRho, owlFeatherLayout, owlFeatherLayouts, owlFootSpecOf, owlLoftHeight, owlHalf, owlLidSpecOf, owlMapY, owlNeutralHalf, owlSection, owlShapeOf, owlSpineFacts, owlTorsoRx,
  owlTuftFeather, type OwlShape,
} from './owl-body.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices = (w: Partial<FeedSlices['weather']['values']> = {}): FeedSlices => ({
  weather: { values: { temperatureC: 15, humidityPct: 0, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 0, precipitationMm: 1, observedAtUtc: T, ...w }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: { values: { scientificName: 'Bubo bubo', canonicalName: 'Bubo bubo', usageKey: 1, matchType: 'EXACT', klass: 'Aves', family: 'Strigidae', phylum: 'Chordata', genus: 'Bubo', resolvedAtUtc: T }, source: 'live', referenceTimeUtc: T },
});
const owl = (w: Partial<FeedSlices['weather']['values']> = {}): CreatureModel => generateCreature(slices(w), tokyo);
const neutralOwl = (): CreatureModel => ({ ...owl(), bulk: 1, posture: 'neutral', postureTiltDeg: 0 });
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
const NEUTRAL: OwlShape = owlShapeOf({ s: 1 });

test('owl torso: the neutral profile passes through its control points, stays inside their range (no overshoot), is ONE round egg (no waist, no neck dip) about 0.86 of the height wide', () => {
  const Y = OWL_TORSO.y;
  for (let i = 0; i < Y.length; i++) {
    near(owlTorsoRx(Y[i]!), OWL_TORSO.rx[i]!, 1e-12, `rx at ${Y[i]}`);
    near(owlNeutralHalf(Y[i]!)[0], OWL_TORSO.rx[i]!, 2e-4, `table at ${Y[i]}`);
  }
  for (let i = 0; i + 1 < Y.length; i++) {
    const lo = Math.min(OWL_TORSO.rx[i]!, OWL_TORSO.rx[i + 1]!) - 1e-9;
    const hi = Math.max(OWL_TORSO.rx[i]!, OWL_TORSO.rx[i + 1]!) + 1e-9;
    for (let k = 1; k < 10; k++) {
      const v = owlTorsoRx(Y[i]! + ((Y[i + 1]! - Y[i]!) * k) / 10);
      assert.ok(v >= lo && v <= hi, `no overshoot between ${Y[i]} and ${Y[i + 1]}: ${v}`);
    }
  }
  const [lo, hi] = owlBodyRange();
  near(lo, 0.02, 1e-9);
  near(hi, 2.64, 1e-9);
  // monotone to the crown above the belly and from the base up to it: a single maximum, so no waist and no neck
  const widest = OWL_TORSO.rx.indexOf(Math.max(...OWL_TORSO.rx));
  for (let i = 1; i <= widest; i++) assert.ok(OWL_TORSO.rx[i]! >= OWL_TORSO.rx[i - 1]!, 'widening up to the belly');
  for (let i = widest + 1; i < OWL_TORSO.rx.length; i++) assert.ok(OWL_TORSO.rx[i]! <= OWL_TORSO.rx[i - 1]!, 'narrowing up to the crown');
  const wH = (2 * Math.max(...OWL_TORSO.rx)) / 2.64;
  near(wH, 0.864, 0.02, 'full body width over height (the folded wings add about 0.1 more)');
  assert.ok(OWL_TORSO.y[widest]! / 2.64 >= 0.35 && OWL_TORSO.y[widest]! / 2.64 <= 0.55, 'widest at the belly (0.35 to 0.55 of the height)');
});

test('owl matched scale: the old tuft tip reference 3.02 maps to the framing height 3.1616 (kept); neutral weather is the torso profile, scaled', () => {
  for (const k of [0, 1, 2]) {
    const t = owlTuftFeather(k);
    assert.ok(t.points[t.points.length - 1]![1] + t.radius[t.radius.length - 1]! < OWL_TUFT_TIP_TOP - 0.05, 'a tuft feather stays under the old tuft reference');
  }
  near(OWL_SCALE * OWL_TUFT_TIP_TOP, OWL_NEUTRAL_HEIGHT, 1e-12);
  const s = buildScene(neutralOwl(), 'fresh');
  assert.equal(s.framing.height, 3.1616);
  const sp = new OwlSpine(owlShapeOf({}));
  for (const i of [0, 40, 130, 256, 380, 500]) {
    const [x, z] = owlNeutralHalf(sp.uy[i]!);
    near(sp.rx[i]!, OWL_SCALE * x, 1e-12);
    near(sp.rz[i]!, OWL_SCALE * z, 1e-12);
    near(sp.wy[i]!, OWL_SCALE * sp.uy[i]!, 1e-12);
  }
});

test('owl is one continuous round surface (no neck, no head part, no decals); feathers, tail, feet, eyeballs, lids, tufts and beak are solids that overlap it', () => {
  const s = buildScene(owl(), 'fresh');
  const names = s.parts.map((p) => p.name);
  for (const gone of ['head', 'neck', 'face', 'chest-feather-0']) assert.ok(!names.includes(gone), gone);
  assert.equal(part(s.parts, 'body').kind, 'surface');
  assert.equal(s.parts.filter((p) => p.kind === 'surface').length, 1);
  assert.ok(!s.parts.some((p) => p.kind === 'decal' || p.kind === 'wing'), 'no decals and no flat wing lofts any more');
  for (const side of ['left', 'right']) {
    for (const g of ['base', 'dark', 'tan']) assert.equal(part(s.parts, `wing-${side}-${g}`).kind, 'feathers');
    for (const k of [0, 1, 2]) assert.equal(part(s.parts, `ear-tuft-${side}-${k}`).kind, 'plume');
    assert.equal(part(s.parts, `owl-eye-${side}`).kind, 'eye');
    for (const w of ['upper', 'lower']) assert.equal(part(s.parts, `owl-lid-${w}-${side}`).kind, 'lid');
    assert.equal(part(s.parts, `foot-${side}`).kind, 'foot');
  }
  for (const n of ['beak', 'tail']) assert.ok(names.includes(n), n);
});
test('owl colours are app-derived only (palettes, wilt rule, the owl iris constant); none of the #84 demo colours', () => {
  const m = owl();
  const f = buildScene(m, 'fresh').parts;
  const w = buildScene(m, 'stale').parts;
  assert.equal(part(f, 'body').color, m.palettes.body.primary);
  assert.notEqual(part(f, 'body').edgeColor, m.palettes.body.primary, 'the cream of the facial discs is derived from the head and body colours');
  assert.notEqual(part(f, 'body').edgeColor2, part(f, 'body').edgeColor, 'and the cape is a second, darker tone');
  assert.equal(part(f, 'owl-eye-left').palette![0], OWL_IRIS_COLOR);
  for (const n of ['body', 'beak', 'tail', 'foot-left', 'wing-left-dark', 'wing-left-tan', 'wing-left-base', 'ear-tuft-left-1', 'owl-lid-upper-left']) assert.equal(part(w, n).color, wiltColor(part(f, n).color), n);
  for (const k of [0, 1, 2, 4]) assert.equal(part(w, 'owl-eye-left').palette![k], wiltColor(part(f, 'owl-eye-left').palette![k]!), `eye slot ${k}`);
  assert.equal(part(w, 'body').edgeColor, wiltColor(part(f, 'body').edgeColor!), 'the face tone follows the wilt rule');
  assert.equal(part(w, 'body').edgeColor2, wiltColor(part(f, 'body').edgeColor2!), 'and so does the cape');
  const demo = ['#a4693f', '#5a3a2c', '#d29a5e', '#e2c396', '#ecd3a8', '#5b4033', '#ee7d1a', '#6d655c'];
  for (const p of [...f, ...w]) assert.ok(!demo.includes(p.color), `${p.name} ${p.color}`);
});

test('owl folded wing (feather round 2): one wing volume per side with its root sunk in the trunk; every feather rests ON the layer under it (never below it, a shallow lift); primaries point down and back; the back cape is built once', () => {
  const back = -Math.PI / 2;
  const capeAxes: number[] = [];
  for (const side of [1, -1]) {
    const L = owlFeatherLayouts(0, side);
    const vol = L.filter((e) => e.group === 2);
    assert.equal(vol.length, 1, 'one continuous volume per side');
    assert.ok(vol[0]!.spec.sink > 0 && vol[0]!.spec.lift === 0 && vol[0]!.spec.lens === 0, 'the volume grows out of the trunk (its edge is sunk), it is not a plate on top');
    assert.ok(vol[0]!.spec.top >= 1.4 && vol[0]!.spec.bottom <= 0.4 && vol[0]!.spec.axis1 < vol[0]!.spec.axis0, 'from the shoulder down and back toward the tail');
    for (const g of [0, 1, 2]) assert.deepEqual(owlFeatherLayout(g, 0, side), L.filter((e) => e.group === g).map((e) => e.spec), `group ${g}`);
    const feathers = L.filter((e) => e.group !== 2);
    assert.ok(feathers.length <= 24, `a few shallow tiers, not uniform rows (${feathers.length})`);
    for (const { spec } of feathers) {
      assert.ok(spec.under !== undefined && spec.lift > 0 && spec.lift <= 0.01, 'each feather lies on the layers under it with a shallow lift');
      // sample its outline: its own height must clear the REAL height of every layer under it by at least its lift (no crossing, no hidden part poking through)
      for (let a = 1; a < 10; a++) {
        const y = spec.top + ((spec.bottom - spec.top) * a) / 10;
        for (let b = -8; b <= 8; b++) {
          const ax = spec.axis0 + (spec.axis1 - spec.axis0) * Math.pow(a / 10, 1.15);
          const psi = ax + (b / 9) * spec.half * 0.5;
          const h = owlLoftHeight(spec, 1, y, psi);
          if (h === 0) continue;
          let under = 0;
          for (const u of spec.under!) under = Math.max(under, owlLoftHeight(u, 1, y, psi));
          assert.ok(h - under >= 0.99 * spec.lift, `feather at y ${y.toFixed(2)} psi ${psi.toFixed(2)}: ${h} over ${under}`);
        }
      }
    }
    const prim = feathers.filter((e) => e.group === 0 && !e.cape && e.spec.round === 0.7); // the primaries: the pointed dark feathers
    assert.equal(prim.length, 4);
    for (const { spec } of prim) assert.ok(spec.axis1 < spec.axis0 - 0.6 && spec.bottom < 0.6, 'long primaries sweep down and back');
    // the cape (feathers across the back): mapped to the real angle, each one exists once
    for (const { spec } of feathers.filter((e) => e.cape)) {
      const real = side > 0 ? spec.axis0 : Math.PI - spec.axis0;
      capeAxes.push(Math.round(Math.atan2(Math.sin(real), Math.cos(real)) * 1000) / 1000 + spec.top * 10);
      if (side > 0) assert.ok(Math.sin(real - back) >= -1e-9, 'the right side owns the cape at or right of the centre line');
    }
  }
  assert.equal(capeAxes.length, 13, 'two rows: 7 and 6 feathers');
  assert.equal(new Set(capeAxes).size, capeAxes.length, 'no cape feather is built by both sides');
});

test('owl feather flow (R3): the cape starts 7 to 10% of the height higher at the neck and drops toward the sides into the wing roots; the rows are staggered and overlap; the wing starts at the shoulder and runs down and back; the feathers stay on the surface while the head tilts', () => {
  const Hu = owlBodyRange()[1] - owlBodyRange()[0];
  const cape = owlCapeLayout();
  const lower = cape.filter((c) => c.group === 0).map((c) => c.spec);
  const upper = cape.filter((c) => c.group === 1).map((c) => c.spec);
  const back = -Math.PI / 2;
  const centreTop = Math.max(...upper.map((s) => s.top));
  const rise = (centreTop - 2.02) / Hu; // R2: the upper row's top was 2.02
  assert.ok(rise >= 0.07 && rise <= 0.1, `upper row ${(rise * 100).toFixed(1)}% of the height higher than R2`);
  // drop toward the sides: the tops fall monotonically with the distance from the centre line, the outermost lower feather by at least 9% of the height
  for (const row of [lower, upper]) {
    const byDist = [...row].sort((a, b) => Math.abs(a.axis0 - back) - Math.abs(b.axis0 - back));
    for (let i = 1; i < byDist.length; i++) assert.ok(byDist[i]!.top <= byDist[i - 1]!.top + 1e-12, 'the row falls toward the sides (no level band)');
  }
  const outer = lower.reduce((a, b) => (Math.abs(b.axis0 - back) > Math.abs(a.axis0 - back) ? b : a));
  assert.ok((Math.max(...lower.map((s) => s.top)) - outer.top) / Hu >= 0.09, 'the outer lower feather is well below the centre');
  near(OWL_CAPE_DROOP * 9, Math.max(...lower.map((s) => s.top)) - outer.top, 1e-9);
  // the rows are staggered (the upper row sits between the lower feathers) and overlap in height
  const lowerAx = lower.map((s) => s.axis0 - back).sort((a, b) => a - b);
  for (const u of upper) assert.ok(lowerAx.every((a) => Math.abs(a - (u.axis0 - back)) > 0.1), 'staggered by about half a feather');
  const centreLower = lower.find((s) => Math.abs(s.axis0 - back) < 1e-9)!;
  assert.ok(Math.min(...upper.filter((s) => Math.abs(s.axis0 - back) < 0.2).map((s) => s.bottom)) < centreLower.top - 0.1, 'the rows overlap by more than 0.1');
  // the outer lower feathers reach the wing root and lie over it (the cape is stacked on this side's wing layers)
  const L = owlFeatherLayouts(0, 1);
  const vol = L.find((e) => e.group === 2)!.spec;
  assert.ok(vol.top / Hu >= 0.6, `the wing starts at the shoulder (${(vol.top / Hu).toFixed(2)} of the height)`);
  assert.ok(outer.bottom < vol.top && outer.top > vol.top, 'the outermost cape feather overlaps the wing root');
  const capeR = L.filter((e) => e.cape);
  for (const c of capeR) assert.ok(c.spec.under!.includes(vol), 'every cape feather lies over the wing');
  for (const e of L.filter((x) => !x.cape && x.group !== 2)) assert.ok(e.spec.axis1 < e.spec.axis0 && e.spec.bottom < e.spec.top, 'the wing feathers point down and back');
  // the head tilt: a cape feather moves with the surface under it (its distance to the nearest surface vertex changes by less than its own lift)
  const sh = owlShapeOf({ s: 1 });
  const surf = new OwlSurface(sh, 1);
  const feathers = new OwlFeathers(sh, 1, 1, 1, 0);
  const nearest = (P: Float32Array, S: Float32Array): number[] => {
    const d: number[] = [];
    for (let v = 0; v < P.length; v += 3 * 37) {
      let m = Infinity;
      for (let w = 0; w < S.length; w += 3) m = Math.min(m, Math.hypot(P[v]! - S[w]!, P[v + 1]! - S[w + 1]!, P[v + 2]! - S[w + 2]!));
      d.push(m);
    }
    return d;
  };
  surf.update(0, 0);
  feathers.update(0, 0);
  const d0 = nearest(feathers.positions, surf.positions);
  surf.update(0, 0.24);
  feathers.update(0, 0.24);
  const d1 = nearest(feathers.positions, surf.positions);
  const moved = Math.max(...d0.map((v, i) => Math.abs(v - d1[i]!)));
  assert.ok(moved < 0.007, `the feathers follow the tilted surface (${moved})`);
});

test('owl face discs (feather round 2): 12% larger around unchanged eyes and beak, a smooth upper outline and shallow feather ripples on the lower half only, a colour edge wider than two head vertices; the lids take the disc cream', () => {
  near(OWL_FACE.discRx / 0.43, 1.12, 0.03, 'disc width');
  near(OWL_FACE.discRy / 0.4, 1.12, 0.03, 'disc height');
  assert.deepEqual([OWL_FACE.eyeX, OWL_FACE.eyeY, OWL_EYE.x, OWL_EYE.y, OWL_FACE.discX, OWL_FACE.discY], [0.43, 1.95, 0.43, 1.95, 0.43, 1.9], 'the eyes and the disc centres do not move');
  assert.deepEqual([OWL_BEAK_84.y, OWL_BEAK_84.length], [1.78, 0.2], 'nor the beak');
  let lowerDev = 0;
  for (let i = 0; i <= 180; i++) {
    // the outer half of the right disc (x >= its centre, where the other disc is not nearer), on the plain ellipse
    const th = -Math.PI / 2 + (Math.PI * i) / 180;
    const x = OWL_FACE.discX + OWL_FACE.discRx * Math.cos(th);
    const y = OWL_FACE.discY + OWL_FACE.discRy * Math.sin(th);
    const r = owlDiscRho(x, y);
    if (Math.sin(th) >= 0) near(r, 1, 1e-9, 'upper half: a plain ellipse');
    else lowerDev = Math.max(lowerDev, Math.abs(r - 1));
  }
  assert.ok(lowerDev > 0.01 && lowerDev <= OWL_FACE.scallop * 1.1, `lower half ripples, shallow (${lowerDev})`);
  assert.ok((OWL_FACE.creamTo - OWL_FACE.creamFrom) * OWL_FACE.discRy >= 2 * 0.04, 'cream fade spans more than two head ring spacings (0.04)');
  assert.ok(owlFaceField(OWL_FACE.discX, OWL_FACE.discY).cream === 1 && owlFaceField(OWL_FACE.discX + OWL_FACE.discRx * 1.1, OWL_FACE.discY).cream === 0);
  const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const dist = (a: string, b: string): number => Math.hypot(...hex(a).map((v, i) => v - hex(b)[i]!));
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const ps = buildScene(owl(), h).parts;
    const body = part(ps, 'body');
    for (const n of ['owl-lid-upper-left', 'owl-lid-lower-right']) {
      const c = part(ps, n).color;
      assert.ok(dist(c, body.edgeColor!) < dist(c, body.color) && dist(c, body.edgeColor!) < dist(c, body.edgeColor2!), `${h} ${n}: the lid is the face cream, not a separate skin tone`);
    }
  }
});

test('owl weather: mid-spine radii follow bulk and posture width, the ends and the head do not; height follows posture only', () => {
  const sh = (fullness: number): OwlShape => ({ ...NEUTRAL, fullness });
  const [x1] = owlHalf(sh(1), 1.0);
  const [x2] = owlHalf(sh(1.2), 1.0);
  near(x2 / x1, 1.2, 1e-12);
  for (const y of [0.02, 0.1, 1.9, 2.3, 2.6]) near(owlHalf(sh(1.2), y)[0], owlHalf(sh(1), y)[0], 1e-12, `unchanged at ${y}`);
  assert.ok(owlHalf(sh(1.2), 1.3)[0] > owlHalf(sh(1), 1.3)[0] && owlHalf(sh(1.2), 1.3)[0] < owlHalf(sh(1.2), 1.0)[0] / 1.2 * 1.2 + 1e-9);
  const lo = buildScene({ ...neutralOwl(), bulk: 0.8 }, 'fresh');
  const hi = buildScene({ ...neutralOwl(), bulk: 1.3 }, 'fresh');
  assert.ok(part(hi.parts, 'body').scale[0] > part(lo.parts, 'body').scale[0]);
  assert.equal(hi.framing.height, lo.framing.height, 'bulk does not change the height');
  const up = buildScene({ ...neutralOwl(), posture: 'upright' }, 'fresh').framing.height;
  const hu = buildScene({ ...neutralOwl(), posture: 'hunched' }, 'fresh').framing.height;
  assert.ok(up > 3.1616 && hu < 3.1616);
});

test('owl posture lean: the spine leans, the head is translated and not turned, arc length is kept, the ground contact stays', () => {
  const lean = (deg: number): OwlSpine => new OwlSpine({ ...NEUTRAL, lean: (deg * Math.PI) / 180 });
  const a = lean(0);
  const b = lean(12);
  assert.equal(b.cx[0], 0);
  assert.equal(b.cy[0], a.cy[0]);
  assert.ok(b.pivot()[0] < -0.05, 'positive tilt moves the head toward -x like the old body rotation');
  assert.equal(b.phi[b.n - 1], 0, 'head upright');
  for (let i = 0; i + 1 < b.n; i++) near(Math.hypot(b.cx[i + 1]! - b.cx[i]!, b.cy[i + 1]! - b.cy[i]!, b.cz[i + 1]! - b.dz[i + 1]! - (b.cz[i]! - b.dz[i]!)), b.wy[i + 1]! - b.wy[i]!, 1e-12); // the chest's forward offset is added on top of the arc
  const mirror = lean(-12);
  near(mirror.pivot()[0], -b.pivot()[0], 1e-12);
  assert.ok(b.phi.some((v) => Math.abs(v - (12 * Math.PI) / 180) < 1e-9), 'full lean reached on the body');
});

test('owl droop: the species droop is one smooth forward bend of the spine into a rigid head, same angle as the head group', () => {
  const m = owl();
  const w = buildScene(m, 'stale');
  near(w.headGroup.tilt, (WILT_DROOP_DEG.owl * Math.PI) / 180, 1e-12);
  const sp = new OwlSpine(owlShapeOf({}));
  const th = w.headGroup.tilt;
  sp.integrate(th);
  let prev = 0;
  for (let i = 0; i < sp.n; i++) {
    const ang = th * sp.dw[i]!;
    assert.ok(ang >= prev - 1e-15, 'monotone');
    prev = ang;
  }
  assert.equal(sp.dw[0], 0);
  assert.equal(sp.dw[sp.iPivot], 1);
  // above the pivot ring every ring offset equals the rigid rotation of the rest offset about the pivot
  const rest = new OwlSpine(owlShapeOf({}));
  rest.integrate(0);
  const p = sp.pivot();
  for (const i of [sp.iPivot + 5, sp.iRoll, sp.n - 1]) {
    const dy = rest.cy[i]! - rest.cy[sp.iPivot]!;
    near(sp.cy[i]! - p[1], dy * Math.cos(th), 1e-12);
    near(sp.cz[i]! - p[2], dy * Math.sin(th), 1e-12);
  }
  for (let i = 0; i + 1 < sp.n; i++) near(Math.hypot(sp.cx[i + 1]! - sp.cx[i]!, sp.cy[i + 1]! - sp.cy[i]!, sp.cz[i + 1]! - sp.dz[i + 1]! - (sp.cz[i]! - sp.dz[i]!)), sp.wy[i + 1]! - sp.wy[i]!, 1e-12);
  assert.equal(w.headGroup.tilt, w.wilt?.headTilt);
  assert.deepEqual(w.headGroup.pivot.map((v) => Math.round(v * 1e4)), owlSpineFacts(owlShapeOf({ ...ownShape(m, true) }), th).pivot.map((v) => Math.round(v * 1e4)));
});
function ownShape(m: CreatureModel, wilted: boolean): OwlShape {
  const Y = { upright: 1.1, neutral: 1, hunched: 0.85 }[m.posture];
  const X = { upright: 1, neutral: 1, hunched: 1.07 }[m.posture];
  return { s: OWL_SCALE, my: Y * (wilted ? 0.95 : 1), fullness: 1 + 0.5 * (m.bulk * X - 1), mx: wilted ? 1.02 : 1, lean: (m.postureTiltDeg * Math.PI) / 180 };
}

test('owl wilt: belly 1.02 wide and 0.95 high, framing unchanged, the upper lid rests over the species share, the gaze turns up, the highlight sits low', () => {
  const m = neutralOwl();
  const f = buildScene(m, 'fresh');
  const w = buildScene(m, 'stale');
  near(part(w.parts, 'body').scale[0] / part(f.parts, 'body').scale[0], 1.02, 4e-3);
  near(owlMapY(ownShape(m, true), 1.0) / owlMapY(ownShape(m, false), 1.0), 0.95, 1e-9);
  assert.equal(f.framing.height, w.framing.height);
  for (const nm of ['left', 'right']) {
    const up = (h: typeof f, k: string): number => part(h.parts, `owl-lid-upper-${nm}`).params[k]!;
    near(up(f, 'rest'), 0.1, 1e-12, 'fresh: a sliver of lid over the iris top');
    near(up(w, 'rest'), WILT_LID_CLOSE.owl, 1e-12, 'wilted: the species lid closure');
    assert.equal(part(f.parts, `owl-eye-${nm}`).params.gaze, 0);
    assert.ok(part(w.parts, `owl-eye-${nm}`).params.gaze! > 0.04 && part(w.parts, `owl-eye-${nm}`).params.gaze! < 0.11, 'gaze up by 3 to 6 degrees');
    assert.equal(part(w.parts, `owl-eye-${nm}`).params.hlLow, 1);
    // the lid edge: the wilted upper lid edge is lower than the fresh one at the middle of the eye, by the species share of the eye height
    const lf = new OwlLid(owlLidSpecOf(part(f.parts, `owl-lid-upper-${nm}`).params));
    const lw = new OwlLid(owlLidSpecOf(part(w.parts, `owl-lid-upper-${nm}`).params));
    const ia = OWL_EYE.ia;
    near(lw.edge(0, 0), ia * (1 - 2 * WILT_LID_CLOSE.owl), 1e-12);
    assert.ok(lw.edge(0, 0) < lf.edge(0, 0));
    // the pupil of the wilted eye is turned up
    const yOf = (ev: OwlEyeball, k: number): number => {
      let sy = 0;
      let n = 0;
      for (let v = 0; v < ev.vertexCount; v++) if (ev.slot[v] === k) {
        sy += ev.positions[v * 3 + 1]!;
        n++;
      }
      return sy / n;
    };
    assert.ok(yOf(new OwlEyeball(owlEyeSpecOf(part(w.parts, `owl-eye-${nm}`).params)), 1) > yOf(new OwlEyeball(owlEyeSpecOf(part(f.parts, `owl-eye-${nm}`).params)), 1), 'pupil higher when wilted');
  }
});

const edges = (idx: ArrayLike<number>): Map<string, number> => {
  const e = new Map<string, number>();
  for (let t = 0; t < idx.length; t += 3) for (const [a, b] of [[idx[t]!, idx[t + 1]!], [idx[t + 1]!, idx[t + 2]!], [idx[t + 2]!, idx[t]!]] as const) {
    const k = `${a},${b}`;
    e.set(k, (e.get(k) ?? 0) + 1);
  }
  return e;
};

test('owl surface is a closed, consistently oriented, outward-facing mesh in rest and in a bent, rolled pose', () => {
  for (const [theta, roll] of [[0, 0], [0.087, 0.12]] as const) {
    const s = new OwlSurface(NEUTRAL, 1);
    s.update(theta, roll);
    const e = edges(s.indices);
    for (const [k, n] of e) {
      assert.equal(n, 1, `directed edge ${k} used once`);
      const [a, b] = k.split(',');
      assert.ok(e.has(`${b},${a}`), `edge ${k} has an opposite`);
    }
    let bad = 0;
    for (let t = 0; t < s.indices.length; t += 3) {
      const [a, b, c] = [s.indices[t]!, s.indices[t + 1]!, s.indices[t + 2]!];
      const P = s.positions;
      const u = [0, 1, 2].map((i) => P[b * 3 + i]! - P[a * 3 + i]!);
      const v = [0, 1, 2].map((i) => P[c * 3 + i]! - P[a * 3 + i]!);
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const vn = [0, 1, 2].map((i) => s.normals[a * 3 + i]! + s.normals[b * 3 + i]! + s.normals[c * 3 + i]!);
      if (n[0]! * vn[0]! + n[1]! * vn[1]! + n[2]! * vn[2]! <= 0) bad++;
    }
    assert.equal(bad, 0, 'face normals agree with vertex normals');
    for (let i = 0; i < s.vertexCount; i++) near(Math.hypot(s.normals[i * 3]!, s.normals[i * 3 + 1]!, s.normals[i * 3 + 2]!), 1, 1e-5);
    for (const v of s.positions) assert.ok(Number.isFinite(v));
  }
});

// Radial deviation of a point from the analytic section (ellipse x face discs x sockets) at its own height, for the neutral shape at scale 1.
function radialError(x: number, y: number, z: number): number {
  const dz = owlChestZ(y);
  const rx = owlNeutralHalf(y)[0];
  const rz = owlNeutralHalf(y)[1];
  const psi = Math.atan2((z - dz) / rz, x / rx); // the ring angle is the parameter of the ellipse (x = a cos, z = b sin), not the polar angle
  const sec = owlSection(y, psi, rx, rz);
  const R = sec.scale * Math.hypot(rx * Math.cos(psi), rz * Math.sin(psi));
  return Math.abs(Math.hypot(x, z - dz) - R);
}
const restError = (rings: number, sides: number): { max: number; vertices: number; triangles: number } => {
  const s = new OwlSurface(NEUTRAL, 1, { rings, sides });
  const P = s.positions;
  let max = 0;
  const chk = (x: number, y: number, z: number): void => {
    if (y < 0.12 || y > 2.55) return; // the poles are points; the radial measure is meaningless there
    max = Math.max(max, radialError(x, y, z));
  };
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [s.indices[t]! * 3, s.indices[t + 1]! * 3, s.indices[t + 2]! * 3];
    chk((P[a]! + P[b]! + P[c]!) / 3, (P[a + 1]! + P[b + 1]! + P[c + 1]!) / 3, (P[a + 2]! + P[b + 2]! + P[c + 2]!) / 3);
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) chk((P[u]! + P[v]!) / 2, (P[u + 1]! + P[v + 1]!) / 2, (P[u + 2]! + P[v + 2]!) / 2);
  }
  for (let v = 0; v < s.vertexCount; v++) chk(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!);
  return { max: max / OWL_TUFT_TIP_TOP, vertices: s.vertexCount, triangles: s.triangleCount };
};

test('owl tessellation: 76 rings x 128 sides = 9474 vertices, 18944 triangles; rest error to the analytic sections (face discs, sockets) within 0.3% of the height; a coarse mesh fails', () => {
  assert.deepEqual(OWL_TESSELLATION, { rings: 76, sides: 128 });
  const r = restError(OWL_TESSELLATION.rings, OWL_TESSELLATION.sides);
  assert.equal(r.vertices, 9474);
  assert.equal(r.triangles, 18944);
  console.log(`# tessellation rest error ${(r.max * 100).toFixed(3)}% of the height`);
  assert.ok(r.max <= 0.003, `max error ${(r.max * 100).toFixed(3)}% of the height`);
  assert.ok(restError(24, 32).max > 0.003, 'a coarse mesh misses the budget');
});

test('owl surface buffers are allocated once and rewritten in place; poses move the mesh; reset returns to rest exactly', () => {
  const s = new OwlSurface(NEUTRAL, 1);
  const [p, n, i] = [s.positions, s.normals, s.indices];
  const rest = Float32Array.from(p);
  s.update(0.1, 0.1);
  assert.equal(s.positions, p);
  assert.equal(s.normals, n);
  assert.equal(s.indices, i);
  assert.ok(p.some((v, k) => Math.abs(v - rest[k]!) > 1e-3));
  s.update(0, 0);
  assert.deepEqual(Array.from(p), Array.from(rest));
});

test('owl surface follows the dense reference in weather extremes, lean, droop and roll (max deviation of ring vertices from the reference sweep)', () => {
  const cases: OwlShape[] = [
    { s: OWL_SCALE, my: 0.85, fullness: 1.2, mx: 1, lean: 0.21 },
    { s: OWL_SCALE, my: 1.1 * 0.95, fullness: 0.9, mx: 1.02, lean: -0.21 },
  ];
  for (const sh of cases) {
    const coarse = new OwlSurface(sh, 1);
    const dense = new OwlSurface(sh, 1, { rings: 200, sides: 240 });
    for (const [th, ro] of [[0, 0], [0.087, 0.14]] as const) {
      coarse.update(th, ro);
      dense.update(th, ro);
      // every coarse vertex lies on a dense ring: compare with the nearest dense vertex of the same ring index set via distance to the dense point cloud
      let worst = 0;
      for (let v = 0; v < coarse.vertexCount; v += 17) {
        let best = Infinity;
        for (let d = 0; d < dense.vertexCount; d++) {
          const dist = Math.hypot(coarse.positions[v * 3]! - dense.positions[d * 3]!, coarse.positions[v * 3 + 1]! - dense.positions[d * 3 + 1]!, coarse.positions[v * 3 + 2]! - dense.positions[d * 3 + 2]!);
          if (dist < best) best = dist;
        }
        worst = Math.max(worst, best);
      }
      // 0.006 of the height for the mesh plus the half spacing of the reference cloud itself (200 x 240 vertices: about 0.0015 of the height)
      assert.ok(worst / (OWL_SCALE * OWL_TUFT_TIP_TOP) < 0.0075, `vertex to dense cloud ${((worst * 100) / (OWL_SCALE * OWL_TUFT_TIP_TOP)).toFixed(3)}% of the height`);
    }
  }
});

test('owl scale lies within one part: other species keep their parts, kinds and tessellation defaults', () => {
  const kinds = new Set(buildScene({ ...owl(), headFamily: 'Mammalia', genus: 'Phascolarctos' }, 'fresh').parts.map((p) => p.kind));
  assert.ok(!kinds.has('surface') && !kinds.has('decal'));
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('const tubular = p.tubularSegments ?? (profile !== undefined ? 48 : 24);') && src.includes('const radial = p.radialSegments ?? 14;') && src.includes('new SphereGeometry(p.radius ?? 1, 32, 24)'));
  assert.ok(src.includes("const isOwl = description.parts.some((p) => p.kind === 'surface');"));
  assert.ok(src.includes('} else if (octLift === null && !isOwl) {'), 'the generic body breathing is not used for the owl');
});

test('owl description is pure: JSON round trip, deterministic, no time or speed in it', () => {
  for (const h of ['fresh', 'stale', 'emergency'] as HealthState[]) {
    const a = buildScene(owl(), h);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
    assert.deepEqual(buildScene(owl(), h), a);
    assert.ok(!/speed|amplitude|time/i.test(JSON.stringify(a.parts.map((p) => Object.keys(p.params)))));
  }
});
