// Geometry health check for every fresh-zoo species (no browser needed).
//   node --import ./fresh-common/node-register.mjs fresh-common/check.mjs [octopus bear ...]
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const all = ['octopus', 'bear', 'owl', 'raven', 'koala', 'butterfly'];
const want = process.argv.slice(2).length ? process.argv.slice(2) : all;
let failed = 0;
for (const name of want) {
  const file = pathToFileURL(path.resolve(import.meta.dirname, `../fresh-${name}/${name}.js`)).href;
  const mod = await import(file);
  const t0 = performance.now();
  const { group, report, mesh } = mod.build();
  const ms = Math.round(performance.now() - t0);
  let detailMeshes = 0, detailVerts = 0, detailBad = 0;
  group.traverse((o) => {
    if (o.isMesh && o.name !== 'body') {
      detailMeshes++;
      const p = o.geometry.attributes.position, nrm = o.geometry.attributes.normal;
      detailVerts += p.count;
      for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) detailBad++;
      if (nrm) for (let i = 0; i < nrm.array.length; i++) if (!Number.isFinite(nrm.array[i])) detailBad++;
    }
  });
  const r = report;
  // bounding box of the skin
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < mesh.positions.length; i += 3) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], mesh.positions[i + a]); hi[a] = Math.max(hi[a], mesh.positions[i + a]);
  }
  const ok = r.nonFinite === 0 && r.normalLengthBad === 0 && r.degenerateTriangles === 0 && r.nonManifoldEdges === 0 && r.boundaryEdges === 0 && r.faceNormalAgreement > 0.99 && detailBad === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${ms} ms, skin ${r.vertices} v / ${r.triangles} t, nonFinite=${r.nonFinite}, badNormalLen=${r.normalLengthBad}, degenerate=${r.degenerateTriangles}, tiny(<1e-8)=${r.tinyTriangles}, boundaryEdges=${r.boundaryEdges}, nonManifold=${r.nonManifoldEdges}, faceNormalAgree=${(r.faceNormalAgreement * 100).toFixed(2)}%, components=${r.components} ${JSON.stringify(r.componentSizes)}, bbox=[${lo.map((v) => v.toFixed(2))}]..[${hi.map((v) => v.toFixed(2))}], detail meshes=${detailMeshes} (${detailVerts} v, nonFinite=${detailBad})`);
}
process.exit(failed ? 1 : 0);
