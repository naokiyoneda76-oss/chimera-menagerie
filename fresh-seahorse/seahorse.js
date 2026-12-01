// Procedural seahorse, built only from code.
//
// Parts
//   1. skin   : ONE swept tube along a single spine, tail tip -> tail curl -> pear body -> neck -> head -> snout.
//               Body, neck and head are the same surface, so the silhouette is continuous (no collars, no rings).
//   2. mouth  : a lathe (lip roll + hollow) that caps the open end of the snout.
//   3. crown  : round-tipped knobs (lathe) on the crest line from forehead to back of head, plus a low ridge.
//   4. eyes   : sclera / iris / pupil / highlights / lash, placed with the skin's own surface function.
//   5. smile  : a thin tube that follows the cheek surface.
import * as THREE from 'three';

// ---------------------------------------------------------------------------------------------
// Spine. [x, y, z, radius]. Side view (x right, y up). Order: tail tip -> head -> snout end.
// Radius is the tube radius at that control point; it is interpolated with a monotone cubic,
// so the pear body, thick neck, round head and tubular snout come out of one smooth profile.
// ---------------------------------------------------------------------------------------------
const CP = [
  // tail: tapering spiral curled under the body (user-specified design)
  [0.30, -1.32, 0.05, 0.014],
  [0.43, -1.22, 0.05, 0.030],
  [0.62, -1.30, 0.04, 0.052],
  [0.66, -1.58, 0.03, 0.075],
  [0.32, -1.80, 0.02, 0.100],
  [-0.07, -1.69, 0.01, 0.130],
  [-0.17, -1.35, 0.0, 0.170],
  // pear body (widest low, narrowing upward)
  [-0.11, -1.09, 0.0, 0.420],
  [-0.05, -0.88, 0.0, 0.670],
  [0.0, -0.55, 0.0, 0.900],
  [0.0, -0.10, 0.0, 1.000],
  [0.0, 0.35, 0.0, 0.920],
  [-0.02, 0.80, 0.0, 0.720],
  // thick neck rising from the top of the body, leaning back a little
  [-0.08, 1.20, 0.0, 0.540],
  [-0.17, 1.60, 0.0, 0.460],
  [-0.27, 2.00, 0.0, 0.420],
  [-0.28, 2.41, 0.0, 0.410],
  // neck rolls forward into the round head
  [-0.09, 2.83, 0.0, 0.450],
  [0.19, 3.07, 0.0, 0.550],
  [0.54, 3.18, 0.0, 0.550],
  [1.04, 3.14, 0.0, 0.400],
  // tubular snout (last three points are collinear)
  [1.30, 3.06, 0.0, 0.220],
  [1.55, 3.03, 0.0, 0.170],
  [1.80, 3.00, 0.0, 0.170],
  [2.00, 2.976, 0.0, 0.170],
];
const NCP = CP.length;
const I = (i) => i / (NCP - 1); // control index -> curve parameter t

const spine = new THREE.CatmullRomCurve3(
  CP.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
  false,
  'centripetal'
);
spine.arcLengthDivisions = 4000;

// Monotone piecewise cubic Hermite (PCHIP) so radius never overshoots between control points.
function makePchip(xs, ys) {
  const n = xs.length;
  const h = [];
  const d = [];
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1] - xs[i];
    d[i] = (ys[i + 1] - ys[i]) / h[i];
  }
  const edge = (h0, h1, d0, d1) => {
    let s = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (Math.sign(s) !== Math.sign(d0)) s = 0;
    else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > 3 * Math.abs(d0)) s = 3 * d0;
    return s;
  };
  const m = new Array(n).fill(0);
  m[0] = edge(h[0], h[1], d[0], d[1]);
  m[n - 1] = edge(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (x) => {
    let k = 0;
    while (k < n - 2 && x > xs[k + 1]) k++;
    const t = THREE.MathUtils.clamp((x - xs[k]) / h[k], 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[k] +
      (t3 - 2 * t2 + t) * h[k] * m[k] +
      (-2 * t3 + 3 * t2) * ys[k + 1] +
      (t3 - t2) * h[k] * m[k + 1]
    );
  };
}
const radiusAt = makePchip(CP.map((_, i) => I(i)), CP.map((p) => p[3]));

const Z = new THREE.Vector3(0, 0, 1);

/** Frame of the spine at curve parameter t. N points to the back/top side, B to the viewer side. */
function frame(t) {
  const tt = THREE.MathUtils.clamp(t, 0, 1);
  const P = spine.getPoint(tt);
  const T = spine.getTangent(tt).normalize();
  const N = new THREE.Vector3().crossVectors(Z, T).normalize();
  const B = new THREE.Vector3().crossVectors(T, N).normalize();
  return { t: tt, P, T, N, B, r: radiusAt(tt) };
}

/**
 * Point and outward normal on the skin.
 * theta = 0: +z side (side of the face), PI/2: crest side (top/back), PI: -z side, -PI/2: throat/belly.
 */
function surface(t, theta, lift = 0) {
  const f = frame(t);
  const e = 0.002;
  const a = spine.getPoint(THREE.MathUtils.clamp(t - e, 0, 1));
  const b = spine.getPoint(THREE.MathUtils.clamp(t + e, 0, 1));
  const ds = a.distanceTo(b) || 1;
  const drds = (radiusAt(THREE.MathUtils.clamp(t + e, 0, 1)) - radiusAt(THREE.MathUtils.clamp(t - e, 0, 1))) / ds;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const radial = new THREE.Vector3().addScaledVector(f.B, c).addScaledVector(f.N, s);
  const pos = f.P.clone().addScaledVector(radial, f.r + lift);
  const normal = radial.clone().addScaledVector(f.T, -drds).normalize();
  return { pos, normal, frame: f };
}

// ---------------------------------------------------------------------------------------------
// Colours: warm gold (body) -> amber (neck) -> deep amber-orange (crest/head)
// ---------------------------------------------------------------------------------------------
const col = (h) => new THREE.Color(h);
const GOLD = col('#e9b43c');
const AMBER = col('#e58a26');
const DEEP = col('#cf5f1c');
const CREAM = col('#f9de94');
const SNOUT = col('#ee9a30');
const TAIL = col('#c4601a');
const SPOT = col('#f8dc86');
const BLUSH = col('#f08a5a');
// smoothstep that also works when a > b (reversed ramp)
const sstep = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Eye placement is shared between the skin colouring (keep spots away) and the eye meshes.
const EYE_T = I(19.3);
const EYE_THETA = THREE.MathUtils.degToRad(20);

function makeSpots() {
  const rnd = mulberry32(7);
  const spots = [];
  const eyeCenters = [surface(EYE_T, EYE_THETA).pos, surface(EYE_T, Math.PI - EYE_THETA).pos];
  const add = (count, i0, i1, r0, r1) => {
    let guard = 0;
    while (count > 0 && guard++ < 2000) {
      const t = I(i0 + (i1 - i0) * rnd());
      const theta = rnd() * Math.PI * 2;
      const rad = r0 + (r1 - r0) * rnd();
      const s = surface(t, theta);
      if (eyeCenters.some((c) => c.distanceTo(s.pos) < 0.42)) continue;
      if (spots.some((o) => o.pos.distanceTo(s.pos) < (o.rad + rad) * 1.15)) continue;
      spots.push({ pos: s.pos, rad });
      count--;
    }
  };
  add(30, 8.6, 12.4, 0.07, 0.17); // body: large pale dots
  add(16, 12.8, 16.6, 0.04, 0.075); // neck: medium
  add(10, 17.2, 19.2, 0.03, 0.055); // head/back of head: small
  return spots;
}

// ---------------------------------------------------------------------------------------------
// Skin: one swept tube, shared seam column, per-vertex colour.
// ---------------------------------------------------------------------------------------------
function buildSkin() {
  const RINGS = 900;
  const SEG = 88;
  const positions = new Float32Array(RINGS * SEG * 3);
  const colors = new Float32Array(RINGS * SEG * 3);
  const spots = makeSpots();
  const cheeks = [surface(I(19.9), THREE.MathUtils.degToRad(-30)).pos, surface(I(19.9), Math.PI + THREE.MathUtils.degToRad(30)).pos];
  const tmp = new THREE.Color();
  const v = new THREE.Vector3();
  const ts = [];
  for (let i = 0; i < RINGS; i++) ts.push(spine.getUtoTmapping(i / (RINGS - 1)));

  for (let i = 0; i < RINGS; i++) {
    const t = ts[i];
    const f = frame(t);
    for (let j = 0; j < SEG; j++) {
      const theta = (j / SEG) * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      v.copy(f.P).addScaledVector(f.B, f.r * c).addScaledVector(f.N, f.r * s);
      const k = (i * SEG + j) * 3;
      positions[k] = v.x;
      positions[k + 1] = v.y;
      positions[k + 2] = v.z;

      // base: gold body -> amber neck -> deeper crest
      tmp.copy(GOLD).lerp(AMBER, sstep(0.7, 2.3, v.y));
      tmp.lerp(DEEP, sstep(2.6, 3.7, v.y) * (0.25 + 0.45 * Math.max(0, s)));
      // snout is a little lighter
      tmp.lerp(SNOUT, sstep(I(19.5), I(22), t));
      // lighter throat/belly, only a tint (no plates, no rings)
      const belly = sstep(0.1, -0.95, s) * (1 - sstep(I(19), I(22), t));
      tmp.lerp(CREAM, belly * (t > I(7) ? 0.5 : 0));
      // tail darkens toward the tip
      tmp.lerp(TAIL, (1 - sstep(0, I(7), t)) * 0.75);
      // dots
      if (t > I(8) && t < I(19.5)) {
        let w = 0;
        for (const sp of spots) {
          const d = v.distanceTo(sp.pos);
          if (d < sp.rad) w = Math.max(w, 1 - sstep(sp.rad * 0.55, sp.rad, d));
        }
        if (w > 0) tmp.lerp(SPOT, w * 0.75);
      }
      // blush on the cheeks
      for (const ch of cheeks) {
        const d = v.distanceTo(ch);
        if (d < 0.3) tmp.lerp(BLUSH, (1 - sstep(0.08, 0.3, d)) * 0.55);
      }
      colors[k] = tmp.r;
      colors[k + 1] = tmp.g;
      colors[k + 2] = tmp.b;
    }
  }

  const index = [];
  for (let i = 0; i < RINGS - 1; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = i * SEG + j;
      const b = i * SEG + ((j + 1) % SEG);
      const c = (i + 1) * SEG + j;
      const d = (i + 1) * SEG + ((j + 1) % SEG);
      index.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();

  // make sure faces point outward (frame handedness); flip winding if not
  const mid = Math.floor(RINGS * 0.4) * SEG;
  const f = frame(ts[Math.floor(RINGS * 0.4)]);
  const p = new THREE.Vector3(positions[mid * 3], positions[mid * 3 + 1], positions[mid * 3 + 2]).sub(f.P);
  const n = new THREE.Vector3(geo.attributes.normal.getX(mid), geo.attributes.normal.getY(mid), geo.attributes.normal.getZ(mid));
  if (n.dot(p) < 0) {
    const flipped = geo.index.array.slice();
    for (let q = 0; q < flipped.length; q += 3) {
      const tmpI = flipped[q + 1];
      flipped[q + 1] = flipped[q + 2];
      flipped[q + 2] = tmpI;
    }
    geo.setIndex(new THREE.BufferAttribute(flipped, 1));
    geo.computeVertexNormals();
  }
  return geo;
}

// ---------------------------------------------------------------------------------------------
// Mouth: lathe with a rolled lip and a hollow
// ---------------------------------------------------------------------------------------------
function buildMouth(skinMat) {
  const R = CP[NCP - 1][3];
  const prof = [
    [R, -0.08],
    [R * 1.0, 0.0],
    [R * 1.12, 0.05],
    [R * 1.24, 0.1],
    [R * 1.2, 0.15],
    [R * 1.0, 0.178],
    [R * 0.8, 0.16],
    [R * 0.66, 0.11],
    [R * 0.58, 0.04],
    [R * 0.54, -0.08],
    [R * 0.48, -0.2],
    [R * 0.3, -0.29],
    [0.002, -0.31],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve(prof);
  const K = 60;
  const pts = curve.getPoints(K - 1);
  const geo = new THREE.LatheGeometry(pts, 48);
  // colour by profile position
  const rim = col('#f28a3e');
  const pit0 = col('#9a3413');
  const pit1 = col('#2a0b05');
  const cols = new Float32Array(geo.attributes.position.count * 3);
  const c = new THREE.Color();
  const per = pts.length;
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const f = (i % per) / (per - 1);
    c.copy(SNOUT);
    c.lerp(rim, sstep(0.12, 0.3, f));
    c.lerp(pit0, sstep(0.5, 0.65, f));
    c.lerp(pit1, sstep(0.68, 0.9, f));
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = skinMat.clone();
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geo, mat);
  const end = frame(1);
  mesh.position.copy(end.P);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.T);
  return mesh;
}

// ---------------------------------------------------------------------------------------------
// Crown: round-tipped knobs along the crest line + a low ridge
// ---------------------------------------------------------------------------------------------
function buildKnobGeometry(size, len) {
  const a = size * 0.5;
  const raw = [
    [a * 2.6, -0.08],
    [a * 1.8, 0.02],
    [a * 1.2, 0.09],
    [a * 1.0, len * 0.5],
    [a * 1.05, len - size * 1.15],
    [size * 0.8, len - size * 0.7],
    [size * 0.98, len - size * 0.25],
    [size, len],
    [size * 0.9, len + size * 0.5],
    [size * 0.55, len + size * 0.86],
    [size * 0.2, len + size * 0.985],
    [0.001, len + size],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const pts = new THREE.SplineCurve(raw).getPoints(40);
  const geo = new THREE.LatheGeometry(pts, 28);
  const base = col('#dd7420');
  const tip = col('#f7b24d');
  const cols = new Float32Array(geo.attributes.position.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const y = geo.attributes.position.getY(i);
    c.copy(base).lerp(tip, sstep(len * 0.3, len + size, y));
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function buildCrown(skinMat) {
  const group = new THREE.Group();
  const knobMat = skinMat.clone();
  knobMat.side = THREE.DoubleSide; // lathe winding differs from the swept skin
  const knobs = [
    { i: 19.6, size: 0.125, len: 0.15 },
    { i: 19.0, size: 0.14, len: 0.2 },
    { i: 18.35, size: 0.13, len: 0.22 },
    { i: 17.65, size: 0.115, len: 0.2 },
    { i: 16.85, size: 0.1, len: 0.17 },
  ];
  for (const k of knobs) {
    const s = surface(I(k.i), Math.PI / 2, -0.07);
    const dir = s.normal.clone().addScaledVector(s.frame.T, -0.3).normalize();
    const mesh = new THREE.Mesh(buildKnobGeometry(k.size, k.len), knobMat);
    mesh.position.copy(s.pos);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    group.add(mesh);
  }
  // low ridge joining the knob bases (follows the crest, embedded in the skin)
  const ridgePts = [];
  for (let q = 0; q <= 40; q++) {
    const i = 20.0 - (20.0 - 16.5) * (q / 40);
    ridgePts.push(surface(I(i), Math.PI / 2, -0.03).pos);
  }
  const ridgeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ridgePts), 80, 0.05, 12, false);
  const rc = new Float32Array(ridgeGeo.attributes.position.count * 3);
  const rcol = col('#dd7420');
  for (let i = 0; i < ridgeGeo.attributes.position.count; i++) {
    rc[i * 3] = rcol.r;
    rc[i * 3 + 1] = rcol.g;
    rc[i * 3 + 2] = rcol.b;
  }
  ridgeGeo.setAttribute('color', new THREE.BufferAttribute(rc, 3));
  group.add(new THREE.Mesh(ridgeGeo, skinMat));
  return group;
}

// ---------------------------------------------------------------------------------------------
// Eyes
// ---------------------------------------------------------------------------------------------
function buildEye(theta) {
  const s = surface(EYE_T, theta, -0.045);
  const n = s.normal.clone().addScaledVector(s.frame.T, 0.3).normalize();
  const g = new THREE.Group();
  g.position.copy(s.pos);
  g.quaternion.setFromUnitVectors(Z, n);

  const sclera = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 40, 28),
    new THREE.MeshPhysicalMaterial({ color: '#fff4de', roughness: 0.25, clearcoat: 0.8 })
  );
  sclera.scale.set(1, 1, 0.62);
  g.add(sclera);

  const iris = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 40, 28),
    new THREE.MeshPhysicalMaterial({ color: '#8a4a14', roughness: 0.2, clearcoat: 1 })
  );
  iris.scale.set(0.82, 0.82, 0.47);
  iris.position.z = 0.083;

  const ring = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 40, 28),
    new THREE.MeshStandardMaterial({ color: '#4a210a', roughness: 0.4 })
  );
  ring.scale.set(0.97, 0.97, 0.42);
  ring.position.z = 0.077;
  g.add(ring);
  g.add(iris);

  const pupil = new THREE.Mesh(
    new THREE.SphereGeometry(0.083, 32, 24),
    new THREE.MeshPhysicalMaterial({ color: '#0d0705', roughness: 0.1, clearcoat: 1 })
  );
  pupil.scale.set(1, 1, 0.5);
  pupil.position.z = 0.1;
  g.add(pupil);

  const hiMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const h1 = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), hiMat);
  h1.position.set(0.055, 0.065, 0.14);
  const h2 = new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12), hiMat);
  h2.position.set(-0.05, -0.055, 0.135);
  g.add(h1, h2);

  // upper lid line / lash
  const lash = new THREE.Mesh(
    new THREE.TorusGeometry(0.205, 0.022, 10, 36, Math.PI * 0.85),
    new THREE.MeshStandardMaterial({ color: '#3a1a0a', roughness: 0.6 })
  );
  lash.rotation.z = Math.PI * 0.075;
  lash.position.z = 0.025;
  g.add(lash);
  return g;
}

function buildSmile() {
  const spec = [
    [21.3, -6],
    [20.6, -11],
    [20.0, -19],
    [19.55, -24],
    [19.2, -17],
  ];
  const pts = spec.map(([i, deg]) => surface(I(i), THREE.MathUtils.degToRad(deg), 0.004).pos);
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.011, 8, false);
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#8a3f12', roughness: 0.6 }));
}

// ---------------------------------------------------------------------------------------------
export function buildSeahorse() {
  const group = new THREE.Group();
  const skinMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.52,
    metalness: 0,
    sheen: 0.7,
    sheenColor: new THREE.Color('#ffd89a'),
    sheenRoughness: 0.55,
    clearcoat: 0.18,
    clearcoatRoughness: 0.5,
  });
  group.add(new THREE.Mesh(buildSkin(), skinMat));
  group.add(buildMouth(skinMat));
  group.add(buildCrown(skinMat));
  for (const theta of [EYE_THETA, Math.PI - EYE_THETA]) {
    const eye = buildEye(theta);
    eye.traverse((part) => { if (part.isMesh) part.userData.blinkCenter = eye.position.toArray(); });
    group.add(eye);
  }
  group.add(buildSmile());
  const mirrorSmile = buildSmile();
  mirrorSmile.scale.z = -1; // other cheek (same code, mirrored)
  group.add(mirrorSmile);
  return group;
}

/** Spine data for tests/diagnostics. */
export const _debug = { CP, spine, radiusAt, frame, surface };
