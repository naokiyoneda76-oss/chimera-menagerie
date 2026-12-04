import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, wiltColor, OWL_IRIS_COLOR, WILT_DROOP_DEG, WILT_LID_CLOSE, type ScenePart } from './scene3d.ts';
import { owlPartPose } from './owl-motion.ts';
import { REACTION_MS, reactionPose } from './interaction.ts';
import {
  OWL_BEAK_84, OWL_EYE, OWL_FACE, OWL_TORSO, OWL_NEUTRAL_HEIGHT, OWL_SCALE, OWL_TESSELLATION, OWL_TUFT_TIP_TOP, OWL_YB, OwlEyeball, OwlFeathers, OwlFoot, OwlLid, OwlPlume, OwlSpine, OwlSurface, OwlWing,
  owlBodyRange, owlChestZ, owlEyeSpecOf, owlFaceField, owlDiscRho, owlLobeRho, OWL_MANTLE_HEM_ROLL, owlFeatherLayout, owlFeatherLayouts, owlHemY, owlLoftAxis, owlFootSpecOf, owlLoftHeight, owlHalf, owlLidSpecOf, owlMapY, owlNeutralHalf, owlSection, owlShapeOf, owlSpineFacts, owlTorsoRx,
  owlTuftFeather, type OwlLoftSpec, type OwlShape,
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

test('owl folded wing (feather rounds 2 to 5): one wing volume per side with its root sunk in the trunk; every tier and the mantle rest ON the layers under them (never below them, a shallow lift); the primaries run down and back to the tip; the mantle is built once, by one side only', () => {
  const back = -Math.PI / 2;
  const mantles: { side: number; spec: OwlLoftSpec }[] = [];
  for (const side of [1, -1]) {
    for (const spread of [0, 1]) {
      const L = owlFeatherLayouts(spread, side);
      const vol = L.filter((e) => e.group === 2);
      assert.equal(vol.length, 1, 'one continuous volume per side');
      assert.ok(vol[0]!.spec.sink > 0 && vol[0]!.spec.lift === 0 && vol[0]!.spec.lens === 6, 'the volume (R7: the lens-6 wing mass) grows out of the trunk (its edge is sunk), it is not a plate on top');
      assert.ok(vol[0]!.spec.top >= 1.4 && vol[0]!.spec.bottom <= 0.4 && owlLoftAxis(vol[0]!.spec, vol[0]!.spec.bottom) < owlLoftAxis(vol[0]!.spec, vol[0]!.spec.top), 'from the shoulder down and back toward the tail');
      for (const g of [0, 1, 2]) assert.deepEqual(owlFeatherLayout(g, spread, side), L.filter((e) => e.group === g).map((e) => e.spec), `group ${g}`);
      const feathers = L.filter((e) => e.group !== 2);
      assert.ok(feathers.length <= 24, `a few shallow tiers, not uniform rows (${feathers.length})`);
      for (const { spec } of feathers) {
        assert.ok(spec.under !== undefined && spec.lift > 0 && spec.lift <= 0.01 + spread * 0.02, 'each tier lies on the layers under it with a shallow lift');
        // sample its outline on its real axis path: its own height must clear the REAL height of every layer under it by at least its lift (no crossing, nothing poking through)
        for (let a = 1; a < 10; a++) {
          const y = spec.top + ((spec.bottom - spec.top) * a) / 10;
          for (let b = -8; b <= 8; b++) {
            const psi = owlLoftAxis(spec, y) + (b / 9) * spec.half * 0.5;
            const h = owlLoftHeight(spec, 1, y, psi);
            if (h === 0) continue;
            let under = 0;
            for (const u of spec.under!) under = Math.max(under, owlLoftHeight(u, 1, y, psi));
            assert.ok(h - under >= 0.99 * spec.lift, `tier at y ${y.toFixed(2)} psi ${psi.toFixed(2)}: ${h} over ${under}`);
          }
        }
      }
      const tiers = feathers.filter((e) => !e.mantle);
      const prim = tiers.reduce((p, e) => (e.spec.bottom < p.spec.bottom ? e : p));
      assert.equal(prim.group, 0, 'the primaries are the dark tier');
      assert.ok(prim.spec.bottom < 0.4 && owlLoftAxis(prim.spec, prim.spec.bottom) < owlLoftAxis(prim.spec, prim.spec.top) - 0.4, 'the primaries run down and back to the tip');
      if (spread === 1) continue;
      // the mantle: one piece over the whole upper back, centred on the back's centre line
      for (const { spec } of feathers.filter((e) => e.mantle)) {
        mantles.push({ side, spec });
        assert.ok(spec.axis0 === back && spec.axis1 === back && spec.bend === undefined, 'centred on the back centre line');
      }
    }
  }
  assert.equal(mantles.length, 1, 'one mantle in total');
  assert.equal(mantles[0]!.side, 1, 'built by the right side only (the left side builds none, so nothing is built twice)');
});

test('owl folded wing and mantle (R4, R5, R7): one wing mass per side from the upper shoulder, bowing out over the flank and tapering to the hip, thickest at its upper root, with one covert cap and 3 to 5 short flight feathers pointing down and back; chest and face stay clear; one low mantle from the nape over both wings, a round top arc, 3 to 5 shallow tips on its hem, smooth and covered across the centre line; the feathers stay on the surface while the head tilts', () => {
  const Hu = owlBodyRange()[1] - owlBodyRange()[0];
  const L = owlFeatherLayouts(0, 1);
  const vol = L.find((e) => e.group === 2)!.spec;
  // the wing: from the upper shoulder (at least 0.68 of the height) to the hip (at most 0.15)
  assert.ok(vol.top / Hu >= 0.68 && vol.bottom / Hu <= 0.15, `wing ${(vol.top / Hu).toFixed(2)} to ${(vol.bottom / Hu).toFixed(2)} of the height`);
  // it bows out over the flank: the axis at the middle of the path lies at least 0.4 rad further to the front than at both ends
  const yMid = (vol.top + vol.bottom) / 2;
  const mid = owlLoftAxis(vol, yMid);
  assert.ok(mid - owlLoftAxis(vol, vol.top) >= 0.4 && mid - owlLoftAxis(vol, vol.bottom) >= 0.4, `bow ${mid}`);
  // it tapers toward the hip: the angular width of the visible wing (the volume and its tiers, where any of them stands above the body) near the tip is under a third of its
  // width at the flank, and the tip is still there (not swallowed by the body)
  const wingLayers = L.filter((e) => !e.mantle).map((e) => e.spec);
  const width = (y: number): number => {
    let n = 0;
    for (let i = 0; i < 720; i++) {
      const psi = -Math.PI + (2 * Math.PI * i) / 720;
      if (wingLayers.some((sp) => owlLoftHeight(sp, 1, y, psi) > 0)) n++;
    }
    return (n * 2 * Math.PI) / 720;
  };
  const wFlank = width(1.3);
  const wTip = width(vol.bottom + 0.08);
  assert.ok(wFlank > 0.7 && wTip > 0 && wTip < wFlank / 3, `widths ${wFlank} and ${wTip}`);
  // R7 (replacing R4's three broad nested tiers): ONE rounded covert cap on the wing's own path from the shoulder, ending above the lower flank, broad, thin and soft at its
  // outline; and 3 to 5 short, narrow, pointed flight feathers from the mid flank to the lower wing, each pointing down and back, fanned front to back with their roots under
  // the cap (so only their tips show their overlap) and every tip at least 0.43 rad from the back centre line (the tail root's clearance)
  const tiers = L.filter((e) => e.group !== 2 && !e.mantle).map((e) => e.spec);
  const caps = tiers.filter((t) => t.pathTop !== undefined);
  const flight = tiers.filter((t) => t.pathTop === undefined);
  assert.equal(caps.length, 1, 'one covert cap');
  const cap = caps[0]!;
  assert.ok(cap.pathTop === vol.top && cap.pathBottom === vol.bottom && cap.axis0 === vol.axis0 && cap.axis1 === vol.axis1 && cap.bend === vol.bend, 'on the wing path');
  // R9 (replacing R7's cap that ended above the lower flank, at y 1.15, which left a hard step under the shoulder and a second edge above the flight feathers): ONE wing cover
  // from the shoulder over the flank down to the lower wing, its lower edge a hem that slopes down toward the back with 3 soft, shallow rounded tips; narrower (half 0.52;
  // R7 0.62) so most of it lies on the wing mass, still thin and softening toward its outline
  assert.ok(Math.abs(cap.top - vol.top) < 0.05 && cap.bottom < 0.8 && cap.bottom > vol.bottom + 0.15, `from the shoulder (${cap.top}) to the lower wing (${cap.bottom}), above the wing tip`);
  assert.ok(cap.lens === 7 && cap.hem !== undefined && (cap.hem.slope ?? 0) > 0 && cap.hem.soft === true && cap.hem.lobes === 3 && cap.hem.depth / Hu <= 0.03, 'a sloping hem with 3 soft shallow tips');
  assert.ok(cap.half >= 0.45 && cap.thick <= 0.04 && cap.edgePow >= 1.5, 'broad, thin, softening toward the outline');
  assert.ok(flight.length >= 3 && flight.length <= 5, `${flight.length} flight feathers`);
  for (const f of flight) {
    assert.ok(f.lens === 4 && f.half <= 0.25 && f.thick <= 0.04, 'narrow, thin, pointed');
    assert.ok(f.top - f.bottom <= 0.95 && f.top < cap.top - 0.4 && f.top > cap.bottom, 'short, from the mid flank, the root under the cap');
    assert.ok(f.axis1 < f.axis0 - 0.5, 'down and back');
    assert.ok(f.axis1 + f.half * 0.3 <= -Math.PI / 2 + 1.5 && Math.abs(f.axis1 + Math.PI / 2) >= 0.43, 'the tip stays off the tail root');
    assert.ok(cap.under === undefined || cap.under.includes(f), 'the cap lies over the root');
    // R9: the root is under the cover and the tip shows below its hem (only the tips step)
    assert.ok(owlLoftHeight(cap, 1, f.top - 0.03, owlLoftAxis(f, f.top - 0.03)) > 0, 'the root is under the cover');
    assert.equal(owlLoftHeight(cap, 1, f.bottom + 0.04, owlLoftAxis(f, f.bottom + 0.04)), 0, 'the tip shows below the hem');
  }
  const tipAngles = flight.map((f) => f.axis1);
  for (let i = 1; i < tipAngles.length; i++) assert.ok(tipAngles[i]! < tipAngles[i - 1]! && flight[i]!.under!.includes(flight[i - 1]!), 'fanned front to back, each over the one in front');
  assert.ok(Math.min(...flight.map((f) => f.bottom)) < 0.4, 'the lowest tip reaches the hip');
  // the mass is thickest at the upper root and thins toward the tip (centre height along its own axis), and its centre never lies under the body (no coincident surfaces)
  const centre = (sv: number): number => {
    const y = vol.top - sv * (vol.top - vol.bottom);
    return owlLoftHeight(vol, 1, y, owlLoftAxis(vol, y));
  };
  let peak = 0;
  let peakS = 0;
  for (let sv = 0.01; sv < 0.99; sv += 0.01) if (centre(sv) > peak) [peak, peakS] = [centre(sv), sv];
  assert.ok(peakS <= 0.3, `thickest at the upper root (s ${peakS.toFixed(2)})`);
  for (let sv = peakS + 0.05; sv < 0.97; sv += 0.05) assert.ok(centre(sv) <= centre(sv - 0.05) + 1e-12 && centre(sv) > 0, `thinning to the tip, still above the body at s ${sv.toFixed(2)}`);
  // the root blends: across the mass the height rises from 0 without a step (the height 0.01 rad inside the outline is under 0.006, about 1/20 of the peak)
  for (let y = vol.top - 0.15; y > vol.bottom + 0.1; y -= 0.1) {
    let first = -1;
    for (let i = 0; i < 1257; i++) {
      const p = -Math.PI + i * 0.005;
      if (owlLoftHeight(vol, 1, y, p) > 0) {
        first = p;
        break;
      }
    }
    assert.ok(first > -Math.PI && owlLoftHeight(vol, 1, y, first + 0.01) < 0.006, `no plate edge at y ${y.toFixed(2)}`);
  }
  // chest and belly stay clear, and no feather lies over the face field (so the body under every feather is the plain ring ellipse in every weather morph)
  const all = L.map((e) => e.spec);
  let front = -Infinity;
  for (let y = 0.2; y <= 2.5; y += 0.02) {
    const [rx, rz] = owlNeutralHalf(y);
    for (let i = 0; i < 360; i++) {
      const psi = -Math.PI + (2 * Math.PI * i) / 360;
      if (!all.some((sp) => owlLoftHeight(sp, 1, y, psi) > 0)) continue;
      if (Math.sin(psi) > 0) front = Math.max(front, psi < Math.PI / 2 ? psi : Math.PI - psi);
      // the face field's Gaussian tails reach everywhere; under a feather they must stay below 1% of its lift (relative 5e-5 at the largest radius, about 1.3)
      near(owlSection(y, psi, rx, rz).scale, 1, 5e-5, `face field under a feather at y ${y.toFixed(2)} psi ${psi.toFixed(2)}`);
    }
  }
  assert.ok(front <= 0.75, `the wing's front edge at ${front.toFixed(2)} rad from the side leaves the chest clear`);
  // the mantle (R5): one shallow surface from the root of the neck (at least 0.85 of the height) down to the shoulders, lying over both wings
  const mantle = L.filter((e) => e.mantle).map((e) => e.spec);
  assert.equal(mantle.length, 1);
  const m = mantle[0]!;
  const hem = m.hem!;
  assert.ok(m.lens === 5 && hem !== undefined, 'a mantle loft with a shaped lower edge');
  assert.ok(m.top / Hu >= 0.85 && m.bottom < vol.top, `from the nape (${(m.top / Hu).toFixed(2)} of the height) to below the wing top`);
  const leftVol = m.under!.find((u) => u !== vol && u.lens === vol.lens && Math.abs(u.axis0 - (Math.PI - vol.axis0)) < 1e-12);
  assert.ok(m.under!.includes(vol) && leftVol !== undefined, 'it lies over the right wing and the (mirrored) left wing');
  // its hem ends lie on both wings (the mantle flows into them): the hem at u = +-0.9
  for (const u of [0.9, -0.9]) {
    const y = owlHemY(hem, u) + 0.02;
    const s = (m.top - y) / (m.top - m.bottom);
    const d = 0.8 + 0.2 * Math.min(1, Math.max(0, s / 0.7)); // only to locate the angle roughly; the assertion is on the wing
    const psi = m.axis0 + u * m.half * d;
    assert.ok(owlLoftHeight(m, 1, y, psi) > 0, `the mantle covers its hem end at u ${u}`);
    // R6: the hem ends now reach down onto the shoulder, where the wing's top layer is its covert tier (the volume is sunk 0.04 and has no height near its own edge):
    // a layer of THAT side's wing (the volume or a tier; the right side's from this layout, the left side's mirrored) must stand above the body there
    const rightWing = L.filter((e) => !e.mantle).map((e) => e.spec);
    const leftWing = m.under!.filter((x) => !rightWing.includes(x));
    assert.ok(leftWing.includes(leftVol!) && leftWing.length === rightWing.length, 'the mantle lies on the whole mirrored left wing');
    assert.ok((u > 0 ? rightWing : leftWing).some((w) => owlLoftHeight(w, 1, y, psi) > 0), `and the ${u > 0 ? 'right' : 'left'} wing lies under it`);
  }
  // the hem: 3 to 5 shallow rounded tips, one on the centre line (a rounded end there, never a notch or a point)
  const hy = (u: number): number => owlHemY(hem, u);
  let tips = 0;
  for (let i = 1; i < 2000; i++) {
    const u = -1 + i / 1000;
    if (hy(u) < hy(u - 0.001) && hy(u) < hy(u + 0.001)) tips++;
  }
  assert.ok(tips >= 3 && tips <= 5, `${tips} tips`);
  assert.ok(hy(0) < hy(0.01) && hy(0) < hy(-0.01) && Math.abs(hy(0.01) - hy(-0.01)) < 1e-12, 'a tip on the midline');
  assert.ok(hem.depth / Hu <= 0.03, 'shallow tips');
  // the top edge: flat over the nape and curving down to the shoulders, no peak at the centre
  const topY = (u: number): number => m.top - hem.crown * (1 - Math.sqrt(1 - u * u));
  for (let u = 0; u < 0.95; u += 0.05) assert.ok(topY(u + 0.05) <= topY(u) && (topY(u) - topY(u + 0.05)) >= (u === 0 ? 0 : topY(u - 0.05) - topY(u)) - 1e-12, 'a convex arc, falling faster toward the sides');
  for (const u of [0.5, -0.5]) assert.ok(owlLoftHeight(m, 1, topY(u) - 0.01, m.axis0 + u * m.half * 0.8) > 0 && owlLoftHeight(m, 1, topY(u) + 0.01, m.axis0 + u * m.half * 0.8) === 0, `the top edge follows the arc at u ${u}`);
  // the centre line: covered over the whole length (no gap), the height mirror-symmetric about it and smooth across it (no ridge or seam)
  const back = -Math.PI / 2;
  for (let y = hy(0) + 0.02; y < m.top - 0.02; y += 0.03) {
    const h0 = owlLoftHeight(m, 1, y, back);
    assert.ok(h0 > 0, `covered at the centre at y ${y.toFixed(2)}`);
    for (const dp of [0.02, 0.05, 0.1]) near(owlLoftHeight(m, 1, y, back + dp), owlLoftHeight(m, 1, y, back - dp), 1e-9, `symmetric at y ${y.toFixed(2)}`);
    const curv = owlLoftHeight(m, 1, y, back + 0.02) + owlLoftHeight(m, 1, y, back - 0.02) - 2 * h0;
    assert.ok(curv <= 1e-9 && -curv < 0.002, `smooth across the midline at y ${y.toFixed(2)} (${curv})`);
  }
  // low along the body: never more than its own thickness plus lift above the layers under it, measured as the stacking code sees them (asUnder: with their short
  // fall-off band, which is what the mantle actually rests on; the R6 mantle is wide enough to cross a left wing tier's band)
  for (let y = m.bottom + 0.01; y < m.top; y += 0.04) {
    for (let i = 0; i < 180; i++) {
      const psi = -Math.PI + (2 * Math.PI * i) / 180;
      const h = owlLoftHeight(m, 1, y, psi);
      if (h === 0) continue;
      let under = 0;
      for (const u of m.under!) under = Math.max(under, owlLoftHeight(u, 1, y, psi, true));
      assert.ok(h - under <= m.thick + m.lift + 1e-9 && m.thick <= 0.04, `low at y ${y.toFixed(2)} psi ${psi.toFixed(2)}`);
    }
  }
  // head motion (R6: every feather group, down to the wing roots, over the real motion range): the Wilted droop (WILT_DROOP_DEG.owl, 5 deg), the tap's head lift (6 deg,
  // the head angle tilt - lift going below 0) and the idle head roll (0.24 rad), alone and together. A feather vertex's distance to the nearest body vertex must not change by
  // its lift (0.007) or more, so no pose opens a gap at the shoulder or the wing root.
  const sh = owlShapeOf({ s: 1 });
  const surf = new OwlSurface(sh, 1);
  const deg = Math.PI / 180;
  const poses: [number, number][] = [[0, 0.24], [5 * deg, 0], [-6 * deg, 0], [5 * deg, 0.24], [-6 * deg, -0.24]];
  for (const group of [0, 1, 2]) {
    const feathers = new OwlFeathers(sh, 1, 1, group, 0);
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
    for (const [theta, roll] of poses) {
      surf.update(theta, roll);
      feathers.update(theta, roll);
      const d1 = nearest(feathers.positions, surf.positions);
      const moved = Math.max(...d0.map((v, i) => Math.abs(v - d1[i]!)));
      assert.ok(moved < 0.007, `group ${group} theta ${theta.toFixed(3)} roll ${roll}: the feathers follow the moving surface (${moved})`);
    }
  }
});

test('owl shoulder to hip (R9): one continuous outer wing surface - far fewer height steps over 0.01 between neighbouring samples than R8 (491), the shoulder no steeper than a slope of 1, no bare gap between the cover and the flight feathers along each feather, and the mantle hem rolls off from 72% of each column', () => {
  const L = owlFeatherLayouts(0, 1);
  const wing = L.filter((e) => !e.mantle).map((e) => e.spec);
  const H = (y: number, p: number): number => Math.max(0, ...wing.map((sp) => owlLoftHeight(sp, 1, y, p)));
  const ny = 160;
  const np = 220;
  const g: number[][] = [];
  for (let i = 0; i < ny; i++) {
    const row: number[] = [];
    for (let j = 0; j < np; j++) row.push(H(1.95 - i * 0.01, -1.9 + j * 0.01));
    g.push(row);
  }
  let steps = 0;
  let shoulder = 0;
  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < np; j++) {
      for (const [di, dj] of [[1, 0], [0, 1]] as const) {
        if (i + di >= ny || j + dj >= np) continue;
        const st = Math.abs(g[i + di]![j + dj]! - g[i]![j]!);
        if (st > 0.01) steps++;
        if (1.95 - i * 0.01 > 1.5 && st > 0.01) shoulder++;
      }
    }
  }
  assert.ok(steps <= 300, `steps over 0.01: ${steps} (R8 491)`);
  assert.ok(shoulder <= 120, `steps over 0.01 on the shoulder (y above 1.5): ${shoulder} (R8 226)`);
  // along each flight feather's axis from its root to its tip, every sample is covered by the cover or a flight feather (no bare wing mass or body between them)
  const cover = wing.find((sp) => sp.lens === 7)!;
  const flights = wing.filter((sp) => sp.lens === 4);
  for (const f of flights) {
    for (let y = f.top - 0.03; y > f.bottom + 0.05; y -= 0.02) {
      const p = owlLoftAxis(f, y);
      assert.ok(owlLoftHeight(cover, 1, y, p) > 0 || flights.some((q) => owlLoftHeight(q, 1, y, p) > 0), `covered at y ${y.toFixed(2)}`);
    }
  }
  assert.equal(OWL_MANTLE_HEM_ROLL, 0.72);
});

test('owl shoulder overlap (R6): the mantle\'s rounded tips run on over each wing shoulder (visible overlap on the wing top at least 15%, R5 6.5%; tips below y 1.45), still 5 shallow tips with a closed hem; its top arc fades into the body\'s back tone in Fresh and Wilted; no other feather is tinted', () => {
  const L = owlFeatherLayouts(0, 1);
  const vol = L.find((e) => e.group === 2)!.spec;
  const m = L.find((e) => e.mantle)!.spec;
  assert.ok(m.hem!.shoulder! > 0 && m.hem!.depth <= 0.06 && m.hem!.lobes === 5, 'the tips continue in the same shallow form');
  let wingCells = 0;
  let visible = 0;
  let lowY = Infinity;
  for (let y = 1.0; y <= 1.9; y += 0.01) {
    for (let i = 0; i < 720; i++) {
      const psi = -Math.PI + (2 * Math.PI * i) / 720;
      if (owlLoftHeight(vol, 1, y, psi) <= 0) continue;
      wingCells++;
      const h = owlLoftHeight(m, 1, y, psi);
      if (h <= 0) continue;
      let under = 0;
      for (const u of m.under!) under = Math.max(under, owlLoftHeight(u, 1, y, psi));
      if (h - under >= 0.01) {
        visible++;
        lowY = Math.min(lowY, y);
      }
    }
  }
  assert.ok(visible / wingCells >= 0.15, `visible overlap ${(visible / wingCells).toFixed(3)}`);
  assert.ok(lowY < 1.45, `the tips reach down onto the shoulder (lowest ${lowY.toFixed(2)})`);
  // the hem stays closed: at the hem the mantle is back down to the layers under it plus its lift (no open edge, no gap)
  for (let k = -9; k <= 9; k++) {
    const u = k / 10;
    const y = owlHemY(m.hem!, u) + 1e-4;
    const s = (m.top - y) / (m.top - m.bottom);
    const psi = owlLoftAxis(m, y) + u * m.half * (0.8 + 0.2 * Math.min(1, Math.max(0, s / 0.7)));
    const h = owlLoftHeight(m, 1, y, psi);
    if (h === 0) continue;
    let under = 0;
    for (const w of m.under!) under = Math.max(under, owlLoftHeight(w, 1, y, psi, true));
    assert.ok(h - under <= m.lift + 0.004, `closed hem at u ${u}: ${(h - under).toFixed(4)}`);
  }
  // the colour fade: only the mantle's vertices, 1 on its top arc, 0 from 45% of each column on
  const sh = owlShapeOf({ s: 1 });
  const wing = new OwlWing(sh, 1, 1, m);
  const C = m.cols;
  for (let c = 0; c < C; c++) {
    near(wing.fade[c]!, 1, 1e-9, 'top arc');
    for (let r = Math.ceil(0.45 * (m.rows - 1)); r < m.rows; r++) near(wing.fade[r * C + c]!, 0, 1e-9, 'below the fade');
  }
  for (const group of [0, 1, 2]) {
    const f = new OwlFeathers(sh, 1, -1, group, 0); // the left side has no mantle
    assert.ok(f.fade.every((v) => v === 0), `no fade on the left side's group ${group}`);
  }
  assert.ok(new OwlFeathers(sh, 1, 1, 1, 0).fade.every((v) => v === 0), 'nor on the tan tiers');
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const ps = buildScene(owl(), h).parts;
    const cape = part(ps, 'body').edgeColor2!;
    for (const side of ['left', 'right']) {
      assert.equal(part(ps, `wing-${side}-dark`).edgeColor, cape, `${h}: the dark feathers fade into the body's back tone`);
      for (const g of ['tan', 'base']) assert.equal(part(ps, `wing-${side}-${g}`).edgeColor, undefined);
    }
  }
});

test('owl face discs (feather rounds 2 and 8): 12% larger around unchanged eyes and beak, a smooth upper outline and shallow feather ripples on the lower half only, a colour edge wider than two head vertices; the lids take the disc cream', () => {
  near(OWL_FACE.discRx / 0.43, 1.12, 0.03, 'disc width');
  near(OWL_FACE.discRy / 0.4, 1.12, 0.03, 'disc height');
  assert.deepEqual([OWL_FACE.eyeX, OWL_FACE.eyeY, OWL_EYE.x, OWL_EYE.y, OWL_FACE.discX, OWL_FACE.discY], [0.43, 1.95, 0.43, 1.95, 0.43, 1.9], 'the eyes and the disc centres do not move');
  assert.deepEqual([OWL_BEAK_84.y, OWL_BEAK_84.length], [1.78, 0.2], 'nor the beak');
  let lowerDev = 0;
  let unionDev = 0;
  for (let i = 0; i <= 180; i++) {
    // the outer half of the right lobe (x >= its centre), on the plain ellipse. R8: the smooth-upper / rippled-lower rule is held exactly by each lobe (owlLobeRho); the
    // united disc (owlDiscRho) may differ from its lobe there only by the far lobe's union term, bounded below
    const th = -Math.PI / 2 + (Math.PI * i) / 180;
    const x = OWL_FACE.discX + OWL_FACE.discRx * Math.cos(th);
    const y = OWL_FACE.discY + OWL_FACE.discRy * Math.sin(th);
    const r = owlLobeRho(x, y, 1);
    if (Math.sin(th) >= 0) near(r, 1, 1e-9, 'upper half: a plain ellipse');
    else lowerDev = Math.max(lowerDev, Math.abs(r - 1));
    unionDev = Math.max(unionDev, Math.abs(owlDiscRho(x, y) - r));
  }
  assert.ok(lowerDev > 0.01 && lowerDev <= OWL_FACE.scallop * 1.1, `lower half ripples, shallow (${lowerDev})`);
  assert.ok(unionDev < 2e-3, `on its outer half the united disc keeps the lobe's outline within 0.2% of its radius (${unionDev})`);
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

test('owl face disc (R8): one continuous disc - smooth across the centre line (no crease), fully cream through the beak root, a shallow waist at the top centre and the chin; 3 feather tips per lower half; a soft lip (no ring, no step); the Fresh lower lid is tucked into the face, Wilted unchanged', () => {
  const F = OWL_FACE;
  // smooth across the centre line: symmetric, and the one-sided slope at x = 0 vanishes (a crease, like the R7 min() of two discs, has a slope of order 1/discRx there)
  const h = 1e-5;
  for (let y = 1.5; y <= 2.3; y += 0.05) {
    near(owlDiscRho(0.01, y), owlDiscRho(-0.01, y), 1e-12, `symmetric at y ${y.toFixed(2)}`);
    const slope = (owlDiscRho(h, y) - owlDiscRho(0, y)) / h;
    assert.ok(Math.abs(slope) < 0.01, `no crease at y ${y.toFixed(2)} (${slope})`);
  }
  const creased = (x: number, y: number): number => Math.min(owlLobeRho(x, y, -1), owlLobeRho(x, y, 1));
  assert.ok(Math.abs((creased(h, 1.9) - creased(0, 1.9)) / h) > 0.5, 'the check does see a crease');
  // one disc through the beak root: from the beak root up to between the eyes it is fully cream and inside the dish
  for (let y = OWL_BEAK_84.y; y <= F.eyeY; y += 0.02) assert.ok(owlFaceField(0, y).cream >= 0.995, `cream at the centre at y ${y.toFixed(2)} (${owlFaceField(0, y).cream})`);
  // the waist: the outline on the centre line lies a little inside the lobe tops and bottoms (0.08 to 0.2 units), never cut through
  const outlineY = (x: number, from: number, dir: number): number => {
    let y = from;
    while (owlDiscRho(x, y) < 1) y += dir * 0.0005;
    return y;
  };
  const topC = outlineY(0, F.discY, 1);
  const topL = outlineY(F.discX, F.discY, 1);
  const botC = outlineY(0, F.discY, -1);
  const botL = Math.max(...[F.discX - 0.1, F.discX, F.discX + 0.1].map((x) => outlineY(x, F.discY, -1)));
  assert.ok(topL - topC >= 0.08 && topL - topC <= 0.2, `shallow top waist ${(topL - topC).toFixed(3)}`);
  assert.ok(botC - botL >= 0.05 && botC - botL <= 0.2, `shallow chin waist ${(botC - botL).toFixed(3)}`);
  assert.ok(botC < OWL_BEAK_84.y - 0.1, 'the chin runs below the beak root');
  // 3 feather tips on each lower half: prominent local maxima (above 30% of the ripple depth) of the outline's reach from the lobe centre. On the lobe's own ellipse the
  // reach is exactly 1 / rho, sampled finely
  let tips = 0;
  const reach = (th: number): number => 1 / owlLobeRho(F.discX + F.discRx * Math.cos(th), F.discY + F.discRy * Math.sin(th), 1);
  for (let i = 1; i < 1439; i++) {
    const th = -Math.PI + (Math.PI * i) / 1440;
    const r0 = reach(th);
    if (r0 > reach(th - Math.PI / 1440) && r0 >= reach(th + Math.PI / 1440) && r0 - 1 > 0.3 * F.scallop) tips++;
  }
  assert.equal(tips, 3, 'three tips on the lower half of each lobe');
  // the lip: across the outline the height rises monotonically from the dish to its top and falls monotonically to the head beyond (one smooth swell: no ring, no step)
  const prof: number[] = [];
  for (let k = 0; k <= 200; k++) {
    const t = 0.5 + k * 0.004; // along the lobe's outer side line, rho from about 0.5 to 1.3
    prof.push(owlFaceField(F.discX + F.discRx * t, F.discY).dh);
  }
  const peak = prof.indexOf(Math.max(...prof));
  for (let k = Math.max(1, peak - 80); k <= peak; k++) assert.ok(prof[k]! >= prof[k - 1]! - 1e-6, `rises to the lip (${k})`);
  // beyond the lip it falls back to the head; the only later rise allowed is the eye socket's far tail (R2, unchanged), far below a ring (under 2% of the lip height)
  let low = prof[peak]!;
  for (let k = peak + 1; k < prof.length; k++) {
    low = Math.min(low, prof[k]!);
    assert.ok(prof[k]! - low <= 0.02 * F.lip, `no second swell beyond the lip (${k}: ${(prof[k]! - low).toExponential(2)})`);
  }
  assert.ok(Math.max(...prof) <= 0.02 && Math.abs(prof[prof.length - 1]!) < 1e-4, 'a shallow lip, back on the head beyond the disc (only the far tail of the eye socket remains)');
  for (let k = 1; k < prof.length; k++) assert.ok(Math.abs(prof[k]! - prof[k - 1]!) < 0.002, 'no step');
  // the lower lid: Fresh (rest 0.1) tucked at least 0.05 rad deeper than the old edge, which lay on the face line; from rest 0.2 on (Wilted 0.35) as before
  const lid = (rest: number): number => -new OwlLid(owlLidSpecOf({ r: 0.3, ia: OWL_EYE.ia, upper: 0, rest })).edge(0, 0);
  const old = (rest: number): number => OWL_EYE.ia * (1 - 0.3 * rest);
  assert.ok(lid(0.1) - old(0.1) >= 0.05, `Fresh lower lid tucked (${lid(0.1).toFixed(3)} vs ${old(0.1).toFixed(3)})`);
  for (const rest of [0.2, 0.35, 0.6]) near(lid(rest), old(rest), 1e-12, `rest ${rest} unchanged`);
  near(new OwlLid(owlLidSpecOf({ r: 0.3, ia: OWL_EYE.ia, upper: 0, rest: 0.1 })).edge(0, 1), new OwlLid(owlLidSpecOf({ r: 0.3, ia: OWL_EYE.ia, upper: 0, rest: 0.35 })).edge(0, 1), 1e-12, 'the blink still closes to the same middle');
});

test('owl face and eyes in motion (R8): over the idle head tilt (+-0.24) and a tap sampled every 25 ms, Fresh and Wilted, the eyeball never comes out of the face where it was hidden and no gap opens between ball and face (the face around each eye rolls with the eye)', () => {
  const rotX = (v: number[], a: number): number[] => [v[0]!, v[1]! * Math.cos(a) - v[2]! * Math.sin(a), v[1]! * Math.sin(a) + v[2]! * Math.cos(a)];
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const sc = buildScene(owl(), h);
    const body = part(sc.parts, 'body');
    const k = body.scale[0];
    const surf = new OwlSurface(owlShapeOf(body.params), k);
    const lifts: number[] = [];
    for (let t = 0; t <= REACTION_MS; t += 25) lifts.push(reactionPose(t / REACTION_MS, h !== 'fresh', { height: sc.framing.height, width: 1 }).headLift);
    const entry = new Map<string, { a: number; vis: number }>();
    const measure = (lift: number, roll: number): { lift: number; gap: number } => {
      const theta = sc.headGroup.tilt - lift;
      surf.update(theta, roll);
      const S = surf.positions;
      const N = surf.normals;
      let worstLift = -Infinity;
      let worstGap = -Infinity;
      for (const side of ['left', 'right']) {
        const e = part(sc.parts, `owl-eye-${side}`);
        const q = owlPartPose([e.position[0], e.position[1], e.position[2]], { rw: e.params.rw!, rcy: e.params.rcy! }, 0, roll);
        const turn = (v: number[]): number[] => rotX([Math.cos(q.roll) * v[0]! - Math.sin(q.roll) * v[1]!, Math.sin(q.roll) * v[0]! + Math.cos(q.roll) * v[1]!, v[2]!], theta);
        const c0 = rotX([q.x, q.y, q.z], theta);
        const c = [c0[0]! + surf.pivot[0], c0[1]! + surf.pivot[1], c0[2]! + surf.pivot[2]];
        const F0 = turn([e.params.fx!, e.params.fy!, e.params.fz!]);
        const fl = Math.hypot(...F0);
        const f = F0.map((v) => v / fl);
        const up = [-f[0]! * f[1]!, 1 - f[1]! * f[1]!, -f[2]! * f[1]!];
        const ul = Math.hypot(...up);
        const U = up.map((v) => v / ul);
        const R = [f[1]! * U[2]! - f[2]! * U[1]!, f[2]! * U[0]! - f[0]! * U[2]!, f[0]! * U[1]! - f[1]! * U[0]!];
        const signed = (p: number[]): number => {
          let m = Infinity;
          let mi = 0;
          for (let i = 0; i < S.length; i += 3) {
            const d = (S[i]! * k - p[0]!) ** 2 + (S[i + 1]! * k - p[1]!) ** 2 + (S[i + 2]! * k - p[2]!) ** 2;
            if (d < m) [m, mi] = [d, i];
          }
          return (p[0]! - S[mi]! * k) * N[mi]! + (p[1]! - S[mi + 1]! * k) * N[mi + 1]! + (p[2]! - S[mi + 2]! * k) * N[mi + 2]!;
        };
        for (let az = 0; az < 12; az++) {
          const ph = (2 * Math.PI * az) / 12;
          const dir = [0, 1, 2].map((j) => Math.cos(ph) * R[j]! + Math.sin(ph) * U[j]!);
          const at = (ang: number): number => signed([0, 1, 2].map((j) => c[j]! + e.params.r! * (Math.cos(ang) * f[j]! + Math.sin(ang) * dir[j]!)));
          const key = `${side}${az}`;
          if (!entry.has(key)) {
            let a = 0.6;
            while (at(a) > 0 && a < 1.5) a += 0.005;
            entry.set(key, { a, vis: at(a - 0.04) });
          }
          const { a, vis } = entry.get(key)!;
          worstLift = Math.max(worstLift, at(a + 0.04));
          worstGap = Math.max(worstGap, at(a - 0.04) - vis);
        }
      }
      return { lift: worstLift, gap: worstGap };
    };
    measure(0, 0); // rest: where the ball enters the face
    for (const lift of lifts) {
      for (const roll of [-0.24, 0, 0.24]) {
        const m = measure(lift, roll);
        assert.ok(m.lift < 0, `${h} lift ${lift.toFixed(3)} roll ${roll}: the hidden edge of the ball stays inside the face (${m.lift.toFixed(4)})`);
        assert.ok(m.gap < 0.005, `${h} lift ${lift.toFixed(3)} roll ${roll}: no gap opens (${m.gap.toFixed(4)})`);
      }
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
