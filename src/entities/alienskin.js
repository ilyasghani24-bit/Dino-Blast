import * as THREE from 'three';
// The e1 alien's look (lime skin, magenta eyes, yellow belly, blue helmet with orange trim, sneakers)
// is painted in the shader. The model is untextured, so every region comes from per-vertex data baked
// into alien_e1.glb plus the bind-pose position, which keeps the paint glued on while the rig animates:
//   _part  which piece a vertex belongs to (see PART below)
// Per-alien uniforms: helmet colour (type / mood), bulb colour and glow.

const PALETTE = {
  skin: '#8fd62a', skinDark: '#3f8a10', belly: '#f4d978', bellyDark: '#c99a3a',
  sclera: '#ffffff', iris: '#e8178f', irisDeep: '#7a0c78', pupil: '#2a0630',
  helmetIn: '#16205a', trim: '#ff8a1a', disc: '#3446c8', decal: '#a8dcff',
  shoe: '#2c3fb0', sole: '#ff7a1a', lace: '#e8323c', stalk: '#ff8a1a',
};
const vec = (hex) => {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

const COMMON = /* glsl */`
varying vec3 vBindP; varying vec3 vBindN; varying float vPart; varying float vRimY;
uniform vec3 uHelmet; uniform vec3 uBulb; uniform float uBulbOn;
float aPaint = 0.0; // set per region: 0 = matte skin, 1 = glossy plastic, 2 = wet eye
`;

function eyePaint() {
  return /* glsl */`
    {
      bool left = vBindP.x > 0.0;
      vec3 c = left ? vec3(0.805, 2.425, 0.581) : vec3(-0.804, 2.424, 0.58);
      vec3 d = normalize(vBindP - c);
      vec3 fwd = normalize(vec3(left ? 0.24 : -0.24, -0.04, 1.0));
      float a = acos(clamp(dot(d, fwd), -1.0, 1.0));
      vec3 col = ${vec(PALETTE.sclera)};
      // big magenta iris, deepening toward the middle, dark pupil
      float iris = 1.0 - smoothstep(0.86, 0.9, a);
      vec3 irisCol = mix(${vec(PALETTE.irisDeep)}, ${vec(PALETTE.iris)}, smoothstep(0.25, 0.8, a));
      // a lighter crescent at the bottom of the iris, like the reference
      irisCol = mix(irisCol, ${vec(PALETTE.iris)} * 1.25, smoothstep(0.2, 0.75, -d.y) * smoothstep(0.45, 0.8, a) * 0.6);
      col = mix(col, irisCol, iris);
      col = mix(col, ${vec(PALETTE.pupil)}, 1.0 - smoothstep(0.3, 0.34, a));
      // painted highlights: a big one up-left (as seen) and a small one under it
      vec3 h1 = normalize(fwd + vec3(-0.42, 0.5, 0.0)), h2 = normalize(fwd + vec3(-0.15, 0.12, 0.0));
      col = mix(col, vec3(1.0), 1.0 - smoothstep(0.17, 0.2, acos(clamp(dot(d, h1), -1.0, 1.0))));
      col = mix(col, vec3(1.0), 1.0 - smoothstep(0.07, 0.09, acos(clamp(dot(d, h2), -1.0, 1.0))));
      diffuseColor.rgb = col;
      aPaint = 2.0;
    }`;
}

function skinPaint() {
  return /* glsl */`
    if (vPart > 2.5) {
      ${eyePaint()}
    } else if (vPart > 1.5) {
      diffuseColor.rgb = ${vec(PALETTE.pupil)};
    } else {
      // lime skin, a touch darker low down and on the back
      float shade = smoothstep(0.4, 2.4, vBindP.y) * 0.6 + smoothstep(-0.6, 0.6, vBindP.z) * 0.4;
      vec3 col = mix(${vec(PALETTE.skinDark)}, ${vec(PALETTE.skin)}, 0.45 + 0.55 * shade);
      // yellow belly plates on the front of the torso
      if (vPart > 0.5) {
        float belly = smoothstep(0.42, 0.34, abs(vBindP.x)) * smoothstep(0.02, 0.16, vBindP.z)
                    * smoothstep(0.42, 0.52, vBindP.y) * smoothstep(1.52, 1.4, vBindP.y);
        vec3 b = mix(${vec(PALETTE.bellyDark)}, ${vec(PALETTE.belly)}, smoothstep(0.1, 0.4, vBindP.z));
        col = mix(col, b, belly);
      }
      diffuseColor.rgb = col;
    }`;
}

function helmetPaint() {
  return /* glsl */`
    vec3 col = uHelmet; aPaint = 1.0;
    if (vPart > 14.5) col = ${vec(PALETTE.stalk)};                       // antenna stalk
    else if (vPart > 13.5) col = uBulb;                                  // antenna bulb
    else if (vPart > 12.5) {                                             // sneakers
      col = ${vec(PALETTE.shoe)};
      if (vBindP.y < 0.075) col = ${vec(PALETTE.sole)};
      else if (vBindP.y < 0.13) col = vec3(0.96);
      if (vBindP.y > 0.37) col = ${vec(PALETTE.sole)};
      if (vBindP.z > 0.28 && vBindP.y > 0.2 && vBindP.y < 0.37) col = ${vec(PALETTE.lace)};
    }
    else if (vPart > 11.5) { col = ${vec(PALETTE.skin)}; aPaint = 0.0; } // little fangs: blend into the lip
    else if (vPart > 10.5) {                                             // ear-cup centre discs
      col = ${vec(PALETTE.disc)};
      float rr = length(vBindP.yz - vec2(2.41, -0.05));
      col = mix(col, ${vec(PALETTE.trim)}, smoothstep(0.11, 0.13, rr) * (1.0 - smoothstep(0.15, 0.17, rr)) * 0.9);
    } else {                                                             // helmet shell
      vec3 c = vec3(0.0, 2.6, 0.1);
      vec3 d = normalize(vBindP - c);
      bool inner = dot(vBindN, vBindP - c) < 0.0;
      // orange rim along the lower edge, ear cups, and a plate on top running forward from the antenna
      // lower-edge height around the helmet: 3.0 at the forehead, 2.07 at the sides, 1.8 at the back
      float th = atan(vBindP.x, vBindP.z - 0.1);
      float edgeY = 2.235 + 0.6 * cos(th) + 0.165 * cos(2.0 * th);
      float rim = 1.0 - smoothstep(0.24, 0.27, vBindP.y - edgeY);
      float cup = smoothstep(1.7, 1.76, abs(vBindP.x));
      float plate = smoothstep(0.52, 0.47, abs(vBindP.x)) * smoothstep(3.78, 3.84, vBindP.y) * smoothstep(-0.3, -0.22, vBindP.z);
      col = mix(col, ${vec(PALETTE.trim)}, max(max(rim, cup), plate));
      // light-blue painted shine streaks, upper right as seen from the front
      float lon = atan(d.x, d.z), lat = asin(clamp(d.y, -1.0, 1.0));
      vec2 q = vec2(lon - 0.95, lat - 0.62);
      vec2 r1 = mat2(0.8, -0.6, 0.6, 0.8) * q;
      float s1 = 1.0 - smoothstep(0.9, 1.0, length(r1 / vec2(0.3, 0.075)));
      float s2 = 1.0 - smoothstep(0.85, 1.0, length((mat2(0.8, -0.6, 0.6, 0.8) * (q - vec2(0.2, -0.24))) / vec2(0.1, 0.05)));
      col = mix(col, ${vec(PALETTE.decal)}, max(s1, s2) * (1.0 - max(rim, cup)));
      if (inner) col = ${vec(PALETTE.helmetIn)};
    }
    diffuseColor.rgb = col;`;
}

export function paintAlien(root, { helmet = '#2b4bc8', bulb = '#ffb000' } = {}) {
  const u = { helmet: { value: new THREE.Color(helmet) }, bulb: { value: new THREE.Color(bulb) }, bulbOn: { value: 1 } };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    const skin = m.name === 'Alien_Skin';
    m.color.set('#ffffff');
    m.map = null;
    m.metalnessMap = m.roughnessMap = null;
    m.metalness = 0;
    m.roughness = skin ? 0.55 : 0.3;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uHelmet: u.helmet, uBulb: u.bulb, uBulbOn: u.bulbOn });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float _part;
          varying vec3 vBindP; varying vec3 vBindN; varying float vPart; varying float vRimY;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vBindP = position; vBindN = normal; vPart = _part; vRimY = 0.0;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + COMMON)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + (skin ? skinPaint() : helmetPaint()))
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = aPaint > 1.5 ? 0.06 : aPaint > 0.5 ? 0.26 : roughnessFactor;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          ${skin ? '' : 'if (vPart > 13.5 && vPart < 14.5) totalEmissiveRadiance += uBulb * 0.3 * uBulbOn;'}`);
    };
    m.customProgramCacheKey = () => 'alienE1v2-' + (skin ? 's' : 'h');
    m.needsUpdate = true;
  });
  return u;
}
