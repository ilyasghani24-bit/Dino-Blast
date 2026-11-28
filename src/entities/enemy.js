import * as THREE from 'three';
import * as A from '../assets.js';
import { stepBody, rand, damp, clamp, GRAVITY } from './physics.js';
import { Plasma } from './shot.js';
import { patchEggMaterial } from './eggshell.js';
import { sagAt } from '../world/bridge.js';
import { ARENA } from '../world/level.js';
import { paintAlien } from './alienskin.js';
import { makeRayGun } from './raygun.js';
import { makeWristband } from './wristband.js';
import { SpinFX } from './spinfx.js';
import { PROFILES } from '../engine/perf.js';
import { addRim, addOutline, RIM, OUTLINE } from './rim.js';
import { rigE3, poseE3 } from './e3anim.js';
import { dressGorgo, loopableClips } from './boss1.js';
import { makeBlob, placeBlob } from './blobshadow.js';
import { LOW } from '../quality.js';
import { lightenModel } from '../engine/lod.js';

const _v = new THREE.Vector3();
const _p = new THREE.Vector3(), _e = new THREE.Vector3(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _pqi = new THREE.Quaternion();

/** Bend a bone chain (child first, e.g. [forearm, upper arm]) so `eff` reaches toward world point `target` (CCD IK). */
function reach(chain, eff, target, iters = 4, strength = 1) {
  for (let it = 0; it < iters; it++) {
    for (const bone of chain) {
      bone.getWorldPosition(_p);
      eff.getWorldPosition(_e);
      _a.subVectors(_e, _p); _b.subVectors(target, _p);
      if (_a.lengthSq() < 1e-8 || _b.lengthSq() < 1e-8) continue;
      _q.setFromUnitVectors(_a.normalize(), _b.normalize());
      if (strength < 1) _q.slerp(_pq.identity(), 1 - strength);
      // world-space rotation -> bone-local: local' = P^-1 * q * P * local
      bone.parent.getWorldQuaternion(_pq);
      _pqi.copy(_pq).invert();
      bone.quaternion.premultiply(_pqi.multiply(_q).multiply(_pq)).normalize();
      bone.updateWorldMatrix(false, true);
    }
  }
}

/**
 * Goop in an alien's own colour (its suit), for when it bursts: dark / mid / light hex strings for
 * the drawn particles, and fx = a recolour for the effects pack (dark -> dark, rest -> light,
 * the pack's second colour -> mid).
 */
function goopOf(hexc) {
  const n = parseInt(hexc.slice(1), 16), c = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  const mixw = (k) => c.map((v) => v + (1 - v) * k), mul = (k) => c.map((v) => v * k);
  const toHex = (a) => '#' + a.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
  const dark = mul(0.5), mid = c.map((v) => Math.min(1, v * 1.1)), light = mixw(0.5);
  // the death explosion: the alien's own colour, only a touch lighter and a little dimmed, so the
  // stacked (additive) particles add up to a vivid colour instead of blowing out to white
  const boom = mixw(0.12).map((v) => v * 0.78);
  return { dark: toHex(dark), mid: toHex(mid), light: toHex(light), fx: { dark, light, second: mid },
    boom: { dark, light: boom, second: mul(0.85) }, col: new THREE.Color().setRGB(...mixw(0.25)) };
}

const TYPES = {
  basic: { speed: 1.6, jump: 0.3, helmet: '#2b4bc8', bulb: '#ffb000', jumpV: 16.8, walk: 'Walk' },
  jumper: { speed: 2.0, jump: 0.8, helmet: '#7a2cff', bulb: '#3ad8ff', jumpV: 17.8, walk: 'Walk2' },
  // e2: the red-helmet shooter with the ray gun
  // e2: the robot turret (its own cannon; purple-grey oil when it bursts)
  shooter: { speed: 0, jump: 0, helmet: '#d8203c', bulb: '#ff3a3a', jumpV: 16.8, shoots: true, walk: 'Walk', robot: true, goop: '#8b5cd6' }, // stationary turret
  // e4 "Mean": patrols near home, spins into a slow, invincible charge at a dino on its platform
  mean: { speed: 1.25, jump: 0, helmet: '#ff5a00', bulb: '#ff7a2a', jumpV: 0, e4: true, walk: 'Walk' },
  // e3: the round antenna alien (no rig: parts moved in code, see e3anim.js). Patrols like e1 for now.
  round: { speed: 1.5, jump: 0, helmet: '#f0a070', bulb: '#ffd25a', jumpV: 0, e3: true },
  // a mini GORGO, spat out by the boss: GORGO's model and look at about an e1's size, and exactly an e1's
  // behaviour (same speed, jumps, hit box and egging). Its 'Run' stride is the walk cycle
  mini: { speed: 1.6, jump: 0.3, helmet: '#78c43a', bulb: '#ff7a1a', jumpV: 16.8, walk: 'Run', mini: true, goop: '#78c43a' },
};
const MINI_SCALE = 0.21; // GORGO's model at this scale stands about an e1's height (its body and tail are longer)
// e4 tuning (tiles = 1 unit)
const E4 = {
  patrol: 3,          // max distance from home while patrolling (tiles)
  sight: 3,           // same-platform detection range
  windup: 0.6,        // spin-up before it moves (Spin clip 0 -> 0.6 s)
  charge: 3.5,        // follows the dino for this long (was 5: less standing around waiting)
  chargeSpeed: 2.3,   // slow charge
  spinRate: 26,       // rad/s while charging
  dizzy: 3,           // after the charge: stands dizzy, stars round its head (can be egged)
  cooldown: [2, 3],
  height: 1.38,       // world height of the model (was 1.2: 15% bigger, so the toughest alien looks it)
};
const E4_RAW_H = 151; // model height in its own units
const E4_GLOW = new THREE.Color('#ff6a10');
/** Enraged (HURRY UP, the last one left, or broken out of an egg): every alien glows red-hot and steams. */
const RAGE_GLOW = new THREE.Color('#ff2a12');
/** E4 enraged: patrols faster, spins up sooner, charges longer and faster, rests less (its dizzy spell stays the same, so it can still be caught). */
const E4_RAGE = { walk: 1.5, windup: 0.4, charge: 4.6, chargeSpeed: 1.3, cooldown: [1.1, 1.8] };
let _starGeo = null;
/** A small flat five-pointed star (shared). */
function starGeo() {
  if (_starGeo) return _starGeo;
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.09 : 0.21, a = Math.PI / 2 + (i * Math.PI) / 5;
    i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return (_starGeo = new THREE.ShapeGeometry(sh));
}
const EGG_H = 1.45;
export const BALL_R = 0.63;
const ROLL_SPEED = 12.5; // kicked eggs roll a little slower (was 14.5)
// smooth rolling: off a ledge edge a rolling egg keeps its full sideways speed (it doesn't stop and
// drop), lands without a hop and rolls straight on, so it never bounces about
const HATCH_TIME = 7.5;
// the e1 alien faces +Z: turn it along X with a three-quarter look at the camera
const FACE_R = Math.PI / 2 - 0.55, FACE_L = -FACE_R;
/** E2's panel paint (linear RGB): a deep indigo-violet, darker and bluer than the hero's lavender and well clear of E4's red. */
const E2_PAINT = { value: new THREE.Color(0.16, 0.05, 0.62) };
if (typeof window !== 'undefined') window.__E2_PAINT = E2_PAINT; // QA: try other shades live

// robot e2: each robot gets its own beat between E2_BEAT[0] and [1] seconds (about E2_EVERY),
// +- E2_WOBBLE per shot, each with an E2_CHARGE wind-up; at most E2_MAX_SHOTS e2 bolts on screen,
// and two e2s never fire within E2_GAP seconds of each other
const PASS_Z = 0.65; // how far back an alien steps to walk behind another (see _passBehind)
const E2_EVERY = 2, E2_BEAT = [1.8, 2.3], E2_WOBBLE = 0.25, E2_CHARGE = 0.5, E2_MAX_SHOTS = 3, E2_GAP = 0.4;
import { CHAR_SCALE } from '../world/frame.js';
import { GOOP, SHAPE } from '../engine/fx.js';
const ALIEN_SCALE = 0.26 * CHAR_SCALE;
const beamGeo = new THREE.CylinderGeometry(0.75, 0.75, 18, 24, 1, true);
const ANGRY = new THREE.Color('#ff3030');

export class Enemy {
  constructor(g, type, x, y, { delay = 0, dropIn = false } = {}) {
    this.g = g;
    this.type = type;
    this.cfg = TYPES[type];
    this.x = x; this.y = y; this.z = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.hw = 0.37; this.h = 1.15;
    this.dir = Math.random() < 0.5 ? -1 : 1;
    this.grounded = false; this.groundSeg = null;
    this.state = dropIn ? 'air' : 'spawn';
    this.spawnT = 0.9 + delay;
    this.cov = 0; this.covVis = 0; this.covV = 0; this.decayT = 0; this.eggT = 0;
    this.think = rand(0.3, 1.2); this.edgeRoll = null;
    this.shootCd = rand(0.5, 2); this.charge = 0; this.holdT = 0;
    this.decideT = rand(0.8, 3); // e2's own decision clock, so shooters never fire in sync
    this.angry = false; this.flash = 0; this.sq = 0; this.sqV = 0; this.pop = 0; this.popV = 0;
    this.t = Math.random() * 10; this.phase = 0;
    this.combo = 0; this.rollT = 0; this.wallHits = 0; this.rollDir = 1;
    this.dead = false; this.shown = dropIn;

    this.root = new THREE.Group();
    this.pivot = new THREE.Group();
    this.root.add(this.pivot);
    this.robot = !!this.cfg.robot && A.has('RobotE2');
    if (this.robot) { this.beat = rand(E2_BEAT[0], E2_BEAT[1]); this.shootCd = rand(0.6, this.beat); } // own rhythm, out of step with others
    const asset = this.cfg.mini ? 'Monster' : this.cfg.e4 ? 'AlienE4' : this.cfg.e3 ? 'AlienE3' : this.robot ? 'RobotE2' : 'AlienE1';
    // the robot model is ~0.98 tall: about the e1's height on screen
    // walking size compared with how it was first tuned: e4 is 15% bigger (it's the tough one), e3 12% (easier
    // to see on a phone); inside an egg both shrink back to their old size, so they still fit the shell
    this.sizeK = this.cfg.e4 ? 1.38 / 1.2 : this.cfg.e3 ? 1.12 : 1;
    this.baseScale = this.cfg.mini ? MINI_SCALE : this.cfg.e4 ? (E4.height / E4_RAW_H) * CHAR_SCALE : this.cfg.e3 ? 1.08 * 1.12 * CHAR_SCALE : this.robot ? 1.45 * CHAR_SCALE : ALIEN_SCALE;
    this.model = A.cloneUnique(asset);
    this.model.scale.setScalar(this.baseScale);
    this.model.rotation.y = this.dir > 0 ? FACE_R : FACE_L;
    this.pivot.add(this.model);
    this.goop = goopOf(this.cfg.goop || this.cfg.helmet); // what it bursts into when it dies
    if (this.robot) {
      // the model came as rough metal, which reads dark and dull here: give it the same smooth,
      // glossy painted finish as the other aliens (colours and details unchanged)
      for (const m of this.model.userData.mats) {
        m.metalnessMap = m.roughnessMap = null;
        m.metalness = 0.12;
        m.roughness = 0.24;
        m.envMapIntensity = 1.25;
        // repainted so it can't be mistaken for the hero or E4: the purple panels take E2_PAINT and the
        // grey metal a cooler, darker gunmetal (orange lights and cyan glass stay as they are)
        m.onBeforeCompile = (sh) => {
          sh.uniforms.uE2Paint = E2_PAINT;
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uE2Paint;').replace('#include <map_fragment>', `#include <map_fragment>
            {
              vec3 c = diffuseColor.rgb;
              float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
              float purple = smoothstep(0.03, 0.12, min(c.b, c.r) - c.g) * smoothstep(0.0, 0.08, c.b - c.r * 0.7);
              float grey = 1.0 - smoothstep(0.06, 0.16, mx - mn);
              vec3 red = uE2Paint * (0.25 + 1.6 * mx);
              c = mix(c, c * vec3(0.66, 0.71, 0.8), grey);
              diffuseColor.rgb = mix(c, red, purple);
            }`);
        };
        m.customProgramCacheKey = () => 'robotE2paint';
        m.needsUpdate = true;
      }
    }
    if (this.cfg.mini) {
      if (LOW) lightenModel(this.model, 'mini'); // 5.5, phones: an even lighter body at mini size
      dressGorgo(this.model, (g.stage && g.stage.theme) | 0); // GORGO's skin, horns, eyes and teeth
      // its rig's bounds sit away from the body, so the renderer would wrongly skip drawing it
      this.model.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    }
    if (this.cfg.e4 || this.cfg.e3 || this.robot || this.cfg.mini) {
      // no helmet or bulb to paint: stand-in colours so the shared code (hatch, enrage) still works
      this.paint = { helmet: { value: new THREE.Color(this.cfg.helmet) }, bulb: { value: new THREE.Color(this.cfg.bulb) }, bulbOn: { value: 1 } };
    } else {
      this.paint = paintAlien(this.model, { helmet: this.cfg.helmet, bulb: this.cfg.bulb });
      this.helmetMats = A.findMat(this.model, 'Alien_Helmet');
      this.skinMats = A.findMat(this.model, 'Alien_Skin');
    }
    addRim(this.model, RIM.alien); // a soft glowing edge so every alien stands out from the background
    // (no outline on the aliens: only the hero has one, so he always stands out)
    this.outlines = []; this.model.traverse((o) => { if (o.userData.outline) this.outlines.push(o); });
    // skeletal walk cycle; its time is driven by hand (pace follows speed, frantic when stuck)
    this.mixer = new THREE.AnimationMixer(this.model);
    const clips = (this.cfg.mini ? loopableClips() : A.clips(asset)).slice();
    if (this.cfg.e3 || this.robot) clips.push(new THREE.AnimationClip('none', 0.7, [])); // walk phase clock only: posed in code
    const clip = clips.find((c) => c.name === this.cfg.walk) || clips[0];
    this.walkAct = this.mixer.clipAction(clip);
    this.walkAct.play();
    this.walkAct.timeScale = 0;
    this.walkDur = clip.duration;
    this.walkT = Math.random() * clip.duration;
    this.headBone = this.model.getObjectByName('Head');
    if (this.cfg.e4) this._e4Setup(clips);
    // red shooters carry the ray gun in whichever hand is on the camera side
    if (this.cfg.shoots && !this.robot) {
      this.gun = makeRayGun();
      this.gun.scale.setScalar(1.0);
      this.model.add(this.gun);
      this.model.updateMatrixWorld(true);
      const hands = ['LeftHand', 'RightHand'].map((n) => this.model.getObjectByName(n)).filter(Boolean);
      const side = (b) => this.model.worldToLocal(b.getWorldPosition(_v)).x;
      hands.sort((a, b) => side(a) - side(b));
      this.handNeg = hands[0]; this.handPos = hands[hands.length - 1];
      // arm chains for the two-handed hold: [forearm, upper arm] per side
      const arm = (h) => [h.parent, h.parent.parent];
      this.armNeg = arm(this.handNeg); this.armPos = arm(this.handPos);
      this.recoil = 0;
    }

    // egg shell, revealed bottom-up with a world-space clipping plane
    this.clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    this.eggSpin = new THREE.Group();
    this.eggSpin.position.y = BALL_R;
    this.eggTip = new THREE.Group();
    this.eggSpin.add(this.eggTip);
    this.egg = A.cloneUnique('Egg');
    this.egg.scale.setScalar(1.12 * CHAR_SCALE);
    this.egg.position.y = -0.58 * 1.12;
    this.eggTip.add(this.egg);
    this.crackU = { value: 0 };
    for (const m of this.egg.userData.mats) { m.clippingPlanes = [this.clip]; m.clipShadows = true; m.side = THREE.DoubleSide; patchEggMaterial(m, this.crackU); }
    addRim(this.egg, { color: '#fff6e8', strength: 0.12, power: 3, lift: 1.7 }); // also gets the night-stage brightness lift, like the characters
    this.eggSpin.visible = false;
    this.root.add(this.eggSpin);

    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: this.cfg.bulb, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, alphaMap: g.bg.beamTex }));
    this.beam.position.y = 9;
    this.beam.rotation.x = Math.PI;
    this.root.add(this.beam);
    this.model.visible = dropIn;
    g.scene.add(this.root);
    if (LOW) {
      // 5.5, phones: a soft blob shadow on the ledge below instead of a real one (see blobshadow.js)
      for (const o of [this.model, this.egg]) o.traverse((c) => { if (c.isMesh) c.castShadow = false; });
      this.blob = makeBlob((this.cfg.mini ? 1.5 : 1.15) * this.sizeK);
      this.root.add(this.blob);
    }
    this._sync();
  }

  get cy() { return this.state === 'egg' || this.state === 'roll' ? this.y + BALL_R : this.y + this.h * 0.5; }
  get alive() { return this.state !== 'dying' && !this.dead; }
  // a dizzy e4 is harmless to touch (it is the window to egg it)
  get harmful() { return (this.state === 'walk' || this.state === 'air') && !this.spat && !(this.atk && this.atk.phase === 'dizzy'); }

  hitTest(x, y, r) {
    switch (this.state) {
      case 'walk': case 'air': case 'stuck':
        return Math.abs(x - this.x) < this.hw + r && y > this.y - r && y < this.y + this.h + r;
      case 'egg':
        return Math.hypot(x - this.x, y - (this.y + BALL_R)) < BALL_R + r;
      default:
        return false;
    }
  }

  /** e4 cannot be hurt, egged or pushed while it winds up and charges. */
  get invincible() { return !!(this.atk && this.atk.phase !== 'dizzy'); }

  /** An egg glances off the spinning e4: no damage, no knock-back. */
  deflect(x, y, dir) {
    const g = this.g;
    g.fx.sparks(x, y, '#ffb347', 10, 0.8);
    if (!g.fx.hc('Hit_10', x, y, { scale: 0.28, flip: dir < 0 })) g.fx.ring(this.x, this.y + 0.6, '#ff8a3a', 1.6, 0.18);
    g.sfx.play('bounce');
    this.shield = 1;
  }

  hitByShot(shot) {
    const g = this.g;
    if (this.invincible) { this.deflect(shot.x, shot.y, shot.dir); return true; }
    if (this.state === 'walk' || this.state === 'air' || this.state === 'stuck') {
      // a dizzy e4 is wide open: each egg counts double, so 2 eggs trap it instead of 4 (the first egg ends
      // its dizzy spell, so the double carries on while it's still stuck from being caught dizzy)
      this.dizzyCaught = !!(this.cfg.e4 && ((this.atk && this.atk.phase === 'dizzy') || (this.dizzyCaught && this.state === 'stuck')));
      this.addCoverage(shot.power * (this.dizzyCaught ? 2 : 1), shot.dir);
      return true;
    }
    if (this.state === 'egg') {
      // thrown eggs don't move a full egg (walk into it to push it). The one exception: a full egg
      // jammed against the arena's border wall hops one tile back out, so an alien trapped at the
      // wall (e.g. inside an e2 turret standing there) can always be got at
      const H = g.level.H, atWall = this.x - BALL_R < -H + 0.3 ? 1 : this.x + BALL_R > H - 0.3 ? -1 : 0;
      if (atWall && !this.robot && !(this.bumpLeft > 0)) {
        this.bumpDir = atWall; this.bumpLeft = 1;
        this.vy = Math.max(this.vy, 4.5); // a little hop as it comes off the wall
        g.fx.dust(this.x, this.y, 6, atWall);
      }
      this.eggT = Math.max(0, this.eggT - 1.2);
      this.flash = 0.6;
      this.sq = -0.12;
      g.sfx.play('push');
      g.fx.burst(this.x - shot.dir * 0.5, this.y + BALL_R, { count: 6, colors: ['#ffffff', '#c9a8ff'], speed: [2, 4], size: [0.15, 0.3], life: [0.2, 0.3] });
      return true;
    }
    return false;
  }

  addCoverage(n, dir) {
    const g = this.g;
    if (this.cfg.e4) this.atk = null; // caught out of its spin: the attack is over
    this.cov = Math.min(4, Math.floor(this.cov + 0.001) + n);
    this.decayT = 0;
    this.flash = 1;
    this.sq = -0.25;
    this.vx = dir * 2;
    this.covV += 6;
    g.sfx.play('hit', { stage: this.cov });
    g.fx.shell(this.x, this.y + 0.6, 4, 0.5, this.y);
    if (!g.fx.hc('Hit_01', this.x, this.y + 0.6, { scale: 0.3 }))
      g.fx.burst(this.x, this.y + 0.6, { count: 10, colors: ['#ffffff', '#e0d0ff', '#9a4cff'], speed: [2, 6], size: [0.2, 0.4], life: [0.2, 0.4], drag: 4 });
    g.addScore(10);
    if (this.cov >= 4) this.encase(dir);
    else this.state = 'stuck';
  }

  encase(dir) {
    const g = this.g;
    this.state = 'egg';
    this.cov = 4;
    this.eggT = 0;
    this.hw = BALL_R;
    this.vx = this.robot ? 0 : dir * 1.5; // an egged e2 doesn't slide
    this.popV = 9;
    g.sfx.play('capture');
    if (g.fx.hc('Hit_04', this.x, this.y + 0.6, { scale: 0.4 })) g.fx.stars(this.x, this.y + 0.9, 5);
    else {
      g.fx.ring(this.x, this.y + 0.6, '#ffffff', 2.6, 0.35);
      g.fx.stars(this.x, this.y + 0.9, 10);
      g.fx.burst(this.x, this.y + 0.6, { count: 24, colors: ['#ffffff', '#c9a8ff', '#9a4cff'], speed: [4, 10], size: [0.2, 0.45], life: [0.3, 0.6], drag: 3 });
    }
    g.fx.shake(0.18);
    g.hitstop(0.06);
    g.fx.text('EGGED!', this.x, this.y + 1.5, 'green', 0.8);
    g.addScore(100);
    g.onCapture(this);
  }

  kick(dir, by = null) {
    const g = this.g;
    this.state = 'roll';
    this.hw = BALL_R;
    this.rollDir = dir;
    this.vx = dir * ROLL_SPEED;
    this.vy = 4;
    this.rollT = 0;
    this.wallHits = 0;
    // how many wall hits it takes in total before it breaks, fixed by the row it is kicked on
    // (ground, 2nd and 3rd rows 3; 4th row 4; top row 5) - dropping to lower rows doesn't change it
    const ky = this.grounded && this.groundSeg ? this.groundSeg.y : this.y;
    this.rollLimit = ky < 7.5 ? 3 : ky < 10.5 ? 4 : 5;
    if (by) { this.combo = 0; g.onEggUsed(); } // golden eggs: only eggs the dino hits count, chains are free
    this.model.visible = false;
    this.sq = -0.35; this.sqV = 0; this.flash = 0.8; // squashed flat by the kick, then springs out
    g.sfx.play('kick');
    g.fx.shake(by ? 0.35 : 0.25);
    g.hitstop(by ? 0.07 : 0.04);
    g.post.kick({ aberration: 0.01, bloom: 0.35 });
    // the dino's kick: a white shockwave ring with a burst of purple egg sparkles
    if (!g.fx.hc('Hit_05', this.x - dir * 0.3, this.y + BALL_R, { scale: 0.4, flip: dir < 0 })) {
      g.fx.ring(this.x - dir * 0.3, this.y + BALL_R, '#ffe066', 3, 0.3, 1.4);
      g.fx.sparks(this.x - dir * 0.4, this.y + BALL_R, '#ffe066', 22, 1.2);
    }
    g.fx.dust(this.x, this.y, 10, -dir);
    if (by) {
      g.fx.text('HIT!', this.x, this.y + 1.6, 'gold', 0.6);
      g.cameraPunch(0.5);
    }
  }

  killBy(dir, combo, cause = 'roll') {
    const g = this.g;
    if (!this.alive) return;
    if (this.rtrail) { this.rtrail.stop(); this.rtrail = null; }
    if (this.spatTrail) { this.spatTrail.stop(); this.spatTrail = null; }
    this.state = 'dying';
    this.dieT = 0;
    this.vx = dir * rand(6, 10);
    this.vy = rand(13, 17);
    this.vz = rand(5, 8);
    this.spinDir = dir;
    this.flash = 0.75; // the body flashes in its own colour as it flies off (not pure white)
    this.model.visible = true;
    this.eggSpin.visible = false;
    g.sfx.play('kill', { combo });
    // aliens burst into goop the colour of their own suit (bigger explosion for longer combos)
    const G = this.goop;
    if (g.fx.hc(combo > 2 ? 'Explosion_02' : 'Explosion_01', this.x, this.cy, { scale: 0.26 + Math.min(4, combo) * 0.02, recolor: G.boom })) {
      g.fx.hc('Poison_02', this.x, this.cy, { scale: 0.24, speed: 1.3, recolor: G.fx });
      g.fx.stars(this.x, this.cy, 3 + combo * 2);
      if (combo >= 4) g.fx.glow(this.x, this.cy, '#ffffff', 1.6, 0.1); // big combos: a small, quick white spark in the middle
    } else {
      g.fx.sparks(this.x, this.cy, G.light, 26, 1.4);
      g.fx.ring(this.x, this.cy, G.mid, 2.5 + combo * 0.4, 0.35);
      g.fx.glow(this.x, this.cy, G.light, 3.5, 0.2);
      g.fx.stars(this.x, this.cy, 6 + combo * 2);
    }
    g.hitstop(Math.min(0.14, 0.05 + combo * 0.015));
    g.fx.shake(0.25 + Math.min(0.4, combo * 0.08));
    g.onKill(this, combo, cause);
  }

  /** away: which way the shell pieces fly (-1 left, 1 right, 0 all around) */
  shatter(away = 0) {
    const g = this.g;
    if (this.rtrail) { this.rtrail.stop(); this.rtrail = null; }
    const cx = this.x, cy = this.y + BALL_R;
    g.sfx.play('break');
    g.fx.shell(cx, cy, 14, 1.4, this.y);
    g.fx.eggBurst(cx, cy, { away, power: 1.3, floor: this.y, count: 90 });
    g.fx.confetti(cx, cy, 30, 0.9);
    if (!g.fx.hc('Dust_FloorHit_01', cx, this.y, { scale: 0.3 })) {
      g.fx.ring(cx, cy, '#ffd23a', 4.5, 0.45, 1.3);
      g.fx.smoke(cx, cy, 5, '#f4ecff', 1.2, [0.4, 0.7]);
    }
    g.post.kick({ flash: 0.1, bloom: 0.35 });
    this.combo++;
    g.onShatter(this);
    this.killBy(-this.rollDir, this.combo, 'shatter');
  }

  hatch() {
    const g = this.g;
    this.state = 'air';
    this.cov = 0; this.covVis = 0;
    this.hw = 0.37;
    this.angry = true;
    // breaks out where it stands: no hop
    this.vy = 0;
    this.vx = 0;
    this.model.visible = true;
    this.eggTip.rotation.z = 0;
    this.paint.helmet.value.lerp(ANGRY, 0.6);
    this.paint.bulb.value.set('#ff2020');
    g.sfx.play('break');
    g.fx.shell(this.x, this.y + 0.6, 10, 1.0, this.y);
    g.fx.eggBurst(this.x, this.y + 0.7, { away: 0, power: 0.9, floor: this.y, count: 60 });
    g.fx.ring(this.x, this.y + 0.6, '#ff5050', 2.6, 0.3);
    g.fx.text('GRRR!', this.x, this.y + 1.5, 'pink', 0.8);
    g.fx.shake(0.15);
  }

  enrage() {
    if (this.angry || !this.alive) return;
    this.angry = true;
    this.paint.helmet.value.lerp(ANGRY, 0.6);
  }

  jump() {
    this.vy = this.cfg.jumpV * (this.angry ? 1.03 : 1);
    this.sq = 0.25;
    this.g.fx.dust(this.x, this.y, 4);
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt * 5);
    switch (this.state) {
      case 'spawn': this._spawn(dt); break;
      case 'walk': case 'air': this._walk(dt); break;
      case 'stuck': this._stuck(dt); break;
      case 'egg': this._egg(dt); break;
      case 'roll': this._roll(dt); break;
      case 'dying': this._dying(dt); break;
    }
    if (!this.dead) { this._passBehind(dt); this._visual(dt); }
    return !this.dead;
  }

  _spawn(dt) {
    const g = this.g;
    this.spawnT -= dt;
    const k = this.spawnT;
    if (k < 0.9) {
      const p = (0.9 - k) / 0.9;
      this.beam.material.opacity = Math.sin(p * Math.PI) * 0.85;
      this.beam.scale.set(1 - p * 0.6, 1, 1 - p * 0.6);
      if (Math.random() < 0.5) g.fx.burst(this.x + rand(-0.6, 0.6), this.y + rand(0, 2.5), { count: 1, color: this.cfg.bulb, speed: [0.5, 2], angle: -Math.PI / 2, spread: 0.5, size: [0.2, 0.35], life: [0.3, 0.5], shape: 1, spin: 8 });
    }
    if (k < 0.4 && !this.shown) {
      this.shown = true;
      this.model.visible = true;
      this.popV = 12;
      this.pop = -0.9;
      g.sfx.play('teleport');
      g.fx.ring(this.x, this.y + 0.5, this.cfg.bulb, 2, 0.3);
      g.fx.stars(this.x, this.y + 0.6, 6, [this.cfg.bulb, '#ffffff']);
    }
    if (k <= 0) {
      this.state = 'air';
      this.beam.visible = false;
    }
  }

  _walk(dt) {
    const g = this.g, cfg = this.cfg, p = g.player;
    const spd = cfg.speed * (this.angry ? 1.5 : 1) * g.difficulty;
    if (this.calmT > 0) this.calmT -= dt;
    if (this.grounded) {
      if (this.cfg.e4) this._e4(dt);
      else if (this.type === 'shooter') this._e2(dt, spd);
      else if (this.cfg.e3) this._e3(dt, spd);
      else if (this.type === 'basic' || this.cfg.mini) { this._e1Split(); this._patrol(dt, spd); } // a mini GORGO walks exactly like an e1
      else {
        // jumper: roams, hops between ledges, drifts toward the dino
        this.vx = damp(this.vx, this.dir * spd, 10, dt);
        const ahead = this.x + this.dir * (this.hw + 0.2);
        if (!g.level.groundAt(ahead, this.y)) {
          if (this.edgeRoll === null) this.edgeRoll = Math.random();
          if (this.edgeRoll > 0.5) { this.dir = -this.dir; this.edgeRoll = null; }
        } else this.edgeRoll = null;
        this.think -= dt;
        if (this.think <= 0) {
          this.think = rand(0.5, 1.3) / (this.angry ? 1.5 : 1);
          const above = g.level.platformAbove(this.x, this.y);
          const chase = p.state === 'alive' && p.y > this.y + 1.5;
          if (above && !(this.calmT > 0) && ((chase && Math.random() < 0.45 + cfg.jump * 0.4) || Math.random() < cfg.jump * 0.45)) this.jump();
          else if (Math.random() < 0.35) this.dir = p.x > this.x ? 1 : -1;
          else if (Math.random() < 0.1) this.dir = -this.dir;
        }
      }
    }
    this.dropT = Math.max(0, (this.dropT || 0) - dt);
    // spat out by the boss: flies its arc through platforms until it nears the one it aims for
    const res = stepBody(this, g.level, dt, { ignorePlatforms: this.dropT > 0 || (this.spat && this.y > this.spatY + 0.5), walls: !this.spat || this.vy < 0 });
    if (res.wall && !this._planted()) this.dir = -res.wall;
    // one smooth somersault over the whole flight, timed to finish as it lands
    if (this.spat) {
      // a slimy streak behind it as it flies
      if (!this.spatTrail) this.spatTrail = g.fx.trail({ width: 0.8, color: '#d8ff9a', color2: '#5fd10c', life: 0.26, z: 0.3 });
      this.spatTrail.push(this.x, this.y + 0.6);
      this.spatAge += dt; const k = Math.min(1, this.spatAge / this.spatDur);
      this.tumble = -this.dir * Math.PI * 2 * k;
      this.z = (this.spatZ || 0) * (1 - k) * (1 - k); // out of the mouth in front of the boss's head, back into the lane
    }
    if (res.landed && this.spat) {
      this.spat = false; this.z = 0;
      if (this.spatTrail) { this.spatTrail.stop(); this.spatTrail = null; }
      this.tumble = Math.atan2(Math.sin(this.tumble), Math.cos(this.tumble)); // whatever is left of the turn settles the short way
      this.sq = -0.3; g.fx.dust(this.x, this.y, 8);
    }
    if (res.landed) {
      this.sq = -0.22; this.edgeRoll = null; this.e3Target = null;
      // e3 remembers the platform it left, until it gets back to it
      if (this.e3From && this.groundSeg && this.groundSeg !== this.e3From) this.e3Home = this.groundSeg === this.e3Home ? null : (this.e3Home || this.e3From);
      this.e3From = null;
    }
    this.state = this.grounded ? 'walk' : 'air';
  }

  _planted() { return this.charge > 0 || this.holdT > 0; }

  // ------------------------------------------------------------------ e3 (round antenna alien)
  /**
   * Chaotic wanderer: walks its platform and every 1.5-3 s picks at random to keep walking, turn
   * round, pause (0.2-0.6 s) or jump. About 40% of jumps go to a nearby platform when one can
   * really be reached (the whole arc is simulated first); the rest are hops that land back on its
   * own platform. If no jump checks out it just keeps wandering.
   */
  _e3(dt, spd) {
    const lvl = this.g.level;
    if (this.e3Pause > 0) { this.e3Pause -= dt; this.vx = damp(this.vx, 0, 14, dt); return; }
    this.e3T = (this.e3T ?? rand(0.6, 1.6)) - dt;
    if (this.e3T <= 0 && this.calmT > 0) this.e3T = this.calmT; // just broke out: no jumping yet
    if (this.e3T <= 0) {
      this.e3T = rand(1.5, 3);
      const r = Math.random();
      // on a crowded platform it would rather leave: try a jump to a quieter one first
      if (this._e3Crowded(this.groundSeg, 2) && this._e3Jump()) return;
      if (r < 0.3) { /* keep walking */ }
      else if (r < 0.5) this.dir = -this.dir;
      else if (r < 0.7) this.e3Pause = rand(0.2, 0.6);
      else if (this._e3Jump()) return;
    }
    // wander: turn at edges and walls. While the dino is far away it sometimes walks off a ledge
    // instead, dropping to a platform below (only if the fall is checked to land on one)
    const ahead = this.x + this.dir * (this.hw + 0.25);
    const p = this.g.player, far = p.state !== 'alive' || Math.hypot(p.x - this.x, p.y - this.y) > 6;
    const edge = !lvl.groundAt(ahead, this.y);
    // a stage can keep its e3s on their own platform (stage.e3Stay, e.g. 1-1): no walking off edges
    const stay = !!(this.g.stage && this.g.stage.e3Stay);
    if (edge && !lvl.wallAt(ahead, this.y + 0.5) && far && !stay) {
      if (this.e3Drop === undefined) {
        this.e3Drop = Math.random() < 0.7 && this._e3Arc(this.dir * spd, 0, null) && !this._e3Crowded(this.arcSeg);
        if (this.e3Drop) { this.e3Target = this.arcSeg; this.e3From = this.groundSeg; }
      }
      if (this.e3Drop) { this.vx = this.dir * spd; return; }
    }
    if (!edge) this.e3Drop = undefined;
    // keeps its distance from a crowd: if two or more aliens are just ahead on its platform (or
    // one is right in its face), it turns round and wanders the other way
    this.e3TurnCd = (this.e3TurnCd || 0) - dt;
    if (!edge && this.e3TurnCd <= 0 && this._e3CrowdAhead()) {
      this.dir = -this.dir; this.e3TurnCd = 0.9;
      this.vx = Math.min(Math.abs(this.vx), spd) * this.dir;
    }
    if (edge || lvl.wallAt(ahead, this.y + 0.5)) {
      this.e3Drop = undefined;
      this.dir = -this.dir;
      this.vx = Math.min(Math.abs(this.vx), spd) * this.dir;
    }
    this.vx = damp(this.vx, this.dir * spd, 10, dt);
  }

  /** Pick and launch a validated jump. Returns false if none is possible. */
  _e3Jump() {
    const lvl = this.g.level, seg = this.groundSeg;
    if (!seg) return false;
    const tries = [];
    // it only drops down to a lower platform while the dino is far away (more than 6 units off)
    const p = this.g.player;
    const far = p.state !== 'alive' || Math.hypot(p.x - this.x, p.y - this.y) > 6;
    const addTargets = (s, wide = 4.5) => {
      if (s === seg || this._e3Crowded(s)) return;
      const dy = s.y - this.y;
      if (dy > 3.2 || dy < -6.2 || Math.abs(dy) < 0.5) return;
      if (dy < 0 && !far) return;
      const lo = Math.max(s.x0 + this.hw + 0.15, this.x - wide), hi = Math.min(s.x1 - this.hw - 0.15, this.x + wide);
      if (lo >= hi) return;
      for (let k = 0; k < 3; k++) tries.push({ s, tx: rand(lo, hi), dy });
    };
    // away from the platform it came from: most of the time it tries to go back there first
    const home = this.e3Home && this.e3Home !== seg && lvl.segments.includes(this.e3Home) ? this.e3Home : null;
    // a stage can keep its e3s on their own platform (stage.e3Stay, e.g. 1-1): only hops that land back on it
    const stay = !!(this.g.stage && this.g.stage.e3Stay);
    // dropping straight through its platform to the one below (from anywhere on it, not just the edge)
    if (far && !seg.floor && !stay) {
      const below = this._e3Below();
      if (below && ((home && below === home && Math.random() < 0.75) || (!home && Math.random() < 0.3))) return this._e3DropThrough(below);
    }
    if (stay) { /* no other platforms */ }
    else if (home && Math.random() < 0.75) {
      addTargets(home, 5.5);
      tries.sort(() => Math.random() - 0.5);
    } else if (Math.random() < 0.4) {
      // nearby platforms: one row up, or one/two rows down, within a few tiles sideways
      for (const s of lvl.segments) addTargets(s);
      tries.sort(() => Math.random() - 0.5);
    }
    // hops that come back down on its own platform
    for (let k = 0; k < 4; k++) {
      const d = (Math.random() < 0.5 ? -1 : 1) * rand(1.0, 3.2);
      const tx = this.x + d;
      if (tx > seg.x0 + this.hw + 0.15 && tx < seg.x1 - this.hw - 0.15) tries.push({ s: seg, tx, dy: 0, hop: true });
    }
    // every jump is a full-height leap (clears a platform one row up, like e1's jump); a hop on its own
    // platform only drops to a lower arc if a platform overhead would catch the full one
    const FULL = Math.sqrt(2 * GRAVITY * 3.8);
    const expanded = [];
    for (const t of tries) {
      if (t.hop) { expanded.push({ ...t, vy: FULL }, { ...t, vy: rand(9, 11) }); }
      else if (t.dy > 0) expanded.push({ ...t, vy: Math.sqrt(2 * GRAVITY * (t.dy + 0.8)) });
      // dropping down: a full leap, or a smaller hop off the edge when a full one would land back on its own ledge
      else expanded.push({ ...t, vy: FULL }, { ...t, vy: rand(6, 9) }, { ...t, vy: rand(3, 5) });
    }
    for (const t of expanded) {
      const vy = t.vy;
      const disc = vy * vy - 2 * GRAVITY * t.dy;
      if (disc < 0) continue;
      const T = (vy + Math.sqrt(disc)) / GRAVITY;
      const vx = (t.tx - this.x) / T;
      if (Math.abs(vx) > 5.5) continue;
      if (!this._e3Arc(vx, vy, t.s)) continue;
      this.vx = vx; this.vy = vy; this.dir = vx >= 0 ? 1 : -1;
      this.e3Target = t.s === seg ? null : t.s; // others count it as already there
      this.e3From = seg;
      this.sq = 0.25; this.g.fx.dust(this.x, this.y, 4);
      this.e3T = rand(1.5, 3); // after landing it carries straight on with random movement
      return true;
    }
    return false;
  }

  /** The platform an e3 would land on if it dropped straight down through its own (null if none,
   *  too far down, blocked by a wall or already crowded). */
  _e3Below() {
    const lvl = this.g.level, seg = this.groundSeg;
    let best = null;
    for (const s of lvl.segments) {
      if (s === seg || s.y > this.y - 0.5 || s.y < this.y - 6.2) continue;
      if (this.x + this.hw * 0.7 <= s.x0 || this.x - this.hw * 0.7 >= s.x1) continue;
      if (!best || s.y > best.y) best = s;
    }
    if (!best || this._e3Crowded(best)) return null;
    for (let y = best.y + 0.3; y < this.y - 0.2; y += 0.5) if (lvl.wallAt(this.x, y, this.hw * 0.9)) return null;
    return best;
  }

  _e3DropThrough(target) {
    this.dropT = 0.22; this.vy = -2; this.vx = 0; this.y -= 0.02;
    this.e3Target = target; this.e3From = this.groundSeg;
    this.sq = 0.2; this.g.fx.dust(this.x, this.y, 4);
    this.e3T = rand(1.5, 3);
    return true;
  }

  /** A platform with 2 or more e3s already on it (or jumping to it) is off limits. */
  /** A platform counts as crowded once `max` other aliens (any kind, trapped ones too) are on it
   *  or already heading there. */
  _e3Crowded(seg, max = 2) {
    if (!seg) return false;
    let n = 0;
    for (const o of this.g.enemies) {
      if (o === this || !o.alive || o.state === 'roll' || o.state === 'dying') continue;
      const on = o.grounded ? o.groundSeg === seg : Math.abs(o.y - seg.y) < 0.6 && o.x >= seg.x0 - 0.5 && o.x <= seg.x1 + 0.5;
      if (on || o.e3Target === seg) n++;
    }
    return n >= max;
  }

  /** Two or more aliens within a few steps ahead on its own level, or one right up against it. */
  _e3CrowdAhead() {
    let n = 0, near = false;
    for (const o of this.g.enemies) {
      if (o === this || !o.alive || o.state === 'roll' || o.state === 'dying' || Math.abs(o.y - this.y) > 0.7) continue;
      const d = (o.x - this.x) * this.dir;
      if (d <= 0 || d > 2.8) continue;
      n++;
      if (d < this.hw + o.hw + 0.35) near = true;
    }
    return n >= 2 || near;
  }

  /** Simulate a jump arc: true only if it clears pillars and the arena and first lands on `target`
   *  (target null: any platform below the one it starts on). */
  _e3Arc(vx, vy, target) {
    const lvl = this.g.level, h = 1 / 60;
    let x = this.x, y = this.y, v = vy;
    for (let i = 0; i < 240; i++) {
      const py = y;
      v = Math.max(v - GRAVITY * h, -22);
      x += vx * h; y += v * h;
      if (x < ARENA.x0 + this.hw || x > ARENA.x1 - this.hw || y > 14.3) return false;
      if (lvl.wallAt(x, y + 0.5, this.hw * 0.9) || lvl.wallAt(x, y + 1.0, this.hw * 0.9)) return false;
      if (v <= 0) {
        const top = lvl.land(x, this.hw, py, y);
        if (top !== null) { const s = lvl.groundAt(x, top); this.arcSeg = s; return target ? s === target : !!s && s.y < this.y - 0.5; }
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ e4 "Mean"
  _e4Setup(clips) {
    this.homeX = this.x;
    this.atk = null; this.atkCd = rand(1, 2); this.spinYaw = 0; this.spinW = 0; this.shield = 0;
    const act = (name) => { const c = clips.find((k) => k.name === name); if (!c) return null; const a = this.mixer.clipAction(c); a.play(); a.timeScale = 0; a.weight = 0; return a; };
    this.spinAct = act('Spin'); this.stuckAct = act('Stuck'); this.dizzyAct = act('Dizzy');
    this.spinDur = this.spinAct ? this.spinAct.getClip().duration : 1.5;
    this.stuckT = 0;
    // dizzy stars: a tilted ring of little stars orbiting above the head
    this.dizzyStars = new THREE.Group();
    this.dizzyStars.position.y = E4.height * CHAR_SCALE * 1.02;
    for (let i = 0; i < 5; i++) {
      const st = new THREE.Mesh(starGeo(), new THREE.MeshBasicMaterial({ color: i % 2 ? '#fff3a0' : '#ffd23a', side: THREE.DoubleSide, toneMapped: false }));
      const a = (i / 5) * Math.PI * 2;
      st.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
      st.renderOrder = 10;
      this.dizzyStars.add(st);
    }
    this.dizzyStars.visible = false;
    this.root.add(this.dizzyStars);
    // tech wrist bands on both hands
    this.bands = [];
    for (const [bone, deg] of [['handL', 270], ['handR', 90]]) {
      const b = this.model.getObjectByName(bone);
      if (!b) continue;
      const band = makeWristband();
      band.scale.set(0.09, 0.135, 0.09); band.position.y = -0.025; band.rotation.y = (deg * Math.PI) / 180;
      b.add(band); this.bands.push(band);
    }
    // the tornado spin: whirl shells, wind slashes, dust and motion-blur ghosts of the body
    const skinned = []; this.model.traverse((o) => { if (o.isSkinnedMesh && !o.userData.outline) skinned.push(o); });
    const lite = PROFILES[this.g.profile] && PROFILES[this.g.profile].post === 'direct';
    this.spinFx = new SpinFX({ skinned, ghosts: lite ? 3 : 6 });
    this.spinFx.group.scale.setScalar(E4.height * CHAR_SCALE);
    this.spinFx.group.visible = false;
    this.root.add(this.spinFx.group);
    this.spinFx.attachGhosts(this.g.scene);
  }

  /** Is the dino standing on this e4's platform within sight? */
  _e4Sees() {
    const p = this.g.player;
    if (p.state !== 'alive' || !p.grounded || !this.groundSeg) return false;
    if (Math.abs(p.y - this.y) > 0.35 || p.groundSeg !== this.groundSeg) return false;
    return Math.abs(p.x - this.x) <= E4.sight;
  }

  _e4(dt) {
    const g = this.g, p = g.player, lvl = g.level;
    const A_ = this.atk;
    if (!A_) {
      // patrol near home; never jumps, never leaves the platform
      this.atkCd = Math.max(0, this.atkCd - dt);
      const spd = TYPES.mean.speed * g.difficulty * (this.angry ? E4_RAGE.walk : 1);
      const ahead = this.x + this.dir * (this.hw + 0.25);
      const outside = (this.x - this.homeX) * this.dir >= E4.patrol;
      if (outside || !lvl.groundAt(ahead, this.y) || lvl.wallAt(ahead, this.y + 0.5)) {
        this.dir = -this.dir;
        this.vx = Math.min(Math.abs(this.vx), spd) * this.dir;
      }
      this.vx = damp(this.vx, this.dir * spd, 10, dt);
      if (this.atkCd <= 0 && this._e4Sees()) {
        this.atk = { phase: 'windup', t: 0 };
        this.dir = p.x >= this.x ? 1 : -1;
        this.vx = 0;
        g.sfx.play('e4spin', { dur: this.angry ? E4_RAGE.windup : E4.windup });
        g.fx.dust(this.x, this.y, 6);
      }
      return;
    }
    A_.t += dt;
    if (A_.phase === 'windup') {
      this.vx = 0;
      if (A_.t >= (this.angry ? E4_RAGE.windup : E4.windup)) { A_.phase = 'charge'; A_.t = 0; g.fx.ring(this.x, this.y + 0.4, '#ff8a3a', 2.2, 0.25); g.fx.shake(0.1); }
    } else if (A_.phase === 'charge') {
      // slowly follow the dino left / right, staying on this platform (stops at the edge)
      if (p.state === 'alive' && Math.abs(p.x - this.x) > 0.15) this.dir = p.x > this.x ? 1 : -1;
      const ahead = this.x + this.dir * (this.hw + 0.2);
      const blocked = !lvl.groundAt(ahead, this.y) || lvl.wallAt(ahead, this.y + 0.5);
      this.vx = damp(this.vx, blocked ? 0 : this.dir * E4.chargeSpeed * g.difficulty * (this.angry ? E4_RAGE.chargeSpeed : 1), 6, dt);
      if (blocked && Math.sign(this.vx) === this.dir) this.vx = 0;
      if (this.grounded && Math.random() < dt * 14) g.fx.dust(this.x, this.y, 1, -this.dir);
      if (A_.t >= (this.angry ? E4_RAGE.charge : E4.charge)) { A_.phase = 'dizzy'; A_.t = 0; g.fx.stars(this.x, this.y + 1.3, 6); }
    } else {
      this.vx = damp(this.vx, 0, 8, dt);
      if (A_.t >= E4.dizzy) { const cd = this.angry ? E4_RAGE.cooldown : E4.cooldown; this.atk = null; this.atkCd = rand(cd[0], cd[1]); this.dir = p.x >= this.x ? 1 : -1; }
    }
  }

  /**
   * The Stuck clip throws Mean back onto his back, which carries his body away from the spot.
   * While it plays, slide the model so his hips stay over the egg's centre.
   */
  _e4Center() {
    this.model.position.set(0, 0, 0);
    if (this.state !== 'stuck' || !this.stuckAct) { this.ctr = null; return; }
    // centre on the body's real extent: sample a spread of skinned vertices (cheap) and take the
    // middle of their horizontal bounds, whatever pose or facing he fell in
    if (!this.bodyMesh) { let best = null; this.model.traverse((o) => { if (o.isSkinnedMesh && !o.userData.outline && (!best || o.geometry.attributes.position.count > best.geometry.attributes.position.count)) best = o; }); this.bodyMesh = best; }
    const m = this.bodyMesh; if (!m) return;
    this.root.updateMatrixWorld(true);
    const n = m.geometry.attributes.position.count, step = Math.max(1, Math.floor(n / 160));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i += step) {
      m.getVertexPosition(i, _t); _t.applyMatrix4(m.matrixWorld);
      if (_t.x < x0) x0 = _t.x; if (_t.x > x1) x1 = _t.x; if (_t.z < z0) z0 = _t.z; if (_t.z > z1) z1 = _t.z;
    }
    const s = this.pivot.scale, cx = (x0 + x1) / 2 - this.root.position.x, cz = (z0 + z1) / 2 - this.root.position.z;
    this.ctr ||= { x: cx, z: cz };
    this.ctr.x += (cx - this.ctr.x) * 0.5; this.ctr.z += (cz - this.ctr.z) * 0.5; // steady, no jitter
    this.model.position.set(-this.ctr.x / s.x, 0, -this.ctr.z / s.z);
  }

  /** e4's animation and spin effect (called from _visual in place of the walk-only drive). */
  _e4Visual(dt) {
    const A_ = this.atk;
    const inEgg = this.state === 'stuck' || this.state === 'egg' || this.state === 'roll';
    // spin speed (rad/s): ramps through the wind-up, full while charging, eases off in recovery
    let w = 0, clipT = null;
    if (A_ && this.state === 'walk') {
      if (A_.phase === 'windup') { const k = A_.t / E4.windup; w = E4.spinRate * k * k; clipT = Math.min(E4.windup, A_.t); }
      else if (A_.phase === 'charge') { w = E4.spinRate; clipT = E4.windup + 0.04; }
      else {
        // dizzy: the spin dies away in 0.4 s, then it stands swaying on the spot (no fall)
        const k = Math.min(1, A_.t / 0.4); w = E4.spinRate * (1 - k) ** 2;
        clipT = A_.t < 0.4 ? E4.windup + 0.04 : null;
      }
    }
    this.spinW = w;
    this.spinYaw += w * dt;
    if (!w) this.spinYaw = damp(this.spinYaw, Math.round(this.spinYaw / (Math.PI * 2)) * Math.PI * 2, 8, dt);
    // pick the clip: spin (attack), stuck (half egged), walk
    const dizzyNow = A_ && A_.phase === 'dizzy' && A_.t >= 0.4 && this.state === 'walk' && this.dizzyAct;
    const use = clipT !== null ? 'spin' : dizzyNow ? 'dizzy' : this.state === 'stuck' ? 'stuck' : 'walk';
    if (this.dizzyAct) {
      this.dizzyAct.weight = use === 'dizzy' ? 1 : 0;
      if (use === 'dizzy') this.dizzyAct.time = (A_.t - 0.4) % this.dizzyAct.getClip().duration;
    }
    this.walkAct.weight = use === 'walk' ? 1 : 0;
    if (this.spinAct) { this.spinAct.weight = use === 'spin' ? 1 : 0; if (clipT !== null) this.spinAct.time = clipT; }
    if (this.stuckAct) {
      this.stuckAct.weight = use === 'stuck' ? 1 : 0;
      // the fall-back follows the coverage: each egg hit takes him further down (1 stumbles, 2 sits, 3 lies)
      const goal = [0.2, 0.2, 0.38, 0.62][Math.min(3, Math.max(1, Math.round(this.cov)))]; // clip seconds: stumble, curl up, on his back
      this.stuckT = use === 'stuck' ? (this.stuckT < goal ? Math.min(goal, this.stuckT + dt) : Math.max(goal, this.stuckT - dt * 0.5)) : 0;
      this.stuckAct.time = this.stuckT;
    }
    // dizzy: sway and a ring of stars circling the head
    const dz = A_ && A_.phase === 'dizzy' && this.state === 'walk' ? Math.min(1, A_.t / 0.4) * Math.min(1, (E4.dizzy - A_.t) / 0.3) : 0;
    // being egged: a fast struggling shake, like the other aliens trapped in goo
    const shake = this.state === 'stuck' ? 1 : 0;
    this.model.rotation.z = Math.sin(this.t * 6.5) * (this.dizzyAct ? 0.04 : 0.13) * dz + Math.sin(this.t * 31) * 0.1 * shake;
    this.model.rotation.x = Math.cos(this.t * 6.5) * (this.dizzyAct ? 0.02 : 0.07) * dz + Math.sin(this.t * 23 + 1) * 0.05 * shake;
    this.dizzyStars.visible = dz > 0.01;
    if (this.dizzyStars.visible) {
      // orbit on a tilted ellipse; each star keeps facing the camera and twirls
      this.dizzyStars.scale.setScalar(dz);
      this.dizzyStars.children.forEach((st, i) => {
        const a = this.t * 4.5 + (i / 5) * Math.PI * 2;
        st.position.set(Math.cos(a) * 0.55, Math.sin(a) * 0.12, Math.sin(a) * 0.4);
        st.rotation.z += dt * 5;
        st.scale.setScalar(0.8 + 0.25 * Math.sin(a));
      });
    }
    // spinning, invincible: a hot glow pulsing over the body
    this.shield = Math.max(0, this.shield - dt * 3);
    if (this.invincible) this.flash = Math.max(this.flash, 0.22 + 0.12 * Math.sin(this.t * 30) + this.shield * 0.4);
    const fxK = Math.min(1, w / 12);
    this.spinFx.group.visible = fxK > 0.01 || this.spinFx.k > 0.02;
    this.spinFx.dir = this.dir;
    if (this.spinFx.group.visible || this.spinFx.k > 0) this.spinFx.update(dt, fxK, w);
    for (const b of this.bands) { b.visible = !inEgg || this.covVis < 3.5; b.userData.glow.emissiveIntensity = 1.3 + (w > 0 ? 1.2 + Math.sin(this.t * 25) * 0.5 : 0); }
  }

  /**
   * Patrol (e1, and e2 between shots): walk back and forth at a steady pace on the current platform,
   * turning at ledge edges (checked ahead, before stepping off) and at walls. Never jumps or chases;
   * after a knock-back it simply eases back to its walking speed.
   */
  /** e1 right beside another e1 on the same platform, both walking the same way: they split up. */
  _e1Split() {
    const lvl = this.g.level;
    for (const o of this.g.enemies) {
      if (o === this || (o.type !== 'basic' && !o.cfg.mini) || !o.alive || o.state !== 'walk' || !o.grounded || o.groundSeg !== this.groundSeg) continue;
      const dx = this.x - o.x;
      if (Math.abs(dx) > (this.hw + o.hw) + 0.35) continue;
      // walking toward each other they simply pass; walking the same way bunched up, the one behind
      // turns round so they split up
      if (this.dir !== o.dir) continue;
      const behind = dx * this.dir < 0 || (dx === 0 && this.g.enemies.indexOf(this) < this.g.enemies.indexOf(o));
      if (!behind) continue;
      const away = -this.dir;
      // only if there is floor to walk on that way (otherwise the edge turns it back)
      if (lvl.groundAt(this.x + away * (this.hw + 0.25), this.y) && !lvl.wallAt(this.x + away * (this.hw + 0.25), this.y + 0.5)) this.dir = away;
      return;
    }
  }

  _patrol(dt, spd, range = 0) {
    const lvl = this.g.level;
    const ahead = this.x + this.dir * (this.hw + 0.25);
    // range > 0: only pace that far either side of its post (set where it first lands)
    if (range && this.post === undefined) this.post = this.x;
    const outside = range && (this.x - this.post) * this.dir >= range;
    if (outside || !lvl.groundAt(ahead, this.y) || lvl.wallAt(ahead, this.y + 0.5)) {
      this.dir = -this.dir;
      this.vx = Math.min(Math.abs(this.vx), spd) * this.dir; // no momentum carried over the edge
    }
    this.vx = damp(this.vx, this.dir * spd, 10, dt);
  }

  /**
   * e2: patrols its platform; every 2-3 s (own random timer) it decides - half the time it stops,
   * turns to the dino's side (left or right only), aims for 0.4-0.7 s, fires one straight horizontal
   * bolt, holds still briefly, then patrols again with a 2-3 s cooldown before it may shoot again.
   */
  _e2(dt, spd) {
    const g = this.g, p = g.player;
    this.shootCd = Math.max(0, this.shootCd - dt);
    if (this._planted()) {
      this.vx = 0; // completely still through wind-up, firing and recovery
      if (this.charge > 0) {
        this.charge -= dt;
        this.flash = 0.35 + Math.sin(this.t * 40) * 0.35; // the warning glow
        if (this.charge <= 0) this._fire();
      } else this.holdT -= dt;
      return;
    }
    // e2 is a stationary turret: it stays on its spot and just turns to face the dino
    this.vx = damp(this.vx, 0, 10, dt);
    if (p.state === 'alive' && Math.abs(p.x - this.x) > 0.3) this.dir = p.x >= this.x ? 1 : -1;
    if (this.robot) {
      // the turret fires on its own steady beat (with a little wobble), but only when it's fair:
      //  - the dino is roughly on its level (no shots at someone two floors up)
      //  - not in its first second (after appearing or breaking out of an egg), the first second of
      //    the level, or the first second after the dino respawns
      //  - fewer than E2_MAX_SHOTS e2 bolts already flying, and not on the same beat as another e2
      // The wind-up starts so the bolt leaves on the beat.
      this.liveT = (this.liveT || 0) + dt;
      if (this.shootCd > E2_CHARGE || p.state !== 'alive') return;
      const level = Math.abs(p.y - this.y) < 1.6;
      // a wall between the turret and the dino (at bolt height): it holds its fire until the dino steps out,
      // so its charge glow always means real danger
      const by = this.y + 0.7, x0 = Math.min(p.x, this.x), x1 = Math.max(p.x, this.x);
      const blocked = g.level.walls.some((w) => w.x1 > x0 && w.x0 < x1 && by > w.y0 && by < w.y1);
      const settled = this.liveT > 1 && g.stageTime > 1 && g.stageTime - (g.respawnAt ?? -9) > 1;
      const flying = g.hazards.filter((h) => h.kind === 'plasma' && h.fromE2 && !h.dead).length;
      const clash = g.stageTime - (g.lastE2Shot ?? -9) < E2_GAP;
      if (!level || blocked || !settled || flying >= E2_MAX_SHOTS || clash) { this.shootCd = E2_CHARGE; return; } // ready, holding fire
      this.dir = p.x >= this.x ? 1 : -1;
      this.charge = E2_CHARGE;
      g.lastE2Shot = g.stageTime + E2_CHARGE; // when this one will leave
      g.sfx.play('e2charge', { dur: this.charge });
      return;
    }
    this.decideT -= dt;
    if (this.decideT <= 0) {
      this.decideT = rand(2, 3);
      if (this.shootCd <= 0 && p.state === 'alive' && Math.random() < 0.5) {
        this.dir = p.x >= this.x ? 1 : -1;
        this.vx = 0;
        this.charge = rand(0.4, 0.7);
        g.sfx.play('charge', { dur: this.charge });
      }
    }
  }

  _fire() {
    const g = this.g;
    let px = this.x + this.dir * 0.5, py = this.y + 0.75;
    if (this.gun) {
      this.gun.localToWorld(_v.set(0, 0.36, 1.3));
      px = this.x + this.dir * Math.abs(_v.x - this.x); py = _v.y; // muzzle, on the facing side
      this.recoil = 1;
      g.fx.glow(px, py, '#d040ff', 1.4, 0.15);
    } else if (this.robot) {
      // out of the robot's built-in cannon (front, about half its height)
      // the original e2's shot: the same purple plasma bolt and muzzle glow as the ray gun
      px = this.x + this.dir * 0.62; py = this.y + 0.62;
      g.fx.glow(px, py, '#d040ff', 1.4, 0.15);
      this.recoil = 1; // kicks back (see _visual)
    }
    // straight left or right, never up, down or homing
    const bolt = new Plasma(g, px, py, this.dir * 6.5 * (this.angry ? 1.3 : 1), 0, '#d040ff');
    bolt.fromE2 = !!this.robot;
    g.hazards.push(bolt);
    g.sfx.play(this.robot ? 'e2shot' : 'plasma');
    this.sq = -0.2;
    this.holdT = 0.35;          // brief recovery, still planted
    // robot: its own beat (set per robot) +- a small wobble, 20% quicker once enraged (HURRY UP)
    this.shootCd = this.robot ? (this.beat || E2_EVERY) * (this.angry ? 0.8 : 1) + rand(-E2_WOBBLE, E2_WOBBLE) : rand(2, 3);
  }

  _stuck(dt) {
    const g = this.g;
    this.vx = damp(this.vx, 0, 8, dt);
    stepBody(this, g.level, dt);
    this.decayT += dt;
    if (this.decayT > 2.4) {
      this.cov -= dt * 0.75;
      if (Math.random() < dt * 5) {
        g.fx.shell(this.x, this.y + (this.cov / 4) * EGG_H, 1, 0.4, this.y);
        g.sfx.play('crack');
      }
      if (this.cov <= 0) {
        this.cov = 0;
        this.state = 'walk';
        // shaking free: a little straight-up hop (~0.5 high), never enough to reach another platform
        if (!this.cfg.e4) { this.vy = 6.5; this.vx = 0; this.sq = 0.25; g.fx.dust(this.x, this.y, 4); }
        this.calmT = 1.5; // and no platform jumps for a moment, so breaking out never looks like a leap
      }
    }
  }

  _egg(dt) {
    const g = this.g, p = g.player;
    this.vx = damp(this.vx, 0, 4, dt);
    if (this.bumpLeft > 0) { // hopping one tile off the border wall (see hitByShot)
      const step = Math.min(this.bumpLeft, dt * 6), nx = this.x + this.bumpDir * step;
      if (g.level.wallAt(nx + this.bumpDir * BALL_R, this.y + BALL_R)) this.bumpLeft = 0; // a pillar in the way: stop there
      else { this.x = nx; this.bumpLeft -= step; }
    }
    const res = stepBody(this, g.level, dt);
    if (res.wall) this.vx = -this.vx * 0.3;
    if (res.landed && res.landV < -7) {
      this.vy = -res.landV * 0.3;
      this.sq = -0.25;
      g.fx.dust(this.x, this.y, 6);
      g.sfx.play('bounce');
    }
    this.eggT += dt;
    const warn = HATCH_TIME - 2;
    if (this.eggT > warn) {
      const k = (this.eggT - warn) / 2;
      this.eggTip.rotation.z = Math.sin(this.t * (20 + k * 30)) * 0.12 * (0.3 + k);
      if (Math.random() < dt * (3 + k * 10)) { g.sfx.play('wobble'); g.fx.shell(this.x, this.y + 1.1, 1, 0.3, this.y); }
    } else this.eggTip.rotation.z = damp(this.eggTip.rotation.z, 0, 10, dt);
    if (this.eggT > HATCH_TIME) { this.hatch(); return; }
    // a full egg can't be pushed: the dino just stands against it (jump over it, or hit it to roll it)
    if (p.state === 'alive' && Math.abs(p.y - this.y) < 0.7) {
      const dx = this.x - p.x;
      const minD = BALL_R + p.hw;
      if (Math.abs(dx) < minD) p.x = this.x - (Math.sign(dx) || p.facing) * minD;
    }
  }

  _roll(dt) {
    const g = this.g;
    this.rollT += dt;
    this.vx = this.rollDir * ROLL_SPEED; // full speed always, also while falling off a ledge
    const res = stepBody(this, g.level, dt);
    if (res.wall) {
      this.rollDir = -res.wall;
      this.wallHits++;
      this.sq = -0.3;
      g.fx.dust(this.x + res.wall * BALL_R, this.y + BALL_R, 8, -res.wall);
      if (!g.fx.hc('Hit_11', this.x + res.wall * BALL_R, this.y + BALL_R, { scale: 0.28, rot: res.wall > 0 ? Math.PI / 2 : -Math.PI / 2 }))
        g.fx.ring(this.x + res.wall * BALL_R, this.y + BALL_R, '#ffffff', 2, 0.25);
      g.fx.shake(0.22);
      g.sfx.play('bounce');
      // total wall hits before it breaks, set when it was kicked (see kick)
      if (this.wallHits >= (this.rollLimit || 3)) { this.shatter(this.rollDir); return; } // pieces fly back off the wall
    }
    if (res.landed && res.landV < -6) {
      // lands without a hop and rolls straight on: just a squash, dust and a thud
      this.sq = -0.25;
      g.fx.dust(this.x, this.y, 10);
      g.fx.shake(0.15);
      g.sfx.play('bounce');
    }
    if (this.rollT > 9) { this.shatter(); return; }
    // trail: a ribbon behind the rolling egg, plus a few sparkles
    if (!this.rtrail) this.rtrail = g.fx.trail({ width: 1.15, color: '#fff3b0', color2: '#ff8ae0', life: 0.22, z: 0.15 });
    this.rtrail.push(this.x, this.y + BALL_R);
    if (Math.random() < 0.45) g.fx.burst(this.x - this.rollDir * 0.3, this.y + BALL_R + rand(-0.3, 0.3), { count: 1, colors: ['#ffe066', '#ffffff', '#ff8ae0'], speed: [0.5, 2], size: [0.3, 0.6], life: [0.2, 0.4], angle: this.rollDir > 0 ? Math.PI : 0, spread: 0.6 });
    if (this.grounded && Math.random() < 0.5) g.fx.dust(this.x, this.y, 1, -this.rollDir);
    // plough through other aliens
    const cx = this.x, cy = this.y + BALL_R;
    for (const e of g.enemies) {
      if (e === this || !e.alive) continue;
      if (e.state === 'walk' || e.state === 'air' || e.state === 'stuck') {
        if (Math.abs(e.x - cx) < BALL_R + e.hw && cy > e.y - BALL_R && cy < e.y + e.h + BALL_R) {
          if (e.invincible) {
            // the spinning e4 is a bumper: the rolling egg bounces off it like off a wall and rolls back
            // the way it came (it counts as one of the egg's wall bounces, so it still breaks at the limit)
            const d = this.rollDir, hx = e.x - d * e.hw; // contact point on e4's side
            this.x = hx - d * BALL_R;
            if (!g.fx.hc('Hit_06', hx, cy, { scale: 0.38 })) {
              g.fx.ring(hx, cy, '#ff8a3a', 3, 0.3, 1.4);
              g.fx.sparks(hx, cy, '#ffb347', 30, 1.5);
              g.fx.glow(hx, cy, '#ff9a40', 3, 0.2);
            }
            g.fx.dust(this.x, this.y, 8, -d);
            g.fx.shake(0.3);
            g.hitstop(0.06);
            e.deflect(hx, cy, -d);
            this.rollDir = -d;
            this.sq = -0.3;
            g.sfx.play('bounce');
            if (++this.wallHits >= (this.rollLimit || 3)) this.shatter(-d); // pieces fly back off e4
            return;
          }
          this.combo++;
          e.killBy(this.rollDir, this.combo);
        }
      } else if (e.state === 'egg') {
        if (Math.hypot(e.x - cx, e.y + BALL_R - cy) < BALL_R * 2) {
          this.combo++;
          const d = Math.sign(e.x - cx) || this.rollDir;
          e.combo = this.combo;
          e.kick(d);
          e.vy = 9;
          g.fx.text('CHAIN!', e.x, e.y + 1.6, 'cyan', 0.7);
        }
      }
    }
    // bounce the player (harmless ride)
    const p = g.player;
    if (p.state === 'alive' && !p.bounced && p.vy <= 2 && Math.abs(p.x - cx) < BALL_R + p.hw && p.y < cy + BALL_R && p.y + p.h > cy - BALL_R) {
      p.bounceOff(this.rollDir);
    }
    // the boss can be struck
    if (g.boss && g.boss.hitTest(cx, cy, BALL_R)) {
      this.combo++;
      g.boss.damage(6 + this.combo, cx, cy, 'egg');
      this.shatter(-this.rollDir);
    }
  }

  _dying(dt) {
    const g = this.g;
    this.dieT += dt;
    this.vy -= 24 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    this.root.rotation.z += dt * 13 * this.spinDir;
    this.root.rotation.x += dt * 6;
    // a trail of goop (its own colour) as it spins away
    const G = this.goop;
    if (Math.random() < 0.7) g.fx.burst(this.x, this.y + 0.5, { count: 1, colors: [G.light, G.mid, G.dark], speed: [0, 1], size: [0.4, 0.8], life: [0.2, 0.4], z: this.z });
    if (this.dieT > 1.15) {
      // pops in a splat of goop
      g.fx.glow(this.x, this.y + 0.5, G.light, 6, 0.35, this.z);
      if (!g.fx.hc('Splash_01', this.x, this.y + 0.5, { scale: 0.3, recolor: G.fx, z: this.z + 0.3 }))
        g.fx.burst(this.x, this.y + 0.5, { count: 14, colors: [G.light, G.mid], speed: [4, 9], size: [0.4, 0.9], life: [0.3, 0.6], shape: 1, spin: 8, z: this.z });
      g.fx.burst(this.x, this.y + 0.5, { count: 12, colors: [G.mid, G.dark, G.light], speed: [3, 8], size: [0.18, 0.35], life: [0.4, 0.7], gravity: 16, shape: SHAPE.DISC, additive: false, z: this.z });
      g.sfx.play('ko');
      this.remove();
    }
  }

  _visual(dt) {
    const t = this.t;
    const encased = this.state === 'egg' || this.state === 'roll';
    const target = encased ? 4 : this.cov;
    this.covV += ((target - this.covVis) * 240 - this.covV * 16) * dt;
    this.covVis += this.covV * dt;
    if (target === 0 && this.covVis < 0.05) { this.covVis = 0; this.covV = 0; }
    const showEgg = this.covVis > 0.04 && this.state !== 'dying' && this.state !== 'spawn';
    this.eggSpin.visible = showEgg;
    // cracks spread over the last few seconds before the alien breaks out
    this.crackU.value = encased ? clamp((this.eggT - (HATCH_TIME - 3.5)) / 3.3, 0, 1) : 0;
    this.clip.constant = encased && this.covVis > 3.85 ? 1e5 : this.y + clamp(this.covVis / 4, 0, 1.08) * EGG_H;
    if (encased && this.covVis > 3.85) this.model.visible = false;
    else if (this.state !== 'spawn') this.model.visible = true;

    // egg orientation: tipped on its side while rolling, spinning with travel
    this.eggTip.rotation.x = damp(this.eggTip.rotation.x, this.state === 'roll' ? Math.PI / 2 : 0, 14, dt);
    if (this.state === 'roll') this.eggSpin.rotation.z -= (this.vx * dt) / BALL_R;
    else if (this.state === 'egg') this.eggSpin.rotation.z = damp(this.eggSpin.rotation.z, -(this.spinPush || 0) * 0.3, 6, dt);
    else this.eggSpin.rotation.z = 0;

    // pops and squash
    this.popV += (-this.pop * 260 - this.popV * 14) * dt;
    this.pop += this.popV * dt;
    this.sqV += (-this.sq * 260 - this.sqV * 15) * dt;
    this.sq += this.sqV * dt;
    const sy = 1 + this.sq;
    const sxz = 1 / Math.sqrt(Math.max(0.3, sy));
    this.pivot.scale.set(sxz * (1 + this.pop * 0.3), sy * (1 + this.pop * 0.3), sxz * (1 + this.pop * 0.3));
    this.eggSpin.scale.set((1 + this.pop * 0.12) * sxz, (1 + this.pop * 0.12) * sy, (1 + this.pop * 0.12) * sxz);
    if (this.state === 'spawn') this.pivot.scale.multiplyScalar(this.shown ? 1 : 0.001);

    // facing
    const yaw = this.dir > 0 ? FACE_R : FACE_L;
    if (this.cfg.e4) {
      this.faceYaw = damp(this.faceYaw ?? yaw, yaw, 12, dt);
      this.model.rotation.y = this.faceYaw + this.spinYaw;
    } else this.model.rotation.y = damp(this.model.rotation.y, yaw, this._planted() ? 24 : 12, dt); // snap round quickly to aim
    // tumbling out of the boss's mouth: spins about its middle, grows out of the mouth, settles on landing
    if (this.spat) this.pivot.rotation.z = this.tumble;
    else if (this.tumble) { this.tumble = damp(this.tumble, 0, 14, dt); if (Math.abs(this.tumble) < 0.002) this.tumble = 0; this.pivot.rotation.z = this.tumble; }
    if (this.spatAge !== undefined) {
      const hc = this.h * 0.5, a = this.pivot.rotation.z;
      this.pivot.position.set(hc * Math.sin(a), hc * (1 - Math.cos(a)), 0);
      if (this.spatAge < 0.3) { const k = this.spatAge / 0.3; this.pivot.scale.multiplyScalar(0.3 + 0.7 * k * (2 - k)); }
    }

    // skeletal animation: the walk cycle, paced by speed; flailing fast when stuck in egg goo,
    // frozen mid-stride in the air, paused while charging a shot
    const speed = Math.abs(this.vx);
    let rate = 0;
    if (this.state === 'stuck') rate = 1.1;
    else if (this.state === 'walk') rate = this._planted() ? 0 : Math.min(1.4, speed / 1.9); // steps match ground speed (no foot sliding when slow)
    else if (this.state === 'air' || this.state === 'dying') { rate = 0; this.walkT = damp(this.walkT, this.walkDur * 0.27, 10, dt); }
    if (this.cfg.e4 && this.state === 'walk' && !this.atk) rate = Math.min(1.6, 0.25 + Math.abs(this.vx) / 1.4);
    if (this.cfg.e4 && this.state === 'stuck') rate = 0;
    this.walkT = (this.walkT + dt * rate) % this.walkDur;
    this.walkAct.time = this.walkT;
    if (this.cfg.e4) this._e4Visual(dt);
    if (this.cfg.e3) {
      this.e3rig ||= rigE3(this.model);
      poseE3(this.e3rig, this.t, {
        walk: this.state === 'walk' ? Math.min(1, Math.abs(this.vx) / 0.8) : 0,
        phase: this.walkT / this.walkDur,
        stuck: this.state === 'stuck' ? 1 : 0,
        air: this.state === 'air' ? 1 : 0,
      });
    }
    // while the shell grows round it, shrink the alien so the helmet, ear cups and antenna stay
    // inside the egg instead of poking through its walls
    const inEgg = this.state === 'stuck' || this.state === 'egg' || this.state === 'roll';
    const cv = clamp(this.covVis / 4, 0, 1);
    // inside the egg it shrinks to fit the shell (e4 lies down; the wide robot needs more)
    const fit = inEgg ? (this.cfg.e4 ? 1 - 0.6 * cv * cv : this.robot ? 1 - 0.5 * cv : this.cfg.mini ? 1 - 0.5 * cv : 1 - 0.26 * cv) * (1 + (1 / this.sizeK - 1) * cv) : 1; // e4 lies down: shrinks late and further // e4 lies down: shrink more to stay inside
    this.fitK = damp(this.fitK ?? 1, fit, 14, dt);
    this.model.scale.setScalar(this.baseScale * this.fitK);
    // Bones we adjust after the animation (head tilt, arms holding the gun) are put back to the
    // clean animated pose first: with the clip paused (aiming, mid-air) the mixer does not
    // re-apply an unchanged pose, so tweaks would otherwise pile up frame after frame and spin
    // the head round.
    if (!this.tweaked) {
      this.tweaked = [this.headBone, ...(this.armNeg || []), ...(this.armPos || [])].filter(Boolean);
      this.cleanQ = this.tweaked.map((b) => b.quaternion.clone());
    } else this.tweaked.forEach((b, i) => b.quaternion.copy(this.cleanQ[i]));
    this.mixer.update(0);
    if (this.cfg.e4) this._e4Center();
    this.tweaked.forEach((b, i) => this.cleanQ[i].copy(b.quaternion));
    if (this.headBone) {
      if (this.state === 'stuck') this.headBone.rotation.z += Math.sin(t * 13) * 0.07;
      if (this.angry && this.state === 'walk') this.headBone.rotation.x += Math.sin(t * 25) * 0.06;
      if (this.charge > 0) this.headBone.rotation.x -= 0.25;
    }
    this.paint.bulbOn.value = this.charge > 0 ? 1.5 + Math.sin(t * 40) * 0.8 : 1;
    if (this.robot) {
      // the robot glides on its base: a little hover bob, and its cannon glows as it charges
      const hov = this.model.visible && !inEgg && this.state !== 'dying';
      this.model.position.y = hov ? 0.03 + Math.sin(this.t * 6) * 0.03 : 0;
      // recoil: a quick shove back away from the shot and a slight tip backwards, then it
      // settles forward again
      this.recoil = Math.max(0, (this.recoil || 0) - dt * 4.5);
      const k = hov ? this.recoil * this.recoil : 0;
      this.model.position.x = -this.dir * 0.14 * k;
      this.pivot.rotation.z = this.dir * 0.12 * k;
      // caught (partly or fully egged): it trembles and its turret swivels left and right, panicking
      const caught = this.state === 'stuck' || this.state === 'egg';
      if (caught) { this.charge = 0; this.liveT = 0; } // an egged robot can't fire (and the shell mustn't glow); a second's grace once it's out
      else if (this.charge > 0) this.flash = Math.max(this.flash, 0.3 + 0.25 * Math.sin(t * 40));
      this.panic = damp(this.panic || 0, caught ? 1 : 0, 8, dt);
      this.model.position.x += Math.sin(t * 55) * 0.025 * this.panic;
      this.pivot.rotation.y = Math.sin(t * 7) * 0.9 * this.panic;
    }
    if (this.gun) this.gun.visible = !inEgg; // the gun would poke out of the shell
    if (this.gun) {
      // two-handed hold: the gun sits in front of the belly, barrel forward (bobbing with the walk,
      // levelled while charging, kicking back on firing) and both arms bend to reach it - the
      // camera-side hand on the grip, the other under the barrel
      this.recoil = Math.max(0, this.recoil - dt * 5);
      const bob = Math.sin(this.walkT / this.walkDur * Math.PI * 4);
      this.gun.position.set(0, 1.08 + bob * 0.03, 0.55 - this.recoil * 0.3);
      const aim = this.charge > 0 ? -0.04 : 0.12 + bob * 0.03;
      this.gun.rotation.set(aim - this.recoil * 0.45, 0, 0);
      this.model.updateMatrixWorld(true);
      const front = this.dir > 0 ? [this.armNeg, this.handNeg] : [this.armPos, this.handPos];
      const back = this.dir > 0 ? [this.armPos, this.handPos] : [this.armNeg, this.handNeg];
      if (this.model.visible && this.state !== 'stuck' && this.state !== 'dying') {
        reach(front[0], front[1], this.gun.localToWorld(_t.set(0, 0.02, -0.02)));
        reach(back[0], back[1], this.gun.localToWorld(_t.set(0, 0.08, 0.17)));
      }
      const orb = this.gun.userData.orb;
      orb.emissiveIntensity = this.charge > 0 ? 1.6 + Math.sin(t * 40) * 0.9 : 0.75;
    }
    // enraged: a red-hot glow pulsing through the body and puffs of steam off the head (all aliens)
    let fl = this.flash, flC = this.invincible ? E4_GLOW : this.state === 'dying' ? this.goop.col : undefined;
    const raging = this.angry && this.alive && this.model.visible && (this.state === 'walk' || this.state === 'air');
    if (raging) {
      // a hot red throb, like a pounding heartbeat: strong at the beat, calmer between
      const beat = Math.max(0, Math.sin(this.t * 8.5)) ** 3;
      const rage = 0.08 + 0.3 * beat;
      if (rage > fl) { fl = rage; flC = RAGE_GLOW; }
      // and steam puffing out of both sides of its head
      this.steamT = (this.steamT || 0) - dt;
      if (this.steamT <= 0) {
        this.steamT = 0.2 + Math.random() * 0.14;
        const top = this.cfg.e3 ? 1.15 : this.cfg.e4 ? 1.75 : 1.55, side = (this.steamSide = -(this.steamSide || 1));
        this.g.fx.smoke(this.x + side * 0.38, this.y + top, 1, '#ffe2d8', 0.16, [0.22, 0.38], [0.5, 0.8]);
      }
    }
    A.setFlash(this.model, fl, flC);
    // outlines off on the Performance / Battery saver settings (weaker phones): the hero keeps his
    const ol = !(this.g.profile === 'low' || this.g.profile === 'saver');
    if (this.outlines && this.outlines.length && this.outlines[0].visible !== ol) for (const s of this.outlines) s.visible = ol;
    A.setFlash(this.egg, this.flash * 0.7);
    this._sync();
  }

  /** Aliens never walk through each other: whenever two overlap on the same level, one steps back a lane
   *  and passes behind, then steps back into line once clear. Who stays in front, for every pair:
   *  1. the e2 turret, always
   *  2. then anything standing still (an e4 winding up, spinning or dizzy, a trapped alien or an egg)
   *     beats anything walking or jumping
   *  3. a tie: the one that appeared later in the stage steps back (always the same one, no flicker) */
  _passBehind(dt) {
    let want = 0;
    if (!this.robot && ['walk', 'air', 'stuck', 'egg'].includes(this.state) && !this.spat) {
      const list = this.g.enemies, me = list.indexOf(this);
      const rank = (e) => (e.robot ? 2 : (e.state === 'stuck' || e.state === 'egg' || (e.cfg.e4 && e.atk)) ? 1 : 0);
      const mine = rank(this);
      for (const o of list) {
        if (o === this || !o.alive || o.spat || ['spawn', 'dying', 'roll'].includes(o.state) || Math.abs(o.y - this.y) > 0.8) continue;
        const theirs = rank(o);
        if (theirs < mine || (theirs === mine && me < list.indexOf(o))) continue; // this one stays in front
        const gap = Math.abs(o.x - this.x) - (o.hw + this.hw);
        // ease in over the last stretch before they'd touch, fully back while overlapping
        want = Math.max(want, 1 - Math.min(1, Math.max(0, gap) / 0.9));
      }
    }
    this.passK = damp(this.passK || 0, want, 7, dt);
    if (this.passK < 0.002 && want === 0) this.passK = 0;
  }

  _sync() {
    // on the rope bridge: ride the dip
    this.root.position.set(this.x, this.y - (this.y < 0.08 ? sagAt(this.x) : 0), this.z - PASS_Z * (this.passK || 0));
    if (this.blob) placeBlob(this.blob, this.g.level, this.x, this.root.position.y, this.shown !== false && !this.spat && this.state !== 'dying' && (this.model.visible || this.egg.visible));
  }

  remove() {
    if (this.dead) return;
    this.dead = true;
    if (this.rtrail) this.rtrail.stop();
    if (this.spatTrail) this.spatTrail.stop();
    this.g.scene.remove(this.root);
    for (const m of [...this.model.userData.mats, ...this.egg.userData.mats]) m.dispose();
    if (this.gun) this.gun.userData.orb.dispose();
    if (this.spinFx) for (const gh of this.spinFx.ghosts) { this.g.scene.remove(gh); gh.material.dispose(); }
    this.beam.material.dispose();
    if (this.blob) this.blob.material.dispose();
  }
}
