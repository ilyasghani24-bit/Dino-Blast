import { haptic } from './haptics.js';
// Audio: recorded music tracks and a few recorded SFX (assets/audio), with every
// other sound effect synthesized with WebAudio. If a file can't load, the synth version plays.

// recorded music per mood (the synth songs below are the fallback)
const TRACKS = { title: 'assets/audio/music_menu.mp3', main: 'assets/audio/music_world1.mp3', boss: 'assets/audio/music_boss.mp3' };
// The title song streams (like a music player) instead of being decoded whole first: decoding all
// 90 s of it only starts once loading has freed up the page, which left the title silent for a
// moment. Streaming starts within a fraction of a second, and saves ~30 MB of memory. It starts
// buffering the moment the game's code loads.
const TITLE_EL = typeof Audio === 'function' ? Object.assign(new Audio(), { preload: 'auto', loop: true, src: TRACKS.title }) : null;
// recorded sound effects replacing synth ones: name -> [file, volume, pitch variation, cut at p.dur]
const SAMPLES = {
  shoot: ['assets/audio/sfx_throw.mp3', 0.85, 0.08],
  break: ['assets/audio/sfx_break.mp3', 0.9, 0.06],
  power: ['assets/audio/sfx_pickup.mp3', 0.9, 0],
  e4spin: ['assets/audio/sfx_e4_spin.mp3', 0.9, 0.04],
  // boss 1 (monster) attacks
  bossfire: ['assets/audio/sfx_boss_fireball.mp3', 0.75, 0.06],
  bossroar: ['assets/audio/sfx_boss_roar.mp3', 1.0, 0.03],
  bosscharge: ['assets/audio/sfx_boss_charge.mp3', 0.9, 0.04],
  bossstomp: ['assets/audio/sfx_boss_stomp.mp3', 0.55, 0.1],
  bosscrash: ['assets/audio/sfx_boss_crash.mp3', 1.0, 0.04],
  bossland: ['assets/audio/sfx_boss_land.mp3', 0.85, 0.05],
  bossspit: ['assets/audio/sfx_boss_spit.mp3', 0.85, 0.1],
  bossinhale: ['assets/audio/sfx_boss_inhale.mp3', 0.85, 0, true],
  bossgulp: ['assets/audio/sfx_boss_gulp.mp3', 0.9, 0.05],
  bosshurt: ['assets/audio/sfx_boss_hurt.mp3', 0.9, 0.08],
  bossrage: ['assets/audio/sfx_boss_rage.mp3', 1.0, 0],
  bossko: ['assets/audio/sfx_boss_ko.mp3', 1.0, 0],
  bosspop: ['assets/audio/sfx_boss_pop.mp3', 0.5, 0.25],
  bossburst: ['assets/audio/sfx_boss_burst.mp3', 1.0, 0],
  // the title screen arriving: a whoosh, the stone logo thudding into place, pebbles and a sparkle
  titleslam: ['assets/audio/sfx_title_slam.mp3', 0.8, 0],
  // the hunter saucer delivering GORGO: the same sounds as the built-in ones further down (same notes,
  // sweeps and timing), rendered at full quality: fuller (three voices spread left and right), no harsh
  // fizz, softer ticks and a little room. Volumes match the built-in versions, which stay as the fallback
  ufoin: ['assets/audio/sfx_ufo_in.mp3', 0.646, 0],
  ufocharge: ['assets/audio/sfx_ufo_charge.mp3', 0.793, 0],
  tractor: ['assets/audio/sfx_tractor.mp3', 0.629, 0],
  materialize: ['assets/audio/sfx_materialize.mp3', 0.763, 0],
  ufoout: ['assets/audio/sfx_ufo_out.mp3', 0.53, 0],
  // a golden egg slamming into its slot at stage clear: a heavy stone thud and crunch, pebbles, a faint gold glint
  eggslam: ['assets/audio/sfx_egg_slam.mp3', 0.9, 0],
  // 5.7: the hunter saucer firing: a new dry sound modelled on the trailer's (impact + low beam drone + a zap that
  // whips up to ~3.3 kHz and slides back down), no music, no reverb
  hunterfire: ['assets/audio/sfx_hunter_fire.mp3', 0.9, 0],
};
// synth sound to play if a recording didn't load (null: stay silent)
const FALLBACK = {
  bossfire: 'fireball', bossroar: 'roar', bosscharge: 'charge', bossstomp: null, bosscrash: 'land',
  bossland: 'land', bossspit: 'spit', bossinhale: 'inhale', bossgulp: null,
  bosshurt: 'bosshit', bossrage: 'hurry', bossko: 'explode', bosspop: 'kill', bossburst: 'explode', titleslam: null, eggslam: 'coin', hunterfire: 'hunterbeam',
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];

const SONGS = {
  main: {
    bpm: 144,
    chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
    lead: [
      72, 0, 76, 0, 79, 0, 76, 0, 77, 0, 76, 0, 74, 0, 72, 0,
      69, 0, 72, 0, 76, 0, 0, 0, 74, 0, 72, 0, 69, 0, 0, 0,
      65, 0, 69, 0, 72, 0, 77, 0, 76, 0, 74, 0, 72, 0, 69, 0,
      71, 0, 74, 0, 79, 0, 0, 0, 77, 0, 76, 0, 74, 0, 71, 0,
      79, 0, 0, 79, 77, 0, 76, 0, 72, 0, 76, 0, 79, 0, 84, 0,
      81, 0, 0, 0, 79, 0, 76, 0, 72, 0, 74, 0, 76, 0, 0, 0,
      77, 0, 0, 77, 76, 0, 74, 0, 72, 0, 74, 0, 77, 0, 81, 0,
      79, 0, 0, 0, 83, 0, 0, 0, 86, 0, 83, 0, 79, 0, 74, 0,
    ],
  },
  boss: {
    bpm: 168,
    chords: [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]],
    lead: [
      69, 0, 72, 69, 76, 0, 74, 72, 69, 0, 72, 0, 76, 0, 79, 0,
      77, 0, 76, 0, 72, 0, 69, 0, 72, 0, 76, 0, 77, 0, 76, 0,
      74, 0, 77, 74, 81, 0, 79, 77, 74, 0, 72, 0, 74, 0, 77, 0,
      76, 0, 80, 0, 83, 0, 80, 0, 76, 0, 74, 0, 71, 0, 68, 0,
    ],
    driving: true,
  },
  title: {
    bpm: 110,
    chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
    lead: [
      72, 0, 0, 0, 76, 0, 0, 0, 79, 0, 0, 0, 76, 0, 0, 0,
      69, 0, 0, 0, 72, 0, 0, 0, 76, 0, 0, 0, 74, 0, 0, 0,
      65, 0, 0, 0, 69, 0, 0, 0, 72, 0, 0, 0, 77, 0, 0, 0,
      71, 0, 0, 0, 74, 0, 0, 0, 79, 0, 0, 0, 0, 0, 0, 0,
    ],
    soft: true,
  },
};

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.song = null;
    this.timer = null;
    this.intensity = 0;
    // start downloading the recordings right away; they are decoded once audio is unlocked
    this.raw = {};
    this.buffers = {};
    const get = (key, url, priority = 'auto') => { this.raw[key] = fetch(url, { priority }).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null); };
    this._get = get;
    // the title song first and at high priority, so it's ready when the title appears; the level
    // and boss songs (about 4 MB) wait until it's in, instead of slowing the loading screen down
    if (!TITLE_EL) get('music:title', TRACKS.title, 'high'); // no streaming: decode it like the others
    for (const [k, [url]] of Object.entries(SAMPLES)) get('sfx:' + k, url);
    // the level and boss songs (about 4 MB) load after the effects, so they don't slow the loading screen
    Promise.all(Object.values(this.raw)).then(() => { for (const [k, url] of Object.entries(TRACKS)) if (!this.raw['music:' + k] && !(k === 'title' && TITLE_EL)) get('music:' + k, url, 'low'); });
    this.track = null;
    this.wanted = null;
    // the title screen's arrival (ui.js titleEnter). Only when sound is already on: before the first
    // tap the browser holds all sound back, and the slam turning up late, mid-menu, would be odd
    // (still decoding on the very first arrival? wait for it, but at most 0.7 s, so it stays in time)
    // If sound was still locked when the title arrived (the usual case on the very first load: browsers
    // hold all sound until the first tap), that first tap replays the title's arrival with its slam,
    // as long as the title is still showing (a tap on ARCADE goes straight to the game instead)
    // the title's egg cracking open (ui.js): the shell breaking, then the buttons slamming in. This tap
    // is also the one that switches the sound on, so these are queued and play the moment it's on
    window.addEventListener('dinoblast:eggbreak', () => { this.play('break', { vol: 1.2 }); setTimeout(() => this.play('titleslam'), 380); }); // the slam's thud lands on the buttons
    window.addEventListener('dinoblast:titleenter', () => {
      const go = () => { if (this.ctx && this.ctx.state === 'running' && this.buffers['sfx:titleslam']) this.play('titleslam'); };
      if (this.ctx && this.ctx.state !== 'running') { this._slamOnUnlock(); return; }
      if (this.buffers['sfx:titleslam']) go();
      else Promise.race([this.decoded?.['sfx:titleslam'], new Promise((r) => setTimeout(r, 700))]).then(go);
    });
    // set up now (paused until the first tap) so the title song decodes while the loading screen
    // is still compiling shaders, rather than after
    try { this.init(); } catch { /* no Web Audio: the game runs silent */ }
  }

  _decodeAll() {
    this.decoded = {};
    for (const [key, p] of Object.entries(this.raw)) {
      if (key.startsWith('music:')) continue; // music is decoded one track at a time, in _loadTrack
      this.decoded[key] = p.then((ab) => (ab ? this.ctx.decodeAudioData(ab) : null)).then((buf) => {
        if (!buf) return;
        this.buffers[key] = buf;
        // a track that was asked for before it finished loading starts now
        if (key === 'music:' + this.wanted && !this.track) this._startTrack(this.wanted);
      }).catch(() => {});
    }
  }

  /** Decode just this music track and release the others, so only one sits in memory. */
  _loadTrack(name) {
    for (const k of Object.keys(TRACKS)) if (k !== name) delete this.buffers['music:' + k];
    if (this.buffers['music:' + name] || this.loadingTrack === name) return;
    this.loadingTrack = name;
    if (name === 'title' && TITLE_EL) return; // streamed, see _startStream
    if (!this.raw['music:' + name]) this._get('music:' + name, TRACKS[name], 'high'); // asked for before its turn
    const p = this.raw['music:' + name];
    if (!p) return;
    // decoding consumes the bytes it is given, so hand it a copy and keep the download for next time
    const done = p.then((ab) => (ab ? this.ctx.decodeAudioData(ab.slice(0)) : null)).then((buf) => {
      if (this.loadingTrack === name) this.loadingTrack = null;
      if (!buf || (this.wanted && this.wanted !== name)) return; // changed track while it was decoding
      this.buffers['music:' + name] = buf;
      this.loopInfo = this.loopInfo || {};
      this.loopInfo[name] ||= this._loopInfo(buf); // measured now, not at the moment it starts
      if (this.wanted === name && !this.track) this._startTrack(name);
    }).catch(() => { if (this.loadingTrack === name) this.loadingTrack = null; });
  }

  init() {
    if (this.ctx) {
      // 'suspended' before the first tap; 'interrupted' on iPhone/iPad after a call, an alarm, the lock screen
      // or switching apps. Both need a resume from inside a tap.
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {});
      // the streamed title song can only start from inside a tap on phones
      if (this.track && this.track.stream && TITLE_EL.paused) TITLE_EL.play().catch(() => {});
      // older iOS only really starts web audio once something plays during a tap: one silent sample
      if (!this.primed && this.ctx.state !== 'closed') {
        this.primed = true;
        try { const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start(0); } catch { /* ignore */ }
      }
      return;
    }
    // iPhone/iPad (Safari 17+): play as a game/media app, so sound isn't muted by silent mode
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    // coming back to the game (another app, the lock screen): pick the sound back up
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    });
    // made before any tap: browsers start it paused; try to start it now (allowed on some), and
    // every tap retries (above) until it runs
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.3;
    this.music.connect(this.master);
    // echo on the lead for a bit of space
    this.echo = ctx.createDelay(1.0);
    this.echo.delayTime.value = 0.31;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.echo.connect(fb);
    fb.connect(this.echo);
    this.echo.connect(wet);
    wet.connect(this.music);
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // recorded music has its own level (the synth songs are much quieter by design)
    this.trackGain = ctx.createGain();
    this.trackGain.gain.value = 0.62;
    this.trackGain.connect(this.master);
    this._decodeAll();
    if (this.wanted) this.playMusic(this.wanted);
  }

  /** Play a recorded effect; returns false if it isn't loaded (the synth version plays instead). */
  _sample(name, p) {
    const spec = SAMPLES[name], buf = this.buffers['sfx:' + name];
    if (!spec || !buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 2 * spec[2] + (p.pitch || 0);
    const g = this.ctx.createGain();
    g.gain.value = spec[1] * (p.vol ?? 1);
    src.connect(g);
    g.connect(this.sfx);
    src.start();
    if (spec[3] && p.dur) { // stop with the attack: a quick fade at p.dur seconds
      const end = this.ctx.currentTime + p.dur;
      g.gain.setValueAtTime(g.gain.value, end);
      g.gain.linearRampToValueAtTime(0, end + 0.15);
      src.stop(end + 0.2);
    }
    return true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  // ---- primitives ------------------------------------------------------
  tone({ type = 'square', f = 440, f1 = 0, dur = 0.1, vol = 0.2, attack = 0.004, delay = 0, out = null, t0 = null }) {
    const ctx = this.ctx;
    const t = (t0 ?? ctx.currentTime) + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(out || this.sfx);
    osc.start(t);
    osc.stop(t + dur + 0.05);
    return g;
  }

  /**
   * A held, wobbling tone (for the hunter saucer): eases in, holds, eases out, with a tremolo (lfo Hz,
   * depth 0..1) on its volume and a vibrato (vib Hz, vibAmt Hz) on its pitch; f -> f1 over the whole sound.
   */
  hum({ type = 'sine', f = 110, f1 = 0, dur = 1, vol = 0.1, lfo = 0, depth = 0, vib = 0, vibAmt = 0, fadeIn = 0.15, fadeOut = 0.3, delay = 0 }) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + fadeIn);
    g.gain.setValueAtTime(vol, t + Math.max(fadeIn, dur - fadeOut));
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const stop = t + dur + 0.05, extra = [];
    if (lfo && depth) { // tremolo: wobble the volume
      const l = ctx.createOscillator(), lg = ctx.createGain(), wob = ctx.createGain();
      l.frequency.value = lfo; lg.gain.value = depth * 0.5; wob.gain.value = 1 - depth * 0.5;
      l.connect(lg); lg.connect(wob.gain); osc.connect(wob); wob.connect(g);
      l.start(t); l.stop(stop); extra.push(l);
    } else osc.connect(g);
    if (vib && vibAmt) { // vibrato: wobble the pitch
      const v = ctx.createOscillator(), vg = ctx.createGain();
      v.frequency.value = vib; vg.gain.value = vibAmt;
      v.connect(vg); vg.connect(osc.frequency);
      v.start(t); v.stop(stop);
    }
    g.connect(this.sfx);
    osc.start(t); osc.stop(stop);
  }

  noise({ dur = 0.2, vol = 0.3, f = 1000, f1 = 0, q = 1, type = 'bandpass', delay = 0, out = null, attack = 0.002, t0 = null }) {
    const ctx = this.ctx;
    const t = (t0 ?? ctx.currentTime) + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (f1) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl);
    fl.connect(g);
    g.connect(out || this.sfx);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.05);
  }

  /**
   * The rolling-egg rumble: one looping channel, faded in while any egg is rolling (v 0..1; more eggs
   * = a little louder). A low filtered rumble with a soft "thump-thump" as the lopsided egg turns.
   */
  setRoll(v) {
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    if (!this.roll) {
      if (v <= 0) return;
      const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      let l = 0; for (let i = 0; i < len; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; lp.Q.value = 0.9;
      const sub = ctx.createOscillator(); sub.type = 'triangle'; sub.frequency.value = 80;
      const subG = ctx.createGain(); subG.gain.value = 0.18;
      const body = ctx.createGain(); body.gain.value = 0;
      const am = ctx.createGain(); am.gain.value = 0.55;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 10.5; const lfoG = ctx.createGain(); lfoG.gain.value = 0.45;
      lfo.connect(lfoG); lfoG.connect(am.gain);
      src.connect(lp); lp.connect(body); sub.connect(subG); subG.connect(body); body.connect(am); am.connect(this.sfx);
      src.start(); sub.start(); lfo.start();
      this.roll = { body, lp, lfo, sub };
    }
    const r = this.roll, on = Math.max(0, Math.min(1, v));
    r.body.gain.setTargetAtTime(this.muted ? 0 : 0.26 * on, now, on > 0 ? 0.04 : 0.09);
    r.lp.frequency.setTargetAtTime(420 + 260 * on, now, 0.1);
  }

  // ---- sound effects ---------------------------------------------------
  play(name, p = {}) {
    haptic(name, p); // a short phone vibration on big moments (Android; Options switch)
    if (!this.ctx || this.muted) return;
    if (SAMPLES[name] && this._sample(name, p)) return;
    if (name in FALLBACK) { if (FALLBACK[name]) this.play(FALLBACK[name], p); return; }
    const T = (o) => this.tone(o);
    const N = (o) => this.noise(o);
    switch (name) {
      case 'step': // footsteps: a soft grass swish with a little thud, or a hollow wooden tap on the bridge
        if (p.wood) {
          T({ type: 'sine', f: 330 + (p.k || 0) * 25, f1: 300, dur: 0.09, vol: 0.05 });
          T({ type: 'triangle', f: 760 + (p.k || 0) * 40, dur: 0.04, vol: 0.016 });
          N({ type: 'bandpass', f: 1800, q: 2, dur: 0.025, vol: 0.025 });
          T({ type: 'sine', f: 95, f1: 70, dur: 0.08, vol: 0.04, delay: 0.005 });
        } else {
          N({ type: 'bandpass', f: 2600 + (p.k || 0) * 500, q: 0.8, dur: 0.06, vol: 0.04 });
          T({ type: 'sine', f: 140 + (p.k || 0) * 15, f1: 70, dur: 0.06, vol: 0.05 });
        }
        break;
      case 'tick': // the score tally counting up (u: 0..1 how far it has got)
        T({ type: 'square', f: 1100 + 700 * (p.u || 0), dur: 0.022, vol: 0.035, attack: 0.001 });
        break;
      case 'ding': // ...and the bell when it lands
        for (const [f, v, d] of [[1568, 0.12, 1.3], [2349, 0.055, 0.9], [3136, 0.035, 0.6], [4699, 0.015, 0.35]]) T({ type: 'sine', f, dur: d, vol: v, attack: 0.002 });
        T({ type: 'triangle', f: 784, dur: 0.5, vol: 0.05 });
        break;
      case 'pop': // a power-up or heart pops out: bubbly "bloop" and a sparkle
        T({ type: 'sine', f: 280, f1: 920, dur: 0.09, vol: 0.13, attack: 0.002 });
        T({ type: 'triangle', f: 560, f1: 1500, dur: 0.07, vol: 0.035, delay: 0.01 });
        for (let i = 0; i < 3; i++) T({ type: 'sine', f: 2600 + i * 700, dur: 0.12, vol: 0.02, delay: 0.07 + i * 0.035 });
        N({ type: 'bandpass', f: 3000, dur: 0.03, vol: 0.03 });
        break;
      case 'menutick': // moving between menu buttons
        T({ type: 'triangle', f: 1500, f1: 1250, dur: 0.035, vol: 0.045, attack: 0.001 });
        N({ type: 'highpass', f: 4000, dur: 0.012, vol: 0.02 });
        break;
      case 'jump':
        T({ type: 'square', f: 280, f1: 720, dur: 0.13, vol: 0.09 });
        T({ type: 'triangle', f: 140, f1: 360, dur: 0.13, vol: 0.14 });
        break;
      case 'land':
        N({ type: 'lowpass', f: 500, dur: 0.08, vol: 0.18 });
        break;
      case 'shoot':
        T({ type: 'sine', f: 950, f1: 320, dur: 0.09, vol: 0.26 });
        N({ type: 'highpass', f: 3000, dur: 0.04, vol: 0.08 });
        break;
      case 'hit':
        T({ type: 'square', f: 240 + (p.stage || 0) * 90, f1: 140, dur: 0.08, vol: 0.12 });
        N({ type: 'bandpass', f: 2200, dur: 0.06, vol: 0.18, q: 2 });
        break;
      case 'capture':
        [523, 659, 784, 1046, 1318].forEach((f, i) => T({ type: 'triangle', f, dur: 0.12, vol: 0.18, delay: i * 0.045 }));
        T({ type: 'sine', f: 2093, dur: 0.4, vol: 0.08, delay: 0.22 });
        break;
      case 'kick':
        T({ type: 'sine', f: 170, f1: 45, dur: 0.2, vol: 0.7 });
        N({ type: 'lowpass', f: 1200, f1: 120, dur: 0.16, vol: 0.5 });
        N({ type: 'bandpass', f: 400, f1: 2600, dur: 0.32, vol: 0.18, q: 0.8, delay: 0.02 });
        break;
      case 'bounce':
        T({ type: 'sine', f: 130, f1: 55, dur: 0.14, vol: 0.45 });
        N({ type: 'lowpass', f: 700, dur: 0.07, vol: 0.2 });
        break;
      case 'kill': {
        const c = Math.min(p.combo || 1, SCALE.length) - 1;
        N({ type: 'lowpass', f: 3200, f1: 180, dur: 0.45, vol: 0.45 });
        T({ type: 'sine', f: 110, f1: 40, dur: 0.35, vol: 0.5 });
        const f = mtof(76 + SCALE[c]);
        T({ type: 'square', f, dur: 0.2, vol: 0.12, delay: 0.03 });
        T({ type: 'triangle', f: f * 2, dur: 0.3, vol: 0.12, delay: 0.03 });
        T({ type: 'sine', f: f * 3, dur: 0.4, vol: 0.05, delay: 0.08 });
        break;
      }
      case 'coin':
        T({ type: 'square', f: 988, dur: 0.07, vol: 0.08 });
        T({ type: 'square', f: 1319, dur: 0.28, vol: 0.08, delay: 0.065 });
        break;
      case 'hurt':
        T({ type: 'sawtooth', f: 520, f1: 70, dur: 0.4, vol: 0.22 });
        N({ type: 'bandpass', f: 900, dur: 0.25, vol: 0.2 });
        break;
      case 'power':
        [0, 4, 7, 12, 16, 19, 24, 28].forEach((s, i) => T({ type: 'square', f: mtof(64 + s), dur: 0.1, vol: 0.08, delay: i * 0.04 }));
        break;
      case 'heal':
        [0, 7, 12, 19].forEach((s, i) => T({ type: 'triangle', f: mtof(72 + s), dur: 0.2, vol: 0.16, delay: i * 0.07 }));
        break;
      case 'clear':
        [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36], [79, 0.54], [84, 0.66]].forEach(([m, d]) => {
          T({ type: 'square', f: mtof(m), dur: 0.22, vol: 0.1, delay: d });
          T({ type: 'triangle', f: mtof(m - 12), dur: 0.22, vol: 0.14, delay: d });
        });
        T({ type: 'triangle', f: mtof(88), dur: 0.9, vol: 0.12, delay: 0.8 });
        break;
      case 'gameover':
        [72, 67, 64, 60, 55].forEach((m, i) => T({ type: 'triangle', f: mtof(m), dur: 0.35, vol: 0.18, delay: i * 0.22 }));
        break;
      case 'break':
        N({ type: 'highpass', f: 2500, dur: 0.28, vol: 0.35 });
        for (let i = 0; i < 6; i++) T({ type: 'square', f: 1200 + Math.random() * 1800, dur: 0.04, vol: 0.05, delay: Math.random() * 0.15 });
        break;
      case 'crack':
        N({ type: 'highpass', f: 3000, dur: 0.06, vol: 0.2 });
        T({ type: 'square', f: 1800 + Math.random() * 600, dur: 0.03, vol: 0.05 });
        break;
      case 'laser':
        T({ type: 'sawtooth', f: 1400, f1: 180, dur: 0.25, vol: 0.12 });
        break;
      case 'e4spin': // synth fallback if the e4 spin recording didn't load
      case 'charge':
        T({ type: 'sine', f: 180, f1: 900, dur: p.dur || 0.6, vol: 0.12 });
        T({ type: 'square', f: 90, f1: 450, dur: p.dur || 0.6, vol: 0.04 });
        break;
      case 'hunterbeam': { // 5.7: the hunter saucer firing, matched to the trailer: a sizzling blast with a zap that
        // whips up to ~3 kHz and falls back, settling into a ringing ~850 Hz tone as the beam holds
        N({ type: 'bandpass', f: 2600, dur: 1.5, vol: 0.2, q: 0.7, attack: 0.02 });
        N({ type: 'lowpass', f: 520, dur: 1.4, vol: 0.22, attack: 0.02 });
        this.hum({ type: 'triangle', f: 700, f1: 3200, dur: 0.42, vol: 0.13, fadeIn: 0.05, fadeOut: 0.02, delay: 0.38 });
        this.hum({ f: 3200, f1: 850, dur: 0.65, vol: 0.15, fadeIn: 0.02, fadeOut: 0.08, delay: 0.8 });
        this.hum({ f: 4000, f1: 1060, dur: 0.65, vol: 0.05, fadeIn: 0.02, fadeOut: 0.08, delay: 0.8 });
        this.hum({ f: 850, dur: 0.55, vol: 0.1, fadeIn: 0.05, fadeOut: 0.2, delay: 1.0 });
        this.hum({ f: 1000, dur: 0.35, vol: 0.05, fadeIn: 0.05, fadeOut: 0.15, delay: 1.2 });
        break;
      }
      case 'beam':
        N({ type: 'bandpass', f: 600, dur: 0.7, vol: 0.3, q: 3 });
        T({ type: 'sawtooth', f: 110, dur: 0.7, vol: 0.12 });
        break;
      case 'roar':
        // Boss 1's roar: a growling low sweep under a rough noise burst
        N({ type: 'lowpass', f: 900, f1: 260, dur: p.dur || 1.1, vol: 0.55, attack: 0.08 });
        T({ type: 'sawtooth', f: 110, f1: 62, dur: p.dur || 1.1, vol: 0.22, attack: 0.06 });
        T({ type: 'square', f: 55, f1: 40, dur: p.dur || 1.1, vol: 0.12, attack: 0.06 });
        break;
      case 'fireball':
        N({ type: 'bandpass', f: 1200, f1: 300, dur: 0.45, vol: 0.4, q: 1.2 });
        T({ type: 'sawtooth', f: 240, f1: 80, dur: 0.35, vol: 0.12 });
        break;
      case 'inhale':
        N({ type: 'bandpass', f: 300, f1: 1800, dur: p.dur || 2.5, vol: 0.32, q: 0.8, attack: 0.4 });
        break;
      case 'spit':
        T({ type: 'square', f: 520, f1: 160, dur: 0.16, vol: 0.14 });
        N({ type: 'bandpass', f: 1500, dur: 0.1, vol: 0.2, q: 2 });
        break;
      case 'bosshit':
        T({ type: 'square', f: 180, f1: 55, dur: 0.25, vol: 0.3 });
        N({ type: 'lowpass', f: 2000, f1: 200, dur: 0.3, vol: 0.4 });
        break;
      case 'explode':
        N({ type: 'lowpass', f: 1800, f1: 50, dur: p.dur || 1.2, vol: 0.8 });
        T({ type: 'sine', f: 90, f1: 28, dur: 0.9, vol: 0.7 });
        break;
      case 'select':
        T({ type: 'square', f: 660, dur: 0.06, vol: 0.1 });
        T({ type: 'square', f: 990, dur: 0.12, vol: 0.1, delay: 0.06 });
        break;
      case 'hurry':
        for (let i = 0; i < 4; i++) {
          T({ type: 'square', f: 880, dur: 0.12, vol: 0.1, delay: i * 0.3 });
          T({ type: 'square', f: 660, dur: 0.12, vol: 0.1, delay: i * 0.3 + 0.15 });
        }
        break;
      case 'teleout': // beamed up: a shimmer rising away
        T({ type: 'sine', f: 320, f1: 1700, dur: 0.75, vol: 0.12 });
        T({ type: 'triangle', f: 640, f1: 3400, dur: 0.6, vol: 0.05, delay: 0.12 });
        N({ type: 'bandpass', f: 700, f1: 6500, dur: 0.7, vol: 0.12, q: 2.2, attack: 0.2 });
        [76, 79, 83, 88].forEach((m, i) => T({ type: 'triangle', f: mtof(m), dur: 0.14, vol: 0.05, delay: 0.25 + i * 0.09 }));
        break;
      case 'telein': // beamed down: the shimmer falling in, then a soft landing thump
        T({ type: 'sine', f: 1800, f1: 380, dur: 0.45, vol: 0.12 });
        T({ type: 'triangle', f: 2600, f1: 760, dur: 0.38, vol: 0.05 });
        N({ type: 'bandpass', f: 6000, f1: 700, dur: 0.42, vol: 0.1, q: 2.2 });
        T({ type: 'sine', f: 170, f1: 60, dur: 0.16, vol: 0.32, delay: 0.42 });
        break
      case 'ready':
        T({ type: 'triangle', f: mtof(67), dur: 0.15, vol: 0.18 });
        break;
      case 'go': {
        // a whoosh rising into a bright brass-like stab, a punchy thump and a sparkle on top
        N({ type: 'bandpass', f: 400, f1: 5000, dur: 0.22, vol: 0.22, q: 1.4, attack: 0.15 });
        const t0 = 0.17;
        [67, 72, 76, 79].forEach((m, i) => {
          T({ type: 'sawtooth', f: mtof(m) * 0.997, dur: 0.55, vol: 0.05, delay: t0, attack: 0.012 });
          T({ type: 'sawtooth', f: mtof(m) * 1.003, dur: 0.55, vol: 0.05, delay: t0, attack: 0.012 });
          T({ type: 'triangle', f: mtof(m + 24), dur: 0.12, vol: 0.06, delay: t0 + 0.05 + i * 0.045 });
        });
        T({ type: 'sine', f: 180, f1: 45, dur: 0.3, vol: 0.6, delay: t0 });
        T({ type: 'square', f: mtof(55), f1: mtof(43), dur: 0.35, vol: 0.08, delay: t0 });
        N({ type: 'highpass', f: 6000, dur: 0.35, vol: 0.12, delay: t0 });
        break;
      }
      // ---- the hunter saucer delivering a boss (see Boss1._enter)
      case 'ufoin': { // the saucer swoops down into place: a classic flying-saucer warble and a whoosh
        const H = (o) => this.hum(o);
        H({ f: 1150, f1: 340, dur: 1.3, vol: 0.18, vib: 9, vibAmt: 55, fadeIn: 0.1, fadeOut: 0.35 });
        H({ type: 'triangle', f: 575, f1: 172, dur: 1.3, vol: 0.1, vib: 9, vibAmt: 28, fadeIn: 0.1, fadeOut: 0.35 });
        N({ type: 'bandpass', f: 3200, f1: 450, dur: 1.2, vol: 0.24, q: 1.5, attack: 0.3 });
        break;
      }
      case 'ufocharge': { // the beam powering up: a rising whine with ticks that speed up
        const d = p.dur || 0.5;
        this.hum({ type: 'square', f: 140, f1: 700, dur: d, vol: 0.07, fadeIn: 0.05, fadeOut: 0.05 });
        this.hum({ f: 420, f1: 2100, dur: d, vol: 0.14, fadeIn: 0.05, fadeOut: 0.05, vib: 18, vibAmt: 30 });
        // 9 ticks, each gap a bit shorter than the last (a fixed count: the gaps alone never add up to d)
        for (let i = 0, at = 0; i < 9; i++, at += d * 0.2 * Math.pow(0.8, i)) T({ type: 'square', f: 1600 + i * 120, dur: 0.025, vol: 0.1, delay: Math.min(at, d - 0.03) });
        break;
      }
      case 'tractor': { // the tractor beam: a deep throbbing hum for its whole length, digital chirps as the
        // boss is built block by block
        const d = p.dur || 2.9, scanAt = p.scanAt ?? 0.1, scan = p.scan ?? 2.6;
        this.hum({ type: 'sawtooth', f: 62, dur: d, vol: 0.12, lfo: 7, depth: 0.6, fadeIn: 0.12, fadeOut: 0.4 });
        this.hum({ f: 124, dur: d, vol: 0.18, lfo: 7, depth: 0.5, fadeIn: 0.12, fadeOut: 0.4 });
        this.hum({ f: 126.5, dur: d, vol: 0.14, fadeIn: 0.12, fadeOut: 0.4 }); // beats against the one above
        this.hum({ type: 'triangle', f: 880, f1: 1040, dur: d, vol: 0.05, lfo: 14, depth: 0.9, fadeIn: 0.3, fadeOut: 0.5 });
        N({ type: 'bandpass', f: 900, f1: 1300, dur: d, vol: 0.14, q: 7, attack: 0.15 });
        for (let at = scanAt; at < scanAt + scan; at += 0.07) {
          const k = (at - scanAt) / scan; // the chirps climb as it fills in
          T({ type: Math.random() < 0.5 ? 'square' : 'triangle', f: 900 + k * 1500 + Math.random() * 900, dur: 0.035, vol: 0.044 + k * 0.02, delay: at });
        }
        break;
      }
      case 'materialize': // the boss turns solid: a heavy boom with a shimmer on top (the roar follows)
        T({ type: 'sine', f: 120, f1: 38, dur: 0.75, vol: 0.5 });
        N({ type: 'lowpass', f: 1600, f1: 160, dur: 0.6, vol: 0.32 });
        [72, 79, 84, 91].forEach((m, i) => T({ type: 'triangle', f: mtof(m), dur: 0.35, vol: 0.05, delay: 0.03 + i * 0.05 }));
        break;
      case 'ufoout': // the saucer zooms off
        this.hum({ f: 300, f1: 1700, dur: 0.65, vol: 0.176, vib: 11, vibAmt: 40, fadeIn: 0.05, fadeOut: 0.3 });
        N({ type: 'bandpass', f: 500, f1: 4500, dur: 0.6, vol: 0.264, q: 1.2, attack: 0.05 });
        break
      case 'teleport':
        T({ type: 'sine', f: 300, f1: 1800, dur: 0.35, vol: 0.07 });
        T({ type: 'triangle', f: 1200, f1: 2400, dur: 0.25, vol: 0.04, delay: 0.1 });
        break;
      case 'whee':
        T({ type: 'triangle', f: 400, f1: 1300, dur: 0.3, vol: 0.18 });
        break;
      case 'push':
        N({ type: 'lowpass', f: 300, dur: 0.05, vol: 0.06 });
        break;
      case 'wobble':
        T({ type: 'sine', f: 300 + Math.random() * 80, f1: 220, dur: 0.08, vol: 0.08 });
        break;
      case 'ko':
        T({ type: 'sine', f: 2200, f1: 3200, dur: 0.25, vol: 0.08 });
        T({ type: 'triangle', f: 1600, dur: 0.4, vol: 0.06, delay: 0.05 });
        break;
      case 'e2charge': { // the e2 robot powering up: an energy whoosh sucking in, with a soft rising tone
        const d = p.dur || 0.5;
        N({ type: 'bandpass', f: 350, f1: 3200, dur: d, vol: 0.45, q: 4, attack: d * 0.7 });
        T({ type: 'sine', f: 180, f1: 760, dur: d, vol: 0.12, attack: d * 0.6 });
        break;
      }
      case 'e2shot': { // the e2 cannon: a classic laser pew (slightly different pitch each shot)
        const r = 1 + (Math.random() - 0.5) * 0.1;
        T({ type: 'sine', f: 2300 * r, f1: 280 * r, dur: 0.15, vol: 0.32 });
        T({ type: 'square', f: 1150 * r, f1: 140 * r, dur: 0.15, vol: 0.05 });
        N({ type: 'highpass', f: 4000, dur: 0.03, vol: 0.06 });
        break;
      }
      case 'plasma':
        T({ type: 'sawtooth', f: 600, f1: 250, dur: 0.18, vol: 0.08 });
        T({ type: 'sine', f: 1200, f1: 400, dur: 0.18, vol: 0.08 });
        break;
      case 'erupt':
        N({ type: 'lowpass', f: 300, f1: 80, dur: 1.4, vol: 0.25, attack: 0.1 });
        break;
      case 'goldchime': { // all three golden eggs: a glittering glockenspiel run up into a ringing, sparkling chord
        const ctx = this.ctx, D = p.delay || 0;
        const bus = ctx.createGain(); bus.connect(this.sfx);
        // a short shimmering echo so the bells hang in the air
        const dl = ctx.createDelay(0.5), fb = ctx.createGain(), wet = ctx.createGain();
        dl.delayTime.value = 0.16; fb.gain.value = 0.38; wet.gain.value = 0.32;
        bus.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(this.sfx);
        // a bell: a sine with the slightly out-of-tune overtones of a glockenspiel bar
        const bell = (m, d, v, len) => {
          const f = mtof(m);
          for (const [r, a, l] of [[1, 1, 1], [2.76, 0.3, 0.42], [5.4, 0.11, 0.24], [8.93, 0.045, 0.12]]) {
            T({ type: 'sine', f: f * r, dur: len * l, vol: v * a, attack: 0.0025, delay: D + d, out: bus });
          }
        };
        [84, 88, 91, 96, 100, 103].forEach((m, i) => bell(m, i * 0.062, 0.085, 0.8)); // the run up
        [96, 100, 103, 108].forEach((m, i) => bell(m, 0.42 + i * 0.014, 0.07, 2.4));   // the ringing chord
        T({ type: 'triangle', f: mtof(72), dur: 1.8, vol: 0.05, attack: 0.02, delay: D + 0.42, out: bus }); // warm floor
        for (let k = 0; k < 8; k++) N({ dur: 0.07, vol: 0.022, f: 6500 + 4000 * Math.random(), q: 9, delay: D + 0.45 + k * 0.1 + Math.random() * 0.04, out: bus }); // twinkles
        setTimeout(() => { try { bus.disconnect(); dl.disconnect(); wet.disconnect(); } catch { /* gone */ } }, (D + 5) * 1000);
        break;
      }
      case 'extralife':
        [0, 4, 7, 12, 7, 12, 16, 24].forEach((s, i) => T({ type: 'square', f: mtof(72 + s), dur: 0.12, vol: 0.09, delay: i * 0.08 }));
        break;
    }
  }

  // ---- music -----------------------------------------------------------
  playMusic(name) {
    this.wanted = name;
    if (!this.ctx) return;
    if (TRACKS[name]) {
      if (this.trackName === name && this.track) return;
      this.stopMusic();
      this.wanted = name;
      if (name === 'title' && TITLE_EL) { this._startStream(); return; }
      if (this.buffers['music:' + name]) { this._startTrack(name); return; }
      // not decoded yet: it starts as soon as it is
      this._loadTrack(name);
      return;
    }
    if (this.song === SONGS[name]) return;
    this.stopMusic();
    this.song = SONGS[name];
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this._schedule(), 25);
  }

  /**
   * Where the song really starts and where its closing tail begins.
   * The files have a little silence at the front and a fade or ring-out at the end,
   * so looping the whole file leaves a gap and a volume dip. We skip the silence and
   * start the next pass as the tail begins, letting the tail fade out underneath it.
   */
  _loopInfo(buf) {
    const d = buf.getChannelData(0), sr = buf.sampleRate, n = d.length;
    let first = 0;
    while (first < n && Math.abs(d[first]) < 0.003) first++;
    // the song's normal loudness (sampled every 7th sample for speed)
    let sum = 0, cnt = 0;
    for (let i = first; i < n; i += 7) { sum += d[i] * d[i]; cnt++; }
    const body = Math.sqrt(sum / Math.max(1, cnt));
    // walk back from the end in 50 ms steps until it is within 12 dB of that loudness
    const w = Math.round(sr * 0.05), floor = body * 0.25;
    let tail = n;
    for (let e = n; e - w > first; e -= w) {
      let q = 0;
      for (let i = e - w; i < e; i++) q += d[i] * d[i];
      if (Math.sqrt(q / w) >= floor) { tail = e; break; }
    }
    const start = first / sr, end = n / sr;
    // overlap 0.25 to 2 s, so even a hard cut gets a short crossfade
    const fade = Math.min(2, Math.max(0.25, end - tail / sr));
    return { start, end, fade };
  }

  _startTrack(name) {
    const buf = this.buffers['music:' + name];
    if (!buf || !this.ctx) return;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    // a quick fade-in (a long exponential one sounded like the song starting late)
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.18);
    g.connect(this.trackGain);
    this.loopInfo = this.loopInfo || {};
    const info = this.loopInfo[name] || (this.loopInfo[name] = this._loopInfo(buf));
    this.track = { g, buf, info, srcs: new Set(), next: t + 0.02 };
    this.trackName = name;
    this._trackTick();
    clearInterval(this.trackTimer);
    this.trackTimer = setInterval(() => this._trackTick(), 250);
  }

  /** Queue the next pass of the song a little ahead of time. */
  _trackTick() {
    const tr = this.track;
    if (!tr || !this.ctx) return;
    // a 3 s look-ahead also covers a phone throttling timers to once a second
    while (tr.next < this.ctx.currentTime + 3) {
      const { start, end, fade } = tr.info, len = end - start, at = tr.next;
      const src = this.ctx.createBufferSource();
      src.buffer = tr.buf;
      const pg = this.ctx.createGain();
      // a 15 ms fade-in so the downbeat never clicks
      pg.gain.setValueAtTime(0, at);
      pg.gain.linearRampToValueAtTime(1, at + 0.015);
      // the old pass fades away under the new one
      pg.gain.setValueAtTime(1, at + len - fade);
      pg.gain.linearRampToValueAtTime(0, at + len);
      src.connect(pg); pg.connect(tr.g);
      src.start(at, start);
      src.stop(at + len + 0.05);
      tr.srcs.add(src);
      src.onended = () => { tr.srcs.delete(src); pg.disconnect(); };
      tr.next = at + len - fade;
    }
  }

  _slamOnUnlock() {
    if (this.slamWait || !this.ctx) return;
    this.slamWait = true;
    const ctx = this.ctx;
    const onState = () => {
      if (ctx.state !== 'running') return;
      ctx.removeEventListener('statechange', onState);
      this.slamWait = false;
      // a moment later, so a tap that started the game has already hidden the title
      setTimeout(() => {
        const t = document.getElementById('title');
        if (t && !t.classList.contains('hidden') && this.trackName === 'title') window.dispatchEvent(new Event('dinoblast:titlereplay'));
      }, 250);
    };
    ctx.addEventListener('statechange', onState);
  }

  /** The title song, streamed: routed through the same volume and mute as the other songs. */
  _startStream() {
    const ctx = this.ctx, el = TITLE_EL;
    if (!this.streamGain) {
      this.streamGain = ctx.createGain();
      this.streamGain.connect(this.trackGain);
      try { ctx.createMediaElementSource(el).connect(this.streamGain); } catch { /* plays unrouted */ }
    }
    const g = this.streamGain.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(1, t + 0.18);
    clearTimeout(this.streamStop);
    try { el.currentTime = 0; } catch { /* not loaded yet: starts from the top anyway */ }
    el.play().catch(() => {}); // refused until the first tap; init() tries again then
    this.track = { stream: true, g: this.streamGain, srcs: new Set() };
    this.trackName = 'title';
  }

  stopMusic() {
    if (this.track && this.track.stream) {
      const g = this.streamGain.gain, t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + 0.45);
      this.streamStop = setTimeout(() => TITLE_EL.pause(), 500);
      this.track = null; this.trackName = null; this.wanted = null;
      return;
    }
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.song = null;
    this.wanted = null;
    if (this.track && this.ctx) {
      const { srcs, g } = this.track, t = this.ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      for (const src of srcs) { try { src.stop(t + 0.55); } catch (e) { /* already stopping */ } }
    }
    clearInterval(this.trackTimer);
    this.trackTimer = null;
    this.track = null;
    this.trackName = null;
  }

  _schedule() {
    const s = this.song;
    if (!s || !this.ctx) return;
    const spb = 60 / s.bpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.15) {
      this._step(this.step, this.nextTime, spb);
      this.nextTime += spb;
      this.step = (this.step + 1) % s.lead.length;
    }
  }

  _step(step, t, spb) {
    const s = this.song;
    const out = this.music;
    const i = step % 16;
    const bar = Math.floor(step / 16) % s.chords.length;
    const chord = s.chords[bar];
    const soft = !!s.soft;
    // drums
    if (!soft) {
      if (i % 4 === 0 || (s.driving && i === 10)) this.tone({ type: 'sine', f: 160, f1: 42, dur: 0.14, vol: 0.55, out, t0: t });
      if (i === 4 || i === 12) {
        this.noise({ type: 'bandpass', f: 1900, dur: 0.12, vol: 0.22, out, t0: t, q: 0.8 });
        this.tone({ type: 'triangle', f: 210, f1: 140, dur: 0.08, vol: 0.12, out, t0: t });
      }
      if (i % 2 === 1 || s.driving) this.noise({ type: 'highpass', f: 8000, dur: 0.03, vol: i % 2 ? 0.07 : 0.04, out, t0: t });
    } else if (i === 0) {
      this.tone({ type: 'sine', f: 120, f1: 50, dur: 0.2, vol: 0.3, out, t0: t });
    }
    // bass
    if (i % 2 === 0 || s.driving) {
      const oct = (i % 4 === 2) ? 12 : 0;
      this.tone({ type: 'triangle', f: mtof(chord[0] - 24 + oct), dur: spb * 1.8, vol: soft ? 0.18 : 0.28, out, t0: t });
    }
    // arpeggio
    if (!soft || i % 2 === 0) {
      const n = chord[i % 3] + 12 + (i % 6 === 5 ? 12 : 0);
      this.tone({ type: 'square', f: mtof(n), dur: spb * 0.8, vol: soft ? 0.018 : 0.026, out, t0: t });
    }
    // lead
    const m = s.lead[step];
    if (m) {
      const g1 = this.tone({ type: 'square', f: mtof(m), dur: spb * 2.6, vol: soft ? 0.05 : 0.065, out, t0: t, attack: 0.01 });
      g1.connect(this.echo);
      this.tone({ type: 'triangle', f: mtof(m - 12), dur: spb * 2.6, vol: 0.05, out, t0: t });
    }
  }
}
