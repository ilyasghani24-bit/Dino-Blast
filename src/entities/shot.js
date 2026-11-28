import * as THREE from 'three';
import { CHAR_SCALE } from '../world/frame.js';
import * as A from '../assets.js';
import { ARENA } from '../world/level.js';

// thrown eggs are lobbed in one smooth arc and break where they land (about 3.5 tiles on flat
// ground, Mega Egg about 4.7); thrown off a ledge they keep falling along the same curve
// 5.1: thrown faster and flatter (about the same reach, there in ~0.35 s instead of ~0.5 s)
const LOB = { speed: 10, up: 2.2, gravity: 30 };
const LOB_MEGA = { speed: 12, up: 2.6, gravity: 28 };
export class Shot {
  constructor(g, x, y, dir, power, range, inheritVx = 0) {
    this.g = g;
    this.x = x; this.y = y;
    this.dir = dir;
    this.lob = power > 1 ? LOB_MEGA : LOB;
    this.vx = dir * this.lob.speed + inheritVx * 0.25;
    this.vy = this.lob.up;
    this.life = 3; // safety only: it always lands first
    this.power = power;
    this.r = power > 1 ? 0.32 : 0.24;
    this.dead = false;
    this.mesh = A.clone('Egg');
    this.mesh.scale.setScalar((power > 1 ? 0.46 : 0.32) * CHAR_SCALE);
    this.mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.spin = new THREE.Group();
    this.spin.add(this.mesh);
    this.mesh.position.y = -0.58 * this.mesh.scale.y;
    g.scene.add(this.spin);
    this._sync();
  }

  update(dt) {
    const g = this.g;
    this.life -= dt;
    this.vy -= this.lob.gravity * dt;
    const prevY = this.y;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.spin.rotation.z -= this.dir * dt * 13;
    // a short streak behind the thrown egg
    if (!this.trail) this.trail = g.fx.trail({ width: 0.36, color: this.power > 1 ? '#bff4ff' : '#ffffff', color2: this.power > 1 ? '#3ad8ff' : '#c9a8ff', life: 0.12, z: 0.1 });
    this.trail.push(this.x, this.y);
    if (Math.random() < 0.35) {
      g.fx.burst(this.x, this.y, { count: 1, colors: this.power > 1 ? ['#3ad8ff', '#ffffff'] : ['#ffffff', '#c9a8ff'], speed: [0, 0.5], size: [0.25, 0.45], life: [0.12, 0.25], z: 0 });
    }
    for (const e of g.enemies) {
      if (e.hitTest(this.x, this.y, this.r) && e.hitByShot(this)) { this.pop(true); return; }
    }
    if (g.boss && g.boss.hitTest(this.x, this.y, this.r)) { g.boss.damage(0.5, this.x, this.y, 'shot'); this.pop(true); return; }
    for (const h of g.hazards) {
      if (h.kind === 'plasma' && !h.dead && Math.hypot(h.x - this.x, h.y - this.y) < this.r + h.r) {
        h.destroy(true);
        g.addScore(50, this.x, this.y);
        this.pop(true);
        return;
      }
    }
    if (this.x < ARENA.x0 + 0.1 || this.x > ARENA.x1 - 0.1 || g.level.wallAt(this.x, this.y, this.r * 0.6)) { this.pop(false, true); return; }
    if (this.vy < 0) {
      const top = g.level.land(this.x, 0.05, prevY - this.r, this.y - this.r);
      if (top !== null) { this.y = top + this.r; this._sync(); this.pop(false); return; } // breaks on the ground
    }
    if (this.y < -2 || this.life <= 0) { this.pop(false); return; } // safety: fell out of the arena
    this._sync();
  }

  pop(hit, wall = false) {
    if (this.dead) return;
    this.dead = true;
    if (this.trail) this.trail.stop();
    const g = this.g;
    g.scene.remove(this.spin);
    g.fx.shell(this.x, this.y, hit ? 4 : 3, 0.6);
    // micro shell pieces: off a wall or a target they fly back the way the egg came from
    let floor = -100;
    for (const s of g.level.segments) if (s.y <= this.y + 0.05 && this.x > s.x0 && this.x < s.x1 && s.y > floor) floor = s.y;
    const back = -Math.sign(this.vx) || 0;
    g.fx.eggBurst(this.x, this.y, { away: hit || wall ? back : 0, power: 0.55, floor, count: hit ? 34 : 26, up: wall ? 0.45 : 0.3 });
    g.fx.glow(this.x, this.y, hit ? '#ffffff' : '#e8dcff', hit ? 1.8 : 1.0, 0.18);
    if (!hit) g.fx.burst(this.x, this.y, { count: 6, color: '#ffffff', speed: [1, 3], size: [0.1, 0.2], life: [0.2, 0.35] });
  }

  _sync() { this.spin.position.set(this.x, this.y, 0); }
}

const plasmaGeo = new THREE.SphereGeometry(0.2, 16, 12);
// shared per colour and never disposed (keeps the shader program alive)
const plasmaMats = new Map();
const plasmaMat = (c) => {
  if (!plasmaMats.has(c)) plasmaMats.set(c, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(3) }));
  return plasmaMats.get(c);
};

// halo sprite materials per colour, shared and never disposed (keeps the program alive)
const haloMats = new Map();
const haloMat = (g, c) => {
  if (!haloMats.has(c)) haloMats.set(c, new THREE.SpriteMaterial({ map: g.bg.glowTex, color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  return haloMats.get(c);
};
const mixHex = (a, b, k) => {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((x >> s) & 255) * (1 - k) + ((y >> s) & 255) * k);
  return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
};

/**
 * Alien plasma bolt: a white-hot core in a pulsing coloured halo, a tapering ribbon trail, and
 * crackling sparkles and embers shed behind it; it bursts in a flash of sparks and twinkles.
 */
export class Plasma {
  constructor(g, x, y, vx, vy, color = '#ff3fd0') {
    this.g = g;
    this.kind = 'plasma';
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.r = 0.24;
    this.life = 6; // long enough to cross the whole arena
    this.t = 0;
    this.dead = false;
    this.color = color;
    this.light = mixHex(color, '#ffffff', 0.55);
    this.mesh = new THREE.Group();
    this.core = new THREE.Mesh(plasmaGeo, plasmaMat('#ffffff'));
    this.core.scale.setScalar(0.62);
    this.shell = new THREE.Mesh(plasmaGeo, plasmaMat(color));
    this.halo = new THREE.Sprite(haloMat(g, color));
    this.halo.scale.setScalar(1.5);
    this.mesh.add(this.halo, this.shell, this.core);
    g.scene.add(this.mesh);
    this.mesh.position.set(x, y, 0);
    this.trail = g.fx.trail({ width: 0.5, color: this.light, color2: color, life: 0.2, z: 0 });
  }

  update(dt) {
    const g = this.g;
    this.life -= dt; this.t += dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.mesh.position.set(this.x, this.y, 0);
    // flickering, pulsing energy
    const s = 1 + Math.sin(this.t * 32) * 0.14 + Math.sin(this.t * 71) * 0.06;
    this.shell.scale.setScalar(s * 1.05);
    this.halo.scale.setScalar(1.5 * s + Math.sin(this.t * 19) * 0.15);
    this.halo.material.opacity = 0.85;
    this.trail.push(this.x, this.y);
    const back = -Math.sign(this.vx) || 1;
    const U = g.fx.u;
    if (U.ready) {
      // twinkles and embers peeling off behind it
      if (Math.random() < dt * 30) U.sprite({ x: this.x + back * 0.15, y: this.y + (Math.random() - 0.5) * 0.3, z: 0.05, vx: back * (1 + Math.random() * 2), vy: (Math.random() - 0.5) * 2,
        life: 0.25 + Math.random() * 0.2, size: 0.22 + Math.random() * 0.18, sizeEnd: 0.02, color: Math.random() < 0.5 ? '#ffffff' : this.light, a: 1, alphaEnd: 0.5,
        tex: 'Twinkle_01', tx: 2, frame: 0, add: true, bright: 2, spin: (Math.random() - 0.5) * 12 });
      if (Math.random() < dt * 40) U.sprite({ x: this.x, y: this.y, z: 0.03, vx: back * (2 + Math.random() * 3), vy: (Math.random() - 0.5) * 3, life: 0.18 + Math.random() * 0.15,
        size: 0.09 + Math.random() * 0.07, sizeEnd: 0.01, color: this.color, a: 1, alphaEnd: 0.4, drag: 2, tex: 'Circle_01', tx: 2, frame: 1, add: true, bright: 2.4, stretch: 0.12 });
    } else g.fx.burst(this.x, this.y, { count: 1, colors: [this.color, '#ffffff'], speed: [0, 0.8], size: [0.4, 0.7], life: [0.15, 0.3], z: 0 });
    const p = g.player;
    if (p.state === 'alive' && Math.abs(p.cx - this.x) < p.hw + this.r * 0.7 && Math.abs(p.cy - this.y) < p.h * 0.5 + this.r * 0.7) {
      p.hurt(this.x);
      this.destroy(true);
      return;
    }
    // bolts fly through other aliens but stop at walls and stone pillars
    const blocked = g.level.wallAt(this.x, this.y, this.r * 0.5);
    if (this.life <= 0 || this.x < ARENA.x0 || this.x > ARENA.x1 || this.y < -1 || blocked) this.destroy(false);
  }

  destroy(big) {
    if (this.dead) return;
    this.dead = true;
    const g = this.g;
    g.scene.remove(this.mesh);
    if (this.trail) this.trail.stop();
    g.fx.sparks(this.x, this.y, this.light, big ? 16 : 9);
    g.fx.glow(this.x, this.y, this.color, big ? 2.2 : 1.6, 0.2);
    // a burst of energy in its own colour (the pack's hit, recoloured)
    const n = parseInt(this.color.slice(1), 16), c = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    const goo = { dark: c.map((v) => v * 0.45), light: c.map((v) => v + (1 - v) * 0.4), second: c };
    g.fx.hc(big ? 'Hit_04' : 'Hit_03', this.x, this.y, { scale: big ? 0.3 : 0.22, recolor: goo });
    g.fx.burst(this.x, this.y, { count: big ? 8 : 5, colors: ['#ffffff', this.light], speed: [2, 5], size: [0.15, 0.3], life: [0.25, 0.45], shape: 1, spin: 8 });
  }
}
