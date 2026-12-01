// fresh-common/parts.js
// Three.js glue shared by the fresh-zoo species: turns field meshes and decals
// into matte clay materials and assembles a species definition into a Group.
import * as THREE from 'three';
import { contour, analyze } from './field.js';
import { makeDecal, strokePoints, applyGrain, spline, frame } from './surface.js';

export function toGeometry(m, withColor = true) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
  if (withColor && m.colors) g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  g.computeBoundingSphere();
  return g;
}

const matCache = new Map();
export function clay(color, { rough = 0.93, offset = true } = {}) {
  const key = color + ':' + rough + ':' + offset;
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: rough,
    metalness: 0,
    polygonOffset: offset,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  matCache.set(key, m);
  return m;
}

/** Puffy felt patch hugging the surface. opts = decal options + { color, rough } */
export function addDecal(group, field, o) {
  const d = makeDecal(field, o);
  const mesh = new THREE.Mesh(toGeometry(d, false), clay(o.color, { rough: o.rough ?? 0.95 }));
  mesh.userData.decal = d;
  group.add(mesh);
  return mesh;
}

/** Thin round stroke (brow, smile, seam) following a polyline projected on the surface. */
export function addStroke(group, field, pts, { radius = 0.012, color = 0x3a2418, lift = radius * 0.6, samples = 28, closed = false } = {}) {
  const sp = spline(pts, samples);
  const pr = strokePoints(field, sp, lift);
  const curve = new THREE.CatmullRomCurve3(pr.map((p) => new THREE.Vector3(...p)), closed);
  const geo = new THREE.TubeGeometry(curve, samples * 2, radius, 8, closed);
  const mesh = new THREE.Mesh(geo, clay(color, { rough: 0.9 }));
  group.add(mesh);
  const cap = new THREE.SphereGeometry(radius, 8, 6);
  for (const p of [pr[0], pr[pr.length - 1]]) {
    const c = new THREE.Mesh(cap, mesh.material);
    c.position.set(...p);
    group.add(c);
  }
  return mesh;
}

/** Layered felt eye: sclera, iris, pupil, highlight. look = [dx, dy] in units of the eye half-width. */
export function addEye(group, field, { c, n, up = [0, 1, 0], rx, ry = rx, sclera = 0xf2e6cb, iris = 0x4b2a1b, irisR = rx * 0.68, pupil = 0x120c0a, pupilR = irisR * 0.5, look = [0, 0], highlight = true, lidColor = null, s = 1 }) {
  const first = group.children.length;
  const common = { c, n, up };
  addDecal(group, field, { ...common, rx, ry, color: sclera, base: 0.004 * s, lift: 0.022 * s });
  const sh = [look[0] * rx, look[1] * ry];
  addDecal(group, field, { ...common, rx: irisR, ry: irisR, color: iris, base: 0.026 * s, lift: 0.012 * s, shift: sh });
  addDecal(group, field, { ...common, rx: pupilR, ry: pupilR, color: pupil, base: 0.036 * s, lift: 0.008 * s, shift: sh });
  if (highlight) {
    addDecal(group, field, { ...common, rx: pupilR * 0.42, ry: pupilR * 0.42, color: 0xffffff, base: 0.043 * s, lift: 0.004 * s, shift: [sh[0] + irisR * 0.28, sh[1] + irisR * 0.3], rings: 3, segs: 16 });
    addDecal(group, field, { ...common, rx: pupilR * 0.2, ry: pupilR * 0.2, color: 0xffffff, base: 0.043 * s, lift: 0.003 * s, shift: [sh[0] - irisR * 0.22, sh[1] - irisR * 0.28], rings: 2, segs: 12 });
  }
  if (lidColor) {
    // thin dark rim around the eye
    addDecal(group, field, { ...common, rx: rx * 1.12, ry: ry * 1.12, color: lidColor, base: 0.002, lift: 0.02 * s });
  }
  for (const mesh of group.children.slice(first)) mesh.userData.blinkCenter = c;
}

/** A solid smooth-shaded mesh with a flat clay colour, oriented so +z points along dir. */
export function addSolid(group, geometry, color, pos, dir = [0, 0, 1], scale = [1, 1, 1], up = [0, 1, 0]) {
  const m = new THREE.Mesh(geometry, clay(color, { rough: 0.92, offset: false }));
  const f = frame(dir, up);
  const mat = new THREE.Matrix4().makeBasis(new THREE.Vector3(...f.t1), new THREE.Vector3(...f.t2), new THREE.Vector3(...f.n));
  m.quaternion.setFromRotationMatrix(mat);
  m.position.set(...pos);
  m.scale.set(...scale);
  group.add(m);
  return m;
}

/**
 * Assemble a species definition:
 *   def = { field, voxel, bounds?, colorize?(mesh), grain?, details?(group, field) }
 * Returns { group, mesh, report }.
 */
export function assemble(def) {
  const group = new THREE.Group();
  const mesh = contour(def.field, { voxel: def.voxel, bounds: def.bounds });
  if (def.colorize) def.colorize(mesh, def.field);
  applyGrain(mesh, def.grain ?? 0.045, def.grainFreq ?? 36);
  const body = new THREE.Mesh(
    toGeometry(mesh),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 })
  );
  body.name = 'body';
  group.add(body);
  const details = new THREE.Group();
  details.name = 'details';
  group.add(details);
  if (def.details) def.details(details, def.field, mesh);
  return { group, mesh, report: analyze(mesh) };
}

export { analyze };

/** Stroke whose (x,y) points are looked up on the front surface (ray along -z). */
export function addFrontStroke(group, field, xy, opts) {
  const pts = xy.map(([x, y]) => {
    const h = field.frontAt(x, y);
    if (!h) throw new Error(`no surface at ${x},${y}`);
    return h.p;
  });
  return addStroke(group, field, pts, opts);
}

/** Decal placed on the front surface at (x,y). */
export function addFrontDecal(group, field, x, y, o) {
  const h = field.frontAt(x, y);
  if (!h) throw new Error(`no surface at ${x},${y}`);
  return addDecal(group, field, { c: h.p, n: h.n, ...o });
}
