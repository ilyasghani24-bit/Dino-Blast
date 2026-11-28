import * as THREE from 'three';

// The hero's face, driven in code on top of the body animation:
//  - eyelids: the model has none, so each eye gets a skin-coloured shell that swings down over it
//    (blinks, squints, happy squint)
//  - gaze: the eye bones aim the irises (toward the camera by default, at nearby enemies or where
//    he is heading, with small idle darts)
//  - brows: the brow bones lift (surprise, happy) or drop forward (determined)
//  - irises: drawn larger than the texture's by zooming the eye texture around each iris, and
//    dilated a little more when startled
// Usage: face.restore() before the animation mixer runs, face.capture() right after it, then
// face.update(dt, mood) once per frame.

const IRIS_UV = [new THREE.Vector2(0.2100, 0.0517), new THREE.Vector2(0.3563, 0.9364)];
export const FACE = {
  irisScale: 1.3,      // base iris size vs the texture's
  eyeTurn: 0.45,       // default gaze turned toward the camera (pupils show side-on)
  lookFwd: 0.15,       // how far the gaze can swing toward the snout (at a target ahead)
  lookV: 0.16,         // vertical gaze range
  lidOpen: -1.3,       // lid shell rotation: tucked up behind the brow
  lidShut: 1.45,       //                     fully over the eye
  lidFit: 1.0,        // lid radius vs the eyeball's average radius
};

// mouth poses, added on top of the animation: [jaw open, lower lip down, upper lip, upper lip tip]
// (jaw = MouthBottom1, lower lip = MouthBottom2, upper lip = MouthTop1 / MouthTop2; + opens / drops)
const MOUTH = {
  calm:   [0, 0.12, 0.06, 0.1],        // a gentle closed smile at rest (was a flat line)
  happy:  [0.18, 0.5, 0.14, 0.08],     // a big open laughing grin: lips up, teeth and tongue showing
  hurt:   [0.7, 0.1, 0, 0],            // shocked "O"
  throw:  [0.22, 0.3, 0, 0],           // a "hup!" as the egg leaves
  jump:   [0.16, 0.22, 0.06, 0.06],    // a quick little "hup!" on take-off (closes again on its own)
  grit:   [0, 0.12, 0.04, 0.06],       // determined: the brows do the work; lips stay closed (baring the teeth read as an open mouth)
  dead:   [0.45, 0, 0, 0],
};

const _v = new THREE.Vector3(), _m = new THREE.Matrix4();
const _mq = new THREE.Quaternion(), _X = new THREE.Vector3(1, 0, 0);
const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
const rand = (a, b) => a + Math.random() * (b - a);

export class DinoFace {
  constructor(model) {
    this.model = model;
    const bn = (n) => model.getObjectByName(n);
    this.head = bn('Head');
    this.eyes = [['LeftEye', -1], ['RightEye', 1]].map(([n, k]) => bn(n) && { bone: bn(n), k, rx: 0, rz: 0, s: new THREE.Vector3() }).filter(Boolean);
    this.brows = ['LeftBrow1', 'RightBrow1'].map((n) => bn(n) && { bone: bn(n), rx: 0, pz: 0 }).filter(Boolean);
    // mouth bones: posed with quaternions on top of the clip's own pose (an euler angle can flip
    // to another form mid-animation, which made the mouth jump), starting from the bind pose
    // The body clips (jump, fall, land, throw, spin) swing the jaw open on their own, which left the
    // mouth hanging open mid-air, after landings and whenever a clip paused on an open frame. The
    // mouth now ignores the clips: it always starts from its rest pose and only opens for the
    // expressions below.
    this.mouth = ['MouthBottom1', 'MouthBottom2', 'MouthTop1', 'MouthTop2'].map((n) => bn(n) && { bone: bn(n), q0: bn(n).quaternion.clone(), v: 0 });
    let eyeMesh = null, skinMesh = null;
    model.traverse((o) => { if (o.isMesh && o.material.name === 'eyes') eyeMesh = o; if (o.isMesh && o.material.name === 'Skin') skinMesh = o; });
    this.irisU = { value: FACE.irisScale };
    if (eyeMesh) this._irisShader(eyeMesh.material);
    this.lowLids = [];
    this.lids = (this.head && eyeMesh && skinMesh) ? this._buildLids(eyeMesh, skinMesh) : [];
    // live state
    this.lid = 0; this.low = 0; this.blinkT = -1; this.nextBlink = rand(1.5, 4); this.doubleBlink = false;
    this.gf = 0; this.gv = 0; this.gfT = 0; this.gvT = 0; this.dartT = 0;
    this.brow = 0; this.browFwd = 0; this.wide = 0;
    this.react = null; this.reactT = 0;
  }

  /** Zoom the eye texture around each iris so the iris and pupil read bigger. */
  _irisShader(mat) {
    const u = this.irisU;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uIrisScale = u;
      sh.uniforms.uIris0 = { value: IRIS_UV[0] };
      sh.uniforms.uIris1 = { value: IRIS_UV[1] };
      sh.fragmentShader = 'uniform float uIrisScale; uniform vec2 uIris0; uniform vec2 uIris1;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec2 irisC = distance(vMapUv, uIris0) < distance(vMapUv, uIris1) ? uIris0 : uIris1;
          vec4 sampledDiffuseColor = texture2D(map, irisC + (vMapUv - irisC) / uIrisScale);
          diffuseColor *= sampledDiffuseColor;
        #endif`);
    };
    mat.customProgramCacheKey = () => 'dinoIris';
    mat.needsUpdate = true;
  }

  /** One skin-coloured eyelid shell per eye, parented to the head bone. */
  _buildLids(eyeMesh, skinMesh) {
    const root = this.model;
    root.updateMatrixWorld(true);
    const inv = _m.copy(this.head.matrixWorld).invert();
    // eyeball centres and radius in head space (pose-independent)
    const pos = eyeMesh.geometry.attributes.position;
    const sides = [[], []];
    for (let i = 0; i < pos.count; i++) {
      eyeMesh.getVertexPosition(i, _v); _v.applyMatrix4(eyeMesh.matrixWorld).applyMatrix4(inv);
      sides[_v.x > 0 ? 0 : 1].push(_v.clone());
    }
    // a skin texel right above each eye gives the lid its exact skin colour (all lid uvs point at it)
    const spos = skinMesh.geometry.attributes.position, suv = skinMesh.geometry.attributes.uv;
    const skinPts = [];
    for (let i = 0; i < spos.count; i += 1) { skinMesh.getVertexPosition(i, _v); _v.applyMatrix4(skinMesh.matrixWorld).applyMatrix4(inv); skinPts.push([_v.x, _v.y, _v.z, i]); }
    const lids = [];
    this.lowLids = [];
    for (const pts of sides) {
      if (!pts.length) continue;
      const c = new THREE.Vector3(); for (const p of pts) c.add(p); c.divideScalar(pts.length);
      // the eyeball is not a full sphere: fit the lid to its average radius so it hugs the eye
      let r = 0; for (const p of pts) r += p.distanceTo(c) / pts.length;
      r *= FACE.lidFit;
      const out = new THREE.Vector3(c.x, 0, Math.max(0.2, c.z)).normalize();   // where the eye looks out
      const above = c.clone().addScaledVector(new THREE.Vector3(0, 1, 0), r * 1.15);
      let best = null, bd = Infinity;
      for (const s of skinPts) { const d = (s[0] - above.x) ** 2 + (s[1] - above.y) ** 2 + (s[2] - above.z) ** 2; if (d < bd) { bd = d; best = s[3]; } }
      const geo = new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, suv.getX(best), suv.getY(best));
      const lid = new THREE.Mesh(geo, skinMesh.material);
      lid.castShadow = false;
      // pivot: +Z out of the eye, +Y up; the shell's pole starts at +Y and swings toward +Z to close
      const pivot = new THREE.Group();
      pivot.position.copy(c);
      const z = out, x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x).normalize();
      pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      pivot.add(lid);
      this.head.add(pivot);
      lids.push(lid);
      // lower lid: the same shell mirrored underneath, rising for the happy squint
      const low = new THREE.Mesh(geo, skinMesh.material);
      low.castShadow = false;
      const pivot2 = new THREE.Group();
      pivot2.position.copy(c);
      pivot2.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.clone().negate(), y.clone().negate(), z));
      pivot2.add(low);
      this.head.add(pivot2);
      this.lowLids.push(low);
    }
    return lids;
  }

  restore() {
    for (const e of this.eyes) { e.bone.rotation.x = e.rx; e.bone.rotation.z = e.rz; e.bone.scale.copy(e.s); }
    for (const b of this.brows) { b.bone.rotation.x = b.rx; b.bone.position.z = b.pz; }
  }

  capture() {
    for (const e of this.eyes) { e.rx = e.bone.rotation.x; e.rz = e.bone.rotation.z; e.s.copy(e.bone.scale); }
    for (const b of this.brows) { b.rx = b.bone.rotation.x; b.pz = b.bone.position.z; }
  }

  /** Short expressions: 'hurt' (wide eyes, brows up), 'happy' (squint, brows up), 'jump' (a quick shout). */
  trigger(kind, dur) { this.react = kind; this.reactT = dur; }

  /**
   * mood: { look: {ahead (-1..1: behind..ahead), up (-1..1)} | null, throwing, throwPop, determined, alive }
   * (throwing = mid-throw, for the eyes; throwPop = the moment the egg leaves, the only time the mouth opens for it)
   */
  update(dt, mood) {
    this.reactT -= dt; if (this.reactT <= 0) this.react = null;
    const hurt = this.react === 'hurt', happy = this.react === 'happy', shout = this.react === 'jump';
    // --- blinking: every 2-5 s, sometimes twice
    if (this.blinkT < 0) {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0 && !hurt) { this.blinkT = 0; this.doubleBlink = Math.random() < 0.2; }
    }
    let blink = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const D = 0.16, b = this.blinkT / D;
      blink = b < 0.4 ? b / 0.4 : Math.max(0, 1 - (b - 0.4) / 0.6);
      if (this.blinkT >= D) {
        if (this.doubleBlink) { this.doubleBlink = false; this.blinkT = -0.0001; this.nextBlink = 0.08; }
        else { this.blinkT = -1; this.nextBlink = rand(2, 5); }
      }
    }
    // --- lids: blink over any squint
    const squint = !mood.alive ? 1 : happy ? 0.14 : mood.throwing ? 0.32 : hurt ? 0 : 0.06;
    this.low = damp(this.low, happy ? 0.36 : 0, 14, dt);   // happy: cheeks push the lower lids up
    const lidT = Math.max(blink, squint);
    this.lid = blink > 0 ? lidT : damp(this.lid, lidT, 18, dt);
    // --- gaze
    if (mood.look) {
      this.gfT = Math.max(0, Math.min(1, mood.look.ahead)); this.gvT = Math.max(-1, Math.min(1, mood.look.up));
      this.dartT = rand(0.3, 0.8);
    } else if ((this.dartT -= dt) <= 0) {
      // idle darts: mostly small glances, now and then straight at the camera
      if (Math.random() < 0.3) { this.gfT = 0; this.gvT = 0; } else { this.gfT = rand(0, 0.7); this.gvT = rand(-0.5, 0.5); }
      this.dartT = rand(0.5, 1.8);
    }
    this.gf = damp(this.gf, hurt ? 0 : this.gfT, 22, dt);
    this.gv = damp(this.gv, hurt ? 0.2 : this.gvT, 22, dt);
    // --- brows: curious lift when idle, down/forward when determined, high when hurt or happy
    const browT = hurt ? 1 : happy ? 0.6 : mood.determined ? -0.6 : 0.2;
    this.brow = damp(this.brow, browT, 10, dt);
    this.wide = damp(this.wide, hurt ? 1 : 0, hurt ? 20 : 5, dt);
    // --- mouth
    const mt = !mood.alive ? MOUTH.dead : hurt ? MOUTH.hurt : happy ? MOUTH.happy : mood.throwPop ? MOUTH.throw : shout ? MOUTH.jump : mood.determined ? MOUTH.grit : MOUTH.calm;
    const mk = hurt || mood.throwing || shout || this.wasShout ? 30 : 12; // snaps shut after a shout or a throw
    this.wasShout = shout || mood.throwing || (this.wasShout && Math.abs(this.mouth[0] ? this.mouth[0].v - mt[0] : 0) > 0.02);
    this.mouth.forEach((m, i) => { if (m) m.v = damp(m.v, mt[i], mk, dt); });
    this.apply();
  }

  apply() {
    for (const e of this.eyes) {
      e.bone.rotation.z = e.rz + e.k * (FACE.eyeTurn - FACE.lookFwd * this.gf);
      e.bone.rotation.x = e.rx + FACE.lookV * this.gv;
      e.bone.scale.copy(e.s).multiplyScalar(1 + 0.07 * this.wide);
    }
    for (const b of this.brows) {
      b.bone.rotation.x = b.rx + 0.4 * Math.max(0, this.brow);
      b.bone.position.z = b.pz + 0.11 * Math.max(0, -this.brow);
    }
    this.irisU.value = FACE.irisScale * (1 + 0.12 * this.wide);
    const a = FACE.lidOpen + (FACE.lidShut - FACE.lidOpen) * this.lid;
    for (const l of this.lids) l.rotation.x = a;
    const b = FACE.lidOpen + (FACE.lidShut - FACE.lidOpen) * this.low;
    for (const l of this.lowLids) l.rotation.x = b;
    for (const m of this.mouth) if (m) m.bone.quaternion.copy(m.q0).multiply(_mq.setFromAxisAngle(_X, m.v));
  }
}
