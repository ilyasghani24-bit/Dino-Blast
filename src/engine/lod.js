import * as THREE from 'three';

// 5.5, phones: lighter versions of the heaviest character meshes (GORGO, the mini GORGOs, e1, e3).
// The triangle lists were simplified offline (blobs/lod.js); here each mesh keeps only the vertices those
// triangles use, with every attribute (UVs, normals, skin weights) exactly as authored, so textures,
// animation and outlines all work unchanged. Typically a quarter to a third of the triangles.
let DATA = null;
const cache = new Map();

export async function loadLOD() {
  try { DATA = (await import('../blobs/lod.js')).default; } catch (e) { console.warn('phone LODs not loaded', e); DATA = {}; }
}

const keyOf = (geo) => {
  const i = geo.index.array;
  return `${geo.attributes.position.count}:${geo.index.count}:${i[0]},${i[1]},${i[2]}`;
};

function decode(s) {
  const bin = atob(s.slice(4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return s.startsWith('u16') ? new Uint16Array(bytes.buffer) : new Uint32Array(bytes.buffer);
}

function gather(attr, keep) {
  const n = attr.itemSize, Arr = (attr.isInterleavedBufferAttribute ? attr.data.array : attr.array).constructor;
  const out = new Arr(keep.length * n);
  for (let k = 0; k < keep.length; k++) for (let c = 0; c < n; c++) out[k * n + c] = attr.getComponent(keep[k], c);
  const a = new THREE.BufferAttribute(out, n, attr.normalized);
  a.name = attr.name;
  return a;
}

/** The lighter copy of a geometry (or null when there is none). tag: '' or 'mini'. */
export function lighter(geo, tag = '') {
  const src = geo.userData.lodSrc || geo;
  if (!DATA || !src.index) return null;
  const key = keyOf(src) + (tag ? ':' + tag : '');
  if (cache.has(key)) return cache.get(key);
  const s = DATA[key];
  if (!s) { cache.set(key, null); return null; }
  const idx = decode(s);
  const remap = new Int32Array(src.attributes.position.count).fill(-1), keep = [];
  for (let i = 0; i < idx.length; i++) if (remap[idx[i]] < 0) { remap[idx[i]] = keep.length; keep.push(idx[i]); }
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) g.setAttribute(name, gather(attr, keep));
  for (const [name, list] of Object.entries(src.morphAttributes)) g.morphAttributes[name] = list.map((a) => gather(a, keep));
  g.morphTargetsRelative = src.morphTargetsRelative;
  const ni = keep.length < 65536 ? new Uint16Array(idx.length) : new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) ni[i] = remap[idx[i]];
  g.setIndex(new THREE.BufferAttribute(ni, 1));
  g.name = src.name;
  g.userData = { ...src.userData, lodSrc: src, lod: tag || 'phone' };
  g.computeBoundingBox(); g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

/** Swap every mesh under root that has a lighter copy. Returns the number of meshes swapped. */
export function lightenModel(root, tag = '') {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = lighter(o.geometry, tag);
    if (g && g !== o.geometry) { o.geometry = g; n++; }
  });
  return n;
}
