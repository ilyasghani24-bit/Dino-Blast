import * as THREE from 'three';

// The rope bridge sags under weight. The sag is kept as a row of springy sample points
// along the bridge (so it dips under a load, follows it across and bounces back after it
// leaves); the planks and ropes bend in the vertex shader, and whatever stands on the
// bridge is lowered by the same amount so it stays on the planks.

export const BRIDGE = { x0: -3, x1: 3, on: true }; // on: the stage has a rope bridge
const N = 13;                 // sample points across the bridge
const MAX_SAG = 0.32;         // world units under a full load in the middle

export const SAG = { value: new Float32Array(N) };
const vel = new Float32Array(N);
const target = new Float32Array(N);

const GLSL = /* glsl */`
uniform float uSag[${N}];
float bridgeSag(float x) {
  float t = clamp((x - (${BRIDGE.x0.toFixed(1)})) / ${(BRIDGE.x1 - BRIDGE.x0).toFixed(1)}, 0.0, 1.0) * ${(N - 1).toFixed(1)};
  int i = int(floor(t));
  float f = t - float(i);
  float a = 0.0, b = 0.0;
  for (int k = 0; k < ${N}; k++) { if (k == i) a = uSag[k]; if (k == i + 1) b = uSag[k]; }
  return mix(a, b, f);
}`;

/** Make a material bend with the bridge (keeps whatever shader patch it already has). */
export function sagMaterial(src, k = 1) {
  const m = src.clone();
  const prev = src.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uSag = SAG;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed.y -= bridgeSag((modelMatrix * vec4(transformed, 1.0)).x) * ${k.toFixed(2)};`);
  };
  const key = src.customProgramCacheKey ? src.customProgramCacheKey() : '';
  m.customProgramCacheKey = () => key + '-bridge' + k;
  return m;
}

/**
 * Advance the springs. loads: [{x, w}] things on the bridge (w = weight, 1 for a big egg).
 * The dip under a load spreads to its neighbours and is zero at the posts.
 */
export function updateBridge(dt, loads) {
  const span = BRIDGE.x1 - BRIDGE.x0;
  for (let i = 0; i < N; i++) {
    const x = BRIDGE.x0 + (i / (N - 1)) * span;
    const env = Math.sin((i / (N - 1)) * Math.PI);
    let s = 0;
    for (const L of loads) s += L.w * Math.exp(-(((x - L.x) / 1.7) ** 2));
    target[i] = Math.min(1.2, s) * env * MAX_SAG;
  }
  // spring toward the target: a slightly bouncy, rope-like response
  const step = Math.min(dt, 1 / 30);
  for (let i = 0; i < N; i++) {
    vel[i] += ((target[i] - SAG.value[i]) * 90 - vel[i] * 7) * step;
    SAG.value[i] += vel[i] * step;
  }
}

/** How far the bridge has dipped at x (0 off the bridge). */
export function sagAt(x) {
  if (!BRIDGE.on || x <= BRIDGE.x0 || x >= BRIDGE.x1) return 0;
  const t = ((x - BRIDGE.x0) / (BRIDGE.x1 - BRIDGE.x0)) * (N - 1);
  const i = Math.floor(t), f = t - i;
  return SAG.value[i] * (1 - f) + SAG.value[Math.min(N - 1, i + 1)] * f;
}

export function resetBridge() { SAG.value.fill(0); vel.fill(0); }

/** Give every mesh in a group bridge-bending materials. */
export function makeSagging(group, k = 1) {
  const cache = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (!cache.has(o.material)) cache.set(o.material, sagMaterial(o.material, k));
    o.material = cache.get(o.material);
  });
  return group;
}

export { THREE };
