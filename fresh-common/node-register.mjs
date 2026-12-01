// Lets Node resolve the bare "three" specifier the same way the pages' import map does.
// usage: node --import ./fresh-common/node-register.mjs fresh-common/check.mjs [species...]
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const three = pathToFileURL(path.resolve(import.meta.dirname, '../app/node_modules/three/build/three.module.js')).href;
const hook = `export async function resolve(s, c, n) { if (s === 'three') return { url: ${JSON.stringify(three)}, shortCircuit: true }; return n(s, c); }`;
register('data:text/javascript,' + encodeURIComponent(hook), import.meta.url);
