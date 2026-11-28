import * as THREE from 'three';

// GORGO's cartoon face, so it matches the rest of the cast (big glossy cartoon eyes, chunky friendly
// teeth) instead of the model's small-pupil eyes and rows of sharp, realistic spikes.
//  - eyes: the eyeball is redrawn in its own copy of the texture: clean white, a big amber iris, a big
//    black pupil and two white highlights. It still blinks, looks around and glows like before.
//  - teeth: the spiky rows are hidden; chunky rounded "gumdrop" teeth sit in their place, every other
//    spot, attached to the same jaw bones so they move with every animation.

// where the front of the eyeball (with the pupil) is painted in the model's 1024 px skin texture
const EYE = { x: 556.6, y: 68.8, r: 47, size: 1024 };

/** Give GORGO's eye mesh big cartoon eyes. Returns the new material (the caller keeps animating it). */
export function cartoonEyes(eyeMesh) {
  const old = eyeMesh.material;
  const img = old.map && old.map.image;
  if (!img || !img.width) return old;
  const S = img.width, k = S / EYE.size, cx = EYE.x * k, cy = EYE.y * k, R = EYE.r * k;
  const paint = (emissive) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    if (emissive) { g.fillStyle = '#000'; g.fillRect(0, 0, S, S); } else g.drawImage(img, 0, 0, S, S);
    // the eyeball: clean white, a little shaded toward the rim (no bloodshot veins)
    let gr = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.12);
    gr.addColorStop(0, emissive ? '#000' : '#ffffff'); gr.addColorStop(0.75, emissive ? '#000' : '#f4f1ea'); gr.addColorStop(1, emissive ? '#000' : '#d9d2c4');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 1.12, 0, Math.PI * 2); g.fill();
    // the iris: a big amber disc, brighter in the middle, a dark rim
    gr = g.createRadialGradient(cx, cy, R * 0.25, cx, cy, R * 0.7);
    gr.addColorStop(0, emissive ? '#fff' : '#ffe680'); gr.addColorStop(0.7, emissive ? '#e0e0e0' : '#ffb21e'); gr.addColorStop(1, emissive ? '#606060' : '#c45a00');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 0.7, 0, Math.PI * 2); g.fill();
    if (!emissive) { g.lineWidth = R * 0.07; g.strokeStyle = '#7a3500'; g.beginPath(); g.arc(cx, cy, R * 0.69, 0, Math.PI * 2); g.stroke(); }
    // the pupil: big and round
    g.fillStyle = '#000'; g.beginPath(); g.arc(cx, cy, R * 0.42, 0, Math.PI * 2); g.fill();
    if (!emissive) {
      // two highlights, like the dino and the aliens have
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(cx - R * 0.2, cy - R * 0.22, R * 0.17, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(cx + R * 0.2, cy + R * 0.2, R * 0.075, 0, Math.PI * 2); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.flipY = old.map.flipY; t.wrapS = old.map.wrapS; t.wrapT = old.map.wrapT;
    t.colorSpace = emissive ? THREE.NoColorSpace : old.map.colorSpace;
    t.anisotropy = old.map.anisotropy;
    return t;
  };
  const m = old.clone();
  m.map = paint(false);
  m.emissiveMap = paint(true); // only the iris glows
  m.color = new THREE.Color('#ffffff');
  m.roughness = 0.12; if ('clearcoat' in m) { m.clearcoat = 1; m.clearcoatRoughness = 0.05; }
  m.needsUpdate = true;
  eyeMesh.material = m;
  return m;
}

/** A blunt, rounded tooth: radius 1 at the base, 1 tall, pointing along +Y. */
let toothGeo = null;
function gumdrop() {
  if (toothGeo) return toothGeo;
  // a soft rounded dome (no straight sides), so a row reads as friendly fangs, not square human teeth
  const pts = [[0.001, -0.25], [1, -0.25], [1, 0.05], [0.96, 0.3], [0.86, 0.52], [0.69, 0.72], [0.46, 0.88], [0.22, 0.97], [0.001, 1]];
  return (toothGeo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 16));
}

/** Swap a row of sharp teeth for chunky rounded ones, attached to the row's jaw bone. */
export function cartoonTeeth(teethMesh, material) {
  const geo = teethMesh.geometry, pos = geo.attributes.position, idx = geo.index, skin = geo.attributes.skinIndex;
  const sk = teethMesh.skeleton;
  if (!pos || !idx || !skin || !sk) return;
  const jn = skin.getX(0), bone = sk.bones[jn];
  if (!bone) return;
  // mesh (bind) space -> the jaw bone's own space
  const toBone = new THREE.Matrix4().copy(sk.boneInverses[jn]).multiply(teethMesh.bindMatrix);
  // each tooth is its own piece of the mesh: find them (welding vertices that share a position)
  const n = pos.count, par = new Int32Array(n).map((_, i) => i);
  const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < idx.count; t += 3) { const a = f(idx.getX(t)); par[f(idx.getX(t + 1))] = a; par[f(idx.getX(t + 2))] = a; }
  const groups = new Map();
  for (let v = 0; v < n; v++) { const r = f(v); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(v); }
  const v3 = new THREE.Vector3();
  const teeth = [...groups.values()].map((vs) => {
    const c = new THREE.Vector3();
    for (const v of vs) c.add(v3.fromBufferAttribute(pos, v));
    c.divideScalar(vs.length);
    let tip = c, far = -1;
    for (const v of vs) { const d = v3.fromBufferAttribute(pos, v).distanceTo(c); if (d > far) { far = d; tip = v3.clone(); } }
    return { c: c.applyMatrix4(toBone), tip: tip.applyMatrix4(toBone) };
  });
  // along the jaw from one end of the row to the other (the two teeth furthest apart), then every
  // third tooth: a few well-spaced teeth with gaps between them
  let ea = teeth[0], eb = teeth[0], best = -1;
  for (const p of teeth) for (const q of teeth) { const d = p.c.distanceTo(q.c); if (d > best) { best = d; ea = p; eb = q; } }
  const axis = eb.c.clone().sub(ea.c);
  teeth.sort((a, b) => a.c.dot(axis) - b.c.dot(axis));
  const up = new THREE.Vector3(0, 1, 0);
  teeth.forEach((t, i) => {
    if (teeth.length > 4 && i % 3 !== 1) return;
    const dir = t.tip.clone().sub(t.c), L = dir.length();
    if (L < 1e-5) return;
    dir.normalize();
    const m = new THREE.Mesh(gumdrop(), material);
    m.position.copy(t.c).addScaledVector(dir, -L * 0.55); // the root sits in the gum
    m.quaternion.setFromUnitVectors(up, dir);
    m.scale.set(L * 0.7, L * 1.25, L * 0.7);
    m.castShadow = false;
    m.name = 'CartoonTooth';
    bone.add(m);
  });
  teethMesh.visible = false;
}
