import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise3 } from './noise.js';
import { LOW } from '../quality.js';

// Higher-detail rock: every stone piece in the model library (ground blocks, pillars,
// walls, border walls, boulders) is subdivided and given chiselled surface relief, then
// shaded with smooth normals inside each face and sharp creases between faces.
// Displacement depends only on position, so neighbouring triangles stay welded.

const ROCK = /^Stone_/;
const TURF = /^Grass/; // grass caps: smoothed and gently rounded, not chiselled

export function refineRocks(lib, { levels = LOW ? 1 : 2 } = {}) {
  const done = new Map();
  for (const root of Object.values(lib)) {
    root.traverse((o) => {
      const name = o.material?.name || '';
      const turf = TURF.test(name);
      if (!o.isMesh || !(ROCK.test(name) || turf)) return;
      if (!done.has(o.geometry)) {
        const lv = turf ? 1 : levels, relief = turf ? 0.25 : 1;
        const fine = refine(o.geometry, lv, relief);
        // a lighter copy for the shadow map (drawn a second time every frame): one subdivision level less.
        // The chiselling depends only on position, so it lies on nearly the same surface and casts the same
        // shadows (the plain original sat a little inside the chiselled stone and lightened its self-shadowing).
        // See mergeStatic(), which casts the shadow from this copy instead.
        // PCs only (2 subdivisions): phones (1) keep casting from the stone they draw, as before
        // 5.5: phones (1 subdivision) also get the plain copy: it casts the shadows, and the far scenery draws it
        if (lv > 1 || LOW) fine.userData.shadowGeo = refine(o.geometry, lv - 1, relief);
        done.set(o.geometry, fine);
      }
      o.geometry = done.get(o.geometry);
    });
  }
}

function subdivide(pos) {
  const out = new Float32Array(pos.length * 4);
  let k = 0;
  const put = (x, y, z) => { out[k++] = x; out[k++] = y; out[k++] = z; };
  for (let i = 0; i < pos.length; i += 9) {
    const a = [pos[i], pos[i + 1], pos[i + 2]], b = [pos[i + 3], pos[i + 4], pos[i + 5]], c = [pos[i + 6], pos[i + 7], pos[i + 8]];
    const ab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const bc = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2];
    const ca = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2, (c[2] + a[2]) / 2];
    for (const t of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) for (const v of t) put(v[0], v[1], v[2]);
  }
  return out;
}

function refine(src, levels, relief = 1) {
  const g0 = src.index ? src.toNonIndexed() : src.clone();
  let pos = g0.attributes.position.array;
  for (let l = 0; l < levels; l++) pos = subdivide(pos);
  // chisel relief: a broad lumpiness plus finer pitting, pushed in all three axes
  const n = (x, y, z) => noise3(x, y, z) - 0.5;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const f1 = 2.6, f2 = 7.0, k1 = 0.16 * relief, k2 = 0.05 * relief;
    pos[i] += n(x * f1, y * f1, z * f1) * k1 + n(x * f2 + 7, y * f2, z * f2) * k2;
    pos[i + 1] += n(x * f1 + 31, y * f1, z * f1) * k1 + n(x * f2, y * f2 + 7, z * f2) * k2;
    pos[i + 2] += n(x * f1, y * f1 + 53, z * f1) * k1 + n(x * f2, y * f2, z * f2 + 7) * k2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const out = toCreasedNormals(g, Math.PI / 4.5);
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}
