// fresh-common/viewer.js
// Shared page shell for the fresh-zoo demos: dark-green stage, soft lights,
// mouse / touch drag orbit (OrbitControls), wheel / pinch zoom.
import * as THREE from 'three';
import { createMotion } from './motion.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function showError(err) {
  const el = document.getElementById('error');
  el.style.display = 'flex';
  el.textContent = 'デモを起動できませんでした:\n' + (err && err.message ? err.message : err);
  console.error(err);
}

/**
 * opts = {
 *   build: () => ({ group, report }),
 *   turn: radians the creature is turned toward image-right in the first view,
 *   elevation: radians (camera looks slightly down when > 0),
 *   target: [x,y,z], fit: [height, width] of the box to frame
 * }
 */
export async function startViewer(opts) {
  try {
    const hint = document.getElementById('hint');
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    document.body.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.42;
    scene.add(new THREE.HemisphereLight('#f6f0dc', '#4d7a5a', 0.75));
    const key = new THREE.DirectionalLight('#fff1da', 2.1);
    key.position.set(-4, 7, 6);
    scene.add(key);
    const fill = new THREE.DirectionalLight('#e9e6d0', 0.8);
    fill.position.set(6, 2, 4);
    scene.add(fill);
    const rim = new THREE.DirectionalLight('#cfe8c8', 0.9);
    rim.position.set(2, 4, -7);
    scene.add(rim);
    const back = new THREE.DirectionalLight('#fff1da', 0.9);
    back.position.set(-3, 5, -6);
    scene.add(back);

    if (hint) hint.textContent = '造形中… (marching tetrahedra)';
    await new Promise((r) => setTimeout(r, 40));
    const t0 = performance.now();
    const built = opts.build();
    const buildMs = performance.now() - t0;
    scene.add(built.group);

    // soft contact shadow
    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const ctx = sc.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.45)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const shadowSize = opts.shadow || 4.2;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(shadowSize, shadowSize),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    const floor = new THREE.Box3().setFromObject(built.group).min.y;
    shadow.position.set(0, floor + 0.01, 0);
    scene.add(shadow);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const target = new THREE.Vector3(...(opts.target || [0, 1.3, 0]));
    const turn = opts.turn ?? 0;
    const elev = opts.elevation ?? 0.08;
    // creature turned by +turn (toward image right) == camera orbiting by -turn
    const dir = new THREE.Vector3(Math.sin(-turn) * Math.cos(elev), Math.sin(elev), Math.cos(-turn) * Math.cos(elev));
    camera.position.copy(target).addScaledVector(dir, 10);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(target);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 4;
    controls.maxDistance = 30;
    controls.rotateSpeed = 0.9;
    renderer.domElement.style.touchAction = 'none';

    const fit = opts.fit || [3.6, 3.2];
    function resize(initial) {
      const w = window.innerWidth, h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const dist = Math.max(fit[0] / (2 * t), fit[1] / (2 * t * camera.aspect)) * 1.04;
      const offset = camera.position.clone().sub(controls.target).normalize();
      camera.position.copy(controls.target).addScaledVector(offset, initial ? dist : camera.position.distanceTo(controls.target));
      if (initial) controls.maxDistance = dist * 2.2;
    }
    window.addEventListener('resize', () => resize(false));
    resize(true);
    if (hint) hint.textContent = 'ドラッグで回転 / ホイール・ピンチでズーム';

    const motion = createMotion(built.group, opts.species, { shadow, arms: built.arms,
      reduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches });
    window.setMotion = motion.setMotion;
    function frame(now) {
      motion.update(now);
      controls.update();
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
    }
    frame(performance.now());

    window.__fresh = {
      THREE, scene, camera, controls, renderer, group: built.group, report: built.report, buildMs,
      // view(azimuthDeg, elevationDeg): orbit the camera around the target at the current distance
      view(azDeg, elDeg = 5) {
        const r = camera.position.distanceTo(controls.target);
        const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg);
        camera.position.set(
          controls.target.x + r * Math.sin(az) * Math.cos(el),
          controls.target.y + r * Math.sin(el),
          controls.target.z + r * Math.cos(az) * Math.cos(el)
        );
        controls.update();
        renderer.render(scene, camera);
      },
    };
    window.__freshReady = true;
  } catch (err) {
    showError(err);
  }
}
