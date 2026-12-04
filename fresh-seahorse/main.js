import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildSeahorse } from './seahorse.js';

function showError(err) {
  const el = document.getElementById('error');
  el.style.display = 'flex';
  el.textContent = 'Failed to start the demo:\n' + (err && err.message ? err.message : err);
  console.error(err);
}

try {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;

  scene.add(new THREE.HemisphereLight('#fff1d2', '#4d7a5a', 0.7));
  const key = new THREE.DirectionalLight('#fff0d6', 2.4);
  key.position.set(-4, 6, 6);
  scene.add(key);
  const fill = new THREE.DirectionalLight('#ffd9a8', 0.7);
  fill.position.set(6, 1, 3);
  scene.add(fill);
  const rim = new THREE.DirectionalLight('#ffb35a', 1.4);
  rim.position.set(3, 4, -6);
  scene.add(rim);

  // pivot: slight three-quarter turn so the snout points right and a little toward the viewer
  const pivot = new THREE.Group();
  pivot.rotation.y = -0.5;
  const seahorse = buildSeahorse();
  pivot.add(seahorse);
  scene.add(pivot);

  // soft contact shadow under the floating creature
  const sc = document.createElement('canvas');
  sc.width = sc.height = 128;
  const ctx = sc.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.38)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 4.2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.3, -2.45, 0);
  scene.add(shadow);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const target = new THREE.Vector3(0.45, 0.85, 0);
  const dir = new THREE.Vector3(0.12, 0.08, 1).normalize();
  camera.position.copy(target).add(dir);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.minDistance = 5;
  controls.maxDistance = 30;

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // fit a ~6.3 (high) x ~4.6 (wide) box
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(6.3 / (2 * t), 4.6 / (2 * t * camera.aspect)) * 1.05;
    const offset = camera.position.clone().sub(controls.target);
    if (offset.lengthSq() < 1e-6) offset.copy(dir);
    camera.position.copy(controls.target).addScaledVector(offset.normalize(), dist);
  }
  window.addEventListener('resize', resize);
  resize();

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clock = new THREE.Clock();
  function frame() {
    const t = clock.getElapsedTime();
    if (!reduce) {
      seahorse.position.y = Math.sin(t * 1.1) * 0.06;
      seahorse.rotation.z = Math.sin(t * 0.8) * 0.012;
      const s = 1 - Math.sin(t * 1.1) * 0.03;
      shadow.scale.set(s, s, s);
    }
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  frame();
  window.__seahorseReady = true;
} catch (err) {
  showError(err);
}
