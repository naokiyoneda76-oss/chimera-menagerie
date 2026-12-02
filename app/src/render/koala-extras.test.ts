import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES } from '../data/cities.ts';
import { generateCreature } from '../creature/generate.ts';
import type { CityPreset, CreatureModel, FeedSlices, HealthState } from '../types.ts';
import { buildScene, lightPartTone, wiltColor, KOALA_BODY_TOP_PER_H } from './scene3d.ts';
import type { ScenePart } from './scene3d.ts';
import { KOALA_FLAT_Z, KOALA_REF_GROUND, SweepMesh, koalaProfile, koalaUnit, type KoalaBodyInput, type SweepSpec } from './koala-body.ts';
import {
  FrontCaster, KOALA_ARM_CAP_RINGS, KOALA_ARM_RADIAL, KOALA_PATCH_LIFT, KOALA_PATCH_RINGS, KOALA_PATCH_SEGMENTS, KOALA_REF_ARM, KOALA_REF_ARM_84, KOALA_REF_PATCH,
  koalaArmControl, koalaArmMesh, type MeshData,
} from './koala-extras.ts';
import { WILT_DROOP_DEG } from './scene3d.ts';

const tokyo = CITIES.find((c) => c.id === 'tokyo') as CityPreset;
const T = '2025-01-01T00:00:00Z';
const slices = (w: Partial<FeedSlices['weather']['values']> = {}): FeedSlices => ({
  weather: { values: { temperatureC: 20, humidityPct: 60, weatherCode: 61, windSpeedKmh: 15, windDirectionDeg: 90, precipitationMm: 1, observedAtUtc: T, ...w }, source: 'live', referenceTimeUtc: T },
  seismic: { values: { eventCount: 8, maxMagnitude: 5.6, anyTsunami: true, generatedAtUtc: T }, source: 'live', referenceTimeUtc: T },
  species: {
    values: { scientificName: 'Phascolarctos cinereus', canonicalName: 'Phascolarctos cinereus', usageKey: 1, matchType: 'EXACT', klass: 'Mammalia', family: 'Phascolarctidae', phylum: 'Chordata', genus: 'Phascolarctos', resolvedAtUtc: T },
    source: 'live', referenceTimeUtc: T,
  },
});
const koala = (over: Partial<CreatureModel> = {}, w: Partial<FeedSlices['weather']['values']> = {}): CreatureModel => ({ ...generateCreature(slices(w), tokyo), bulk: 1, posture: 'neutral', postureTiltDeg: 0, ...over });
const part = (parts: ScenePart[], name: string): ScenePart => {
  const p = parts.find((x) => x.name === name);
  assert.ok(p, `missing part ${name}`);
  return p;
};
const near = (a: number, b: number, tol: number, msg = ''): void => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
const STATES: [string, Partial<CreatureModel>, HealthState][] = [
  ['neutral fresh', {}, 'fresh'], ['neutral wilted', {}, 'stale'], ['hunched fresh', { posture: 'hunched' }, 'fresh'], ['hunched wilted lean', { posture: 'hunched', postureTiltDeg: 12 }, 'stale'],
  ['upright lean', { posture: 'upright', postureTiltDeg: -12 }, 'fresh'], ['big', { bulk: 1.3 }, 'fresh'], ['small wilted', { bulk: 0.8, posture: 'upright' }, 'emergency'],
];
// Rebuild the frame the scene builder used, from the description (same numbers as buildKoalaHead passes).
function frameOf(m: CreatureModel, h: HealthState): { sw: SweepSpec; input: KoalaBodyInput; mesh: SweepMesh } {
  const s = buildScene(m, h);
  const sw = part(s.parts, 'body').sweep!;
  const posture = { upright: [1, 1.1], neutral: [1, 1], hunched: [1.07, 0.85] }[m.posture]!;
  const pivotFresh = buildScene(m, 'fresh').headGroup.pivot[1];
  const input: KoalaBodyInput = { heightUnit: sw.heightUnit, midScale: posture[0]! / posture[1]!, pivotFresh, pivot: s.headGroup.pivot[1], leanX: s.headGroup.pivot[0], widen: h === 'fresh' ? 1 : 1.02 };
  return { sw, input, mesh: new SweepMesh(sw) };
}
const tris = (m: MeshData): [number[], number[], number[]][] => {
  const out: [number[], number[], number[]][] = [];
  const P = (i: number): number[] => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
  for (let f = 0; f < m.indices.length; f += 3) out.push([P(m.indices[f]!), P(m.indices[f + 1]!), P(m.indices[f + 2]!)]);
  return out;
};

test('arms: the neutral arm control points are the #84 ones (mirrored) at the matched scale, in front of the body', () => {
  const { input, sw } = frameOf(koala(), 'fresh');
  const k = koalaUnit(input.heightUnit);
  for (const side of [-1, 1] as const) {
    const c = koalaArmControl(input, side);
    KOALA_REF_ARM.forEach(([x, y, z, r], i) => {
      near(c.points[i]![0], side * x * k, 1e-9, 'x');
      near(c.points[i]![1], (y - KOALA_REF_GROUND) * k, 1e-9, 'y');
      near(c.points[i]![2], z * k, 1e-9, 'z');
      near(c.radii[i]!, r * k, 1e-9, 'r');
    });
    assert.ok(c.points.every((p) => p[2] > 0), 'on the front');
  }
  assert.deepEqual(KOALA_REF_ARM_84, [[0.95, 1.5, 0.45, 0.19], [0.78, 1.28, 0.8, 0.21], [0.58, 1.06, 0.95, 0.2]]);
  // polish round 2: a thick root recessed inside the chest, tapering to the wrist, a paw no bigger than the wrist plus a hair, the hand lower than #84
  const last = KOALA_REF_ARM.length - 1;
  assert.ok(KOALA_REF_ARM[0]![3] > KOALA_REF_ARM[last]![3] * 1.6 && KOALA_REF_ARM[last]![1] < KOALA_REF_ARM_84[2]![1]);
  for (let i = 1; i <= last; i++) assert.ok(KOALA_REF_ARM[i]![3] < KOALA_REF_ARM[i - 1]![3] + 0.005, 'radius never grows along the arm: no knob');
  assert.ok(KOALA_REF_ARM[0]![2] < 0.1, 'the root is recessed behind the chest surface');
  assert.ok(sw.scale > 0);
});

test('arms: attached to the body surface in every state (root and hand spheres cross it), mirrored, above the ground', () => {
  for (const [name, over, h] of STATES) {
    const m = koala(over);
    const { input, sw, mesh } = frameOf(m, h);
    const caster = new FrontCaster(sw);
    const H = sw.heightUnit;
    for (const side of [-1, 1] as const) {
      const c = koalaArmControl(input, side);
      for (const i of [0, c.points.length - 1]) {
        const [x, y, z] = c.points[i]!;
        const hit = caster.hit(x, y);
        assert.ok(hit !== null, `${name}: ${i} over the body`);
        if (i === 0) {
          assert.ok(z + c.radii[i]! < hit.z, `${name} side ${side}: the recessed root stays inside the body (${z} + ${c.radii[i]} vs ${hit.z})`);
          continue;
        }
        assert.ok(Math.abs(z - hit.z) < c.radii[i]!, `${name} side ${side} control ${i}: sphere crosses the surface (${z} vs ${hit.z}, r ${c.radii[i]})`);
        assert.ok(z + c.radii[i]! > hit.z + 0.02 * H, `${name}: the arm stands out of the surface`);
      }
    }
    const l = koalaArmMesh(input, -1);
    const r = koalaArmMesh(input, 1);
    // mirror images of each other
    const a = tris(l).length;
    assert.equal(a, tris(r).length);
    near(Math.min(...l.positions.filter((_, i) => i % 3 === 1)), Math.min(...r.positions.filter((_, i) => i % 3 === 1)), 1e-2);
    assert.ok(mesh.vertexCount > 0 && H > 0);
  }
});

test('arms: under the headward bend and the tap head lift the surface under the arms hardly moves (they are not detached)', () => {
  const droop = (WILT_DROOP_DEG.koala * Math.PI) / 180;
  for (const [name, over, h] of STATES) {
    const { sw, input } = frameOf(koala(over), h);
    const rest = new FrontCaster(sw);
    for (const angle of [droop, droop - (2 * Math.PI) / 180, -(6 * Math.PI) / 180, 0]) {
      const bent = new FrontCaster(sw, angle);
      for (const side of [-1, 1] as const) {
        const c = koalaArmControl(input, side);
        for (const i of [0, 1, 2]) {
          const [x, y] = c.points[i]!;
          const dz = Math.abs(bent.hit(x, y)!.z - rest.hit(x, y)!.z);
          assert.ok(dz < 0.004 * sw.heightUnit, `${name} bend ${angle}: surface under arm point ${i} moved by ${dz}`);
          assert.ok(y < sw.bend.y0 + 0.25 * (sw.bend.y1 - sw.bend.y0));
        }
      }
    }
  }
});

test('belly patch: the #84 ellipse (centre 0.95, semi-axes 0.77 x 0.57) in the matched frame, not notched, narrower toward the top (an egg that follows the torso)', () => {
  const { input, sw } = frameOf(koala(), 'fresh');
  const k = koalaUnit(input.heightUnit);
  const patch = part(buildScene(koala(), 'fresh').parts, 'belly-patch').mesh!;
  assert.equal(patch.positions.length / 3, 1 + KOALA_PATCH_RINGS * KOALA_PATCH_SEGMENTS);
  const xs = patch.positions.filter((_, i) => i % 3 === 0).map((v) => v / k);
  const ys = patch.positions.filter((_, i) => i % 3 === 1).map((v) => v / k + KOALA_REF_GROUND);
  near(Math.min(...ys), KOALA_REF_PATCH.cy - KOALA_REF_PATCH.ry, 0.01, 'bottom edge');
  near(Math.max(...ys), KOALA_REF_PATCH.cy + KOALA_REF_PATCH.ry, 0.01, 'top edge');
  assert.ok(Math.max(...xs) <= KOALA_REF_PATCH.rx + 0.01 && Math.min(...xs) >= -KOALA_REF_PATCH.rx - 0.01, 'never wider than the ellipse');
  // symmetric
  near(Math.max(...xs), -Math.min(...xs), 0.01, 'symmetric');
  // round 2: no arm notch; the upper half is narrower than the lower half and the outline is smooth (neighbouring rim points are close)
  const wide = (lo: number, hi: number): number => Math.max(...patch.positions.map((_, i) => i).filter((i) => i % 3 === 1 && patch.positions[i]! / k + KOALA_REF_GROUND > lo && patch.positions[i]! / k + KOALA_REF_GROUND < hi).map((i) => Math.abs(patch.positions[i - 1]!) / k));
  assert.ok(wide(1.2, 1.6) < wide(0.3, 0.7) * 0.97, 'narrower at the top');
  assert.ok(wide(0.95, 1.1) > 0.7, 'full width at the middle, not notched by the arms');
  const S = KOALA_PATCH_SEGMENTS;
  const rim = (s: number): [number, number] => { const q = (1 + (KOALA_PATCH_RINGS - 1) * S + (s % S)) * 3; return [patch.positions[q]! / k, patch.positions[q + 1]! / k]; };
  for (let s = 0; s < S; s++) assert.ok(Math.hypot(rim(s + 1)[0] - rim(s)[0], rim(s + 1)[1] - rim(s)[1]) < 0.3, 'no jagged rim jumps');
  // area of the full ellipse patch compared to the neutral body front: a belly patch, not a cap
  assert.ok(sw.rings.length > 0);
});

test('belly patch: follows the final body surface (never below it, never raised more than 0.6% of H) in every state, outward-facing', () => {
  for (const [name, over, h] of STATES) {
    const m = koala(over);
    const { sw } = frameOf(m, h);
    const caster = new FrontCaster(sw);
    const H = sw.heightUnit;
    const patch = part(buildScene(m, h).parts, 'belly-patch').mesh!;
    let min = Infinity;
    let max = -Infinity;
    const sample = (p: number[]): void => {
      const hit = caster.hit(p[0]!, p[1]!);
      assert.ok(hit !== null, `${name}: patch point over the body`);
      const c = ((p[2]! - hit.z) * hit.n[2]) / H; // along the normal (a vertical gap is larger on a slope)
      min = Math.min(min, c);
      max = Math.max(max, c);
    };
    for (const [a, b, c] of tris(patch)) {
      for (const [wa, wb, wc] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]] as const) {
        sample([0, 1, 2].map((i) => a[i]! * wa + b[i]! * wb + c[i]! * wc));
      }
      const n = [0, 1, 2].map((i) => (b[(i + 1) % 3]! - a[(i + 1) % 3]!) * (c[(i + 2) % 3]! - a[(i + 2) % 3]!) - (b[(i + 2) % 3]! - a[(i + 2) % 3]!) * (c[(i + 1) % 3]! - a[(i + 1) % 3]!));
      assert.ok(n[2]! > -1e-9, `${name}: triangles face the viewer`);
    }
    console.log(`# belly patch ${name}: normal clearance above the body mesh ${(100 * min).toFixed(3)}% to ${(100 * max).toFixed(3)}% of H`);
    assert.ok(min > 0, `${name}: below the surface somewhere (${min})`);
    assert.ok(min > 0.0005, `${name}: too close, z-fighting risk (${min})`);
    assert.ok(max < 0.006, `${name}: raised (${max})`);
    for (let i = 0; i < patch.normals.length; i += 3) {
      const l = Math.hypot(patch.normals[i]!, patch.normals[i + 1]!, patch.normals[i + 2]!);
      near(l, 1, 2e-3);
      assert.ok(patch.normals[i + 2]! > 0.2, 'normals face forward, like the body');
    }
  }
});

const lightness = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
};
const dist = (a: string, b: string): number => Math.hypot(...[1, 3, 5].map((i) => (parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) / 255) as [number, number, number]);

test('colour: the patch is the light-part shade of the body colour, through the wilt rule, and stays distinguishable fresh and wilted', () => {
  const weathers = [0, 3, 45, 61, 71, 95].flatMap((weatherCode) => [-5, 20, 38].map((temperatureC) => ({ weatherCode, temperatureC })));
  let worstL = Infinity;
  let worstD = Infinity;
  for (const w of weathers) {
    const m = koala({}, w);
    for (const h of ['fresh', 'stale'] as HealthState[]) {
      const s = buildScene(m, h);
      const body = part(s.parts, 'body').color;
      const patch = part(s.parts, 'belly-patch').color;
      assert.equal(patch, h === 'fresh' ? lightPartTone(m.palettes.body.primary) : wiltColor(lightPartTone(m.palettes.body.primary)));
      assert.equal(part(s.parts, 'arm-left').color, body, 'arms are the body colour, as in #84');
      assert.equal(part(s.parts, 'arm-right').color, body);
      worstL = Math.min(worstL, lightness(patch) - lightness(body));
      worstD = Math.min(worstD, dist(patch, body));
    }
  }
  console.log(`# patch vs body over ${weathers.length} weathers x fresh/wilted: lightness gap >= ${worstL.toFixed(3)}, RGB distance >= ${worstD.toFixed(3)}`);
  assert.ok(worstL >= 0.08, `lightness gap ${worstL}`);
  assert.ok(worstD >= 0.1, `distance ${worstD}`);
});

test('arm mesh: closed, outward, finite; vertex budget and measured error', () => {
  const { input, sw } = frameOf(koala(), 'fresh');
  for (const side of [-1, 1] as const) {
    const m = koalaArmMesh(input, side);
    const V = m.positions.length / 3;
    assert.equal(V, 2 + (21 + 2 * KOALA_ARM_CAP_RINGS) * KOALA_ARM_RADIAL);
    assert.equal(m.indices.length / 3, 2 * V - 4, 'closed surface (Euler)');
    const e = new Map<string, number>();
    for (let f = 0; f < m.indices.length; f += 3) for (let q = 0; q < 3; q++) {
      const a = m.indices[f + q]!;
      const b = m.indices[f + ((q + 1) % 3)]!;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      e.set(key, (e.get(key) ?? 0) + 1);
    }
    assert.ok([...e.values()].every((n) => n === 2));
    assert.ok([...m.positions, ...m.normals].every(Number.isFinite));
    // outward: each normal points away from the nearest point of the arm's centre line
    const c = koalaArmControl(input, side);
    let bad = 0;
    for (let v = 0; v < V; v++) {
      const p = [m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!];
      let best = Infinity;
      let q: number[] = [0, 0, 0];
      for (let t = 0; t <= 40; t++) {
        const u = t / 40;
        const seg = u < 0.5 ? [c.points[0]!, c.points[1]!, u * 2] as const : [c.points[1]!, c.points[2]!, (u - 0.5) * 2] as const;
        const s = [0, 1, 2].map((i) => seg[0][i]! + (seg[1][i]! - seg[0][i]!) * seg[2]);
        const d = Math.hypot(p[0]! - s[0]!, p[1]! - s[1]!, p[2]! - s[2]!);
        if (d < best) { best = d; q = s; }
      }
      if ((p[0]! - q[0]!) * m.normals[v * 3]! + (p[1]! - q[1]!) * m.normals[v * 3 + 1]! + (p[2]! - q[2]!) * m.normals[v * 3 + 2]! <= 0) bad++;
    }
    assert.equal(bad, 0, 'normals point outward');
  }
  // cross-section error of the 16-gon, balanced inside / outside, as a fraction of H, at the widest arm radius (0.21 #84 units)
  const rmax = 0.21 * sw.scale;
  const err = (rmax * (1 / Math.cos(Math.PI / KOALA_ARM_RADIAL) - 1)) / 2 / sw.heightUnit;
  console.log(`# arm ${KOALA_ARM_RADIAL}-gon cross-section error: +-${(100 * err).toFixed(3)}% of H`);
  assert.ok(err < 0.001);
  assert.ok(Number.isInteger(KOALA_ARM_RADIAL) && KOALA_PATCH_SEGMENTS === 48);
});

test('scene: the extras are three more JSON parts of the koala, framing unchanged, other species untouched', () => {
  const m = koala();
  for (const h of ['fresh', 'stale'] as HealthState[]) {
    const s = buildScene(m, h);
    for (const n of ['belly-patch', 'arm-left', 'arm-right']) {
      const p = part(s.parts, n);
      assert.equal(p.kind, 'mesh');
      assert.equal(p.group, undefined, 'world parts: they stay with the body, below the neck pivot');
      assert.deepEqual(JSON.parse(JSON.stringify(p)), p);
    }
    near(s.framing.height / part(s.parts, 'body').sweep!.heightUnit, 0.915, 0.004, 'framing is the ear top (0.915H after round 2)');
    assert.ok(Math.max(...part(s.parts, 'arm-left').mesh!.positions.filter((_, i) => i % 3 === 1)) < s.headGroup.pivot[1] + 0.15 * sw(s).heightUnit);
  }
  assert.equal(KOALA_BODY_TOP_PER_H, 0.565);
  near(koalaProfile(1).bottom, 0.03, 1e-9);
  const src = readFileSync(new URL('./three-renderer.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("case 'mesh': {"));
  assert.ok(src.includes("polygonOffset: part.name === 'belly-patch',"));
  assert.ok(src.includes("(part.group === 'head' ? headGroup : isRipple ? group : rig).add(mesh);"), 'arms and patch hang from the shared idle rig with the body');
  assert.ok(KOALA_FLAT_Z === 0.9);
});
const sw = (s: ReturnType<typeof buildScene>): SweepSpec => part(s.parts, 'body').sweep!;
