import {
  AmbientLight,
  BufferGeometry,
  Box3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshPhongMaterial,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { CreatureModel, HealthState } from '../types.ts';
import { buildScene, type ScenePart } from './scene3d.ts';

// The only module that imports 'three'. Loaded with a dynamic import() by
// ui/creature-view.ts so tests and the SVG fallback never touch three.

export interface ThreeCreature {
  dispose(): void;
}

const BACKGROUND = '#14261b';
const GROUND = '#1a3020';
const BREATHE_AMPLITUDE = 0.025;

function geometryFor(part: ScenePart): BufferGeometry {
  const p = part.params;
  switch (part.kind) {
    case 'sphere':
      return new SphereGeometry(p.radius ?? 1, 32, 24);
    case 'torus':
      return new TorusGeometry(p.radius ?? 1, p.tube ?? 0.05, 12, 64);
    case 'cylinder':
      return new CylinderGeometry(p.radiusTop ?? 0.1, p.radiusBottom ?? 0.1, p.height ?? 1, 20);
    case 'cone':
      return new ConeGeometry(p.radius ?? 0.2, p.height ?? 0.5, 20);
  }
}

export function mountThreeCreature(container: HTMLElement, model: CreatureModel, health: HealthState): ThreeCreature {
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const renderer = new WebGLRenderer({ antialias: true });
  // If anything below throws, release the GL context and GPU resources before
  // the caller falls back to SVG.
  try {
    return buildCreature(renderer, geometries, materials, container, model, health);
  } catch (error) {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    throw error;
  }
}

function buildCreature(
  renderer: WebGLRenderer,
  geometries: BufferGeometry[],
  materials: Material[],
  container: HTMLElement,
  model: CreatureModel,
  health: HealthState,
): ThreeCreature {
  const description = buildScene(model, health);
  const size = Math.max(container.clientWidth, container.clientHeight, 400);

  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio ?? 1, 2));
  renderer.setSize(size, size, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', model.displayName);
  canvas.setAttribute('data-health', health);
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);

  const group = new Group();
  group.scale.set(...description.group.scale);
  scene.add(group);

  let bodyMesh: Mesh | null = null;
  let bodyScale: [number, number, number] = [1, 1, 1];
  for (const part of description.parts) {
    const geometry = geometryFor(part);
    const material = new MeshPhongMaterial({
      color: new Color(part.color),
      shininess: part.params.shininess ?? 30,
      transparent: part.opacity < 1,
      opacity: part.opacity,
    });
    geometries.push(geometry);
    materials.push(material);
    const mesh = new Mesh(geometry, material);
    mesh.name = part.name;
    mesh.position.set(...part.position);
    mesh.scale.set(...part.scale);
    mesh.rotation.set(...part.rotation);
    const isAura = part.name.startsWith('aura');
    mesh.castShadow = !isAura;
    mesh.receiveShadow = !isAura;
    group.add(mesh);
    if (part.name === 'body') {
      bodyMesh = mesh;
      bodyScale = [...part.scale];
    }
  }

  // Fit the camera to the creature.
  const box = new Box3().setFromObject(group);
  const center = box.getCenter(new Vector3());
  const extent = box.getSize(new Vector3());
  const radius = Math.max(extent.x, extent.y, extent.z) * 0.5;

  const groundGeometry = new PlaneGeometry(radius * 16, radius * 16);
  const groundMaterial = new MeshStandardMaterial({ color: new Color(GROUND), roughness: 1 });
  geometries.push(groundGeometry);
  materials.push(groundMaterial);
  const ground = new Mesh(groundGeometry, groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  scene.add(new HemisphereLight(0xcfe8d5, 0x1a3020, 0.9));
  scene.add(new AmbientLight(0xffffff, 0.15));

  const sun = new DirectionalLight(0xfff4e0, 1.6);
  sun.position.set(center.x + radius * 2, center.y + radius * 4, center.z + radius * 3);
  sun.target.position.copy(center);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const reach = radius * 3;
  sun.shadow.camera.left = -reach;
  sun.shadow.camera.right = reach;
  sun.shadow.camera.top = reach;
  sun.shadow.camera.bottom = -reach;
  sun.shadow.camera.near = 0.1;
  sun.shadow.camera.far = radius * 14;
  scene.add(sun, sun.target);

  const rim = new DirectionalLight(0x9fd8ff, 0.7);
  rim.position.set(center.x - radius * 2, center.y + radius * 2, center.z - radius * 4);
  rim.target.position.copy(center);
  scene.add(rim, rim.target);

  const camera = new PerspectiveCamera(35, 1, 0.1, radius * 40);
  const distance = (radius * 1.25) / Math.tan((camera.fov * Math.PI) / 360);
  camera.position.set(center.x, center.y + radius * 0.5, center.z + distance);
  camera.lookAt(center);

  container.replaceChildren(canvas);

  const reduced =
    typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const breathes = !description.wilted && !reduced;
  const trembles = !description.wilted && description.tremorAmplitude > 0 && !reduced;

  let frame = 0;
  let disposed = false;
  const draw = (): void => renderer.render(scene, camera);

  const tick = (ms: number): void => {
    if (disposed) return;
    const t = ms / 1000;
    if (breathes && bodyMesh !== null) {
      const k = 1 + BREATHE_AMPLITUDE * Math.sin((t * 2 * Math.PI) / description.breatheSeconds);
      bodyMesh.scale.set(bodyScale[0] * k, bodyScale[1] * k, bodyScale[2] * k);
    }
    if (trembles) {
      const a = description.tremorAmplitude * radius * 0.01;
      group.position.x = Math.sin(t * 47) * a;
      group.position.z = Math.cos(t * 53) * a;
    }
    draw();
    frame = requestAnimationFrame(tick);
  };

  if (breathes || trembles) frame = requestAnimationFrame(tick);
  else draw(); // single static frame

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (frame !== 0) cancelAnimationFrame(frame);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
