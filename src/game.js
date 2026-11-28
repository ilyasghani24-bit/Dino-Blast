import * as THREE from 'three';
import { purpleDino } from './entities/dinoskin.js';
import { loadHDRI } from './world/sky.js';
import { loadPBRTextures, patchLibraryPBR } from './world/pbr.js';
import { refineRocks } from './world/refine.js';
import { updateBridge, resetBridge, BRIDGE } from './world/bridge.js';
import { patchLibraryEgg } from './entities/eggshell.js';
import * as A from './assets.js';
import MODELS_B64 from './blobs/models.js';
import DINO_B64 from './blobs/dino.js';
import ALIEN_B64 from './blobs/alien.js';
import E4_B64 from './blobs/e4.js';
import E3_B64 from './blobs/e3.js';
import MONSTER_B64 from './blobs/monster.js';
import { b64ToBuffer } from './blobs/decode.js';
import { Input } from './engine/input.js';
import { TouchControls, isTouchDevice } from './engine/touch.js';
import { LOW } from './quality.js';
import { PROFILES, ORDER, detectProfile, PERF, gpuName, forDevice } from './engine/perf.js';
import { loadLOD, lightenModel } from './engine/lod.js';
import { SETTINGS, saveSettings } from './settings.js';
import { LevelEditor } from './editor.js';
import { PAINT_DIRECT } from './world/backdrop3d.js';
import { Sound } from './engine/audio.js';
import { FX } from './engine/fx.js';
import { Post } from './engine/post.js';
import { HUD } from './hud.js';
import { Background } from './world/background.js';
import { Level, STAGES, WORLD_NAMES, ARENA, decorSet } from './world/level.js';
import { eggPar, eggRating, bestFor, saveResult } from './goldeggs.js';
import { track, wasCleared, markCleared, flushStats } from './analytics.js';
import { CHAR_LIGHT, CHAR_LIGHT_BY_THEME } from './entities/rim.js';
import { Player } from './entities/player.js';
import { Enemy } from './entities/enemy.js';
import { Item } from './entities/item.js';
import { Plasma, Shot } from './entities/shot.js';
import { Boss, Hunter } from './entities/boss.js';
import { Boss1, Fireball, growHorns } from './entities/boss1.js';
import { damp, rand, clamp } from './entities/physics.js';
import { installHeightFog } from './world/detail.js';
import { Grass } from './world/grass.js';
import { FRAME, LIFT, fixedView, setFrameHalf } from './world/frame.js';
import { SettingsUI } from './settingsui.js';
import { LoadingScreen, initMenus, stoneText } from './ui.js';
import { Tutorial, tutorialDone, markTutorialDone } from './tutorial.js';

// the first proper level (after the tutorial): where ARCADE starts once the tutorial is done, and the title backdrop
const firstRealStage = () => Math.max(0, STAGES.findIndex((s) => !s.tutorial));

// true: fixed full-stage camera matching the concept art. false: the old zoom-to-action camera.
const FIXED_CAMERA = true;
// How much of the whole-stage view the fixed camera shows: 1 = the entire stage, smaller = closer
// (bigger characters). Below 1 the camera follows the player, kept inside the stage's edges.
const CAM_ZOOM = 1;

const $ = (id) => document.getElementById(id);
// seconds before SE1 (the Hunter Saucer) shows up: 30 s plus 2.5 s per alien in the stage (7 aliens: 47.5 s,
// 15 aliens: 67.5 s); the stage-clear time bonus counts down from the same time
const HURRY_BASE = 30, HURRY_PER_ALIEN = 2.5;
const EXTRA_LIFE_SCORE = 100000, EXTRA_LIFE_COINS = 200; // a 1UP every 100,000 points and every 200 coins
// hearts: start with 3 (3 slots, full); heart pickups refill a lost one
const START_HEARTS = 3, MAX_HEARTS = 3, START_LIVES = 2, MAX_SPARE_LIVES = 2; // 3 lives at most: the one being played + 2 spares

export class Game {
  async init() {
    const canvas = $('game');
    // phones (LOW tier): fewer pixels, lighter scenery, cheaper shaders and shadows
    this.mobile = LOW;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    this._watchContext(canvas);
    // resolution scale: starts at the cap and adapts to the measured frame rate
    this.maxPR = Math.min(window.devicePixelRatio, 2);
    this.minPR = Math.min(this.maxPR, LOW ? 1 : 1.25);
    this.pr = this.maxPR;
    this.perf = { sum: 0, n: 0, good: 0, bad: 0, up: 0, slow: 0 };
    r.setPixelRatio(this.pr);
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    r.shadowMap.type = LOW ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    r.localClippingEnabled = true;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;

    installHeightFog();
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 2500);
    this.camera.position.set(0, 7, 24);
    initMenus();
    const load = this.loading = new LoadingScreen();
    const setLoading = (t) => { const el = document.querySelector('.loading-text'); if (el) el.textContent = t; };
    setLoading('Loading sky & materials…');
    // real file progress drives the first 70% of the bar
    let seen = 0;
    THREE.DefaultLoadingManager.onProgress = (url, loaded, total) => { seen = Math.max(seen, loaded / Math.max(total, 1)); load.set(0.04 + 0.66 * seen, 0.04 + 0.66 * Math.min(1, seen + 0.15)); };
    load.set(0.04, 0.4);
    // PBR: photographic HDRI sky (IBL + skybox) and baked triplanar texture sets
    // each load is tagged so a stuck one can be named on the loading screen
    const pending = new Set();
    const tag = (name, p) => { pending.add(name); return p.then((v) => { pending.delete(name); return v; }, (e) => { pending.delete(name); throw new Error(name + ': ' + (e && e.message || e)); }); };
    const stuck = setInterval(() => { if (pending.size) setLoading('Still loading: ' + [...pending].join(', ')); }, 8000);
    const [lib, hdri] = await Promise.all([
      tag('models', A.loadAssets(b64ToBuffer(MODELS_B64))),
      tag('sky', loadHDRI(r)),
      tag('textures', loadPBRTextures(r)),
      tag('dino', A.loadCharacter('DinoHD', b64ToBuffer(DINO_B64))),
      tag('e1', A.loadCharacter('AlienE1', b64ToBuffer(ALIEN_B64), { rootBone: null })),
      tag('e4', A.loadCharacter('AlienE4', b64ToBuffer(E4_B64), { rootBone: null })),
      tag('e3', A.loadCharacter('AlienE3', b64ToBuffer(E3_B64), { rootBone: null })),
      tag('boss', A.loadCharacter('Monster', b64ToBuffer(MONSTER_B64), { rootBone: null })),
      // optional: the robot e2 and the hunter's alien saucer (old models are used if these fail)
      tag('e2', import('./blobs/robot_e2.js').then((m) => A.loadCharacter('RobotE2', b64ToBuffer(m.default), { rootBone: null }))).catch((e) => console.warn(e)),
      tag('hunter', import('./blobs/hunter_ufo.js').then((m) => A.loadCharacter('HunterUFO', b64ToBuffer(m.default), { rootBone: null }))).catch((e) => console.warn(e)),
    ]).finally(() => clearInterval(stuck));
    patchLibraryPBR(lib);
    // 5.5, phones: lighter GORGO, e1 and e3 meshes (see engine/lod.js)
    // GORGO's bigger horns are grown on the full body first, so the lighter bodies copy them exactly (growing them
    // on a lighter body found the horn tips differently: the boss's horns came out too big, the minis' not at all)
    if (LOW) { await loadLOD(); if (lib.Monster) growHorns(lib.Monster); for (const n of ['Monster', 'AlienE1', 'AlienE3']) if (lib[n]) lightenModel(lib[n]); }
    // rock detail: PCs get the full chiselled stone (2 subdivisions); phones one, a quarter of the triangles,
    // which is a few pixels' difference on a phone screen and a real saving in heat
    refineRocks(lib, { levels: LOW || isTouchDevice() ? 1 : 2 });
    patchLibraryEgg(lib);
    THREE.DefaultLoadingManager.onProgress = () => {};
    load.set(0.72, 0.8);
    setLoading('Building the jungle…');

    this.fx = new FX(this.scene, $('popups'));
    this.fx.camera = this.camera;
    try { await this.fx.u.load(); } catch (err) { console.warn('effects pack failed to load, using the built-in effects', err); }
    this.bg = new Background(this.scene, this.fx);
    this.bg.setHDRI(hdri);
    if (this.mobile) this.bg.sun.shadow.mapSize.set(1024, 1024);
    this.bg.onErupt = () => { if (this.state === 'play') { this.sfx.play('erupt'); this.fx.shake(0.1); } };
    this.post = new Post(r, this.scene, this.camera, { samples: LOW ? 2 : 4 });
    // painted backdrop keeps its own colours when the post passes are skipped (no tone mapping on it)
    this.post.onDirect = (direct) => {
      PAINT_DIRECT.value = direct ? 1 : 0;
      const bd = this.bg && this.bg.backdrop;
      if (bd) bd.group.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) if (m.userData.painted) { m.toneMapped = !direct; m.needsUpdate = true; } });
    };
    this.autoProfile = this.autoStart = detectProfile(r); // where Auto starts: it may drop below it and climb back, never above
    // the browser drawing without the graphics card (Chrome falls back to this after its GPU process crashes a few
    // times, e.g. after running very hot, or when hardware acceleration is off): everything crawls, so say so
    this.gpu = gpuName(r);
    this.softGPU = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(this.gpu);
    if (this.softGPU) {
      const w = document.createElement('div');
      w.className = 'gpu-warn';
      w.innerHTML = '<b>Your browser isn\'t using your graphics card right now</b>, so the game will be very slow.<br>'
        + 'Fully close and reopen the browser. If it stays slow, turn on <i>Use graphics acceleration when available</i> in the browser\'s settings. <small>(tap to close)</small>';
      w.addEventListener('pointerdown', () => w.remove());
      $('app').appendChild(w); // stays until tapped (loading alone can take longer than any timer here)
    }
    this.applyProfile(SETTINGS.graphics.mode === 'auto' ? this.autoProfile : SETTINGS.graphics.mode);
    this.input = new Input();
    this.touch = new TouchControls($('touch'));
    this.input.touch = this.touch;
    // menu sounds: a soft tick when the mouse moves onto a button or the keyboard moves between them
    // (taps already play the select sound)
    {
      let hover = null, keys = false;
      window.addEventListener('keydown', () => { keys = true; }, true);
      window.addEventListener('pointerdown', () => { keys = false; }, true);
      document.addEventListener('pointerover', (e) => {
        if (e.pointerType !== 'mouse') return;
        const b = e.target.closest && e.target.closest('button, .chip');
        if (b !== hover) { hover = b; if (b && !b.disabled) this.sfx.play('menutick'); }
      });
      document.addEventListener('focusin', (e) => { if (keys && e.target.matches && e.target.matches('button, .chip')) this.sfx.play('menutick'); });
    }
    this.touch.onSwipe = (dir) => { if (this.state === 'play' && this.player && !(this.tut && this.tut.open)) this.player.swipeKick(dir); };
    this.tut = new Tutorial(this);
    this.fx.onShake = (t) => { if (t >= 0.3) this.touch.buzz(Math.round(18 + t * 40)); };
    this.sfx = new Sound();
    this.hud = new HUD();
    this.hud.setIcons({
      portrait: 'assets/ui/portrait.webp', // painted portrait of the purple dino
      coin: A.renderIcon('Coin', { yaw: 0.25 }),
      heart: A.renderIcon('Heart', { yaw: 0, pitch: 0.2 }),
    });

    this.enemies = []; this.shots = []; this.items = []; this.hazards = [];
    this.boss = null; this.hunter = null;
    this.player = new Player(this);
    this.level = null; this.levelMesh = null;

    this.stop = 0; this.slowT = 0; this.slowScale = 1;
    this.camCenter = new THREE.Vector2(0, 6.5);
    this.camDist = 24;
    this.punch = 0;
    this.focus = null;
    this.difficulty = 1;
    this.time = 0;
    try { this.best = Number(localStorage.getItem('degb-best') || 0); } catch { this.best = 0; }

    this._resize();
    // iPhone Safari fires resize many times while its toolbar slides in and out: wait until it settles,
    // and skip it when the size didn't actually change (each resize rebuilds the render buffers)
    let rzT = 0;
    window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(() => this._resize(), 160); });
    this._bindUI();
    // beta stats: the tab or app closed in the middle of a level (where people give up)
    addEventListener('pagehide', () => {
      if (this.stageIndex >= 0 && ['intro', 'play', 'paused'].includes(this.state)) {
        track('quit', { stage: this.stage.name, t: +(this.stageTime || 0).toFixed(1), loop: this.loop || 1, state: this.state });
        flushStats();
      }
    });
    this.loadStage(firstRealStage(), true);
    this.state = 'title';
    this.player.state = 'frozen';
    load.set(0.84, 0.97);
    setLoading('Warming up…');
    await this._warmup();
    load.finish();
    this.last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  /**
   * Compile every material variant up front (egg clipping, shadow depth
   * variants, particles, boss lights...). On D3D/ANGLE a first-use compile can
   * stall a frame for most of a second, which would wreck the game feel.
   */
  async _warmup() {
    const cam = this.camera;
    cam.position.set(0, 3, 9);
    cam.lookAt(0, 2, 0);
    const temp = [];
    const e1 = new Enemy(this, 'basic', -2, 1);
    e1.state = 'stuck'; e1.cov = 2; e1.covVis = 2; e1.model.visible = true;
    const e2 = new Enemy(this, 'shooter', 1.5, 1);
    e2.state = 'egg'; e2.cov = 4; e2.covVis = 4;
    for (const e of [e1, e2]) { e._visual(0.016); e.eggSpin.visible = true; }
    temp.push(e1, e2);
    const items = ['coin', 'heart', 'speed', 'power', 'rapid', 'slow'].map((k, i) => new Item(this, k, -3 + i * 1.3, 3.5, 0, 0));
    const boss = new Boss(this);
    boss.y = 4; boss.root.position.set(0, 5, -4); boss.beam.visible = true; boss.beam.material.opacity = 0.5;
    const hunter = new Hunter(this);
    hunter.root.position.set(4, 5, -2); hunter.beam.visible = true;
    const boss1 = new Boss1(this);
    boss1.glow.material.opacity = 0.5; boss1.tell.material.opacity = 0.3;
    const fireball = new Fireball(this, -3, 2, 0, true);
    const plasma = new Plasma(this, 0, 2, 0, 0);
    const shot = new Shot(this, -1, 2, 1, 1, 1);
    const shotMega = new Shot(this, 1, 2.5, -1, 2, 1);
    // decorations that are hidden in daytime themes still need their programs
    const hidden = [...this.bg.moons, ...this.bg.clouds].filter((o) => !o.visible);
    hidden.forEach((o) => { o.visible = true; });
    this.fx.burst(0, 2, { count: 5 });
    this.fx.burst(0, 2, { count: 5, additive: false, shape: 4 });
    this.fx.shell(0, 2, 5);
    this.fx.ring(0, 2);
    this.fx.hc('Hit_01', 0, 2); this.fx.hc('Dust_Jump_01', 0, 2);
    this.fx.update(0.016);
    if (this.renderer.compileAsync) await this.renderer.compileAsync(this.scene, cam);
    for (let i = 0; i < 2; i++) this.post.render(0.016);
    // second pass from a wide camera so off-screen foreground/background variants compile too
    cam.position.set(0, 8, 42);
    cam.lookAt(0, 8, 0);
    if (this.renderer.compileAsync) await this.renderer.compileAsync(this.scene, cam);
    this.post.render(0.016);
    hidden.forEach((o) => { o.visible = false; });
    shot.pop(false); shotMega.pop(false);
    // detach without disposing: disposing the last material that uses a program
    // deletes the program, and the next real enemy would recompile it mid-game
    for (const e of temp) { e.dead = true; this.scene.remove(e.root); }
    this._warmKeep = temp;
    for (const it of items) it.remove();
    boss.remove(); hunter.remove(); plasma.destroy(false); boss1.remove(); this.scene.remove(fireball.mesh); this.hud.boss(null);
    this.fx.clear();
    this.post.render(0.016);
  }

  /** Deterministic stepping for automated testing (rAF is throttled when hidden). */
  debugStep(frames = 1, dt = 1 / 60, keys = null) {
    const t0 = this.last;
    for (let i = 0; i < frames; i++) {
      if (keys) { this.input.keys = new Set(typeof keys === 'function' ? keys(i) : keys); }
      this.last = t0;
      this._loop(t0 + dt * 1000, true);
    }
    this.last = performance.now();
  }

  _bindUI() {
    // Set the sound up straight away, so the menu song is downloaded, decoded and queued before
    // anyone touches the screen. Where the browser allows sound without a tap it plays at once;
    // otherwise it starts on the very first tap, click or key press anywhere (not just on a button).
    this.sfx.init();
    const unlock = () => this.sfx.init();
    for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'keydown', 'click']) window.addEventListener(ev, unlock, { capture: true, passive: true });
    $('start-btn').addEventListener('click', () => this.startGame());
    // level picker on the title screen
    STAGES.forEach((st, i) => {
      const bt = document.createElement('button');
      bt.className = 'chip'; bt.title = st.name;
      bt.textContent = st.tutorial ? 'TUTORIAL' : st.boss ? 'BOSS' : String(STAGES.slice(0, i + 1).filter((q) => !q.tutorial).length);
      bt.addEventListener('click', () => this.startGame(i));
      bt.dataset.stage = st.name;
      $('stage-select').appendChild(bt);
    });
    this._chipEggs();
    const edBtn = document.createElement('button');
    edBtn.className = 'chip'; edBtn.textContent = '✎ EDITOR'; edBtn.title = 'Level editor';
    edBtn.addEventListener('click', () => { this.editor ||= new LevelEditor(this); this.editor.open(); });
    $('stage-select').appendChild(edBtn);
    // while testing an editor level: buttons back to the editor on the pause and game-over screens
    for (const id of ['pause', 'gameover']) {
      const b = document.createElement('button');
      b.className = 'small-btn stone-btn teal ed-back hidden'; b.textContent = 'EDITOR';
      b.addEventListener('click', () => this.backToEditor());
      $(id).appendChild(b);
    }
    $('restart-btn').addEventListener('click', () => this.startGame(this.customStage ? -1 : null)); // replays a test level
    $('resume-btn').addEventListener('click', () => this.togglePause(false));
    this.settings = new SettingsUI();
    this.settings.onGraphics = (mode) => this.setGraphics(mode);
    this.settings.onFps30 = (on) => this.setFps30(on);
    this.settings.fps30On = () => this.fps30On();
    this.settings.currentProfile = () => PROFILES[this.profile].label;
    $('settings-btn').addEventListener('click', () => this.settings.open('pause'));
    $('title-settings-btn').addEventListener('click', () => this.settings.open('title'));
    $('pause-btn').addEventListener('click', () => this.togglePause(true));
    $('mute-btn').addEventListener('click', () => this.setMuted(!this.sfx.muted));
    $('fps-btn').addEventListener('click', () => this.setFps(!this.fpsOn));
    let fpsPref = null;
    try { fpsPref = localStorage.getItem('degb-fps'); } catch { /* storage blocked */ }
    this.setFps(new URLSearchParams(location.search).has('fps') || fpsPref === '1');
    // phones: pause when the app goes to the background (portrait is checked per frame)
    this.portrait = matchMedia('(orientation: portrait)');
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.togglePause(true); });
  }

  /** Performance overlay: FPS, frame time, worst frame, resolution, draw calls. */
  setFps(on) {
    this.fpsOn = on;
    $('fps').classList.toggle('hidden', !on);
    $('fps-btn').textContent = on ? 'FPS: ON' : 'FPS: OFF';
    try { localStorage.setItem('degb-fps', on ? '1' : '0'); } catch { /* storage blocked */ }
    // count every pass of the frame (scene, shadows, bloom...), not just the last one
    this.renderer.info.autoReset = !on;
    this.renderer.info.reset();
    this.fpsStat = { t: 0, n: 0, worst: 0 };
  }

  _fpsTick(ms) {
    const S = this.fpsStat;
    if (!(ms > 0) || ms > 1000) return;
    S.t += ms; S.n++; S.worst = Math.max(S.worst, ms);
    if (ms > 1000 / (this.fpsCap || 60) * (this.rafK || 1) * 1.8) S.hitch = (S.hitch || 0) + 1; // a frame nearly twice as long as it should be
    if (S.t < 500) return;
    const fps = (S.n * 1000) / S.t, avg = S.t / S.n;
    const info = this.renderer.info.render;
    const calls = Math.round(info.calls / S.n), tris = info.triangles / S.n;
    const db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const cls = fps >= 50 ? '' : fps >= 30 ? 'mid' : 'bad';
    $('fps').innerHTML = `<b class="${cls}">${fps.toFixed(0)} FPS</b>  ${avg.toFixed(1)} ms  worst ${S.worst.toFixed(0)} ms
`
      + `${LOW ? 'LOW' : 'HIGH'}  res ${this.pr.toFixed(2)}x ${db.x}×${db.y}  ${calls} calls  ${(tris / 1000).toFixed(0)}k tris\n`
      // frame pacing and quality, for lag reports: screen refresh, draw every Nth refresh, cap, profile, and long frames
      + `${this.softGPU ? 'NO GPU: ' : ''}${(this.gpu || '?').replace(/^ANGLE \(|\)$/g, '').slice(0, 64)}\n`
      + `screen ${this.refresh ? this.refresh.toFixed(0) + ' Hz' : '?'}  every ${this.fpsCap ? this.rafK || 1 : 1}  cap ${this.fpsCap || 'off'}  ${(this.profileP && this.profileP.label) || this.profile}${this.autoGfx ? ' (auto)' : ''}  hitches ${S.hitch || 0}`;
    this.renderer.info.reset();
    this.fpsStat = { t: 0, n: 0, worst: 0 };
  }

  setMuted(m) {
    this.sfx.setMuted(m);
    $('mute-btn').textContent = m ? 'SOUND: OFF' : 'SOUND: ON';
  }

  /** The pixel ratio at which this window hits the profile's pixel budget (big monitors, very sharp phones). */
  _budgetPR(P = this.profileP) {
    if (!P || !P.pixels) return 9;
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    // 5.5: phones and tablets never go below one pixel per screen point (blurry); effects are turned off first
    return Math.max(this.mobile ? 1 : 0.5, Math.sqrt(P.pixels / (w * h)));
  }

  _resize() {
    // a hidden or minimised window can report 0x0; never let that reach the camera
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    // a bigger window (or going fullscreen) must not go over the pixel budget
    if (this.profileP) {
      const cap = Math.min(window.devicePixelRatio || 1, this.profileP.maxPR, this._budgetPR());
      this.maxPR = cap; this.minPR = Math.min(this.minPR ?? cap, cap);
      if (this.pr > cap) { this.pr = cap; this.renderer.setPixelRatio(cap); if (this.post) this.post.composer.setPixelRatio(cap); }
    }
    const key = w + 'x' + h + '@' + this.renderer.getPixelRatio();
    if (key === this._sizeKey) return;
    this._sizeKey = key;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.post) this.post.setSize(w, h);
    const db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.fx.setViewport(db.y, this.camera.fov);
  }

  // ---------------------------------------------------------------- flow
  /** Play a stage built in the level editor (stage index -1). */
  playCustom(stage) {
    this.customStage = stage;
    for (const b of document.querySelectorAll('.ed-back')) b.classList.remove('hidden');
    this.startGame(-1);
  }

  /** Leave the test level and reopen the editor over the title scene. */
  backToEditor() {
    this.clearEntities();
    for (const id of ['pause', 'gameover']) $(id).classList.add('hidden');
    for (const b of document.querySelectorAll('.ed-back')) b.classList.add('hidden');
    this.customStage = null;
    this.hud.show(false);
    this.loadStage(firstRealStage(), true);
    this.state = 'title';
    this.player.state = 'frozen';
    this.editor.open();
  }

  startGame(startStage = null) {
    this.sfx.init();
    this.sfx.play('select');
    this.touch.goFullscreen();
    $('title').classList.add('hidden');
    $('gameover').classList.add('hidden');
    this.score = 0; this.coins = 0; this.eggsCaught = 0; this.lives = START_LIVES; // 3 lives in all: the HUD counts the spares (2), and 0 means the last life
    this.nextLifeAt = EXTRA_LIFE_SCORE;
    this.difficulty = 1;
    this.loop = 1;
    this.player.hearts = START_HEARTS; this.player.maxHearts = MAX_HEARTS;
    this.player.powers = { speed: 0, power: 0, rapid: 0, slow: 0 };
    this.runVia = startStage != null ? 'select' : 'arcade'; // for the beta stats: level select, or a normal run
    this.hud.resetScore();
    this.hud.lives(this.lives);
    this.hud.hearts(START_HEARTS, MAX_HEARTS);
    this.hud.coins(0);
    this.hud.powerups(this.player.powers);
    this.hud.show(true);
    // ?stage=N starts on stage N (1-based) for testing a level directly
    const st = parseInt(new URLSearchParams(location.search).get('stage'), 10);
    // ARCADE starts with the tutorial until it has been finished once, then at the first real level
    this.loadStage(startStage ?? (st > 0 ? st - 1 : tutorialDone() ? firstRealStage() : 0));
  }

  clearEntities() {
    for (const e of this.enemies) e.remove();
    for (const s of this.shots) s.pop(false);
    for (const i of this.items) i.remove();
    for (const h of this.hazards) h.destroy(false);
    if (this.boss) this.boss.remove();
    if (this.hunter) this.hunter.remove();
    this.enemies = []; this.shots = []; this.items = []; this.hazards = [];
    this.boss = null; this.hunter = null;
  }

  loadStage(i, titleMode = false) {
    // a teleport in progress hands over here (nextStage sets up the beam-in afterwards); any other way
    // into a level (new game, restart, the editor) just drops it
    if (this.tp && !this.tpSwap) { this.tp = null; this.player.root.scale.setScalar(1); this.player.root.rotation.y = 0; this.player.root.visible = true; this._tpOrbAt(0, 0, 0); this._tpTrailEnd(); this._tpVeil(0); }
    this.clearEntities();
    resetBridge();
    this.fx.clear();
    this.stageIndex = i;
    const stage = i === -1 && this.customStage ? this.customStage : STAGES[i % STAGES.length];
    this.stage = stage;
    // beta stats: every real stage start (not the title backdrop or the level editor's test stage)
    if (!titleMode && i >= 0) {
      this.stageDeaths = 0;
      track('stage_start', { stage: stage.name, loop: this.loop || 1, via: this.runVia || 'next', replay: wasCleared(stage.name) });
      this.runVia = 'next';
    }
    if (this.levelMesh) this.scene.remove(this.levelMesh);
    if (this.grass) { this.scene.remove(this.grass.mesh); this.grass.dispose(); }
    this.level = new Level(stage);
    BRIDGE.on = stage.bridge !== false;
    this.levelMesh = this.level.buildMeshes();
    this.scene.add(this.levelMesh);
    this.grass = Grass.fromLevel(this.level, { density: this.mobile ? 18 : 40 });
    this.scene.add(this.grass.mesh);
    this.bg.setTheme(stage.theme);
    this.bg.setSunDir(stage.sun || null);
    this.bg.hideProps = stage.hideProps || []; // per-level: props that would sit cramped under a ledge
    this.bg.propPos = stage.propPos || {}; // per-level: props moved to an open spot
    this.bg.setDecor(decorSet(stage)); // every three levels the dressing changes a little
    CHAR_LIGHT.value = CHAR_LIGHT_BY_THEME[stage.theme % CHAR_LIGHT_BY_THEME.length] || 0; // dark levels: characters stay bright
    this.bg.setArenaHalf(this.level.H); // wider stages push the side walls out
    setFrameHalf(this.level.H);
    this._liteMaterials();
    this.player.spawn(this.level.player.x, this.level.player.y);
    // Slow-Mo belongs to the level it was picked up in: it never carries over to the next one
    // (speed, mega egg and rapid still do)
    if (this.player.powers.slow > 0) { this.player.powers.slow = 0; this.hud.powerups(this.player.powers); }
    this.slowK = 1;
    this.player.state = 'frozen';
    this.stageTime = 0;
    // e2 fire timing is measured in stage time, which restarts at 0 on every level: clear the
    // last level's marks, or e2s hold fire until the clock catches up with the old level's time
    this.lastE2Shot = undefined; this.respawnAt = undefined; this.downT = 0;
    this.hurry = false;
    this.focus = null;
    this.hud.boss(null);
    if (this.tut) this.tut.start({}, []);
    if (titleMode) {
      this.sfx.playMusic('title');
      return;
    }
    this.state = 'intro';
    this.introT = 0;
    this.introStage = 0;
    this.camDist = 34;
    this.camCenter.set(0, 9);
    const n = i + 1 + (this.loop - 1) * STAGES.length;
    // levels with a world show the world's name big and the level's own name (1-1) underneath
    const worldName = stage.world && (WORLD_NAMES[stage.world - 1] || `WORLD ${stage.world}`);
    if (stage.tutorial) this.hud.banner('TUTORIAL', 'LEARN THE MOVES', 1.6);
    else if (stage.peaceful) this.hud.banner('PRACTICE', stage.name, 1.6);
    else if (worldName && !stage.boss) this.hud.banner(worldName.toUpperCase(), stage.name, 1.6);
    else this.hud.banner(i === -1 ? 'TEST LEVEL' : stage.boss ? 'BOSS STAGE' : `STAGE ${n}`, stage.name, 1.6);
    this.sfx.playMusic(stage.boss ? 'boss' : stage.tutorial ? 'title' : 'main'); // the tutorial keeps the menu song going
    // staggered beam-ins that all finish before GO! (2.5 s), however many enemies the stage has
    const nSp = this.level.spawns.length;
    this.level.spawns.forEach((s, k) => {
      this.enemies.push(new Enemy(this, s.type, s.x, s.y, { delay: 0.3 + 1.1 * (nSp > 1 ? k / (nSp - 1) : 0) }));
    });
    this.hurryTime = HURRY_BASE + HURRY_PER_ALIEN * nSp;
    this.lastOneT = 0;
    if (stage.boss) this.boss = stage.boss === 'monster' ? new Boss1(this) : new Boss(this);
    // golden eggs: rated on how few captured eggs the dino hits to clear the stage (see goldeggs.js)
    this.eggsUsed = 0;
    this.eggPar = eggPar(stage, this.enemies.length);
    this.hud.goldEggs(this.eggPar, 0);
    this.hud.hideEggResult();
    this.tut.start(stage, this.enemies);
  }

  /** Pause menu: the player's best golden eggs on every level (3 small eggs each, lit for each one earned),
   *  their fewest egg rolls, and the total out of 24. The level being played is outlined. */
  _pauseEggs() {
    let box = $('pause-eggs');
    if (!box) {
      box = document.createElement('div');
      box.id = 'pause-eggs';
      box.className = 'pause-eggs stone-panel';
      $('resume-btn').after(box);
    }
    const levels = STAGES.filter((st) => !st.tutorial && !st.boss && !st.peaceful);
    let total = 0;
    const cells = levels.map((st) => {
      const b = bestFor(st.name), r = b ? b.r : 0;
      total += r;
      const eggs = [0, 1, 2].map((k) => `<img src="assets/ui/golden_egg.webp" alt="" class="${k < r ? '' : 'off'}">`).join('');
      const here = this.stage && this.stage.name === st.name ? ' here' : '';
      return `<div class="pe-lv${here}"><span class="pe-name">${st.name}</span><span class="pe-eggs">${eggs}</span>`
        + `<span class="pe-rolls">${b ? b.used + (b.used === 1 ? ' roll' : ' rolls') : '–'}</span></div>`;
    });
    box.innerHTML = `<div class="pe-head"><img src="assets/ui/golden_egg.webp" alt=""> GOLDEN EGGS <b>${total}/${levels.length * 3}</b></div>`
      + `<div class="pe-grid">${cells.join('')}</div>`;
  }

  togglePause(on = this.state !== 'paused') {
    this.touch.reset();
    if (on && this.state === 'play') {
      this.state = 'paused';
      this._pauseEggs();
      $('pause').classList.remove('hidden');
      this.sfx.play('select');
    } else if (!on && this.state === 'paused') {
      this.state = 'play';
      $('pause').classList.add('hidden');
    }
  }

  /**
   * Last heart on the last life: the world drains of colour and a dark red edge closes in, beating gently like a
   * heart, so you feel the danger without looking at the HUD. Eases in and out; gone when healed.
   */
  _lowHealth(dt) {
    const p = this.player;
    const on = (this.state === 'play' || this.state === 'paused') && p && p.state === 'alive' && p.hearts === 1 && this.lives === 0;
    this.dangerK = damp(this.dangerK ?? 0, on ? 1 : 0, on ? 2.5 : 4, dt);
    const k = this.dangerK < 0.003 ? 0 : this.dangerK;
    this.post.u.uDesat.value = 0.62 * k;
    if (k) this.post.u.uTint.value.multiplyScalar(1 - 0.14 * k); // a touch darker overall
    if (!this.dangerEl) {
      this.dangerEl = document.createElement('div');
      this.dangerEl.id = 'danger';
      document.getElementById('game')?.after(this.dangerEl); // over the world, under the HUD and menus
    }
    if (k !== this._dangerShown) { this._dangerShown = k; this.dangerEl.style.opacity = k.toFixed(3); this.dangerEl.classList.toggle('on', k > 0); }
  }

  stageClear() {
    this.state = 'clear';
    this.clearT = 0;
    if (this.hunter) this.hunter.leave();
    const bonus = Math.max(0, Math.round(((this.hurryTime || 60) - this.stageTime) * 100 / 10) * 10);
    if (this.stage.tutorial) { markTutorialDone(); this.hud.banner('TUTORIAL DONE!', 'NOW FOR THE REAL THING', 2.8); }
    else {
      this.hud.banner('STAGE CLEAR!', bonus > 0 ? 'TIME BONUS +0' : 'WELL DONE', 2.8);
      if (bonus > 0) this._tally(bonus);
    }
    if (bonus > 0) this.addScore(bonus);
    this.sfx.play('clear');
    const statClear = { stage: this.stage.name, t: +this.stageTime.toFixed(1), loop: this.loop || 1, deaths: this.stageDeaths || 0, replay: wasCleared(this.stage.name) };
    if (this.eggPar) {
      const r = eggRating(this.eggPar, this.eggsUsed);
      const best = saveResult(this.stage.name, r, this.eggsUsed);
      Object.assign(statClear, { rolls: this.eggsUsed, eggs: r, best });
      setTimeout(() => {
        if (this.state !== 'clear') return;
        // each golden egg landing gives the screen a little kick; all three rains confetti
        this.hud.eggResult(r, this.eggsUsed, best, this.sfx, (i) => {
          if (i < 3) { this.fx.shake(0.12 + i * 0.06); this.post.kick({ bloom: 0.25 + i * 0.12, flash: 0.05 }); }
          else for (let k = 0; k < 3; k++) setTimeout(() => this.fx.confetti(rand(-6, 6), rand(6, 10), 50), k * 140);
        });
      }, 300);
      this._chipEggs();
    }
    if (this.stageIndex >= 0) { track('stage_clear', statClear); markCleared(this.stage.name); }
    this.player.invuln = 5;
    for (let k = 0; k < 6; k++) setTimeout(() => { this.fx.confetti(rand(-8, 8), rand(2, 10), 40); if (k % 2 === 0) this.fx.hc('Conffeti_Air', rand(-7, 7), rand(4, 9), { scale: 0.35 }); }, k * 180);
    this.fx.shake(0.2);
  }

  /** The time bonus counts up on the banner with quick rising ticks, then lands with a bell. */
  _tally(bonus) {
    clearInterval(this.tallyTimer);
    const steps = Math.max(6, Math.min(22, Math.round(bonus / 100))), sub = this.hud.el.bannerSub;
    let i = 0;
    setTimeout(() => {
      this.tallyTimer = setInterval(() => {
        i++;
        const v = i >= steps ? bonus : Math.round((bonus * i) / steps / 10) * 10;
        if (sub) sub.textContent = `TIME BONUS +${v}`;
        if (i < steps) this.sfx.play('tick', { u: i / steps });
        else { clearInterval(this.tallyTimer); this.sfx.play('ding'); }
      }, 45);
    }, 450);
  }

  onBossDefeated() {
    this.boss = null;
    this.hud.boss(null);
    this.addScore(50000, 0, 9, 'big gold');
    this.state = 'clear';
    this.clearT = -2;
    this.victory = true;
    track('stage_clear', { stage: this.stage.name, t: +this.stageTime.toFixed(1), loop: this.loop || 1, deaths: this.stageDeaths || 0, replay: wasCleared(this.stage.name) });
    markCleared(this.stage.name);
    track('victory', { loop: this.loop || 1, score: this.score });
    this.hud.banner('JUNGLE SAVED!', 'THE ALIENS RETREAT… FOR NOW', 4.5);
    this.sfx.play('clear');
    for (let k = 0; k < 14; k++) setTimeout(() => { this.fx.confetti(rand(-9, 9), rand(2, 12), 50, 1.2); if (k % 2 === 0) this.fx.hc('Conffeti_Air', rand(-8, 8), rand(4, 10), { scale: 0.4 }); }, k * 200);
  }

  /**
   * Enemies still walk through each other, but two that overlap on the same platform drift
   * gently apart so they never sit stacked on one spot (stops at ledge edges and walls). Two
   * walking opposite ways are left to pass through each other.
   */
  _spreadEnemies(dt) {
    const L = this.level, list = this.enemies;
    const busy = (e) => e.state !== 'walk' || !e.grounded || !e.groundSeg || (e.atk && e.atk.phase !== 'dizzy') || (e._planted && e._planted());
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (!a.alive || busy(a)) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; if (!b.alive || busy(b) || b.groundSeg !== a.groundSeg) continue;
        if (a.robot || b.robot) continue; // aliens walk straight through the e2 robot (and never budge it)
        const dx = b.x - a.x, min = (a.hw + b.hw) * 0.9;
        if (Math.abs(dx) >= min) continue;
        // walking past each other (opposite ways): leave them alone so they can pass
        if (Math.abs(a.vx) > 0.2 && Math.abs(b.vx) > 0.2 && Math.sign(a.vx) !== Math.sign(b.vx)) continue;
        const s = dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx);
        const push = Math.min((min - Math.abs(dx)) * 0.5, 1.6 * dt);
        // the e2 robot turret is anchored: nothing pushes it, the other one moves the whole way
        const pa = a.robot ? 0 : b.robot ? 2 : 1, pb = b.robot ? 0 : a.robot ? 2 : 1;
        for (const [e, d] of [[a, -s * pa], [b, s * pb]]) {
          if (!d) continue;
          const nx = e.x + d * push, edge = nx + Math.sign(d) * e.hw;
          if (L.groundAt(edge, e.y) && !L.wallAt(edge, e.y + 0.5)) e.x = nx;
        }
      }
    }
  }

  // ------------------------------------------------------------ teleport
  // Between stages the dino travels as a ball of light, instead of a hard cut:
  //  out (1.1 s): he shrinks into a glowing orb, it pulses, then shoots straight up with a trail while a
  //               soft white-violet glow fills the screen from where he stood
  //  swap       : with the screen covered, the next stage is built (hides the build stutter)
  //  in  (0.95 s): the glow fades onto the new stage, the orb streaks down onto his start spot, bursts,
  //               and the dino pops out of it
  _tpParts() {
    if (!this.tpOrb) {
      const orb = new THREE.Group();
      const geo = new THREE.SphereGeometry(1, 24, 16);
      const mat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
      this.tpCoreM = new THREE.Mesh(geo, mat('#ffffff', 1));
      this.tpGlowM = new THREE.Mesh(geo, mat('#b48cff', 0.42));
      this.tpHaloM = new THREE.Mesh(geo, mat('#8f5cff', 0.14));
      for (const m of [this.tpHaloM, this.tpGlowM, this.tpCoreM]) { m.renderOrder = 24; orb.add(m); }
      orb.visible = false;
      this.tpOrb = orb;
      const v = document.createElement('div');
      v.id = 'tp-veil';
      v.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;z-index:30;';
      $('app').appendChild(v);
      this.tpVeil = v;
    }
    if (!this.tpOrb.parent) this.scene.add(this.tpOrb); // the scene may have been rebuilt
  }

  /** The ball of light at (x, y), size k (0 = gone), flickering a little like a flame. */
  _tpOrbAt(x, y, k) {
    const o = this.tpOrb;
    if (!o) return;
    o.visible = k > 0.01;
    if (!o.visible) return;
    const f = 1 + Math.sin(this.time * 38) * 0.05 + Math.sin(this.time * 23) * 0.04;
    o.position.set(x, y, 0.6);
    this.tpCoreM.scale.setScalar(0.4 * k * f);
    this.tpGlowM.scale.setScalar(0.8 * k * f);
    this.tpHaloM.scale.setScalar(1.5 * k * (2 - f));
  }

  _tpVeil(k, x, y) {
    const v = this.tpVeil;
    if (!v) return;
    if (k > 0.001 && x !== undefined) {
      // the glow spreads from where the orb is on screen
      const s = new THREE.Vector3(x, y, 0).project(this.camera);
      const cx = ((s.x + 1) / 2 * 100).toFixed(1), cy = ((1 - s.y) / 2 * 100).toFixed(1);
      v.style.background = `radial-gradient(circle at ${cx}% ${cy}%, #ffffff 0%, #f3ecff 30%, #c9b0ff 75%, #9f7cf0 100%)`;
    }
    v.style.opacity = Math.max(0, Math.min(1, k)).toFixed(3);
  }

  _tpTrail(x, y) {
    this.tpTrail ||= this.fx.trail({ width: 0.9, color: '#ffffff', color2: '#a77bff', life: 0.3, z: 0.55 });
    this.tpTrail.push(x, y);
  }
  _tpTrailEnd() { if (this.tpTrail) { this.tpTrail.stop(); this.tpTrail = null; } }

  _teleportOut() {
    this._tpParts();
    const p = this.player;
    this.tp = { phase: 'out', t: 0, x: p.x, y: p.y, burst: 0 };
    p.state = 'frozen'; p.vx = 0;
    this.sfx.play('teleout');
  }

  _teleport(dt) {
    const tp = this.tp, p = this.player, ease = (a) => a * a * (3 - 2 * a), cl = (a) => Math.max(0, Math.min(1, a));
    tp.t += dt;
    const cy = tp.y + 0.6; // the dino's middle
    if (tp.phase === 'out') {
      const t = tp.t;
      // 0-0.35 s: the dino shrinks into the orb, which swells up as he goes
      const s = ease(cl(t / 0.35));
      p.root.scale.setScalar(Math.max(0.001, 1 - s));
      p.root.position.y = tp.y + s * 0.5;
      p.root.rotation.y = s * Math.PI * 2;
      p.root.visible = s < 0.98;
      // 0.35-0.5 s: a pulse; then it shoots up, faster and faster
      const pulse = t > 0.35 && t < 0.5 ? 1 + Math.sin((t - 0.35) / 0.15 * Math.PI) * 0.35 : 1;
      const up = cl((t - 0.5) / 0.5), oy = cy + up * up * 15;
      this._tpOrbAt(tp.x, oy, Math.min(1, s * 1.4) * pulse);
      if (up > 0) this._tpTrail(tp.x, oy);
      if (t < 0.35 && t > tp.burst * 0.07) { // sparkles drawn in toward him
        tp.burst++;
        this.fx.burst(tp.x, cy, { count: 8, colors: ['#ffffff', '#e2d4ff', '#b48cff', '#ffe066'], speed: [1, 3], size: [0.12, 0.3], life: [0.2, 0.4], shape: 1, spin: 6 });
      }
      if (t >= 0.5 && !tp.flashed) { tp.flashed = true; this.fx.glow(tp.x, cy, '#e2d4ff', 4, 0.3); }
      this._tpVeil(ease(cl((t - 0.7) / 0.35)), tp.x, Math.min(oy, tp.y + 6));
      if (t >= 1.1) {
        this._tpOrbAt(0, 0, 0); this._tpTrailEnd();
        p.root.scale.setScalar(1); p.root.rotation.y = 0; p.root.visible = true;
        this._tpVeil(1);
        this.tpSwap = true;
        this.nextStage(); // built while the screen is covered
        this.tpSwap = false;
        this.tp = { phase: 'in', t: 0, x: this.player.x, y: this.player.y, burst: 0, sound: false };
        this._tpParts();
        if (this.state !== 'intro') this.tp.noOrb = true; // back to the editor: just fade out
      }
      return;
    }
    // in
    const t = tp.t;
    this._tpVeil(1 - ease(cl(t / 0.45)));
    if (tp.noOrb) { if (t > 0.5) this.tp = null; return; }
    if (!tp.sound) { tp.sound = true; this.sfx.play('telein'); }
    // 0-0.42 s: the orb streaks down from the top onto his spot, slowing as it lands
    const d = ease(cl(t / 0.42)), oy = cy + (1 - d) * 14;
    const hit = t >= 0.42;
    const pop = cl((t - 0.42) / 0.3);                                   // the dino coming out
    this._tpOrbAt(tp.x, oy, hit ? Math.max(0, 1 - pop * 2.2) * 1.3 : 1);
    if (!hit) this._tpTrail(tp.x, oy); else this._tpTrailEnd();
    p.root.visible = hit;
    // pops out a touch too big, then settles (a little bounce)
    const sc = pop < 0.6 ? ease(pop / 0.6) * 1.18 : 1.18 - 0.18 * ease((pop - 0.6) / 0.4);
    p.root.scale.setScalar(Math.max(0.001, sc));
    if (hit && !tp.landed) {
      tp.landed = true;
      this.fx.glow(tp.x, cy, '#ffffff', 5, 0.3);
      this.fx.ring(tp.x, tp.y + 0.1, '#e2d4ff', 2, 0.35, 1.4);
      this.fx.burst(tp.x, cy, { count: 26, colors: ['#ffffff', '#e2d4ff', '#b48cff', '#ffe066'], speed: [3, 8], size: [0.15, 0.4], life: [0.3, 0.6], gravity: 6, shape: 1, spin: 6 });
      this.fx.dust(tp.x, tp.y, 8);
      this.fx.shake(0.12);
    }
    if (t > 0.8) {
      p.root.scale.setScalar(1); p.root.visible = true;
      this._tpOrbAt(0, 0, 0); this._tpTrailEnd(); this._tpVeil(0);
      this.tp = null;
    }
  }

  nextStage() {
    if (this.stageIndex === -1) { this.backToEditor(); return; } // a cleared test level goes back to the editor
    let i = this.stageIndex + 1;
    if (i >= STAGES.length) {
      i = firstRealStage(); // later loops skip the tutorial
      this.loop++;
      this.difficulty = 1 + (this.loop - 1) * 0.25;
    }
    this.victory = false;
    this.loadStage(i);
  }

  onPlayerDown() {
    this.lives--;
    this.stageDeaths = (this.stageDeaths || 0) + 1;
    if (this.stageIndex >= 0) track('death', { stage: this.stage.name, t: +this.stageTime.toFixed(1), loop: this.loop || 1, livesLeft: this.lives });
    this.hud.lives(this.lives);
    this.focus = { x: this.player.x, y: this.player.y + 0.6, dist: 9, t: 1.2 };
    this.slowmo(0.3, 0.9);
    // respawn (or game over) 2 s later, counted in game time so pausing holds it too
    // (a real-time timer used to fire behind the pause menu)
    this.downT = 2;
  }

  _afterDown() {
    {
      if (this.state === 'gameover' || this.state === 'title') return;
      if (this.lives < 0) return this.gameOver();
      this.player.hearts = START_HEARTS;
      this.hud.hearts(this.player.hearts, this.player.maxHearts);
      this.player.spawn(this.level.player.x, this.level.player.y + 3);
      this.respawnAt = this.stageTime; // e2 turrets hold fire for a moment after you respawn
      this.player.invuln = 2.5;
      this.fx.ring(this.player.x, this.player.y + 0.6, '#6c5cf5', 3, 0.4);
      this.fx.stars(this.player.x, this.player.y + 0.8, 12);
      this.sfx.play('teleport');
    }
  }

  gameOver() {
    this.state = 'gameover';
    if (this.stageIndex >= 0) { track('game_over', { stage: this.stage.name, t: +this.stageTime.toFixed(1), loop: this.loop || 1, score: this.score }); flushStats(); }
    this.sfx.stopMusic();
    this.sfx.play('gameover');
    this.best = Math.max(this.best, this.score);
    try { localStorage.setItem('degb-best', String(this.best)); } catch { /* storage blocked */ }
    $('final-score').textContent = this.score.toLocaleString();
    $('best-score').textContent = this.best.toLocaleString();
    stoneText($('gameover-title'), 'GAME OVER');
    setTimeout(() => $('gameover').classList.remove('hidden'), 1200);
  }

  // ----------------------------------------------------- scoring / events
  addScore(n, x, y, cls = 'gold') {
    if (this.state === 'title') return;
    this.score += n;
    this.hud.score(this.score);
    if (x !== undefined) this.fx.text('+' + n.toLocaleString(), x, y, cls, 1.0);
    while (this.score >= this.nextLifeAt) {
      this.nextLifeAt += EXTRA_LIFE_SCORE;
      this.gainLife();
    }
  }

  addCoins(n) {
    this.coins += n;
    this.hud.coins(this.coins);
    // every time the coin count passes another 200 (also when one pickup is worth several coins)
    if (Math.floor(this.coins / EXTRA_LIFE_COINS) > Math.floor((this.coins - n) / EXTRA_LIFE_COINS)) this.gainLife();
  }

  gainLife() {
    if (this.lives >= MAX_SPARE_LIVES) return; // already holding all 3 lives: a 1UP only refills lost ones
    this.lives++;
    this.hud.lives(this.lives);
    this.sfx.play('extralife');
    this.fx.text('1UP!', this.player.x, this.player.y + 2, 'big green', 1.4);
  }

  /** The dino hit a captured egg: one more egg used (a chained egg doesn't count). */
  /** Level select: the best golden eggs earned on each stage, as three tiny eggs under its number. */
  _chipEggs() {
    for (const bt of document.querySelectorAll('#stage-select .chip[data-stage]')) {
      const st = STAGES.find((q) => q.name === bt.dataset.stage);
      if (!st || st.tutorial || st.boss || st.peaceful) continue;
      const b = bestFor(st.name), r = b ? b.r : 0;
      let row = bt.querySelector('.chip-eggs');
      if (!row) { row = document.createElement('span'); row.className = 'chip-eggs'; bt.appendChild(row); }
      row.innerHTML = [0, 1, 2].map((k) => `<img src="assets/ui/golden_egg.webp" alt="" class="${k < r ? '' : 'off'}">`).join('');
      bt.title = b ? `${st.name}: ${r} golden egg${r === 1 ? '' : 's'} (best ${b.used} egg${b.used === 1 ? '' : 's'} used)` : st.name;
    }
  }

  onEggUsed() {
    if (!this.eggPar || this.state !== 'play') return;
    const before = eggRating(this.eggPar, this.eggsUsed);
    this.eggsUsed++;
    const lost = eggRating(this.eggPar, this.eggsUsed) < before;
    this.hud.goldEggs(this.eggPar, this.eggsUsed, lost);
    if (lost) this.sfx.play('tick', { u: 0 });
  }

  onCapture() {
    this.eggsCaught++;
  }

  onKill(e, combo, cause) {
    if (this.player.face) this.player.face.trigger('happy', combo >= 2 ? 1.3 : 0.7);
    const pts = Math.min(16000, 500 * Math.pow(2, combo - 1));
    this.addScore(pts, e.x, e.cy + 0.6, combo >= 3 ? 'big gold' : 'gold');
    if (combo >= 2) {
      this.hud.combo(combo);
      this.post.kick({ aberration: Math.min(0.018, 0.004 * combo), bloom: Math.min(0.4, 0.1 * combo) }); // a little extra glow, capped so combos don't wash the screen out
    }
    const coins = 2 + combo;
    for (let i = 0; i < coins; i++) this.dropLoot(e.x, e.cy, 'coin');
    const r = Math.random();
    if (!this.stage.tutorial && r < Math.min(0.15, 0.05 + combo * 0.02)) this.dropLoot(e.x, e.cy, ['speed', 'power', 'rapid', 'slow'][(Math.random() * 4) | 0]);
    else if (r > 0.9 && this.player.hearts < this.player.maxHearts) this.dropLoot(e.x, e.cy, 'heart'); // 10%, never at full health
    // last alien standing: Smash-style finishing blow
    const remaining = this.enemies.filter((q) => q.alive && q !== e).length;
    if (remaining === 0 && !this.stage.boss && !this.stage.peaceful && this.state === 'play') {
      this.slowmo(0.2, 1.1);
      this.focus = { x: e.x, y: e.cy, dist: 7.5, t: 1.1 };
      this.post.kick({ flash: 0.35, radial: 0.3, aberration: 0.03 });
      this.fx.text('FINISH!', e.x, e.cy + 2, 'big pink', 1.4);
      this.fx.shake(0.6);
    }
  }

  onShatter(egg) {
    this.fx.text('SMASH!', egg.x, egg.y + 1.8, 'big gold', 0.9);
    this.dropLoot(egg.x, egg.y + 0.6, 'coin');
    this.dropLoot(egg.x, egg.y + 0.6, 'coin');
    if (this.boss && this.boss.state === 'fight' && Math.hypot(egg.x - this.boss.x, egg.y - this.boss.y) < 4) {
      this.boss.damage(3, egg.x, egg.y, 'shot');
    }
  }

  dropLoot(x, y, kind) {
    if (this.stage && this.stage.tutorial) return; // nothing drops in the tutorial (no coins, hearts or power-ups)
    if (this.items.length > 70) return;
    if (kind === 'coin') { this.items.push(new Item(this, kind, x, y)); return; }
    // power-ups pop out in an arc and bounce away from the alien that dropped them,
    // toward the side with more room
    const side = x > 5 ? -1 : x < -5 ? 1 : Math.random() < 0.5 ? -1 : 1;
    this.items.push(new Item(this, kind, x, y, side * rand(2.6, 3.4), rand(9, 11)));
    this.sfx.play('pop');
  }

  /**
   * Switch graphics profile (perf.js): resolution range, anti-aliasing, bloom, post passes,
   * shadow map size and refresh, frame-rate cap and grass density (from the next level).
   */
  applyProfile(name) {
    const P = forDevice(PROFILES[name] || PROFILES.medium, this.mobile);
    this.profile = name;
    this.profileP = P;
    const dpr = window.devicePixelRatio || 1;
    this.maxPR = Math.min(dpr, P.maxPR, this._budgetPR(P));
    this.minPR = Math.min(this.maxPR, P.minPR);
    this.pr = Math.min(Math.max(this.pr || this.maxPR, this.minPR), this.maxPR);
    this.perf = { sum: 0, n: 0, good: 0, bad: 0, up: 0, slow: 0 };
    this.prHoldUntil = performance.now() + 5000; // a profile switch rebuilds buffers and shaders: let it settle
    this.renderer.setPixelRatio(this.pr);
    this.post.composer.setPixelRatio(this.pr);
    this.post.configure(P);
    const sh = this.bg.sun.shadow;
    if (sh.mapSize.x !== P.shadow) { sh.mapSize.set(P.shadow, P.shadow); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    this.shadowEvery = P.shadowEvery; this.shadowTick = 0;
    this.renderer.shadowMap.autoUpdate = P.shadowEvery <= 1;
    this.renderer.shadowMap.needsUpdate = true;
    // 30 FPS mode (Settings): half the frames for any profile. Unset, it is on for phones Auto starts on Performance
    this.fpsCap = this.fps30On() ? 30 : P.fps;
    PERF.grass = P.grass;
    this.lite = P.post === 'direct';
    this._liteMaterials();
    if (this._resize) this._resize();
  }

  /** Lighter profiles drop clearcoat and sheen layers from the scenery (each is an extra lighting pass per pixel). */
  _liteMaterials() {
    const seen = new Set();
    this.scene.traverse((o) => {
      if (!o.material) return;
      for (const m of [].concat(o.material)) {
        if (!m.isMeshPhysicalMaterial || seen.has(m)) continue;
        seen.add(m);
        const f = m.userData.full || (m.userData.full = { clearcoat: m.clearcoat, sheen: m.sheen });
        m.clearcoat = this.lite ? 0 : f.clearcoat; m.sheen = this.lite ? 0 : f.sheen;
      }
    });
  }

  /** 30 FPS mode: the player's choice, or (never chosen) on for the phones Auto starts on Performance. */
  fps30On() {
    const v = SETTINGS.graphics.fps30;
    return v === true || (v == null && this.mobile && this.autoStart === 'low');
  }

  setFps30(on) {
    SETTINGS.graphics.fps30 = !!on; saveSettings();
    this.applyProfile(this.profile);
  }

  /** Graphics option from the Options screen: 'auto' or a profile name. */
  setGraphics(mode) {
    SETTINGS.graphics.mode = mode; saveSettings();
    this.applyProfile(mode === 'auto' ? this.autoProfile : mode);
  }

  hitstop(d) { this.stop = Math.max(this.stop, d); }
  slowmo(scale, dur) { this.slowScale = scale; this.slowT = Math.max(this.slowT, dur); }
  cameraPunch(a) { this.punch = Math.min(3, this.punch + a); }
  focusOn(x, y, t) { this.focus = { x, y, dist: 11, t }; }

  // -------------------------------------------------------------- update
  _loop(now, manual = false) {
    this.rafN ??= 0; this.rafTick ??= 0;
    if (!manual) requestAnimationFrame((t) => this._loop(t));
    // frame-rate cap (phones with 90/120 Hz screens would otherwise run hot for no visible gain)
    // paused, game over or a menu open: nothing moves, so 20 frames a second is plenty
    const idle = this.state === 'paused' || this.state === 'gameover' || (this.settings && this.settings.isOpen);
    const cap = idle ? 20 : this.fpsCap;
    if (!manual) {
      // measure the screen's real refresh rate (median of the last 40 refreshes)
      const raw = now - (this.lastRaf ?? now);
      this.lastRaf = now;
      if (raw > 3 && raw < 45) {
        const S = (this.rafS ||= []);
        S.push(raw); if (S.length > 40) S.shift();
        if (S.length >= 15 && ++this.rafN % 15 === 0) this.refresh = 1000 / [...S].sort((x, y) => x - y)[S.length >> 1];
      }
      // draw on an even beat: every k-th screen refresh. An uneven 60 on a 144 Hz monitor (gaps of 14 and
      // 21 ms in turn) reads as stutter, so a PC draws at the nearest even rate at or above the cap
      // (144 Hz -> 72, 165 -> 82, 120/240 -> 60); a phone rounds (165 Hz -> 55) to stay cool.
      if (cap && this.refresh) {
        // the beat is only worked out again when the cap or the measured refresh changes, with a margin,
        // so screen-timing wobble can't flip it back and forth (a flip would itself show as a hitch)
        const key = cap + ':' + Math.round(this.refresh) + ':' + (idle || this.touch.enabled);
        if (key !== this.rafKey) {
          const r = this.refresh / cap;
          const k = Math.max(1, idle || this.touch.enabled ? Math.round(r) : Math.floor(r + 0.15));
          // keep the current beat unless the measurement has clearly moved to another one
          if (k !== this.rafK && !(this.rafK && Math.abs(r - this.rafK) < 0.6)) { this.rafK = k; this.rafTick = 0; }
          this.rafKey = key;
        }
        if (++this.rafTick % this.rafK) return;
      }
    }
    // shadows redrawn every N frames on the lighter profiles
    if (this.shadowEvery > 1 && ++this.shadowTick % this.shadowEvery === 0) this.renderer.shadowMap.needsUpdate = true;
    // rAF timestamps can precede the last performance.now() reading: never step backwards
    const realDt = Math.max(0, Math.min(0.05, (now - this.last) / 1000));
    this._adaptResolution(now - this.last, manual);
    if (this.fpsOn && !manual) this._fpsTick(now - this.last);
    this.last = now;
    this.time += realDt;
    const input = this.input;
    input.update();
    if (input.pressed('mute')) this.setMuted(!this.sfx.muted);
    if (input.pressed('fps')) this.setFps(!this.fpsOn);
    // the "turn your phone" overlay is up: never let the game run behind it
    if (this.state === 'play' && this.touch.enabled && this.portrait.matches) this.togglePause(true);

    if (this.settings && this.settings.isOpen) {
      // the Settings screen owns the keyboard while it is open
    } else if (this.editor && this.editor.isOpen) {
      // the level editor owns the keyboard while it is open
    } else if (this.state === 'title') {
      if (input.pressed('start')) this.startGame();
    } else if (this.state === 'gameover') {
      if (input.pressed('start') && !$('gameover').classList.contains('hidden')) this.startGame(this.customStage ? -1 : null);
    } else if (input.pressed('pause') && !(this.tut && this.tut.open)) {
      this.togglePause();
    } else if (this.state === 'paused' && input.pressed('start')) {
      this.togglePause(false);
    }

    let dt = realDt;
    if (this.state === 'paused') dt = 0;
    // a tutorial tip is up: everything holds still until it's closed
    if (this.state === 'play' && this.tut.update(realDt, input)) dt = 0;
    if (this.downT > 0 && (this.state === 'play' || this.state === 'clear') && dt > 0 && (this.downT -= realDt) <= 0) this._afterDown();
    if (this.stop > 0) { this.stop -= realDt; dt = 0; }
    if (this.slowT > 0) { this.slowT -= realDt; dt *= this.slowScale; }
    { // the rolling-egg rumble follows the eggs on the move (a little louder with more of them)
      let n = 0; if (dt > 0 && this.state === 'play') for (const e of this.enemies) if (e.alive && e.state === 'roll') n++;
      this.sfx.setRoll(n ? Math.min(1, 0.75 + 0.12 * n) : 0);
    }

    if (dt > 0) {
      const steps = Math.ceil(dt / (1 / 100));
      const sub = dt / steps;
      for (let s = 0; s < steps; s++) this._update(sub, s === 0);
      this.bg.update(dt, this.camera);
      this.fx.update(dt);
      this._updateGrass(dt);
    }
    if (dt === 0 && this.settings && this.settings.isOpen) {
      // paused with Settings open: keep the scenery moving so wind changes show live
      this.bg.update(realDt, this.camera);
      this._updateGrass(realDt);
    }
    if (this.tp && this.state !== 'paused') this._teleport(realDt);
    this.fx.updateShake(realDt);
    this._camera(realDt);
    this.post.update(realDt);
    this.hud.tick(realDt);
    this.fx.popups.update(this.state === 'paused' ? 0 : realDt, this.camera, window.innerWidth, window.innerHeight);
    // the painted title art covers the whole screen: no need to draw the 3D scene behind it
    this._titleEl ||= $('title');
    if (!(this.state === 'title' && !this._titleEl.classList.contains('hidden'))) this.post.render(realDt);
  }

  /**
   * Dynamic resolution: average the frame time over ~1 s windows. Too slow ->
   * drop the pixel ratio a notch; comfortably fast for 3 windows -> raise it.
   * Fill rate is what phones run out of, so this is the knob that matters.
   */
  /**
   * If the phone drops the 3D picture (memory pressure, the app going to the background), wait for the browser to
   * hand it back and carry on, rebuilding the lighting that lived on the graphics chip. Only if it never comes
   * back is the player asked to reload, with what happened written underneath so it can be reported.
   */
  _watchContext(canvas) {
    let lostAt = 0, timer = 0;
    const box = () => document.getElementById('gl-lost');
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // allow the browser to restore it
      lostAt = performance.now();
      const m = box();
      if (m) { m.hidden = true; requestAnimationFrame(() => { if (lostAt) m.hidden = true; }); }
      clearTimeout(timer);
      timer = setTimeout(() => {
        const b = box();
        if (!b || !lostAt) return;
        const r = this.renderer, info = r && r.info ? r.info.memory : {};
        const d = document.createElement('div');
        d.style.cssText = 'font:12px/1.4 sans-serif;opacity:.7;margin-top:14px';
        d.textContent = `state ${this.state} · stage ${this.stage ? this.stage.name : '-'} · gfx ${this.profile} · ` +
          `${innerWidth}x${innerHeight} @${devicePixelRatio} · tex ${info.textures} geo ${info.geometries} · ` +
          `${Math.round(lostAt / 1000)}s after load · ${document.visibilityState}`;
        b.appendChild(d);
        b.hidden = false;
      }, 6000);
    }, false);
    canvas.addEventListener('webglcontextrestored', () => {
      lostAt = 0; clearTimeout(timer);
      const m = box();
      if (m) { const c = m.cloneNode(true); c.hidden = true; m.replaceWith(c); c.addEventListener('pointerdown', () => location.reload(), { once: true }); }
      // the image-based lighting was rendered on the chip, so it has to be rebuilt
      try {
        const env = this.bg && this.bg.hdri && this.bg.hdri.env;
        if (env) {
          const pm = new THREE.PMREMGenerator(this.renderer);
          const map = pm.fromEquirectangular(env).texture;
          pm.dispose();
          this.bg.hdri.envMap = map;
          this.scene.environment = map;
        }
      } catch (err) { console.warn('could not rebuild lighting after a lost context', err); }
      if (this.renderer.shadowMap) this.renderer.shadowMap.needsUpdate = true;
    }, false);
  }

  _adaptResolution(ms, manual) {
    // skip debug stepping and hidden/throttled tabs (huge gaps are not real frames)
    if (manual || !(ms > 0) || ms > 250 || this.state === 'paused' || this.state === 'gameover' || (this.settings && this.settings.isOpen)) return; // idle screens run at 20 fps on purpose
    // just changed the resolution: let it settle for a few seconds before judging again (rebuilding the
    // buffers causes a hitch of its own, which used to read as "slow" and trigger the next change)
    if (this.prHoldUntil && performance.now() < this.prHoldUntil) return;
    const P = this.perf;
    // a lone long frame (garbage collection, a sound decoding) isn't steady load: leave it out of the average.
    // But a run of them is: on a struggling old phone EVERY frame is that slow, and skipping them all meant
    // the quality never dropped at all.
    P.longRun = ms > 100 ? (P.longRun || 0) + 1 : 0;
    if (ms > 100 && P.longRun < 3) return;
    P.sum += ms; P.n++;
    // frames arriving at exactly 30 per second (32.3-34.5 ms apart). Kept tight: a phone that is merely slow
    // (a steady 27 fps, 37 ms) must not be mistaken for one the browser is holding to 30
    if (ms > 32.3 && ms < 34.5) P.v30 = (P.v30 || 0) + 1;
    if (P.sum < 1000) return;
    // judge frame time against the cap's interval: at a 30 fps cap, 33 ms frames are on target (reads as 16.7)
    let avg = (P.sum / P.n) * (this.fpsCap && this.fpsCap < 60 ? this.fpsCap / 60 : 1);
    // nearly every frame exactly 1/30 s apart: the browser itself is holding the page to 30 fps (iPhone Low Power
    // Mode, or a phone saving battery), not the game struggling, which shows as uneven frame times. Lowering the
    // quality would not make it any faster, so hold the current setting.
    if (!(this.fpsCap && this.fpsCap < 60) && P.n >= 20 && P.v30 / P.n > 0.8) avg = 18;
    P.sum = 0; P.n = 0; P.v30 = 0;
    let pr = this.pr;
    const auto = SETTINGS.graphics.mode === 'auto';
    // very slow (under ~25 fps): don't creep down a step at a time, go straight to this setting's lowest resolution
    // 5.7: one slow second (a big combo's burst of particles) no longer counts: it must be slow two seconds running
    P.vslow = avg > 40 ? (P.vslow || 0) + 1 : 0;
    if (auto && avg > 40 && P.vslow < 2) return;
    if (auto && avg > 40 && pr > this.minPR + 1e-3) pr = this.minPR;
    // already at the lowest resolution and still slow: step down a profile (auto only), after 3 s,
    // or after 1 s when very slow. The last step is Battery saver (30 fps), for phones that can't hold 60.
    else if (avg > 24 && pr <= this.minPR + 1e-3 && auto) {
      if (++P.bad >= 3) {
        // dropped again soon after climbing back up: this phone can't hold the higher setting, so stay down
        if (this.stepUpAt && performance.now() - this.stepUpAt < 60000) this.noStepUp = true;
        const next = ORDER[ORDER.indexOf(this.profile) + 1];
        if (next) { this.autoProfile = next; this.applyProfile(next); this.prHoldUntil = performance.now() + 2500; }
        P.bad = 0;
        return;
      }
    } else P.bad = 0;
    // running smoothly at this setting's full resolution for 30 s (the phone may have cooled down,
    // or a busy moment has passed): climb back up one setting, but never above where Auto started
    if (SETTINGS.graphics.mode === 'auto' && !this.noStepUp && avg < 17.5 && pr >= this.maxPR - 1e-3) {
      const i = ORDER.indexOf(this.profile);
      if (i > ORDER.indexOf(this.autoStart) && ++P.up >= 30) {
        this.stepUpAt = performance.now();
        this.autoProfile = ORDER[i - 1];
        this.applyProfile(this.autoProfile);
        return;
      }
    } else P.up = 0;
    // slow for 2 windows in a row: one bigger step down; fast for 8 in a row: one small step up
    if (avg > 21 && pr > this.minPR) { P.good = 0; if (++P.slow >= 2 || avg > 30) { pr = Math.max(this.minPR, pr - (avg > 30 ? 0.25 : 0.15)); P.slow = 0; } }
    else if (avg < 17.5 && pr < this.maxPR) { P.slow = 0; if (++P.good >= 4) { pr = Math.min(this.maxPR, pr + 0.15); P.good = 0; } } // back to sharp sooner
    else { P.good = 0; P.slow = 0; }
    if (Math.abs(pr - this.pr) > 1e-3) {
      this.prHoldUntil = performance.now() + (avg > 40 ? 2000 : 5000); // very slow: judge again sooner
      this.pr = pr;
      this.renderer.setPixelRatio(pr);
      this.post.composer.setPixelRatio(pr);
      this._resize();
    }
  }

  _update(dt, first) {
    const input = first ? this.input : null;
    switch (this.state) {
      case 'title':
        this.player.update(dt, null);
        return;
      case 'intro':
        this._intro(dt);
        break;
      case 'play':
        this.stageTime += dt;
        if (!this.hurry && !this.stage.boss && !this.stage.peaceful && !this.stage.tutorial && this.stageTime > (this.hurryTime || 45)) {
          this.hurry = true;
          this.hud.banner('HURRY UP!', 'A HUNTER SAUCER APPROACHES', 1.6);
          this.sfx.play('hurry');
          for (const e of this.enemies) e.enrage();
          this.hunter = new Hunter(this);
        }
        // the last alien standing gets angry (red, half as fast again), like the arcade classics:
        // every stage ends in a short chase instead of a hunt for a slow straggler
        if (!this.stage.boss && !this.stage.peaceful && !this.stage.tutorial && !this.lastOneT && this.enemies.length > 1) {
          const left = this.enemies.filter((e) => e.alive && e.state !== 'dying');
          if (left.length === 1 && ['walk', 'air', 'stuck'].includes(left[0].state) && !left[0].angry) {
            this.lastOneT = this.stageTime;
            left[0].enrage();
            this.fx.text('LAST ONE!', left[0].x, left[0].y + 1.8, 'pink', 1.0);
          }
        }
        break;
    }
    const p = this.player;
    p.update(dt, this.state === 'play' ? (first ? input : this._heldOnly(this.input)) : null);
    if (first && this.state === 'play') this.hud.tickPowerups(p.powers);

    // SLOW-MO power-up: aliens, their shots, the boss and the hunter run at 40% speed
    // (your own kicked eggs still roll at full speed)
    const slowOn = p.powers.slow > 0;
    this.slowK = damp(this.slowK ?? 1, slowOn ? 0.4 : 1, 6, dt);
    const sdt = dt * this.slowK;
    this.post.u.uTint.value.setRGB(1 - (1 - this.slowK) * 0.25, 1 - (1 - this.slowK) * 0.08, 1);
    this._lowHealth(dt);
    this.enemies = this.enemies.filter((e) => e.update(e.state === 'roll' || e.state === 'dying' ? dt : sdt));
    this._spreadEnemies(sdt);
    this.shots = this.shots.filter((s) => { s.update(dt); return !s.dead; });
    this.hazards = this.hazards.filter((h) => { h.update(sdt); return !h.dead; });
    this.items = this.items.filter((i) => i.update(dt));
    if (this.boss && !this.boss.update(sdt)) this.boss = null;
    if (this.hunter && !this.hunter.update(sdt)) this.hunter = null;

    // enemy contact damage
    if (p.state === 'alive' && p.invuln <= 0 && this.state === 'play') {
      for (const e of this.enemies) {
        if (!e.harmful) continue;
        if (Math.abs(e.x - p.x) < e.hw + p.hw - 0.12 && e.y < p.y + p.h - 0.15 && e.y + e.h > p.y + 0.15) { p.hurt(e.x); break; }
      }
    }

    if (this.state === 'play' && !this.stage.boss && !this.stage.peaceful && this.enemies.length === 0) this.stageClear();
    if (this.state === 'clear') {
      this.clearT += dt;
      const hold = this.eggPar ? 3.9 : 2.8; // long enough for the golden eggs to land
      if (!this.tp && (this.clearT > hold && this.items.length === 0 || this.clearT > 5.4)) this._teleportOut();
    }
  }

  _updateGrass(dt = 1 / 60) {
    const push = [];
    const p = this.player;
    if (p.state !== 'dead') push.push({ x: p.x, y: p.y, r: 0.75 });
    for (const e of this.enemies) {
      if (push.length >= 8) break;
      if (!e.alive || e.state === 'spawn') continue;
      push.push({ x: e.x, y: e.y, r: e.state === 'roll' || e.state === 'egg' ? 0.95 : 0.6 });
    }
    this.grass.update(this.bg.time, push);
    // the rope bridge sags under eggs (heavy), the dino and aliens (light)
    const loads = [];
    const on = (o) => o.y < 0.3 && o.x > BRIDGE.x0 && o.x < BRIDGE.x1;
    if (p.state !== 'dead' && on(p)) loads.push({ x: p.x, w: 0.35 });
    for (const e of this.enemies) {
      if (!e.alive || e.state === 'spawn' || !on(e)) continue;
      loads.push({ x: e.x, w: e.state === 'roll' || e.state === 'egg' ? 1 : 0.3 });
    }
    updateBridge(dt, loads);
  }

  _heldOnly(input) {
    // later sub-steps only see held state (no edge-triggered presses)
    if (!input) return null;
    this._held ||= { axisX: () => this.input.axisX(), down: (a) => this.input.down(a), pressed: () => false, released: () => false };
    return this._held;
  }

  _intro(dt) {
    this.introT += dt;
    if (this.introStage === 0 && this.introT > 1.7) {
      this.introStage = 1;
      this.hud.banner('READY?', '', 0.8);
      this.sfx.play('ready');
    }
    if (this.introStage === 1 && this.introT > 2.5) {
      this.introStage = 2;
      this.hud.banner('GO!', '', 0.7);
      this.sfx.play('go');
      this.fx.shake(0.25);
      this.post.kick({ flash: 0.15, bloom: 0.5 });
      this.state = 'play';
      this.player.state = 'alive';
    }
  }

  // --------------------------------------------------------------- camera
  _camera(dt) {
    const cam = this.camera;
    const vfov = (cam.fov * Math.PI) / 180;
    const tanV = Math.tan(vfov / 2);
    const aspect = cam.aspect;
    const fullDist = Math.max(8.4 / tanV, 12.2 / (tanV * aspect));

    if (this.state === 'title') {
      const t = this.time * 0.15;
      // a gentler orbit over the painted backdrop, which is only correct near the play view
      const k = this.bg.painted ? 0.35 : 1;
      cam.position.set(Math.sin(t) * 9 * k, 5.5 + Math.sin(t * 1.3) * 1.5 * k, 21 + Math.cos(t) * 3 * k + (this.bg.painted ? 3 : 0));
      cam.lookAt(0, 5.5, 0);
      return;
    }

    let cx, cy, dist;
    if (this.focus && this.focus.t > 0) {
      this.focus.t -= dt;
      cx = this.focus.x; cy = this.focus.y; dist = this.focus.dist;
      if (this.focus.t <= 0) this.focus = null;
    } else if (FIXED_CAMERA) {
      // Concept-art framing: one fixed, straight-on shot of the whole stage (Snow Bros style)
      // fit floor-to-canopy vertically, and always keep both side walls in frame
      const full = fixedView(cam.fov, aspect).dist;
      dist = full * CAM_ZOOM;
      // slack between the whole-stage view and the closer one: how far the aim can move each way
      const slackY = (full - dist) * tanV, slackX = slackY * aspect;
      const p = this.player;
      const track = p.state === 'alive' || p.state === 'dying';
      cx = track ? clamp(p.x, -slackX, slackX) : 0;
      cy = track ? clamp(p.y + 1.2, FRAME.cy - slackY, FRAME.cy + slackY) : FRAME.cy;
    } else {
      // Smash-style framing: fit the player and all active combatants
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const add = (x, y, w = 1) => { x0 = Math.min(x0, x - w); x1 = Math.max(x1, x + w); y0 = Math.min(y0, y - 0.3); y1 = Math.max(y1, y + 1.4); };
      const p = this.player;
      if (p.state !== 'dead') add(p.x, p.y);
      for (const e of this.enemies) if (e.alive && e.state !== 'spawn') add(e.x, e.y);
      if (this.boss) add(this.boss.x, this.boss.y, 3.2);
      if (this.hunter && !this.hunter.leaving) add(this.hunter.x, this.hunter.y - 1, 1.3);
      if (this.state === 'intro' || x0 === Infinity) { x0 = ARENA.x0; x1 = ARENA.x1; y0 = 0; y1 = 13; }
      const padX = 3.4, padY = 2.4;
      const w = x1 - x0 + padX * 2, h = y1 - y0 + padY * 2;
      dist = Math.max(h / 2 / tanV, w / 2 / (tanV * aspect), 13);
      dist = Math.min(dist, fullDist);
      cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
      const hw = dist * tanV * aspect, hh = dist * tanV;
      cx = hw >= 12 ? 0 : clamp(cx, -12 + hw, 12 - hw);
      cy = hh >= 8.6 ? 6.6 : clamp(cy, -1.8 + hh, 15 + 0.2 - hh);
    }
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(dist)) { cx = 0; cy = 6.6; dist = fullDist || 24; }
    if (!Number.isFinite(this.camDist) || !Number.isFinite(this.camCenter.x) || !Number.isFinite(this.camCenter.y)) {
      this.camCenter.set(cx, cy);
      this.camDist = dist;
    }
    this.punch = Math.max(0, this.punch - dt * 3);
    const k = this.focus ? 5 : 2.6;
    this.camCenter.x = damp(this.camCenter.x, cx, k, dt);
    this.camCenter.y = damp(this.camCenter.y, cy, k, dt);
    this.camDist = damp(this.camDist, dist, this.focus ? 5 : 2.2, dt);
    const d = this.camDist - this.punch;
    const sway = !FIXED_CAMERA && this.player.state === 'alive' ? (this.player.x - this.camCenter.x) * 0.06 : 0;
    const sh = this.fx.shakeOffset;
    const lift = FIXED_CAMERA ? LIFT : 1.6;
    // fixed camera: drift gently after the player so the layered backdrop shows its depth
    const dr = this.drift || (this.drift = { x: 0, y: 0 });
    const p = this.player;
    const follow = FIXED_CAMERA && p.state === 'alive' && !this.focus;
    // plus a slow idle sway, so the backdrop layers keep sliding even when you stand still
    const idleX = FIXED_CAMERA ? Math.sin(this.time * 0.23) * 0.35 : 0, idleY = FIXED_CAMERA ? Math.sin(this.time * 0.17 + 1) * 0.15 : 0;
    // (the zoomed camera already follows the player, so the drift only adds a touch more)
    const dk = CAM_ZOOM < 1 ? 0.4 : 1;
    dr.x = damp(dr.x, (follow ? clamp(p.x, ARENA.x0, ARENA.x1) * 0.13 * dk : 0) + idleX, 1.6, dt);
    dr.y = damp(dr.y, (follow ? (clamp(p.y, 0, 13) - 6) * 0.06 * dk : 0) + idleY, 1.6, dt);
    cam.position.set(this.camCenter.x + sway + sh.x + dr.x, this.camCenter.y + lift + sh.y + dr.y, d);
    cam.lookAt(this.camCenter.x + dr.x, this.camCenter.y + 0.2 + dr.y, 0);
    cam.rotateZ(this.fx.shakeRoll);
    this._placeBossBar();
  }

  /**
   * Keep the boss health bar off every platform, on any screen: find the bands of the screen
   * that platforms (and whoever stands on them) cover, then put the bar in the lowest free band
   * it fits in (normally the stone wall under a raised floor), below the top HUD.
   */
  _placeBossBar() {
    const el = this.hud && this.hud.el.bossBar;
    if (!el || el.classList.contains('hidden') || !this.level) return;
    if ((this._bbTick = (this._bbTick || 0) + 1) % 10 !== 1 && this._bbW === innerWidth && this._bbH === innerHeight) return;
    this._bbW = innerWidth; this._bbH = innerHeight;
    const cam = this.camera, H = innerHeight, v = this._bbV || (this._bbV = new THREE.Vector3());
    cam.updateMatrixWorld();
    const sy = (y) => (1 - v.set(0, y, 0).project(cam).y) / 2 * H;
    // covered bands: each platform from 2 tiles above its top (anyone standing there) to its underside
    const busy = [];
    for (const sg of this.level.segments) if (!sg.buried) busy.push([sy(sg.y + 2.2), sy(sg.y - 1.15)]);
    // the top HUD
    let top = 0;
    for (const q of ['.hud-left', '.hud-center', '.hud-right']) {
      const r = document.querySelector(q)?.getBoundingClientRect();
      if (r && r.height) top = Math.max(top, r.bottom);
    }
    busy.push([-1e4, top + 4]);
    busy.sort((a, b) => a[0] - b[0]);
    // free gaps between the covered bands, and below the last one
    const gaps = [];
    let y = -1e4;
    for (const [a, b] of busy) { if (a > y) gaps.push([y, a]); y = Math.max(y, b); }
    gaps.push([y, H - 4]);
    const h = el.offsetHeight || 40;
    const fit = gaps.filter(([a, b]) => b - a >= h + 6 && b > 0 && a < H);
    let at;
    if (fit.length) {
      const [a, b] = fit[fit.length - 1];                 // the lowest band it fits in
      at = Math.min(Math.max(a, 0) + (Math.min(b, H) - Math.max(a, 0) - h) / 2, H - h - 4);
    } else {
      const [a, b] = gaps.reduce((m, g) => (g[1] - g[0] > m[1] - m[0] ? g : m));
      at = Math.max(0, Math.min(H - h, (a + b - h) / 2));  // nowhere fits: the widest gap
    }
    at = Math.round(at);
    if (at !== this._bbAt) { this._bbAt = at; el.style.top = at + 'px'; el.style.bottom = 'auto'; }
  }
}
