import {
  ACESFilmicToneMapping,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  Curve,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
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
  Quaternion,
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
  advanceMotionTime, buildScene, butterflyFlapRotationY, butterflyIdle, butterflyRibbonMesh, butterflySpineMesh, clampMotion, composeButterflyPose, deformSeahorseSpine, liftButterflySpine, liftOctopusBody, meridianRingParams, motionRates, octopusAdvanceTime, octopusArmOf,
  octopusArmWave, octopusIdle, octopusLiftOf, octopusMotionRates, octopusRingParams, OCTOPUS_WAVE_REACH, seahorseIdle, spineMotionOf,
  type ButterflyWingKind, type MotionRates, type OctopusArmBinding, type OctopusLift, type ScenePart, type SpineMotion, type Vec3,
} from './scene3d.ts';
import { OWL_SCALE, OwlDecal, OwlSurface, owlDecalSpecOf, owlShapeOf } from './owl-body.ts';
import { owlAdvance, owlIdle, owlMotionRates, owlPartPose } from './owl-motion.ts';
import { BEAR_SCALE, BearSurface, bearShapeOf } from './bear-body.ts';
import { bearAdvance, bearBlinkPose, bearEarTwitch, bearIdle, bearMotionRates } from './bear-motion.ts';
import { advanceRavenTime, createTubeMesh, ravenPose, type TubeMesh } from './raven-spine.ts';
import type { MeshData } from './koala-extras.ts';
import { applyDrag, initialOrbit, isTap, orbitOffset, REST_POSE, TapReaction, type PointerSample } from './interaction.ts';
import { STAGE_BACKGROUND, STAGE_CONTACT_SHADOW, STAGE_GROUND_COLOR } from './stage.ts';
import { SweepMesh } from './koala-body.ts';
import { IdleClock, blinkedY, earTwitch, earWeight, eyeOpenness, headAngle, idlePose, koalaIdleSettings } from './koala-motion.ts';

// The only module that imports 'three'. Loaded with a dynamic import() by
// ui/creature-view.ts so tests and the SVG fallback never touch three.

export interface ThreeCreature {
  dispose(): void;
  redraw(): void; // L64: render the current scene once (used right before a PNG capture)
  // Idle motion rates of this mount (continuous seahorse spine only; a no-op value for other species). The phase is kept across a change.
  setMotion(next: Partial<MotionRates>): MotionRates;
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

// The effective tube tessellation counts for a part: its own override when it sets one (only the octopus does), else the
// L51 defaults (48 tubular for a profiled tube, 24 for a plain one; 14 radial). geometryFor resolves the same counts from
// the defaults directly; the meridian ring remap resolves them through here.
function tubeCounts(p: Record<string, number>, profile: { t: number; radius: number }[] | undefined): { tubular: number; radial: number } {
  const tubular = p.tubularSegments ?? (profile !== undefined ? 48 : 24);
  const radial = p.radialSegments ?? 14;
  return { tubular, radial };
}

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

// Tube path whose ring i of N sits at the arc fraction ringT[i] of the base curve (params.meridianRings, the octopus sweep). TubeGeometry samples
// getPointAt / getTangentAt at i / N, so both are overridden; the arc-length parameter is then the remapped one.
class RingPath extends Curve<Vector3> {
  private readonly base: CatmullRomCurve3;
  private readonly ringT: number[];
  constructor(base: CatmullRomCurve3, ringT: number[]) {
    super();
    this.base = base;
    this.ringT = ringT;
  }
  private warp(u: number): number {
    const n = this.ringT.length - 1;
    const f = Math.max(0, Math.min(1, u)) * n;
    const i = Math.min(n - 1, Math.floor(f));
    return this.ringT[i]! + (this.ringT[i + 1]! - this.ringT[i]!) * (f - i);
  }
  override getPoint(u: number, target = new Vector3()): Vector3 {
    return this.base.getPointAt(this.warp(u), target);
  }
  override getPointAt(u: number, target = new Vector3()): Vector3 {
    return this.getPoint(u, target);
  }
  override getTangentAt(u: number, target = new Vector3()): Vector3 {
    return this.base.getTangentAt(this.warp(u), target);
  }
}

// Owl only (the body surface and its decals): the buffers of owl-body.ts are wrapped once and rewritten in place by the frame code; the source object is
// kept here so the mount can find it again. Every other species never reaches this.
const owlSource = new WeakMap<BufferGeometry, OwlSurface | OwlDecal>();
function owlGeometry(part: ScenePart): BufferGeometry {
  const src = part.kind === 'surface' ? new OwlSurface(owlShapeOf(part.params), part.scale[0]) : new OwlDecal(owlShapeOf(part.params), owlDecalSpecOf(part.params));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(src.positions, 3));
  g.setAttribute('normal', new BufferAttribute(src.normals, 3));
  g.setIndex(new BufferAttribute(src.indices, 1));
  g.computeBoundingSphere();
  owlSource.set(g, src);
  return g;
}

// Bear only (the body surface): the buffers of bear-body.ts are wrapped once and rewritten in place by the frame code; the source object is kept here so the
// mount can find it again. Every other species never reaches this.
const bearSource = new WeakMap<BufferGeometry, BearSurface>();
function bearGeometry(part: ScenePart): BufferGeometry {
  const src = new BearSurface(bearShapeOf(part.params), part.scale[0]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(src.positions, 3));
  g.setAttribute('normal', new BufferAttribute(src.normals, 3));
  g.setIndex(new BufferAttribute(src.indices, 1));
  g.computeBoundingSphere();
  bearSource.set(g, src);
  return g;
}

// The subgroup a surface species' creature hangs from, so its idle motion (float, sway, breathing) never moves the ground ripples on `group`.
// Each surface species states the rule under its own flag; the owl's applies first, then the bear's. Every other species: living === group.
function surfaceLiving(isOwl: boolean, isBear: boolean, group: Group): Group {
  if (isOwl) {
    const living = isOwl ? new Group() : group;
    return living;
  }
  const living = isBear ? new Group() : group;
  return living;
}

// Raven only (design v2.32): the geometry of a spine, wing or tail tube comes from raven-spine.ts. Its position and normal buffers are allocated once; the
// animated tubes (head, beak, lower mandible) rewrite them in place every frame.
function ravenGeometry(tube: TubeMesh): { geometry: BufferGeometry; attributes: BufferAttribute[] } {
  const g = new BufferGeometry();
  const pos = new BufferAttribute(tube.positions, 3);
  const nor = new BufferAttribute(tube.normals, 3);
  pos.setUsage(DynamicDrawUsage);
  nor.setUsage(DynamicDrawUsage);
  g.setAttribute('position', pos);
  g.setAttribute('normal', nor);
  g.setIndex(new BufferAttribute(tube.indices, 1));
  g.computeBoundingSphere();
  return { geometry: g, attributes: [pos, nor] };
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
    case 'surface':
      // Owl surface params carry my/mx (owlShapeParams); bear surface params are { s, fullness, lean } only (bearShapeParams).
      return part.params.my !== undefined ? owlGeometry(part) : bearGeometry(part);
    case 'decal':
      return owlGeometry(part);
    case 'sphere': {
      // Parts that carry their own segment counts (the butterfly's wing blobs) use them; every other sphere keeps the shared 32 x 24 default.
      const g = p.widthSegments === undefined && p.heightSegments === undefined
        ? new SphereGeometry(p.radius ?? 1, 32, 24)
        : new SphereGeometry(p.radius ?? 1, p.widthSegments ?? 32, p.heightSegments ?? 24);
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
      // L51: more rings for variable-radius tubes. A part may set its own counts (the octopus tessellation budget); others keep 48 / 24 and 14.
      const tubular = profile !== undefined ? 48 : 24;
      const radial = 14;
      const tubularSegments = p.tubularSegments ?? tubular;
      const radialSegments = p.radialSegments ?? radial;
      const ringT = p.meridianRings === 1 && profile !== undefined ? meridianRingParams(profile, curve.getLength(), tubeCounts(p, profile).tubular) : null;
      const path = ringT === null ? curve : new RingPath(curve, ringT);
      const base = p.radiusStart ?? p.radius ?? 0.1;
      const g = new TubeGeometry(path, tubularSegments, base, radialSegments, false);
      const ratioAt = (t: number): number => {
        if (profile !== undefined && profile.length > 0) return radiusAt(profile, t) / base; // L51: per-point radius, linear between entries
        return 1 + ((p.radiusEnd ?? base) / base - 1) * t;
      };
      if ((profile !== undefined || p.radiusEnd !== undefined) && base > 0) {
        // Taper: scale each ring about its curve point by the radius at its arc-length fraction.
        const pos = g.getAttribute('position');
        const c = new Vector3();
        for (let i = 0; i <= tubularSegments; i++) {
          const f = ratioAt(ringT === null ? i / tubularSegments : ringT[i]!);
          path.getPointAt(i / tubularSegments, c);
          for (let j = 0; j <= radialSegments; j++) {
            const idx = i * (radialSegments + 1) + j;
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
    case 'mesh': {
      // Koala belly patch and arms: a ready triangle mesh from the description (MeshData; a raven TubeMeshSpec never reaches this case).
      const mesh = part.mesh as MeshData;
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(Float32Array.from(mesh.positions), 3));
      g.setAttribute('normal', new BufferAttribute(Float32Array.from(mesh.normals), 3));
      g.setIndex(new BufferAttribute(Uint16Array.from(mesh.indices), 1));
      g.computeBoundingSphere();
      return g;
    }
    case 'sweep': {
      // Koala body and head: buffers are owned by the SweepMesh and rewritten in place when the head bends.
      const sweep = new SweepMesh(part.sweep!);
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(sweep.positions, 3));
      g.setAttribute('normal', new BufferAttribute(sweep.normals, 3));
      g.setIndex(new BufferAttribute(sweep.indices, 1));
      g.computeBoundingSphere();
      g.userData.sweep = sweep;
      return g;
    }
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
  // Koala only (a 'sweep' body): the idle motion (breathing, sway, bob) is set on the shared rig below, so the ground ripples stay put.
  const sweepPart = description.parts.find((p) => p.kind === 'sweep');
  const koalaIdle = sweepPart?.sweep !== undefined ? koalaIdleSettings(health) : null;
  // Owl and bear only (a 'surface' body): the creature hangs from `living` (idle float, sway, breathing) so the ground ripples on `group` never move.
  // The owl's surface params carry my/mx (owlShapeParams); the bear's are { s, fullness, lean } only, so the bear flag covers both and the owl flag picks its own.
  const isOwl = description.parts.some((p) => p.kind === 'surface' && p.params.my !== undefined);
  const isBear = description.parts.some((p) => p.kind === 'surface');
  // Raven only: renderer-side idle motion data (PR #85 breathe, sway, blink, head bob), absent for every other species. The raven's idle sway and
  // breath are set on the shared rig below, so they never tilt the ripples on the ground.
  const raven = description.raven;
  const headGroup = new Group();
  headGroup.position.set(...description.headGroup.pivot);
  headGroup.rotation.x = description.headGroup.tilt; // wilt: droop forward about the neck base
  headGroup.rotation.z = description.headGroup.roll ?? 0; // raven: posture tilt (Euler XYZ: rolled in its own frame, then drooped)
  // The creature hangs from a rig group inside `group`; the earthquake ripples stay on `group`, so the octopus idle float, sway and breath
  // (set on the rig) never move or stretch the ground rings. For every other species the rig stays at rest.
  const rig = new Group();
  group.add(rig);
  const living = surfaceLiving(isOwl, isBear, group);
  if (isOwl || isBear) {
    rig.add(living);
    living.add(headGroup);
  } else {
    rig.add(headGroup);
  }

  const eyeMeshes: { mesh: Mesh; scaleY: number; scaleZ: number; restY: number; centerY: number; idle: number }[] = []; // L70: blinked by the tap reaction (and the octopus idle blink; owl and bear: idle is the idle blink factor)
  const earMeshes: { mesh: Mesh; rest: Vector3; side: number }[] = []; // koala ear twitch
  let sweepBody: SweepMesh | null = null;
  let sweepGeometry: BufferGeometry | null = null;
  const owlSurfaces: OwlSurface[] = [];
  const owlSurfaceGeometries: BufferGeometry[] = [];
  const owlDecals: { decal: OwlDecal; geometry: BufferGeometry }[] = [];
  const owlParts: { mesh: Mesh; rest: Vector3; q: Quaternion; sy: number; sz: number; rw: number; rcy: number; bcy: number | undefined }[] = [];
  const bearSurfaces: { source: BearSurface; geometry: BufferGeometry }[] = [];
  const bearBlinkers: { mesh: Mesh; rest: Vector3; sz: number; cy: number; cz: number }[] = [];
  const bearEars: { mesh: Mesh; rest: Vector3; side: number; at: [number, number, number] }[] = [];
  const ravenTubes: { tube: TubeMesh; attributes: BufferAttribute[] }[] = []; // animated raven tubes
  const ravenBobParts: { mesh: Mesh; base: [number, number, number]; w: number }[] = [];
  let bodyMesh: Mesh | null = null;
  let bodyScale: [number, number, number] = [1, 1, 1];
  // The continuous seahorse spine (a swept tube named 'body'): its rest vertices are cached so each frame is rebuilt from them (absolute, no drift).
  let spineMesh: Mesh | null = null;
  let spineMotion: SpineMotion | null = null;
  let spineRest: Float32Array | null = null;
  // Octopus only (empty otherwise): arm parts waved from cached rest data, and the mantle sweep lifted from its rest vertices.
  const octLift = description.parts.map(octopusLiftOf).find((l) => l !== null) ?? null;
  const octArms: { mesh: Mesh; arm: OctopusArmBinding; at: Vec3; rest: Float32Array | null; ringU: number[]; ring: number }[] = [];
  let octMantle: { mesh: Mesh; lift: OctopusLift; rest: Float32Array } | null = null;
  // Butterfly: the swept spine (rest vertices cached so the head lift is rebuilt absolutely) and the flap groups of its wings.
  let bflySpineMesh: Mesh | null = null;
  let bflySpineRest: Float32Array | null = null;
  const flapGroups = new Map<number, Group>();
  for (const part of description.parts) {
    const tube = part.mesh !== undefined && 'points' in part.mesh ? createTubeMesh(part.mesh) : null;
    const ravenMesh = tube !== null ? ravenGeometry(tube) : null;
    const geometry = ravenMesh !== null ? ravenMesh.geometry : geometryFor(part);
    const source = owlSource.get(geometry);
    const surface = bearSource.get(geometry);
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
      polygonOffset: part.name === 'belly-patch', // the patch lies a hair above the body surface; keep it in front at any depth precision
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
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
    } else if (isOwl || isBear) {
      (part.group === 'head' ? headGroup : isRipple ? group : living).add(mesh);
    } else {
      (part.group === 'head' ? headGroup : isRipple ? group : rig).add(mesh);
    }
    if (part.kind === 'spine') {
      bflySpineMesh = mesh;
      bflySpineRest = new Float32Array(geometry.getAttribute('position').array as ArrayLike<number>);
    }
    if (tube !== null) {
      mesh.frustumCulled = false; // the bounds are those of the rest pose
      if (part.mesh !== undefined && 'points' in part.mesh && part.mesh.bobBand !== undefined) ravenTubes.push({ tube, attributes: ravenMesh!.attributes });
    } else if (raven !== undefined && part.bob !== undefined && part.bob > 0) {
      ravenBobParts.push({ mesh, base: [...part.position], w: part.bob });
    }
    if (surface !== undefined) {
      surface.update(description.headGroup.tilt);
      bearSurfaces.push({ source: surface, geometry });
    }
    if (part.params.bcy !== undefined && part.params.bcz !== undefined) bearBlinkers.push({ mesh, rest: mesh.position.clone(), sz: part.scale[2], cy: part.params.bcy, cz: part.params.bcz });
    if (part.params.earSide !== undefined) bearEars.push({ mesh, rest: mesh.position.clone(), side: part.params.earSide, at: [part.params.earX ?? 0, part.params.earY ?? 0, part.params.earZ ?? 0] });
    if (isEye) eyeMeshes.push({ mesh, scaleY: part.scale[1], scaleZ: part.scale[2], restY: part.position[1], centerY: description.parts.find((q) => q.name === `eye-${part.name.endsWith('left') ? 'left' : 'right'}`)?.position[1] ?? part.position[1], idle: 1 });
    if (koalaIdle !== null && part.name.startsWith('ear-')) earMeshes.push({ mesh, rest: mesh.position.clone(), side: part.name.includes('-left') ? -1 : 1 });
    if (source instanceof OwlSurface) {
      source.update(description.headGroup.tilt, 0);
      owlSurfaces.push(source);
      owlSurfaceGeometries.push(geometry);
    } else if (source instanceof OwlDecal) owlDecals.push({ decal: source, geometry });
    if (isOwl && part.params.rw !== undefined) {
      owlParts.push({ mesh, rest: mesh.position.clone(), q: mesh.quaternion.clone(), sy: part.scale[1], sz: part.scale[2], rw: part.params.rw, rcy: part.params.rcy ?? 0, bcy: part.params.bcy });
    }
    if (geometry.userData.sweep !== undefined) {
      sweepBody = geometry.userData.sweep as SweepMesh;
      sweepGeometry = geometry;
    }
    if (part.name === 'body' && !isOwl) {
      if (!isBear && part.kind !== 'spine') {
        const spine = spineMotionOf(part, description.headGroup.pivot);
        if (spine !== null) {
          spineMesh = mesh;
          spineMotion = spine;
          spineRest = new Float32Array(geometry.getAttribute('position').array as ArrayLike<number>);
        } else if (octLift === null) {
          bodyMesh = mesh;
          bodyScale = [...part.scale];
        }
      }
    }
    const arm = octLift === null ? null : octopusArmOf(part);
    if (arm !== null) {
      let rest: Float32Array | null = null;
      let ringU: number[] = [];
      let ring = 0;
      if (part.kind === 'tube') {
        // Cache the rest vertices and each ring's spine parameter once; the bounds are grown once by the largest wave offset (no per-frame rebuild).
        const attr = geometry.getAttribute('position');
        rest = new Float32Array(attr.array as ArrayLike<number>);
        const tp = (geometry as TubeGeometry).parameters;
        ring = tp.radialSegments + 1;
        const centres: Vec3[] = [];
        for (let i = 0; i <= tp.tubularSegments; i++) {
          let cx = 0, cy = 0, cz = 0;
          for (let j = 0; j < ring - 1; j++) {
            const q = (i * ring + j) * 3;
            cx += rest[q]!;
            cy += rest[q + 1]!;
            cz += rest[q + 2]!;
          }
          centres.push([cx / (ring - 1), cy / (ring - 1), cz / (ring - 1)]);
        }
        ringU = octopusRingParams(part.points ?? [], arm.u0, arm.u1, centres);
      }
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      const reach = OCTOPUS_WAVE_REACH * arm.waveUnit;
      if (geometry.boundingSphere !== null) geometry.boundingSphere.radius += reach;
      geometry.boundingBox?.expandByScalar(reach);
      octArms.push({ mesh, arm, at: [...part.position], rest, ringU, ring });
    }
    const lift = octopusLiftOf(part);
    if (lift !== null) octMantle = { mesh, lift, rest: new Float32Array(geometry.getAttribute('position').array as ArrayLike<number>) };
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
  let contactMesh: Mesh | null = null; // the octopus idle float shrinks it (#85); owl and bear: scaled by the idle float
  let contact: Mesh | null = null; // raven: the same mesh, scaled by the idle float from contactScale
  let contactScale: [number, number] = [1, 1];
  if (bodyPart !== undefined) {
    const maskTexture = contactShadowMask();
    const contactGeometry = new CircleGeometry(1, 48);
    const contactMaterial = new MeshBasicMaterial({
      color: new Color(STAGE_CONTACT_SHADOW.color), alphaMap: maskTexture, transparent: true, opacity: STAGE_CONTACT_SHADOW.opacity, depthWrite: false,
    });
    geometries.push(contactGeometry, maskTexture);
    materials.push(contactMaterial);
    contact = new Mesh(contactGeometry, contactMaterial);
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.003 * unit;
    contactScale = [bodyPart.scale[0] * 1.25, bodyPart.scale[2] * 1.25];
    contact.scale.set(contactScale[0], contactScale[1], 1);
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
  let idleBlink = 0; // koala: eyelid closure from the idle motion, composed with the tap blink
  const bendBody = (): void => {
    const g = sweepGeometry;
    if (g === null) return;
    g.attributes.position!.needsUpdate = true;
    g.attributes.normal!.needsUpdate = true;
    g.computeBoundingSphere();
  };
  if (sweepBody !== null) {
    sweepBody.setBend(description.headGroup.tilt); // the wilt droop: one smooth headward bend of the body (the head group turns by the same angle)
    bendBody();
  }
  const reaction = new TapReaction();
  const sizes = { height: description.framing.height, width: bodyPart !== undefined ? bodyPart.scale[0] * 2 : unit };
  // Idle motion of the continuous seahorse spine, composed with the tap reaction (never added on top of it). Rates: Fresh 1 / 1, Wilted 0.55 / 0.35.
  // Time is local to this mount and advances only while a frame runs; setMotion changes the rates without resetting the phase.
  let seaMotion: MotionRates = clampMotion(motionRates(description.wilted), { speed: 1, amplitude: 1 }, reduced ? 0 : 2); // named seaMotion: the bear's idle state below owns the name `motion`
  let motionTime = 0;
  let motionLast: number | null = null;
  // Octopus idle motion (#85): Fresh speed 1 / amplitude 1, Wilted 0.55 / 0.35; reduced motion sets the amplitude to 0 (the rest pose). The
  // motion time is local to this mount and advances only in `tick`. Every value is set absolutely and composed with the tap reaction.
  const octRates = octopusMotionRates(description.wilted);
  const octAmp = reduced ? 0 : octRates.amplitude;
  let octTime = 0;
  let octLast: number | null = null;
  let octLiftDone = 0;
  const contactBase = contactMesh === null ? null : { x: (contactMesh as Mesh).scale.x, y: (contactMesh as Mesh).scale.y };
  const applyOctopus = (headLift: number): number => {
    if (octLift === null) return 0;
    const t = octTime;
    const idle = octopusIdle(t, octAmp, octLift.unit);
    rig.position.y = idle.floatY;
    rig.rotation.set(idle.rotX, 0, idle.rotZ);
    rig.scale.set(1 + idle.breath, 1 + idle.breath * 0.32, 1 + idle.breath);
    if (contactMesh !== null && contactBase !== null) (contactMesh as Mesh).scale.set(contactBase.x * idle.shadow, contactBase.y * idle.shadow, 1);
    for (const { mesh, arm, at, rest, ringU, ring } of octArms) {
      if (rest === null) {
        const o = octopusArmWave(t, octAmp, arm.u0, arm.wavePhase, arm.waveSide, arm.waveUnit, arm.weight);
        mesh.position.set(at[0] + o[0], at[1] + o[1], at[2] + o[2]);
        continue;
      }
      // Rest + one offset per ring, written into the existing buffer (the rest normals are kept, as #85 does for the octopus).
      const attr = mesh.geometry.getAttribute('position');
      const out = attr.array as Float32Array;
      for (let i = 0; i < ringU.length; i++) {
        const o = octopusArmWave(t, octAmp, ringU[i]!, arm.wavePhase, arm.waveSide, arm.waveUnit, arm.weight);
        for (let q = i * ring * 3, e = q + ring * 3; q < e; q += 3) {
          out[q] = rest[q]! + o[0];
          out[q + 1] = rest[q + 1]! + o[1];
          out[q + 2] = rest[q + 2]! + o[2];
        }
      }
      attr.needsUpdate = true;
    }
    if (octMantle !== null && headLift !== octLiftDone) {
      // L70 head lift on the mantle sweep, only while it changes (during a tap); normals and bounds follow so raycasts hit the real surface.
      const m = octMantle;
      const attr = m.mesh.geometry.getAttribute('position');
      liftOctopusBody(m.rest, attr.array as unknown as Record<number, number>, m.lift, headLift);
      attr.needsUpdate = true;
      m.mesh.geometry.computeVertexNormals();
      m.mesh.geometry.computeBoundingSphere();
      m.mesh.geometry.computeBoundingBox();
      octLiftDone = headLift;
    }
    return idle.blink;
  };

  // Owl only: idle motion (breathing, sway, blink, head tilt) composed with the tap reaction. The idle clock is local to this mount. Every value is absolute
  // (rest + offset), so nothing accumulates. The body surface and the face discs are bent / tilted by rewriting their buffers in place.
  const owlMotion = { rates: owlMotionRates(description.wilted, reduced), time: 0, last: null as number | null };
  const tiltAxis = new Vector3(0, 0, 1);
  const tiltQ = new Quaternion();
  let owlDrawn: [number, number] = [Number.NaN, Number.NaN]; // head angle and head tilt of the last buffer rewrite
  const applyOwl = (headLift: number): void => {
    const idle = owlIdle(owlMotion.time, owlMotion.rates.amplitude, OWL_SCALE);
    living.position.y = idle.float;
    living.rotation.set(idle.pitchX, 0, idle.rollZ);
    living.scale.set(idle.scaleXZ, idle.scaleY, idle.scaleXZ);
    if (contactMesh !== null && contactBase !== null) contactMesh.scale.set(contactBase.x * idle.shadow, contactBase.y * idle.shadow, 1);
    const theta = description.headGroup.tilt - headLift;
    if (theta !== owlDrawn[0] || idle.headRoll !== owlDrawn[1]) {
      owlDrawn = [theta, idle.headRoll];
      owlSurfaces.forEach((surface, i) => {
        surface.update(theta, idle.headRoll);
        headGroup.position.set(...surface.pivot);
        const g = owlSurfaceGeometries[i]!;
        g.attributes.position!.needsUpdate = true;
        g.attributes.normal!.needsUpdate = true;
        g.computeBoundingSphere();
      });
      for (const { decal, geometry } of owlDecals) {
        decal.update(idle.headRoll);
        geometry.attributes.position!.needsUpdate = true;
        geometry.attributes.normal!.needsUpdate = true;
        geometry.computeBoundingSphere();
      }
    }
    for (const o of owlParts) {
      const q = owlPartPose([o.rest.x, o.rest.y, o.rest.z], { rw: o.rw, rcy: o.rcy, bcy: o.bcy }, idle.blink, idle.headRoll);
      o.mesh.position.set(q.x, q.y, q.z);
      o.mesh.quaternion.copy(o.q).premultiply(tiltQ.setFromAxisAngle(tiltAxis, q.roll));
      o.mesh.scale.z = o.sz * q.scaleZ;
      if (o.bcy !== undefined) o.mesh.scale.y = o.sy * q.scaleY;
    }
    for (const e of eyeMeshes) e.idle = 1 - idle.blink;
  };

  // Bear only: idle motion (breathing, sway, blink, ear twitch) composed with the tap reaction. The idle clock is local to this mount. Every value is absolute
  // (rest + offset), so nothing accumulates. The body surface is re-bent from the head angle (droop minus the tap head lift) by rewriting its buffers in place.
  const motion = { rates: bearMotionRates(description.wilted, reduced), time: 0, last: null as number | null };
  let bearDrawn = Number.NaN; // head angle of the last buffer rewrite
  const applyBear = (headLift: number): void => {
    if (bearSurfaces.length === 0) return; // no bear surface in this mount (the bear flag also covers the owl's surface): nothing to bend
    const idle = bearIdle(motion.time, motion.rates.amplitude, BEAR_SCALE);
    living.position.y = idle.float;
    living.rotation.set(idle.pitchX, 0, idle.rollZ);
    living.scale.set(idle.scaleXZ, idle.scaleY, idle.scaleXZ);
    if (contactMesh !== null && contactBase !== null) contactMesh.scale.set(contactBase.x * idle.shadow, contactBase.y * idle.shadow, 1);
    const theta = description.headGroup.tilt - headLift;
    if (theta !== bearDrawn) {
      bearDrawn = theta;
      for (const b of bearSurfaces) {
        b.source.update(theta);
        headGroup.position.set(...b.source.pivot);
        b.geometry.attributes.position!.needsUpdate = true;
        b.geometry.attributes.normal!.needsUpdate = true;
        b.geometry.computeBoundingSphere(); // raycasts follow the bent surface
      }
    }
    for (const e of bearBlinkers) {
      const q = bearBlinkPose([e.rest.x, e.rest.y, e.rest.z], { cy: e.cy, cz: e.cz }, idle.blink);
      e.mesh.position.set(e.rest.x, q.y, q.z);
      e.mesh.scale.z = e.sz * q.scaleZ;
    }
    for (const e of bearEars) {
      const d = bearEarTwitch(motion.time, motion.rates.amplitude, e.side, e.at);
      e.mesh.position.set(e.rest.x + d[0] * BEAR_SCALE, e.rest.y + d[1] * BEAR_SCALE, e.rest.z + d[2] * BEAR_SCALE);
    }
    for (const e of eyeMeshes) e.idle = 1 - idle.blink;
  };

  let ravenTime = 0; // raven only: renderer clock, elapsed seconds x speed (the description holds no time)
  let ravenLast: number | null = null;
  let ravenBlink = 0;
  const ravenOn = raven !== undefined && !reduced;
  // Raven idle motion (PR #85): breathe, sway and float on the rig, a small head bob on the head parts, blink on the eyes. It adds to the hop, head lift and tap
  // blink below, which stay as they were: the rig is a child of the group, the bob offsets parts inside the head group, the blink multiplies the eye scale.
  const applyRaven = (now: number): void => {
    if (raven === undefined) return;
    ravenTime = advanceRavenTime(ravenTime, ravenLast, now, raven.motion.speed);
    ravenLast = now;
    const pose = ravenPose(ravenTime, raven.motion.amplitude);
    const u = raven.unit;
    rig.position.y = pose.float * u;
    rig.rotation.set(pose.rotX, 0, pose.rotZ);
    rig.scale.set(1 + pose.breath, 1 + pose.breath * 0.32, 1 + pose.breath);
    ravenBlink = pose.blink;
    const by = pose.bobY * u;
    const bz = pose.bobZ * u;
    for (const b of ravenBobParts) b.mesh.position.set(b.base[0], b.base[1] + by * b.w, b.base[2] + bz * b.w);
    for (const r of ravenTubes) {
      r.tube.update(by, bz);
      for (const a of r.attributes) a.needsUpdate = true;
    }
    if (contact !== null) contact.scale.set(contactScale[0] * pose.shadow, contactScale[1] * pose.shadow, 1);
  };

  // Butterfly idle motion (breathe, sway, float, blink, wing flap), composed with the reaction in applyReaction: every value is absolute from (time, rates, pose).
  // Its clock is the shared motion clock above (motionTime / motionLast, advanced in tick with the same rates). Fresh 1 / 1, wilted 0.55 / 0.35; no amplitude under reduced motion.
  const spinePart = description.parts.find((p) => p.kind === 'spine');
  const rates = motionRates(description.wilted);
  const motionAmplitude = reduced ? 0 : rates.amplitude;
  let spineLift = 0;
  const applyReaction = (now: number): void => {
    const pose = reaction.active ? reaction.pose(now, description.wilted, sizes) : REST_POSE;
    const sm = spineMotion;
    const idle = sm === null ? null : seahorseIdle(motionTime, seaMotion.amplitude, sm.unit);
    const bflyIdle = spinePart === undefined ? null : butterflyIdle(motionTime, motionAmplitude, spinePart.params.unit ?? 1);
    const composed = bflyIdle === null ? null : composeButterflyPose(bflyIdle, pose, description.headGroup.tilt);
    // Every value below is absolute: hop + float, the head lift, and the blink on top of the tap blink.
    if (composed !== null) {
      group.position.y = composed.groupY;
    } else if (isOwl) {
      group.position.y = pose.hop;
    } else {
      group.position.y = pose.hop + (idle === null ? 0 : idle.floatY);
    }
    headGroup.rotation.x = description.headGroup.tilt - pose.headLift;
    if (composed !== null) headGroup.rotation.x = composed.headRotX; // butterfly: the composed pose carries the head angle
    if (sweepBody !== null) {
      headGroup.rotation.x = headAngle(description.headGroup.tilt, pose.headLift); // koala: the same angle; the body bends headward by it
      if (sweepBody.setBend(headGroup.rotation.x)) bendBody();
    }
    const blink = applyOctopus(pose.headLift); // 0 for every species but the octopus
    if (isOwl) applyOwl(pose.headLift);
    if (isBear) applyBear(pose.headLift);
    if (idle !== null) {
      group.rotation.set(idle.rotX, 0, idle.rotZ);
      group.scale.set(1 + idle.breath, 1 + idle.breath * 0.32, 1 + idle.breath);
      if (contactMesh !== null && contactBase !== null) (contactMesh as Mesh).scale.set(contactBase.x * idle.shadow, contactBase.y * idle.shadow, 1);
    }
    for (const e of eyeMeshes) {
      if (composed !== null) {
        e.mesh.scale.y = e.scaleY * composed.eyeScale;
        continue;
      }
      if (isOwl || isBear) {
        e.mesh.scale.y = e.scaleY * pose.eyeScaleY * e.idle;
        continue;
      }
      if (raven !== undefined) {
        e.mesh.scale.y = e.scaleY * pose.eyeScaleY * (1 - ravenBlink);
        continue;
      }
      e.mesh.scale.y = e.scaleY * pose.eyeScaleY * (idle === null ? 1 : 1 - idle.blink) * (1 - blink); // #85 blink: the eye collapses to its centre in y and 32% in z
      e.mesh.scale.z = e.scaleZ * (1 - 0.32 * blink);
      if (koalaIdle !== null) {
        e.mesh.scale.y = e.scaleY * pose.eyeScaleY * (1 - idleBlink);
        e.mesh.position.y = blinkedY(e.restY, e.centerY, eyeOpenness(pose.eyeScaleY, idleBlink));
      }
    }
    if (bflyIdle !== null && composed !== null && spinePart !== undefined) {
      group.rotation.set(bflyIdle.rotX, 0, bflyIdle.rotZ);
      group.scale.set(1 + bflyIdle.breath, 1 + bflyIdle.breath * 0.32, 1 + bflyIdle.breath);
      if (contactMesh !== null && contactBase !== null) contactMesh.scale.set(contactBase.x * bflyIdle.shadow, contactBase.y * bflyIdle.shadow, 1);
      for (const [side, fg] of flapGroups) fg.rotation.y = butterflyFlapRotationY(bflyIdle, side as 1 | -1);
      if (bflySpineMesh !== null && bflySpineRest !== null && composed.spineLift !== spineLift) {
        // The head lift turns the head side of the spine about the neck base so the skin follows the head group (and the raycast follows the skin).
        spineLift = composed.spineLift;
        const mesh: Mesh = bflySpineMesh;
        const attr = mesh.geometry.getAttribute('position');
        const k = spinePart.scale[0] || 1;
        const info = mesh.geometry.userData.spine as { ringT: ArrayLike<number>; segments: number };
        const pv = description.headGroup.pivot;
        liftButterflySpine(bflySpineRest, attr.array as unknown as Record<number, number>, info, [pv[0] / k, pv[1] / k, pv[2] / k], spinePart.params.liftFrom ?? 0, spinePart.params.liftTo ?? 1, spineLift);
        attr.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
        mesh.geometry.computeBoundingSphere();
      }
    }
    if (sm !== null && spineMesh !== null && spineRest !== null) {
      // Tail sway and the L70 head lift rebuilt from the cached rest vertices, so raycasts follow the real surface.
      const mesh = spineMesh as Mesh;
      const attr = mesh.geometry.getAttribute('position');
      deformSeahorseSpine(spineRest, attr.array as unknown as Record<number, number>, sm, motionTime, seaMotion.amplitude, pose.headLift);
      attr.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.computeBoundingBox();
    }
    tapRipple.visible = pose.rippleOpacity > 0;
    tapRipple.scale.set(Math.max(pose.rippleRadius, 1e-4), Math.max(pose.rippleRadius, 1e-4), 1);
    tapRippleMaterial.opacity = pose.rippleOpacity;
  };

  // Koala idle (PR #85 numbers, in koala-motion.ts): breathing, sway, bob, blink and ear twitch. Speed and amplitude are fixed by the health state.
  const clock = new IdleClock();
  const idleUnit = sweepPart?.sweep?.scale ?? 1;
  const earW = new Map<number, number>(); // per side: the PR #85 ear weight at the ear's centre, in #84 coordinates (rest pose)
  for (const e of earMeshes) {
    if (e.mesh.name !== 'ear-left' && e.mesh.name !== 'ear-right') continue;
    const pivot = description.headGroup.pivot;
    earW.set(e.side, earWeight((pivot[0] + e.rest.x) / idleUnit, (pivot[1] + e.rest.y) / idleUnit + (sweepPart?.sweep?.ground ?? 0), (pivot[2] + e.rest.z) / idleUnit));
  }
  const applyKoalaIdle = (ms: number): void => {
    if (koalaIdle === null || !breathes) return;
    const t = clock.advance(ms, koalaIdle.speed);
    const p = idlePose(t, koalaIdle.amplitude, idleUnit);
    rig.position.y = p.bobY;
    rig.rotation.set(p.rotX, 0, p.rotZ);
    rig.scale.set(...p.scale);
    if (contactMesh !== null && contactBase !== null) (contactMesh as Mesh).scale.set(contactBase.x * p.shadowScale, contactBase.y * p.shadowScale, 1);
    idleBlink = p.blink;
    for (const e of earMeshes) {
      const d = earTwitch(t, koalaIdle.amplitude, e.side, earW.get(e.side) ?? 0, idleUnit); // the whole ear moves with the weight at its centre
      e.mesh.position.set(e.rest.x + d[0], e.rest.y + d[1], e.rest.z + d[2]);
    }
  };

  const tick = (ms: number): void => {
    frame = 0;
    if (disposed) return;
    const t = ms / 1000;
    if (motionLast !== null) motionTime = advanceMotionTime(motionTime, (ms - motionLast) / 1000, seaMotion.speed);
    motionLast = ms;
    if (octLast !== null) octTime = octopusAdvanceTime(octTime, (ms - octLast) / 1000, octRates.speed);
    octLast = ms;
    if (isOwl) {
      owlMotion.time = owlAdvance(owlMotion.time, owlMotion.last === null ? 0 : t - owlMotion.last, owlMotion.rates.speed);
      owlMotion.last = t;
    }
    if (isBear) {
      motion.time = bearAdvance(motion.time, motion.last === null ? 0 : t - motion.last, motion.rates.speed);
      motion.last = t;
    }
    if (ravenOn) applyRaven(ms);
    else if (koalaIdle !== null) applyKoalaIdle(ms);
    else if (breathes && bodyMesh !== null) {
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
    setMotion(next: Partial<MotionRates>): MotionRates {
      seaMotion = clampMotion(next, seaMotion, reduced ? 0 : 2);
      return { ...seaMotion };
    },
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
