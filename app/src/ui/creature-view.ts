import { renderSvg } from '../render/svg.ts';
import type { CreatureModel, HealthState } from '../types.ts';

// Chooses between the three.js renderer and the SVG fallback. This module never
// imports 'three' statically: the renderer is loaded with a dynamic import().

export interface CreatureMount {
  dispose(): void;
  // Optional (L64): present on the 3D mount. redraw() renders the current scene once.
  redraw?(): void;
  canvas?: HTMLCanvasElement;
}

export type ThreeLoader = () => Promise<{
  mountThreeCreature(container: HTMLElement, model: CreatureModel, health: HealthState): CreatureMount;
}>;

export interface MountDeps {
  webgl: boolean;
  loadThree: ThreeLoader;
}

export function detectWebGL(doc: Pick<Document, 'createElement'>): boolean {
  try {
    const canvas = doc.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function chooseRenderer(webglAvailable: boolean): 'three' | 'svg' {
  return webglAvailable ? 'three' : 'svg';
}

const defaultDeps = (): MountDeps => ({
  webgl: detectWebGL(document),
  loadThree: () => import('../render/three-renderer.ts'),
});

let current: CreatureMount | null = null;
let sequence = 0;

// The active 3D mount as a capture source, or null when the SVG fallback is shown.
export function currentCanvasSource(): { redraw(): void; canvas: HTMLCanvasElement } | null {
  const m = current;
  if (m === null || m.redraw === undefined || m.canvas === undefined) return null;
  const redraw = m.redraw.bind(m);
  return { redraw, canvas: m.canvas };
}

// Renders the creature into stage. A newer call supersedes an older one that is
// still loading, so a stale mount can never overwrite a newer one.
export async function mountCreature(
  stage: HTMLElement,
  model: CreatureModel,
  health: HealthState,
  deps: MountDeps = defaultDeps(),
): Promise<'three' | 'svg'> {
  const mine = ++sequence;

  if (chooseRenderer(deps.webgl) === 'three') {
    try {
      const mod = await deps.loadThree();
      if (mine !== sequence) return 'three';
      const mount = mod.mountThreeCreature(stage, model, health);
      if (mine !== sequence) {
        mount.dispose();
        return 'three';
      }
      // The new canvas has replaced the stage content; release the old mount.
      const previous = current;
      current = mount;
      previous?.dispose();
      return 'three';
    } catch {
      if (mine !== sequence) return 'svg';
      // fall through to SVG
    }
  }
  current?.dispose();
  current = null;
  stage.innerHTML = renderSvg(model, health);
  return 'svg';
}
