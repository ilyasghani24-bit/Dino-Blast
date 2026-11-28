import * as THREE from 'three';

// Egg shell detail, drawn in the shader so it costs no textures:
//   speckles  fine darker flecks and soft mottling over the shell (not on the purple spots)
//   gloss     a glossier clear coat
//   cracks    hairline cracks that spread down from the top as an egg gets ready to hatch
//             (uCrack 0 = whole, 1 = about to burst), with a faint glow leaking through
// Patterns live in the egg's own space, so they stay put while it rolls.

const GLSL = /* glsl */`
float eh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
vec3 eh3(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
float evn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(eh(i), eh(i + vec3(1,0,0)), f.x), mix(eh(i + vec3(0,1,0)), eh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(eh(i + vec3(0,0,1)), eh(i + vec3(1,0,1)), f.x), mix(eh(i + vec3(0,1,1)), eh(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// distance to the nearest edge between Voronoi cells: thin lines where it is small
float eCell(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = g + eh3(i + g) - f;
    float d = dot(o, o);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
`;

export function patchEggMaterial(mat, crack = { value: 0 }) {
  const spot = mat.name === 'Egg_Spot';
  if (mat.isMeshPhysicalMaterial) { mat.clearcoat = 0.85; mat.clearcoatRoughness = 0.12; }
  mat.roughness = spot ? 0.32 : 0.36;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.uniforms.uCrack = crack;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEggP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEggP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEggP;\nuniform float uCrack;\n' + GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float eggCrackLine = 0.0;
        {
          vec3 q = vEggP * 1.8;
          ${spot ? '' : `
          // speckles: tiny warm-grey flecks plus a soft cream mottling
          float fleck = smoothstep(0.72, 0.8, evn(q * 20.0)) * 0.7 + smoothstep(0.76, 0.84, evn(q * 44.0 + 3.1)) * 0.5;
          float mott = evn(q * 3.0) * 0.6 + evn(q * 7.0) * 0.4;
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 0.86, 0.8), mott * 0.7);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.43, 0.4), fleck * 0.75);`}
          // cracks: spread from the top of the egg downward as uCrack rises
          if (uCrack > 0.001) {
            float top = smoothstep(1.0 - uCrack * 0.85, 1.12 - uCrack * 0.85, vEggP.y / 1.25 + (evn(vEggP * 3.0) - 0.5) * 0.15);
            float wob = evn(vEggP * 9.0) * 0.06;
            float e = eCell(vEggP * 4.2 + wob);
            float w = 0.025 + 0.035 * uCrack;
            eggCrackLine = (1.0 - smoothstep(w * 0.5, w, e)) * top;
            // finer branch cracks once it is close to bursting
            float e2 = eCell(vEggP * 6.5 + 4.0);
            eggCrackLine = max(eggCrackLine, (1.0 - smoothstep(0.012, 0.028, e2)) * top * smoothstep(0.45, 0.9, uCrack));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.06, 0.08), eggCrackLine);
          }
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // light from the angry alien inside leaking through the cracks
        totalEmissiveRadiance += vec3(1.0, 0.3, 0.12) * eggCrackLine * smoothstep(0.6, 1.0, uCrack) * 0.3;`);
  };
  mat.customProgramCacheKey = () => 'eggshell-' + (spot ? 's' : 'w');
  mat.needsUpdate = true;
  return mat;
}

/** Speckle and gloss on the library egg (thrown eggs, the HUD icon). */
export function patchLibraryEgg(lib) {
  const done = new Set();
  const root = lib.Egg;
  if (!root) return;
  root.traverse((o) => {
    if (o.isMesh && !done.has(o.material)) { done.add(o.material); patchEggMaterial(o.material); }
  });
}
