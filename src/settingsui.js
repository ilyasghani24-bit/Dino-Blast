import { SETTINGS, saveSettings, resetSettings } from './settings.js';
import { HAPTICS_SUPPORTED } from './engine/haptics.js';

// The Settings screen: sliders and switches for wind and the colour grade.
// Changes apply live (the game reads SETTINGS every frame) and are saved on the spot.

const $ = (id) => document.getElementById(id);

const FIELDS = [
  ['wind', 'strength', (v) => `${Math.round(v * 100)}%`],
  ['wind', 'speed', (v) => `${v.toFixed(1)}×`],
  ['wind', 'direction', (v) => `${arrow(v)} ${v}°`],
  ['grade', 'strength', (v) => `${Math.round(v * 100)}%`],
];

function arrow(deg) {
  return ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

export class SettingsUI {
  constructor({ onClose } = {}) {
    this.onClose = onClose;
    this.el = $('settings');
    this._controlsPanel();
    for (const [group, key, fmt] of FIELDS) {
      const input = $(`set-${group}-${key}`);
      input.addEventListener('input', () => {
        SETTINGS[group][key] = Number(input.value);
        $(`out-${group}-${key}`).textContent = fmt(SETTINGS[group][key]);
        saveSettings();
      });
    }
    for (const group of ['wind', 'grade']) {
      $(`set-${group}-on`).addEventListener('change', (e) => {
        SETTINGS[group].on = e.target.checked;
        this.sync();
        saveSettings();
      });
    }
    for (const chip of this.el.querySelectorAll('[data-dir]')) {
      chip.addEventListener('click', () => { SETTINGS.wind.direction = Number(chip.dataset.dir); this.sync(); saveSettings(); });
    }
    for (const chip of this.el.querySelectorAll('[data-gfx]')) {
      chip.addEventListener('click', () => { if (this.onGraphics) this.onGraphics(chip.dataset.gfx); this.sync(); });
    }
    $('set-fps30').addEventListener('change', (e) => { if (this.onFps30) this.onFps30(e.target.checked); this.sync(); });
    // 5.7: screenshot mode hides the HUD, touch controls and popups (see style.css body.photo)
    if ($('set-photo')) $('set-photo').addEventListener('change', (e) => document.body.classList.toggle('photo', e.target.checked));
    // on a phone the buttons are hidden too: a two-finger tap anywhere turns screenshot mode off again
    window.addEventListener('touchstart', (e) => { if (e.touches.length >= 2 && document.body.classList.contains('photo')) { document.body.classList.remove('photo'); if ($('set-photo')) $('set-photo').checked = false; } }, { passive: true });
    window.addEventListener('keydown', (e) => { if ((e.key === 'h' || e.key === 'H') && !e.repeat && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) { const on = document.body.classList.toggle('photo'); if ($('set-photo')) $('set-photo').checked = on; } });
    $('settings-reset').addEventListener('click', () => { resetSettings(); if (this.onGraphics) this.onGraphics(SETTINGS.graphics.mode); this.sync(); });
    $('settings-done').addEventListener('click', () => this.close());
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
  }

  /** The Controls section (built here, so the page markup needs no change): one switch for quick drop. */
  _controlsPanel() {
    if ($('set-quickdrop')) return;
    const sec = document.createElement('section');
    sec.className = 'set-group stone-panel';
    sec.innerHTML = `<div class="set-head"><h2>Controls</h2>
        <label class="switch"><input type="checkbox" id="set-quickdrop"><span>Quick drop</span></label></div>
      <p class="set-note">On: one tap of DOWN while standing still drops you through a ledge. Off: hold DOWN for a moment, or press DOWN + JUMP.</p>
      <div class="set-head" style="margin-top:10px"><h2 style="font-size:1.05em">Vibration</h2>
        <label class="switch"><input type="checkbox" id="set-haptics"><span>${HAPTICS_SUPPORTED ? 'On' : 'Not on this device'}</span></label></div>
      <p class="set-note">A short buzz on kills, combos, getting hurt and GORGO's big moments (Android phones).</p>`;
    const panel = this.el.querySelector('.settings-panel');
    const gfx = this.el.querySelector('[data-gfx]');
    panel.insertBefore(sec, gfx ? gfx.closest('.set-group') : null);
    $('set-quickdrop').addEventListener('change', (e) => { SETTINGS.controls.quickDrop = e.target.checked; saveSettings(); });
    $('set-haptics').disabled = !HAPTICS_SUPPORTED;
    $('set-haptics').addEventListener('change', (e) => { SETTINGS.controls.haptics = e.target.checked; saveSettings(); if (e.target.checked && HAPTICS_SUPPORTED) navigator.vibrate(30); });
  }

  sync() {
    if ($('set-quickdrop')) $('set-quickdrop').checked = !!SETTINGS.controls.quickDrop;
    if ($('set-haptics')) $('set-haptics').checked = HAPTICS_SUPPORTED && SETTINGS.controls.haptics !== false;
    for (const [group, key, fmt] of FIELDS) {
      $(`set-${group}-${key}`).value = SETTINGS[group][key];
      $(`out-${group}-${key}`).textContent = fmt(SETTINGS[group][key]);
    }
    for (const group of ['wind', 'grade']) {
      $(`set-${group}-on`).checked = SETTINGS[group].on;
      $(`set-${group}-on`).closest('.set-group').classList.toggle('off', !SETTINGS[group].on);
    }
    this.syncGraphics();
  }

  /** Show which graphics profile is selected (and, on Auto, which one Auto is running). */
  syncGraphics() {
    for (const chip of this.el.querySelectorAll('[data-gfx]')) chip.classList.toggle('active', chip.dataset.gfx === SETTINGS.graphics.mode);
    const cur = this.currentProfile ? this.currentProfile() : '';
    $('gfx-current').textContent = cur ? `Running: ${cur}` : '';
    if ($('set-fps30')) $('set-fps30').checked = this.fps30On ? this.fps30On() : false;
  }

  get isOpen() { return !this.el.classList.contains('hidden'); }

  open(from) {
    this.from = from; // the screen to return to ('title' or 'pause')
    this.sync();
    this.el.classList.remove('hidden');
    if (from) $(from).classList.add('hidden');
    $('settings-done').focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    if (this.showQuick) this.showQuick();
    this.el.classList.add('hidden');
    if (this.from) $(this.from).classList.remove('hidden');
    if (this.onClose) this.onClose(this.from);
  }
}
