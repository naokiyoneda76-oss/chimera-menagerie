import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createMotion } from './motion.js';

for (const species of ['seahorse', 'octopus', 'bear', 'owl', 'raven', 'koala', 'butterfly']) {
  test(`${species}: starts, animates, pauses and restores rest`, () => {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(.2), mat);
    mesh.userData.blinkCenter = [0, 0, 0];
    group.add(mesh);
    const arms = species === 'octopus' ? [[[0, 0, 0, .2], [.4, 0, 0, .15]]] : undefined;
    const drive = createMotion(group, species, { reduce: true, arms });
    const shader = { uniforms: {}, vertexShader: '#include <beginnormal_vertex>\n#include <begin_vertex>' };
    mesh.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /vec3 transformed = motionPosition/);
    assert.deepEqual(drive.setMotion(), { speed: 1, amplitude: 0 });
    drive.update(0);
    assert.equal(group.position.y, 0);
    drive.setMotion({ amplitude: 1 });
    for (let i = 1; i <= 180; i++) drive.update(i * 20);
    assert.notEqual(group.scale.x, 1);
    assert(shader.uniforms.motionBlink.value > .85, 'the blink closes');
    for (let i = 181; i <= 200; i++) drive.update(i * 20);
    assert.equal(shader.uniforms.motionBlink.value, 0, 'the blink opens again');
    const pose = [...group.position.toArray(), ...group.scale.toArray()];
    const phase = shader.uniforms.motionTime.value;
    drive.setMotion({ speed: 0 });
    drive.update(4050);
    assert.deepEqual([...group.position.toArray(), ...group.scale.toArray()], pose);
    assert.equal(shader.uniforms.motionTime.value, phase);
    assert.deepEqual(drive.setMotion({ speed: 99, amplitude: NaN }), { speed: 3, amplitude: 1 });
    drive.setMotion({ amplitude: 0 });
    drive.update(4100);
    assert.deepEqual(group.position.toArray(), [0, 0, 0]);
    assert.deepEqual(group.scale.toArray(), [1, 1, 1]);
    assert.equal(shader.uniforms.motionBlink.value, 0);
  });
}
