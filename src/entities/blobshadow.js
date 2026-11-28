import * as THREE from 'three';

// 5.5, phones: enemies don't cast real shadows (each one meant drawing its whole skinned body a second time,
// into the sun's shadow map, every frame). They get a soft round shadow on the ledge below them instead:
// one small flat quad, which fades and shrinks as they rise above the ledge.

let geo = null, tex = null;
function shared() {
  if (geo) return;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.42)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
}

/** A blob shadow to add to a character's root group (the root may only move, not turn or scale). */
export function makeBlob(width = 1) {
  shared();
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = false; m.receiveShadow = false;
  m.renderOrder = 2;
  m.userData.w = width;
  m.userData.blob = true;
  return m;
}

/**
 * Put the blob on the highest ledge at or below the character (x, y are its feet, in world units).
 * show: false hides it (not on screen yet, dying, inside a rolling egg...).
 */
export function placeBlob(blob, level, x, y, show = true) {
  let top = -Infinity;
  if (show && level) {
    for (const s of level.segments) {
      if (x < s.x0 - 0.15 || x > s.x1 + 0.15 || s.y > y + 0.08) continue;
      if (s.y > top) top = s.y;
    }
  }
  if (top === -Infinity) { blob.visible = false; return; }
  const h = Math.max(0, y - top), k = Math.max(0, 1 - h / 4.5);
  blob.visible = k > 0.02;
  if (!blob.visible) return;
  const w = blob.userData.w * (0.55 + 0.45 * k);
  blob.position.set(0, top - y + 0.05, 0.15);
  blob.scale.set(w, 1, w * 0.7);
  blob.material.opacity = 0.35 + 0.65 * k;
}
