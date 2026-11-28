import * as THREE from 'three';
import { PhysMat } from '../quality.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// e4's (Mean's) tech wrist bands, built from simple shapes to match the concept art:
// a thick gunmetal cuff with polished chrome rims, a glowing orange band running round its middle,
// glowing slots on the sides and a round orange light pod on top with a chrome bezel.
// Units: the cuff is built around the +Y axis (the hand bone's direction), inner radius 1;
// scale it to the wrist. Materials are shared; each cuff gets its own glow material so it can pulse.

let shared = null;
function build() {
  const M = {
    steel: new PhysMat({ color: '#6b7079', metalness: 0.9, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }),
    chrome: new PhysMat({ color: '#d6d9de', metalness: 1, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 }),
    dark: new THREE.MeshStandardMaterial({ color: '#16171b', metalness: 0.6, roughness: 0.5 }),
  };
  // cuff body: lathe profile (radius, y), slightly barrel-shaped, open inside
  const prof = [[1.0, -0.5], [1.32, -0.5], [1.46, -0.42], [1.52, -0.2], [1.54, 0], [1.52, 0.2], [1.46, 0.42], [1.32, 0.5], [1.0, 0.5]].map(([r, y]) => new THREE.Vector2(r, y));
  const G = {
    cuff: new THREE.LatheGeometry(prof, 40),
    rim: new THREE.TorusGeometry(1.42, 0.08, 10, 40),
    groove: new THREE.TorusGeometry(1.53, 0.075, 10, 48),
    slot: new THREE.CapsuleGeometry(0.06, 0.32, 4, 10),
    podBase: new THREE.CylinderGeometry(0.5, 0.58, 0.32, 28),
    podBezel: new THREE.TorusGeometry(0.43, 0.08, 10, 28),
    podLight: new THREE.SphereGeometry(0.36, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2),
  };
  G.rim.rotateX(Math.PI / 2); G.groove.rotateX(Math.PI / 2);
  shared = { M, G };
}

/** One wrist band. glowColor: the orange light. Returns a Group; .userData.glow is its glow material. */
export function makeWristband({ glowColor = '#ff5a00' } = {}) {
  if (!shared) build();
  const { M, G } = shared;
  const glow = new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 1.3, roughness: 0.08, metalness: 0 });
  const g = new THREE.Group();
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m;
  };
  add(G.cuff, M.steel);
  add(G.rim, M.chrome, 0, 0.44, 0); add(G.rim, M.chrome, 0, -0.44, 0);
  add(G.groove, glow);
  // glowing slots, three on each side, set into the cuff
  for (const a of [Math.PI * 0.5, Math.PI * 1.5]) {
    for (const dy of [-0.22, 0.22]) {
      const s = add(G.slot, glow, Math.cos(a) * 1.5, dy, Math.sin(a) * 1.5, 0, 0, Math.PI / 2);
      s.rotation.set(0, -a, Math.PI / 2);
    }
  }
  // light pod on the back of the wrist (+Z of the cuff)
  const pod = new THREE.Group(); pod.position.set(0, 0, 1.46); pod.rotation.x = Math.PI / 2; g.add(pod);
  const pm = (geo, mat, y = 0) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = true; pod.add(m); return m; };
  pm(G.podBase, M.steel, 0.12);
  pm(G.podBezel, M.chrome, 0.28).rotation.x = Math.PI / 2;
  pm(G.podLight, glow, 0.27);
  g.userData.glow = glow;
  return bake(g);
}

// bake the cuff's ~15 static pieces into one mesh per material (4 draw calls per band)
function bake(g) {
  g.updateMatrixWorld(true);
  const byMat = new Map();
  g.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(o.matrixWorld);
    (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(geo);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of byMat) { const m = new THREE.Mesh(mergeGeometries(geos, false), mat); m.castShadow = true; out.add(m); }
  out.userData.glow = g.userData.glow;
  return out;
}
