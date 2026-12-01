# fresh-zoo (octopus, bear, owl, raven, koala, butterfly)

Six standalone Three.js demos in the same form as `fresh-seahorse`: one folder per species, each with its own `index.html`, `main.js` and modelling module. They do not import or share anything with `app/src`. No image is used as a texture or sprite, and the reference images are not in the repository.

## Run

Three.js (0.180, the version in `app/package.json`) is loaded from `app/node_modules` through an import map, so no new dependency, CDN or build step is needed.

```bash
cd app && npm ci && cd ..          # one time (existing dependency)
python3 -m http.server 8080        # serve the repository root
# open http://localhost:8080/fresh-octopus/  (or fresh-bear, fresh-owl, fresh-raven, fresh-koala, fresh-butterfly)
```

Drag with the mouse or one finger to orbit; wheel or pinch to zoom. Opening via `file://` does not work (ES modules + import map).

Geometry health check (no browser; prints vertex/triangle counts, non-finite values, normal lengths, open/non-manifold edges, face/vertex normal agreement, connected components):

```bash
node --import ./fresh-common/node-register.mjs fresh-common/check.mjs            # all six
node --import ./fresh-common/node-register.mjs fresh-common/check.mjs raven owl   # some
```

## Shared code (`fresh-common/`)

| file | role |
| --- | --- |
| `field.js` | pure JS implicit field: ellipsoid / tapered polyline-tube primitives joined by an exponential smooth union, colour blended with the same weights, contoured by marching tetrahedra into one welded indexed mesh; normals come from the field gradient |
| `surface.js` | spline / spine helpers, felt-like decals projected onto the zero level set, strokes, colour grain |
| `parts.js` | Three.js glue: matte clay materials, layered eyes, decal and stroke meshes, `assemble()` |
| `viewer.js` | page shell: dark-green stage, soft lights, OrbitControls (mouse + touch), first camera per species |
| `check.mjs`, `node-register.mjs` | Node health check (resolves bare `three` like the import map does) |

## Core of each species

Main body = one continuous contoured surface from a spine / smooth-union field. Eyes, decals, strokes, suckers and the owl beak are surface detail meshes.

| species | core |
| --- | --- |
| octopus | mantle + neck + belly ellipsoids, and eight arms that are each one tapered tube on its own Catmull-Rom spine starting inside the neck (fused roots); the two outer arms continue the spine into a spiral curl; cream strip and suckers are placed from the same spine frames |
| bear | one egg: a single tapered tube on a vertical spine (wide belly to narrow crown, slightly flattened front-to-back); ears, muzzle, arms and feet are field bumps on it |
| owl | head and body are one round egg (two flattened ellipsoids fused); ear tufts are flat tapered tubes buried in the crown, wings are flat tubes along the flanks |
| raven | one spine from chest through head out along the upper mandible (radius 0.78 to 0.035), so neck, head and hooked beak are a single sweep; lower mandible, back of head, wings, tail, legs and toes join in the same field; first view is turned 3/4 |
| koala | egg body on a vertical spine; each big ear is a thick disc whose rim is a ring of puff spheres (scalloped cloud edge), the big nose is a field primitive |
| butterfly | head and squat body ellipsoids with cheeks, nose and mittens; antennae are tapered tubes ending in a club; each wing is a fore-lobe + hind-lobe plate swept back in a V; leaf collar is felt decals |

## Verification done

- Node geometry check (`check.mjs`): all six pass. Skin meshes are single connected components with 0 open edges, 0 non-manifold edges, 0 non-finite values, unit-length normals, and 99.99-100 % of faces agreeing with their vertex normals. Detail meshes have no non-finite values.
- Real browser (headless Chromium through Playwright, WebGL2): each page loaded with no console errors. I looked at screenshots of the first view of all six at their final code, back views of all six (the raven and butterfly back views were taken before their last small edits and not re-viewed), and side views of the bear, owl and (earlier) raven. Side views of the octopus, koala and butterfly, and the raven back after the final colour change, were rendered but not inspected. A scripted mouse drag and a CDP touch drag both moved the camera on all six pages.
- The Playwright pages were served from an in-memory route that mapped the repository files, because the sandbox browser could not reach a local HTTP server. Three.js r180 was taken from the upstream git tag for this check, because the npm registry was blocked in the sandbox. The committed files do not change `app/`.

## Motion controls (all seven demos)

The original mouse / touch camera orbit and zoom are unchanged. The creature
moves independently from the camera. Serve the repository root over HTTP as
above; use `/fresh-seahorse/` for the seventh demo.

After the page is ready, call the same function on any of the seven pages:

```js
window.setMotion({ speed: 1.3, amplitude: 1.15 }); // energetic
window.setMotion({ speed: 0.55, amplitude: 0.35 }); // wilted
window.setMotion({ speed: 0 });                    // pause in the current pose
window.setMotion({ amplitude: 0 });                // rest shape, no motion
window.setMotion({ speed: 1, amplitude: 1 });      // normal
```

`speed` scales elapsed animation time (0–3); `amplitude` scales travel and
rotation (0–2). Omitted or non-finite values leave the setting unchanged; the
function returns the active settings. Changing speed does not restart the
animation phase. The default is `{speed: 1, amplitude: 1}`; when reduced
motion is preferred the initial amplitude is 0. Enlarged butterfly wings
remain enlarged even when motion is off.

| Demo | In addition to breathing, swaying and blinking |
| --- | --- |
| Seahorse | Soft up/down drift plus a wave through the end of the curled tail |
| Octopus | A staggered wave follows the eight arm spines; suckers move with the skin |
| Bear | Brief, staggered little ear twitches |
| Owl | Occasional tilt through the upper body, with the eyes and face following it |
| Raven | A small head bob and forward/back motion |
| Koala | Brief, staggered little ear twitches |
| Butterfly | Wide wings with slow, broad hinge motion; the markings move with them |

Run the motion controller test with
`node --import ./fresh-common/node-register.mjs --test fresh-common/motion.test.mjs`.
