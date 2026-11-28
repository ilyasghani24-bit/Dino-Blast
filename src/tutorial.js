// Tutorial level: freeze-frame tips that pop up at the right moment, each with a glowing
// outline round what it's talking about (the alien, the egg, the touch buttons).
// The game is frozen while a tip is up; tap / any button closes it (after a short beat,
// so a button already held down doesn't skip it by accident).
import * as THREE from 'three';
import { stoneText } from './ui.js';

const $ = (id) => document.getElementById(id);
const _v = new THREE.Vector3();
const DONE_KEY = 'degb-tutorial-done';

export function tutorialDone() { try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return false; } }
export function markTutorialDone() { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* private mode */ } }

const kbd = (...keys) => keys.map((k) => `<kbd>${k}</kbd>`).join(' / ');

// The tips, in order. `when` decides the moment (checked every frame), `targets` what gets outlined.
const STEPS = [
  {
    id: 'jump', title: 'JUMP!',
    body: 'Jump up onto the ledges and climb all the way to the alien at the very top.',
    touch: 'Tap <b>JUMP</b> &nbsp;·&nbsp; drag your left thumb to move',
    keys: () => `${kbd('Z', 'Space', '↑')} jump &nbsp;·&nbsp; ${kbd('←', '→')} move`,
    buttons: ['.tbtn-jump', '.stick-base'],
    when: (T) => T.g.stageTime > 0.15,
    targets: (T) => T.top && T.top.alive ? [{ e: T.top, r: 1.1, label: 'CLIMB UP HERE' }] : [],
  },
  {
    id: 'throw', title: 'THROW EGGS!',
    body: 'Throw eggs at the alien. Every hit covers it a bit more: keep throwing until it is sealed inside a full egg.',
    touch: 'Tap <b>THROW</b> (hold it to keep throwing)',
    keys: () => `${kbd('X', 'J')} throw (hold to keep throwing)`,
    buttons: ['.tbtn-fire'],
    when: (T) => {
      const p = T.g.player, a = T.top;
      if (!a || !a.alive || ['egg', 'roll', 'dying'].includes(a.state)) return 'skip'; // already past this moment
      return p.state === 'alive' && p.grounded && Math.abs(p.y - a.y) < 0.6;
    },
    targets: (T) => [{ e: T.top, r: 1.1, label: 'TARGET' }],
  },
  {
    id: 'kick', title: 'HIT IT!',
    body: 'Trapped! Stand right in front of the full egg, facing it, and <b>throw again</b> to hit it. It rolls away and flattens every alien in its path.',
    touch: 'Tap <b>THROW</b> next to the egg (or swipe towards it)',
    keys: () => `${kbd('X', 'J')} next to the egg`,
    buttons: ['.tbtn-fire'],
    when: (T) => {
      const a = T.top;
      if (!a || !a.alive || a.state === 'roll' || a.state === 'dying') return 'skip'; // he already hit it: move on
      return a.state === 'egg' && T.sealedFor(a) > 0.4; // a beat after sealing, so the egg has grown in
    },
    targets: (T) => [{ e: T.top, r: 1.2, label: 'HIT ME' }],
  },
  {
    id: 'drop', title: 'DROP DOWN!',
    body: 'The next alien is on the ledge below. Stand still and hold <b>DOWN</b> for a moment, or hold <b>DOWN</b> and press <b>JUMP</b>, to drop straight through the ledge you are standing on.',
    touch: 'Hold your left thumb <b>down</b>, or drag it <b>down</b> and tap <b>JUMP</b>',
    keys: () => `hold ${kbd('↓', 'S')} + press ${kbd('Z', 'Space')}`,
    buttons: ['.stick-base', '.tbtn-jump'],
    when: (T) => {
      if (T.top && T.top.alive) return false;
      const p = T.g.player;
      // only worth saying while he's still up top (if he already got down, skip it)
      if (p.state === 'alive' && p.grounded && p.groundSeg && !p.groundSeg.floor && p.y > T.topY - 0.6) return true;
      if (p.state === 'alive' && p.grounded && p.y < T.topY - 0.6) return 'skip';
      return false;
    },
    targets: (T) => { const e = T.nearestBelow(); return e ? [{ e, r: 1.1, label: 'NEXT ALIEN' }] : []; },
  },
  {
    id: 'combo', title: 'COMBOS!',
    body: 'A rolling egg keeps going: it drops off ledges and bounces off walls, flattening every alien in its way. '
      + 'Each extra alien in one roll <b>doubles</b> the points (500, 1000, 2000...). Hit another trapped egg and it rolls too: a <b>CHAIN!</b>',
    touch: 'Hit this egg towards the aliens below!',
    keys: () => 'Hit this egg towards the aliens below!',
    buttons: [],
    when: (T) => {
      if (!T.done.has('drop')) return false;
      const others = T.g.enemies.filter((e) => e.alive && e.state !== 'egg' && e.state !== 'roll').length;
      if (others === 0) return 'skip'; // no one left to line up
      return !!T.sealed();
    },
    targets: (T) => {
      const egg = T.sealed();
      const out = egg ? [{ e: egg, r: 1.2, label: 'HIT' }] : [];
      for (const e of T.g.enemies) if (e !== egg && e.alive && e.state !== 'egg') out.push({ e, r: 1, label: '' });
      return out;
    },
  },
  {
    id: 'drop2', title: 'DROP AGAIN!',
    free: true, // whenever it applies after the first drop, even if the combo tip hasn't come up yet
    body: 'This ledge is clear and there are more aliens below. Hold <b>DOWN</b> (or <b>DOWN</b> + <b>JUMP</b>) to drop through to the next ledge.',
    touch: 'Hold your left thumb <b>down</b>, or drag it <b>down</b> and tap <b>JUMP</b>',
    keys: () => `hold ${kbd('↓', 'S')} + press ${kbd('Z', 'Space')}`,
    buttons: ['.stick-base', '.tbtn-jump'],
    when: (T) => {
      const g = T.g, p = g.player;
      if (!T.done.has('drop') || p.state !== 'alive' || !p.grounded || !p.groundSeg || p.groundSeg.floor || p.y > T.topY - 0.6) return false;
      const live = g.enemies.filter((e) => e.alive && e.state !== 'roll');
      if (live.some((e) => Math.abs(e.y - p.y) < 0.6)) return false; // still an alien (or trapped egg) on his ledge
      return live.some((e) => e.y < p.y - 0.6);
    },
    targets: (T) => { const e = T.nearestBelow(); return e ? [{ e, r: 1.1, label: 'NEXT ALIEN' }] : []; },
  },
];

export class Tutorial {
  constructor(game) {
    this.g = game;
    this.on = false;
    this.open = false;
    this.done = new Set();
    this.sealAt = new Map();
    const el = (this.el = document.createElement('div'));
    el.id = 'tutorial';
    el.className = 'hidden';
    el.innerHTML = `<div class="tut-dim"></div><div class="tut-rings"></div>
      <div class="tut-card stone-panel"><div class="tut-title"></div><div class="tut-body"></div>
      <div class="tut-keys"></div><div class="tut-go">TAP TO CONTINUE</div></div>`;
    $('app').appendChild(el);
    this.card = el.querySelector('.tut-card');
    this.ringsEl = el.querySelector('.tut-rings');
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this._tryClose(); });
  }

  /** Called on every stage load. */
  start(stage, enemies) {
    this._close(true);
    this.on = !!stage.tutorial;
    this.done.clear();
    this.sealAt = new Map();
    if (!this.on) return;
    // "the first alien": the one standing highest up
    this.top = enemies.reduce((b, e) => (!b || e.y > b.y ? e : b), null);
    this.topY = this.top ? this.top.y : 99;
  }

  nearestBelow() {
    const p = this.g.player;
    let best = null, bd = 1e9;
    for (const e of this.g.enemies) {
      if (!e.alive || e.y > p.y - 0.5) continue;
      const d = (p.y - e.y) * 4 + Math.abs(p.x - e.x);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /** How long this alien has been sealed in a full egg (its own hatch timer gets knocked back by
   *  every egg that hits it, so it can't be used for this). */
  sealedFor(e) { const t = this.sealAt.get(e); return t == null ? 0 : this.g.stageTime - t; }
  sealed() { return this.g.enemies.find((e) => e.state === 'egg' && e !== this.top && this.sealedFor(e) > 0.4) || null; }

  /** Every frame while playing. Returns true while a tip is up (the game stays frozen). */
  update(dt, input) {
    if (!this.on) return false;
    if (this.open) {
      this.openT += dt;
      this._place();
      if (this.openT > 0.6 && (input.pressed('jump') || input.pressed('fire') || input.pressed('start'))) this._tryClose();
      return this.open;
    }
    const g = this.g;
    for (const e of g.enemies) { if (e.state === 'egg') { if (!this.sealAt.has(e)) this.sealAt.set(e, g.stageTime); } else this.sealAt.delete(e); }
    if (g.state !== 'play' || g.player.state !== 'alive') return false;
    let waiting = false;
    for (const s of STEPS) {
      if (this.done.has(s.id) || (waiting && !s.free)) continue;
      const w = s.when(this);
      if (w === 'skip') { this.done.add(s.id); continue; }
      if (w) { this._show(s); return true; }
      waiting = true; // tips come in order (a `free` one can still jump the queue)
    }
    return false;
  }

  _show(s) {
    const g = this.g;
    this.step = s;
    this.open = true;
    this.openT = 0;
    this.done.add(s.id);
    g.touch.reset();
    stoneText(this.el.querySelector('.tut-title'), s.title);
    this.el.querySelector('.tut-body').innerHTML = s.body;
    this.el.querySelector('.tut-keys').innerHTML = g.touch.enabled ? s.touch : s.keys();
    this.el.querySelector('.tut-go').textContent = g.touch.enabled ? 'TAP TO CONTINUE' : 'PRESS ANY BUTTON TO CONTINUE';
    this.targets = s.targets(this);
    this.ringsEl.innerHTML = '';
    this.rings = this.targets.map((t) => {
      const r = document.createElement('div');
      r.className = 'tut-ring';
      r.innerHTML = t.label ? `<span>${t.label}</span>` : '';
      this.ringsEl.appendChild(r);
      return r;
    });
    // outline the touch buttons it talks about (on phones)
    this.lit = g.touch.enabled ? s.buttons.map((q) => document.querySelector(q)).filter(Boolean) : [];
    for (const b of this.lit) b.classList.add('tut-hi');
    this.el.classList.remove('hidden');
    this.card.classList.remove('pop'); void this.card.offsetWidth; this.card.classList.add('pop');
    g.sfx.play('select');
    this._place();
  }

  _tryClose() { if (this.open && this.openT > 0.6) this._close(); }

  _close(silent = false) {
    if (!this.open && silent) { this.el.classList.add('hidden'); return; }
    this.open = false;
    this.el.classList.add('hidden');
    for (const b of this.lit || []) b.classList.remove('tut-hi');
    this.lit = [];
    if (!silent) {
      this.g.sfx.play('select');
      this.g.player.fireCd = Math.max(this.g.player.fireCd, 0.35); // a held THROW doesn't fire straight away
    }
  }

  /** Keep the outlines on their aliens (the camera can still drift) and the card out of the way:
   *  it sits on the left or right half, whichever is clear of the outlined things and the dino. */
  _place() {
    const g = this.g, W = window.innerWidth, H = window.innerHeight;
    const scr = (x, y, z) => { _v.set(x, y, z).project(g.camera); return [(_v.x + 1) / 2 * W, (1 - _v.y) / 2 * H]; };
    let left = 0, right = 0;
    this.targets.forEach((t, i) => {
      const e = t.e, ring = this.rings[i];
      const y = e.state === 'egg' || e.state === 'roll' ? e.cy : e.y + e.h * 0.5;
      const [sx, sy] = scr(e.x, y, e.z || 0);
      const rad = Math.max(34, Math.abs(scr(e.x + t.r, y, e.z || 0)[0] - sx));
      ring.style.transform = `translate(${sx - rad}px, ${sy - rad}px)`;
      ring.style.width = ring.style.height = `${rad * 2}px`;
      ring.style.visibility = e.dead ? 'hidden' : 'visible';
      if (Math.abs(sx - W / 2) > W * 0.1) { if (sx < W / 2) left += 2; else right += 2; } // dead centre: either side is fine
    });
    const p = g.player, [px] = scr(p.x, p.y + 0.6, 0);
    if (px < W / 2) left += 3; else right += 3;
    const side = left === right ? (px < W / 2 ? 'right' : 'left') : left > right ? 'right' : 'left';
    this.card.classList.toggle('on-left', side === 'left');
    this.card.classList.toggle('on-right', side === 'right');
  }
}
