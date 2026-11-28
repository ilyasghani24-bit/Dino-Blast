import * as THREE from 'three';
import { PhysMat } from '../quality.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The shooter alien's ray gun, built from simple shapes to match the concept art:
// a royal-blue tapered body with orange bands and a top fin, an orange petal muzzle cupping a glowing
// magenta orb, a blue grip with an orange butt and button, a little antenna with a yellow ball,
// two glowing slits and a pale-blue decal on the side.
// Units: the gun is ~1.7 long along +Z (barrel forward); the grip hangs down at the origin.
// Geometries and materials are shared between all guns; each gun gets its own orb material so its
// glow can pulse while charging.

let shared = null;
function build() {
  const phys = (color, o = {}) => new PhysMat({ color, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.2, ...o });
  const M = {
    blue: phys('#1f45d6'),
    orange: phys('#ff8e14'),
    yellow: phys('#ffc21a'),
    decal: new THREE.MeshStandardMaterial({ color: '#9fd6ff', roughness: 0.4 }),
    slit: new THREE.MeshBasicMaterial({ color: '#ff5cf0' }),
  };
  // barrel: lathe profile along Y, rotated to +Z later (rear narrow, front wide)
  const prof = [[0.0, -0.42], [0.2, -0.42], [0.22, -0.3], [0.25, 0.0], [0.3, 0.3], [0.33, 0.48], [0.0, 0.48]].map(([r, y]) => new THREE.Vector2(r, y));
  const G = {
    barrel: new THREE.LatheGeometry(prof, 28),
    band: new THREE.TorusGeometry(0.27, 0.075, 12, 28),
    bandBig: new THREE.TorusGeometry(0.36, 0.1, 12, 28),
    cap: new THREE.CylinderGeometry(0.2, 0.22, 0.14, 28),
    capRim: new THREE.TorusGeometry(0.19, 0.05, 10, 24),
    neck: new THREE.CylinderGeometry(0.13, 0.15, 0.16, 20),
    fin: new RoundedBoxGeometry(0.22, 0.14, 0.62, 3, 0.06),
    petal: new THREE.SphereGeometry(1, 20, 14),
    orb: new THREE.SphereGeometry(0.27, 28, 20),
    grip: new RoundedBoxGeometry(0.24, 0.5, 0.3, 3, 0.09),
    butt: new RoundedBoxGeometry(0.29, 0.12, 0.38, 3, 0.05),
    button: new THREE.CylinderGeometry(0.075, 0.075, 0.3, 18),
    trigger: new RoundedBoxGeometry(0.07, 0.18, 0.07, 2, 0.03),
    stalk: new THREE.CylinderGeometry(0.03, 0.035, 0.26, 10),
    ball: new THREE.SphereGeometry(0.075, 16, 12),
    slit: new THREE.CapsuleGeometry(0.022, 0.12, 4, 8),
    decal: new THREE.SphereGeometry(0.1, 16, 10),
  };
  shared = { M, G };
}

function buildParts() {
  if (!shared) build();
  const { M, G } = shared;
  const gun = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, s = null) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    if (s) m.scale.set(...s);
    m.castShadow = true;
    gun.add(m);
    return m;
  };
  const H = 0.36; // barrel axis height above the grip
  add(G.barrel, M.blue, 0, H, 0.42, Math.PI / 2);
  add(G.band, M.orange, 0, H, 0.12);
  add(G.bandBig, M.orange, 0, H, 0.72);
  add(G.neck, M.blue, 0, H, -0.06, Math.PI / 2);
  add(G.cap, M.orange, 0, H, -0.18, Math.PI / 2);
  add(G.capRim, M.orange, 0, H, -0.25);
  add(G.fin, M.orange, 0, H + 0.3, 0.42, 0.12);
  // muzzle petals around the orb, splayed outwards
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    const p = new THREE.Group();
    p.position.set(0, H, 0.9);
    p.rotation.z = a - Math.PI / 2;
    const m = new THREE.Mesh(G.petal, M.orange);
    m.scale.set(0.2, 0.1, 0.3);   // chunky rounded lobe: wide, thin, long
    m.position.set(0, 0.33, 0.02);
    m.rotation.x = -0.32;         // front end flares outward
    m.castShadow = true;
    p.add(m);
    gun.add(p);
  }
  const orbMat = new PhysMat({ color: '#8a18f0', emissive: '#b01cff', emissiveIntensity: 0.75, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04 });
  const orb = add(G.orb, orbMat, 0, H, 0.98);
  orb.castShadow = false;
  // grip, butt, button, trigger
  add(G.grip, M.blue, 0, 0.0, -0.08, -0.35);
  add(G.butt, M.orange, 0, -0.24, -0.17, -0.35);
  add(G.button, M.orange, 0, 0.02, -0.12, 0, 0, Math.PI / 2);
  add(G.trigger, M.orange, 0, 0.12, 0.14, 0.4);
  // antenna on the back
  add(G.stalk, M.orange, 0, H + 0.33, -0.12, -0.15);
  add(G.ball, M.yellow, 0, H + 0.48, -0.14);
  // glowing side slits and the pale decal, both sides
  for (const sx of [1, -1]) {
    add(G.slit, M.slit, sx * 0.27, H - 0.1, 0.4, 0.5, 0, 0);
    add(G.slit, M.slit, sx * 0.29, H - 0.1, 0.55, 0.5, 0, 0);
    add(G.decal, M.decal, sx * 0.265, H + 0.07, 0.36, 0, 0, 0, [0.25, 0.75, 1.1]);
  }
  gun.userData.orb = orbMat;
  return gun;
}

// The ~25 pieces never move relative to each other: bake them once into one mesh per material
// (5 draw calls + the orb, instead of ~25 per gun).
let merged = null;
function mergedParts() {
  if (merged) return merged;
  const g = buildParts(); g.updateMatrixWorld(true);
  const byMat = new Map();
  g.traverse((o) => {
    if (!o.isMesh || o.material === g.userData.orb) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(o.matrixWorld);
    (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(geo);
  });
  merged = [...byMat].map(([mat, geos]) => ({ mat, geo: mergeGeometries(geos, false) }));
  return merged;
}

export function makeRayGun() {
  if (!shared) build();
  const gun = new THREE.Group();
  for (const { mat, geo } of mergedParts()) {
    const m = new THREE.Mesh(geo, mat); m.castShadow = mat !== shared.M.slit; gun.add(m);
  }
  const orbMat = new PhysMat({ color: '#8a18f0', emissive: '#b01cff', emissiveIntensity: 0.75, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04 });
  const orb = new THREE.Mesh(shared.G.orb, orbMat); orb.position.set(0, 0.36, 0.98); gun.add(orb);
  gun.userData.orb = orbMat;
  return gun;
}
