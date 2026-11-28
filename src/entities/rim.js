import * as THREE from 'three';

// A soft glowing edge (rim light) around a character, so it stands out from the busy painted
// background at phone size. Strongest along the top and the far edges, faint underneath, and
// added on top of whatever look the material already has (it chains onto any earlier shader patch).

/** Outline thickness as a fraction of the character's body height: everyone has one, the hero's is the thickest. */
export const OUTLINE = { hero: 0.0062, heroColor: '#3d1d5c', alien: 0.0095 }; // 5.5: hero's thinner and purple (was 0.0121, near-black)

/**
 * Character light: on dark levels (sunset, the night boss stage) the hero and the aliens get a lift of
 * their own colours, so they stay bright and readable while the world around them darkens.
 * Set per level from the theme (game.js); 0 in daylight.
 */
export const CHAR_LIGHT = { value: 0 };
export const CHAR_LIGHT_BY_THEME = [0, 0, 0.04, 0.14, 0.55];

/** Rim settings: the hero gets a bright one so you can always find yourself; aliens a soft one. */
export const RIM = {
  hero: { color: '#f3e8ff', strength: 0.32, power: 3.2 }, // 5.5: softer and lavender, so his edges stay purple
  alien: { color: '#fff3dc', strength: 0.34, power: 2.8 },
};

/** Add a rim light to every material of a model (each material patched once). */
export function addRim(root, { color = '#ffffff', strength = 0.4, power = 2.6, lift = 1 } = {}) {
  const mats = root.userData.mats || [];
  if (!mats.length) root.traverse((o) => { if (o.isMesh) mats.push(...[].concat(o.material)); });
  const u = { uRimC: { value: new THREE.Color(color) }, uRimK: { value: strength }, uRimP: { value: power }, uCharLift: CHAR_LIGHT, uLiftK: { value: lift } };
  for (const m of mats) {
    if (!m || m.userData.rim || !('emissive' in m)) continue;
    m.userData.rim = u;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      if (prev) prev.call(this, sh, r);
      Object.assign(sh.uniforms, u);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRimC; uniform float uRimK, uRimP, uCharLift, uLiftK;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec3 rn = normalize(normal);
            float rimF = 1.0 - clamp(dot(rn, normalize(vViewPosition)), 0.0, 1.0);
            float up = 0.45 + 0.55 * clamp(rn.y * 0.5 + 0.5, 0.0, 1.0); // brighter on top, faint underneath
            totalEmissiveRadiance += uRimC * pow(rimF, uRimP) * uRimK * up;
            totalEmissiveRadiance += diffuseColor.rgb * uCharLift * uLiftK; // dark levels: keep the characters bright
          }`);
    };
    const base = prevKey && prevKey !== THREE.Material.prototype.customProgramCacheKey ? prevKey.call(m) : prev ? prev.toString() : m.type;
    m.customProgramCacheKey = () => base + '-rim';
    m.needsUpdate = true;
  }
  return u;
}


/**
 * A thin dark outline around a model: a slightly fattened, inside-out copy of each chosen mesh,
 * drawn behind it. The copy is pushed out along smoothed normals (averaged where the mesh is split
 * into pieces), so the line stays unbroken. Everyone gets one; the hero's is the thickest.
 *  width: in the mesh's own units; or rel: a fraction of the biggest mesh's height (same look on any model)
 */
const outlineMats = new Map();
const OUTLINE_PUSH = '0.09'; // world units, see outlineMat
function outlineMat(color, width) {
  const key = color + '|' + width.toFixed(5);
  if (outlineMats.has(key)) return outlineMats.get(key);
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOutW = { value: width };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uOutW;\nattribute vec3 smoothN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += smoothN * uOutW;')
      // 5.5: push the outline shell a little away from the camera before it's drawn. Only the silhouette
      // (where there's nothing of the body in front of it) still shows; the bits that used to poke through
      // the body in creases (round the eyes, the mouth, between arm and chest, inside the gloves) stay hidden
      .replace('#include <project_vertex>', `#include <project_vertex>\ngl_Position = projectionMatrix * vec4(mvPosition.xyz + normalize(mvPosition.xyz) * ${OUTLINE_PUSH}, 1.0);`);
  };
  mat.customProgramCacheKey = () => 'outline4';
  outlineMats.set(key, mat);
  return mat;
}
function smoothNormals(geo) {
  if (geo.attributes.smoothN) return;
  // average the normals of vertices that share a position (the mesh's seams)
  const pos = geo.attributes.position, nor = geo.attributes.normal, n = pos.count;
  const key = (i) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const sum = new Map();
  for (let i = 0; i < n; i++) {
    const k = key(i), s = sum.get(k) || [0, 0, 0];
    s[0] += nor.getX(i); s[1] += nor.getY(i); s[2] += nor.getZ(i); sum.set(k, s);
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = sum.get(key(i)), l = Math.hypot(s[0], s[1], s[2]) || 1;
    out[i * 3] = s[0] / l; out[i * 3 + 1] = s[1] / l; out[i * 3 + 2] = s[2] / l;
  }
  geo.setAttribute('smoothN', new THREE.BufferAttribute(out, 3));
}

export function addOutline(root, { color = '#24102f', width = 0.04, rel = 0, only = null, skip = null } = {}) {
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.outline || !o.geometry.attributes.normal) return;
    const m0 = [].concat(o.material)[0];
    if (only && !only.includes(m0.name)) return;
    if (skip && skip.includes(m0.name)) return;
    if (m0.transparent || o.name === 'CartoonTooth') return; // no outlines round glass, glows or effects
    meshes.push(o);
  });
  if (!meshes.length) return null;
  if (rel) {
    let big = meshes[0];
    for (const o of meshes) if (o.geometry.attributes.position.count > big.geometry.attributes.position.count) big = o;
    big.geometry.computeBoundingBox();
    const bb = big.geometry.boundingBox;
    width = rel * Math.max(bb.max.y - bb.min.y, bb.max.x - bb.min.x, bb.max.z - bb.min.z);
  }
  const mat = outlineMat(color, width);
  root.userData.outlineW = width;
  for (const o of meshes) {
    smoothNormals(o.geometry);
    let shell;
    if (o.isSkinnedMesh) { shell = new THREE.SkinnedMesh(o.geometry, mat); shell.bind(o.skeleton, o.bindMatrix); shell.bindMode = o.bindMode; }
    else shell = new THREE.Mesh(o.geometry, mat);
    shell.userData.outline = true;
    if (o.morphTargetInfluences) shell.morphTargetInfluences = o.morphTargetInfluences; // blinks with the body (5.5)
    shell.castShadow = false; shell.receiveShadow = false;
    shell.frustumCulled = false;
    o.parent.add(shell); // beside the mesh, with the same transform
    shell.position.copy(o.position); shell.quaternion.copy(o.quaternion); shell.scale.copy(o.scale);
  }
  return mat;
}
