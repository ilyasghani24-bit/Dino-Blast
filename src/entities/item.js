import * as THREE from 'three';
import { CHAR_SCALE } from '../world/frame.js';
import * as A from '../assets.js';
import { stepBody, damp, rand } from './physics.js';
import { POWER_INFO, POWER_ICON } from './player.js';

// power-up icons drawn as glowing billboards (shared textures and materials)
const iconMats = {};
function iconMat(kind) {
  if (!iconMats[kind]) {
    const t = new THREE.TextureLoader().load(POWER_ICON[kind]);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    iconMats[kind] = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, alphaTest: 0.02 });
  }
  return iconMats[kind];
}

const KINDS = {
  coin: { model: 'Coin', scale: 0.85, lift: 0.3 },
  heart: { icon: true, size: 1.4, lift: 0.7, color: '#ff6a8a' },
  speed: { icon: true, size: 1.5, lift: 0.72, color: '#9cff5a' },
  power: { icon: true, size: 1.5, lift: 0.72, color: '#ffd23a' },
  rapid: { icon: true, size: 1.5, lift: 0.72, color: '#ffb02a' },
  slow: { icon: true, size: 1.5, lift: 0.72, color: '#4fd8ff' },
};

export class Item {
  constructor(g, kind, x, y, vx = rand(-3, 3), vy = rand(6, 11)) {
    this.g = g;
    this.kind = kind;
    const k = KINDS[kind];
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.hw = 0.2;
    this.life = 11;
    this.t = Math.random() * 6;
    this.age = 0;
    this.dead = false;
    this.grounded = false;
    this.magnet = false;
    this.root = new THREE.Group();
    if (k.icon) {
      this.mesh = new THREE.Sprite(iconMat(kind));
      this.mesh.scale.setScalar(k.size * CHAR_SCALE);
      this.mesh.renderOrder = 6;
    } else {
      this.mesh = A.clone(k.model);
      this.mesh.scale.setScalar(k.scale * CHAR_SCALE);
    }
    this.mesh.position.y = k.lift || 0;
    this.root.add(this.mesh);
    g.scene.add(this.root);
    this.root.position.set(x, y, 0);
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    this.age += dt;
    this.life -= dt;
    if (this.life <= 0) { this.remove(); g.fx.glow(this.x, this.y + 0.3, '#ffffff', 1, 0.2); return false; }
    const dx = p.cx - this.x, dy = p.cy - (this.y + 0.3);
    const dist = Math.hypot(dx, dy);
    // power-ups get to finish their bounce before the player's pull grabs them
    if (p.state === 'alive' && (dist < 2.3 || g.state === 'clear') && this.age > (this.kind === 'coin' ? 0.4 : 0.9)) this.magnet = true;
    if (this.magnet && p.state === 'alive') {
      const pull = g.state === 'clear' ? 60 : 45;
      this.vx = damp(this.vx, (dx / Math.max(dist, 0.01)) * 14, pull * 0.15, dt);
      this.vy = damp(this.vy, (dy / Math.max(dist, 0.01)) * 14, pull * 0.15, dt);
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    } else {
      const res = stepBody(this, g.level, dt, { gravity: 30 });
      // power-ups keep travelling between bounces and spring back off walls
      const bouncy = this.kind !== 'coin';
      if (bouncy && res.wall && Math.sign(this.vx) === res.wall) this.vx = -this.vx * 0.6;
      if (res.landed && res.landV < -3) {
        this.vy = -res.landV * (bouncy ? 0.55 : 0.45); this.grounded = false;
        if (bouncy) this.vx *= 0.8;
      }
      if (this.grounded) this.vx = damp(this.vx, 0, bouncy ? 4 : 6, dt);
    }
    if (dist < 0.75 && p.state === 'alive') { this.collect(); return false; }
    // presentation
    if (this.kind === 'coin') this.mesh.rotation.y = this.t * 5;
    else {
      // icons pulse gently and tilt side to side
      const k = KINDS[this.kind];
      this.mesh.material.rotation = Math.sin(this.t * 2.2) * 0.12;
      this.mesh.scale.setScalar(k.size * CHAR_SCALE * (1 + Math.sin(this.t * 5) * 0.06));
    }
    this.mesh.position.y = (KINDS[this.kind].lift || 0) + (this.grounded ? Math.sin(this.t * 4) * 0.06 + 0.06 : 0);
    this.root.visible = this.life > 2.5 || Math.floor(this.t * 12) % 2 === 0;
    this.root.position.set(this.x, this.y, 0);
    if (this.kind !== 'coin' && Math.random() < dt * 10) {
      g.fx.burst(this.x + rand(-0.4, 0.4), this.y + rand(0.1, 1.0), { count: 1, color: KINDS[this.kind].color || '#ff6a8a', speed: [0.3, 1], angle: Math.PI / 2, spread: 1, size: [0.12, 0.25], life: [0.4, 0.6], shape: 1, spin: 6 });
    }
    return true;
  }

  collect() {
    const g = this.g, p = g.player;
    const y = this.y + 0.4;
    switch (this.kind) {
      case 'coin':
        g.sfx.play('coin');
        g.addCoins(1);
        g.addScore(100);
        if (!g.fx.hc('Shine_01', this.x, y, { scale: 0.22 }))
          g.fx.burst(this.x, y, { count: 8, colors: ['#ffe066', '#ffffff'], speed: [2, 5], size: [0.15, 0.3], life: [0.2, 0.4], shape: 1, spin: 8 });
        break;
      case 'heart':
        g.sfx.play('heal');
        if (p.hearts < p.maxHearts) {
          p.hearts++;
          g.hud.hearts(p.hearts, p.maxHearts);
          g.fx.text('+1 HEART', this.x, y + 0.5, 'pink', 1);
        } else {
          g.addScore(2000, this.x, y, 'pink');
        }
        if (!g.fx.hc('Heart', this.x, y, { scale: 0.3 })) g.fx.ring(this.x, y, '#ff6a8a', 2.2, 0.35);
        break;
      default: {
        const info = POWER_INFO[this.kind];
        // the pickup sound, pitched a little differently per power-up so each has its own voice
        g.sfx.play('power', { pitch: { speed: 0.12, power: -0.1, rapid: 0.06, slow: -0.18 }[this.kind] || 0 });
        p.addPower(this.kind);
        g.fx.text(info.label + '!', this.x, y + 0.5, 'cyan', 1.1);
        if (!g.fx.hc('Marble_01_Get', this.x, y, { scale: 0.3 })) {
          g.fx.ring(this.x, y, info.color, 3, 0.4);
          g.fx.burst(this.x, y, { count: 20, color: info.color, speed: [3, 8], size: [0.3, 0.6], life: [0.3, 0.6], shape: 1, spin: 10 });
        }
        g.post.kick({ bloom: 0.5, flash: 0.08, color: info.color });
      }
    }
    this.remove();
  }

  remove() {
    if (this.dead) return;
    this.dead = true;
    this.g.scene.remove(this.root);
  }
}
