import * as THREE from 'three';
import { fixedView } from './frame.js';
import { lo } from '../quality.js';

/** 1 when the game draws straight to the screen (no grade pass): painted surfaces then write full alpha. */
export const PAINT_DIRECT = { value: 0 };
import { litSprite, WIND, LIT_SPRITES } from './litsprites.js';

// V2 backdrop: the concept painting split into depth layers placed in 3D.
//
//   sky   - sky, moons, smoke column            (far away, 900)
//   far   - the volcano and the mountain range  (~400)
//   mid   - cliffs, pinnacles and waterfalls    (150 -> 55, nearer toward the bottom)
//   near  - the lake, its islands, side cliffs  (a ground plane, 55 -> 30)
//
// Each layer is a grid draped over its own depth surface. Every layer also
// carries filled-in scenery behind the layers in front of it, so when the
// camera drifts and the layers slide against each other there are no holes.
// UFOs and floating islands are separate cut-outs that hover, and animated
// effects (smoke, lava glow, waterfalls, mist, clouds, lake sparkle, UFO beams)
// sit between the layers at their own depths.

const DIR = 'assets/v2/';
const W = 1672, H = 941; // painting size the coordinates below refer to

// cut-out UFOs and floating islands: [name, x0, y0, x1, y1 in the painting, x, y, w, h in the atlas]
// 5.7: world 1 is a new painting (5440 x 3066, cut into layers with Marigold depth, albedo and normals).
// cut-out UFOs and floating islands: [name, x0, y0, x1, y1 in the painting, x, y, w, h in the atlas]
const FLOATERS = { AW: 2132, AH: 466, items: [
  ['ufo_big',  1229,  47,  1419,  160,  0,  0,  466,  278],
  ['ufo_l',  567,  115,  673,  169,  470,  0,  260,  131],
  ['ufo_r',  1506,  185,  1587,  222,  734,  0,  198,  92],
  ['isl_c',  689,  165,  843,  355,  936,  0,  377,  466],
  ['isl_r',  1391,  241,  1536,  418,  1317,  0,  356,  433],
  ['isl_rs',  1207,  236,  1290,  336,  1677,  0,  202,  245],
  ['isl_l',  258,  245,  358,  319,  1883,  0,  245,  181],
] };
// tractor beams under the UFOs (the painted beams are taken out of the sky): [ufo name, x0, y0, x1, y1]
const BEAMS = [['ufo_big', 1300, 148, 1350, 315], ['ufo_l', 604, 160, 636, 232], ['ufo_r', 1534, 214, 1558, 284]];
// painted waterfalls: [x0, y0, x1, y1, layer, tone (0 bright streaks, 1 darker streaks for a bright white fall)]
const FALLS = [
  [490, 440, 578, 702, 'mid', 0], [810, 622, 908, 790, 'mid', 0], [1334, 490, 1420, 702, 'mid', 0],
];
const CRATER = [1040, 208];
const SMOKE_DRIFT = 40; // the painted column leans a little right as it rises

// 5.7: props on the mid layer take the painting's valley air (sampled around the right cliff)
const GRADE_MID = { sat: 0.72, gain: 0.92, haze: [0.33, 0.62, 0.66, 0.3] };
const PROPS = [
  // the brachiosaurus grazes on the right-hand cliff top, bushes in front hiding its legs
  ['brachiosaurus', 0.735, 0.535, 0.13, 'mid', { dd: 0, motion: 'graze', grade: GRADE_MID }],
  ['jungle_bush', 0.738, 0.542, 0.06, 'mid', { dd: -2.5, motion: 'bush', sway: 0.05, grade: GRADE_MID }],
  ['banana_bush', 0.765, 0.544, 0.055, 'mid', { dd: -3, motion: 'bush', sway: 0.05, flipX: true, grade: GRADE_MID }],
  ['pterodactyl', 0.15, 0.17, 0.05, 'sky', { d: 110, fly: 0.012, dof: 0.5 }],
  ['pterodactyl', 0.75, 0.26, 0.04, 'sky', { d: 150, fly: -0.009, dof: 0.6 }],
];

// lit replacements laid over painted elements: [sprite, painting rect, options]
//   align 'peak': the sprite's peak point is put at `at` (painting px), `height` in painting px
const COVERS = []; // 5.7: the new painting's volcano is detailed enough on its own

/** View depth of each layer for a painting point (u right, v down, 0..1). */
const DEPTH = {
  sky: () => 900,
  far: (u, v) => 430 - (v - 0.12) * 160,
  mid: (u, v) => THREE.MathUtils.clamp(150 - ((v - 0.2) / 0.52) * 95, 55, 150),
  near: (u, v) => THREE.MathUtils.clamp(23.4 / Math.max(0.026, v - 0.22), 30, 55),
};
const LAYERS = ['sky', 'far', 'mid', 'near'];
// distance of each layer for the depth-of-field blur: 0 sharp .. 1 farthest
const LAYER_DOF = { sky: 1, far: 0.85, mid: 0.55, near: 0.25 };

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const softTex = canvasTex(128, 128, (g, w) => {
  const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.45, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, w, w);
});

// billowing smoke puff: a cluster of shaded balls, lit from above
const puffTex = canvasTex(128, 128, (g, w) => {
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9; i++) {
    const x = w * (0.3 + r() * 0.4), y = w * (0.32 + r() * 0.4), rad = w * (0.16 + r() * 0.13);
    const grd = g.createRadialGradient(x - rad * 0.3, y - rad * 0.4, rad * 0.1, x, y, rad);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.55, 'rgba(200,200,205,0.95)');
    grd.addColorStop(0.9, 'rgba(150,150,160,0.6)'); grd.addColorStop(1, 'rgba(140,140,150,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
});

const cloudTex = canvasTex(256, 128, (g, w, h) => {
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 30; i++) {
    const x = w * 0.12 + r() * w * 0.76, y = h * 0.5 + (r() - 0.5) * h * 0.35, rad = 14 + r() * 30;
    const grd = g.createRadialGradient(x, y - rad * 0.3, 2, x, y, rad);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)'); grd.addColorStop(0.6, 'rgba(240,246,255,0.6)'); grd.addColorStop(1, 'rgba(230,240,255,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  // fade out toward every edge so the sprite never shows a straight border
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createRadialGradient(w / 2, w / 2, w * 0.15, w / 2, w / 2, w / 2);
  fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.setTransform(1, 0, 0, h / w, 0, 0); // squash the circle into an ellipse filling the canvas
  g.fillStyle = fade; g.fillRect(0, 0, w, w);
  g.setTransform(1, 0, 0, 1, 0, 0);
});

const FLOW_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// falling water: bright streaks scrolling down, soft at the sides and the ends
const FALL_FRAG = /* glsl */`
uniform float uTime, uSeed, uLight, uTone;
uniform vec2 uSize; // the fall's size in painting pixels
uniform sampler2D uMap; // the layer the fall is painted on
uniform vec4 uRect;     // the fall's rect in that layer's texture: u0, v0 (bottom), u1, v1 (top)
varying vec2 vUv;
float h(float x) { return fract(sin(x * 91.7 + uSeed) * 43758.5); }
void main() {
  // streak width, spacing and speed are measured in painting pixels (scaled to a 78 x 258 reference fall),
  // so a short fall runs at the same speed with the same size streaks as a tall one
  vec2 k = uSize / vec2(78.0, 258.0);
  float col = floor(vUv.x * 14.0 * k.x);
  float speed = 0.55 + h(col) * 0.5;
  float y = vUv.y * k.y + uTime * speed + h(col + 3.0);
  float streak = smoothstep(0.55, 1.0, sin(y * 18.0 + h(col + 7.0) * 6.0) * 0.5 + 0.5);
  // soft edges a fixed number of painting pixels wide, so a wide fall animates right across (a 25% fade on each
  // side left only the middle half of a wide fall moving)
  vec2 e = vec2(7.0, 14.0) / uSize;
  float edge = smoothstep(0.0, e.x, vUv.x) * smoothstep(1.0, 1.0 - e.x, vUv.x) * smoothstep(0.0, e.y * 1.4, vUv.y) * smoothstep(1.0, 1.0 - e.y, vUv.y);
  // uTone 0: bright streaks (falls painted in shade); 1: blue-grey streaks, so the motion shows on a fall painted
  // almost pure white (white streaks on white are invisible)
  // only on the painted water (bright, pale blue-white), not on the rock and plants around it, so the streaks
  // follow the fall's own shape (the short fall is a wide, slanted cascade)
  vec3 c = pow(texture2D(uMap, mix(uRect.xy, uRect.zw, vUv)).rgb, vec3(1.0 / 2.2));
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float mx = max(c.r, max(c.g, c.b)), sat = (mx - min(c.r, min(c.g, c.b))) / max(mx, 0.001);
  // ...and blue-tinted: the pale, sunlit rock beside the short fall is bright too, but not blue
  float water = smoothstep(0.6, 0.74, lum) * smoothstep(0.62, 0.45, sat) * smoothstep(0.1, 0.22, c.b - c.r);
  gl_FragColor = vec4(mix(vec3(1.0), vec3(0.5, 0.64, 0.8), uTone) * uLight, streak * edge * water * mix(0.45, 0.4, uTone));
}`;

// UFO tractor beam: a soft column with rings sliding down it
const BEAM_FRAG = /* glsl */`
uniform float uTime, uPulse, uLight;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float core = 1.0 - abs(vUv.x - 0.5) * 2.0;
  float rings = smoothstep(0.7, 1.0, sin((vUv.y + uTime * 0.6) * 40.0) * 0.5 + 0.5);
  float fade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
  float a = (core * core * 0.35 + rings * core * 0.35) * fade * uPulse;
  gl_FragColor = vec4(uColor * uLight, a);
}`;

// drifting mist band
const MIST_FRAG = /* glsl */`
uniform float uTime, uOpacity, uLight;
varying vec2 vUv;
float n(vec2 p) { return sin(p.x * 3.1 + sin(p.y * 2.3)) * 0.5 + sin(p.x * 7.3 - p.y * 1.7) * 0.25; }
void main() {
  vec2 p = vec2(vUv.x * 6.0 + uTime, vUv.y * 2.0);
  float body = smoothstep(0.0, 0.45, vUv.y) * smoothstep(1.0, 0.5, vUv.y) * smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
  float a = body * (0.55 + 0.45 * n(p)) * uOpacity;
  gl_FragColor = vec4(vec3(0.94, 0.97, 1.0) * uLight, a);
}`;

// low mist over the lake: soft wisps drifting across the water surface
const WATER_MIST_FRAG = /* glsl */`
uniform float uTime, uOpacity, uLight, uSeed;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
void main() {
  vec2 p = vec2(vUv.x * 7.0, vUv.y * 1.8);
  // two layers drifting at different speeds so the wisps slowly form and dissolve
  float w1 = fbm(p + vec2(uTime, uSeed));
  float w2 = fbm(p * 1.7 + vec2(-uTime * 0.55 + 3.1, uSeed * 1.3 + uTime * 0.04));
  float wisp = smoothstep(0.38, 0.8, w1 * 0.6 + w2 * 0.5);
  // hugs the water: densest low in the band, thinning upward and at the ends
  float body = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.35, vUv.y) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
  gl_FragColor = vec4(vec3(0.92, 0.97, 1.0) * uLight, body * wisp * uOpacity);
}`;

export class Backdrop3D {
  /**
   * @param scene   scene to add to
   * @param onReady called once the main layer images have loaded
   * @param onFail  called if a layer image fails to load
   */
  constructor(scene, { onReady, onFail } = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.group.visible = false;
    this.time = 0;
    this.light = 1;
    this._key = '';
    let failed = false;
    const manager = new THREE.LoadingManager(
      () => { if (failed) return; this.group.visible = true; this._key = ''; if (onReady) onReady(); },
      undefined,
      (url) => { if (failed) return; failed = true; this.group.visible = false; if (onFail) onFail(url); },
    );
    const loader = new THREE.TextureLoader(manager);
    const tex = (name, srgb = true) => {
      const t = loader.load(DIR + name);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    };

    // painted layers, back to front
    this.layers = LAYERS.map((name, i) => {
      // each cut-out layer is one image with its transparency built in (it used to be a colour image plus a
      // separate full-size alpha image: twice the graphics memory for the same picture)
      // 5.6: PCs load the 4096 x 2048 layers (assets/v2/hi/), phones the 2048 x 1024 ones (a quarter of the memory)
      const mat = new THREE.MeshBasicMaterial({ map: tex(lo('hi/', '') + name + (name === 'sky' ? '.jpg' : '.webp')), fog: false });
      mat.userData.dof = LAYER_DOF[name];
      if (name !== 'sky') mat.alphaTest = 0.5;
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = -10 + i;
      this.group.add(mesh);
      return { name, mesh, mat };
    });
    // lava rivers on the volcano: a hot glow that pulses and flows downhill
    this.lavaTime = { value: 0 };
    this.lavaHeat = { value: 1 };
    const lavaMap = tex('lava.png', false);
    this.layers[1].mat.onBeforeCompile = (sh) => {
      sh.uniforms.uLava = { value: lavaMap };
      sh.uniforms.uTime = this.lavaTime;
      sh.uniforms.uHeat = this.lavaHeat;
      sh.fragmentShader = 'uniform sampler2D uLava;\nuniform float uTime, uHeat;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        {
          float lava = texture2D(uLava, vMapUv).r;
          // bright pulses travelling down the flows (v decreases downhill)
          float flow = 0.5 + 0.5 * sin(vMapUv.y * 140.0 + uTime * 2.6 + sin(vMapUv.x * 90.0) * 1.5);
          float beat = 0.6 + 0.4 * sin(uTime * 1.7) * sin(uTime * 0.63 + 1.0);
          float glow = lava * (0.35 + 0.65 * flow) * beat * uHeat;
          diffuseColor.rgb += glow * vec3(1.0, 0.45, 0.08) * 0.9 + glow * glow * vec3(0.4, 0.3, 0.1);
        }`);
    };
    // sparkle on the lake: added to the near layer's shader
    this.sparkle = { value: 0 };
    // 5.6: the near layer is lit by the game's own sun. Its picture is the painting with the painted light taken out
    // (albedo) and near_n is its normal map (which way each bit faces, in screen space: x right, y up, z out of the
    // screen), so the cliffs and islands right behind the stage catch the same light as the 3D platforms
    const nearN = tex(lo('hi/', '') + 'near_n.webp', false);
    this.nearLight = {
      uNearN: { value: nearN },
      uSunDir: { value: new THREE.Vector3(-0.4, 0.7, 0.6).normalize() }, // view space, set every frame from the sun
      uSunCol: { value: new THREE.Color(1, 1, 1) },
      uAmbCol: { value: new THREE.Color(0.5, 0.5, 0.5) },
    };
    this.layers[3].mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.sparkle;
      Object.assign(sh.uniforms, this.nearLight);
      sh.fragmentShader = 'uniform float uTime;\nuniform sampler2D uNearN;\nuniform vec3 uSunDir, uSunCol, uAmbCol;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 n = normalize(texture2D(uNearN, vMapUv).xyz * 2.0 - 1.0);
          // 5.7: the near layer keeps its painted light; the game's sun only nudges it (30%), relative to an
          // average-lit surface, so it never goes darker or duller than the painting
          vec3 lit = (uAmbCol + uSunCol * max(dot(n, uSunDir), 0.0)) / (uAmbCol + uSunCol * 0.7);
          diffuseColor.rgb *= mix(vec3(1.0), clamp(lit, 0.75, 1.2), 0.3);
        }
        {
          vec3 c = diffuseColor.rgb;
          float lake = smoothstep(0.3, 0.45, c.b) * smoothstep(0.25, 0.4, c.g) * smoothstep(0.2, 0.08, c.r);
          vec2 q = vMapUv * vec2(520.0, 260.0);
          float s = sin(q.x + uTime * 1.7 + sin(q.y * 0.7 + uTime)) * sin(q.y * 1.3 - uTime * 1.3 + sin(q.x * 0.5));
          float clump = smoothstep(0.2, 0.9, sin(q.x * 0.021 + uTime * 0.21) * sin(q.y * 0.043 - uTime * 0.17) * 0.5 + 0.5);
          float glint = pow(max(s, 0.0), 60.0) * clump * smoothstep(0.62, 0.8, 1.0 - vMapUv.y);
          float wave = 0.04 * sin(q.x * 0.05 + q.y * 0.11 - uTime * 1.2);
          diffuseColor.rgb += lake * (glint * 1.4 + wave) * vec3(0.9, 1.0, 1.0);
        }`);
    };

    // floating cut-outs
    const ftex = tex('floaters.png');
    this.floaterMat = new THREE.MeshBasicMaterial({ map: ftex, transparent: true, depthWrite: false, fog: false, alphaTest: 0.03 });
    this.floaters = FLOATERS.items.map(([name, x0, y0, x1, y1, ax, ay, aw, ah], i) => {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), this.floaterMat);
      m.frustumCulled = false;
      m.renderOrder = -3;
      m.userData = { name, rect: [x0, y0, x1, y1], uv: [ax / FLOATERS.AW, 1 - (ay + ah) / FLOATERS.AH, (ax + aw) / FLOATERS.AW, 1 - ay / FLOATERS.AH], ph: i * 1.7, ufo: name.startsWith('ufo') };
      this.group.add(m);
      return m;
    });

    // effects
    this.fx = [];
    // transparent draw order, back to front: clouds and smoke, mist and waterfalls, floaters, beams
    const ORDER = { cloud: -7, smoke: -7, glow: -6, mist: -5, fall: -5, beam: -2 };
    const add = (mesh, kind, data) => { mesh.frustumCulled = false; mesh.renderOrder = ORDER[kind]; mesh.userData = { kind, ...data }; this.fx.push(mesh); return mesh; };
    for (const [ufo, ...rect] of BEAMS) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: FLOW_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uPulse: { value: 1 }, uLight: { value: 1 }, uColor: { value: new THREE.Color('#c58cff') } },
      });
      const parent = this.floaters.find((f) => f.userData.name === ufo);
      parent.add(add(new THREE.Mesh(new THREE.BufferGeometry(), mat), 'beam', { rect, ph: rect[0] * 0.01 }));
    }
    FALLS.forEach(([x0, y0, x1, y1, layer, tone = 0], i) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: FLOW_VERT, fragmentShader: FALL_FRAG, transparent: true, depthWrite: false,
        uniforms: {
          uTime: { value: 0 }, uSeed: { value: i * 3.7 }, uLight: { value: 1 }, uTone: { value: tone }, uSize: { value: new THREE.Vector2(x1 - x0, y1 - y0) },
          uMap: { value: this.layers[LAYERS.indexOf(layer)].mat.map }, uRect: { value: new THREE.Vector4(x0 / W, 1 - y1 / H, x1 / W, 1 - y0 / H) },
        },
      });
      this.group.add(add(new THREE.Mesh(new THREE.BufferGeometry(), mat), 'fall', { rect: [x0, y0, x1, y1], layer }));
    });
    // mist hiding the seams between layers, and low cloud banks
    for (const [x0, y0, x1, y1, d, op] of [[600, 400, 1500, 500, 260, 0.2], [560, 560, 1320, 640, 90, 0.1], [1450, 300, 1672, 380, 320, 0.12]]) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: FLOW_VERT, fragmentShader: MIST_FRAG, transparent: true, depthWrite: false,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: op }, uLight: { value: 1 } },
      });
      this.group.add(add(new THREE.Mesh(new THREE.BufferGeometry(), mat), 'mist', { rect: [x0, y0, x1, y1], d }));
    }
    // slight mist lying on the lake, in three bands from the far shore to the near water
    [[600, 752, 1330, 800, 46, 0.18], [580, 790, 1360, 870, 38, 0.15], [560, 860, 1400, 941, 33, 0.12]].forEach(([x0, y0, x1, y1, d, op], i) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: FLOW_VERT, fragmentShader: WATER_MIST_FRAG, transparent: true, depthWrite: false,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: op }, uLight: { value: 1 }, uSeed: { value: i * 5.3 } },
      });
      this.group.add(add(new THREE.Mesh(new THREE.BufferGeometry(), mat), 'mist', { rect: [x0, y0, x1, y1], d, lake: true }));
    });
    // clouds drifting across the sky between the moons and the mountains
    for (let i = 0; i < lo(6, 4); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.32 }));
      this.group.add(add(s, 'cloud', { u: i / 6 + 0.05, v: 0.2 + (i % 3) * 0.05, d: 520 + (i % 3) * 120, speed: 0.004 + (i % 2) * 0.003, size: 0.18 + (i % 3) * 0.05 }));
    }
    // lit sprites living in the painting
    this.props = PROPS.map(([name, u, v, frac, layer, o], i) => {
      const m = litSprite(name, { height: 1, fog: false, glow: 0.6, motion: o.motion || 'none', sway: o.sway, phase: i * 3.1, dof: o.dof ?? LAYER_DOF[layer], grade: o.grade || null });
      m.frustumCulled = false;
      m.renderOrder = -4;
      m.userData.prop = { name, u, v, frac, layer, ...o, dir: o.fly ? Math.sign(o.fly) : 1, ph: i * 2.1 };
      this.group.add(m);
      return m;
    });

    this.covers = COVERS.map(([name, rect, o]) => {
      const m = litSprite(name, { height: 1, fog: false, glow: o.glow ?? 0.6, dof: o.dof ?? 0, flow: !!o.flow, crisp: !!o.crisp, haze: o.haze || null });
      m.frustumCulled = false;
      m.userData.cover = { name, rect, ...o };
      this.group.add(m);
      return m;
    });

    // volcano: glow in the crater and smoke puffs rolling up the column
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: '#ff8a2a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    this.group.add(add(this.glow, 'glow', {}));
    const nSmoke = lo(22, 12);
    for (let i = 0; i < nSmoke; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: '#6e6470', transparent: true, depthWrite: false, fog: false, opacity: 0 }));
      this.group.add(add(s, 'smoke', { t: i / nSmoke, spin: i * 1.9, side: ((i * 7) % 5) / 4 - 0.5 }));
    }
    // embers spat out of the crater
    for (let i = 0; i < lo(10, 5); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: '#ffb040', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0 }));
      this.group.add(add(s, 'ember', { t: i / lo(10, 5), vx: (i % 2 ? 1 : -1) * (0.4 + ((i * 3) % 5) * 0.2), vy: 1.4 + ((i * 7) % 4) * 0.25 }));
    }
    this._markPainted();
  }

  /**
   * Mark everything painted so the grade pass leaves its colours alone and can blur
   * it by distance: opaque painted surfaces write alpha = 0.49 x distance (below 0.5 means
   * "painted"); see-through effects blend without touching the alpha underneath.
   * Lit sprites are lit by the scene's HDR lights, so they stay tone mapped like 3D.
   */
  _markPainted() {
    this.group.traverse((o) => {
      const mat = o.material;
      if (!mat || mat.isMeshStandardMaterial || mat.userData.painted) return;
      mat.userData.painted = true;
      if (mat.transparent) {
        const additive = mat.blending === THREE.AdditiveBlending;
        mat.blending = THREE.CustomBlending;
        mat.blendSrc = THREE.SrcAlphaFactor;
        mat.blendDst = additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
        mat.blendSrcAlpha = THREE.ZeroFactor;
        mat.blendDstAlpha = THREE.OneFactor;
      } else {
        const prev = mat.onBeforeCompile;
        mat.onBeforeCompile = (sh, r) => {
          if (prev) prev(sh, r);
          sh.uniforms.uPaintDirect = PAINT_DIRECT;
          sh.fragmentShader = 'uniform float uPaintDirect;\n' + sh.fragmentShader.replace(/}\s*$/, `  gl_FragColor.a = mix(${((mat.userData.dof ?? 1) * 0.49).toFixed(3)}, 1.0, uPaintDirect);\n}`);
        };
        mat.customProgramCacheKey = () => 'painted' + mat.uuid;
      }
      mat.needsUpdate = true;
    });
  }

  /** Rebuild every piece for the current screen shape (the projection depends on it). */
  build(cam) {
    const key = cam.fov.toFixed(2) + '/' + cam.aspect.toFixed(3);
    if (this._key === key) return;
    this._key = key;
    const aspect = cam.aspect;
    const view = fixedView(cam.fov, aspect);
    const pc = new THREE.PerspectiveCamera(cam.fov, aspect, 0.1, 5000);
    pc.position.copy(view.pos);
    pc.lookAt(view.target);
    pc.updateMatrixWorld();
    pc.updateProjectionMatrix();
    const fwd = pc.getWorldDirection(new THREE.Vector3());
    this.f = (window.innerHeight / 2) / Math.tan((cam.fov * Math.PI) / 360); // pixels per unit at distance 1
    // cover-crop the painting to the screen; wide screens lose mostly the bottom (behind the floor)
    const ia = W / H;
    let fx = 1, fy = 1, ox = 0, oy = 0;
    if (aspect > ia) { fy = ia / aspect; oy = (1 - fy) * 0.25; } else { fx = aspect / ia; ox = (1 - fx) / 2; }
    const dir = new THREE.Vector3();
    const place = (u, v, d, out = new THREE.Vector3()) => {
      dir.set(((u - ox) / fx) * 2 - 1, 1 - ((v - oy) / fy) * 2, 0.5).unproject(pc).sub(pc.position).normalize();
      return out.copy(pc.position).addScaledVector(dir, d / dir.dot(fwd));
    };
    this.place = place;
    // a quad covering painting rect [x0, y0, x1, y1] at depth d (or d(u, v) per corner)
    const quad = (mesh, [x0, y0, x1, y1], d, uv = [0, 0, 1, 1]) => {
      const u0 = x0 / W, u1 = x1 / W, v0 = y0 / H, v1 = y1 / H;
      const dd = typeof d === 'function' ? d : () => d;
      const c = [[u0, v1], [u1, v1], [u0, v0], [u1, v0]].map(([u, v]) => place(u, v, dd(u, v)));
      const g = mesh.geometry;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(c.flatMap((q) => [q.x, q.y, q.z])), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([uv[0], uv[1], uv[2], uv[1], uv[0], uv[3], uv[2], uv[3]]), 2));
      g.setIndex([0, 1, 2, 2, 1, 3]);
    };

    // layers
    const NX = lo(120, 80), NY = lo(68, 46), M = 0.03;
    for (const L of this.layers) {
      const depth = DEPTH[L.name];
      const pos = new Float32Array((NX + 1) * (NY + 1) * 3), uv = new Float32Array((NX + 1) * (NY + 1) * 2);
      const p = new THREE.Vector3();
      let k = 0;
      for (let j = 0; j <= NY; j++) {
        const v = -M + (j / NY) * (1 + 2 * M);
        for (let i = 0; i <= NX; i++) {
          const u = -M + (i / NX) * (1 + 2 * M);
          place(u, v, depth(u, v), p);
          pos.set([p.x, p.y, p.z], k * 3);
          uv.set([u, 1 - v], k * 2);
          k++;
        }
      }
      const idx = [];
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = L.mesh.geometry;
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
    }
    // floaters hover in front of the far mountains
    for (const m of this.floaters) {
      const d = m.userData.name === 'ufo_big' ? 240 : m.userData.ufo ? 300 : 330;
      quad(m, m.userData.rect, d, m.userData.uv);
      m.userData.d = d;
      m.userData.amp = d * 0.006;
    }
    for (const m of this.fx) {
      const u = m.userData;
      if (u.kind === 'beam') {
        const parent = this.floaters.find((f) => f.children.includes(m));
        quad(m, u.rect, parent.userData.d + 1);
      } else if (u.kind === 'fall') {
        // a flat card just in front of the nearest point of its layer under it: the layer's depth curve bends
        // (mid is clamped at 55), so a card following only its corners would sink behind the layer in places
        const [x0, y0, x1, y1] = u.rect;
        let dMin = Infinity;
        for (let k = 0; k <= 8; k++) for (const x of [x0, x1]) dMin = Math.min(dMin, DEPTH[u.layer](x / W, (y0 + ((y1 - y0) * k) / 8) / H));
        quad(m, u.rect, dMin - 0.5);
      } else if (u.kind === 'mist') {
        quad(m, u.rect, u.d);
      }
    }
    // a little in front of the volcano everywhere, so its slopes never clip the smoke and glow
    this.pc = pc;
    this.fy = fy;
    this.tanV = Math.tan((cam.fov * Math.PI) / 360);
    for (const m of this.props) this._placeProp(m);
    for (const m of this.covers) this._placeCover(m);
    this.crater = place(CRATER[0] / W, CRATER[1] / H, 365);
    this.glow.position.copy(this.crater);
    this.glow.scale.setScalar(62);
    this.smokeTop = place((CRATER[0] + SMOKE_DRIFT) / W, 0.0, 365);
    this.unitsPerU = place(1, 0.2, 600).x - place(0, 0.2, 600).x; // width of the painting at depth 600
  }

  /**
   * Fit a lit replacement over its painted counterpart: bottom-centre on the rect, scaled to
   * the rect's size at its depth (or a peak/point alignment for the volcano).
   */
  _placeCover(m, depth) {
    const C = m.userData.cover;
    const info = LIT_SPRITES[m.userData.litSprite];
    const asp = info.w / info.h; // the sprite card is 1 unit tall and asp units wide
    let u, v, hPx;
    if (C.align === 'peak') {
      hPx = C.height;
      const [px, py] = info.peak;
      const wPx = hPx * asp;
      u = (C.at[0] - (px - 0.5) * wPx * (C.flipX ? -1 : 1)) / W;
      v = (C.at[1] - py * hPx + hPx) / H;
    } else {
      const [x0, y0, x1, y1] = C.rect;
      const rw = x1 - x0, rh = y1 - y0;
      hPx = C.fit === 'width' ? rw / asp : C.fit === 'height' ? rh : Math.max(rh, rw / asp);
      u = (x0 + x1) / 2 / W;
      v = y1 / H;
    }
    const d = depth ?? (C.d || DEPTH[C.layer](u, v) + (C.dd || 0));
    this.place(u, v, d, m.position);
    if (C.floater) m.position.sub(m.parent.position); // child of a bobbing floater
    // world height of hPx painting pixels at this depth
    const s = (hPx / H / this.fy) * 2 * d * this.tanV;
    m.scale.set(s * (C.flipX ? -1 : 1), s, s);
    m.quaternion.copy(this.pc.quaternion);
  }
  /** Stand a prop on its base point in the painting, sized as a share of the screen height. */
  _placeProp(m) {
    const P = m.userData.prop;
    const d = P.d || DEPTH[P.layer](P.u, P.v) - 1.5 + (P.dd || 0);
    this.place(P.u, P.v, d, m.position);
    const s = P.frac * 2 * d * this.tanV;
    m.scale.set(s * P.dir * (P.flipX ? -1 : 1), s, s);
    m.quaternion.copy(this.pc.quaternion);
    P.d0 = d;
  }

  setLight(l) {
    this.light = l;
    this.lavaHeat.value = 1 + (1 - l) * 1.6; // lava reads hotter in the dark
    for (const L of this.layers) L.mat.color.setScalar(l);
    this.floaterMat.color.setScalar(l);
    for (const m of this.fx) {
      if (m.material.uniforms && m.material.uniforms.uLight) m.material.uniforms.uLight.value = l;
      else if (m.userData.kind === 'cloud') m.material.color.setScalar(l);
    }
  }

  update(dt, cam, sun) {
    if (sun && cam && this.nearLight) {
      // the game's sun, as seen from the camera (the normal map is in screen space)
      const d = this.nearLight.uSunDir.value.subVectors(sun.position, sun.target.position).normalize();
      d.transformDirection(cam.matrixWorldInverse);
      // the sun's tint, softened (the painting already carries the world's colour), at a strength that keeps the
      // layer as bright as it was painted: about 1x on surfaces facing up or out of the screen
      const c = sun.color, k = 1 / Math.max(c.r, c.g, c.b, 1e-3), t = 0.3;
      this.nearLight.uSunCol.value.setRGB((1 - t + t * c.r * k) * 0.8, (1 - t + t * c.g * k) * 0.8, (1 - t + t * c.b * k) * 0.8);
    }
    this.build(cam);
    if (!this.place) return;
    const t = (this.time += dt);
    this.sparkle.value = t;
    this.lavaTime.value = t;
    for (const m of this.props) {
      const P = m.userData.prop;
      if (P.fly) {
        P.u += P.fly * dt;
        if (P.u > 1.15) P.u = -0.15;
        if (P.u < -0.15) P.u = 1.15;
        P.dir = Math.sign(P.fly); // the painting faces right; mirror it when flying left
        this._placeProp(m);
        m.position.y += Math.sin(t * 1.3 + P.ph) * P.d0 * 0.01;
        m.scale.y *= 0.92 + 0.08 * Math.sin(t * 6 + P.ph); // a hint of wing beats
      } else if (P.bob) {
        if (P.y0 === undefined || P.key !== this._key) { P.y0 = m.position.y; P.x0 = m.position.x; P.key = this._key; }
        m.position.y = P.y0 + Math.sin(t * 0.6 + P.ph) * P.d0 * 0.008;
        if (P.drift) {
          m.position.x = P.x0 + Math.sin(t * 0.32 + P.ph) * P.d0 * P.drift;
          m.rotation.z = Math.sin(t * 0.32 + P.ph + 0.6) * 0.025; // banks gently into each turn
        }
      }
    }
    for (const m of this.floaters) {
      const d = m.userData;
      m.position.y = Math.sin(t * (d.ufo ? 0.9 : 0.5) + d.ph) * d.amp;
      m.position.x = d.ufo ? Math.sin(t * 0.35 + d.ph) * d.amp * 1.5 : 0;
      m.rotation.z = d.ufo ? Math.sin(t * 0.7 + d.ph) * 0.004 : 0;
    }
    for (const m of this.fx) {
      const u = m.userData;
      if (u.kind === 'beam') {
        m.material.uniforms.uTime.value = t;
        m.material.uniforms.uPulse.value = 0.75 + 0.25 * Math.sin(t * 3 + u.ph);
      } else if (u.kind === 'fall') {
        m.material.uniforms.uTime.value = t;
      } else if (u.kind === 'mist') {
        // mist rolls along with the wind
        u.scroll = (u.scroll || 0) - dt * 0.05 * (0.3 + WIND.x * WIND.strength * (WIND.speed || 1));
        m.material.uniforms.uTime.value = u.scroll;
      } else if (u.kind === 'cloud') {
        // clouds drift with the wind (a slow default drift when it is calm)
        u.u += u.speed * dt * (0.25 + WIND.x * WIND.strength * (WIND.speed || 1)) ;
        if (u.u > 1.15) u.u = -0.15;
        if (u.u < -0.15) u.u = 1.15;
        this.place(u.u, u.v, u.d, m.position);
        const s = this.unitsPerU * u.size * (u.d / 600);
        m.scale.set(s, s * 0.45, 1);
      } else if (u.kind === 'smoke') {
        // billows up out of the crater, swelling, drifting right and cooling from orange to grey
        u.t = (u.t + dt * 0.05) % 1;
        const k = u.t;
        m.position.lerpVectors(this.crater, this.smokeTop, Math.pow(k, 0.85));
        // drifts with the wind (direction and strength from Settings); a little rise even in still air
        m.position.x += (Math.sin(k * 6 + u.spin) * 6 + u.side * 30 * k) + k * k * 40 * WIND.x * WIND.strength;
        m.position.y += k * k * 25 * WIND.y * WIND.strength;
        m.position.z += 2 - k * 4; // later puffs slip behind newer ones
        const sc = (16 + k * 80) * (0.8 + 0.4 * ((u.spin * 13) % 1));
        m.scale.setScalar(sc);
        const hot = Math.max(0, 1 - k * 2.6);
        m.material.color.setRGB(0.5 + hot * 0.5, 0.38 + hot * 0.22, 0.42 - hot * 0.22).multiplyScalar(Math.max(0.45, this.light) * (1 - k * 0.2));
        m.material.opacity = Math.min(1, k * 10) * Math.pow(1 - k, 1.5) * 0.5;
        m.material.rotation = u.spin;
      } else if (u.kind === 'ember') {
        u.t += dt * 0.55;
        if (u.t > 1) { u.t -= 1; u.vx = (Math.random() - 0.5) * 2.2; u.vy = 1.3 + Math.random() * 0.8; }
        const k = u.t;
        m.position.copy(this.crater);
        m.position.x += u.vx * k * 30;
        m.position.y += (u.vy * k - k * k * 1.6) * 30;
        m.position.z += 3;
        m.scale.setScalar(4 * (1 - k * 0.6));
        m.material.opacity = (1 - k) * 0.9;
      } else if (u.kind === 'glow') {
        m.material.opacity = 0.42 + Math.sin(t * 2.3) * 0.12 + Math.sin(t * 6.1) * 0.06;
      }
    }
  }
}
