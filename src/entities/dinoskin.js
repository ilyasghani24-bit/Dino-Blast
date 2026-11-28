// Warm the dino's blue-lavender skin toward purple: rotate the hue of the bluish texels only,
// so the cream belly, claws, gloves and eyes keep their colours. Done in the shader, no new textures.
const SKIN = new Set(['Skin', 'Scales']);
const done = new WeakSet();

export function purpleDino(root, { hue = 0.46, sat = 1.04 } = {}) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!SKIN.has(m.name) || done.has(m)) continue;
      done.add(m);
      // 5.5: one even, matte finish. The model's roughness texture swings from glossy (0.3) to matte (0.95) in
      // patches, and the glossy ones caught the bright sky as pale blotches, so the purple didn't read as solid
      m.roughnessMap = null;
      m.roughness = 0.72;
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          {
            vec3 c = diffuseColor.rgb;
            float blue = smoothstep(0.02, 0.18, c.b - max(c.r, c.g));   // only the blue skin
            // hue rotation around the grey axis
            const float A = ${hue.toFixed(3)};
            float cs = cos(A), sn = sin(A);
            vec3 k = vec3(0.57735);
            vec3 r = c * cs + cross(k, c) * sn + k * dot(k, c) * (1.0 - cs);
            float l = dot(r, vec3(0.2126, 0.7152, 0.0722));
            r = max(mix(vec3(l), r, ${sat.toFixed(3)}), 0.0);
            diffuseColor.rgb = mix(c, r, blue);
          }`);
      };
      m.customProgramCacheKey = () => 'purpleDino';
      m.needsUpdate = true;
    }
  });
}
