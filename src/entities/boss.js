import * as THREE from 'three';
import { FRAME } from '../world/frame.js';
// cruising height of the time-up ship (SE1): open sky high above the top platform
const HUNTER_Y = FRAME.cy + FRAME.halfH - 3.8; // low enough that the whole (new, taller) saucer clears the SCORE panel
import * as A from '../assets.js';
import { damp, rand, clamp } from './physics.js';
import { Enemy } from './enemy.js';
import { Plasma } from './shot.js';

const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
beamGeo.translate(0, -0.5, 0);

// The pilot's look, matched to the other aliens: the same lime skin (smooth, shaded from the
// model's own lighting) and the same big magenta eye, painted in the shader so the eye can look
// where the saucer is heading. The saucer gets the same smooth glossy finish as e2.
// Measured on the model (bind pose, model units): the pilot's head is a ball at HEAD_C, and the
// eye is the patch of it facing EYE_AX, about 25 degrees across.
const HEAD_C = '-0.0111, 0.35, 0.0331', EYE_AX = '0.1339, 0.1835, 0.9739', IRIS_AX = '0.1774, 0.2453, 0.9531';
const lin = (hex) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
export const hunterLook = { value: 0 }; // -1 looking left .. 1 looking right (screen)
let hunterPainted = false;
function paintHunter(model) {
  model.traverse((o) => {
    if (!o.isMesh || o.material.userData.hunterPaint) return;
    const m = o.material;
    m.userData.hunterPaint = true;
    m.metalnessMap = m.roughnessMap = null;
    m.metalness = 0.1; m.roughness = 0.3; m.envMapIntensity = 1.2;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uLook = hunterLook;
      sh.vertexShader = 'varying vec3 vBindP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBindP = position;');
      sh.fragmentShader = 'varying vec3 vBindP;\nuniform float uLook;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 base = diffuseColor.rgb;
        float lum = dot(base, vec3(0.299, 0.587, 0.114));
        vec3 dd = vBindP - vec3(${HEAD_C}); float rr = length(dd); vec3 dn = dd / rr;
        vec3 ax = normalize(vec3(${EYE_AX}));
        float a = acos(clamp(dot(dn, ax), -1.0, 1.0));
        bool lime = base.g > base.r && base.g > base.b * 1.6;
        bool purple = base.b > base.g * 1.3 && base.r > base.g;
        bool onHead = rr < 0.226;
        if (onHead && !purple && (a < 0.36 || (a < 0.45 && !lime))) {
          // the eye: white, with the aliens' magenta iris swung toward where the saucer is going
          float yaw = uLook * (uLook > 0.0 ? 0.2 : 0.3); // less room on the right of this eye
          vec3 i0 = normalize(vec3(${IRIS_AX}));
          vec3 irisDir = normalize(vec3(i0.x * cos(yaw) + i0.z * sin(yaw), i0.y, -i0.x * sin(yaw) + i0.z * cos(yaw)));
          float ai = acos(clamp(dot(dn, irisDir), -1.0, 1.0));
          vec3 col = vec3(1.0) * (0.82 + 0.18 * smoothstep(0.1, 0.6, lum));
          vec3 irisCol = mix(${lin('#7a0c78')}, ${lin('#e8178f')}, smoothstep(0.05, 0.17, ai));
          col = mix(col, irisCol, 1.0 - smoothstep(0.17, 0.19, ai));
          col = mix(col, ${lin('#2a0630')}, 1.0 - smoothstep(0.07, 0.085, ai));
          vec3 h1 = normalize(irisDir + vec3(-0.12, 0.14, 0.0));
          col = mix(col, vec3(1.0), 1.0 - smoothstep(0.045, 0.06, acos(clamp(dot(dn, h1), -1.0, 1.0))));
          diffuseColor.rgb = col;
        } else if (lime && length(vBindP.xz - vec2(-0.011, 0.033)) < 0.32 && vBindP.y > 0.22) {
          // lime skin (head and antennae), the same green as e1, keeping the model's shading
          diffuseColor.rgb = mix(${lin('#3f8a10')}, ${lin('#8fd62a')}, smoothstep(0.08, 0.55, lum)) * (0.85 + 0.3 * smoothstep(0.4, 0.9, lum));
        }
      }`);
    };
    m.customProgramCacheKey = () => 'hunterPaint';
    m.needsUpdate = true;
  });
}

/** The hunter saucer: the owner's alien-in-a-UFO model (falls back to the old saucer). */
export function makeHunterUfo() {
  if (!A.has('HunterUFO')) return A.clone('UFO');
  const g = new THREE.Group(), m = A.clone('HunterUFO');
  if (!hunterPainted) { paintHunter(m); hunterPainted = true; } // the clone shares the model's material
  hunterLook.value = 0;
  // the model is ~1 unit across with its base at 0: scaled to the old saucer's size, base lowered
  // so the beam still leaves from under the hull
  m.scale.setScalar(2.5); m.position.y = -0.4;
  m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  g.add(m);
  return g;
}

export function makeBeam(g, color, { overPlatforms = false } = {}) {
  const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, alphaMap: g.bg.beamTex,
    depthTest: !overPlatforms, // drawn over the platforms, so it visibly cuts through them
  }));
  m.visible = false;
  m.renderOrder = 22;
  return m;
}

/** Hurry-up hunter: an invulnerable saucer that stalks the player with a tractor beam. */
export class Hunter {
  constructor(g) {
    this.g = g;
    this.x = g.player.x; this.y = 19;
    this.state = 'track'; this.t = 0; this.stateT = 2.5;
    this.root = new THREE.Group();
    this.ufo = makeHunterUfo();
    this.ufo.scale.setScalar(1.1);
    this.root.add(this.ufo);
    this.lights = this.ufo.getObjectByName('UFO_Lights');
    // the beam: a see-through pink column (normal blending, so it tints what's behind it instead
    // of burning it out to white) with a thin bright core
    this.beam = makeBeam(g, '#ff4ae0', { overPlatforms: true });
    this.beam.material.blending = THREE.NormalBlending;
    this.root.add(this.beam);
    this.core = makeBeam(g, '#ffc4f2', { overPlatforms: true });
    this.core.renderOrder = 23;
    this.root.add(this.core);
    g.scene.add(this.root);
    this.leaving = false;
    this.dead = false;
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    if (this.leaving) {
      this.y += dt * 12;
      if (this.y > 26) { this.remove(); return false; }
    } else {
      // SE1 hovers up in the open sky above the top platform
      this.y = damp(this.y, HUNTER_Y, 2, dt);
      this.stateT -= dt;
      if (this.state === 'track') {
        const px = this.x;
        this.x = damp(this.x, p.x, 1.6, dt);
        this.vx = dt > 0 ? (this.x - px) / dt : 0;
        if (this.stateT <= 0) { this.state = 'charge'; this.stateT = 0.9; g.sfx.play('ufocharge', { dur: 0.9 }); } // as in the trailer
      } else if (this.state === 'charge') {
        if (this.stateT <= 0) { this.state = 'fire'; this.stateT = 0.7; g.sfx.play('hunterfire'); g.fx.shake(0.2); }
      } else if (this.state === 'fire') {
        if (p.state === 'alive' && Math.abs(p.x - this.x) < 1.0) p.hurt(this.x);
        // the beam cuts straight down through every platform to the floor: sparks where it
        // passes through each one, and on the floor
        if (Math.random() < 0.6) {
          const hits = g.level.segments.filter((s) => s.x0 <= this.x + 0.5 && s.x1 >= this.x - 0.5 && s.y < this.y - 0.5);
          const s = hits[(Math.random() * hits.length) | 0];
          g.fx.sparks(this.x + rand(-0.8, 0.8), s ? s.y : 0, '#ff4ae0', 2);
        }
        if (this.stateT <= 0) { this.state = 'track'; this.stateT = 2.4; }
      }
    }
    const b = this.beam, c = this.core;
    // the beam reaches all the way down to the floor (it passes through platforms)
    const len = this.y - 0.3;
    b.position.y = c.position.y = -0.3;
    if (this.state === 'charge') {
      b.visible = false;
      c.visible = true;
      c.scale.set(0.1, len, 0.1);
      c.material.opacity = 0.35 + Math.sin(this.t * 50) * 0.35;
    } else if (this.state === 'fire') {
      b.visible = c.visible = true;
      b.scale.set(0.8 + Math.sin(this.t * 40) * 0.06, len, 0.8);
      b.material.opacity = 0.5;
      c.scale.set(0.2 + Math.sin(this.t * 55) * 0.03, len, 0.2);
      c.material.opacity = 0.9;
    } else b.visible = c.visible = false;
    if (this.lights) this.lights.rotation.y = this.t * 4;
    // the pilot's eye looks the way the saucer is sliding (back to the middle when it stops)
    if (this.state !== 'track') this.vx = 0;
    if (dt > 0) hunterLook.value = damp(hunterLook.value, clamp((this.vx || 0) / 2.5, -1, 1), 8, dt);
    this.ufo.rotation.z = Math.sin(this.t * 2) * 0.08;
    // in front of the playfield (z 2.3)
    this.root.position.set(this.x, this.y + Math.sin(this.t * 3) * 0.2, 2.3);
    return true;
  }

  leave() { this.leaving = true; this.state = 'leave'; this.beam.visible = this.core.visible = false; }
  remove() { this.dead = true; this.g.scene.remove(this.root); }
}

/** Final boss: Mothership Zorgax. */
export class Boss {
  constructor(g) {
    this.g = g;
    this.maxHp = 40 * (0.8 + g.difficulty * 0.2);
    this.hp = this.maxHp;
    this.x = 0; this.y = 22;
    this.state = 'enter';
    this.t = 0; this.flash = 0; this.phase = 1;
    this.atkT = 2.5; this.atk = null; this.atkStep = 0; this.pattern = 0;
    this.swoop = 0; this.targetY = 10.9; this.targetX = 0;
    this.invul = 0; this.dead = false;
    this.root = new THREE.Group();
    this.tilt = new THREE.Group();
    this.root.add(this.tilt);
    this.ufo = A.cloneUnique('UFO');
    this.ufo.scale.setScalar(2.5);
    this.tilt.add(this.ufo);
    this.lights = this.ufo.getObjectByName('UFO_Lights');
    this.lightMats = A.findMat(this.ufo, 'UFO_Light');
    this.pilot = A.cloneUnique('Alien');
    this.pilot.scale.setScalar(1.05);
    this.pilot.position.set(0, 0.05, 0);
    this.pilot.rotation.y = 0.3;
    for (const m of A.findMat(this.pilot, 'Alien_Helmet')) m.color.set('#ff2a8a');
    this.tilt.add(this.pilot);
    this.pilotHead = this.pilot.getObjectByName('Alien_Head');
    this.pilotArmL = this.pilot.getObjectByName('Alien_ArmL');
    this.pilotArmR = this.pilot.getObjectByName('Alien_ArmR');
    this.beam = makeBeam(g, '#5aff9a');
    this.root.add(this.beam);
    // under-glow sprite (a real light would change the light count and force
    // every material in the scene to recompile)
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.bg.glowTex, color: '#5aff9a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.glow.scale.set(9, 4, 1);
    this.glow.position.y = -0.9;
    this.root.add(this.glow);
    g.scene.add(this.root);
    this.root.position.set(this.x, this.y, 0);
  }

  hitTest(x, y, r) {
    if (this.state !== 'fight') return false;
    const ex = (x - this.x) / (3.0 + r), ey = (y - this.y) / (1.0 + r);
    return ex * ex + ey * ey < 1;
  }

  damage(n, x, y, src) {
    const g = this.g;
    if (this.state !== 'fight') return;
    if (src === 'egg') {
      if (this.invul > 0) return;
      this.invul = 0.25;
      g.sfx.play('bosshit');
      g.fx.shake(0.6);
      g.hitstop(0.13);
      g.post.kick({ aberration: 0.02, flash: 0.2, bloom: 0.8, color: '#ffffff' });
      g.fx.sparks(x, y, '#ffe066', 28, 1.5);
      g.fx.ring(x, y, '#ffffff', 5, 0.45, 1.3);
      g.fx.text('-' + Math.round(n) + '!', x, y + 1, 'big pink', 1.0);
      g.cameraPunch(0.8);
      this.flash = 1;
      this.tilt.rotation.z += (x < this.x ? -1 : 1) * 0.35;
    } else {
      g.sfx.play('hit', { stage: 1 });
      g.fx.sparks(x, y, '#ffffff', 5, 0.6);
      this.flash = Math.max(this.flash, 0.4);
    }
    this.hp = Math.max(0, this.hp - n);
    g.hud.boss(this.hp / this.maxHp);
    if (this.hp <= 0) return this.die();
    if (this.phase === 1 && this.hp < this.maxHp * 0.5) {
      this.phase = 2;
      g.fx.text('ENRAGED!', this.x, this.y + 2, 'big pink', 1.4);
      g.sfx.play('hurry');
      for (const m of this.lightMats) { m.color.set('#ff2a2a'); m.emissive.set('#ff2a2a'); m.userData.baseEmissive.set('#ff2a2a'); }
      this.glow.material.color.set('#ff3a5a');
      this.beam.material.color.set('#ff4a6a');
    }
  }

  die() {
    const g = this.g;
    this.state = 'dying';
    this.dieT = 0;
    this.beam.visible = false;
    g.sfx.play('explode', { dur: 1.5 });
    g.slowmo(0.25, 1.4);
    g.focusOn(this.x, this.y, 2.2);
    g.post.kick({ flash: 0.7, radial: 0.35, aberration: 0.04 });
    g.fx.text('K.O.!', this.x, this.y + 2, 'big gold', 2.0);
    g.fx.hc('Explosion_02', this.x, this.y, { scale: 0.6 });
    for (const e of g.enemies) if (e.alive && e.state !== 'spawn') e.killBy(e.x > this.x ? 1 : -1, 1);
    for (const h of g.hazards) h.destroy && h.destroy(false);
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt * 4);
    this.invul -= dt;
    if (this.state === 'enter') {
      this.y = damp(this.y, 10.9, 1.4, dt);
      if (Math.random() < dt * 8) g.fx.shake(0.05);
      if (this.y < 11.2) { this.state = 'fight'; g.hud.boss(1); }
    } else if (this.state === 'fight') {
      this._fight(dt);
    } else if (this.state === 'dying') {
      this.dieT += dt;
      this.y -= dt * 1.2;
      this.tilt.rotation.z = Math.sin(this.t * 30) * 0.15 + this.dieT * 0.4;
      if (Math.random() < dt * 14) {
        const ex = this.x + rand(-2.5, 2.5), ey = this.y + rand(-0.8, 0.8);
        g.fx.burst(ex, ey, { count: 16, colors: ['#ffffff', '#ffd23a', '#ff6a00'], speed: [3, 9], size: [0.5, 1.1], life: [0.3, 0.6] });
        g.fx.smoke(ex, ey, 3, '#3a3040', 1, [0.8, 1.4]);
        g.fx.ring(ex, ey, '#ffb000', 2.5, 0.3);
        g.sfx.play('kill', { combo: 1 + ((Math.random() * 8) | 0) });
        g.fx.shake(0.3);
      }
      if (this.dieT > 3.0) {
        g.fx.burst(this.x, this.y, { count: 120, colors: ['#ffffff', '#ffd23a', '#ff6a00', '#ff3fa0', '#5aff9a'], speed: [6, 22], size: [0.5, 1.4], life: [0.6, 1.4], drag: 1.5 });
        g.fx.confetti(this.x, this.y, 140, 1.4);
        g.fx.shell(this.x, this.y, 40, 2);
        g.fx.ring(this.x, this.y, '#ffffff', 14, 0.8, 1.2);
        g.fx.ring(this.x, this.y, '#ffd23a', 9, 0.6, 1.6);
        g.fx.shake(1.2);
        g.post.kick({ flash: 1, radial: 0.4, aberration: 0.05, bloom: 1.5 });
        g.sfx.play('explode', { dur: 2.2 });
        for (let i = 0; i < 30; i++) g.dropLoot(this.x + rand(-2, 2), this.y, 'coin');
        this.remove();
        g.onBossDefeated();
        return false;
      }
    }
    // presentation
    this.root.position.set(this.x, this.y + Math.sin(this.t * 1.6) * 0.15, 0);
    this.tilt.rotation.z = damp(this.tilt.rotation.z, clamp(-(this.targetX - this.x) * 0.05, -0.25, 0.25), 3, dt);
    if (this.lights) this.lights.rotation.y = this.t * (this.phase === 2 ? 6 : 3);
    this.pilotHead.rotation.z = Math.sin(this.t * 3) * 0.1;
    this.pilotArmL.rotation.z = 1.2 + Math.sin(this.t * 8) * 0.3;
    this.pilotArmR.rotation.z = 1.2 + Math.sin(this.t * 8 + 2) * 0.3;
    this.pilot.rotation.y = p.x > this.x ? -0.5 : Math.PI + 0.5;
    A.setFlash(this.ufo, this.flash);
    A.setFlash(this.pilot, this.flash);
    this.glow.material.opacity = 0.7 + Math.sin(this.t * 6) * 0.2;
    return true;
  }

  _fight(dt) {
    const g = this.g, p = g.player;
    const fast = this.phase === 2 ? 1.45 : 1;
    // cruising
    if (!this.atk || this.atk === 'volley' || this.atk === 'drop') {
      this.targetX = Math.sin(this.t * 0.45 * fast) * 6.3;
    }
    this.x = damp(this.x, this.targetX, this.atk === 'beam' ? 3.5 : 1.3, dt);
    this.y = damp(this.y, this.swoop > 0 ? 4.7 : 10.9, 1.8, dt);
    if (this.swoop > 0) {
      this.swoop -= dt;
      this.targetX = clamp(this.targetX + Math.sign(p.x - this.targetX) * dt * 2.5, -6.5, 6.5);
      if (Math.random() < dt * 10) g.fx.dust(this.x + rand(-2, 2), Math.max(0, this.y - 4.5), 1);
    }
    // contact damage
    if (p.state === 'alive') {
      const ex = (p.cx - this.x) / 2.6, ey = (p.cy - this.y) / 1.0;
      if (ex * ex + ey * ey < 1) p.hurt(this.x);
    }
    // attack scheduler
    this.atkT -= dt;
    if (!this.atk && this.atkT <= 0) {
      const seq = ['drop', 'volley', 'beam', 'swoop', 'volley', 'drop', 'beam'];
      this.atk = seq[this.pattern++ % seq.length];
      this.atkStep = 0;
      this.atkClock = 0;
    }
    if (!this.atk) return;
    this.atkClock += dt;
    const c = this.atkClock;
    switch (this.atk) {
      case 'drop': {
        const alive = g.enemies.filter((e) => e.alive).length;
        const max = this.phase === 2 ? 4 : 3;
        if (alive < max) {
          const types = ['basic', 'shooter'];
          const e = new Enemy(g, types[(Math.random() * (this.phase === 2 ? 2 : 1)) | 0], this.x, this.y - 1.2, { dropIn: true });
          e.vy = 3; e.vx = rand(-3, 3);
          g.enemies.push(e);
          g.sfx.play('teleport');
          g.fx.ring(this.x, this.y - 1, '#5aff9a', 2.5, 0.3);
          this.beam.visible = true;
          this.flashBeam = 0.3;
        }
        this._end(1.6);
        break;
      }
      case 'volley': {
        const n = this.phase === 2 ? 3 : 2;
        const interval = 0.55;
        if (this.atkStep < n && c > this.atkStep * interval + 0.4) {
          const k = this.phase === 2 ? 7 : 5;
          for (let i = 0; i < k; i++) {
            const a = -Math.PI / 2 + (i / (k - 1) - 0.5) * 2.2 + (this.atkStep % 2) * 0.12;
            g.hazards.push(new Plasma(g, this.x, this.y - 0.8, Math.cos(a) * 6.2, Math.sin(a) * 6.2, this.phase === 2 ? '#ff3a5a' : '#ff3fd0'));
          }
          g.sfx.play('laser');
          g.fx.ring(this.x, this.y - 0.8, '#ff8ae0', 2, 0.25);
          this.atkStep++;
        }
        if (c > n * interval + 0.8) this._end(1.4);
        break;
      }
      case 'beam': {
        if (this.atkStep === 0) {
          this.targetX = clamp(p.x, -7, 7);
          if (c > 0.8) { this.atkStep = 1; g.sfx.play('charge', { dur: 0.9 }); }
        } else if (this.atkStep === 1) {
          if (c > 1.7) { this.atkStep = 2; g.sfx.play('beam'); g.fx.shake(0.35); }
        } else if (this.atkStep === 2) {
          if (this.phase === 2) this.targetX = clamp(this.targetX + Math.sign(p.x - this.targetX) * dt * 3, -7, 7);
          if (p.state === 'alive' && Math.abs(p.x - this.x) < 1.25 && p.y < this.y) p.hurt(this.x);
          if (Math.random() < 0.8) g.fx.sparks(this.x + rand(-1.2, 1.2), 0.1, this.phase === 2 ? '#ff4a6a' : '#5aff9a', 2);
          if (c > 2.8) this._end(1.2);
        }
        break;
      }
      case 'swoop': {
        if (this.atkStep === 0) { this.swoop = 3.6; this.atkStep = 1; g.fx.text('INCOMING!', this.x, this.y - 1.5, 'pink', 1); g.sfx.play('hurry'); }
        if (this.swoop <= 0) this._end(1.0);
        break;
      }
    }
    // beam visual
    const b = this.beam;
    const len = this.y - 0.6;
    b.position.y = -0.6;
    if (this.atk === 'beam' && this.atkStep === 1) {
      b.visible = true; b.scale.set(0.14, len, 0.14); b.material.opacity = 0.4 + Math.sin(this.t * 50) * 0.4;
    } else if (this.atk === 'beam' && this.atkStep === 2) {
      b.visible = true; b.scale.set(1.25 + Math.sin(this.t * 40) * 0.1, len, 1.25); b.material.opacity = 0.9;
    } else if (this.flashBeam > 0) {
      this.flashBeam -= dt;
      b.visible = true; b.scale.set(0.8, 2, 0.8); b.material.opacity = this.flashBeam * 2;
    } else b.visible = false;
  }

  _end(cool) {
    this.atk = null;
    this.atkT = cool / (this.phase === 2 ? 1.4 : 1);
  }

  remove() {
    this.dead = true;
    this.g.scene.remove(this.root);
  }
}
