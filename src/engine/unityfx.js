import * as THREE from 'three';

// ---------------------------------------------------------------------------
// A small player for the owner's Unity particle effects (Hyper Casual FX Vol.1).
//
// tools/hcfx export reads each Unity prefab (its particle systems, curves, gradients,
// emission, shape, texture-sheet animation, custom data and renderer) into
// assets/fx/hcfx.json, packs the pack's textures into one atlas and the five little
// meshes into meshes.json. This file plays them back the way Unity does:
//  - the same per-particle simulation (start values, lifetime curves, gravity, drag and
//    speed limit, force, velocity over lifetime, rotation, flipbook frames)
//  - the pack's own shader: red = shading, green = dissolve pattern, blue = second-colour
//    mask, alpha = shape; Custom1 = (dissolve, edge softness, brightness, -),
//    Custom2 = second colour
//  - billboards, stretched billboards, floor-aligned quads and 3D mesh particles
// Unity is left-handed (+Z away from the camera); everything is mirrored on Z here.
// ---------------------------------------------------------------------------

const VERT = /* glsl */`
attribute vec3 iPos;
attribute vec3 iAX;
attribute vec3 iAY;
attribute vec3 iAZ;
attribute vec4 iColor;
attribute vec4 iRect;
attribute vec4 iC1;
attribute vec4 iC2;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vC1;
varying vec4 vC2;
void main() {
  vec3 w = iPos + iAX * position.x + iAY * position.y + iAZ * position.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  vUv = iRect.xy + uv * iRect.zw;
  vColor = iColor; vC1 = iC1; vC2 = iC2;
}`;

const FRAG = /* glsl */`
uniform sampler2D uMap;
uniform float uAdd;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vC1;
varying vec4 vC2;
void main() {
  vec4 t = texture2D(uMap, vUv);
  // HCFX_Particle2ndColor: shading x vertex colour, blended toward the second colour by the
  // blue mask, times a brightness; the green channel dissolves the shape away
  vec3 col = mix(vColor.rgb * t.r, vC2.rgb, clamp(vC2.a * t.b, 0.0, 1.0)) * vC1.z;
  float e = clamp(vC1.y, 0.0, 0.5);
  float d = (1.0 - t.g) + mix(e - 1.0, 1.0 - e, vC1.x);
  float a = clamp(t.a - smoothstep(e, 1.0 - e, d), 0.0, 1.0) * vColor.a;
  if (a < 0.004) discard;
  gl_FragColor = uAdd > 0.5 ? vec4(col * a, 1.0) : vec4(col, a);
  #include <colorspace_fragment>
}`;

// ---- curves -------------------------------------------------------------------
function curveAt(k, t) {
  const n = k.length;
  if (n === 0) return 0;
  if (t <= k[0][0]) return k[0][1];
  if (t >= k[n - 1][0]) return k[n - 1][1];
  let i = 0;
  while (i < n - 2 && t > k[i + 1][0]) i++;
  const [t0, v0, , o0] = k[i], [t1, v1, i1] = k[i + 1];
  const dt = t1 - t0;
  if (dt <= 0) return v1;
  if (Math.abs(o0) >= 1e5 || Math.abs(i1) >= 1e5) return v0; // stepped
  const s = (t - t0) / dt, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * o0 * dt + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * i1 * dt;
}
/** MinMaxCurve: {c} constant, {a,b} random between, {k,m} curve, {k1,k2,m} random between curves */
function mmc(c, t, r) {
  if (!c) return 0;
  if (c.c !== undefined) return c.c;
  if (c.a !== undefined) return c.a + (c.b - c.a) * r;
  if (c.k) return c.m * curveAt(c.k, t);
  const a = curveAt(c.k1, t), b = curveAt(c.k2, t);
  return c.m * (a + (b - a) * r);
}
const lin = (v) => (v <= 1 ? (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)) : v);
function gradAt(g, t, out) {
  const c = g.c, a = g.a;
  let i = 0;
  if (t <= c[0][0]) { out[0] = c[0][1]; out[1] = c[0][2]; out[2] = c[0][3]; }
  else if (t >= c[c.length - 1][0]) { const l = c[c.length - 1]; out[0] = l[1]; out[1] = l[2]; out[2] = l[3]; }
  else {
    while (i < c.length - 2 && t > c[i + 1][0]) i++;
    const p = c[i], q = c[i + 1], s = g.mode === 1 ? 0 : (t - p[0]) / Math.max(1e-6, q[0] - p[0]);
    out[0] = p[1] + (q[1] - p[1]) * s; out[1] = p[2] + (q[2] - p[2]) * s; out[2] = p[3] + (q[3] - p[3]) * s;
  }
  i = 0;
  if (t <= a[0][0]) out[3] = a[0][1];
  else if (t >= a[a.length - 1][0]) out[3] = a[a.length - 1][1];
  else {
    while (i < a.length - 2 && t > a[i + 1][0]) i++;
    const p = a[i], q = a[i + 1], s = g.mode === 1 ? 0 : (t - p[0]) / Math.max(1e-6, q[0] - p[0]);
    out[3] = p[1] + (q[1] - p[1]) * s;
  }
  return out;
}
const _g1 = [0, 0, 0, 0], _g2 = [0, 0, 0, 0];
/** MinMaxGradient -> out (raw values, as stored) */
function mmg(m, t, r, out) {
  if (!m) { out[0] = out[1] = out[2] = out[3] = 1; return out; }
  if (m.col) { out[0] = m.col[0]; out[1] = m.col[1]; out[2] = m.col[2]; out[3] = m.col[3]; return out; }
  if (m.c1) { for (let i = 0; i < 4; i++) out[i] = m.c1[i] + (m.c2[i] - m.c1[i]) * r; return out; }
  if (m.g1) { gradAt(m.g1, t, _g1); gradAt(m.g2, t, _g2); for (let i = 0; i < 4; i++) out[i] = _g1[i] + (_g2[i] - _g1[i]) * r; return out; }
  return gradAt(m.g, m.rnd ? r : t, out);
}

// ---- small vector helpers (Unity space, simulation runs in it) -------------------
const D2R = Math.PI / 180;
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _v = new THREE.Vector3();
/** Unity euler (degrees, applied Z then X then Y) -> quaternion, still in Unity space */
function unityEuler(x, y, z, out = new THREE.Quaternion()) { return out.setFromEuler(_e.set(x, y, z, 'YXZ')); }
function randUnit(o) {
  const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  o[0] = Math.cos(a) * r; o[1] = Math.sin(a) * r; o[2] = z; return o;
}

// ---------------------------------------------------------------------------------
// Renderers: one instanced draw per (prefab, system); quads or a mesh
// ---------------------------------------------------------------------------------
const FLOATS = 3 + 9 + 4 + 4 + 4 + 4;

class Batch {
  constructor(scene, geo, mat, cap, order) {
    this.cap = cap; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index; g.setAttribute('position', geo.attributes.position); g.setAttribute('uv', geo.attributes.uv);
    this.buf = new Float32Array(cap * FLOATS);
    const ib = new THREE.InstancedInterleavedBuffer(this.buf, FLOATS).setUsage(THREE.DynamicDrawUsage);
    this.ib = ib;
    let o = 0;
    for (const [name, k] of [['iPos', 3], ['iAX', 3], ['iAY', 3], ['iAZ', 3], ['iColor', 4], ['iRect', 4], ['iC1', 4], ['iC2', 4]]) {
      g.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, k, o)); o += k;
    }
    g.instanceCount = 0;
    this.geo = g;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  push() { return this.n < this.cap ? (this.n++) * FLOATS : -1; }
  end() {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) { this.ib.clearUpdateRanges(); this.ib.addUpdateRange(0, this.n * FLOATS); this.ib.needsUpdate = true; }
  }
}

// ---------------------------------------------------------------------------------
export class UnityFX {
  /**
   * @param scene three scene
   * @param opts.lowEnd fewer particles and the half-size atlas
   */
  constructor(scene, { lowEnd = false, base = 'assets/fx/' } = {}) {
    this.scene = scene; this.low = lowEnd; this.base = base;
    this.defs = null; this.ready = false;
    this.batches = new Map(); this.live = []; this.loose = [];
    this.order = 40;
  }

  async load() {
    const [defs, meshes, atlas] = await Promise.all([
      fetch(this.base + 'hcfx.json').then((r) => r.json()),
      fetch(this.base + 'hcfx_meshes.json').then((r) => r.json()),
      fetch(this.base + 'hcfx_atlas.json').then((r) => r.json()),
    ]);
    const tex = await new THREE.TextureLoader().loadAsync(this.base + (this.low ? 'hcfx_atlas_512.webp' : 'hcfx_atlas.webp'));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    this.tex = tex;
    this.atlas = atlas;
    this.defs = defs;
    const mk = (add) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uMap: { value: tex }, uAdd: { value: add ? 1 : 0 } },
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: add ? THREE.CustomBlending : THREE.NormalBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, // additive (premultiplied in the shader)
    });
    this.mats = [mk(false), mk(true)];
    // quad: corners at +-0.5, uv 0..1
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    quad.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.geos = { quad };
    for (const [name, m] of Object.entries(meshes)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.p), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uv), 2));
      g.setIndex(m.i);
      this.geos[name] = g;
    }
    this.ready = true;
  }

  has(name) { return !!(this.defs && this.defs[name]); }

  _batch(name, i, sys) {
    const key = name + '#' + i;
    let b = this.batches.get(key);
    if (!b) {
      const geo = (sys.render.mode === 4 && this.geos[sys.render.mesh]) || this.geos.quad;
      const cap = Math.min(600, Math.max(8, sys.max | 0) * 4);
      // draw order inside an effect follows Unity's sorting fudge (lower = drawn later / on top)
      b = new Batch(this.scene, geo, this.mats[sys.render.add ? 1 : 0], cap, this.order + i * 0.01 - (sys.render.fudge || 0) * 0.001);
      this.batches.set(key, b);
    }
    return b;
  }

  /**
   * Play an effect at (x, y).
   * opts.scale world units per Unity unit, opts.z depth, opts.rot 2D turn (radians),
   * opts.flip mirror left-right, opts.tint multiplies colours, opts.speed time scale,
   * opts.follow () => ({x, y}) to keep it attached to something
   */
  play(name, x, y, { scale = 0.2, z = 0.6, rot = 0, flip = false, tint = null, speed = 1, follow = null, loop = null, recolor = null } = {}) {
    if (!this.ready || !this.defs[name]) return null;
    const def = this.defs[name];
    const inst = { name, def, x, y, z, scale, rot, flip, tint, speed, follow, t: 0, sys: [], dead: false, loop, recolor };
    def.systems.forEach((s, i) => {
      const q = new THREE.Quaternion(s.rot[0], s.rot[1], s.rot[2], s.rot[3]);
      const sh = s.shape;
      const shq = sh ? unityEuler(sh.rot[0] * D2R, sh.rot[1] * D2R, sh.rot[2] * D2R) : null;
      inst.sys.push({
        s, i, q, shq, t: -mmc(s.delay, 0, Math.random()), acc: 0, bursts: s.bursts.map(() => 0), parts: [],
        batch: this._batch(name, i, s), loopT: 0,
      });
    });
    this.live.push(inst);
    return inst;
  }

  stop(inst) { if (inst) inst.stopEmit = true; }

  clear() { this.live.length = 0; this.loose.length = 0; for (const b of this.batches.values()) { b.n = 0; b.end(); } }

  // ---- loose sprites: single particles drawn with the pack's textures --------------------
  // Used by the game's small, constant effects (dust, smoke, stars, sparks, twinkles) so they
  // share the pack's look. o: x, y, z, vx, vy, vz, life, size, sizeEnd, color '#hex' or [r,g,b],
  // a, alphaEnd, gravity, drag, rot, spin, tex (name without Tex_fx_HCFX_ and _01), tx, ty, frame
  // (or anim: play the frames over its life), add (additive), bright, dissolve (eat away instead
  // of fading), stretch (length along its velocity), second '#hex' + mask weight
  sprite(o) {
    if (!this.ready || this.loose.length >= (this.low ? 900 : 1800)) return false;
    const c = o.color instanceof Array ? o.color : hex(o.color || '#ffffff');
    const s2 = o.second ? [...hex(o.second), o.secondW ?? 1] : null;
    this.loose.push({
      x: o.x, y: o.y, z: o.z ?? 0.6, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, age: 0, life: o.life || 0.5,
      s0: o.size || 0.5, s1: o.sizeEnd ?? (o.size || 0.5), c: [c[0], c[1], c[2]], a0: o.a ?? 1, a1: o.alphaEnd ?? 0,
      grav: o.gravity || 0, drag: o.drag || 0, rot: o.rot ?? Math.random() * 6.28, spin: o.spin || 0,
      tex: 'Tex_fx_HCFX_' + o.tex,
      tx: o.tx || 1, ty: o.ty || 1, frame: o.frame || 0, anim: !!o.anim, add: !!o.add, bright: o.bright ?? 1,
      dissolve: !!o.dissolve, stretch: o.stretch || 0, s2, fu: Math.random() < 0.5,
    });
    return true;
  }

  _looseBatch(add) {
    const key = add ? '#loose+' : '#loose';
    let b = this.batches.get(key);
    if (!b) { b = new Batch(this.scene, this.geos.quad, this.mats[add ? 1 : 0], this.low ? 900 : 1800, add ? 39 : 38); this.batches.set(key, b); }
    return b;
  }

  _looseUpdate(dt, camR, camU, camF) {
    const L = this.loose;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.age += dt;
      if (p.age >= p.life) { L[i] = L[L.length - 1]; L.pop(); continue; }
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.grav * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      const t = p.age / p.life, b = this._looseBatch(p.add), o = b.push();
      if (o < 0) continue;
      const buf = b.buf, size = p.s0 + (p.s1 - p.s0) * t;
      const a = p.dissolve ? p.a0 : p.a0 + (p.a1 - p.a0) * t * t;
      buf[o] = p.x; buf[o + 1] = p.y; buf[o + 2] = p.z;
      if (p.stretch) {
        // a streak along its on-screen velocity
        let vx = p.vx, vy = p.vy; const sp = Math.hypot(vx, vy) || 1; vx /= sp; vy /= sp;
        const len = size * (1 + sp * p.stretch);
        buf[o + 3] = vx * len; buf[o + 4] = vy * len; buf[o + 5] = 0;
        buf[o + 6] = -vy * size; buf[o + 7] = vx * size; buf[o + 8] = 0;
      } else {
        const cs = Math.cos(p.rot), sn = Math.sin(p.rot);
        buf[o + 3] = (camR.x * cs + camU.x * sn) * size; buf[o + 4] = (camR.y * cs + camU.y * sn) * size; buf[o + 5] = (camR.z * cs + camU.z * sn) * size;
        buf[o + 6] = (-camR.x * sn + camU.x * cs) * size; buf[o + 7] = (-camR.y * sn + camU.y * cs) * size; buf[o + 8] = (-camR.z * sn + camU.z * cs) * size;
      }
      buf[o + 9] = 0; buf[o + 10] = 0; buf[o + 11] = 0;
      buf[o + 12] = lin(p.c[0]); buf[o + 13] = lin(p.c[1]); buf[o + 14] = lin(p.c[2]); buf[o + 15] = Math.max(0, a);
      const rect = this.atlas.rects[p.tex] || this.atlas.rects.Tex_fx_HCFX_Circle_01;
      let du = rect[2] / p.tx, dv = rect[3] / p.ty;
      const n = p.tx * p.ty, f = p.anim ? Math.min(n - 1, Math.floor(t * n)) : p.frame % n;
      let u0 = rect[0] + (f % p.tx) * du, v0 = 1 - rect[1] - rect[3] + (p.ty - 1 - Math.floor(f / p.tx)) * dv;
      if (p.fu && !p.stretch) { u0 += du; du = -du; }
      buf[o + 16] = u0; buf[o + 17] = v0; buf[o + 18] = du; buf[o + 19] = dv;
      // custom data: dissolve, edge softness, brightness
      buf[o + 20] = p.dissolve ? t * t : 0; buf[o + 21] = p.dissolve ? 0.35 : 0; buf[o + 22] = p.bright; buf[o + 23] = 0;
      if (p.s2) { buf[o + 24] = p.s2[0]; buf[o + 25] = p.s2[1]; buf[o + 26] = p.s2[2]; buf[o + 27] = p.s2[3]; }
      else { buf[o + 24] = 0; buf[o + 25] = 0; buf[o + 26] = 0; buf[o + 27] = 0; }
    }
  }

  update(dt, camera) {
    if (!this.ready) return;
    for (const b of this.batches.values()) b.begin();
    const camR = _cr.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const camU = _cu.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const camF = _cf.setFromMatrixColumn(camera.matrixWorld, 2).normalize();
    for (let k = this.live.length - 1; k >= 0; k--) {
      const inst = this.live[k];
      const d = dt * inst.speed;
      inst.t += d;
      if (inst.follow) { const p = inst.follow(); if (p) { inst.x = p.x; inst.y = p.y; } }
      let alive = false;
      for (const S of inst.sys) {
        if (this._sim(inst, S, d)) alive = true;
        this._draw(inst, S, camR, camU, camF);
      }
      if (!alive) this.live.splice(k, 1);
    }
    this._looseUpdate(dt, camR, camU, camF);
    for (const b of this.batches.values()) b.end();
  }

  // ---- simulation (Unity space, relative to the effect origin, before scaling) -------
  _sim(inst, S, dt) {
    const s = S.s, sim = s.sim || 1, d = dt * sim;
    S.t += d;
    const dur = Math.max(0.01, s.dur);
    const emitting = !inst.stopEmit && S.t >= 0 && (s.loop ? inst.loop === true : S.t <= dur);
    if (emitting) {
      const li = Math.floor(S.t / dur), lt = S.t - li * dur, tn = lt / dur;
      if (li !== S.loopT) { S.loopT = li; S.bursts.fill(0); } // a new loop fires its bursts again
      // rate over time
      const rate = s.rate ? mmc(s.rate, tn, Math.random()) : 0;
      if (rate > 0) {
        S.acc += rate * d * (this.low ? 0.6 : 1);
        while (S.acc >= 1) { S.acc -= 1; this._spawn(inst, S, tn); }
      }
      s.bursts.forEach((b, j) => {
        const cyc = b.cyc || 1;
        while (S.bursts[j] < cyc && lt >= b.t + S.bursts[j] * (b.int || 0.01)) {
          S.bursts[j]++;
          if (Math.random() > (b.p ?? 1)) continue;
          let n = Math.round(mmc(b.n, tn, Math.random()));
          if (this.low && n > 3) n = Math.ceil(n * 0.6);
          for (let q = 0; q < n; q++) this._spawn(inst, S, tn);
        }
      });
    }
    const P = S.parts;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.age += d;
      if (p.age >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
      const t = p.age / p.life;
      // gravity, force, drag / speed limit
      p.v[1] -= 9.81 * p.grav * d;
      if (s.force) { p.v[0] += mmc(s.force.x, t, p.rf) * d; p.v[1] += mmc(s.force.y, t, p.rf) * d; p.v[2] -= -mmc(s.force.z, t, p.rf) * d; }
      if (s.clamp) {
        const c = s.clamp;
        const drag = mmc(c.drag, t, p.rc);
        if (drag > 0) { const k = Math.max(0, 1 - drag * d); p.v[0] *= k; p.v[1] *= k; p.v[2] *= k; }
        const lim = mmc(c.mag, t, p.rc), sp = Math.hypot(p.v[0], p.v[1], p.v[2]);
        if (sp > lim && sp > 1e-5) {
          const ns = lim + (sp - lim) * Math.pow(1 - c.damp, d * 30);
          const k = ns / sp; p.v[0] *= k; p.v[1] *= k; p.v[2] *= k;
        }
      }
      let vx = p.v[0], vy = p.v[1], vz = p.v[2];
      if (s.velOL) {
        const V = s.velOL;
        vx += mmc(V.x, t, p.rv); vy += mmc(V.y, t, p.rv); vz += mmc(V.z, t, p.rv);
        if (V.radial) {
          const r = mmc(V.radial, t, p.rv), l = Math.hypot(p.p[0], p.p[1], p.p[2]) || 1;
          vx += p.p[0] / l * r; vy += p.p[1] / l * r; vz += p.p[2] / l * r;
        }
        if (V.speedModifier && V.speedModifier.c !== 1) { const m = mmc(V.speedModifier, t, p.rv); vx *= m; vy *= m; vz *= m; }
      }
      if (s.noise) {
        const st = mmc(s.noise.str, t, p.rn), f = s.noise.freq || 0.5, T = p.age * 2 + p.seed;
        vx += Math.sin(p.p[1] * f + T * 1.7) * st; vy += Math.sin(p.p[0] * f + T * 1.3) * st;
      }
      p.p[0] += vx * d; p.p[1] += vy * d; p.p[2] += vz * d;
      p.cv[0] = vx; p.cv[1] = vy; p.cv[2] = vz;
      if (s.rotOL) {
        const R = s.rotOL;
        p.r[2] += mmc(R.z, t, p.rr) * p.rdir * d;
        if (R.sep) { p.r[0] += mmc(R.x, t, p.rr) * p.rdir * d; p.r[1] += mmc(R.y, t, p.rr) * p.rdir * d; }
      }
    }
    return P.length > 0 || (!inst.stopEmit && (s.loop ? inst.loop === true : S.t <= dur));
  }

  _spawn(inst, S, tn) {
    const s = S.s;
    if (S.parts.length >= Math.max(1, s.max | 0)) return;
    const R = Math.random;
    const life = Math.max(0.02, mmc(s.life, tn, R()));
    // emission shape (Unity local space, before the shape transform)
    const pos = [0, 0, 0], dir = [0, 0, 1];
    const sh = s.shape;
    if (sh) {
      const rad = sh.radius.v, th = sh.thick, arc = (sh.arc.v || 360) * D2R;
      const a = R() * arc;
      switch (sh.type) {
        case 0: case 1: case 2: case 3: { // sphere / hemisphere
          randUnit(dir);
          if (sh.type >= 2 && dir[2] < 0) dir[2] = -dir[2];
          const rr = rad * (1 - th + th * Math.cbrt(R()));
          pos[0] = dir[0] * rr; pos[1] = dir[1] * rr; pos[2] = dir[2] * rr;
          break;
        }
        case 4: case 7: case 8: case 9: { // cone
          const k = 1 - th + th * Math.sqrt(R());
          const rr = rad * k;
          pos[0] = Math.cos(a) * rr; pos[1] = Math.sin(a) * rr;
          const sa = Math.sin(sh.angle * D2R) * k, ca = Math.cos(sh.angle * D2R);
          dir[0] = Math.cos(a) * sa; dir[1] = Math.sin(a) * sa; dir[2] = ca + (1 - k) * (1 - ca) * 0;
          const l = Math.hypot(dir[0], dir[1], dir[2]); dir[0] /= l; dir[1] /= l; dir[2] /= l;
          if (sh.type >= 8) { const along = R() * sh.len; pos[0] += dir[0] * along; pos[1] += dir[1] * along; pos[2] += dir[2] * along; }
          break;
        }
        case 5: case 15: case 16: // box
          pos[0] = (R() - 0.5) * sh.scale[0]; pos[1] = (R() - 0.5) * sh.scale[1]; pos[2] = (R() - 0.5) * sh.scale[2];
          break;
        case 10: case 11: case 17: { // circle / edge / donut
          const rr = rad * (1 - th + th * Math.sqrt(R()));
          pos[0] = Math.cos(a) * rr; pos[1] = Math.sin(a) * rr;
          dir[0] = Math.cos(a); dir[1] = Math.sin(a); dir[2] = 0;
          break;
        }
        case 12: // single-sided edge
          pos[0] = (R() * 2 - 1) * rad; dir[0] = 0; dir[1] = 1; dir[2] = 0;
          break;
        case 18: // rectangle
          pos[0] = (R() - 0.5); pos[1] = (R() - 0.5);
          break;
        default: randUnit(dir);
      }
      if (sh.rdir > 0) { const u = randUnit([0, 0, 0]); for (let i = 0; i < 3; i++) dir[i] += (u[i] - dir[i]) * sh.rdir; }
      if (sh.sdir > 0) { const l = Math.hypot(pos[0], pos[1], pos[2]) || 1; for (let i = 0; i < 3; i++) dir[i] += (pos[i] / l - dir[i]) * sh.sdir; }
      if (sh.type !== 5) { pos[0] *= sh.scale[0]; pos[1] *= sh.scale[1]; pos[2] *= sh.scale[2]; }
      _v.set(pos[0], pos[1], pos[2]).applyQuaternion(S.shq); pos[0] = _v.x + sh.pos[0]; pos[1] = _v.y + sh.pos[1]; pos[2] = _v.z + sh.pos[2];
      _v.set(dir[0], dir[1], dir[2]).applyQuaternion(S.shq).normalize(); dir[0] = _v.x; dir[1] = _v.y; dir[2] = _v.z;
    }
    // into the effect's space (the system's own transform inside the prefab)
    const sc = s.scaling === 2 ? [1, 1, 1] : s.scale;
    _v.set(pos[0] * sc[0], pos[1] * sc[1], pos[2] * sc[2]).applyQuaternion(S.q);
    pos[0] = _v.x + s.pos[0]; pos[1] = _v.y + s.pos[1]; pos[2] = _v.z + s.pos[2];
    _v.set(dir[0], dir[1], dir[2]).applyQuaternion(S.q); dir[0] = _v.x; dir[1] = _v.y; dir[2] = _v.z;
    const spd = mmc(s.speed, tn, R());
    const rs = R();
    const size = [mmc(s.size, tn, rs), 0, 0];
    size[1] = s.size3D && s.sizeY ? mmc(s.sizeY, tn, rs) : size[0];
    size[2] = s.size3D && s.sizeZ ? mmc(s.sizeZ, tn, rs) : size[0];
    const sk = s.scaling === 0 ? (s.scale[0] + s.scale[1] + s.scale[2]) / 3 : 1;
    const col = mmg(s.color, tn, R(), [1, 1, 1, 1]);
    // recolour: { dark: [r,g,b], light: [r,g,b] } swaps near-black parts and everything else
    const rdir = R() < (s.flipRot || 0) ? -1 : 1;
    const r = [s.rot3D ? mmc(s.rot0X, tn, R()) : 0, s.rot3D ? mmc(s.rot0Y, tn, R()) : 0, mmc(s.rot0, tn, R()) * rdir];
    let frame0 = 0;
    if (s.uv) frame0 = mmc(s.uv.sf, tn, R());
    S.parts.push({
      age: 0, life, p: pos, v: [dir[0] * spd, dir[1] * spd, dir[2] * spd], cv: [0, 0, 0],
      size: [size[0] * sk, size[1] * sk, size[2] * sk], col, r, rdir, frame0,
      grav: mmc(s.grav, tn, R()), seed: R() * 100,
      rf: R(), rc: R(), rv: R(), rr: R(), rn: R(), rsz: R(), rcol: R(), ruv: R(), rc1: [R(), R(), R(), R()], rc2: R(),
      fu: R() < (s.render.flip[0] || 0), fv: R() < (s.render.flip[1] || 0),
    });
  }

  // ---- drawing: per particle a position and three axes, in three.js world space ------
  _draw(inst, S, camR, camU, camF) {
    const s = S.s, P = S.parts;
    if (!P.length) return;
    const b = S.batch, buf = b.buf, rend = s.render;
    const rect = this.atlas.rects[rend.tex];
    if (!rect) return;
    const W = inst.scale, fx = inst.flip ? -1 : 1, cr = Math.cos(inst.rot), sr = Math.sin(inst.rot);
    // Unity (x, y, z) -> world: mirror z, flip x if asked, 2D turn, scale, move
    const toW = (x, y, z, out, dirOnly) => {
      x *= fx; const X = x * cr - y * sr, Y = x * sr + y * cr;
      out[0] = X * W + (dirOnly ? 0 : inst.x); out[1] = Y * W + (dirOnly ? 0 : inst.y); out[2] = -z * W + (dirOnly ? 0 : inst.z);
      return out;
    };
    const tint = inst.tint;
    for (const p of P) {
      const o = b.push(); if (o < 0) break;
      const t = p.age / p.life;
      // size over lifetime
      let sx = p.size[0], sy = p.size[1], sz = p.size[2];
      if (s.sizeOL) {
        const k = mmc(s.sizeOL.x, t, p.rsz);
        if (s.sizeOL.sep) { sx *= k; sy *= mmc(s.sizeOL.y, t, p.rsz); sz *= mmc(s.sizeOL.z, t, p.rsz); }
        else { sx *= k; sy *= k; sz *= k; }
      }
      // colour
      const c = s.colorOL ? mmg(s.colorOL, t, p.rcol, _c) : null;
      let cr0 = p.col[0], cg = p.col[1], cb = p.col[2], ca = p.col[3];
      if (c) { cr0 *= c[0]; cg *= c[1]; cb *= c[2]; ca *= c[3]; }
      if (tint) { cr0 *= tint[0]; cg *= tint[1]; cb *= tint[2]; }
      // recolour { dark, light, second }: near-black parts (ink, dark smoke) -> dark, the rest ->
      // light, the pack's second colour -> second (checked every frame, so smoke that darkens
      // as it ages is caught too)
      const rc = inst.recolor;
      if (rc) {
        const to = cr0 * 0.3 + cg * 0.59 + cb * 0.11 < 0.3 ? rc.dark : rc.light; // dark greys and browns count as ink too
        if (to) { cr0 = to[0]; cg = to[1]; cb = to[2]; }
      }
      buf[o + 12] = lin(cr0); buf[o + 13] = lin(cg); buf[o + 14] = lin(cb); buf[o + 15] = ca;
      // flipbook frame -> uv rect
      let u0 = rect[0], v0 = 1 - rect[1] - rect[3], du = rect[2], dv = rect[3];
      if (s.uv) {
        const U = s.uv, tx = Math.max(1, U.tx), ty = Math.max(1, U.ty);
        const frames = U.anim === 1 ? tx : tx * ty;
        let f = Math.floor(mmc(U.fot, t, p.ruv) * frames * (U.cyc || 1) + p.frame0);
        f = ((f % frames) + frames) % frames;
        if (U.anim === 1) f += (U.rowMode === 1 ? Math.floor(p.ruv * ty) : U.row) * tx;
        const col = f % tx, row = Math.floor(f / tx);
        du /= tx; dv /= ty; u0 += col * du; v0 += (ty - 1 - row) * dv;
      }
      if (p.fu) { u0 += du; du = -du; }
      if (p.fv) { v0 += dv; dv = -dv; }
      buf[o + 16] = u0; buf[o + 17] = v0; buf[o + 18] = du; buf[o + 19] = dv;
      // custom data
      const C1 = s.custom && s.custom.c1, C2 = s.custom && s.custom.c2;
      if (C1 && C1.v) { for (let j = 0; j < 4; j++) buf[o + 20 + j] = C1.v[j] ? mmc(C1.v[j], t, p.rc1[j]) : (j === 2 ? 1 : 0); }
      else { buf[o + 20] = 0; buf[o + 21] = 0; buf[o + 22] = 1; buf[o + 23] = 0; }
      if (C2 && C2.col) {
        mmg(C2.col, t, p.rc2, _c2);
        if (rc && rc.second) { _c2[0] = rc.second[0]; _c2[1] = rc.second[1]; _c2[2] = rc.second[2]; }
        buf[o + 24] = _c2[0]; buf[o + 25] = _c2[1]; buf[o + 26] = _c2[2]; buf[o + 27] = _c2[3];
      }
      else { buf[o + 24] = 0; buf[o + 25] = 0; buf[o + 26] = 0; buf[o + 27] = 0; }
      // position
      toW(p.p[0], p.p[1], p.p[2], _w, false);
      // axes
      const mode = rend.mode, align = rend.align;
      const piv = rend.pivot;
      if (mode === 1) {
        // stretched billboard: X along the on-screen velocity, length from the Y size
        toW(p.cv[0], p.cv[1], p.cv[2], _w2, true);
        let vx = _w2[0], vy = _w2[1], vz = _w2[2];
        const sp = Math.hypot(vx, vy, vz);
        // project onto the camera plane
        const dot = vx * camF.x + vy * camF.y + vz * camF.z;
        vx -= camF.x * dot; vy -= camF.y * dot; vz -= camF.z * dot;
        let l = Math.hypot(vx, vy, vz);
        if (l < 1e-6) { vx = camU.x; vy = camU.y; vz = camU.z; l = 1; }
        vx /= l; vy /= l; vz /= l;
        // side = camF x dir
        const nx = camF.y * vz - camF.z * vy, ny = camF.z * vx - camF.x * vz, nz = camF.x * vy - camF.y * vx;
        const ls = rend.lscale || 1;
        const len = (sy * Math.abs(ls) + sp / W * (rend.vscale || 0)) * W * Math.sign(ls || 1) * -1;
        const wid = sx * W;
        buf[o + 3] = vx * len; buf[o + 4] = vy * len; buf[o + 5] = vz * len;
        buf[o + 6] = nx * wid; buf[o + 7] = ny * wid; buf[o + 8] = nz * wid;
        buf[o + 9] = 0; buf[o + 10] = 0; buf[o + 11] = 0;
        // the pivot shifts it along its length (Unity puts the head at the particle)
        const sh = (piv[1] || 0) + (rend.lscale < 0 ? 0.5 : -0.5) * 0;
        _w[0] -= vx * len * sh; _w[1] -= vy * len * sh; _w[2] -= vz * len * sh;
      } else if (mode === 4 || align === 1 || align === 2 || mode === 2 || mode === 3 && false) {
        // 3D: a quad or mesh rotated by the particle's 3D rotation (and the system's, if local)
        if (mode === 2) _q.setFromEuler(_e.set(Math.PI / 2, 0, -p.r[2], 'YXZ'));
        else unityEuler(p.r[0], p.r[1], p.r[2], _q);
        if (align === 2) _q.premultiply(S.q);
        // axis columns in Unity space -> world
        _m.makeRotationFromQuaternion(_q);
        const e = _m.elements;
        toW(e[0] * sx, e[1] * sx, e[2] * sx, _a, true);
        toW(e[4] * sy, e[5] * sy, e[6] * sy, _b, true);
        toW(e[8] * sz, e[9] * sz, e[10] * sz, _d, true);
        buf[o + 3] = _a[0]; buf[o + 4] = _a[1]; buf[o + 5] = _a[2];
        buf[o + 6] = _b[0]; buf[o + 7] = _b[1]; buf[o + 8] = _b[2];
        buf[o + 9] = _d[0]; buf[o + 10] = _d[1]; buf[o + 11] = _d[2];
        if (piv[0] || piv[1]) { _w[0] -= _a[0] * piv[0] + _b[0] * piv[1]; _w[1] -= _a[1] * piv[0] + _b[1] * piv[1]; _w[2] -= _a[2] * piv[0] + _b[2] * piv[1]; }
      } else {
        // camera-facing billboard (vertical billboards are close enough to this for a side view)
        const rr = -(p.r[2]) * fx - inst.rot * 0, cs = Math.cos(rr), sn = Math.sin(rr);
        const ax = sx * W, ay = sy * W;
        buf[o + 3] = (camR.x * cs + camU.x * sn) * ax; buf[o + 4] = (camR.y * cs + camU.y * sn) * ax; buf[o + 5] = (camR.z * cs + camU.z * sn) * ax;
        buf[o + 6] = (-camR.x * sn + camU.x * cs) * ay; buf[o + 7] = (-camR.y * sn + camU.y * cs) * ay; buf[o + 8] = (-camR.z * sn + camU.z * cs) * ay;
        buf[o + 9] = 0; buf[o + 10] = 0; buf[o + 11] = 0;
        if (piv[0] || piv[1]) { for (let j = 0; j < 3; j++) _w[j] -= buf[o + 3 + j] * piv[0] + buf[o + 6 + j] * piv[1]; }
      }
      buf[o] = _w[0]; buf[o + 1] = _w[1]; buf[o + 2] = _w[2];
    }
  }
}
/** '#rrggbb' -> [r, g, b] 0..1, as written (sRGB) */
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const _cr = new THREE.Vector3(), _cu = new THREE.Vector3(), _cf = new THREE.Vector3();
const _w = [0, 0, 0], _w2 = [0, 0, 0], _a = [0, 0, 0], _b = [0, 0, 0], _d = [0, 0, 0], _c = [0, 0, 0, 0], _c2 = [0, 0, 0, 0];
