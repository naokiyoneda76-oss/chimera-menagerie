import {
  ACESFilmicToneMapping,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  FrontSide,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { CreatureModel, HealthState } from '../types.ts';
import {
  advanceMotionTime, buildScene, butterflyFlapRotationY, butterflyIdle, butterflyRibbonMesh, butterflySpineMesh, composeButterflyPose, liftButterflySpine,
  motionRates, type ButterflyWingKind, type ScenePart,
} from './scene3d.ts';
import { applyDrag, initialOrbit, isTap, orbitOffset, REST_POSE, TapReaction, type PointerSample } from './interaction.ts';
import { STAGE_BACKGROUND, STAGE_CONTACT_SHADOW, STAGE_GROUND_COLOR } from './stage.ts';

// The only module that imports 'three'. Loaded with a dynamic import() by
// ui/creature-view.ts so tests and the SVG fallback never touch three.

export interface ThreeCreature {
  dispose(): void;
  redraw(): void; // L64: render the current scene once (used right before a PNG capture)
  canvas: HTMLCanvasElement;
}

// L68 (v2.29): light stage. The background is a vertical gradient (STAGE_BACKGROUND), the ground and contact shadow colours are in stage.ts.
const GROUND = STAGE_GROUND_COLOR;

// Vertical gradient as a texture (2 x 256 canvas, sRGB, so it is not tone mapped and keeps its colours). Browser only, like the whole module.
function gradientBackground(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const g = c.getContext('2d');
  if (g !== null) {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, STAGE_BACKGROUND.top);
    grad.addColorStop(1, STAGE_BACKGROUND.bottom);
    g.fillStyle = grad;
    g.fillRect(0, 0, 2, 256);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// Soft alpha mask for the contact shadow: opaque centre, transparent rim.
function contactShadowMask(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g !== null) {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.55, '#ffffff');
    grad.addColorStop(1, '#000000');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(c);
}
const CREATURE_STAGE_FRACTION = 0.8; // creature height / stage height

// Linear interpolation of a tube's radiusProfile ({ t: arc-length fraction, radius }), clamped at both ends.
function radiusAt(profile: { t: number; radius: number }[], t: number): number {
  const first = profile[0]!;
  if (t <= first.t) return first.radius;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (t <= b.t) return a.radius + ((b.radius - a.radius) * (t - a.t)) / (b.t - a.t || 1);
  }
  return profile[profile.length - 1]!.radius;
}

// Butterfly body: one swept tube with its own ring count (the 48 x 14 tube defaults are not used), blended from color to color2 along the arc.
function spineGeometry(part: ScenePart): BufferGeometry {
  const p = part.params;
  const mesh = butterflySpineMesh(part.points ?? [], part.radiusProfile ?? [], p.rings ?? 56, p.segments ?? 20);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  const c1 = new Color(part.color);
  const c2 = new Color(part.color2 ?? part.color);
  const colors = new Float32Array(mesh.positions.length);
  const from = p.blendFrom ?? 0;
  const to = p.blendTo ?? 1;
  const mix = new Color();
  for (let i = 0; i <= mesh.rings; i++) {
    const u = Math.min(1, Math.max(0, (mesh.ringT[i]! - from) / (to - from || 1)));
    mix.copy(c1).lerp(c2, u * u * (3 - 2 * u));
    for (let s = 0; s < mesh.segments; s++) mix.toArray(colors, (i * mesh.segments + s) * 3);
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setIndex(new BufferAttribute(mesh.indices, 1));
  g.computeVertexNormals();
  g.userData.spine = { ringT: mesh.ringT, segments: mesh.segments };
  return g;
}

// Butterfly wing: ribbon grid with a front and a back face (see butterflyRibbonMesh).
function ribbonGeometry(part: ScenePart): BufferGeometry {
  const p = part.params;
  const kind: ButterflyWingKind = p.kindIndex === 1 ? 'hind' : 'fore';
  const mesh = butterflyRibbonMesh(part.points ?? [], p.cols ?? 24, p.rows ?? 12, kind, p.unit ?? 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  g.setIndex(new BufferAttribute(mesh.indices, 1));
  g.computeVertexNormals();
  return g;
}

function geometryFor(part: ScenePart): BufferGeometry {
  const p = part.params;
  switch (part.kind) {
    case 'spine':
      return spineGeometry(part);
    case 'ribbon':
      return ribbonGeometry(part);
    case 'sphere': {
      const g = new SphereGeometry(p.radius ?? 1, p.widthSegments ?? 32, p.heightSegments ?? 24);
      const top = p.topTaper ?? 0;
      const bottom = p.bottomFull ?? 0;
      if (top !== 0 || bottom !== 0) {
        // Egg shape: narrower toward the top, fuller toward the bottom.
        const pos = g.getAttribute('position');
        const r = p.radius ?? 1;
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i) / r;
          const f = y > 0 ? 1 - top * y : 1 - bottom * y;
          pos.setX(i, pos.getX(i) * f);
          pos.setZ(i, pos.getZ(i) * f);
        }
        pos.needsUpdate = true;
        g.computeVertexNormals();
      }
      return g;
    }
    case 'torus':
      return new TorusGeometry(p.radius ?? 1, p.tube ?? 0.05, 12, 64);
    case 'cylinder':
      return new CylinderGeometry(p.radiusTop ?? 0.1, p.radiusBottom ?? 0.1, p.height ?? 1, 20);
    case 'cone':
      return new ConeGeometry(p.radius ?? 0.2, p.height ?? 0.5, 20);
    case 'tube': {
      const curve = new CatmullRomCurve3((part.points ?? []).map((q) => new Vector3(q[0], q[1], q[2])));
      const profile = part.radiusProfile;
      const tubular = profile !== undefined ? 48 : 24; // L51: more rings for variable-radius tubes
      const radial = 14;
      const base = p.radiusStart ?? p.radius ?? 0.1;
      const g = new TubeGeometry(curve, tubular, base, radial, false);
      const ratioAt = (t: number): number => {
        if (profile !== undefined && profile.length > 0) return radiusAt(profile, t) / base; // L51: per-point radius, linear between entries
        return 1 + ((p.radiusEnd ?? base) / base - 1) * t;
      };
      if ((profile !== undefined || p.radiusEnd !== undefined) && base > 0) {
        // Taper: scale each ring about its curve point by the radius at its arc-length fraction.
        const pos = g.getAttribute('position');
        const c = new Vector3();
        for (let i = 0; i <= tubular; i++) {
          const f = ratioAt(i / tubular);
          curve.getPointAt(i / tubular, c);
          for (let j = 0; j <= radial; j++) {
            const idx = i * (radial + 1) + j;
            pos.setXYZ(idx, c.x + (pos.getX(idx) - c.x) * f, c.y + (pos.getY(idx) - c.y) * f, c.z + (pos.getZ(idx) - c.z) * f);
          }
        }
        pos.needsUpdate = true;
        g.computeVertexNormals();
      }
      return g;
    }
    case 'ring':
      return new RingGeometry(p.innerRadius ?? 0.9, p.outerRadius ?? 1, 64);
  }
}

export function mountThreeCreature(container: HTMLElement, model: CreatureModel, health: HealthState): ThreeCreature {
  const geometries: { dispose(): void }[] = []; // geometries and textures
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
  geometries: { dispose(): void }[],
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
  renderer.shadowMap.type = PCFShadowMap; // L65: PCFSoft ignores shadow.radius on directional lights in three 0.180
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = description.lighting.exposure; // L68: from the description (1.0)
  renderer.outputColorSpace = SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', model.displayName);
  canvas.setAttribute('data-health', health);
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';

  const scene = new Scene();
  const backgroundTexture = gradientBackground();
  geometries.push(backgroundTexture);
  scene.background = backgroundTexture;

  const group = new Group();
  scene.add(group);
  const headGroup = new Group();
  headGroup.position.set(...description.headGroup.pivot);
  headGroup.rotation.x = description.headGroup.tilt; // wilt: droop forward about the neck base
  group.add(headGroup);

  const eyeMeshes: { mesh: Mesh; scaleY: number }[] = []; // L70: blinked by the tap reaction
  let bodyMesh: Mesh | null = null;
  let bodyScale: [number, number, number] = [1, 1, 1];
  // Butterfly: the swept spine (rest vertices cached so the head lift is rebuilt absolutely) and the flap groups of its wings.
  let spineMesh: Mesh | null = null;
  let spineRest: Float32Array | null = null;
  const flapGroups = new Map<number, Group>();
  for (const part of description.parts) {
    const geometry = geometryFor(part);
    const isEye = part.name.startsWith('eye');
    const isRipple = part.kind === 'ring';
    const material = new MeshStandardMaterial({
      color: new Color(part.kind === 'spine' ? '#ffffff' : part.color), // the spine carries its colours per vertex
      vertexColors: part.kind === 'spine',
      roughness: isEye ? 0.3 : 0.82,
      metalness: 0,
      transparent: part.opacity < 1,
      opacity: part.opacity,
      side: isRipple || part.name === 'snout-inner' ? DoubleSide : FrontSide, // the mouth's inner wall is seen from inside the open tube
      depthWrite: !isRipple,
    });
    geometries.push(geometry);
    materials.push(material);
    const mesh = new Mesh(geometry, material);
    mesh.name = part.name;
    mesh.position.set(...part.position);
    mesh.scale.set(...part.scale);
    mesh.rotation.set(...part.rotation);
    mesh.castShadow = !isRipple;
    mesh.receiveShadow = !isRipple;
    if (part.flap !== undefined) {
      let fg = flapGroups.get(part.flap.side);
      if (fg === undefined) {
        fg = new Group();
        fg.position.set(...part.flap.pivot);
        group.add(fg);
        flapGroups.set(part.flap.side, fg);
      }
      mesh.position.set(part.position[0] - part.flap.pivot[0], part.position[1] - part.flap.pivot[1], part.position[2] - part.flap.pivot[2]);
      fg.add(mesh);
    } else (part.group === 'head' ? headGroup : group).add(mesh);
    if (isEye) eyeMeshes.push({ mesh, scaleY: part.scale[1] });
    if (part.kind === 'spine') {
      spineMesh = mesh;
      spineRest = new Float32Array(geometry.getAttribute('position').array as ArrayLike<number>);
    } else if (part.name === 'body') {
      bodyMesh = mesh;
      bodyScale = [...part.scale];
    }
  }

  // Fixed framing from the description's nominal height: the same for every
  // health and with or without ripples. The creature fills about 77 to 80% of the stage.
  const height = description.framing.height;
  const target = new Vector3(0, height / 2, 0);
  const unit = Math.max(height, 0.1);

  const groundGeometry = new PlaneGeometry(unit * 16, unit * 16);
  const groundMaterial = new MeshStandardMaterial({ color: new Color(GROUND), roughness: 1, metalness: 0 });
  geometries.push(groundGeometry);
  materials.push(groundMaterial);
  const ground = new Mesh(groundGeometry, groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Contact shadow (L68): a flat soft ellipse under the body in the stage shadow colour, opacity from STAGE_CONTACT_SHADOW (0.18 to 0.28 range).
  const bodyPart = description.parts.find((p) => p.name === 'body');
  let contactMesh: Mesh | null = null;
  if (bodyPart !== undefined) {
    const maskTexture = contactShadowMask();
    const contactGeometry = new CircleGeometry(1, 48);
    const contactMaterial = new MeshBasicMaterial({
      color: new Color(STAGE_CONTACT_SHADOW.color), alphaMap: maskTexture, transparent: true, opacity: STAGE_CONTACT_SHADOW.opacity, depthWrite: false,
    });
    geometries.push(contactGeometry, maskTexture);
    materials.push(contactMaterial);
    const contact = new Mesh(contactGeometry, contactMaterial);
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.003 * unit;
    contact.scale.set(bodyPart.scale[0] * 1.25, bodyPart.scale[2] * 1.25, 1);
    scene.add(contact);
    contactMesh = contact;
  }

  const L = description.lighting;
  scene.add(new HemisphereLight(new Color(L.ambient.sky), new Color(L.ambient.ground), L.ambient.intensity));

  // Key light is the only shadow caster.
  const key = new DirectionalLight(new Color(L.key.color), L.key.intensity);
  key.position.set(...L.key.position).multiplyScalar(unit / 3).add(target);
  key.target.position.copy(target);
  key.castShadow = true;
  key.shadow.mapSize.set(L.key.shadowMapSize, L.key.shadowMapSize);
  key.shadow.radius = L.key.shadowRadius; // L45/L65: PCFShadowMap honours the radius
  key.shadow.intensity = L.key.shadowIntensity; // L47: weaker shadow (three 0.180 LightShadow.intensity)
  const reach = unit * 2;
  key.shadow.camera.left = -reach;
  key.shadow.camera.right = reach;
  key.shadow.camera.top = reach;
  key.shadow.camera.bottom = -reach;
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = unit * 14;
  key.shadow.camera.updateProjectionMatrix();
  scene.add(key, key.target);

  const fill = new DirectionalLight(new Color(L.fill.color), L.fill.intensity);
  fill.position.set(...L.fill.position).multiplyScalar(unit / 3).add(target);
  fill.target.position.copy(target);
  scene.add(fill, fill.target);

  const rim = new DirectionalLight(new Color(L.rim.color), L.rim.intensity);
  rim.position.set(...L.rim.position).multiplyScalar(unit / 3).add(target);
  rim.target.position.copy(target);
  scene.add(rim, rim.target);

  const halfStage = unit / CREATURE_STAGE_FRACTION / 2;
  const camera = new OrthographicCamera(-halfStage, halfStage, halfStage, -halfStage, 0.1, unit * 40);
  // L70: the camera is presentation state outside the scene description. Orbit angles come from the user's drag only.
  const distance = unit * 10;
  const orbit = { state: initialOrbit() };
  const placeCamera = (): void => {
    const o = orbitOffset(orbit.state, distance);
    camera.position.set(target.x + o[0], target.y + o[1], target.z + o[2]);
    camera.lookAt(target);
  };
  placeCamera();

  // L70: tap ripple, an expanding ring on the ground (separate from the earthquake ripples of the description).
  const tapRippleGeometry = new RingGeometry(0.93, 1, 64);
  const tapRippleMaterial = new MeshBasicMaterial({ color: new Color('#ffffff'), transparent: true, opacity: 0, depthWrite: false, side: DoubleSide });
  geometries.push(tapRippleGeometry);
  materials.push(tapRippleMaterial);
  const tapRipple = new Mesh(tapRippleGeometry, tapRippleMaterial);
  tapRipple.rotation.x = -Math.PI / 2;
  tapRipple.position.y = 0.012 * unit;
  tapRipple.visible = false;
  scene.add(tapRipple);

  container.replaceChildren(canvas);

  const reduced =
    typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const breathes = !reduced;
  const trembles = !description.wilted && description.tremorAmplitude > 0 && !reduced;

  let frame = 0;
  let disposed = false;
  const draw = (): void => renderer.render(scene, camera);

  // L70: tap reaction (hop, head lift, blink, ground ripple). Every value is set absolutely from the reaction's progress each frame,
  // so nothing accumulates. A tap during a reaction is ignored. Skipped when the user prefers reduced motion.
  const reaction = new TapReaction();
  const sizes = { height: description.framing.height, width: bodyPart !== undefined ? bodyPart.scale[0] * 2 : unit };
  // Butterfly idle motion (breathe, sway, float, blink, wing flap), composed with the reaction: every value is absolute from (time, rates, pose).
  // The time is local to this mount and advances only while a frame runs. Fresh 1 / 1, wilted 0.55 / 0.35; no amplitude under reduced motion.
  const spinePart = description.parts.find((p) => p.kind === 'spine');
  const rates = motionRates(description.wilted);
  const motionAmplitude = reduced ? 0 : rates.amplitude;
  let motionTime = 0;
  let motionLast: number | null = null;
  let spineLift = 0;
  const contactBase = contactMesh === null ? null : { x: contactMesh.scale.x, y: contactMesh.scale.y };
  const applyReaction = (now: number): void => {
    const pose = reaction.active ? reaction.pose(now, description.wilted, sizes) : REST_POSE;
    const idle = spinePart === undefined ? null : butterflyIdle(motionTime, motionAmplitude, spinePart.params.unit ?? 1);
    const composed = idle === null ? null : composeButterflyPose(idle, pose, description.headGroup.tilt);
    group.position.y = composed === null ? pose.hop : composed.groupY;
    headGroup.rotation.x = composed === null ? description.headGroup.tilt - pose.headLift : composed.headRotX;
    for (const e of eyeMeshes) e.mesh.scale.y = e.scaleY * (composed === null ? pose.eyeScaleY : composed.eyeScale);
    if (idle !== null && composed !== null && spinePart !== undefined) {
      group.rotation.set(idle.rotX, 0, idle.rotZ);
      group.scale.set(1 + idle.breath, 1 + idle.breath * 0.32, 1 + idle.breath);
      if (contactMesh !== null && contactBase !== null) contactMesh.scale.set(contactBase.x * idle.shadow, contactBase.y * idle.shadow, 1);
      for (const [side, fg] of flapGroups) fg.rotation.y = butterflyFlapRotationY(idle, side as 1 | -1);
      if (spineMesh !== null && spineRest !== null && composed.spineLift !== spineLift) {
        // The head lift turns the head side of the spine about the neck base so the skin follows the head group (and the raycast follows the skin).
        spineLift = composed.spineLift;
        const mesh: Mesh = spineMesh;
        const attr = mesh.geometry.getAttribute('position');
        const k = spinePart.scale[0] || 1;
        const info = mesh.geometry.userData.spine as { ringT: ArrayLike<number>; segments: number };
        const pv = description.headGroup.pivot;
        liftButterflySpine(spineRest, attr.array as unknown as Record<number, number>, info, [pv[0] / k, pv[1] / k, pv[2] / k], spinePart.params.liftFrom ?? 0, spinePart.params.liftTo ?? 1, spineLift);
        attr.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
        mesh.geometry.computeBoundingSphere();
      }
    }
    tapRipple.visible = pose.rippleOpacity > 0;
    tapRipple.scale.set(Math.max(pose.rippleRadius, 1e-4), Math.max(pose.rippleRadius, 1e-4), 1);
    tapRippleMaterial.opacity = pose.rippleOpacity;
  };

  const tick = (ms: number): void => {
    frame = 0;
    if (disposed) return;
    const t = ms / 1000;
    if (motionLast !== null) motionTime = advanceMotionTime(motionTime, (ms - motionLast) / 1000, rates.speed);
    motionLast = ms;
    if (breathes && bodyMesh !== null) {
      const k = 1 + description.breathe.amplitude * Math.sin((t * 2 * Math.PI) / description.breathe.periodSeconds);
      const ky = description.breathe.axes === 'xz' ? 1 : k; // L68: the wilted breath is lateral only
      bodyMesh.scale.set(bodyScale[0] * k, bodyScale[1] * ky, bodyScale[2] * k);
    }
    if (trembles) {
      const a = description.tremorAmplitude * unit * 0.005;
      group.position.x = Math.sin(t * 47) * a;
      group.position.z = Math.cos(t * 53) * a;
    }
    applyReaction(ms);
    draw();
    if (breathes || trembles || reaction.active) frame = requestAnimationFrame(tick);
  };

  const wake = (): void => {
    if (frame === 0 && !disposed) frame = requestAnimationFrame(tick);
  };

  if (breathes || trembles) wake();
  else draw(); // single static frame

  // L70: pointer input. One active pointer (mouse, touch or pen). A drag orbits the camera; a short, small press is a tap.
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const hitsCreature = (clientX: number, clientY: number): boolean => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
    raycaster.setFromCamera(ndc, camera);
    const candidates = group.children.filter((c) => !c.name.startsWith('ripple-'));
    return raycaster.intersectObjects(candidates, true).length > 0;
  };
  let activeId: number | null = null;
  let downSample: PointerSample | null = null;
  let last = { x: 0, y: 0 };
  canvas.style.touchAction = 'none'; // the drag belongs to the creature, not to page scrolling
  canvas.style.cursor = 'grab';
  const onDown = (e: PointerEvent): void => {
    if (activeId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    activeId = e.pointerId;
    downSample = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    last = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent): void => {
    if (e.pointerId !== activeId) return;
    orbit.state = applyDrag(orbit.state, e.clientX - last.x, e.clientY - last.y);
    last = { x: e.clientX, y: e.clientY };
    placeCamera();
    if (frame === 0) draw(); // no animation loop running: render the new view now
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerId !== activeId) return;
    const down = downSample;
    activeId = null;
    downSample = null;
    canvas.releasePointerCapture?.(e.pointerId);
    if (down === null || reduced) return;
    if (isTap(down, { x: e.clientX, y: e.clientY, t: e.timeStamp }) && hitsCreature(e.clientX, e.clientY)) {
      if (reaction.start(performance.now())) wake();
    }
  };
  const onCancel = (e: PointerEvent): void => {
    if (e.pointerId !== activeId) return;
    activeId = null;
    downSample = null;
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);

  return {
    redraw: draw,
    canvas,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (frame !== 0) cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
