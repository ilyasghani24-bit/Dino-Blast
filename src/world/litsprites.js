import * as THREE from 'three';
import { lo } from '../quality.js';
import { windVector } from '../settings.js';

// Lit 2D sprites: painted cut-outs that react to the scene's lights.
//
// Each sprite comes as assets/sprites/<size>/<name>_<map>.webp (1024 on desktop, 512 on phones):
//   color     the painting, background removed (alpha)
//   normal    which way each pixel faces (tangent space, green = up)
//   ao        darkening in creases and crevices
//   emissive  parts that give off their own light (lava, UFO lights, runes, crystals)
// Full-size PNG maps (with height maps) live outside the game in the lit-sprites folder.
//
// litSprite() returns a flat card with a MeshStandardMaterial, so the game's sun,
// sky/ground light and environment light shade it like the 3D models, and the
// emissive parts keep glowing at night. Set the glow per theme with setSpriteGlow().

export const LIT_SPRITES = {
  baobab_tree_a: { w: 1024, h: 899 }, palm_tree_vines: { w: 920, h: 1024 }, pterodactyl: { w: 1024, h: 701 },
  volcano: { w: 1024, h: 1015, emissive: true }, ufo: { w: 872, h: 1024, emissive: true }, brachiosaurus: { w: 1024, h: 842 },
  rock_arch: { w: 1024, h: 622 }, floating_island: { w: 757, h: 1024 }, rune_pillar: { w: 595, h: 1024, emissive: true },
  alien_portal: { w: 1024, h: 849, emissive: true }, banana_bush: { w: 1024, h: 871 }, hanging_vines_a: { w: 1024, h: 786 },
  hanging_vines_b: { w: 861, h: 1024 }, red_leaf_plant: { w: 1024, h: 879 }, jungle_bush: { w: 1024, h: 829 },
  palm_cluster: { w: 1024, h: 975 }, baobab_tree_b: { w: 1024, h: 988 },
  // V5.1 scenery pack (albedo art, lighting maps generated): moons, volcano, mountains, islands,
  // UFOs, mesa, waterfall cliff, border walls, vine canopy and a foreground rock
  moon_large: { w: 956, h: 962, emissive: true }, moon_small: { w: 755, h: 763, emissive: true },
  volcano_px: { w: 1024, h: 382, emissive: true, peak: [0.592, 0.016] }, mountains_far: { w: 2007, h: 511 },
  island_left: { w: 1024, h: 972 }, island_right: { w: 747, h: 940 }, island_center: { w: 938, h: 904 },
  ufo_large: { w: 1024, h: 591, emissive: true }, ufo_small: { w: 1024, h: 631, emissive: true },
  mesa: { w: 766, h: 923 }, waterfall_cliff: { w: 1024, h: 582 }, wall_left: { w: 281, h: 1534 },
  wall_right: { w: 232, h: 1536 }, vine_canopy: { w: 2048, h: 667 }, ground_rock: { w: 1024, h: 464 },
};

// effect clock for glowing parts that animate on their own (lava flow), independent of wind speed
export const FX_TIME = { value: 0 };

// Wind: one shared clock, gust strength and direction for everything that moves in it
// (sprites, grass, leaves, smoke, clouds, mist). Driven by the Settings screen; call updateWind each frame.
export const WIND = { time: { value: 0 }, gust: { value: 1 }, dir: { value: [1, 0] }, strength: 1, x: 1, y: 0 };
let windT = 0;
export function updateWind(dt) {
  const w = windVector();
  windT += dt * w.speed;
  WIND.time.value = windT;
  // slow gusts: calm spells and stronger puffs
  const gust = 0.65 + 0.35 * Math.sin(windT * 0.31) + 0.25 * Math.max(0, Math.sin(windT * 0.87 + 1.3)) ** 3;
  WIND.gust.value = gust * w.strength;
  WIND.dir.value[0] = w.x; WIND.dir.value[1] = w.y;
  WIND.strength = w.strength; WIND.x = w.x; WIND.y = w.y; WIND.speed = w.speed;
  FX_TIME.value += dt;
}

// How each kind of sprite moves:
//   tree   trunk stays put, the crown sways and its fronds flutter
//   bush   whole plant bends from the base, leaves flutter a lot
//   vine   hangs from the top: the tips swing the most
//   graze  brachiosaurus: neck dips into the tree to eat, then lifts and chews
const MOTION_GLSL = /* glsl */`
uniform float uWindTime, uGust, uSwayAmt, uPhase, uW, uH;
uniform vec2 uWindDir;
uniform int uMotion;
vec3 windMove(vec3 p, vec2 uv) {
  float t = uWindTime + uPhase;
  if (uMotion == 4) {
    // graze: head region (upper right of the image) lowers in a slow cycle and chews when down
    float head = smoothstep(0.55, 0.92, uv.x) * smoothstep(0.42, 0.95, uv.y);
    float cyc = 0.5 + 0.5 * sin(t * 0.55);
    float dip = smoothstep(0.35, 1.0, cyc);
    float chew = sin(t * 9.0) * smoothstep(0.85, 0.99, uv.x) * smoothstep(0.82, 0.99, uv.y) * dip;
    p.y += (-dip * 0.11 * head + chew * 0.006) * uH;
    p.x += (dip * 0.03 * head) * uW;
    // breathing
    p.y += sin(t * 1.4) * 0.004 * uH * smoothstep(0.2, 0.6, uv.y);
    return p;
  }
  float k;
  if (uMotion == 3) k = pow(1.0 - uv.y, 1.5);          // vine: free at the bottom
  else if (uMotion == 1) k = smoothstep(0.35, 1.0, uv.y); // tree: crown only
  else k = pow(uv.y, 1.3);                              // bush: bends from the base
  float g = uGust;                         // gust x strength setting (0 when wind is off)
  // the wind's direction in this sprite's own space (mirrored sprites have a flipped x axis)
  float side = sign(modelMatrix[0][0]);
  vec2 wd = vec2(uWindDir.x * side, uWindDir.y);
  // a steady lean downwind plus a gusting sway along the wind
  float push = (0.35 + sin(t * 0.7 + uv.x * 0.8) * 0.25) * g;
  // flutter: neighbouring leaves move out of step, so the plant reads as separate pieces
  float flutter = (sin(t * 2.1 + uv.x * 6.0 + uv.y * 4.0) * 0.07 + sin(t * 3.0 + uv.x * 9.0 - uv.y * 7.0) * 0.03) * min(g, 1.5);
  float a = k * uSwayAmt;
  p.x += a * (push * wd.x + flutter) * uW;
  p.y += a * (push * wd.y * 0.5 - abs(push * wd.x) * 0.25 + flutter * 0.15) * uH;
  return p;
}
`;
const MOTION = { none: 0, tree: 1, bush: 2, vine: 3, graze: 4 };

const DIR = lo('assets/sprites/1024/', 'assets/sprites/512/');
const loader = new THREE.TextureLoader();
const cache = new Map();
const glowing = new Set();

function maps(name) {
  if (cache.has(name)) return cache.get(name);
  const tex = (m, srgb) => {
    const t = loader.load(`${DIR}${name}_${m}.webp`);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const info = LIT_SPRITES[name];
  const set = { color: tex('color', true), normal: tex('normal', false), ao: tex('ao', false), emissive: info.emissive ? tex('emissive', true) : null };
  cache.set(name, set);
  return set;
}

/**
 * A lit sprite card, standing on its bottom edge at the origin.
 * @param name     one of LIT_SPRITES
 * @param height   height in world units (width follows the image)
 * @param relief   strength of the normal map (0 = flat painting, 1.4 = default)
 * @param glow     emissive strength (see setSpriteGlow for per-theme values)
 */
/**
 * @param dof  how far away this sprite is for the depth-of-field blur, 0 (sharp) .. 1 (sky),
 *             written into the alpha channel for the grade pass (see post.js)
 */
export function litSprite(name, { height = 3, relief = 1.4, glow = 0.6, flip = false, fog = true, anchor = 'bottom', motion = 'none', sway = 0.05, phase = Math.random() * 20, dof = 0, flow = false, crisp = false, orb = null, haze = null, grade = null } = {}) {
  const info = LIT_SPRITES[name];
  if (!info) throw new Error('Unknown lit sprite: ' + name);
  const t = maps(name);
  const mat = new THREE.MeshStandardMaterial({
    map: t.color, normalMap: t.normal, aoMap: t.ao, emissiveMap: t.emissive,
    emissive: t.emissive ? 0xffffff : 0x000000, emissiveIntensity: glow,
    roughness: 0.82, metalness: 0, alphaTest: 0.45, side: THREE.DoubleSide, fog,
  });
  mat.normalScale.set(relief, relief);
  const w = (height * info.w) / info.h;
  const moving = motion !== 'none';
  const geo = new THREE.PlaneGeometry(w, height, moving ? lo(14, 8) : 1, moving ? lo(18, 10) : 1);
  const u = { uWindTime: WIND.time, uGust: WIND.gust, uWindDir: WIND.dir, uSwayAmt: { value: sway }, uPhase: { value: phase }, uW: { value: w }, uH: { value: height }, uMotion: { value: MOTION[motion] }, uDofAlpha: { value: 1 - dof * 0.49 }, uFxTime: FX_TIME, uHaze: { value: new THREE.Vector4(...(haze || [0, 0, 0, 0])) }, uGrade: { value: new THREE.Vector4(...(grade ? [grade.sat ?? 1, grade.gain ?? 1, grade.lift ?? 0, 0] : [1, 1, 0, 0])) }, uGHaze: { value: new THREE.Vector4(...((grade && grade.haze) || [0, 0, 0, 0])) }, uOrb: { value: new THREE.Vector4(...(orb || [0.5, 0.5, 0.1]), info.w / info.h) } };
  if (moving || dof > 0 || flow || crisp || orb || haze || grade) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      if (moving) sh.vertexShader = MOTION_GLSL + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = windMove(transformed, uv);');
      if (dof > 0) sh.fragmentShader = 'uniform float uDofAlpha;\n' + sh.fragmentShader.replace(/}\s*$/, '  gl_FragColor.a = uDofAlpha;\n}');
      if (crisp) {
        // sample the painting from a sharper mip level, so a small sprite keeps its detail
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#ifdef USE_MAP
          diffuseColor *= texture2D( map, vMapUv, -0.5 );
        #endif`).replace('#include <normal_fragment_maps>', `#if defined( USE_NORMALMAP_TANGENTSPACE )
          vec3 mapN = texture2D( normalMap, vNormalMapUv, -0.5 ).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = normalize( tbn * mapN );
        #endif`);
      }
      if (orb) {
        // energy orb: a slow pulse plus a swirl turning around its centre
        sh.fragmentShader = 'uniform float uFxTime;\nuniform vec4 uOrb;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec2 od = vec2((vMapUv.x - uOrb.x) * uOrb.w, vMapUv.y - uOrb.y) / uOrb.z;
            float orr = length(od);
            float core = 1.0 - smoothstep(0.0, 1.0, orr);
            float ang = atan(od.y, od.x);
            float swirl = 0.5 + 0.5 * sin(ang * 3.0 - orr * 9.0 + uFxTime * 2.4);
            float pulse = 0.82 + 0.22 * sin(uFxTime * 2.1) + 0.08 * sin(uFxTime * 5.7);
            totalEmissiveRadiance *= mix(1.0, pulse * (0.7 + 0.6 * swirl), core);
            totalEmissiveRadiance += vec3(0.35, 0.8, 1.0) * core * core * (0.35 + 0.25 * sin(uFxTime * 2.1)) * 1.0;
          }`);
      }
      if (haze) {
        // aerial perspective: fade toward the sky colour so it sits far away
        sh.fragmentShader = 'uniform vec4 uHaze;\n' + sh.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze.rgb, uHaze.a);`);
      }
      if (grade) {
        // 5.7: match the painted backdrop: less saturation, a little darker or lighter, and a wash of the
        // painting's own air colour, so the rendered sprites don't look pasted on
        sh.fragmentShader = 'uniform vec4 uGrade;\nuniform vec4 uGHaze;\n' + sh.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>
          float gL = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          gl_FragColor.rgb = mix(vec3(gL), gl_FragColor.rgb, uGrade.x) * uGrade.y + uGrade.z;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uGHaze.rgb, uGHaze.a);`);
      }
      if (flow) {
        // lava: bright pulses travelling downhill through the glowing parts, plus a slow throb
        sh.fragmentShader = 'uniform float uFxTime;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float lavaFlow = 0.5 + 0.5 * sin(vMapUv.y * 70.0 + uFxTime * 2.6 + sin(vMapUv.x * 45.0) * 1.5);
          totalEmissiveRadiance *= (0.45 + 0.95 * lavaFlow) * (0.8 + 0.25 * sin(uFxTime * 1.7) * sin(uFxTime * 0.63 + 1.0));`);
      }
    };
    mat.customProgramCacheKey = () => (moving ? 'wind' : '') + (dof > 0 ? 'dof' : '') + (flow ? 'flow' : '') + (crisp ? 'crisp' : '') + (orb ? 'orb' : '') + (haze ? 'haze' : '') + (grade ? 'grade' : '');
  }
  if (anchor === 'bottom') geo.translate(0, height / 2, 0);
  else if (anchor === 'top') geo.translate(0, -height / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  if (flip) mesh.scale.x = -1;
  mesh.userData.litSprite = name;
  mesh.userData.size = { w, h: height };
  if (t.emissive) glowing.add(mat);
  return mesh;
}

/** Glow strength for every emissive sprite: ~0.5 by day, ~1.2 at sunset, ~2.2 at night. */
export function setSpriteGlow(value) {
  for (const m of glowing) m.emissiveIntensity = value;
}
