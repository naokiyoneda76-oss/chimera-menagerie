import * as THREE from 'three';

const kinds = { seahorse: 1, octopus: 2, owl: 3, raven: 4, bear: 5, koala: 6, butterfly: 7 };
const tau = Math.PI * 2;
const smooth = (a, b, x) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

const deformation = /* glsl */`
uniform mat4 motionToRoot, motionFromRoot;
uniform float motionTime, motionAmount, motionEye, motionBlink;
uniform vec3 motionEyeCenter;
#ifdef MOTION_ARMS
attribute vec3 armSin, armCos;
#endif

vec3 livingPose(vec3 p) {
  float t = motionTime, a = motionAmount;
  if (motionEye > 0.5) {
    p.y = mix(p.y, motionEyeCenter.y, motionBlink);
    p.z = mix(p.z, motionEyeCenter.z, 0.32 * motionBlink);
  }
#if MOTION_KIND == 1
  float tail = 1.0 - smoothstep(-1.48, -0.94, p.y);
  p.z += a * tail * 0.21 * sin(t * 1.9 + p.y * 2.9 + p.x);
  p.x += a * tail * 0.035 * cos(t * 1.9 + p.y * 2.9);
#elif MOTION_KIND == 2
  p += a * (armSin * sin(t * 2.05) + armCos * cos(t * 2.05));
#elif MOTION_KIND == 3
  // Roll the continuous upper half around a point just above the chest.
  float theta = a * 0.24 * pow(max(0.0, sin(t * 0.82)), 8.0)
    * sin(t * 0.41 + 0.5) * smoothstep(1.32, 2.27, p.y);
  vec2 q = p.xy - vec2(0.0, 1.69);
  p.xy = vec2(cos(theta)*q.x - sin(theta)*q.y, sin(theta)*q.x + cos(theta)*q.y) + vec2(0.0, 1.69);
#elif MOTION_KIND == 4
  float head = smoothstep(1.44, 2.32, p.y);
  p.y += a * head * 0.09 * sin(t * 2.65);
  p.z += a * head * 0.048 * sin(t * 2.65 + 0.82);
#elif MOTION_KIND == 5 || MOTION_KIND == 6
  float side = sign(p.x);
#if MOTION_KIND == 5
  float ear = smoothstep(0.45, 0.78, abs(p.x)) * smoothstep(2.52, 2.86, p.y) * (1.0 - smoothstep(0.14, 0.32, p.z));
#else
  float ear = smoothstep(0.65, 1.12, abs(p.x)) * smoothstep(1.93, 2.39, p.y) * (1.0 - smoothstep(0.21, 0.42, p.z));
#endif
  float pulse = pow(max(0.0, sin(t * 0.91 + side * 1.4)), 14.0) * sin(t * 7.28 + side);
  p.x += side * a * ear * 0.08 * pulse;
  p.y += a * ear * 0.04 * pulse;
  p.z += a * ear * 0.085 * pulse;
#elif MOTION_KIND == 7
  float side = sign(p.x);
  float w = smoothstep(0.57, 0.9, abs(p.x)) * (1.0 - smoothstep(-0.20, 0.05, p.z))
    * smoothstep(0.47, 0.76, p.y) * (1.0 - smoothstep(2.19, 2.41, p.y));
  vec2 hinge = vec2(side * 0.55, -0.27);
  vec2 q = p.xz - hinge;
  // Always enlarge the wings, including with reduced motion or amplitude 0.
  q.x *= 1.0 + 0.72 * w;
  float angle = side * a * w * 0.52 * sin(t * 1.85);
  p.xz = hinge + vec2(cos(angle)*q.x - sin(angle)*q.y, sin(angle)*q.x + cos(angle)*q.y);
#endif
  return p;
}

vec3 motionPosition(vec3 p) {
  return (motionFromRoot * vec4(livingPose((motionToRoot * vec4(p, 1.0)).xyz), 1.0)).xyz;
}
`;

function armCoefficients(geometry, toRoot, arms) {
  const pos = geometry.attributes.position;
  const sin = new Float32Array(pos.count * 3), cos = new Float32Array(sin.length);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(toRoot);
    let sx = 0, sy = 0, sz = 0, cx = 0, cy = 0, cz = 0, total = 0;
    for (const [idx, path] of arms.entries()) {
      let best = Infinity, j = 0;
      for (let k = 0; k < path.length; k++) {
        const [x, y, z, r] = path[k];
        const d = ((p.x-x)**2 + (p.y-y)**2 + (p.z-z)**2)/(r*r);
        if (d < best) { best = d; j = k; }
      }
      const u = j / (path.length - 1);
      const w = (1 - smooth(1.0, 2.8, best)) * smooth(0.13, 0.64, u);
      const phase = -idx * tau / arms.length - 4.2 * u;
      const ds = Math.sin(phase), dc = Math.cos(phase);
      const side = Math.sign(path[j][0]);
      sx += side * .030 * w * dc; cx += side * .030 * w * ds;
      sy += .086 * w * dc; cy += .086 * w * ds;
      sz += .075 * w * ds; cz -= .075 * w * dc;
      total += w;
    }
    const n = Math.max(1, total);
    sin.set([sx/n, sy/n, sz/n], i*3);
    cos.set([cx/n, cy/n, cz/n], i*3);
  }
  geometry.setAttribute('armSin', new THREE.BufferAttribute(sin, 3));
  geometry.setAttribute('armCos', new THREE.BufferAttribute(cos, 3));
}

function bindDeformation(root, species, time, amount, blink, arms) {
  root.updateMatrixWorld(true);
  const toRootSpace = root.matrixWorld.clone().invert();
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const matrix = toRootSpace.clone().multiply(mesh.matrixWorld);
    const inverse = matrix.clone().invert();
    const eye = mesh.userData.blinkCenter;
    if (arms) armCoefficients(mesh.geometry, matrix, arms);
    // Culling bounds reflect the rest mesh, not the deformed one.
    mesh.frustumCulled = false;
    mesh.material = mesh.material.clone();
    const material = mesh.material;
    material.defines = { ...material.defines, MOTION_KIND: kinds[species] };
    if (arms) material.defines.MOTION_ARMS = 1;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        motionToRoot: { value: matrix }, motionFromRoot: { value: inverse },
        motionTime: time, motionAmount: amount, motionBlink: blink,
        motionEye: { value: eye ? 1 : 0 },
        motionEyeCenter: { value: new THREE.Vector3(...(eye || [0, 0, 0])) },
      });
      shader.vertexShader = deformation + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = motionPosition(position);');
      // Differentiate the deformation along two orthogonal surface tangents.
      // Octopus offsets are locally constant per vertex; keep the existing normals there.
      if (!arms) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `
        #include <beginnormal_vertex>
        vec3 axis = abs(objectNormal.y) < 0.8 ? vec3(0., 1., 0.) : vec3(1., 0., 0.);
        vec3 u = normalize(cross(axis, objectNormal)) * 0.002;
        vec3 v = normalize(cross(objectNormal, u)) * 0.002;
        vec3 du = motionPosition(position + u) - motionPosition(position - u);
        vec3 dv = motionPosition(position + v) - motionPosition(position - v);
        vec3 n = cross(du, dv);
        if (dot(n, n) > 1.e-15) objectNormal = normalize(n);
      `);
    };
    material.customProgramCacheKey = () => `fresh-motion-${species}`;
  });
}

export function createMotion(root, species, { shadow, arms, reduce = false } = {}) {
  const time = { value: 0 }, amount = { value: 0 }, blink = { value: 0 };
  const base = { position: root.position.clone(), rotation: root.rotation.clone(), scale: root.scale.clone() };
  const shadowScale = shadow?.scale.clone();
  let speed = 1, amplitude = reduce ? 0 : 1, last = null;
  bindDeformation(root, species, time, amount, blink, arms);
  function setMotion(next = {}) {
    if (Number.isFinite(next.speed)) speed = THREE.MathUtils.clamp(next.speed, 0, 3);
    if (Number.isFinite(next.amplitude)) amplitude = THREE.MathUtils.clamp(next.amplitude, 0, 2);
    return { speed, amplitude };
  }
  function update(now) {
    if (last !== null) time.value += THREE.MathUtils.clamp((now - last) / 1000, 0, .05) * speed;
    last = now;
    const t = time.value, a = amplitude;
    amount.value = a;
    // A compact smooth blink pulse on a recurring phase, with both edges eased.
    const cycle = (t + 1.15) % 4.65;
    blink.value = Math.min(1, a) * .985 * smooth(0, .095, cycle) * (1 - smooth(.12, .27, cycle));
    const lift = Math.sin(t * (species === 'seahorse' ? 1.12 : 1.28));
    const float = species === 'seahorse' ? .11 : .032;
    const breath = Math.sin(t * 1.52) * .016 * a;
    root.position.y = base.position.y + (species === 'seahorse' ? lift : 0.5 + 0.5 * lift) * float * a;
    root.rotation.z = base.rotation.z + Math.sin(t * .91) * .018 * a;
    root.rotation.x = base.rotation.x + Math.sin(t * .78) * .009 * a;
    root.scale.set(base.scale.x * (1 + breath), base.scale.y * (1 + breath * .32), base.scale.z * (1 + breath));
    if (shadow) shadow.scale.copy(shadowScale).multiplyScalar(1 - lift * .04 * a);
  }
  return { setMotion, update };
}
