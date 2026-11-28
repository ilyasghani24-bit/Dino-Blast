import * as THREE from 'three';
import { SETTINGS } from '../settings.js';
import { LOW } from '../quality.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Grading pass runs in linear HDR: saturation, chromatic aberration, radial
// "impact" blur, tone mapping, flash, and vignette.
// Tone mapping happens here instead of in OutputPass so it can skip the painted
// backdrop: the painting writes alpha 0, everything 3D writes alpha 1. The 3D
// scene gets ACES filmic (its lights are HDR); the painting keeps its own colours.
//
// Alpha also carries distance for the depth-of-field blur:
//   alpha < 0.5   painted backdrop, distance = alpha / 0.49
//   alpha >= 0.5  3D / lit sprites, distance = (1 - alpha) / 0.49 (the arena itself is 0: sharp)
// Pixels farther than the focus point are blurred with a disc of taps that only
// gathers from other blurred pixels, so sharp platforms never bleed into the haze.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAberration: { value: 0.0 },
    uRadial: { value: 0.0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uFlash: { value: 0.0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uSaturation: { value: 1.18 },
    uVignette: { value: 0.35 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uDesat: { value: 0.0 },
    uBgSoft: { value: 1.0 },  // softens only the painted backdrop (less colour and contrast, a light haze) so the level stands in front of it
    uDebugMask: { value: 0.0 },
    uDofRadius: { value: 0.0 },
    uDofFocus: { value: 0.2 },
    uGrade: { value: 1.0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, // one rendered pixel, for the sharpening
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    vec3 RRTAndODTFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 acesFilmic(vec3 color) {
      const mat3 inMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      color *= 1.0 / 0.6;
      color = outMat * RRTAndODTFit(inMat * color);
      return clamp(color, 0.0, 1.0);
    }
    uniform float uAberration, uRadial, uFlash, uSaturation, uVignette, uDesat, uBgSoft, uDebugMask, uDofRadius, uDofFocus;
    uniform vec2 uResolution;
    uniform vec2 uTexel;
    uniform float uGrade;
    vec3 rgb2hsv(vec3 c) {
      vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
      vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
      vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
      float d = q.x - min(q.w, q.y);
      return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
    }
    vec3 hsv2rgb(vec3 c) {
      vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
      return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
    }
    // the game's palette, taken from the backdrop painting: hues every colour is gently pulled toward
    const int NPAL = 6;
    float palHue(int i) {
      if (i == 0) return 205.0 / 360.0; // sky azure
      if (i == 1) return 184.0 / 360.0; // lagoon turquoise
      if (i == 2) return 96.0 / 360.0;  // jungle green
      if (i == 3) return 36.0 / 360.0;  // warm sandstone
      if (i == 4) return 16.0 / 360.0;  // lava orange
      return 278.0 / 360.0;             // alien purple
    }
    vec3 paletteGrade(vec3 c, float amt) {
      c = max(c, 0.0);
      vec3 hsv = rgb2hsv(c);
      // 1. hue harmony: nudge each hue toward the nearest palette hue (more for saturated colours)
      float best = 1.0, target = hsv.x;
      for (int i = 0; i < NPAL; i++) {
        float d = palHue(i) - hsv.x;
        d -= floor(d + 0.5);
        if (abs(d) < abs(best)) { best = d; }
      }
      hsv.x = fract(hsv.x + best * 0.35 * amt * smoothstep(0.08, 0.4, hsv.y));
      // 2. saturation harmony: tame only the colours that are far more vivid than the painting,
      //    and give dull ones a little lift, so nothing looks washed out
      float sy = hsv.y > 0.78 ? 0.78 + (hsv.y - 0.78) * 0.55 : hsv.y + (0.78 - hsv.y) * 0.08 * smoothstep(0.05, 0.3, hsv.y);
      hsv.y = mix(hsv.y, sy, amt);
      c = hsv2rgb(hsv);
      // 3. shared lighting mood: cool teal-violet shadows, warm sunny highlights
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.93, 0.97, 1.06), hiTint = vec3(1.04, 1.0, 0.94);
      c *= mix(vec3(1.0), mix(shadowTint, hiTint, smoothstep(0.08, 0.75, l)), amt);
      // 4. one tone curve for everything: a gentle S-curve (deeper shadows, richer mids)
      vec3 sc = c * c * (3.0 - 2.0 * c);
      c = mix(c, sc, 0.22 * amt * step(c, vec3(1.0)));
      return c;
    }
    float distOf(float a) { return a < 0.5 ? a / 0.49 : (1.0 - a) / 0.49; }
    float blurOf(float a) { return clamp((distOf(a) - uDofFocus) / max(0.05, 1.0 - uDofFocus), 0.0, 1.0); }
    uniform vec2 uCenter;
    uniform vec3 uFlashColor, uTint;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - uCenter;
      vec3 col;
      if (uRadial > 0.001) {
        col = vec3(0.0);
        for (int i = 0; i < 10; i++) {
          float k = float(i) / 9.0;
          col += texture2D(tDiffuse, uCenter + dir * (1.0 - uRadial * k)).rgb;
        }
        col /= 10.0;
      } else {
        vec4 c0 = texture2D(tDiffuse, vUv);
        col = c0.rgb;
        float b0 = blurOf(c0.a);
        if (b0 > 0.01 && uDofRadius > 0.0) {
          // depth of field: golden-angle disc, radius grows with distance
          vec2 rad = b0 * uDofRadius / uResolution;
          vec3 acc = col; float wsum = 1.0;
          for (int i = 0; i < DOF_TAPS; i++) {
            float fi = float(i) + 0.5;
            float th = fi * 2.39996;
            vec2 off = vec2(cos(th), sin(th)) * sqrt(fi / float(DOF_TAPS)) * rad;
            vec4 s = texture2D(tDiffuse, vUv + off);
            float w = smoothstep(0.0, 0.3, blurOf(s.a)); // ignore sharp (foreground) neighbours
            acc += s.rgb * w; wsum += w;
          }
          col = acc / wsum;
        } else {
          // light sharpening on the in-focus scene (not the painting): crisper rock, leaves and edges
          vec2 px = uTexel;
          vec3 nb = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb
                  + texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
          float sm = smoothstep(0.45, 0.55, c0.a);
          col = max(col + (col - nb * 0.25) * 0.4 * sm, vec3(0.0));
        }
      }
      if (uAberration > 0.0001) {
        vec2 off = dir * uAberration;
        col.r = mix(col.r, texture2D(tDiffuse, vUv + off).r, 0.85);
        col.b = mix(col.b, texture2D(tDiffuse, vUv - off).b, 0.85);
      }
      float m = smoothstep(0.45, 0.55, texture2D(tDiffuse, vUv).a); // 1 = 3D scene, 0 = painted backdrop
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, mix(1.0, uSaturation, m) * (1.0 - uDesat));
      // the painting sits back: a little less colour and contrast, lifted toward a pale sky haze
      float bg = (1.0 - m) * uBgSoft;
      col = mix(col, mix(vec3(l), col, 0.7) * 0.84 + vec3(0.62, 0.72, 0.82) * 0.13 * (0.4 + l), bg);
      col = mix(clamp(col, 0.0, 1.0), acesFilmic(col), m);
      col *= uTint;
      if (uGrade > 0.001) col = paletteGrade(col, uGrade);
      float v = 1.0 - smoothstep(0.25, 0.95, length(dir * vec2(1.0, 0.8)));
      col *= mix(1.0 - uVignette * mix(0.5, 1.0, m), 1.0, v); // lighter on the painting
      col = mix(col, uFlashColor * 2.0, uFlash);
      if (uDebugMask > 0.5) col = vec3(m); // debug view of the painted/3D mask
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
};

export class Post {
  constructor(renderer, scene, camera, { samples = 4 } = {}) {
    this.renderer = renderer;
    this.scene = scene; this.camera = camera;
    this.bloomScale = 1; this.direct = false;
    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.5, 1.15);
    // add the glow on top without touching alpha (alpha marks painted vs 3D pixels for the grade pass)
    const bm = this.bloom.blendMaterial;
    bm.blending = THREE.CustomBlending;
    bm.blendSrc = THREE.SrcAlphaFactor; bm.blendDst = THREE.OneFactor;
    bm.blendSrcAlpha = THREE.ZeroFactor; bm.blendDstAlpha = THREE.OneFactor;
    const bloomSetSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => bloomSetSize(Math.max(2, Math.round(w * this.bloomScale)), Math.max(2, Math.round(h * this.bloomScale)));
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.grade.material.defines = { DOF_TAPS: LOW ? 10 : 18 };
    this.composer.addPass(this.grade);
    this.u = this.grade.uniforms;
    this.u.uResolution.value.set(size.x, size.y);
    this.u.uTexel.value.set(1 / (size.x * renderer.getPixelRatio()), 1 / (size.y * renderer.getPixelRatio()));
    this.flash = 0;
    this.aberr = 0;
    this.radial = 0;
    this.baseBloom = 0.45;
    this.bloomKick = 0;
  }

  setSize(w, h) {
    this.composer.setSize(w, h);
    this.u.uResolution.value.set(w, h); // CSS pixels: blur radius is in screen points, the same on any display
    const pr = this.renderer.getPixelRatio();
    this.u.uTexel.value.set(1 / Math.max(1, Math.round(w * pr)), 1 / Math.max(1, Math.round(h * pr)));
  }

  kick({ flash = 0, aberration = 0, radial = 0, bloom = 0, color = null, center = null } = {}) {
    this.flash = Math.max(this.flash, flash);
    this.aberr = Math.max(this.aberr, aberration);
    this.radial = Math.max(this.radial, radial);
    this.bloomKick = Math.max(this.bloomKick, bloom);
    if (color) this.u.uFlashColor.value.set(color);
    if (center) this.u.uCenter.value.copy(center);
  }

  update(dt) {
    dt = Math.max(0, dt);
    const clamp = (v, hi) => Math.min(hi, Math.max(0, v));
    this.flash = clamp(this.flash - dt * 4, 1);
    this.aberr = clamp(this.aberr - dt * 0.06, 0.05); // colour fringing fades in well under a second
    this.radial = clamp(this.radial - dt * 0.9, 0.5);
    this.bloomKick = clamp(this.bloomKick - dt * 2, 1.6);
    this.u.uFlash.value = this.flash * this.flash;
    this.u.uAberration.value = this.aberr; // only during hits/combos: no constant colour fringing
    this.u.uRadial.value = this.radial;
    this.bloom.strength = this.baseBloom + this.bloomKick;
    // no background blur: the whole scene stays sharp (ignores any old saved blur setting)
    this.u.uDofRadius.value = 0;
    const g = SETTINGS.grade;
    this.u.uGrade.value = g && g.on ? g.strength : 0;
    if (this.radial < 0.01) this.u.uCenter.value.lerp(new THREE.Vector2(0.5, 0.5), Math.min(1, dt * 3));
  }

  /**
   * Graphics profile (see perf.js): msaa samples, bloom resolution scale (0 = off) and
   * 'direct' mode, which skips the post passes and draws straight to the screen
   * (tone mapping per material; hit flashes go through the #flash overlay instead).
   */
  configure({ msaa = 4, bloom = 1, post = 'full' } = {}) {
    this.direct = post === 'direct';
    this.bloomScale = bloom;
    this.bloom.enabled = bloom > 0;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== msaa) { rt.samples = msaa; rt.dispose(); }
    }
    const size = this.renderer.getSize(new THREE.Vector2());
    this.setSize(size.x, size.y);
    if (!this.direct && this.flashEl) this.flashEl.style.opacity = 0;
    if (this.onDirect) this.onDirect(this.direct);
  }

  render(dt) {
    const r = this.renderer;
    if (this.direct) {
      // no post passes: the renderer tone maps each material; flashes on the DOM overlay
      this.flashEl ||= document.getElementById('flash');
      if (this.flashEl) {
        const f = Math.min(1, this.flash * this.flash);
        this.flashEl.style.opacity = f > 0.002 ? (f * 0.85).toFixed(3) : 0;
        if (f > 0.002) this.flashEl.style.background = '#' + this.u.uFlashColor.value.getHexString();
      }
      r.setRenderTarget(null);
      r.render(this.scene, this.camera);
      return;
    }
    // tone mapping is done in the grade pass (see above), so the final output pass must not repeat it
    const tm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    this.composer.render(dt);
    r.toneMapping = tm;
  }
}
