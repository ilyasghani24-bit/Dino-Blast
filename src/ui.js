// Dino Blast menu look: stone-tile lettering, the loading screen's progress bar and tips.

const $ = (id) => document.getElementById(id);

// letter colours cycle like the painted LOADING / DINO BLAST titles
const COLORS = ['orange', 'yellow', 'green', 'blue', 'purple', 'red'];

/** Writes text as chunky stone-tile letters, each tile its own colour and slight tilt. */
export function stoneText(el, text, start = 0, colors = COLORS) {
  if (!el) return;
  el.classList.add('stone-word');
  el.setAttribute('aria-label', text);
  el.innerHTML = '';
  let i = start;
  for (const word of String(text).split(' ')) {
    const w = document.createElement('span');
    w.className = 'sw';
    w.setAttribute('aria-hidden', 'true');
    for (const ch of word) {
      const s = document.createElement('span');
      const letter = /[A-Za-z0-9]/.test(ch);
      s.className = 'st ' + (letter ? colors[i++ % colors.length] : 'cream');
      // a small deterministic wobble per letter, like hand-placed tiles
      const r = Math.sin(i * 12.9898 + ch.charCodeAt(0)) * 43758.5453;
      const f = r - Math.floor(r);
      s.style.setProperty('--r', `${((f - 0.5) * 8).toFixed(1)}deg`);
      s.style.setProperty('--y', `${((((f * 7) % 1) - 0.5) * 0.08).toFixed(3)}em`);
      // three stacked copies: drop shadow, dark outline, stone fill (no CSS filters, so it stays cheap over the game)
      for (const k of ['sh', 'o', 'f']) { const l = document.createElement('span'); l.className = k; l.textContent = ch; s.appendChild(l); }
      w.appendChild(s);
    }
    el.appendChild(w);
    el.appendChild(document.createTextNode(' '));
  }
}

const TIPS = [
  // the story
  'Aliens have landed in the age of the dinosaurs, and only one little purple dino is fighting back!',
  'The invaders came for the jungle. They didn\'t count on a dino with an endless supply of eggs.',
  'Something huge is waiting at the end of Jungle Dawn. The aliens call it GORGO.',
  // how to play
  'Throw eggs at an alien to trap it, then throw at the full egg to HIT it rolling!',
  'A rolling egg flattens every alien in its path. Each extra alien in one roll doubles the points!',
  'Roll an egg into another trapped egg and that one rolls too: a CHAIN!',
  'Stand still and hold DOWN (or DOWN + JUMP) to drop through a ledge.',
  'Hold THROW to keep the eggs coming.',
  'An egg stuck against the wall? Hit it again and it hops back out.',
  // the aliens
  'When the red alien starts to spin, your eggs bounce off. Wait until it slows down and gets dizzy, then egg it and HIT it!',
  'Thrown eggs can\'t hurt GORGO. Wait for it to spit out aliens, trap them and roll them into GORGO!',
  // rewards
  'You have three hearts. Grab a heart when you\'re hurt to fill one back up!',
  'You can hold up to 3 lives. Lost one? Earn it back every 100,000 points or every 200 coins.',
  'Potions give you SPEED, MEGA EGGS, RAPID throws or SLOW-MO. Slow-Mo ends when the level does.',
];

/**
 * The loading screen's bar. Real progress comes in as checkpoints; between them the bar
 * creeps toward the next checkpoint so it never looks frozen, and it only ever moves forward.
 */
export class LoadingScreen {
  constructor() {
    this.el = $('loading');
    this.fill = $('load-fill');
    this.pct = $('load-pct');
    this.tip = $('load-tip');
    // carry on from where the CSS pre-fill (shown while the code downloads) got to
    const start = this.fill && this.fill.parentElement.clientWidth ? this.fill.getBoundingClientRect().width / this.fill.parentElement.getBoundingClientRect().width : 0;
    this.fill?.classList.add('live');
    this.shown = this.target = Math.min(0.35, start || 0); this.cap = Math.max(0.15, this.shown);
    this.tipI = Math.floor(Math.random() * TIPS.length);
    this._showTip();
    this._tipTimer = setInterval(() => this._nextTip(), 3600);
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  /** Move forward to `v` (0..1); `cap` is how far the bar may creep while waiting for the next step. */
  set(v, cap = v) {
    this.target = Math.max(this.target, Math.min(1, v));
    this.cap = Math.max(this.cap, cap, this.target);
  }

  _showTip() { if (this.tip) this.tip.textContent = TIPS[this.tipI % TIPS.length]; }
  _nextTip() {
    if (!this.tip) return;
    // swap the text and fade it in (one step, so a busy main thread can't leave it blank)
    this.tipI++;
    this._showTip();
    this.tip.classList.remove('in'); void this.tip.offsetWidth; this.tip.classList.add('in');
  }

  _tick(now) {
    // time based, so a busy main thread (shader compiles) can't stall the bar
    const dt = Math.min(0.5, ((now - (this._last ?? now)) || 16) / 1000);
    this._last = now;
    if (this.target < this.cap) this.target += (this.cap - this.target) * (1 - Math.exp(-dt * 0.25));
    this.shown += (this.target - this.shown) * (1 - Math.exp(-dt * (this.target >= 1 ? 9 : 6)));
    if (this.target - this.shown < 0.002) this.shown = this.target;
    const p = Math.min(1, this.shown);
    if (this.fill) this.fill.style.width = `${(p * 100).toFixed(1)}%`;
    if (this.pct) this.pct.textContent = `${Math.floor(p * 100)}%`;
    if (!this.done) this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  /** Fill the bar to 100%, then fade the screen out. */
  finish() {
    this.set(1);
    return new Promise((resolve) => {
      const wait = () => {
        if (this.shown >= 0.999) {
          setTimeout(() => {
            this.done = true;
            clearInterval(this._tipTimer);
            this.el.classList.add('fade');
            setTimeout(() => { this.el.classList.add('hidden'); resolve(); }, 450);
          }, 250);
        } else requestAnimationFrame(wait);
      };
      wait();
    });
  }
}

/**
 * Title art life: twinkles in the sky, pollen drifting up from the jungle floor and leaves falling
 * from the trees in the top corners. Placed in percentages of the picture (see .ta-box).
 */
/**
 * Where the live bits sit on the title painting (assets/ui/title.webp, 2576x1154), in percent of
 * the picture: [left, top, width, height]. Set here rather than in the page markup so a new
 * painting only needs this table updating. null = that effect isn't in this painting.
 */
const TITLE_LAYOUT = {
  '.ta-logo': [35.3, 3.5, 29.9, 57],
  '#start-btn': [43.2, 62.6, 15.6, 10.4],
  '#title-settings-btn': [42.8, 73.6, 16.2, 9.6],
  '.ta-volcano': [21, 8, 10, 14],
  '.ta-eggglow': [17, 36, 8.5, 22],
  '.ta-beam:not(.small)': null,
  '.ta-beam.small': null,
  '.ta-jet': null,
};
/** New for this painting: the saucer's light and the green swirl lifting the alien. */
const TITLE_EXTRA = [
  ['ta-fx ta-ufolight', [68.5, 16.5, 12, 11]],
  ['ta-fx ta-swirl', [63, 24, 24, 50]],
];

function titleLayout() {
  const scene = document.querySelector('.ta-scene');
  if (!scene || scene.dataset.layout) return;
  scene.dataset.layout = '2';
  const place = (el, r) => ['--l', '--t', '--w', '--h'].forEach((k, i) => el.style.setProperty(k, r[i]));
  for (const [sel, r] of Object.entries(TITLE_LAYOUT)) {
    for (const el of scene.querySelectorAll(sel)) r ? place(el, r) : el.remove();
  }
  const before = scene.querySelector('.ta-logo');
  for (const [cls, r] of TITLE_EXTRA) {
    const d = document.createElement('div');
    d.className = cls; place(d, r);
    scene.insertBefore(d, before);
  }
}

function titleSparkles() {
  titleLayout();
  const root = document.querySelector('.ta-sparkles');
  if (!root || root.childElementCount) return;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const add = (cls, x, y, d, delay) => {
    const i = document.createElement('i');
    i.className = cls;
    i.style.left = `${x}%`; i.style.top = `${y}%`;
    i.style.setProperty('--d', `${d}s`);
    i.style.animationDelay = `${-delay}s`;
    root.appendChild(i);
  };
  // twinkles: the sky either side of the logo, the saucer, the eggs, the swirl and the stone buttons
  const stars = [[22, 8], [31, 4], [37, 11], [58, 3], [63, 9], [86, 6], [90, 19], [76, 2], [61, 21], [66, 38], [85, 55], [42, 64], [59, 68], [41, 80], [24, 41]];
  stars.forEach(([x, y], k) => add('tw', x, y, 1.8 + rnd() * 2.2, rnd() * 4 + k * 0.3));
  // pollen from the jungle floor
  for (let k = 0; k < 16; k++) add('pl', rnd() * 100, 70 + rnd() * 30, 10 + rnd() * 9, rnd() * 18);
  // leaves from the trees top left and top right
  for (let k = 0; k < 7; k++) {
    const left = k % 2 === 0;
    add('lf', left ? rnd() * 24 : 82 + rnd() * 16, -4 + rnd() * 8, 9 + rnd() * 6, rnd() * 14);
  }
}

/** Replay the title's arrival (a quick settle-in of the picture). */
export function titleEnter() {
  const t = $('title');
  if (!t) return;
  t.classList.remove('ta-enter'); void t.offsetWidth; t.classList.add('ta-enter');
  // the arrival sound (engine/audio.js); while the egg is up, its breaking plays it instead
  if (!t.classList.contains('gate')) window.dispatchEvent(new Event('dinoblast:titleenter'));
}

/**
 * The first time the title shows, a big purple egg sits where ARCADE and OPTIONS will be, wobbling
 * like it's about to hatch, over "TAP TO START". A tap anywhere (or Enter/Space) cracks it open:
 * the halves fly apart, shell bits scatter, and the buttons pop out with the stone slam. That first
 * tap also switches the sound on (browsers keep it off until one). Later visits skip the egg.
 * Placed in the title picture's own percentages, like the rest of the title (see TITLE_LAYOUT).
 */
// the egg in the middle of a dark screen (the whole title, buttons included, waits behind the dark)
const GATE = { glow: [31, 10, 38, 74], egg: [41.48, 24, 17.04, 42], tap: [25, 70.5, 50, 8.5] };
const CRACK = [[0, 53], [12, 47], [24, 55], [37, 46], [50, 56], [63, 46], [76, 55], [88, 47], [100, 52]];

function titleGate() {
  const title = $('title'), scene = document.querySelector('.ta-scene');
  if (!title || !scene || title.dataset.gate) return;
  title.dataset.gate = '1';
  title.classList.add('gate');
  const g = document.createElement('div');
  g.className = 'ta-gate';
  g.innerHTML = '<div class="ta-cover"></div><div class="ta-gateglow"></div>'
    + '<div class="ta-egg"><div class="ta-egg-shadow"></div><div class="ta-egg-half top"></div><div class="ta-egg-half bot"></div></div>'
    + '<div class="ta-tap"></div>';
  const place = (el, r) => ['--l', '--t', '--w', '--h'].forEach((k, i) => el.style.setProperty(k, r[i]));
  for (const k of Object.keys(GATE)) place(g.querySelector('.ta-' + (k === 'glow' ? 'gateglow' : k)), GATE[k]);
  const crack = CRACK.map(([x, y]) => `${x}% ${y}%`).join(', ');
  g.querySelector('.top').style.clipPath = `polygon(0 0, 100% 0, ${[...CRACK].reverse().map(([x, y]) => `${x}% ${y}%`).join(', ')})`;
  g.querySelector('.bot').style.clipPath = `polygon(${crack}, 100% 100%, 0 100%)`;
  scene.appendChild(g);
  stoneText(g.querySelector('.ta-tap'), 'TAP TO START');

  let opened = false;
  const open = () => {
    if (opened || !title.classList.contains('gate')) return;
    opened = true;
    window.dispatchEvent(new Event('dinoblast:eggbreak')); // the crack and the slam (engine/audio.js)
    g.classList.add('break');
    // the rest of the title arrives out of the flash: backdrop, hero, alien, UFO and logo
    setTimeout(titleEnter, 200);
    title.classList.add('gate-open');
    // shell bits from along the crack
    const egg = g.querySelector('.ta-egg');
    for (let i = 0; i < 12; i++) {
      const s = document.createElement('i');
      s.className = 'ta-shard';
      const x = 8 + Math.random() * 84, y = 44 + Math.random() * 14, sz = 7 + Math.random() * 9;
      s.style.cssText = `left:${x}%;top:${y}%;width:${sz}%;height:${sz * 0.85}%;clip-path:polygon(${Math.random() * 40}% 0,100% ${Math.random() * 50}%,${50 + Math.random() * 50}% 100%,0 ${50 + Math.random() * 50}%)`;
      egg.appendChild(s);
      const a = Math.atan2(y - 52, x - 50) + (Math.random() - 0.5) * 1.2, d = 160 + Math.random() * 220;
      s.animate([
        { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}%, ${Math.sin(a) * d - 120}%) rotate(${(Math.random() - 0.5) * 720}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${Math.cos(a) * d * 1.3}%, ${Math.sin(a) * d * 1.3 + 140}%) rotate(${(Math.random() - 0.5) * 900}deg)`, opacity: 0 },
      ], { duration: 950 + Math.random() * 350, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'forwards' });
    }
    // the buttons can't be pressed by the same tap (they pop up under the finger)
    setTimeout(() => { title.classList.remove('gate', 'gate-open'); g.remove(); }, 2200);
  };
  title.addEventListener('pointerdown', open);
  titleGate.open = open;
}

/** One-off page setup: stone titles, Enter/Space to start from the title screen. */
export function initMenus() {
  titleGate();
  // sound just came on (the first tap) while the title is up: replay its arrival, with the slam
  window.addEventListener('dinoblast:titlereplay', () => { if (!$('title').dataset.gate) titleEnter(); }); // the egg's break does it
  titleSparkles();
  // the level picker on the title folds into one corner chip
  const ss = $('stage-select');
  if (ss && !ss.querySelector('.ss-toggle')) {
    const tg = document.createElement('button');
    tg.className = 'chip ss-toggle'; tg.textContent = 'LEVELS ▸'; tg.type = 'button';
    // the picker is hidden in the corner: a mouse over the corner shows it; on touch the first tap there
    // shows it for a few seconds and a second tap opens it
    let peekT = 0;
    const peek = () => { ss.classList.add('peek'); clearTimeout(peekT); peekT = setTimeout(() => ss.classList.remove('peek'), 4000); };
    const hoverable = matchMedia('(hover: hover) and (pointer: fine)').matches;
    tg.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!hoverable && !ss.classList.contains('peek') && !ss.classList.contains('open')) { peek(); return; }
      const o = ss.classList.toggle('open'); tg.textContent = o ? '✕' : 'LEVELS ▸';
      if (!o) peek();
    });
    ss.addEventListener('pointerdown', (e) => { if (e.target === ss) peek(); }); // a tap in the corner around the chip
    ss.appendChild(tg);
  }
  // the title comes in whenever it is unhidden (after loading, after a game, back from the editor)
  const tt = $('title');
  if (tt) {
    let shown = !tt.classList.contains('hidden');
    new MutationObserver(() => {
      const now = !tt.classList.contains('hidden');
      if (!now && tt.classList.contains('gate')) { tt.classList.remove('gate', 'gate-open'); document.querySelector('.ta-gate')?.remove(); }
      if (now && !shown) titleEnter();
      shown = now;
    }).observe(tt, { attributes: true, attributeFilter: ['class'] });
  }
  // ...and the first time, as the loading screen fades away from in front of it
  const ld = $('loading');
  if (ld) {
    const mo = new MutationObserver(() => { if (ld.classList.contains('fade')) { mo.disconnect(); titleEnter(); } });
    mo.observe(ld, { attributes: true, attributeFilter: ['class'] });
  }
  for (const el of document.querySelectorAll('[data-stone]')) stoneText(el, el.dataset.stone, Number(el.dataset.stoneStart || 0), el.dataset.stoneColors ? el.dataset.stoneColors.split(',') : COLORS);
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const visible = (id) => !$(id).classList.contains('hidden');
    if (visible('title') && !visible('loading') && !visible('settings') && document.activeElement?.tagName !== 'BUTTON') {
      e.preventDefault();
      if ($('title').classList.contains('gate')) { titleGate.open?.(); return; } // first: crack the egg
      $('start-btn').click();
    }
  });
}
