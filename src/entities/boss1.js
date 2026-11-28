import * as THREE from 'three';
import { PhysMat } from '../quality.js';
import { cartoonEyes, cartoonTeeth } from './gorgoface.js';
import * as A from '../assets.js';
import { damp, rand, clamp } from './physics.js';
import { Enemy } from './enemy.js';
import { ARENA } from '../world/level.js';
import { makeBeam, makeHunterUfo } from './boss.js';
import { SHAPE } from '../engine/fx.js';

// Boss 1 - the green monster (assets/monster.glb: Run, Jump, Roar, Death, Skit, Turn).
// It walks the floor and has four attacks, each with a clear tell:
//   ROAR -> CHARGE   roars ("ROAR!" out of its mouth), charges to the wall, turns, pauses 1 s,
//                    charges back (enraged: crosses four times, shorter pauses)
//   SPIT E1          mouth open, e1s fly out on visible arcs and land on platforms, then patrol
//   FIREBALLS        a glowing line shows the height first: LOW = jump it, HIGH = stay down
//   VACUUM           inhales; wind and leaves stream into its mouth; the dino is pulled in,
//                    harder the closer it is, but can always run away (pull < run speed)
// It is only hurt by rolling eggs. At 50% HP it enrages: everything faster, charge x4.
// Facing: the model is posed facing +X; facing left mirrors it (scale.x = -1), so the one
// turning clip works both ways.

// the entrance beam's shape: a cone, a quarter as wide at the top (the saucer) as at the bottom
const CONE_GEO = new THREE.CylinderGeometry(0.25, 1, 1, 32, 1, true);
CONE_GEO.translate(0, -0.5, 0);
const SIZE = 0.82;           // overall size: keeps its head and the bigger horns under the shelves 5 tiles up
const SCALE = 0.72 * SIZE;   // model is ~5.6 tall standing -> ~4 in game at full size (a dino is ~1.3)
const YAW = Math.PI / 2 - 0.32; // facing +X with a little turn toward the camera
const HALF_LEN = 2.9 * SIZE; // half its body length along x (for walls and hits)
const BODY_H = 3.8 * SIZE;   // hurt box height
// Facial expressions, layered on top of whatever clip is playing (the model has no face shapes,
// so it's done with its face bones). close: upper lids down (1 = shut, below 0 = wide open);
// slant: upper lids tilted in toward the nose (angry brows; negative = droopy, dopey); lower:
// lower lids up; jaw: mouth opened extra; eye: eye size; glow: how hot the eyes burn.
const FACES = {
  calm:   { close: 0.35, slant: 0.35, lower: 0.10, jaw: 0.00, eye: 1.00, glow: 0.35 },
  angry:  { close: 0.55, slant: 0.65, lower: 0.30, jaw: 0.06, eye: 0.95, glow: 0.75 },
  roar:   { close: 0.40, slant: 0.75, lower: 0.15, jaw: 0.00, eye: 1.12, glow: 1.00 },
  shoot:  { close: 0.80, slant: 0.70, lower: 0.45, jaw: 0.00, eye: 0.90, glow: 1.10 }, // squints as it fires
  inhale: { close: -0.15, slant: 0.15, lower: -0.05, jaw: 0.45, eye: 1.28, glow: 0.60 }, // wide-eyed, mouth gaping, sucking in
  hurt:   { close: 1.05, slant: 0.05, lower: 0.85, jaw: 0.28, eye: 0.85, glow: 0.05 }, // eyes squeezed shut, yelp
  dazed:  { close: 0.70, slant: -0.30, lower: 0.05, jaw: 0.20, eye: 1.05, glow: 0.12 }, // droopy, mouth hanging open
  dead:   { close: 1.12, slant: 0.00, lower: 0.90, jaw: 0.22, eye: 0.85, glow: 0.00 }, // K.O.: eyes shut tight, out cold
  blow:   { close: 0.50, slant: 0.40, lower: 0.35, jaw: 0.30, eye: 1.06, glow: 0.80 }, // spitting: jaw thrown wide as each e1 shoots out
};
// entrance timing: the digital scan starts at scanAt and takes scan seconds; the saucer leaves
// at leave. beamWidth: the beam's half-width, wide enough to hold its whole body
const ENTRY = { scanAt: 1.9, scan: 2.6, leave: 4.75, beamWidth: 2.9 * SIZE * 1.15 };
// flinch when an egg hits it (also a smaller kick back when it fires an e1 out of its mouth)
const FLINCH = { t: 0.35, tilt: 0.16, push: 0.35 };
// It charges until it reaches the stone blocks at each end of the arena (or the arena wall);
// a dino standing on top of a block is out of its reach.
const MAX_HP = 56;           // rolling eggs do 6 + combo (7 for a single egg): 8 clean hits
const MAX_SPAWN = 4;         // with this many aliens already out, it doesn't spit
// crashing into an end block: how far past the old stop point it gets (touching the block), how far it
// bounces back and how high, how far the head snaps back (radians), and how long it stays dazed
const TURN_JUMP = 2.7;     // how high it jumps when turning round at a wall: reaches a dino standing on the shelf above
const WALL_HIT = { reach: 0.1, back: 1.1, backT: 0.32, hop: 0.3, tilt: 0.2, dazed: 0.8, dazedRage: 0.55 };

const CFG = {
  calm: { idle: [1.1, 1.6], anim: 1, charge: 8.5, wallPause: 1.0, crossings: 2, fireSpeed: 10, fireballs: [5, 6], slow: 0.55,
    spitCount: 2, vacWind: 0.6, vacTime: 3.0, vacFar: 1.2, vacNear: 4.9, vacRecover: 0.9 },
  rage: { idle: [0.6, 0.9], anim: 1.3, charge: 9.6, wallPause: 0.45, crossings: 4, fireSpeed: 12.5, fireballs: [7, 8], slow: 0.55,
    spitCount: 2, vacWind: 0.35, vacTime: 3.4, vacFar: 1.5, vacNear: 5.6, vacRecover: 0.5 },
};
// Beats of the Roar clip (seconds of clip time), measured from the model:
//   0 -> 0.33  wind-up: the head pulls back and down, jaw half open
//   0.37->0.50 the lunge: head snaps forward and up
//   0.50->0.80 mouth wide open, head thrust out (the roar itself)
//   0.80->1.29 mouth closes, head settles back
// Every attack fires on these beats, so what comes out of the mouth comes out as it opens.
// how far (radians) the head tips back up while it holds the vacuum, so it sucks forward, not at the floor
const HEAD_LIFT = -0.6; // negative X tips this rig's head up (checked by rendering the model side-on)
const R_LUNGE = 0.5, R_WIDE = 0.62, R_CLOSE = 0.8, R_END = 1.29;
const FIRE_Z = 1.3; // in front of the boss's head, so it is seen leaving the mouth
const LOW_Y = 0.55, HIGH_Y = 2.15, FIRE_R = 0.45;
const _v = new THREE.Vector3(), _m = new THREE.Vector3();
const _fq = new THREE.Quaternion(), _fq2 = new THREE.Quaternion(), _fe = new THREE.Euler(); // face posing

// The authored clips need trimming to loop cleanly: the Run clip holds about two strides and
// the second doesn't end where the first starts (a pop every loop), and the Skit clip is a
// twitchy fidget with sudden lunges. Keep one stride of Run, and the smooth breathing dip at the
// start of Skit (played back and forth) as the idle.
let _loopable = null;
function loopableClips() {
  if (_loopable) return _loopable;
  const fps = 24;
  _loopable = A.clips('Monster').map((c) => {
    if (c.name === 'Run') {
      // the frame (past the first third) whose pose best matches frame 0 closes the stride
      const n = Math.round(c.duration * fps);
      let best = n, bestD = Infinity;
      for (let f = Math.round(n * 0.35); f <= n; f++) {
        let d = 0;
        for (const t of c.tracks) {
          const k = t.getValueSize(), i = Math.min(f, t.times.length - 1);
          for (let j = 0; j < k; j++) { const e = t.values[i * k + j] - t.values[j]; d += e * e; }
        }
        if (d < bestD) { bestD = d; best = f; }
      }
      return THREE.AnimationUtils.subclip(c, 'Run', 0, best, fps);
    }
    if (c.name === 'Skit') return THREE.AnimationUtils.subclip(c, 'Skit', 0, 10, fps);
    if (c.name === 'Jump') {
      // the authored jump leaps about 5.5 units up (into the ledges): keep its crouch, spring and
      // landing but scale the height of the leap down to a hop
      const j = c.clone(), t = j.tracks.find((tr) => tr.name === 'Bone.position');
      if (t) {
        const v = t.values, n = t.times.length;
        let up = 0, best = -1;
        for (let k = 0; k < 3; k++) { let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { lo = Math.min(lo, v[i * 3 + k]); hi = Math.max(hi, v[i * 3 + k]); } if (hi - lo > best) { best = hi - lo; up = k; } }
        const v0 = v[up];
        for (let i = 0; i < n; i++) v[i * 3 + up] = v0 + (v[i * 3 + up] - v0) * 0.22;
      }
      return j;
    }
    return c;
  });
  return _loopable;
}

/**
 * GORGO's look on a Monster model: cartoon eyes and teeth, the jungle-green skin with purple markings and
 * glowing orange horns and spikes, the tongue and teeth colours. Used by GORGO and by the mini GORGOs it
 * spits out (enemy.js). Returns the eye and body materials.
 */
export function dressGorgo(model, theme = 0) {
  const look = { eyeMat: null, bodyMat: null };
  growHorns(model); // already done on the shared body (phones: before the lighter bodies are made, see game.js)
  // cartoon eyes and chunky rounded teeth, to match the rest of the cast (see gorgoface.js)
  const eyes = [], rows = [];
  model.traverse((o) => { if (o.isMesh && /^Eyez/.test(o.name)) eyes.push(o); else if (o.isSkinnedMesh && /^Teeth/.test(o.name)) rows.push(o); });
  for (const o of eyes) cartoonEyes(o);
  const toothMat = new PhysMat({ color: '#f3e3c2', roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3 }); // cream, not bright white
  for (const o of rows) cartoonTeeth(o, toothMat);
  model.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (/^Eyez/.test(o.name)) {
      // big amber cartoon eyes; only the iris glows, and the glow follows the expression (see _face)
      m.emissive = new THREE.Color('#ff8a1a'); m.emissiveIntensity = 0.35;
      look.eyeMat = m;
    } else if (/^Body/.test(o.name)) {
      paintToxic(m, theme); // toxic lime, purple markings, ivory spikes
      look.bodyMat = m;
    } else if (/^Tongue/.test(o.name)) {
      m.color.set('#b07070');
      // its own skin lit from within a little, more on dark themes, so the dark body still
      // reads against a night sky (the scene light alone leaves it a black shape)
      m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = m.map;
      m.emissiveIntensity = [0.08, 0.08, 0.12, 0.24, 0.42][theme % 5];
    } else if (/^Teeth/.test(o.name)) m.color.set('#f2e6c4');
    m.userData.baseEmissive = m.emissive ? m.emissive.clone() : null;
    m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 1;
  });
  return look;
}
export { loopableClips };

// ---------------------------------------------------------------- toxic skin
// Repaints the boss's skin in the shader (no new textures), in the game's bright cartoon style:
// the green skin becomes toxic lime, the darker swirl markings purple, the pale horns and back
// spikes glowing orange; the mouth, claws and eyes keep their colours. The texture is
// sharpened, the skin made glossy, and a soft glowing rim keeps it standing out from the jungle.
// GORGO's colours: a bright jungle green (was a neon lime) with soft purple markings that blend into the skin,
// a satin finish like the dino and the aliens (was wet-look gloss), glowing orange horns and spikes
const TOXIC = {
  lime: new THREE.Color('#78c43a'), limeDark: new THREE.Color('#3a7a1a'),
  mark: new THREE.Color('#5a3c8c'), ivory: new THREE.Color('#ff7a1a'), // horns and back spikes: glowing orange
  hornGlow: new THREE.Color('#ff6a00'), hornGlowStrength: 1.1,
  rim: new THREE.Color('#c8f08a'), rimStrength: 0.24, gloss: 0.5,
  sharpen: 0.3, markBlend: 0.45,
  // enraged (half health): the skin flushes toward an angry red-orange and the markings glow hot pink,
  // pulsing like a heartbeat
  rageSkin: new THREE.Color('#e5321c'), rageSkinMix: 0.92, rageMarkDark: new THREE.Color('#4a0818'), rageMark: new THREE.Color('#ff2a6a'), rageMarkGlow: 0.55,
};
function paintToxic(m, theme) {
  const v = (c) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; // linear values
  m.color.set('#ffffff');
  m.metalness = 0; m.roughness = 0.5;
  // self-lit a little (more on dark themes), in lime rather than the old green texture
  m.emissive = TOXIC.lime.clone(); m.emissiveMap = null;
  m.emissiveIntensity = [0.04, 0.04, 0.06, 0.1, 0.18][theme % 5];
  m.userData.baseEmissive = m.emissive.clone(); m.userData.baseEmissiveIntensity = m.emissiveIntensity;
  m.userData.rageU = { value: 0 }; m.userData.beatU = { value: 1 }; // driven by the boss each frame (see _face)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = { value: TOXIC.rim };
    sh.uniforms.uRage = m.userData.rageU; sh.uniforms.uBeat = m.userData.beatU;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform float uRage, uBeat;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float bLime = 0.0, bGloss = 0.0, bPale = 0.0, bMark = 0.0;
        #ifdef USE_MAP
        {
          // sharpen: the texture is soft, so push each texel away from its neighbours' average
          vec2 tx = 1.0 / vec2(textureSize(map, 0));
          vec3 nb = (texture2D(map, vMapUv + vec2(tx.x, 0.0)).rgb + texture2D(map, vMapUv - vec2(tx.x, 0.0)).rgb
                   + texture2D(map, vMapUv + vec2(0.0, tx.y)).rgb + texture2D(map, vMapUv - vec2(0.0, tx.y)).rgb) * 0.25;
          vec3 c = max(diffuseColor.rgb + (diffuseColor.rgb - nb) * ${TOXIC.sharpen.toFixed(2)}, 0.0);
          vec3 cs = pow(c, vec3(1.0 / 2.2));                                  // judge colours as painted
          float l = dot(cs, vec3(0.2126, 0.7152, 0.0722));
          float green = smoothstep(0.02, 0.10, cs.g - max(cs.r, cs.b));       // only the green skin
          float skin = smoothstep(0.30, 0.58, l);                             // 0 = dark swirl marking (soft edges)
          float pale = smoothstep(0.62, 0.74, l);                             // horns and back spikes
          vec3 lime = mix(${v(TOXIC.limeDark)}, ${v(TOXIC.lime)}, smoothstep(0.32, 0.62, l));
          vec3 mark = mix(${v(TOXIC.mark)} * (0.55 + l), lime, ${TOXIC.markBlend.toFixed(2)}); // markings blend into the skin
          lime = mix(lime, ${v(TOXIC.rageSkin)} * (0.55 + 0.7 * l), uRage * ${TOXIC.rageSkinMix.toFixed(2)}); // enraged: flushed
          mark = mix(mark, ${v(TOXIC.rageMarkDark)} * (0.55 + l), uRage * 0.8); // enraged: markings go deep crimson (they glow, below)
          vec3 col = mix(mark, lime, skin);
          col = mix(col, ${v(TOXIC.ivory)} * (0.8 + 0.3 * l), pale);
          diffuseColor.rgb = mix(c, col, green);
          bLime = green * skin * (1.0 - pale);
          bPale = green * pale;
          bGloss = green;
          bMark = green * (1.0 - smoothstep(0.2, 0.5, skin)) * (1.0 - pale); // the darkest part of each marking
        }
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, ${TOXIC.gloss.toFixed(2)}, bGloss);   // satin, like the other characters`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= mix(0.25, 1.0, bLime);                      // the glow sits in the lime skin
        totalEmissiveRadiance *= mix(vec3(1.0), vec3(2.4, 0.45, 0.3), uRage);  // enraged: its inner glow turns red
        totalEmissiveRadiance += ${v(TOXIC.hornGlow)} * bPale * ${TOXIC.hornGlowStrength.toFixed(2)} * (1.0 + uRage * 0.6); // horns and spikes glow orange
        totalEmissiveRadiance += ${v(TOXIC.rageMark)} * bMark * uRage * uBeat * ${TOXIC.rageMarkGlow.toFixed(2)}; // enraged: markings pulse hot pink
        {
          float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          totalEmissiveRadiance += mix(uRim, vec3(1.0, 0.38, 0.12), uRage) * pow(rimF, 3.2) * ${TOXIC.rimStrength.toFixed(2)} * (1.0 + uRage); // glowing edge (orange when enraged)
        }`);
  };
  m.customProgramCacheKey = () => 'toxicBoss';
  m.needsUpdate = true;
}

// Bigger horns: the two horns are found by where they sit in the skin texture (two pale islands)
// and on top of the head, then grown from their base out: the base ring stays on the head, the
// tip ends up HORN_GROW times as far out. Done once on the shared mesh.
const HORN_GROW = 1.75;
const HORN_UV = [[0.60, 0.74, 0.03, 0.20], [0.81, 0.97, 0.84, 0.995]]; // u0, u1, v0, v1 per horn
export function growHorns(model) {
  let body = null;
  model.traverse((o) => { if (o.isMesh && /^Body/.test(o.name)) body = o; });
  const geo = body && body.geometry;
  if (!geo || geo.userData.hornsGrown) return;
  geo.userData.hornsGrown = true;
  const P = geo.attributes.position, U = geo.attributes.uv;
  if (!P || !U) return;
  const p = new THREE.Vector3(), c = new THREE.Vector3(), tip = new THREE.Vector3(), d = new THREE.Vector3();
  for (const [u0, u1, v0, v1] of HORN_UV) {
    const ids = [];
    for (let i = 0; i < P.count; i++) {
      const u = U.getX(i), v = U.getY(i);
      if (u > u0 && u < u1 && v > v0 && v < v1 && P.getZ(i) > 5) ids.push(i); // on top of the head
    }
    if (ids.length < 20) continue;
    c.set(0, 0, 0); for (const i of ids) c.add(p.fromBufferAttribute(P, i)); c.divideScalar(ids.length);
    let far = -1; for (const i of ids) { const dd = p.fromBufferAttribute(P, i).distanceTo(c); if (dd > far) { far = dd; tip.copy(p); } }
    d.subVectors(tip, c).normalize();
    let tmin = Infinity, tmax = -Infinity;
    for (const i of ids) { const t = p.fromBufferAttribute(P, i).sub(c).dot(d); tmin = Math.min(tmin, t); tmax = Math.max(tmax, t); }
    const base = c.clone().addScaledVector(d, tmin);
    for (const i of ids) {
      p.fromBufferAttribute(P, i);
      const k = (p.clone().sub(c).dot(d) - tmin) / Math.max(1e-6, tmax - tmin); // 0 at the base, 1 at the tip
      p.sub(base).multiplyScalar(1 + (HORN_GROW - 1) * k).add(base);
      P.setXYZ(i, p.x, p.y, p.z);
    }
  }
  P.needsUpdate = true;
  geo.computeBoundingSphere(); geo.computeBoundingBox();
}

export class Boss1 {
  constructor(g) {
    this.g = g;
    this.maxHp = MAX_HP * (0.8 + g.difficulty * 0.2);
    this.hp = this.maxHp;
    // the floor between the end blocks is the boss's lane
    const L = g.level.walls || [];
    // ground height: the top of the floor (raised on a stone wall in the boss arena)
    const F = Math.max(0, ...g.level.segments.filter((s) => s.floor).map((s) => s.y));
    this.x0 = Math.max(ARENA.x0, ...L.filter((w) => w.y0 < F + 0.5 && w.x1 <= 0).map((w) => w.x1));
    this.x1 = Math.min(ARENA.x1, ...L.filter((w) => w.y0 < F + 0.5 && w.x0 >= 0).map((w) => w.x0));
    this.edge = (this.x1 - this.x0) / 2 - HALF_LEN - 0.1;
    this.mid = (this.x0 + this.x1) / 2;
    this.x = this.mid + this.edge; this.y = F; this.dir = -1; // as far right as it goes, facing in
    this.state = 'enter'; this.t = 0; this.stT = 0; this.flash = 0;
    this.enraged = false; this.lastAtk = null; this.seqI = 0;
    this.dead = false;
    this.root = new THREE.Group();
    this.flip = new THREE.Group(); this.root.add(this.flip);
    this.model = A.cloneUnique('Monster');
    this.model.scale.setScalar(SCALE);
    growHorns(this.model); // bigger, more iconic horns
    this.flip.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.acts = {};
    for (const c of loopableClips()) this.acts[c.name] = this.mixer.clipAction(c);
    this.cur = null;
    // turn about the middle of the body, not the rig's origin: centre the body over the pivot
    this._play('Skit', { loop: true }); this.mixer.update(0);
    this.root.updateMatrixWorld(true);
    const c = this.flip.worldToLocal(this.model.getObjectByName('Bone').getWorldPosition(new THREE.Vector3()));
    this.model.position.set(-c.x, 0, -c.z);
    this.yaw = -YAW;
    this.head = this.model.getObjectByName('Head');
    this._makeMean();
    // entrance: invisible until the hunter saucer beams it down (see 'enter' and _digitize)
    this.matU = { uMat: { value: 0 }, uMatY0: { value: this.y }, uMatH: { value: BODY_H * 1.35 } };
    this._digitize();
    this.model.traverse((o) => { if (o.isMesh) { o.userData.castShadow0 = o.castShadow; o.castShadow = false; } });
    this.entry = this._entryUfo();
    // Warm-up: the first mini GORGO drawn costs a big one-off hitch (its model, skin shader and teeth all
    // go to the graphics chip at once). Draw one, invisibly small, for a few frames during the entrance so
    // that work is done long before the first spit.
    this.warmMini = new Enemy(g, 'mini', this.mid, F, { dropIn: true });
    this.warmMini.model.visible = true;
    this.warmMini.model.scale.setScalar(1e-4);
    this.warmN = 0;
    // (three.js drops the '.' from bone names: Bone.005 in the file is Bone005 here)
    this.jaw = this.model.getObjectByName('Bone005') || this.head;     // lower jaw
    this.jawTop = this.model.getObjectByName('Bone006');               // upper jaw / lip
    // mouth glow (fire / spit / vacuum tells)
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.bg.glowTex, color: '#ff8a2a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    this.glow.scale.set(3.2, 3.2, 1);
    g.scene.add(this.glow);
    // fireball height tell: a glowing streak across the arena at the height the fireball will fly
    this.tell = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5), new THREE.MeshBasicMaterial({ color: '#ff6a1a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tell.renderOrder = 6;
    g.scene.add(this.tell);
    g.scene.add(this.root);
    this._play('Skit', { loop: true });
    this._sync();
    g.hud.boss(1);
    const nm = document.querySelector('.boss-name'); if (nm) nm.textContent = 'GORGO';
  }

  // ------------------------------------------------------------------ animation helpers
  _play(name, { loop = false, from = 0, speed = 1, fade = 0.3 } = {}) {
    const a = this.acts[name]; if (!a) return;
    // already playing it (e.g. still running when it turns at a wall): keep going, no restart pop
    if (this.cur === a && loop && a.isRunning()) { a.timeScale = speed * this._cfg().anim * (name === 'Skit' ? 0.45 : 1); return; }
    // fade every other clip out from wherever its weight is now (fadeOut() would jump it back to
    // full weight first: a pop when one fade cuts into another)
    this.mixer.update(0); // bring every clip's weight up to date before reading it
    for (const o of Object.values(this.acts)) {
      if (o === a || !o.isRunning()) continue;
      const w = o.getEffectiveWeight();
      o.stopFading();
      if (w > 0.001 && fade > 0) o._scheduleFading(fade, w, 0); else o.stop();
    }
    const w0 = a.isRunning() ? a.getEffectiveWeight() : 0;
    a.reset(); a.time = from;
    // the idle is a slow breathing dip that plays back and forth; the run is one clean stride
    a.setLoop(!loop ? THREE.LoopOnce : name === 'Skit' ? THREE.LoopPingPong : THREE.LoopRepeat, Infinity);
    if (name === 'Skit') speed *= 0.45;
    a.clampWhenFinished = !loop;
    a.timeScale = speed * this._cfg().anim;
    a.enabled = true;
    a.setEffectiveWeight(1); // full weight, scaled by the fade-in below
    if (fade > 0) a._scheduleFading(fade, w0, 1);
    a.play();
    this.cur = a; this.curName = name;
  }
  _cfg() { return this.enraged ? CFG.rage : CFG.calm; }

  /** World position of the mouth (in front of the head). */
  mouth(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    // between the upper and lower jaw bones, pushed forward to the lips
    if (!this.jawU) { this.jawU = this.model.getObjectByName('Bone006') || this.head; this.jawL = this.model.getObjectByName('Bone005') || this.head; }
    this.jawU.getWorldPosition(out); this.jawL.getWorldPosition(_m);
    out.add(_m).multiplyScalar(0.5);
    out.x += this.dir * 0.75; out.y -= 0.15; out.z = 0.6;
    return out;
  }

  hitTest(x, y, r) {
    if (this.state === 'dying' || this.state === 'enter') return false;
    const yb = this.y + (this.hop || 0); // up in the air while it jumps round
    return Math.abs(x - this.x) < HALF_LEN + r && y > yb - r && y < yb + BODY_H + r;
  }

  /** Only rolling eggs hurt it; thrown eggs just bounce off. */
  damage(n, x, y, src) {
    const g = this.g;
    if (this.state === 'dying') return;
    if (src !== 'egg') { g.fx.sparks(x, y, '#ffffff', 4, 0.5); return; }
    this.hp = Math.max(0, this.hp - n);
    g.hud.boss(this.hp / this.maxHp);
    g.sfx.play('bosshurt'); g.fx.shake(0.5); g.hitstop(0.12);
    g.post.kick({ aberration: 0.02, flash: 0.2, bloom: 0.8, color: '#ffffff' });
    g.fx.sparks(x, y, '#ffe066', 24, 1.4);
    if (!g.fx.hc('Hit_04', x, y, { scale: 0.7 })) g.fx.ring(x, y, '#ffffff', 4, 0.4, 1.2);
    g.fx.text('-' + Math.round(n) + '!', x, y + 1.5, 'big pink', 1.0);
    this.flash = 1;
    this.sq = -0.16; this.sqV = 0;
    this.flinchT = FLINCH.t; this.flinchK = 1; this.flinchDir = Math.sign(this.x - x) || -this.dir; // knocked back, head snapping up
    if (this.hp <= 0) return this._die();
    if (!this.enraged && this.hp <= this.maxHp * 0.5) {
      // the rage cycle starts with a charge, unless it's charging now (or just did): then two charges would
      // run back to back (2 + 4 = six runs across), so it starts on the fireballs instead
      this.enraged = true; this.seqI = this.lastAtk === 'charge' ? 1 : 0;
      g.fx.text('ENRAGED!', this.x, this.y + 4, 'big pink', 1.6);
      g.sfx.play('bossrage');
      g.fx.shake(0.6);
      if (this.cur) this.cur.timeScale *= CFG.rage.anim / CFG.calm.anim;
    }
  }

  _die() {
    const g = this.g;
    this._set('dying');
    if (this.head) this.head.scale.set(1, 1, 1); // no puffed cheeks frozen on through the death
    this._play('Death', { fade: 0.1 });
    this.glow.material.opacity = 0; this.tell.material.opacity = 0;
    g.sfx.play('bossko', { dur: 1.5 }); g.slowmo(0.3, 1.2);
    g.focusOn(this.x, this.y + 1.5, 2.2);
    g.post.kick({ flash: 0.6, radial: 0.3, aberration: 0.04 });
    g.fx.text('K.O.!', this.x, this.y + 4, 'big gold', 2.0);
    g.fx.hc('Explosion_02', this.x, this.y + 1.6, { scale: 0.75 });
    for (const e of g.enemies) if (e.alive && e.state !== 'spawn') e.killBy(e.x > this.x ? 1 : -1, 1);
    for (const h of g.hazards) h.destroy && h.destroy(false);
  }

  _set(s) { this.state = s; this.stT = 0; this.tilt = 0; this.hop = 0; }

  // ------------------------------------------------------------------ main loop
  update(dt) {
    const g = this.g, C = this._cfg();
    this.t += dt; this.stT += dt;
    if (this.warmMini && ++this.warmN > 4) { g.scene.remove(this.warmMini.root); this.warmMini = null; } // warmed up: drop it
    this.flash = Math.max(0, this.flash - dt * 4);
    this.flinchT = Math.max(0, (this.flinchT || 0) - dt);
    // squash and stretch: a springy wobble kicked off by hits and crashes
    this.sqV = (this.sqV || 0) + (-(this.sq || 0) * 220 - this.sqV * 12) * dt;
    this.sq = (this.sq || 0) + this.sqV * dt;
    this.shotT = Math.max(0, (this.shotT || 0) - dt);
    switch (this.state) {
      case 'enter':
        if (this._enter(dt)) this._idle();
        break;
      case 'idle':
        if (this.stT > this.idleFor) this._choose();
        break;
      case 'wallturn': {
        // hop round at the wall: crouch, spring, swing round in the air, land facing back
        const ct = this.cur.time;
        const k = clamp((ct - 0.34) / (0.92 - 0.34), 0, 1), e = k * k * (3 - 2 * k);
        this.yaw = this.turnFrom + (this.turnTo - this.turnFrom) * e;
        this.hop = Math.sin(Math.PI * clamp((ct - 0.3) / (0.95 - 0.3), 0, 1)) * TURN_JUMP;
        if (!this.landed && ct >= 0.95) {
          this.landed = true;
          g.fx.shake(0.22); g.sfx.play('bossland');
          if (!g.fx.hc('Dust_FloorHit_02', this.x, this.y, { scale: 0.4 })) { g.fx.dust(this.x - 1.5, this.y + 0.1, 10, -1); g.fx.dust(this.x + 1.5, this.y + 0.1, 10, 1); }
        }
        if (ct >= 1.1) {
          this.dir = -this.dir;
          this._play('Skit', { loop: true, fade: 0.35 });
          if (this.lastRun) { this.lastRun = false; this._idle(0.6); }
          else this._set('wallpause');
        }
        break;
      }
      case 'leap': {
        // after the fireballs, a dino hiding up on a block or ledge within reach: crouch, then leap
        // straight up at it (drifting a little toward it), and crash back down
        const ct = this.cur.time;
        const k = clamp((ct - 0.3) / (0.95 - 0.3), 0, 1), e = k * k * (3 - 2 * k);
        this.hop = Math.sin(Math.PI * k) * this.leapH;
        // a lunge toward the dino at the top of the leap, back over its lane by the landing
        this.x = this.leapX0 + (this.leapX1 - this.leapX0) * Math.sin(Math.PI * k);
        if (!this.landed && ct >= 0.95) {
          this.landed = true; this.hop = 0;
          g.fx.shake(0.4); g.sfx.play('bossland'); g.sfx.play('bossstomp');
          if (!g.fx.hc('Dust_FloorHit_02', this.x, this.y, { scale: 0.5 })) { g.fx.dust(this.x - 1.5, this.y + 0.1, 12, -1); g.fx.dust(this.x + 1.5, this.y + 0.1, 12, 1); }
        }
        // carry on once landed (the jump clip ends just past 1.1 s, so never wait for more than that),
        // with a time limit as a safety net
        if ((this.landed && ct >= 1.06) || this.stT > 2.2) { this.hop = 0; this._play('Skit', { loop: true, fade: 0.35 }); this._idle(0.4); }
        break;
      }
      case 'face': {     // turning to face the dino before an attack
        // a smooth turn on the spot: it swings round through facing the camera, stepping its feet
        const k = clamp(this.stT / this.turnT, 0, 1), e = k * k * (3 - 2 * k);
        this.yaw = this.turnFrom + (this.turnTo - this.turnFrom) * e;
        this.hop = Math.sin(Math.PI * k) * 0.12;
        if (k >= 1) {
          this.dir = -this.dir; this.hop = 0;
          this._play('Skit', { loop: true, fade: 0.35 });
          const next = this.after; this.after = null; next();
        }
        break;
      }
      case 'roar': {
        const ct = this.cur.time;
        if (!this.roared && ct >= R_LUNGE - 0.04) { // the word bursts out as the head lunges forward
          this.roared = true;
          const m = this.mouth();
          const hp = this.head.getWorldPosition(new THREE.Vector3());
          g.fx.text('ROAR!', hp.x, hp.y + 1.4, 'big roar', 1.1, 0.7, 0); // above his head
          g.sfx.play('bossroar'); g.fx.shake(0.45);
          g.fx.burst(m.x, m.y, { count: 16, colors: ['#ffffff', '#fff3c8'], speed: [4, 9], size: [0.25, 0.5], life: [0.2, 0.4], angle: this.dir > 0 ? 0 : Math.PI, spread: 1.2 });
        }
        if (ct >= 1.08) { this._set('charge'); this._play('Run', { loop: true, speed: 1.26 / C.anim, fade: 0.25 }); g.sfx.play('bosscharge'); this.stepT = 0.25; }
        break;
      }
      case 'charge': {
        this.x += this.dir * C.charge * dt;
        if (Math.random() < dt * 30) g.fx.dust(this.x - this.dir * 2, this.y + 0.05, 3, -this.dir);
        if (Math.random() < dt * 6) g.fx.shake(0.12);
        this.stepT = (this.stepT ?? 0) - dt;  // heavy footfalls while it runs
        if (this.stepT <= 0) { this.stepT = 0.3; g.sfx.play('bossstomp'); }
        // runs all the way into the block and slams into it
        if (this.dir * (this.x - this.mid) >= this.edge + WALL_HIT.reach) {
          this.x = this.mid + this.dir * (this.edge + WALL_HIT.reach);
          this._wallHit();
        }
        break;
      }
      case 'wallhit': {
        // bounces back off the block with a little hop, head snapped back, then wobbles upright (dazed)
        const s = this.stT, W = WALL_HIT;
        const k = Math.min(1, s / W.backT), e = 1 - (1 - k) * (1 - k);
        this.x = this.wallX - this.hitDir * W.back * e;
        this.tilt = this.hitDir * W.tilt * Math.exp(-s * 5) * Math.cos(s * 14);
        // lift by the tilt so the tail doesn't sink into the floor
        this.hop = Math.sin(Math.PI * Math.min(1, s / W.backT)) * W.hop + Math.abs(Math.sin(this.tilt)) * HALF_LEN * 0.9;
        if (s > 0.22 && this.curName !== 'Skit') this._play('Skit', { loop: true, fade: 0.25 });
        if (s >= (this.enraged ? W.dazedRage : W.dazed)) {
          this.tilt = 0; this.hop = 0;
          this.lastRun = this.crossed >= C.crossings;
          this._jumpTurn();
        }
        break;
      }
      case 'wallpause':  // pause AFTER the turn has finished, then charge back
        if (this.stT > C.wallPause) { this._set('charge'); this._play('Run', { loop: true, speed: 1.26 / C.anim }); }
        break;
      case 'spit': {
        // one head lunge per e1: it shoots out as the mouth opens, then the head pulls back for the next
        const sp = this.spit, ct = this.cur.time;
        // slime dripping off each e1 as it flies
        for (const e of g.enemies) if (e.spat && e.spatAge < e.spatDur && Math.random() < dt * 30)
          g.fx.burst(e.x, e.y + 0.4, { count: 1, colors: ['#9bff6a', '#5fd10c'], speed: [0.2, 1], size: [0.16, 0.3], life: [0.3, 0.5], gravity: 14, shape: SHAPE.DISC, additive: false, sizeEnd: 0.05 });
        this.glow.material.opacity = ct < R_LUNGE ? clamp((ct - 0.2) / 0.3, 0, 1) * 0.65 : Math.max(0, this.glow.material.opacity - dt * 2);
        if (!sp.out && ct > 0.15) this._windFx(dt, 0.18 * clamp((ct - 0.15) / 0.3, 0, 1)); // drawing a big breath in
        if (!sp.out && ct >= R_LUNGE + 0.02) { this._spitOne(); sp.out = true; sp.done++; }
        if (sp.out && sp.done < sp.n && ct >= R_WIDE + 0.08) {
          const next = () => { sp.out = false; this._play('Roar', { from: 0.2, speed: C.slow, fade: 0.2 }); };
          if (this._spitSide(this._behind() ? -this.dir : this.dir) !== this.dir) this._refaceThen(() => { this._set('spit'); next(); }); // turned round first
          else next();
        }
        if (sp.done >= sp.n && ct >= 1.0) { this.glow.material.opacity = 0; this._play('Skit', { loop: true, fade: 0.3 }); this._idle(); }
        break;
      }
      case 'fire': {
        // a slow, heavy barrage: the head pulls back and lunges, a fireball leaves the mouth on each
        // lunge (no warning of its height), then it pulls back for the next
        const f = this.fire, ct = this.cur.time;
        if (!f.shotThis) {
          if (ct >= R_LUNGE + 0.02) { this._shootFire(f.low); f.shot++; f.shotThis = true; }
        } else {
          if (f.shot < f.n && ct >= R_WIDE + 0.1) {                         // next fireball: pull back again
            if (this._behind()) this._refaceThen(() => { this._set('fire'); this._fireWindup(); }); // turned round first
            else this._fireWindup();
          }
          else if (f.shot >= f.n && ct >= 1.05) {
            if (this._leapTarget()) this._leap(); // a dino perched up behind or above it: leap straight up at it
            else { this._play('Skit', { loop: true, fade: 0.3 }); this._idle(); }
          }
        }
        break;
      }
      case 'vacwind': {
        // wind-up and lunge: the suction starts the moment the mouth is wide open
        const ct = this.cur.time;
        this.glow.material.opacity = clamp(ct / R_WIDE, 0, 1) * 0.5;
        this._windFx(dt, 0.35 * clamp(ct / R_WIDE, 0, 1)); // the first wisps: an inhale is coming
        if (ct >= R_WIDE) { this._set('vacuum'); this.cur.timeScale = 0; g.sfx.play('bossinhale', { dur: C.vacTime }); }
        break;
      }
      case 'vacuum':
        // mouth held wide open, gulping a little, while it pulls
        this.cur.time = R_WIDE + Math.sin(this.stT * 7) * 0.05;
        this._vacuum(dt);
        if (this.stT > C.vacTime) {
          this.glow.material.opacity = 0; this._set('vacrecover'); g.sfx.play('bossgulp');
          this.cur.time = R_CLOSE; this.cur.timeScale = 1.2 * C.anim; // the mouth snaps shut
        }
        break;
      case 'vacrecover':
        if (this.curName === 'Roar' && this.cur.time >= R_END - 0.05) this._play('Skit', { loop: true, fade: 0.25 });
        if (this.stT > Math.max(C.vacRecover, (R_END - R_CLOSE) / (1.2 * C.anim))) this._idle(0.2);
        break;
      case 'dying':
        if (Math.random() < dt * 10) {
          const ex = this.x + rand(-2, 2), ey = this.y + rand(0.5, 3);
          g.fx.burst(ex, ey, { count: 12, colors: ['#ffffff', '#ffd23a', '#9bff6a'], speed: [3, 8], size: [0.4, 1], life: [0.3, 0.6] });
          g.sfx.play('bosspop', { combo: 1 + ((Math.random() * 8) | 0) });
        }
        if (this.stT > 2.4) {
          g.fx.burst(this.x, this.y + 1.5, { count: 120, colors: ['#ffffff', '#ffd23a', '#9bff6a', '#ff3fa0'], speed: [6, 20], size: [0.5, 1.4], life: [0.6, 1.4], drag: 1.5 });
          g.fx.confetti(this.x, this.y + 2, 140, 1.4);
          g.fx.ring(this.x, this.y + 1.5, '#ffffff', 12, 0.8, 1.2);
          g.fx.shake(1.0); g.sfx.play('bossburst', { dur: 2 });
          for (let i = 0; i < 30; i++) g.dropLoot(this.x + rand(-2, 2), this.y + 2, 'coin');
          this.remove(); g.onBossDefeated();
          return false;
        }
        break;
    }
    // touching the boss hurts (not while it dies)
    const p = g.player;
    if (this.state !== 'dying' && this.state !== 'enter' && p.state === 'alive') {
      const yb = this.y + (this.hop || 0); // its jump at the wall reaches a dino on the shelf above
      if (Math.abs(p.x - this.x) < HALF_LEN * 0.85 + p.hw && p.y < yb + BODY_H && p.y + p.h > yb + 0.2) p.hurt(this.x);
    }
    this.mixer.update(dt);
    this._face(dt); // expression on top of the clip (dying: eyes shut, out cold)
    this._sync();
    return true;
  }

  // ------------------------------------------------------------------ attack choice
  _idle(extra = 0) {
    const C = this._cfg();
    this._set('idle');
    this.idleFor = rand(C.idle[0], C.idle[1]) + extra;
    if (this.curName !== 'Skit') this._play('Skit', { loop: true });
  }

  _choose() {
    const g = this.g;
    // a fixed, learnable order: charge, then fireballs, then spitting e1s; below 50% HP the
    // vacuum joins the cycle (spitting is skipped while the arena already has enough e1s)
    const order = this.enraged ? ['charge', 'fire', 'vacuum', 'spit'] : ['charge', 'fire', 'spit'];
    const alive = g.enemies.filter((e) => e.alive).length;
    let pick;
    for (let i = 0; i < order.length; i++) {
      pick = order[this.seqI % order.length]; this.seqI++;
      if (!(pick === 'spit' && alive >= MAX_SPAWN)) break; // enough aliens out already: skip the spit
    }
    this.lastAtk = pick;
    const go = () => this._start(pick);
    // face the dino first (a full turn); a charge from right against a wall goes the other way
    let want = g.player.x >= this.x ? 1 : -1;
    if (pick === 'charge' && want * (this.x - this.mid) > this.edge - 2.5) want = -want;
    if (pick === 'spit') want = this._spitSide(want);
    if (want !== this.dir) { this.after = go; this._turn('face'); }
    else go();
  }

  _start(kind) {
    const g = this.g, C = this._cfg();
    if (kind === 'charge') {
      this._set('roar'); this.crossed = 0; this.roared = false;
      this._play('Roar', { fade: 0.25 });
    } else if (kind === 'spit') {
      this._set('spit'); this.spit = { n: C.spitCount, done: 0, out: false }; // always two, calm or enraged
      this._play('Roar', { from: 0.05, speed: C.slow, fade: 0.25 });
    } else if (kind === 'fire') {
      this._set('fire'); this.fire = { n: C.fireballs[0] + ((Math.random() * (C.fireballs[1] - C.fireballs[0] + 1)) | 0), shot: 0 }; this.glow.material.color.set('#ff8a2a');
      this._fireWindup();
    } else {
      this._set('vacwind'); this.glow.material.color.set('#ff8a2a');
      // the wind-up stretched so the mouth is wide open exactly when the suction starts
      this._play('Roar', { speed: R_WIDE / C.vacWind / C.anim, fade: 0.25 });
    }
  }

  /** Start a fireball: the head pulls back over the wind-up, lunging forward as it fires. */
  _fireWindup() {
    const C = this._cfg(), f = this.fire;
    f.low = Math.random() < 0.5; f.shotThis = false;
    // the first one from the top of the wind-up, the rest from the head already pulled back
    this._play('Roar', { from: f.shot ? 0.26 : 0, speed: C.slow, fade: f.shot ? 0.18 : 0.25 });
  }

  // ------------------------------------------------------------------ attacks
  _spitOne() {
    const g = this.g, m = this.mouth();
    g.sfx.play('bossspit');
    g.fx.burst(m.x, m.y, { count: 10, colors: ['#9bff6a', '#ffffff'], speed: [2, 6], size: [0.2, 0.4], life: [0.2, 0.4] });
    g.fx.hc('Poison_02', m.x + this.dir * 0.6, m.y, { scale: 0.42 });
    // cannon-shot VFX at the mouth: a white-hot muzzle flash, a blast ring, sparks shooting forward,
    // a smoke cloud that rolls out and drifts up, a small shake and a recoil of the head and body
    const fwd = this.dir > 0 ? 0 : Math.PI;
    this.glow.material.color.set('#fff3c0'); this.glow.material.opacity = 1;
    // (exaggerated) two blast rings, a big muzzle flash, a spray of sparks and green slime,
    // a rolling smoke cloud, dust kicked off the ground under the mouth and a hard recoil
    g.fx.ring(m.x, m.y, '#fffbe0', 4.6, 0.22, 1.4);
    g.fx.ring(m.x + this.dir * 0.8, m.y, '#9bff6a', 3.2, 0.38);
    g.fx.burst(m.x + this.dir * 0.4, m.y, { count: 14, colors: ['#ffffff', '#fff6d0', '#ffd27a'], speed: [3, 7], size: [1.0, 1.6], life: [0.1, 0.2], angle: fwd, spread: 0.7, sizeEnd: 2.8 });
    g.fx.burst(m.x, m.y, { count: 32, colors: ['#ffffff', '#fff3a0', '#ffc94a'], speed: [12, 22], size: [0.12, 0.26], life: [0.14, 0.3], angle: fwd, spread: 0.55 });
    g.fx.burst(m.x + this.dir * 0.5, m.y, { count: 18, colors: ['#9bff6a', '#5fd10c', '#d8ff9a'], speed: [5, 11], size: [0.18, 0.36], life: [0.45, 0.8],
      angle: fwd + this.dir * 0.25, spread: 0.9, gravity: 22, drag: 0.8, shape: SHAPE.DISC, additive: false, sizeEnd: 0.1 });
    g.fx.burst(m.x + this.dir * 0.8, m.y, { count: 20, colors: ['#e2dfd2', '#bdb9aa', '#8f8b7e'], speed: [2, 5.5], size: [0.9, 1.5], life: [0.7, 1.2],
      angle: fwd, spread: 1.0, sizeEnd: 3.2, drag: 2.5, gravity: -1.5, additive: false, alpha: 0.75 });
    g.fx.burst(m.x + this.dir * 1.5, this.y + 0.25, { count: 14, colors: ['#c9a36a', '#a88553', '#e0c590'], speed: [2, 6], size: [0.6, 1.1], life: [0.5, 0.9],
      angle: Math.PI / 2, spread: 2.2, sizeEnd: 2.0, drag: 3, gravity: -0.5, additive: false, alpha: 0.6 });
    g.fx.shake(0.45); g.hitstop(0.05); this.shotT = 0.3;
    g.post.kick({ aberration: 0.018, radial: 0.12 });
    this.flinchT = FLINCH.t; this.flinchK = 1.45; this.flinchDir = -this.dir;
    // land on a platform spot with room, not under the boss and not off the arena
    const L = g.level, spots = [], p = g.player;
    // the dino hiding up on a high platform always gets one dropped beside it
    const perch = p.state === 'alive' && p.grounded && p.y > this.y + 4 ? L.groundAt(p.x, p.y) : null;
    if (perch && !this.spit.perched) {
      this.spit.perched = true;
      const opts = [];
      for (let x = perch.x0 + 0.6; x <= perch.x1 - 0.6; x += 0.3) opts.push(x);
      const far = opts.filter((x) => Math.abs(x - p.x) >= 1.4);
      const pool = far.length ? far : opts.sort((a, b) => Math.abs(b - p.x) - Math.abs(a - p.x)).slice(0, 1);
      if (pool.length) { this._spitTo(m, pool[(Math.random() * pool.length) | 0], perch.y); return; }
    }
    spots.push(...this._spitSpots(this.dir, m.x));
    if (!spots.length) spots.push(...this._spitSpots(this.dir, m.x, true)); // nothing in front at all
    if (!spots.length) return;
    const [tx, ty] = spots[(Math.random() * spots.length) | 0];
    this._spitTo(m, tx, ty);
  }

  /** Platform spots an e1 can be spat onto, facing `dir` with the mouth at mx: only spots in front of
   *  the mouth, so every e1 visibly flies out of it forward (never back over its head). */
  _spitSpots(dir, mx, anywhere = false) {
    const g = this.g, L = g.level, out = [];
    for (const s of L.segments) {
      if (s.pillar || s.buried) continue;
      for (let x = s.x0 + 0.8; x <= s.x1 - 0.8; x += 0.7) {
        if (Math.abs(x - this.x) < HALF_LEN + 1.5 && s.y < this.y + 1) continue;
        if (Math.abs(x - g.player.x) < 1.4 && Math.abs(s.y - g.player.y) < 1) continue; // never right on the dino
        if (!anywhere && (x - mx) * dir < 1.2) continue; // behind or under the mouth
        out.push([x, s.y]);
      }
    }
    return out;
  }
  /** Which way to face for a spit: toward the dino (`want`) unless there's little room in front. */
  _spitSide(want) {
    const m = this.mouth(), mx = want === this.dir ? m.x : 2 * this.x - m.x; // the mouth mirrored if it turns
    const here = this._spitSpots(want, mx).length, there = this._spitSpots(-want, 2 * this.x - mx).length;
    return here >= 4 || here >= there ? want : -want;
  }

  /** Spit one e1 from the mouth on an arc that lands at (tx, ty). */
  _spitTo(m, tx, ty) {
    const g = this.g;
    // it starts in the mouth (tiny, in front of the head) and grows as it flies its arc
    const y0 = m.y - 0.25;
    const e = new Enemy(g, 'mini', m.x, y0, { dropIn: true }); // a mini GORGO (plays exactly like an e1)
    e.z = FIRE_Z; e.spatZ = FIRE_Z;
    // ballistic arc that lands on the spot (same gravity as the enemies use)
    const G = 42, T = clamp(Math.abs(tx - m.x) / 9, 0.55, 1.1);
    e.vx = (tx - m.x) / T;
    e.vy = (ty - y0) / T + 0.5 * G * T;
    e.dir = Math.sign(e.vx) || 1;
    e.spat = true; e.spatY = ty; e.spatAge = 0; e.spatDur = T; e.tumble = 0; // harmless while flying in, lands on the chosen platform
    g.enemies.push(e);
  }

  _tell(y, k) {
    const m = this.mouth(_v), len = 22;
    const x0 = m.x, x1 = x0 + this.dir * len * k;
    this.tell.position.set((x0 + x1) / 2, y, 0.4);
    this.tell.scale.set(Math.max(0.01, Math.abs(x1 - x0)), FIRE_R * 1.6, 1);
    this.tell.material.opacity = 0.32 + 0.16 * Math.sin(this.t * 30);
    this.tell.material.color.set(y < 1 ? '#ff5a1a' : '#ffb21a');
  }

  _shootFire(low) {
    const g = this.g, C = this._cfg(), m = this.mouth();
    g.sfx.play('bossfire'); g.fx.shake(0.2); this.shotT = 0.3;
    // a dino up on a shelf in front of it gets the fireball aimed straight at it; otherwise it flies
    // flat along the low or high lane
    const p = g.player;
    if (p.state === 'alive' && p.y > this.y + 3 && Math.sign(p.x - m.x) === this.dir) {
      const dx = p.x - m.x, dy = p.y + 0.6 - m.y, len = Math.hypot(dx, dy) || 1;
      g.hazards.push(new Fireball(g, m.x, m.y, (dx / len) * C.fireSpeed, false, m.y, (dy / len) * C.fireSpeed));
    } else g.hazards.push(new Fireball(g, m.x, m.y, this.dir * C.fireSpeed, low, this.y + (low ? LOW_Y : HIGH_Y)));
    g.fx.burst(m.x, m.y, { count: 14, colors: ['#ffd23a', '#ff6a1a', '#ffffff'], speed: [3, 8], size: [0.3, 0.6], life: [0.2, 0.4] });
  }

  /** Pull the dino toward the mouth: stronger the closer it is, always weaker than its run. */
  _vacuum(dt) {
    const g = this.g, C = this._cfg(), p = g.player, m = this.mouth(_v);
    const pulse = 0.85 + 0.15 * Math.sin(this.t * 9);
    this.glow.material.opacity = 0.55 * pulse;
    if (p.state === 'alive') {
      const dx = m.x - p.x, d = Math.abs(dx);
      const near = clamp(1 - d / 15, 0, 1);
      const k = this.enraged ? Math.pow(near, 0.8) : near * near;
      const pull = C.vacFar + (C.vacNear - C.vacFar) * k; // < 6.4 (the dino's run speed): escape is always possible
      p.x = clamp(p.x + Math.sign(dx) * pull * dt, ARENA.x0 + p.hw, ARENA.x1 - p.hw);
    }
    this._windFx(dt, 1);
    // the boss strains and shakes as it inhales
    this.shakeX = Math.sin(this.t * 38) * (this.enraged ? 0.06 : 0.04) + Math.sin(this.t * 23) * 0.02; // a strained tremble, not a jitter
    if (Math.random() < dt * 8) g.fx.shake(0.06);
  }

  /** Wind streaks, leaves, dust and grit streaming into the mouth (flat in the play plane). */
  _windFx(dt, amount) {
    const g = this.g, m = this.mouth(_v);
    const rate = (this.enraged ? 110 : 70) * amount;
    let n = rate * dt; while (n > 0) {
      if (Math.random() > n) break; n -= 1;
      const sx = m.x + this.dir * rand(2.5, 14), sy = Math.random() < 0.45 ? rand(0.05, 0.6) : rand(0.3, 6.5);
      const tt = rand(0.45, 0.85) * (this.enraged ? 0.8 : 1);
      const vx = (m.x - sx) / tt, vy = (m.y - sy) / tt;
      const r = Math.random(), c = new THREE.Color();
      // with the effects pack loaded: real leaf, dust, pebble and wind-streak textures
      if (g.fx.u.ready) {
        const U = g.fx.u, base = { x: sx, y: sy, z: 0.7, vx, vy, life: tt };
        if (r < 0.3) U.sprite({ ...base, size: rand(0.6, 0.85), sizeEnd: 0.5, color: ['#6fc23a', '#9ad84e', '#d2bb4a'][(Math.random() * 3) | 0], a: 1, alphaEnd: 1, tex: 'Leaf_01', spin: rand(-9, 9) });
        else if (r < 0.5 && sy < 0.8) U.sprite({ ...base, size: rand(1.1, 1.7), sizeEnd: 0.4, color: '#d8bb86', a: 0.8, tex: 'Dust_01', tx: 2, ty: 2, frame: (Math.random() * 3) | 0, dissolve: true });
        else if (r < 0.62) U.sprite({ ...base, size: rand(0.3, 0.45), sizeEnd: 0.25, color: '#9a7a56', a: 1, alphaEnd: 1, tex: 'Stone_01', tx: 2, frame: (Math.random() * 2) | 0, spin: rand(-8, 8) });
        else U.sprite({ ...base, size: rand(0.18, 0.3), sizeEnd: 0.05, color: '#ffffff', a: 0.9, alphaEnd: 0, tex: 'Glow_Long_01', ty: 2, frame: 0, add: true, bright: 1.6, stretch: 0.12 });
        continue;
      }
      let o;
      if (r < 0.3) { c.set(['#5aae2e', '#86cc44', '#c8b040'][(Math.random() * 3) | 0]); o = { sys: g.fx.norm, size: rand(0.6, 0.85), sizeEnd: 0.6, shape: 5, spin: rand(-9, 9), a: 1, alphaEnd: 1 }; }
      else if (r < 0.5 && sy < 0.8) { c.set('#c9a36a'); o = { sys: g.fx.norm, size: rand(1.0, 1.6), sizeEnd: 0.3, shape: 4, spin: 0, a: 0.5, alphaEnd: 0.15 }; }
      else if (r < 0.62) { c.set('#7a5a3a'); o = { sys: g.fx.norm, size: rand(0.22, 0.32), sizeEnd: 0.8, shape: 4, spin: 0, a: 1, alphaEnd: 1 }; }
      else { c.set('#ffffff'); o = { sys: g.fx.add, size: rand(0.4, 0.55), sizeEnd: 0.3, shape: 0, spin: 0, a: 1, alphaEnd: 0.5 }; }
      o.sys.spawn({ x: sx, y: sy, z: 0.7, vx, vy, vz: 0, life: tt, size: o.size, sizeEnd: o.size * o.sizeEnd, r: c.r, g: c.g, b: c.b, a: o.a, alphaEnd: o.alphaEnd, gravity: 0, drag: 0, shape: o.shape, rot: Math.random() * 6.28, spin: o.spin });
      // wind lines: a short trail of glows along the same path
      if (r >= 0.62) for (let k = 1; k <= 6; k++) g.fx.add.spawn({ x: sx + this.dir * k * 0.22, y: sy, z: 0.7, vx, vy, vz: 0, life: tt, size: o.size * (1 - k * 0.12), sizeEnd: 0, r: 1, g: 1, b: 1, a: 0.8 - k * 0.11, alphaEnd: 0, gravity: 0, drag: 0, shape: 0 });
    }
  }

  // ------------------------------------------------------------------ presentation
  /**
   * A meaner face than the model's goofy grin: heavy upper lids slanted down toward the nose
   * (a scowl), yellow glowing eyes, a darker, swampier skin.
   */
  _makeMean() {
    // face bones, posed from the open-eyed first frame of the idle (see _face): side +1 left, -1 right
    const bone = (n) => this.model.getObjectByName(n);
    this.face = {
      upper: [[bone('LeftUpperLid'), 1], [bone('RightUpperLid'), -1]].filter(([b]) => b).map(([b, side]) => ({ b, side, q0: b.quaternion.clone() })),
      lower: [bone('LeftBottomLid'), bone('RightBottomLid')].filter(Boolean).map((b) => ({ b, q0: b.quaternion.clone() })),
      eyes: [bone('LeftEye'), bone('RightEye')].filter(Boolean),
      cur: { ...FACES.calm }, blinkT: 2 + Math.random() * 2, blink: 0,
      jawRest: bone('Bone005') ? bone('Bone005').quaternion.clone() : null, // mouth closed (idle start)
      puff: 0,
    };
    const look = dressGorgo(this.model, (this.g.stage && this.g.stage.theme) | 0);
    this.eyeMat = look.eyeMat; this.bodyMat = look.bodyMat;
  }

  /** Which face fits what it's doing right now. */
  _faceTarget() {
    const st = this.state;
    if (st === 'dying') return FACES.dead;
    if (this.flinchT > 0 && this.flinchK === 1) return FACES.hurt;        // just hit by an egg
    if (st === 'wallhit') return FACES.dazed;                            // seeing stars
    if (this.shotT > 0) return FACES.shoot;                              // the moment a fireball / e1 leaves
    if (st === 'spit') return FACES.blow;
    if (st === 'roar') return FACES.roar;
    if (st === 'vacwind' || st === 'vacuum') return FACES.inhale;
    if (st === 'charge' || st === 'wallturn' || st === 'wallpause' || st === 'fire' || st === 'spit' || st === 'vacrecover' || st === 'face') return FACES.angry;
    return this.enraged ? FACES.angry : FACES.calm;                       // in rage it never calms down
  }

  /** Pose the face bones toward the current expression, smoothly, with an idle blink now and then. */
  _face(dt) {
    // enraged colours: the flush builds over about a second, the markings beat (a quick double pulse)
    if (this.bodyMat && this.bodyMat.userData.rageU) {
      const U = this.bodyMat.userData;
      U.rageU.value = Math.max(0, Math.min(1, U.rageU.value + (this.enraged ? dt : -dt * 3)));
      const ph = (this.t * 1.6) % 1, beat = Math.exp(-ph * 9) + 0.6 * Math.exp(-Math.max(0, ph - 0.22) * 11) * (ph > 0.22 ? 1 : 0);
      U.beatU.value = 0.35 + Math.min(1, beat) * 0.9;
    }
    const F = this.face; if (!F) return;
    const tgt = this._faceTarget(), c = F.cur;
    const k = tgt === FACES.hurt || tgt === FACES.shoot || tgt === FACES.dead ? 22 : 9; // pain and the shot snap on
    for (const key in c) c[key] = damp(c[key], tgt[key], k, dt);
    // blink (only when calm-ish: an angry stare doesn't blink)
    F.blinkT -= dt;
    if (F.blinkT <= 0) { F.blink = 0.14; F.blinkT = 2.5 + Math.random() * 3; }
    F.blink = Math.max(0, F.blink - dt);
    const bl = tgt === FACES.calm && F.blink > 0 ? Math.sin(Math.PI * (F.blink / 0.14)) : 0;
    const close = c.close + (1.05 - c.close) * bl;
    const rage = this.enraged && this.state !== 'dying' ? 0.12 : 0;
    for (const u of F.upper) u.b.quaternion.copy(u.q0).multiply(_fq.setFromEuler(_fe.set(close * 0.9, 0, u.side * (c.slant + rage) * 0.75)));
    for (const l of F.lower) l.b.quaternion.copy(l.q0).multiply(_fq.setFromEuler(_fe.set(-(c.lower + (0.7 - c.lower) * bl) * 0.8, 0, 0)));
    // jaw opened extra on top of the clip's own jaw pose. The animation only rewrites a bone when
    // its value changes, so a held jaw keeps whatever was set last frame: always start from the
    // clip's pose (remembered here), never from last frame's result, or the opening piles up and spins
    if (this.jaw) {
      const q = this.jaw.quaternion;
      if (!F.jawClip) F.jawClip = q.clone();
      else if (!F.jawOut || !q.equals(F.jawOut)) F.jawClip.copy(q); // the clip wrote a new pose
      // spitting is blowing, not roaring: the mouth only opens to a small round "O"
      F.blowJaw = 0; // spitting opens the mouth wide (the e1s visibly come out of it)
      q.copy(F.jawClip);
      if (F.jawRest && F.blowJaw > 0.001) q.slerp(_fq2.copy(F.jawRest).slerp(F.jawClip, 0.28), F.blowJaw);
      q.multiply(_fq.setFromEuler(_fe.set(c.jaw, 0, 0)));
      (F.jawOut || (F.jawOut = new THREE.Quaternion())).copy(q);
    }
    // vacuum: the clip's lunge pose aims the open mouth at the floor, so the head is lifted back up
    // to suck straight ahead. Same rule as the jaw: build on the clip's own pose, never on last frame's
    if (this.head) {
      const q = this.head.quaternion;
      if (!F.headClip) F.headClip = q.clone();
      else if (!F.headOut || !q.equals(F.headOut)) F.headClip.copy(q);
      const st = this.state;
      const want = st === 'vacuum' || (st === 'vacwind' && this.cur && this.cur.time > R_LUNGE - 0.1) ? 1 : 0;
      F.lift = damp(F.lift || 0, want, want ? 9 : 6, dt);
      // spitting: rears back as the cheeks fill, then whips forward as the e1 shoots out
      const sp = this.spit, spitting = st === 'spit' && sp;
      const rear = spitting && !sp.out && this.cur && this.cur.time > 0.12 ? -0.32 : spitting && this.shotT > 0.12 ? 0.3 : 0; // (negative = head up)
      F.rear = damp(F.rear || 0, rear, rear < 0 ? 26 : 10, dt);
      const ang = HEAD_LIFT * F.lift + F.rear;
      q.copy(F.headClip);
      if (Math.abs(ang) > 0.001) q.multiply(_fq.setFromEuler(_fe.set(ang, 0, 0)));
      (F.headOut || (F.headOut = new THREE.Quaternion())).copy(q);
    }
    // vacuum: the upper jaw lifts too, so the mouth gapes as wide as it can
    if (this.jawTop) {
      const q = this.jawTop.quaternion;
      if (!F.topClip) F.topClip = q.clone();
      else if (!F.topOut || !q.equals(F.topOut)) F.topClip.copy(q);
      F.gape = damp(F.gape || 0, this.state === 'vacuum' || this.state === 'vacwind' ? 1 : 0, 8, dt);
      q.copy(F.topClip);
      if (F.gape > 0.001) q.multiply(_fq.setFromEuler(_fe.set(-0.22 * F.gape, 0, 0)));
      (F.topOut || (F.topOut = new THREE.Quaternion())).copy(q);
    }
    for (const e of F.eyes) e.scale.setScalar(c.eye);
    // cheeks puffing up as it winds up to blow an e1 out, then a quick pop back as it fires
    const sp = this.spit, building = this.state === 'spit' && sp && !sp.out && this.cur && this.cur.time > 0.12;
    F.puff = damp(F.puff, building ? 1 : 0, building ? 5 : 20, dt);
    const wob = F.puff > 0.7 ? Math.sin(this.t * 42) * 0.035 * F.puff : 0; // straining, about to burst
    if (this.head) this.head.scale.set(1 + 0.34 * F.puff + wob, 1 + 0.2 * F.puff - wob, 1 + 0.34 * F.puff + wob);
    // eyes burn hotter when angry, redder in rage, nearly out when hurt or dazed
    const m = this.eyeMat;
    if (m && m.userData.baseEmissive) {
      m.userData.baseEmissive.set(this.enraged ? '#ff3a10' : '#ff7a00');
      m.userData.baseEmissiveIntensity = c.glow + rage;
    }
  }

  // ---------------------------------------------------------------- entrance
  /** The hunter saucer that brings it in (same model and magenta beam as the HURRY UP hunter). */
  _entryUfo() {
    const g = this.g, root = new THREE.Group(), ufo = makeHunterUfo(); // the hunter brings it in
    ufo.scale.setScalar(1.25); root.add(ufo);
    // a cone of light: narrow where it leaves the saucer's belly, fanning out to hold the whole body
    // on the ground (a straight column that wide looked bigger than the ship). It adds light (rather
    // than painting pink over the top), kept faint, so the boss's digital scan glows through it.
    const beam = makeBeam(g, '#ff4ae0', { overPlatforms: true }); root.add(beam);
    beam.geometry = CONE_GEO;
    const core = makeBeam(g, '#ffc4f2', { overPlatforms: true }); root.add(core);
    core.geometry = CONE_GEO; core.renderOrder = 23;
    g.scene.add(root);
    return { root, ufo, beam, core, lights: ufo.getObjectByName('UFO_Lights'), t: 0, x0: this.x + 9, y0: this.y + 13, x: this.x + 9, y: this.y + 13, cues: {} };
  }

  /**
   * Entrance: the saucer flies in over its spot, beams down, and the boss materializes in the
   * beam as a digital scan (blocks appear top to bottom, glowing magenta at the edge, scanlines),
   * then the saucer zooms off and it roars. Returns true when it's over.
   */
  _enter(dt) {
    const g = this.g, E = this.entry; if (!E) return true;
    // centre the saucer and beam on the body itself (the model's origin sits off to one side)
    if (E.cx == null) {
      this.root.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(this.model);
      E.cx = bb.isEmpty() ? 0 : (bb.min.x + bb.max.x) / 2 - this.root.getWorldPosition(_v).x;
      if (Math.abs(E.cx) > HALF_LEN) E.cx = 0; // a bad reading: fall back to the origin
    }
    const t = (E.t += dt), bx = this.x + E.cx, hy = this.y + 8.6;
    // the saucer (and its beam) fly closer to the camera than the boss (z 2.3 vs -0.2), so on
    // screen they drift outward from the middle; shift the saucer so the beam lines up with the
    // body as you see it, not just in world x
    const cam = g.camera.position, UFO_Z = 2.3, BODY_Z = -0.2;
    const hx = cam.x + (bx - cam.x) * (cam.z - UFO_Z) / Math.max(0.1, cam.z - BODY_Z);
    const cue = (k, at, fn) => { if (!E.cues[k] && t >= at) { E.cues[k] = true; fn(); } };
    const ease = (k) => k * k * (3 - 2 * k);
    if (t < 1.3) { const k = ease(t / 1.3); E.x = E.x0 + (hx - E.x0) * k; E.y = E.y0 + (hy - E.y0) * k; }  // flies in
    else if (t < ENTRY.leave) { E.x = hx; E.y = hy; }                                                       // hovers
    else { const k = (t - ENTRY.leave) / 0.7; E.x = hx - 10 * k * k; E.y = hy + 9 * k * k; }                // zooms off
    // the delivery's own sounds (audio.js): saucer swooping in, beam charging, the tractor beam humming
    // while the boss is built, a boom as it turns solid (then its roar), the saucer zooming off
    cue('in', 0, () => g.sfx.play('ufoin'));
    cue('charge', 1.3, () => g.sfx.play('ufocharge', { dur: 0.5 }));
    cue('beam', 1.8, () => { g.sfx.play('tractor', { dur: ENTRY.leave - 1.8, scanAt: ENTRY.scanAt - 1.8, scan: ENTRY.scan }); g.fx.shake(0.25); });
    cue('out', ENTRY.leave, () => g.sfx.play('ufoout'));
    cue('done', ENTRY.scanAt + ENTRY.scan, () => {
      g.sfx.play('materialize');
      g.sfx.play('bossroar'); g.fx.shake(0.45);
      if (!g.fx.hc('Flash_04', bx, this.y + 1.6, { scale: 0.9, tint: [1, 0.5, 1] })) g.fx.ring(bx, this.y + 1.6, '#ff4ae0', 4, 0.45, 1.2);
      this.model.traverse((o) => { if (o.isMesh) o.castShadow = o.userData.castShadow0 ?? true; });
    });
    // the beam: a thin flicker while it charges, then full, down to the ground
    const b = E.beam, c = E.core, len = Math.max(0.5, E.y - 0.3 - this.y);
    b.position.y = c.position.y = -0.3;
    const W = ENTRY.beamWidth;
    b.visible = c.visible = false;
    if (t >= 1.3 && t < 1.8) { c.visible = true; c.scale.set(0.25, len, 0.25); c.material.opacity = 0.35 + Math.sin(t * 50) * 0.35; }
    else if (t >= 1.8 && t < ENTRY.leave - 0.1) {
      // fans out over a moment, wide enough at the ground to hold the whole body
      const o = Math.min(1, (t - 1.8) / 0.25);
      b.visible = c.visible = true;
      b.scale.set(W * o * (1 + Math.sin(t * 40) * 0.03), len, W * 0.6 * o); b.material.opacity = 0.42;
      c.scale.set(W * 0.3 * o * (1 + Math.sin(t * 55) * 0.05), len, W * 0.18 * o); c.material.opacity = 0.16;
    }
    // materializing in the beam, with digital bits fizzing off it
    this.matU.uMat.value = clamp((t - ENTRY.scanAt) / ENTRY.scan, 0, 1);
    if (t > 1.8 && t < ENTRY.scanAt + ENTRY.scan && Math.random() < dt * 40) {
      g.fx.burst(bx + rand(-HALF_LEN, HALF_LEN), this.y + rand(0, BODY_H), { count: 2, colors: ['#ff4ae0', '#6ff3ff', '#ffffff'],
        speed: [0.5, 2], size: [0.1, 0.2], life: [0.3, 0.6], angle: Math.PI / 2, spread: 1.2 });
    }
    if (E.lights) E.lights.rotation.y = t * 4;
    E.ufo.rotation.z = Math.sin(t * 2) * 0.08;
    E.root.position.set(E.x, E.y + Math.sin(t * 3) * 0.2, 2.3);
    if (t >= ENTRY.leave + 0.7) { g.scene.remove(E.root); this.entry = null; this.matU.uMat.value = 1; return true; }
    return false;
  }

  /** Adds the digital materialize effect to every material of the model (driven by matU). */
  _digitize() {
    const U = this.matU;
    const done = new Set(); // a material shared by several parts (the teeth) is patched once
    this.model.traverse((o) => {
      if (!o.isMesh || done.has(o.material)) return;
      done.add(o.material);
      const m = o.material, prev = m.onBeforeCompile;
      const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
      m.onBeforeCompile = (sh, r) => {
        if (prev) prev.call(m, sh, r);
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vMatW;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvMatW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform float uMat, uMatY0, uMatH; varying vec3 vMatW;
            float matHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            float matEdge = 0.0, matScan = 0.0;
            if (uMat < 0.999) {
              float h = clamp((vMatW.y - uMatY0) / uMatH, 0.0, 1.0);
              float n = matHash(floor(vMatW / 0.16));          // chunky digital blocks
              float th = uMat * 1.7 - (1.0 - h) * 0.7;           // the top appears first
              if (n > th) discard;
              matEdge = smoothstep(0.3, 0.0, th - n);           // newest blocks glow
              matScan = step(0.55, fract(vMatW.y * 7.0 - uMat * 25.0)) * (1.0 - uMat); // scanlines
            }`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += vec3(1.0, 0.29, 0.88) * matEdge * 2.5 + vec3(0.3, 0.9, 1.0) * matScan * 0.6;`);
      };
      m.customProgramCacheKey = () => prevKey() + '|digi';
      m.needsUpdate = true;
    });
  }

  // ---------------------------------------------------------------- facing mid-attack
  /** Is the dino behind it (it would be firing the wrong way)? */
  _behind() {
    const p = this.g.player;
    return p.state === 'alive' && Math.abs(p.x - this.x) > 0.6 && Math.sign(p.x - this.x) !== this.dir;
  }
  /** A quick turn to face the dino in the middle of an attack, then carry on with `fn`. */
  _refaceThen(fn) {
    this.after = fn;
    this._turn('face');
    this.turnT = this.enraged ? 0.4 : 0.55;
  }

  /** Slams into the end block: freeze mid-stride, crash, rubble and stars, then the 'wallhit' bounce. */
  _wallHit() {
    const g = this.g, wx = this.x + this.dir * (HALF_LEN + 0.2);
    this._set('wallhit'); this.crossed++;
    this.hitDir = this.dir; this.wallX = this.x;
    if (this.cur) this.cur.timeScale = 0; // stopped dead
    g.sfx.play('bosscrash'); g.fx.shake(0.6); g.hitstop(0.08);
    this.sq = -0.22; this.sqV = 0; this.flash = Math.max(this.flash, 0.5);
    g.fx.dust(wx, this.y + 0.2, 18, -this.dir);
    g.fx.burst(wx, 1.8, { count: 18, colors: ['#9a8f86', '#6f655d', '#c9bfb4'], speed: [3, 8], size: [0.2, 0.5], life: [0.4, 0.8],
      gravity: 14, additive: false, angle: this.dir > 0 ? Math.PI * 0.8 : Math.PI * 0.2, spread: 1.3 });
    g.fx.stars(this.x, this.y + BODY_H + 0.3, 6);
    g.fx.hc('Dust_FloorHit_03', wx, this.y + 0.1, { scale: 0.45, flip: this.dir > 0 });
    g.fx.hc('Hit_11', wx, this.y + 1.6, { scale: 0.5, rot: this.dir > 0 ? Math.PI / 2 : -Math.PI / 2 });
    // seeing stars: the pack's stun stars circle its head while it's dazed
    const head = () => (this.state === 'wallhit' ? { x: this.x, y: this.y + BODY_H + 0.2 + (this.hop || 0) } : null);
    this.stun = g.fx.hc('Stun', this.x, this.y + BODY_H + 0.2, { scale: 0.45, follow: head, loop: true });
  }

  /**
   * After its fireballs: is the dino standing up on an end block or a ledge close enough to leap at?
   * (Standing there used to be a safe spot: the fireballs fly along the floor lane.)
   */
  _leapTarget() {
    const p = this.g.player;
    if (p.state !== 'alive' || !p.grounded) return false;
    const up = p.y - this.y, dx = Math.abs(p.x - this.x);
    return up > 1.0 && up < BODY_H + 3.8 && dx < HALF_LEN * 0.85 + 2.6;
  }
  /** Leap straight up at a perched dino: high enough for its body to reach the dino's feet and above. */
  _leap() {
    const p = this.g.player;
    this._set('leap'); this.landed = false;
    this.leapH = clamp(p.y - this.y - BODY_H * 0.35 + 1.2, 1.8, 4.6);
    this.leapX0 = this.x;
    // at the top of the leap it lunges over to where its body reaches the dino (up on an end wall too),
    // then drops back into its lane
    const reach = HALF_LEN * 0.85 + p.hw - 0.5;
    const want = Math.abs(p.x - this.x) > reach ? p.x - Math.sign(p.x - this.x) * reach : this.x;
    this.leapX1 = clamp(want, this.mid - this.edge - 2.2, this.mid + this.edge + 2.2);
    this._play('Jump', { speed: this.enraged ? 1.3 : 1.1, fade: 0.2 });
    this.g.sfx.play('bossroar');
  }

  /** At a wall: a hop that turns it round in the air (the jump clip, scaled down to a hop). */
  _jumpTurn() {
    if (this.stun) { this.g.fx.u.stop(this.stun); this.stun = null; }
    this._set('wallturn'); this.landed = false;
    this.turnFrom = this.dir > 0 ? YAW : -YAW;
    this.turnTo = -this.turnFrom;
    this._play('Jump', { speed: this.enraged ? 1.35 : 1.15, fade: 0.2 });
  }

  _turn(state) {
    this._set(state);
    this.turnT = this.enraged ? 0.75 : 1.1;
    this.turnFrom = this.dir > 0 ? YAW : -YAW;
    this.turnTo = -this.turnFrom;
    this._play('Run', { loop: true, speed: 0.5, fade: 0.3 }); // feet shuffle round
  }

  _bodyX() { this.root.updateMatrixWorld(true); this.model.getObjectByName('Bone').getWorldPosition(_v); return _v.x; }

  _sync() {
    // flinch: a quick jolt back and up that settles (visual only; the body stays where it is)
    const fl = this.flinchT > 0 ? Math.sin(Math.PI * (1 - this.flinchT / FLINCH.t)) * (this.flinchK || 1) : 0;
    this.root.position.set(this.x + (this.state === 'vacuum' ? this.shakeX || 0 : 0) + (this.flinchDir || 0) * FLINCH.push * fl, this.y, -0.2);
    const q = clamp(this.sq || 0, -0.35, 0.35);
    this.root.scale.set(1 - q * 0.5, 1 + q, 1 - q * 0.5);
    if (this.state !== 'face' && this.state !== 'wallturn') this.yaw = this.dir > 0 ? YAW : -YAW;
    this.flip.rotation.y = this.yaw;
    this.flip.position.y = this.hop || 0;
    this.root.rotation.z = (this.tilt || 0) + this.dir * FLINCH.tilt * fl;
    A.setFlash(this.model, this.flash);
    const m = this.mouth(_v);
    this.glow.position.set(m.x, m.y, 0.8);
  }

  remove() {
    this.dead = true;
    this.g.scene.remove(this.root); this.g.scene.remove(this.glow); this.g.scene.remove(this.tell);
    if (this.entry) { this.g.scene.remove(this.entry.root); this.entry = null; }
    // 5.5: also drop the warm-up mini GORGO. When the boss was removed before it had run a few frames (the
    // shader warm-up at startup does exactly that) the shrunken mini stayed in the scene for the whole game:
    // a full 67k-triangle skinned model drawn, and drawn again into the shadow map, on every frame of every stage
    if (this.warmMini) { this.g.scene.remove(this.warmMini.root); this.warmMini = null; }
  }
}

/** Horizontal fireball (low: jump it, high: stay under it). Straight line, no homing. */
export class Fireball {
  constructor(g, x, y, vx, low, laneY = y, vy = null) {
    // it leaves the mouth, then swoops down (or up) into its lane within a couple of units;
    // an aimed one (vy given) flies in a straight line toward where the dino was
    this.g = g; this.kind = 'fire'; this.x = x; this.y = y; this.vx = vx; this.r = FIRE_R; this.low = low; this.dead = false; this.t = 0;
    this.aimed = vy !== null; this.vy = vy || 0;
    this.x0 = x; this.y0 = y; this.laneY = laneY;
    this.mesh = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(FIRE_R * 0.75, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(low ? '#ff6a1a' : '#ffc23a').multiplyScalar(2.2) }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.bg.glowTex, color: low ? '#ff5a1a' : '#ffb21a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    halo.scale.set(2.4, 2.4, 1);
    this.mesh.add(core, halo);
    g.scene.add(this.mesh);
    this.mesh.position.set(x, y, FIRE_Z);
    this.trail = g.fx.trail({ width: FIRE_R * 2.2, color: '#ffe27a', color2: '#ff3a10', life: 0.2, z: FIRE_Z });
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    this.x += this.vx * dt;
    if (this.aimed) this.y += this.vy * dt;
    else {
      const k = Math.min(1, Math.abs(this.x - this.x0) / 2.2);
      this.y = this.y0 + (this.laneY - this.y0) * (1 - (1 - k) * (1 - k));
    }
    this.mesh.position.set(this.x, this.y + Math.sin(this.t * 18) * 0.04, FIRE_Z);
    if (this.trail) this.trail.push(this.x, this.y);
    this.mesh.children[0].scale.setScalar(1 + Math.sin(this.t * 30) * 0.12);
    if (Math.random() < 0.9) g.fx.burst(this.x - Math.sign(this.vx) * 0.3, this.y, { count: 1, colors: ['#ffd23a', '#ff6a1a', '#ff3a1a'], speed: [0.5, 2], angle: this.vx > 0 ? Math.PI : 0, spread: 0.8, size: [0.4, 0.8], life: [0.15, 0.35], z: FIRE_Z });
    const p = g.player;
    if (p.state === 'alive' && !(p.invuln > 0) && Math.abs(p.cx - this.x) < p.hw + this.r * 0.8 && this.y + this.r * 0.8 > p.y && this.y - this.r * 0.8 < p.y + p.h) {
      p.hurt(this.x); this.destroy(true); return;
    }
    if (this.x < ARENA.x0 - 1 || this.x > ARENA.x1 + 1 || this.y > ARENA.top + 1 || g.level.wallAt(this.x, this.y, this.r * 0.5)) this.destroy(false);
  }

  destroy(big) {
    if (this.dead) return;
    this.dead = true;
    if (this.trail) this.trail.stop();
    this.g.scene.remove(this.mesh);
    this.g.fx.burst(this.x, this.y, { count: big ? 24 : 10, colors: ['#ffd23a', '#ff6a1a', '#ffffff'], speed: [2, 7], size: [0.3, 0.7], life: [0.2, 0.45] });
  }
}
