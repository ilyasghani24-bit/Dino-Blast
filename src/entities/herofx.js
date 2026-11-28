import * as THREE from 'three';

// Hero-only effects:
//  TailTrail  - a motion-blur smear that follows the tail tip during the tail whip
//  PowerAura  - a clearly visible aura for the whole time a power-up is active (glow behind him,
//               a ring at his feet, orbiting sparkles and a coloured sheen on his body), blinking
//               for the last 3 seconds as a warning

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export class TailTrail {
  constructor(scene, model, color = '#f4e6ff') {
    const bn = (n) => model.getObjectByName(n);
    this.root = bn('Tail2'); this.mid = bn('Tail4'); this.tip = bn('Tail5');
    this.ok = !!(this.root && this.mid && this.tip);
    this.samples = [];
    this.life = 0.2;      // how long each smear sample lasts (s)
    this.max = 24;
    const n = this.max * 2;
    this.geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.geo.setAttribute('position', this.pos);
    this.geo.setAttribute('color', this.col);
    const idx = [];
    for (let i = 0; i < this.max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
    this.color = new THREE.Color(color);
    scene.add(this.mesh);
  }

  update(dt, active) {
    if (!this.ok) return;
    for (const s of this.samples) s.age += dt;
    while (this.samples.length && this.samples[0].age > this.life) this.samples.shift();
    if (active) {
      this.tip.getWorldPosition(_a); this.mid.getWorldPosition(_b); this.root.getWorldPosition(_c);
      // the blade runs from partway up the tail to a little past the tip
      const tipX = _a.clone().addScaledVector(_a.clone().sub(_b), 0.5);
      const baseX = _c.clone().lerp(_b, 0.35);
      const last = this.samples[this.samples.length - 1];
      if (!last || last.tip.distanceToSquared(tipX) > 1e-4) this.samples.push({ tip: tipX, base: baseX, age: 0 });
      if (this.samples.length > this.max) this.samples.shift();
    }
    const n = this.samples.length;
    this.mesh.visible = n > 1;
    if (n < 2) return;
    for (let i = 0; i < this.max; i++) {
      const s = this.samples[Math.min(i, n - 1)];
      const k = i < n ? Math.max(0, 1 - s.age / this.life) : 0;
      const f = 1.25 * k * (0.35 + 0.65 * (i / (n - 1)));   // older = dimmer, newest brightest
      this.pos.setXYZ(i * 2, s.base.x, s.base.y, s.base.z);
      this.pos.setXYZ(i * 2 + 1, s.tip.x, s.tip.y, s.tip.z);
      this.col.setXYZ(i * 2, this.color.r * f * 0.25, this.color.g * f * 0.25, this.color.b * f * 0.25);
      this.col.setXYZ(i * 2 + 1, this.color.r * f, this.color.g * f, this.color.b * f);
    }
    this.pos.needsUpdate = true; this.col.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  }
}

export class PowerAura {
  constructor(g, root, model) {
    this.g = g;
    this.t = 0;
    this.k = 0;           // fade in/out
    this.color = new THREE.Color('#ffffff');
    // big soft glow behind him
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.bg.glowTex, color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false }));
    this.glow.position.set(0, 0.75, -0.35);
    this.glow.renderOrder = 4;
    root.add(this.glow);
    // ring around his feet
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.ring.renderOrder = 4;
    root.add(this.ring);
    this.glow.visible = this.ring.visible = false;
    // glowing outline: a slightly inflated, back-faced copy of his body in the power colour
    this.shellMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false });
    this.thick = { value: 0.05 };
    this.shellMat.onBeforeCompile = (sh) => {
      sh.uniforms.uThick = this.thick;
      sh.vertexShader = 'uniform float uThick;\n' + sh.vertexShader.replace('#include <skinning_vertex>', '#include <skinning_vertex>\n transformed += normalize(objectNormal) * uThick;');
    };
    this.shells = [];
    model.traverse((o) => {
      if (!o.isSkinnedMesh || o.material.name === 'eyes' || o.userData.outline) return;
      const m = new THREE.SkinnedMesh(o.geometry, this.shellMat);
      m.bind(o.skeleton, o.bindMatrix);
      m.frustumCulled = false; m.castShadow = false; m.renderOrder = -1; m.visible = false;
      o.parent.add(m);
      m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale);
      this.shells.push(m);
    });
  }

  /**
   * powers: { kind: secondsLeft }, info: POWER_INFO. Returns the body sheen {color, amount} to apply,
   * or null when no power-up is running.
   */
  update(dt, powers, info, px, py) {
    this.t += dt;
    let kind = null, left = 0;
    for (const k in powers) if (powers[k] > left) { left = powers[k]; kind = k; }
    this.k = Math.max(0, Math.min(1, this.k + (kind ? 4 : -4) * dt));
    if (kind) this.color.set(info[kind].color);
    const show = this.k > 0.01;
    this.glow.visible = this.ring.visible = show;
    for (const m of this.shells) m.visible = show;
    if (!show) return null;
    // last 3 seconds: blink, faster as it runs out
    const warn = kind && left < 3 ? (Math.sin(this.t * (10 + (3 - left) * 6)) > 0 ? 1 : 0.25) : 1;
    const pulse = 0.85 + 0.15 * Math.sin(this.t * 6);
    const a = this.k * warn * pulse;
    this.glow.material.color.copy(this.color);
    this.glow.material.opacity = 0.42 * a;
    this.shellMat.color.copy(this.color);
    this.shellMat.opacity = 0.85 * a;
    this.thick.value = 0.09 + 0.02 * Math.sin(this.t * 8);
    this.glow.scale.setScalar(2.9 + 0.25 * Math.sin(this.t * 4));
    this.ring.material.color.copy(this.color).multiplyScalar(1.3 * a);
    const rs = 1 + 0.12 * Math.sin(this.t * 5);
    this.ring.scale.set(rs, rs, rs);
    this.ring.rotation.z = this.t * 1.5;
    // sparkles orbiting his body
    const fx = this.g.fx;
    if (fx && kind && Math.random() < dt * 45 * warn) {
      const ang = this.t * 5 + Math.random() * Math.PI * 2, rad = 0.75;
      fx.burst(px + Math.cos(ang) * rad, py + 0.2 + Math.random() * 1.3, {
        count: 1, color: info[kind].color, speed: [0.3, 1.2], angle: Math.PI / 2, spread: 0.8,
        size: [0.25, 0.45], life: [0.45, 0.8], shape: 1, spin: 6, z: 0.3 + Math.sin(ang) * 0.5,
      });
    }
    return { color: this.color, amount: (0.16 + 0.06 * Math.sin(this.t * 6)) * a };
  }
}
