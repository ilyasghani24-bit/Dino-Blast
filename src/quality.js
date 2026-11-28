import * as THREE from 'three';
import { isTouchDevice } from './engine/touch.js';

// Render quality tier, fixed at startup. Phones and tablets get LOW: lighter
// scenery meshes, cheaper shaders (no per-pixel noise, no triplanar normal
// maps, no sheen), smaller shadows. Override with ?q=low or ?q=high.
const q = new URLSearchParams(location.search).get('q');
export const LOW = q === 'low' || (q !== 'high' && isTouchDevice());

/** Pick a value by tier: lo(high, low). */
export const lo = (high, low) => (LOW ? low : high);

// 5.5: phones draw every "physical" material as a plain standard one. Physical materials add a second
// specular layer (clearcoat), cloth sheen, thin-film colour and IOR maths to every pixel; on a phone screen
// that is a lot of heat for a shine you can barely see. PhysMat takes the same settings as
// THREE.MeshPhysicalMaterial (so the code that builds materials doesn't change) and quietly ignores the
// physical-only ones on phones.
const PHYS_ONLY = {
  clearcoat: 0, clearcoatRoughness: 0, clearcoatMap: null, clearcoatRoughnessMap: null, clearcoatNormalMap: null,
  sheen: 0, sheenRoughness: 1, sheenColorMap: null, sheenRoughnessMap: null, ior: 1.5, reflectivity: 0.5,
  specularIntensity: 1, specularIntensityMap: null, specularColorMap: null, iridescence: 0, iridescenceIOR: 1.3,
  iridescenceMap: null, iridescenceThicknessRange: [100, 400], iridescenceThicknessMap: null, transmission: 0,
  transmissionMap: null, thickness: 0, thicknessMap: null, attenuationDistance: Infinity, dispersion: 0,
  anisotropy: 0, anisotropyRotation: 0, anisotropyMap: null,
};
class PhoneMaterial extends THREE.MeshStandardMaterial {
  constructor(params) {
    super();
    for (const [k, v] of Object.entries(PHYS_ONLY)) this[k] = Array.isArray(v) ? v.slice() : v;
    this.sheenColor = new THREE.Color(0, 0, 0);
    this.specularColor = new THREE.Color(1, 1, 1);
    this.attenuationColor = new THREE.Color(1, 1, 1);
    this.clearcoatNormalScale = new THREE.Vector2(1, 1);
    if (params) this.setValues(params);
  }
}
PhoneMaterial.prototype.isPhoneMaterial = true;
export const PhysMat = LOW ? PhoneMaterial : THREE.MeshPhysicalMaterial;

/** On phones: a standard copy of a physical material (same maps, colours and shader patches). */
export function phoneSafe(m) {
  if (!LOW || !m || !m.isMeshPhysicalMaterial) return m;
  const p = new PhoneMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(p, m);
  p.defines = { STANDARD: '' };
  p.name = m.name;
  p.userData = { ...m.userData };
  p.onBeforeCompile = m.onBeforeCompile;
  if (m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) p.customProgramCacheKey = m.customProgramCacheKey;
  return p;
}
