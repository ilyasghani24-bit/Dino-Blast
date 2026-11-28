import * as THREE from 'three';

// Crash-Bandicoot-style spin for e4: while it spins the body smears into a whirling top.
//   shells   two see-through spinning funnels with streaky, scrolling wind bands (inner fast, outer slower)
//   arcs     bright wind slashes whipping round at different heights
//   ghosts   motion-blur copies of the character's own skinned mesh, trailing behind the spin
//   dust     a low ring of dust kicked up at the feet
// Units: built for a character about 1 unit tall standing at the origin; scale the group to fit.
// update(dt, k): k = 0..1 strength (fade in / out).

const SHELL_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const SHELL_FRAG = /* glsl */`
uniform float uTime, uSpeed, uK; uniform vec3 uColA, uColB;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
float h(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = h(i.x + i.y * 57.0), b = h(i.x + 1.0 + i.y * 57.0), c = h(i.x + (i.y + 1.0) * 57.0), d = h(i.x + 1.0 + (i.y + 1.0) * 57.0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
void main() {
  // streaks run around the funnel (u) and slant upward a little, scrolling with the spin
  // long, thin horizontal speed lines: barely any variation along the spin, lots across the height
  float u = vUv.x * 3.0 + vUv.y * 0.6 - uTime * uSpeed;
  float s = noise(vec2(u * 1.5, vUv.y * 46.0)) * 0.7 + noise(vec2(u * 4.0, vUv.y * 90.0)) * 0.3;
  s = smoothstep(0.62, 0.9, s);
  float edge = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.78, 1.0, vUv.y));
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5); // brighter where it curves away
  float a = (s * 0.55 + rim * 0.12) * edge * uK;
  gl_FragColor = vec4(mix(uColA, uColB, s) * (0.6 + s), a);
}`;

function streakTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 16;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 256, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.7, 'rgba(255,255,255,0.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 4, 256, 8);
  const t = new THREE.CanvasTexture(c); return t;
}
function dustTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,240,220,0.9)'); grd.addColorStop(0.5, 'rgba(230,200,170,0.4)'); grd.addColorStop(1, 'rgba(230,200,170,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class SpinFX {
  /**
   * @param skinned  optional list of the character's SkinnedMeshes, for motion-blur ghosts
   * @param color    main tint of the whirl (e4: hot orange)
   */
  constructor({ skinned = [], color = '#ff7a2a', light = '#fff1c8', ghosts = 6 } = {}) {
    this.group = new THREE.Group();
    this.t = 0; this.k = 0; this.dir = 1;
    const mk = (prof, speed, opacity) => {
      const geo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 48, 0, Math.PI * 2);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uSpeed: { value: speed }, uK: { value: 0 }, uColA: { value: new THREE.Color(color) }, uColB: { value: new THREE.Color(light) } },
      });
      mat.userData.opacity = opacity;
      const m = new THREE.Mesh(geo, mat); m.renderOrder = 8; this.group.add(m); return m;
    };
    // a spinning-top silhouette: narrow at the feet, widest round the belly, tapering at the head
    this.inner = mk([[0.12, 0.0], [0.42, 0.18], [0.52, 0.45], [0.5, 0.7], [0.36, 0.95], [0.1, 1.05]], 3.2, 0.55);
    this.outer = mk([[0.2, -0.02], [0.6, 0.15], [0.72, 0.42], [0.68, 0.72], [0.48, 0.98], [0.16, 1.1]], 2.0, 0.35);
    // wind slashes: thin partial rings at different heights
    const sTex = streakTex();
    this.arcs = [];
    for (let i = 0; i < 12; i++) {
      const r = 0.5 + Math.random() * 0.28, arc = 1.6 + Math.random() * 1.8;
      const geo = new THREE.TorusGeometry(r, 0.016 + Math.random() * 0.02, 4, 40, arc);
      // texture along the arc so its tail fades
      const uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), uv.getY(k));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: i % 2 ? light : color, map: sTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      m.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.35;
      m.position.y = 0.1 + (i / 11) * 0.9;
      m.userData = { speed: 9 + Math.random() * 6, ph: Math.random() * 6.28, base: 0.55 + Math.random() * 0.45 };
      m.renderOrder = 9; this.group.add(m); this.arcs.push(m);
    }
    // dust ring at the feet
    const dTex = dustTex();
    this.dust = [];
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.userData = { a: (i / 14) * Math.PI * 2, t: Math.random() };
      this.group.add(s); this.dust.push(s);
    }
    // motion-blur ghosts: extra copies of the character's skinned meshes sharing its skeleton, drawn
    // turned back along the spin and faded. Each copy reuses the source's skinning result and adds a
    // rotation about the character's vertical axis (set in update via matrixWorld).
    this.ghosts = []; this.ghostN = ghosts;
    for (let gi = 1; gi <= ghosts; gi++) {
      for (const sm of skinned) {
        const src = sm.material;
        const mat = new THREE.MeshBasicMaterial({ map: src.map || null, color: src.map ? '#ffffff' : src.color, transparent: true, depthWrite: false, opacity: 0 });
        const c = new THREE.SkinnedMesh(sm.geometry, mat);
        c.bind(sm.skeleton, sm.bindMatrix);
        c.bindMode = THREE.DetachedBindMode;
        c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false;
        c.frustumCulled = false; c.renderOrder = 7;
        // the scene's per-frame matrix update would reset bindMatrixInverse (detached mode) and
        // throw the copy far off: its matrices are set by hand in update(), so skip that update
        c.updateMatrixWorld = () => {};
        c.userData = { src: sm, lag: gi };
        c.visible = false; // hidden until the spin starts (it would cost a draw call per copy)
        this.ghosts.push(c);
      }
    }
  }

  /** Ghost meshes live in the scene itself (their world matrix is set by hand each frame). */
  attachGhosts(scene) { for (const g of this.ghosts) scene.add(g); }

  update(dt, k = 1, spinRate = 25) {
    this.t += dt; this.k += (k - this.k) * Math.min(1, dt * 10);
    const t = this.t, K = this.k;
    this.inner.rotation.y = t * 9; this.outer.rotation.y = -t * 5;
    for (const m of [this.inner, this.outer]) { m.material.uniforms.uTime.value = t; m.material.uniforms.uK.value = K * m.material.userData.opacity; }
    for (const a of this.arcs) {
      const d = a.userData; a.rotation.z = -(t * d.speed + d.ph); a.material.opacity = K * d.base * (0.6 + 0.4 * Math.sin(t * 13 + d.ph));
    }
    for (const s of this.dust) {
      const d = s.userData; d.t = (d.t + dt * 1.6) % 1;
      const r = 0.35 + d.t * 0.7, a = d.a + t * 4;
      s.position.set(Math.cos(a) * r, 0.04 + d.t * 0.12, Math.sin(a) * r);
      s.scale.setScalar(0.12 + d.t * 0.28); s.material.opacity = K * 0.35 * (1 - d.t);
    }
    // each ghost: the same pose, turned back along the spin by a slice of one frame's rotation, about the root
    const root = this.group.getWorldPosition(new THREE.Vector3());
    const T = new THREE.Matrix4().makeTranslation(root.x, root.y, root.z), Ti = new THREE.Matrix4().makeTranslation(-root.x, -root.y, -root.z);
    for (const c of this.ghosts) {
      const { src, lag } = c.userData;
      const R = new THREE.Matrix4().makeRotationY(-this.dir * lag * spinRate * 0.0045);
      c.matrixWorld.copy(T).multiply(R).multiply(Ti).multiply(src.matrixWorld);
      c.bindMatrixInverse.copy(src.matrixWorld).invert();
      c.material.opacity = K * 0.5 * (1 - lag / (this.ghostN + 1));
      c.visible = K > 0.02;
    }
  }
}
