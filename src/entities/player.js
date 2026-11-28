import * as THREE from 'three';
import { sagAt } from '../world/bridge.js';
import * as A from '../assets.js';
import { stepBody, approach, rand, damp } from './physics.js';
import { Shot } from './shot.js';
import { purpleDino } from './dinoskin.js';
import { addRim, addOutline, RIM, OUTLINE } from './rim.js';

import { DinoFace } from './dinoface.js';
import { SETTINGS } from '../settings.js';
import { TailTrail, PowerAura } from './herofx.js';

const RED = new THREE.Color(1, 0.15, 0.2);
const _hq = new THREE.Quaternion(), _hr = new THREE.Quaternion(), _hi = new THREE.Quaternion(), _hpq = new THREE.Quaternion(), _hpqi = new THREE.Quaternion();
const _hf = new THREE.Vector3(), _ht = new THREE.Vector3(), _hp = new THREE.Vector3();
// the rigged dino faces +Z; turn it to face along X with a three-quarter look at the camera.
// Some clips turn his head off-centre (the idle ~0.34 rad towards +X, the jump a little; running and
// falling look straight ahead), so the left yaw adds that twice to mirror the right-facing look.
// It is blended by the current move weights, so running left still faces left.
const FACE_R = Math.PI / 2 - 0.5;
const FACE_L = -FACE_R;
const HEAD_TWIST = { idle: 0.34, rise: 0.1 }; // others 0
// idle arms: upper arms down by his sides, elbows bent so the fists sit forward at his waist
// (directions in the dino's own space: +X his left, +Y up, +Z forward; mirrored for the right arm)
const ARM_UP = new THREE.Vector3(0.65, -0.75, -0.1), ARM_FORE = new THREE.Vector3(0.45, -0.35, 0.8);
// idle hands: loose fists (finger joints curl about their local X, the thumb tucks in about Z)
const FIST_CURL = 1.3, THUMB_TUCK = -1.0;
const _av = new THREE.Vector3(), _aw = new THREE.Vector3(), _at = new THREE.Vector3(), _amq = new THREE.Quaternion();
const _Z = new THREE.Vector3(0, 0, 1);
import { CHAR_SCALE } from '../world/frame.js';
const DINO_SCALE = 0.4 * CHAR_SCALE;
// clip segments (seconds) used for each move
const CLIP = {
  idle: 'Dragon_Idle_TK02', run: 'ANM_WalkTK02', rise: 'ANM_Jump', fall: 'ANM_Dropping Down_tk03',
  land: 'ANM_Dropping Down_tk03', spin: 'Spinning Jump', kick: 'TailWhip', throw: 'ANM_Throw',
};
const THROW_T = 0.3, KICK_T = 0.42, LAND_T = 0.3; // about 3.3 throws a second (5.0: 3, early 5.1: 4); RAPID doubles it
// 5.1 feel, tuned for casual players: near-instant starts and stops on the ground, a bit more air
// steering than 5.0 (but not twitchy on a thumb stick), and 5.0's gentler, more forgiving jump
const SNAP = { speed: 6.8, speedFast: 9.2, accel: 220, airAccel: 75, jumpV: 16.6, riseG: 42, fallG: 42, maxFall: 22 };
// bones the throw overlay drives (upper body), so the legs keep running / jumping underneath
const UPPER = /^(Spine2|Spine3|Spine4|Neck|Head|Left(UpperArm|Arm|Hand|Index|Middle|Pinky|Thumb)|Right(UpperArm|Arm|Hand|Index|Middle|Pinky|Thumb))/;

const DOWN_HOLD = 0.3; // seconds of holding down (standing still) before the dino drops through a ledge on its own

export const POWER_INFO = {
  speed: { label: 'SPEED', color: '#ff4f7a' },
  power: { label: 'MEGA EGG', color: '#3ad8ff' },
  rapid: { label: 'RAPID', color: '#ffd23a' },
  slow: { label: 'SLOW-MO', color: '#4fd8ff' },
};
// how long each power-up lasts (seconds)
export const POWER_TIME = { speed: 15, power: 15, rapid: 15, slow: 8 };
// power-up icons (painted art), also used on the HUD
export const POWER_ICON = { speed: 'assets/ui/pu_speed.webp', power: 'assets/ui/pu_mega.webp', rapid: 'assets/ui/pu_rapid.webp', slow: 'assets/ui/pu_slow.webp', heart: 'assets/ui/pu_heart.webp' };

export class Player {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group();
    this.pivot = new THREE.Group();
    this.model = A.cloneUnique('DinoHD');
    this.model.scale.setScalar(DINO_SCALE);
    purpleDino(this.model);
    addRim(this.model, RIM.hero); // a soft glowing edge...
    // 5.5: a subtle outline: half as thick, and a deep purple instead of near-black, so it frames him without
    // breaking up his colour
    addOutline(this.model, { rel: OUTLINE.hero, color: OUTLINE.heroColor, only: ['Skin', 'Horns_claws', 'gloves', 'Scales'] }); // ...and the thickest outline: the hero always stands out
    this.pivot.add(this.model);
    this.root.add(this.pivot);
    game.scene.add(this.root);
    this._initAnim();
    this.trail = new TailTrail(game.scene, this.model);   // motion blur on the tail whip
    this.aura = new PowerAura(game, this.root, this.model);          // power-up aura for its whole duration
    this.hw = 0.38;
    this.h = 1.3;
    this.hearts = 3;
    this.maxHearts = 3;
    this.powers = { speed: 0, power: 0, rapid: 0, slow: 0 };
    this.spawn(0, 0);
  }

  spawn(x, y) {
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.facing = 1; this.yaw = FACE_R;
    this.grounded = true; this.groundSeg = null;
    this.state = 'alive';
    this.invuln = 2.0;
    this.fireCd = 0; this.coyote = 0; this.jumpBuf = 0; this.dropTimer = 0; this.stillT = 0;
    this.shootAnim = 0; this.kickAnim = 0; this.hurtFlash = 0;
    this.throwT = 0; this.kickT = 0; this.landT = 0; this.airT = 0; this.spinT = 0;
    this.sq = 0; this.sqV = 0; this.phase = 0; this.t = 0;
    this.pushing = 0; this.bounced = false;
    this.root.visible = true;
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(x, y, 0);
    this.pivot.scale.setScalar(1);
  }

  get cx() { return this.x; }
  get cy() { return this.y + this.h * 0.5; }

  update(dt, input) {
    const g = this.game;
    this.t += dt;
    if (this.state === 'dead') return this._updateDead(dt);
    if (this.state === 'frozen') { this._animate(dt); this._sync(); return; }

    for (const k in this.powers) {
      if (this.powers[k] > 0) {
        this.powers[k] -= dt;
        if (this.powers[k] <= 0) { this.powers[k] = 0; g.hud.powerups(this.powers); }
      }
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.fireCd -= dt;
    this.jumpBuf -= dt;
    this.dropTimer -= dt;
    this.shootAnim = Math.max(0, this.shootAnim - dt);
    this.kickAnim = Math.max(0, this.kickAnim - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);

    const ax = input ? input.axisX() : 0;
    const speed = this.powers.speed > 0 ? SNAP.speedFast : SNAP.speed;
    let target = ax * speed;
    if (this.pushing > 0) { target = ax * 2.6; this.pushing -= dt; }
    const accel = this.grounded ? SNAP.accel : SNAP.airAccel;
    this.vx = approach(this.vx, target, accel * dt);
    if (ax) this.facing = ax > 0 ? 1 : -1;
    // how long the dino has been standing still on the ground (dropping through a ledge needs a proper stop)
    this.stillT = this.grounded && !ax && Math.abs(this.vx) < 0.4 ? this.stillT + dt : 0;

    if (input) {
      // drop through a ledge: only when standing still (stopped for a moment, not just let go of the
      // run), never through stone (not off the top of a wall, nor through a ledge with a wall right under the feet)
      const downOnly = input.down('down') && !input.down('left') && !input.down('right');
      const canDrop = () => downOnly && this.grounded && this.stillT >= 0.1 && this.groundSeg && !this.groundSeg.floor
        && !this.groundSeg.pillar && !g.level.wallAt(this.x, this.y - 0.35, this.hw * 0.7) && !g.level.wallAt(this.x, this.y - 1.2, this.hw * 0.7);
      const drop = () => { this.dropTimer = 0.22; this.y -= 0.02; this.vy = -2; this.downT = 0; g.fx.dust(this.x, this.y, 5); };
      // holding down on its own for a moment also drops (a quick slip of the thumb never does)
      this.downT = downOnly && this.grounded && this.stillT >= 0.1 ? (this.downT || 0) + dt : 0;
      if (this.downT >= DOWN_HOLD && this.dropTimer <= 0 && canDrop()) drop();
      // Quick drop (Options): one tap of DOWN is enough. The tap is remembered for a moment, so a quick
      // tap that ends before he has fully stopped still counts.
      if (SETTINGS.controls && SETTINGS.controls.quickDrop) {
        this.downTap = input.pressed('down') && !input.down('left') && !input.down('right') && Math.abs(this.vx) < 1.5 ? 0.25 : Math.max(0, (this.downTap || 0) - dt);
        if (this.downTap > 0 && this.dropTimer <= 0 && this.grounded && this.stillT >= 0.1 && this.groundSeg && !this.groundSeg.floor && !this.groundSeg.pillar
          && !g.level.wallAt(this.x, this.y - 0.35, this.hw * 0.7) && !g.level.wallAt(this.x, this.y - 1.2, this.hw * 0.7)) { this.downTap = 0; drop(); }
      }
      if (input.pressed('jump')) this.jumpBuf = 0.13;
      if (this.jumpBuf > 0 && (this.grounded || this.coyote > 0)) {
        this.jumpBuf = 0;
        this.coyote = 0;
        // down + jump drops at once; down + jump while running or still sliding is a normal jump
        if (canDrop()) drop();
        else {
          this.vy = SNAP.jumpV;
          this.bounced = false;
          this.sq = 0.28; this.sqV = 0;
          g.sfx.play('jump');
          if (this.face && this.face.react !== 'hurt' && this.face.react !== 'happy') this.face.trigger('jump', 0.1); // a quick "hup!" (closed again well before the top of the jump)
          if (!g.fx.hc('Dust_Jump_01', this.x, this.y, { scale: 0.17 })) {
            g.fx.dust(this.x, this.y, 6);
            g.fx.ring(this.x, this.y + 0.05, '#ffffff', 1.2, 0.25, 1.5);
          }
        }
      }
      if (input.released('jump') && this.vy > 4 && !this.bounced) this.vy *= 0.5;
      if (input.down('fire') && this.fireCd <= 0) this.fire();
    }

    const res = stepBody(this, g.level, dt, { ignorePlatforms: this.dropTimer > 0, gravity: this.vy > 0 ? SNAP.riseG : SNAP.fallG, maxFall: SNAP.maxFall });
    if (res.landed) {
      const imp = Math.min(1, -res.landV / 20);
      this.sq = -0.12 - imp * 0.25; this.sqV = 0;
      if (imp > 0.2) this.landT = LAND_T;
      if (imp > 0.35) {
        if (!(imp > 0.6 && g.fx.hc('Dust_FloorHit_01', this.x, this.y, { scale: 0.1 + imp * 0.08 }))) g.fx.dust(this.x, this.y, 6 + imp * 8);
        g.sfx.play('land');
        if (imp > 0.8) g.fx.shake(0.12);
      }
      this.bounced = false;
    }
    this.coyote = this.grounded ? 0.1 : this.coyote - dt;

    // running dust
    if (this.grounded && Math.abs(this.vx) > 4 && Math.random() < dt * 14) g.fx.dust(this.x - this.facing * 0.2, this.y, 1, -this.facing);

    this._animate(dt);
    this._sync();
  }

  /**
   * Touch: a sideways swipe anywhere on the screen rolls a captured egg the dino is next to,
   * in the swipe's direction (he turns to face it). Does nothing if no egg is in reach.
   */
  swipeKick(dir) {
    if (this.state !== 'alive') return false;
    const g = this.game;
    let best = null, bd = 1.8;
    for (const e of g.enemies) {
      if (e.state !== 'egg' || Math.abs(e.y - this.y) > 0.7) continue;
      const dx = e.x - this.x;
      // on the swipe side, or right on top of him
      if (Math.sign(dx) !== dir && Math.abs(dx) > 0.4) continue;
      if (Math.abs(dx) < bd) { bd = Math.abs(dx); best = e; }
    }
    if (!best) return false;
    this.facing = dir;
    best.kick(dir, this);
    this.fireCd = 0.2;
    this.kickAnim = 0.25;
    this.kickT = KICK_T;
    this.vx -= dir * 3;
    return true;
  }

  fire() {
    const g = this.game;
    // kick a fully encased egg that is right in front of us
    for (const e of g.enemies) {
      if (e.state !== 'egg') continue;
      const dx = e.x - this.x;
      if (Math.abs(e.y - this.y) < 0.7 && Math.abs(dx) < 1.35 && (Math.sign(dx) === this.facing || Math.abs(dx) < 0.4)) {
        e.kick(this.facing, this);
        this.fireCd = 0.2;
        this.kickAnim = 0.25;
        this.kickT = KICK_T;
        this.vx -= this.facing * 3;
        return;
      }
    }
    const rapid = this.powers.rapid > 0;
    const mega = this.powers.power > 0;
    // one egg per throw animation: the next throw is allowed when this one has played out
    // (Rapid plays the throw twice as fast, so it fires twice as often)
    this.throwDur = rapid ? THROW_T * 0.5 : THROW_T;
    this.fireCd = this.throwDur;
    this.shootAnim = 0.16;
    this.throwT = this.throwDur;
    if (this.grounded) { this.sq = Math.min(this.sq, -0.09); this.sqV = 2.2; } // a quick squash into the throw, springing back up
    const x = this.x + this.facing * 0.7;
    const y = this.y + 1.05;
    g.shots.push(new Shot(g, x, y, this.facing, mega ? 2 : 1, mega ? 0.62 : 0.4, this.vx));
    g.sfx.play('shoot');
    g.fx.burst(x, y, { count: 5, color: '#ffffff', speed: [1, 3], size: [0.15, 0.3], life: [0.15, 0.3], angle: this.facing > 0 ? 0 : Math.PI, spread: 1.2 });
  }

  hurt(fromX) {
    const g = this.game;
    if (this.invuln > 0 || this.state !== 'alive') return;
    this.hearts--;
    g.hud.hearts(this.hearts, this.maxHearts);
    const dir = this.x >= fromX ? 1 : -1;
    this.vx = dir * 9;
    this.vy = 10;
    this.invuln = 1.7;
    this.hurtFlash = 1;
    this.face.trigger('hurt', 0.8);
    g.sfx.play('hurt');
    g.fx.shake(0.45);
    g.hitstop(0.12);
    g.post.kick({ aberration: 0.018, flash: 0.25, color: '#ff3050' });
    g.fx.stars(this.x, this.y + 0.8, 10, ['#ff6a8a', '#ffffff', '#ffd23a']);
    g.fx.hc('Hit_03', this.x, this.y + 0.8, { scale: 0.35, tint: [1, 0.55, 0.65] });
    g.fx.text('OUCH!', this.x, this.y + 1.4, 'pink', 0.8);
    if (this.hearts <= 0) this.die(dir);
  }

  die(dir) {
    const g = this.game;
    this.state = 'dead';
    this.deadT = 0;
    this.vx = dir * 7;
    this.vy = 18;
    g.sfx.play('explode', { dur: 0.6 });
    g.fx.shake(0.8);
    g.hitstop(0.25);
    g.post.kick({ flash: 0.6, radial: 0.25, aberration: 0.03, color: '#ffffff' });
    g.onPlayerDown();
  }

  _updateDead(dt) {
    this.deadT += dt;
    this.vy -= 30 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.root.position.set(this.x, this.y, Math.min(8, this.deadT * 6));
    this.root.rotation.z += dt * 14;
    this.root.rotation.y += dt * 6;
    if (Math.random() < dt * 30) this.game.fx.stars(this.x, this.y + 0.5, 1);
    if (this.deadT > 1.6) this.root.visible = false;
  }

  bounceOff(dir) {
    // launched by a rolling egg: harmless, fun - a small hop that peaks ~1 unit up
    // (v^2 / 2g = 9.2^2 / 84), well short of the ledge above (3 units up)
    this.vy = 9.2;
    this.vx = dir * 6;
    this.bounced = true;
    this.spinT = 0;
    this.sq = 0.35;
    this.game.sfx.play('whee');
    this.game.fx.text('WHEE!', this.x, this.y + 1.5, 'cyan', 0.7);
  }

  addPower(kind) {
    this.powers[kind] = POWER_TIME[kind] || 15;
    this.game.hud.powerups(this.powers);
  }

  _initAnim() {
    const byName = {};
    for (const c of A.clips('DinoHD')) byName[c.name] = c;
    this.mixer = new THREE.AnimationMixer(this.model);
    this.acts = {};
    this.w = {};
    for (const [k, name] of Object.entries(CLIP)) {
      let clip = byName[name];
      if (!clip) continue;
      if (k === 'throw') clip = new THREE.AnimationClip('throwUpper', clip.duration, clip.tracks.filter((t) => UPPER.test(t.name)));
      // each move gets its own action (land and fall share a clip, so clone it for an independent time)
      const a = this.mixer.clipAction(k === 'land' ? clip.clone() : clip);
      a.play();
      a.timeScale = 0; // times are driven by hand, per move segment
      a.setEffectiveWeight(0);
      this.acts[k] = a;
      this.w[k] = 0;
    }
    this.clipT = { idle: 0, run: 0 };
    // idle: calm breathing most of the time; the look-around plays now and then, after a wait
    this.idleT = 0; this.lookT = 0; this.nextLook = rand(4, 7);
    // during the idle look-around the head turns toward the camera (the player)
    this.head = this.model.getObjectByName('Head');
    this.arms = [['Left', 1], ['Right', -1]].map(([side, k]) => {
      const up = this.model.getObjectByName(side + 'UpperArm'), fore = this.model.getObjectByName(side + 'Arm'), hand = this.model.getObjectByName(side + 'Hand');
      return up && fore && hand && { up, fore, hand, k, upClean: up.quaternion.clone(), foreClean: fore.quaternion.clone() };
    }).filter(Boolean);
    this.armW = 0;
    this.fingers = [];
    this.model.traverse((o) => { if (o.isBone && /^(Left|Right)(Index|Middle|Pinky|Thumb)\d$/.test(o.name)) this.fingers.push({ bone: o, thumb: o.name.includes('Thumb'), clean: o.quaternion.clone() }); });
    this.face = new DinoFace(this.model); // eyelids, gaze, brows, irises (see dinoface.js)
    if (this.head) {
      this.model.updateMatrixWorld(true);
      const hq = this.head.getWorldQuaternion(new THREE.Quaternion());
      const mq = this.model.getWorldQuaternion(new THREE.Quaternion());
      this.headFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(mq).applyQuaternion(hq.invert()).normalize();
      this.headClean = this.head.quaternion.clone();
      this.headLook = 0;
    }
  }

  _animate(dt) {
    const t = this.t;
    // facing turn (fast, Smash-style), swinging round through the camera
    let tw = 0;
    for (const k in HEAD_TWIST) tw += (this.w[k] || 0) * HEAD_TWIST[k];
    // running: turn fully side-on so his head points straight along the run
    const side = (this.w.run || 0) * (Math.PI / 2 - FACE_R);
    const targetYaw = this.facing > 0 ? FACE_R + side : FACE_L - 2 * tw - side;
    this.yaw = damp(this.yaw, targetYaw, 16, dt);
    this.model.rotation.y = this.yaw;

    // squash & stretch spring
    this.sqV += (-260 * this.sq - 16 * this.sqV) * dt;
    this.sq += this.sqV * dt;
    const sy = 1 + this.sq;
    const sxz = 1 / Math.sqrt(Math.max(0.3, sy));
    this.pivot.scale.set(sxz, sy, sxz);

    const speed = Math.abs(this.vx);
    const running = this.grounded && speed > 0.6;
    this.throwT = Math.max(0, this.throwT - dt);
    this.kickT = Math.max(0, this.kickT - dt);
    this.landT = this.grounded && !running ? Math.max(0, this.landT - dt) : 0;
    this.airT = this.grounded ? 0 : this.airT + dt;
    if (this.bounced) this.spinT += dt;

    // the base move: exactly one of these is the target, and weights ease between them (sum stays 1)
    let base;
    if (this.state === 'frozen') base = 'idle';
    else if (!this.grounded) base = this.bounced ? 'spin' : this.vy > 1.5 ? 'rise' : 'fall';
    else if (running) base = 'run';
    else if (this.landT > 0) base = 'land';
    else base = 'idle';
    const A_ = this.acts, W = this.w;
    const ease = (k, target, rate) => { W[k] = damp(W[k], target, rate, dt); A_[k].setEffectiveWeight(W[k]); };
    for (const k of ['idle', 'run', 'rise', 'fall', 'land', 'spin']) if (A_[k]) ease(k, k === base ? 1 : 0, base === 'land' || W.land > 0.5 ? 22 : 13);
    // overlays: the throw drives the upper body only, the tail whip the whole body
    ease('throw', this.throwT > 0 ? 5 : 0, this.throwT > 0 ? 40 : 14);
    ease('kick', this.kickT > 0 ? 8 : 0, this.kickT > 0 ? 40 : 12);

    // clip times
    const dur = (k) => A_[k].getClip().duration;
    if (base === 'idle' && this.state !== 'dead') this.idleT += dt; else { this.idleT = 0; this.lookT = 0; this.nextLook = rand(4, 7); }
    if (this.lookT > 0) {
      // the look-around: one pass through the idle clip, a little slower than authored
      this.lookT += dt;
      this.clipT.idle = Math.min(dur('idle'), this.lookT / 1.15);
      if (this.lookT / 1.15 >= dur('idle')) { this.lookT = 0; this.nextLook = this.idleT + rand(4, 7); }
    } else if (this.idleT > this.nextLook) {
      this.lookT = 1e-4;
    } else {
      // calm breathing: rock gently through the neutral start of the clip
      this.clipT.idle = 0.11 + Math.sin(t * 1.7) * 0.1;
    }
    this.clipT.run = (this.clipT.run + dt * Math.min(1.9, Math.max(0.7, speed / 4.2))) % dur('run');
    A_.idle.time = this.clipT.idle;
    A_.run.time = this.clipT.run;
    A_.rise.time = 0.45 + Math.min(1, this.airT / 0.4) * 0.28;          // tucked, rising
    A_.fall.time = 0.14 + Math.sin(t * 7) * 0.06;                       // arms up, falling
    A_.land.time = 0.42 + (1 - this.landT / LAND_T) * 0.36;             // touch-down crouch and recover
    A_.spin.time = 0.3 + Math.min(1, this.spinT / 0.85) * 0.85;         // somersault while launched
    A_.throw.time = 0.4 + (1 - this.throwT / (this.throwDur || THROW_T)) * 0.65;           // wind-up, release, follow-through
    A_.kick.time = 0.3 + (1 - this.kickT / KICK_T) * 0.65;              // spin round and lash the tail
    // the head is tweaked after the animation, so put back its clean animated pose first (a paused
    // clip is not re-applied by the mixer, and the tweak would otherwise pile up frame after frame)
    if (this.head) this.head.quaternion.copy(this.headClean);
    this.face.restore();
    for (const a of this.arms) { a.up.quaternion.copy(a.upClean); a.fore.quaternion.copy(a.foreClean); }
    for (const f of this.fingers) f.bone.quaternion.copy(f.clean);
    this.mixer.update(0);
    for (const a of this.arms) { a.upClean.copy(a.up.quaternion); a.foreClean.copy(a.fore.quaternion); }
    for (const f of this.fingers) f.clean.copy(f.bone.quaternion);
    this.face.capture();
    if (this.head) { this.headClean.copy(this.head.quaternion); this._lookAtCamera(dt); }
    this._idleArms(dt);
    this._actionPose(dt, speed);
    this.face.update(dt, this._mood());

    this.trail.update(dt, this.kickT > 0 && this.state !== 'dead');
    const sheen = this.aura.update(dt, this.state === 'dead' ? {} : this.powers, POWER_INFO, this.x, this.y);
    if (this.hurtFlash > 0 || !sheen) A.setFlash(this.model, Math.max(this.hurtFlash, 0), RED);
    else A.setFlash(this.model, sheen.amount, sheen.color);
  }

  /**
   * Standing still, the arms hang relaxed by his sides with loose fists and a gentle sway,
   * instead of the clip's arms held out from the body. Blends out for running, jumps, throws and kicks.
   */
  _idleArms(dt) {
    const on = this.state !== 'dead' && this.throwT <= 0 && this.kickT <= 0 ? (this.w.idle || 0) : 0;
    this.armW = damp(this.armW, on, 10, dt);
    if (this.armW < 0.01 || !this.arms.length) return;
    for (const f of this.fingers) {
      if (f.thumb) f.bone.rotateZ(THUMB_TUCK * this.armW); else f.bone.rotateX(FIST_CURL * this.armW);
    }

    this.model.updateMatrixWorld(true);
    this.model.getWorldQuaternion(_amq);
    for (const a of this.arms) {
      // a gentle sway with his breathing, each arm a little out of step with the other
      const bob = Math.sin(this.t * 1.7 + a.k * 0.7) * 0.06;
      for (const [bone, child, dir] of [[a.up, a.fore, ARM_UP], [a.fore, a.hand, ARM_FORE]]) {
        bone.updateMatrixWorld(true);
        const cur = child.getWorldPosition(_av).sub(bone.getWorldPosition(_aw)).normalize();
        const tgt = _at.set(dir.x * a.k, dir.y + (dir === ARM_FORE ? bob : 0), dir.z).normalize().applyQuaternion(_amq);
        _hr.setFromUnitVectors(cur, tgt).slerp(_hi.identity(), 1 - this.armW);
        bone.parent.getWorldQuaternion(_hpq);
        bone.quaternion.premultiply(_hpqi.copy(_hpq).invert().multiply(_hr).multiply(_hpq)).normalize();
      }
    }
  }

  /**
   * Extra life on top of the clips, in code:
   *  - running: a forward lean, a bounce in step with his feet and arms pumping opposite his legs
   *    (the run clip is a walk sped up, which read as gliding)
   *  - throwing: the throwing arm whips from behind his head out in front, the body leans into it
   */
  _actionPose(dt, speed) {
    const alive = this.state !== 'dead' && this.state !== 'frozen';
    const run = alive ? (this.w.run || 0) * Math.min(1, speed / 5) : 0;
    const k = this.throwT > 0 && alive ? 1 - this.throwT / (this.throwDur || THROW_T) : -1;
    const sm = (x) => x * x * (3 - 2 * x);
    // throw curve: 0..0.28 the arm whips forward and the body leans in, then everything settles
    const tLean = k < 0 ? 0 : k < 0.28 ? sm(k / 0.28) : 1 - sm((k - 0.28) / 0.72);
    this.leanR = damp(this.leanR || 0, 0.11 * run + 0.17 * tLean, 14, dt);
    this.pivot.rotation.z = -this.facing * this.leanR;
    if (!this.feet) this.feet = [this.model.getObjectByName('LeftFoot'), this.model.getObjectByName('RightFoot')];
    const [fl, fr] = this.feet;
    let bob = 0, stride = 0;
    if (run > 0.01 && fl && fr) {
      this.model.updateMatrixWorld(true);
      fl.getWorldPosition(_av); fr.getWorldPosition(_aw);
      bob = Math.min(1, Math.abs(_av.y - _aw.y) / 0.25);          // feet apart = mid-stride, body up
      stride = THREE.MathUtils.clamp(((_av.x - _aw.x) * this.facing) / 0.45, -1, 1); // + left foot ahead
      // footsteps: a foot that stops going down while it's the lower one has just touched the ground
      const fy = [_av.y, _aw.y];
      this.stepCd = Math.max(0, (this.stepCd || 0) - dt);
      if (this.footY && this.grounded && run > 0.3) {
        for (let i = 0; i < 2; i++) {
          const v = fy[i] - this.footY[i];
          if (this.footV[i] < -1e-4 && v >= 0 && fy[i] <= fy[1 - i] && this.stepCd <= 0) {
            const g = this.game, onBridge = this.groundSeg && this.groundSeg.floor && g.stage && g.stage.bridge !== false && Math.abs(this.x) < 3;
            g.sfx.play('step', { wood: onBridge, k: (this.stepN = (this.stepN || 0) + 1) % 2 });
            this.stepCd = 0.12;
          }
          this.footV[i] = v;
        }
      } else this.footV = [0, 0];
      this.footY = fy;
    }
    this.bobY = damp(this.bobY || 0, 0.07 * run * bob, 20, dt);
    this.pivot.position.y = this.bobY;
    if (!this.arms.length || (run < 0.01 && k < 0)) return;
    this.model.updateMatrixWorld(true);
    // the throwing arm: whichever is nearer the camera (the one you can see)
    let near = null;
    if (k >= 0) { let bz = -1e9; for (const a of this.arms) { const z = a.hand.getWorldPosition(_at).z; if (z > bz) { bz = z; near = a; } } }
    for (const a of this.arms) {
      // swing around the axis pointing at the camera (world Z): + moves the hand forward
      const left = a.k > 0;
      let up = -run * 0.75 * stride * (left ? 1 : -1);  // opposite to the leg on the same side
      let fore = run * 0.85;                            // elbows bent while pumping
      if (a === near) {
        const sw = k < 0.28 ? -1.5 + 2.4 * sm(k / 0.28) : 0.9 * (1 - sm((k - 0.28) / 0.72));
        up = up * (1 - Math.min(1, k * 4)) + sw;
        fore = fore * (1 - Math.min(1, k * 4)) + (k < 0.28 ? 0.9 * (1 - k / 0.28) : 0);
      }
      for (const [bone, ang] of [[a.up, up], [a.fore, fore]]) {
        if (Math.abs(ang) < 1e-3) continue;
        _hr.setFromAxisAngle(_Z, this.facing * ang);
        bone.parent.getWorldQuaternion(_hpq);
        bone.quaternion.premultiply(_hpqi.copy(_hpq).invert().multiply(_hr).multiply(_hpq)).normalize();
        bone.updateMatrixWorld(true);
      }
    }
  }

  /** What the face should be doing: where to look, and how he feels. */
  _mood() {
    const g = this.game;
    let best = null, bd = 7;
    if (g.enemies) for (const e of g.enemies) {
      if (!e.alive || e.state === 'spawn' || e.state === 'dying') continue; // not ones still warping in
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < bd) { bd = d; best = e; }
    }
    let look = null;
    if (best) {
      const dx = (best.x - this.x) * this.facing;
      look = { ahead: dx > 0 ? Math.min(1, dx / 2.5) : 0, up: (best.y - this.y) / 4 };
    } else if (!this.grounded) look = { ahead: 0.5, up: this.vy > 0 ? 0.6 : -0.6 };
    else if (Math.abs(this.vx) > 0.6) look = { ahead: 0.7, up: 0 };
    // a little hysteresis so the face doesn't flick between calm and determined as an alien
    // wanders around the edge of the range (and nothing until the level has started)
    const near = !!best && bd < (this.wasNear ? 4.2 : 3.2) && this.game.state === 'play';
    this.wasNear = near;
    // the mouth pops open just as each egg leaves (the first ~0.13 s of a throw, under half of a rapid-fire one), then shuts, even with THROW held
    const td = this.throwDur || THROW_T, throwPop = this.throwT > 0 && td - this.throwT < Math.min(0.13, td * 0.45);
    return { look, throwing: this.throwT > 0, throwPop, determined: this.kickT > 0 || near, alive: this.state !== 'dead' };
  }

  /** During the idle look-around only, the head turns (partly) toward the camera; otherwise it is left alone. */
  _lookAtCamera(dt) {
    const looking = this.lookT > 0 && this.state !== 'dead';
    this.headLook = damp(this.headLook, looking ? 0.7 : 0, 6, dt);
    if (this.headLook < 0.01) return;
    const h = this.head, cam = this.game.camera;
    this.model.updateMatrixWorld(true);
    const hq = h.getWorldQuaternion(_hq);
    const fwd = _hf.copy(this.headFwd).applyQuaternion(hq);
    const to = cam.getWorldPosition(_ht).sub(h.getWorldPosition(_hp)).normalize();
    _hr.setFromUnitVectors(fwd, to);
    // limit the turn so the neck never twists unnaturally, then take only part of it
    const ang = 2 * Math.acos(Math.min(1, Math.abs(_hr.w)));
    const k = this.headLook * Math.min(1, 1.1 / Math.max(ang, 1e-3));
    _hr.slerp(_hi.identity(), 1 - Math.min(1, k)).normalize();
    // world rotation -> head-local: local' = P^-1 * r * P * local
    h.parent.getWorldQuaternion(_hpq);
    h.quaternion.premultiply(_hpqi.copy(_hpq).invert().multiply(_hr).multiply(_hpq)).normalize();
  }

  _sync() {
    this.root.position.set(this.x, this.y - (this.y < 0.08 ? sagAt(this.x) : 0), 0);
    this.root.visible = this.invuln > 0 && this.state === 'alive' ? Math.floor(this.t * 16) % 2 === 0 || this.invuln > 1.9 : true;
  }
}
