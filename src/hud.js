import { POWER_INFO, POWER_ICON, POWER_TIME } from './entities/player.js';
import { stoneText } from './ui.js';
import { eggRating } from './goldeggs.js';

// combo plaques by chain length (painted art, numbered 1-6)
const COMBO_ART = ['nice', 'nice', 'super', 'wow', 'awesome', 'epic', 'dinomite'].map((k) => `assets/ui/combo_${k}.webp`);
for (const src of new Set(COMBO_ART)) { const i = new Image(); i.src = src; }

const $ = (id) => document.getElementById(id);

const EGG = 'assets/ui/golden_egg.webp';

/** The golden-egg bits are built here (so each copy's own index.html stays untouched): they take the
 *  place of the old captured-egg counter in the top bar, and a result row sits under the banner. */
// ?trailer: recording mode for gameplay footage. The touch buttons still work but are invisible, and the HUD,
// banners, combo plaques, score pop-ups and GPU warning are hidden. The golden-egg result still shows.
// Combine with ?stage=N to start on a stage (2 = 1-1 ... 9 = 1-8, 10 = GORGO).
if (new URLSearchParams(location.search).has('trailer')) document.documentElement.classList.add('trailer');

function buildGoldEggs() {
  if (!$('gold-eggs')) {
    const box = document.createElement('div');
    box.id = 'gold-eggs';
    box.className = 'counter stone-panel gold-eggs hidden';
    box.innerHTML = `<img src="${EGG}" alt=""><img src="${EGG}" alt=""><img src="${EGG}" alt=""><span class="ge-count">0/0</span>`;
    const old = $('eggs')?.closest('.counter');
    if (old) old.replaceWith(box);
    else $('pause-btn')?.before(box);
  }
  if (!$('egg-result')) {
    const r = document.createElement('div');
    r.id = 'egg-result';
    r.className = 'egg-result hidden';
    // three slots: a grey stone egg in each, a golden one that slams in on top when it's earned
    const slot = `<div class="er-slot"><img class="er-empty" src="${EGG}" alt=""><img class="er-gold" src="${EGG}" alt=""><i class="er-burst"></i><i class="er-rays"></i></div>`;
    r.innerHTML = `<div class="er-eggs">${slot}${slot}${slot}</div><div class="er-text"></div>`;
    $('banner').before(r);
  }
}

export class HUD {
  constructor() {
    buildGoldEggs();
    this.el = {
      hud: $('hud'), score: $('score'), lives: $('lives'), hearts: $('hearts'), coins: $('coins'), goldEggs: $('gold-eggs'), eggResult: $('egg-result'),
      powerups: $('powerups'), bossBar: $('boss-bar'), bossFill: $('boss-fill'), bossLag: $('boss-lag'),
      banner: $('banner'), bannerMain: $('banner-main'), bannerSub: $('banner-sub'), combo: $('combo'),
      portrait: $('portrait-img'), coinImg: $('coin-img'),
    };
    this.heartIcon = '';
    this.bannerTimer = null;
    this.comboTimer = null;
    this.shown = 0;
    this.target = 0;
  }

  setIcons({ portrait, coin, egg, heart }) {
    this.el.portrait.src = portrait;
    this.el.coinImg.src = coin;
    this.heartIcon = heart;
  }

  show(b) { this.el.hud.classList.toggle('hidden', !b); }

  score(n) {
    this.target = n;
    this.el.score.classList.add('bump');
    clearTimeout(this._sb);
    this._sb = setTimeout(() => this.el.score.classList.remove('bump'), 90);
  }

  /** Rolling score counter, called every frame. */
  tick(dt) {
    if (this.shown !== this.target) {
      const diff = this.target - this.shown;
      this.shown += Math.sign(diff) * Math.max(1, Math.ceil(Math.abs(diff) * Math.min(1, dt * 12)));
      if ((diff > 0 && this.shown > this.target) || (diff < 0 && this.shown < this.target)) this.shown = this.target;
      this.el.score.textContent = String(this.shown).padStart(7, '0');
    }
  }

  resetScore() { this.shown = this.target = 0; this.el.score.textContent = '0000000'; }

  lives(n) { this.el.lives.textContent = Math.max(0, n); this.livesN = n; this._danger(); }

  /** Last heart on the last life: that heart pulses gently as a warning. */
  _danger() {
    const h = this.el.hearts, on = this.heartsN === 1 && this.livesN === 0;
    [...h.children].forEach((d, i) => d.classList.toggle('danger', on && i === 0));
  }

  /** The usual 3 heart slots; a 4th heart (picked up, up to max) appears as an extra slot and goes when lost. */
  hearts(n, max) {
    const h = this.el.hearts;
    const prev = h.children.length, slots = Math.max(Math.min(3, max), Math.min(n, max));
    if (prev !== slots) {
      h.innerHTML = '';
      for (let i = 0; i < slots; i++) {
        const d = document.createElement('div');
        d.className = 'heart' + (prev && i >= prev ? ' pop' : '');
        d.style.backgroundImage = `url(${this.heartIcon})`;
        h.appendChild(d);
      }
    }
    [...h.children].forEach((d, i) => {
      const was = d.classList.contains('empty');
      d.classList.toggle('empty', i >= n);
      if (was && i < n) { d.classList.remove('pop'); void d.offsetWidth; d.classList.add('pop'); }
    });
    this.heartsN = n;
    this._danger();
  }

  coins(n) { this._counter(this.el.coins, n); }
  /** Golden eggs in the top bar: 3 to start, one goes dark each time the egg rolls pass a target.
   *  The number shows egg rolls so far / the rolls allowed for PERFECT on this level (e.g. 1/3). */
  goldEggs(par, used = 0, lost = false) {
    const box = this.el.goldEggs;
    if (!par) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const r = eggRating(par, used);
    const imgs = box.querySelectorAll('img');
    imgs.forEach((im, i) => im.classList.toggle('off', i >= r));
    if (lost && imgs[r]) { const im = imgs[r]; im.classList.remove('lose'); void im.offsetWidth; im.classList.add('lose'); }
    box.querySelector('.ge-count').textContent = `${used}/${par[0]}`;
    if (!lost) return;
    box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump');
  }

  /** Stage clear: three grey egg slots rise in, then each golden egg earned slams into its slot
   *  (burst, light rays, a rising chime and a little shake); all three gets an extra flourish. */
  eggResult(r, used, best, sfx, onEgg) {
    const box = this.el.eggResult, row = box.querySelector('.er-eggs'), txt = box.querySelector('.er-text');
    const slots = [...box.querySelectorAll('.er-slot')];
    clearTimeout(this.erTimer); (this.erT || []).forEach(clearTimeout);
    box.classList.remove('hidden', 'perfect', 'show');
    row.classList.remove('hidden');
    slots.forEach((sl) => sl.classList.remove('hit', 'miss'));
    txt.classList.remove('in');
    const rolls = `${used} EGG ROLL${used === 1 ? '' : 'S'}`;
    txt.textContent = `${['CLEARED', 'NICE!', 'GREAT!', 'PERFECT!'][r]} · ${rolls}`;
    void box.offsetWidth;
    box.classList.add('show'); // the empty slots rise in
    const T0 = 650, GAP = 520;
    this.erT = [];
    const at = (ms, fn) => this.erT.push(setTimeout(fn, ms));
    slots.forEach((sl, i) => at(T0 + i * GAP, () => {
      if (i < r) {
        sl.classList.add('hit');
        // the stone slam (a little higher each egg) and the screen kick land with the egg, as it hits the slot
        this.erT.push(setTimeout(() => { if (sfx) sfx.play('eggslam', { pitch: i * 0.18 }); if (onEgg) onEgg(i); }, 380));
      } else {
        sl.classList.add('miss');
        if (sfx && i === r) sfx.play('tick', { u: 0 });
      }
    }));
    at(T0 + 3 * GAP, () => {
      txt.classList.add('in');
      if (r === 3) { box.classList.add('perfect'); if (sfx) { sfx.play('extralife'); sfx.play('goldchime', { delay: 0.62 }); } if (onEgg) onEgg(3); }
    });
    this.erTimer = setTimeout(() => box.classList.add('hidden'), T0 + 3 * GAP + 1900);
  }

  hideEggResult() { clearTimeout(this.erTimer); (this.erT || []).forEach(clearTimeout); this.el.eggResult.classList.add('hidden'); }
  _counter(el, n) {
    el.textContent = n;
    const box = el.parentElement;
    box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump');
  }

  powerups(p) {
    const root = this.el.powerups;
    root.innerHTML = '';
    for (const [k, v] of Object.entries(p)) {
      if (v <= 0) continue;
      const info = POWER_INFO[k];
      const d = document.createElement('div');
      d.className = 'pu';
      d.style.color = info.color;
      d.innerHTML = `<img src="${POWER_ICON[k]}" alt=""><span>${info.label}</span><span class="bar"><i data-k="${k}" data-max="${POWER_TIME[k] || 15}" style="width:${(v / (POWER_TIME[k] || 15)) * 100}%"></i></span>`;
      root.appendChild(d);
    }
  }

  tickPowerups(p) {
    for (const i of this.el.powerups.querySelectorAll('i[data-k]')) i.style.width = `${Math.max(0, p[i.dataset.k] / Number(i.dataset.max || 15)) * 100}%`;
  }

  boss(frac) {
    if (frac === null) { this.el.bossBar.classList.add('hidden'); return; }
    this.el.bossBar.classList.remove('hidden');
    this.el.bossFill.style.width = `${frac * 100}%`;
    this.el.bossLag.style.width = `${frac * 100}%`;
  }

  banner(main, sub = '', dur = 1.5) {
    const b = this.el.banner;
    stoneText(this.el.bannerMain, main, this._bannerN = (this._bannerN || 0) + 2);
    this.el.bannerSub.textContent = sub;
    b.classList.remove('hidden', 'show');
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(this.bannerTimer);
    if (dur > 0) this.bannerTimer = setTimeout(() => b.classList.add('hidden'), dur * 1000);
  }

  hideBanner() { this.el.banner.classList.add('hidden'); }

  combo(n) {
    const c = this.el.combo;
    const src = COMBO_ART[Math.min(n, COMBO_ART.length - 1)];
    c.innerHTML = `<img src="${src}" alt="${n}x combo">${n >= COMBO_ART.length ? `<span class="combo-x">x${n}</span>` : ''}`;
    c.classList.remove('hidden', 'pop');
    void c.offsetWidth;
    c.classList.add('pop');
    clearTimeout(this.comboTimer);
    this.comboTimer = setTimeout(() => c.classList.add('hidden'), 1600);
  }
}
