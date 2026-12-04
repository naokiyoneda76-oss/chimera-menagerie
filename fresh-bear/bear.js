// fresh-bear/bear.js
// Bear modelled only from the supplied reference picture of the bear.
//
// Core design ("one egg spine"): head, shoulders and belly are ONE tapered
// tube swept along a vertical Catmull-Rom spine (wide low belly -> narrower
// crown), flattened a little front-to-back. There is no neck or head object.
// Ears, muzzle, nose, arms and feet are extra tubes / ellipsoids in the same
// implicit field, so they grow out of that surface as smooth bumps; the
// muzzle and arm creases are the exponential smooth-union blend zone.
import { Field } from '../fresh-common/field.js';
import { spine } from '../fresh-common/surface.js';
import { assemble, addDecal, addEye, addFrontStroke, addFrontDecal } from '../fresh-common/parts.js';

const FUR = 0xa65a3a;
const MUZZLE = 0xe0a66e;
const NOSE = 0x40241a;
const EAR_IN = 0xd9955c;

export function define() {
  const field = new Field({ k: 17 });
  const sp = spine([[0, 1.12, 0, 1.15], [0, 1.55, 0, 1.1], [0, 2.0, 0, 0.87]], 28);
  field.tube(sp.pts, sp.rad, FUR, { flat: { n: [0, 0, 1], c: [0, 0, 0], s: 0.88 }, tag: 'egg' });
  // ears
  for (const s of [-1, 1]) {
    field.ellipsoid([s * 0.66, 2.72, -0.08], [0.3, 0.3, 0.15], FUR, { rot: [0, 0, -s * 0.35] });
  }
  // muzzle + nose
  field.ellipsoid([0, 1.95, 0.66], [0.44, 0.35, 0.28], MUZZLE);
  field.ellipsoid([0, 2.07, 0.97], [0.19, 0.13, 0.12], NOSE);
  // arms hugging the belly
  for (const s of [-1, 1]) {
    const a = spine([[s * 0.9, 1.62, 0.5, 0.19], [s * 0.7, 1.4, 0.8, 0.21], [s * 0.5, 1.2, 0.93, 0.21]], 20);
    field.tube(a.pts, a.rad, FUR, { tag: 'arm' });
    // short legs and round feet
    field.tube([[s * 0.52, 0.5, 0.2], [s * 0.52, 0.22, 0.34]], [0.26, 0.25], FUR);
    field.ellipsoid([s * 0.52, 0.17, 0.38], [0.26, 0.17, 0.28], FUR);
  }
  field.sphere([0, 0.55, -1.0], 0.17, FUR); // tail nub

  return {
    field,
    voxel: 0.023,
    details(g, f) {
      // felt appliqué on top of the muzzle bulge: tan patch and dark nose
      addFrontDecal(g, f, 0, 1.98, { rx: 0.4, ry: 0.28, color: MUZZLE, base: 0.004, lift: 0.012 });
      addFrontDecal(g, f, 0, 2.08, { rx: 0.17, ry: 0.115, color: NOSE, base: 0.02, lift: 0.04 });
      for (const s of [-1, 1]) {
        addFrontDecal(g, f, s * 0.62, 2.7, { rx: 0.17, ry: 0.17, color: EAR_IN, base: 0.004, lift: 0.014 });
        addEye(g, f, { ...(() => { const h = f.frontAt(s * 0.33, 2.23); return { c: h.p, n: h.n }; })(), rx: 0.11, ry: 0.11, irisR: 0.088, pupilR: 0.045, look: [-s * 0.1, 0.0], sclera: 0xf1e4ca, iris: 0x3a2217, lidColor: 0x40241a, s: 0.9 });
      }
      addFrontStroke(g, f, [[-0.48, 2.47], [-0.36, 2.53], [-0.24, 2.55]], { radius: 0.017, color: 0x5a3220 });
      addFrontStroke(g, f, [[0.3, 2.5], [0.4, 2.48], [0.5, 2.42]], { radius: 0.017, color: 0x5a3220 });
      addFrontStroke(g, f, [[-0.15, 1.9], [-0.06, 1.84], [0.05, 1.84], [0.15, 1.9]], { radius: 0.012, color: 0x4a2a1c, lift: 0.03 });
    },
  };
}

export function build() {
  return assemble(define());
}

export const view = { turn: 0, elevation: 0.04, target: [0, 1.42, 0], fit: [3.4, 3.0], shadow: 3.8 };
