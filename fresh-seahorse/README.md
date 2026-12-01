# fresh-seahorse

A standalone seahorse demo modelled entirely in code (Three.js). It does not import or share anything with `app/src`, and no image is used as a texture or sprite.

## Run

The page loads Three.js (0.180, the version in `app/package.json`) from `app/node_modules` through an import map, so install it once, then serve the repository root with any static server.

```bash
# 1. install the existing dependency (one time)
cd app && npm ci && cd ..

# 2. serve the repository root (any static server works)
python3 -m http.server 8080

# 3. open
#    http://localhost:8080/fresh-seahorse/
```

Opening `index.html` through `file://` does not work (ES modules and the import map need HTTP).
Drag to orbit, wheel to zoom. The idle bob stops when `prefers-reduced-motion` is set.

## Files

| file | role |
| --- | --- |
| `index.html` | page, import map, background |
| `main.js` | renderer, lights, orbit camera, idle motion |
| `seahorse.js` | all modelling code (`buildSeahorse()`) |

## How it is modelled

- **Skin (one mesh).** A single tube is swept along one spine (centripetal Catmull-Rom through hand-placed control points) from the tail tip, through the tail curl, the pear-shaped body, the thick neck and the round head, to the snout. The radius at each control point is interpolated with a monotone cubic, so the body, neck and head are one continuous surface. There are no separate neck rings or collars. The seam column of the tube is shared so shading has no seam.
- **Mouth.** A lathe (rolled lip and a hollow) caps the open end of the snout.
- **Crown.** Five round-tipped knobs (lathe) stand on the crest line from forehead to back of head, joined by a low ridge tube embedded in the skin.
- **Eyes.** Large eyes (sclera, iris, dark ring, pupil, highlights, lash) sit toward the sides of the head. Their position comes from the same surface function the skin uses.
- **Smile.** A thin tube that follows the cheek surface.
- **Tail.** A tapering spiral curled under the body. This part is a design instruction, not something observed in the reference view.
- **Colour.** Per-vertex colours: gold body, amber neck, deeper orange crest, a light throat tint, pale dots, cheek blush. The camera starts at a three-quarter view.

Spine data: the 3D positions and radii are the `CP` table at the top of `seahorse.js`. The bend from neck to head was tuned so the tube radius never exceeds the local bend radius (no fold on the throat side).

Motion controls match the other Fresh Zoo demos:
`window.setMotion({ speed: 1, amplitude: 1 })`. See
[the shared motion documentation](../fresh-common/README.md#motion-controls-all-seven-demos)
for reduced motion, pause, and value ranges.
