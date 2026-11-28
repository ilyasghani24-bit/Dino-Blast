import { STAGES, EDITOR_STAGES, COLS, ROWS, WORLD_NAMES, saveLevel, revertLevel, isSaved, saveEditorStage, revertEditorStage, isEditorSaved, stageCols, widenStage, narrowStage } from './world/level.js';

// Level editor: paint a 20 x 14 grid (or wider: the Width setting, e.g. 22 for the boss arena) (platforms, walls, enemies, start point), check it, play it in
// the real game, and copy it out as a stage for level.js. Drafts are kept in the browser.
//
// Grid rows match level.js maps: row 0 is the top, row 13 the ground. A platform tile on row r has
// its walking surface at y = 13 - r; enemies and the start point sit on the row just above one.
// Walls (pillars) are painted as cells: a cell on row r fills the tile from y = 12 - r to 13 - r,
// and each vertical run of wall cells becomes one [column, base y, height] pillar.

const TOOLS = [
  { k: '#', label: 'Platform', cls: 'plat' },
  { k: 'W', label: 'Wall', cls: 'wall' },
  { k: 'a', label: 'e1', cls: 'e1' },
  { k: 's', label: 'e2', cls: 'e2' },
  { k: 'r', label: 'e3', cls: 'e3' },
  { k: 'm', label: 'e4', cls: 'e4' },
  { k: 'P', label: 'Start', cls: 'start' },
  { k: ' ', label: 'Erase', cls: 'erase' },
];
const ENEMY = 'asrm';
const NAMES = { a: 'e1', s: 'e2', r: 'e3', m: 'e4', P: 'start' };
const PLATFORM_ROWS = [1, 4, 7, 10, 13];
// Raised ground (stage.base): the walking ground sits `base` rows up, on a solid stone wall that
// fills the rows below it. Platform rows stay one jump (3 rows) apart, counted from that ground.
const baseOf = (m) => m.base || 0;
const groundRow = (m) => ROWS - 1 - baseOf(m);
const platRows = (m) => PLATFORM_ROWS.map((r) => r - baseOf(m)).filter((r) => r >= 0);
const BASES = [0, 1, 2, 3, 4, 5, 6];
const THEMES = ['Day', 'Day 2', 'Afternoon', 'Sunset', 'Alien night'];
const DRAFT = 'degb-editor-draft';

const $ = (id) => document.getElementById(id);
const WIDTHS = [20, 22, 24];
const blank = (cols = COLS) => ({ name: 'MY LEVEL', theme: 0, world: 1, bridge: true, cols, map: Array.from({ length: ROWS }, (_, r) => (r === ROWS - 1 ? '#'.repeat(cols) : ' '.repeat(cols))), walls: emptyWalls(cols) });
function emptyWalls(cols = COLS) { return Array.from({ length: ROWS }, () => Array(cols).fill(false)); }
// a level slot: a number for the game's levels, 'x<j>' for the editor-only ones (like the 1-S practice level)
const isX = (v) => typeof v === 'string' && v[0] === 'x';
const slotStage = (v) => (isX(v) ? EDITOR_STAGES[+v.slice(1)] : STAGES[+v]);
const slotSaved = (v) => (isX(v) ? isEditorSaved(+v.slice(1)) : isSaved(+v));
const slotOptions = (label) => STAGES.map((s, i) => `<option value="${i}">${label(i, s)}</option>`).join('')
  + EDITOR_STAGES.map((s, j) => `<option value="x${j}">${s.name}${s.peaceful ? ' (practice)' : ''}${isEditorSaved(j) ? ' *' : ''}</option>`).join('');
// levels are listed by their real names (0-1 TUTORIAL, 1-1 ... 1-8, GORGO), the same as in the game
const stageLabel = (s) => `${s.name}${s.tutorial ? ' TUTORIAL' : s.boss ? ' (boss)' : ''}`;
const colsOf = (m) => m.cols || (m.map && m.map[0] ? Math.max(COLS, ...m.map.map((r) => r.length)) : COLS);

/** Stage (level.js format) -> editor model. */
function fromStage(st) {
  const cols = stageCols(st);
  const walls = emptyWalls(cols);
  for (const [c, y, h] of st.pillars || []) {
    const r2 = 12 - y, r1 = r2 - h + 1;
    for (let r = Math.max(0, r1); r <= Math.min(ROWS - 1, r2); r++) if (c >= 0 && c < cols) walls[r][c] = true;
  }
  const map = Array.from({ length: ROWS }, (_, r) => ((st.map[r] || '') + ' '.repeat(cols)).slice(0, cols).replace(/[^#asrmP ]/g, ' '));
  const m = { name: st.name || 'MY LEVEL', theme: st.theme || 0, world: st.world || 1, bridge: st.bridge !== false, cols, map, walls };
  if (st.boss) m.boss = st.boss;
  if (st.base) m.base = st.base;
  if (st.peaceful) m.peaceful = true;
  if (st.e3Stay) m.e3Stay = true; // e3s stay on their own platform (kept through edits)
  return m;
}

/** Editor model -> stage (level.js format). */
export function toStage(m) {
  const pillars = [];
  for (let c = 0; c < colsOf(m); c++) {
    let r = 0;
    while (r < ROWS) {
      if (!m.walls[r][c]) { r++; continue; }
      const r1 = r; while (r < ROWS && m.walls[r][c]) r++;
      const r2 = r - 1;
      pillars.push([c, 12 - r2, r2 - r1 + 1]);
    }
  }
  const st = { name: (m.name || 'MY LEVEL').toUpperCase(), theme: +m.theme, world: +(m.world || 1), map: m.map.slice(), pillars };
  if (m.boss) st.boss = m.boss;
  if (!m.bridge) st.bridge = false;
  if (baseOf(m)) st.base = baseOf(m);
  if (m.peaceful) st.peaceful = true;
  if (m.e3Stay) st.e3Stay = true;
  return st;
}

function stageText(st) {
  const lines = [`  {`, `    name: '${st.name.replace(/'/g, "\\'")}', world: ${st.world}, theme: ${st.theme},${st.boss ? ` boss: '${st.boss}',` : ''}${st.bridge === false ? ' bridge: false,' : ''}${st.base ? ` base: ${st.base},` : ''}${st.peaceful ? ' peaceful: true,' : ''}${st.e3Stay ? ' e3Stay: true,' : ''}`, `    map: [`];
  for (const row of st.map) lines.push(`      '${row}',`);
  lines.push(`    ],`, `    pillars: [${st.pillars.map((p) => `[${p.join(', ')}]`).join(', ')}],`, `  },`);
  return lines.join('\n');
}

/** Problems that would break or spoil the level. */
function check(m) {
  const out = [];
  const at = (r, c) => (m.map[r] || '')[c];
  let starts = 0, enemies = 0;
  const gr = groundRow(m), prows = platRows(m);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < colsOf(m); c++) {
    const ch = at(r, c);
    if (r > gr) continue; // the stone wall under a raised ground
    if (ch === 'P') starts++;
    if (ENEMY.includes(ch)) enemies++;
    if ((ENEMY.includes(ch) || ch === 'P') && (r === gr || at(r + 1, c) !== '#')) out.push({ bad: true, r, c, msg: `${NAMES[ch]} at column ${c + 1}, row ${r + 1} has no platform under it` });
    if ((ENEMY.includes(ch) || ch === 'P') && m.walls[r][c]) out.push({ bad: true, r, c, msg: `${NAMES[ch]} at column ${c + 1}, row ${r + 1} is inside a wall` });
    if (ch === '#' && r !== gr && !prows.includes(r)) out.push({ r, c, msg: `platform on row ${r + 1}: use rows ${prows.filter((x) => x !== gr).map((x) => x + 1).join(', ')} or the ground so jumps line up`, row: true });
  }
  if (starts === 0) out.push({ bad: true, msg: 'no start point (P)' });
  if (starts > 1) out.push({ bad: true, msg: `${starts} start points: only one is used` });
  if (m.peaceful) { if (enemies) out.push({ msg: 'practice level: enemies are not spawned' }); }
  else if (enemies === 0) out.push({ msg: 'no enemies: the stage clears at once' });
  // one message per row for platforms on odd rows
  const seen = new Set();
  return out.filter((p) => { if (!p.row) return true; if (seen.has(p.r)) return false; seen.add(p.r); return true; });
}

export class LevelEditor {
  constructor(game) {
    this.g = game;
    this.tool = '#';
    this.model = this._loadDraft() || fromStage(STAGES[0]);
    this._build();
  }

  get isOpen() { return !this.el.classList.contains('hidden'); }

  _loadDraft() {
    try { const d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); if (d && d.map && d.walls) return d; } catch { /* no storage */ }
    return null;
  }
  _saveDraft() { try { localStorage.setItem(DRAFT, JSON.stringify(this.model)); } catch { /* no storage */ } }

  _build() {
    const el = this.el = document.createElement('div');
    el.id = 'editor'; el.className = 'screen hidden';
    el.innerHTML = `
      <div class="ed-wrap">
        <div class="ed-left">
          <div class="ed-grid" id="ed-grid"></div>
          <p class="ed-hint">Click or drag to paint. Platforms work best on the marked rows (one jump apart). Enemies and the start stand on the row above a platform.</p>
        </div>
        <div class="ed-side stone-panel">
          <h2>LEVEL EDITOR</h2>
          <div class="ed-tools" id="ed-tools"></div>
          <label class="ed-row">Name <input id="ed-name" maxlength="24"></label>
          <label class="ed-row">World <select id="ed-world">${WORLD_NAMES.map((n, i) => `<option value="${i + 1}">World ${i + 1}${n ? ' – ' + n : ''}</option>`).join('')}</select></label>
          <label class="ed-row">Width <select id="ed-cols">${WIDTHS.map((w) => `<option value="${w}">${w} tiles${w === COLS ? ' (normal)' : ''}</option>`).join('')}</select></label>
          <label class="ed-row">Sky <select id="ed-theme">${THEMES.map((t, i) => `<option value="${i}">${t}</option>`).join('')}</select></label>
          <label class="ed-row"><input type="checkbox" id="ed-bridge"> Rope bridge on the ground</label>
          <label class="ed-row">Raised ground <select id="ed-base">${BASES.map((b) => `<option value="${b}">${b ? b + ' tiles up' : 'None'}</option>`).join('')}</select></label>
          <div class="ed-base-msg" id="ed-base-msg"></div>
          <label class="ed-row"><input type="checkbox" id="ed-peaceful"> Practice (no enemies, never ends)</label>
          <label class="ed-row">Start from <select id="ed-load"><option value="">…</option>${slotOptions((i, s) => stageLabel(s))}<option value="blank">Blank</option></select></label>
          <div class="ed-row ed-save"><label>Save to <select id="ed-target"></select></label>
            <button class="chip" id="ed-save">💾 SAVE</button><button class="chip" id="ed-revert">REVERT</button></div>
          <div class="ed-checks" id="ed-checks"></div>
          <div class="ed-btns">
            <button class="chip ed-play" id="ed-play">▶ PLAY</button>
            ${EDITOR_STAGES.map((s, j) => `<button class="chip ed-xload" data-x="x${j}">📂 ${s.name}${s.peaceful ? ' PRACTICE' : ''}</button>`).join('')}
            <button class="chip" id="ed-copy">COPY LEVEL</button>
            <button class="chip" id="ed-clear">CLEAR</button>
            <button class="chip" id="ed-close">CLOSE</button>
          </div>
          <textarea id="ed-out" class="ed-out hidden" readonly></textarea>
        </div>
      </div>`;
    document.getElementById('app')?.appendChild(el) ?? document.body.appendChild(el);
    // palette
    const tools = el.querySelector('#ed-tools');
    for (const t of TOOLS) {
      const b = document.createElement('button');
      b.className = `chip ed-tool t-${t.cls}`; b.textContent = t.label; b.dataset.k = t.k;
      b.addEventListener('click', () => { this.tool = t.k; this._syncTools(); });
      tools.appendChild(b);
    }
    // grid cells (rebuilt when the width changes)
    const grid = el.querySelector('#ed-grid');
    this._buildGrid();
    let painting = false;
    const paintAt = (e) => {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      if (t && t.classList.contains('ed-cell')) this._paint(+t.dataset.r, +t.dataset.c);
    };
    grid.addEventListener('pointerdown', (e) => { painting = true; grid.setPointerCapture(e.pointerId); this._stroke = new Set(); paintAt(e); e.preventDefault(); });
    grid.addEventListener('pointermove', (e) => { if (painting) paintAt(e); });
    const stop = () => { if (painting) { painting = false; this._saveDraft(); } };
    grid.addEventListener('pointerup', stop); grid.addEventListener('pointercancel', stop);
    // fields
    $('ed-name').addEventListener('input', (e) => { this.model.name = e.target.value; this._saveDraft(); });
    $('ed-world').addEventListener('change', (e) => { this.model.world = +e.target.value; this._saveDraft(); });
    $('ed-cols').addEventListener('change', (e) => { this.setCols(+e.target.value); });
    $('ed-theme').addEventListener('change', (e) => { this.model.theme = +e.target.value; this._saveDraft(); });
    $('ed-bridge').addEventListener('change', (e) => { this.model.bridge = e.target.checked; this._saveDraft(); });
    $('ed-base').addEventListener('change', (e) => { this.setBase(+e.target.value); });
    $('ed-peaceful').addEventListener('change', (e) => { if (e.target.checked) this.model.peaceful = true; else delete this.model.peaceful; this._saveDraft(); this.sync(); });
    $('ed-load').addEventListener('change', (e) => {
      const v = e.target.value; if (!v) return;
      this.model = v === 'blank' ? blank() : fromStage(slotStage(v));
      if (v !== 'blank') this.model.src = isX(v) ? v : +v; // saving goes back to this level by default
      e.target.value = ''; this._saveDraft(); this.sync();
    });
    // editor-only levels (1-S practice): one tap opens them on the grid, ready to edit or play
    for (const x of el.querySelectorAll('.ed-xload')) x.addEventListener('click', () => { const v = x.dataset.x; this.model = fromStage(slotStage(v)); this.model.src = v; this._saveDraft(); this.sync(); });
    $('ed-clear').addEventListener('click', () => { this.model = blank(colsOf(this.model)); this._saveDraft(); this.sync(); });
    $('ed-close').addEventListener('click', () => this.close());
    $('ed-play').addEventListener('click', () => this.play());
    $('ed-copy').addEventListener('click', () => this.copy());
    $('ed-target').addEventListener('change', (e) => { const v = e.target.value; this.model.src = isX(v) ? v : +v; this._saveDraft(); this._syncSave(); });
    $('ed-save').addEventListener('click', () => this.save());
    $('ed-revert').addEventListener('click', () => this.revert());
    // keep game keys (Enter, Z, arrows…) from reaching the game while editing
    el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') this.close(); });
    el.addEventListener('keyup', (e) => e.stopPropagation());
  }

  /** One cell per tile of the current width. */
  _buildGrid() {
    const grid = this.el.querySelector('#ed-grid'), cols = colsOf(this.model);
    if (this.cells && this._gridCols === cols) return;
    this._gridCols = cols;
    grid.innerHTML = '';
    grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    this.cells = [];
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const d = document.createElement('div');
        d.className = 'ed-cell' + (PLATFORM_ROWS.includes(r) ? ' prow' : '');
        d.dataset.r = r; d.dataset.c = c;
        grid.appendChild(d); row.push(d);
      }
      this.cells.push(row);
    }
  }

  /** Change the arena width: columns are added or cut evenly at both walls. */
  setCols(cols) {
    const st = toStage(this.model), src = this.model.src;
    const w = colsOf(this.model);
    if (cols > w) widenStage(st, cols); else narrowStage(st, cols);
    this.model = fromStage(st); this.model.cols = cols;
    if (src !== undefined) this.model.src = src;
    this._saveDraft(); this.sync();
  }

  /** Raise or lower the ground to `n` tiles: the whole layout (platforms, walls, enemies) moves with it. */
  setBase(n) {
    const m = this.model, d = n - baseOf(m), cols = colsOf(m);
    $('ed-base-msg').textContent = '';
    if (!d) return;
    if (d > 0) {
      // raising: the top d rows must be empty, or the layout would be pushed off the top
      const full = m.map.slice(0, d).some((row) => row.trim()) || m.walls.slice(0, d).some((row) => row.some(Boolean));
      if (full) { $('ed-base-msg').textContent = `Clear the top ${d} row${d > 1 ? 's' : ''} first: raising the ground moves everything up.`; $('ed-base').value = String(baseOf(m)); return; }
      m.map = m.map.slice(d).concat(Array.from({ length: d }, () => '#'.repeat(cols)));
      m.walls = m.walls.slice(d).concat(Array.from({ length: d }, () => Array(cols).fill(false)));
    } else {
      const k = -d;
      m.map = Array.from({ length: k }, () => ' '.repeat(cols)).concat(m.map.slice(0, ROWS - k));
      m.walls = Array.from({ length: k }, () => Array(cols).fill(false)).concat(m.walls.slice(0, ROWS - k));
    }
    if (n) m.base = n; else delete m.base;
    this._saveDraft(); this.sync();
  }

  _paint(r, c) {
    if (r > groundRow(this.model)) return; // the stone wall under a raised ground isn't painted
    const key = r * 100 + c;
    if (this._stroke && this._stroke.has(key)) return; // one change per cell per stroke
    this._stroke && this._stroke.add(key);
    const m = this.model, t = this.tool;
    const set = (ch) => { const row = m.map[r]; m.map[r] = row.slice(0, c) + ch + row.slice(c + 1); };
    if (t === 'W') { if (this._stroke.size === 1) this._wallOn = !m.walls[r][c]; m.walls[r][c] = this._wallOn; } // first cell decides add or remove
    else if (t === ' ') { set(' '); m.walls[r][c] = false; }
    else if (t === 'P') { for (let rr = 0; rr < ROWS; rr++) if (m.map[rr].includes('P')) m.map[rr] = m.map[rr].replace(/P/g, ' '); set('P'); }
    else set(t);
    this.sync();
  }

  _syncTools() { for (const b of this.el.querySelectorAll('.ed-tool')) b.classList.toggle('active', b.dataset.k === this.tool); }

  sync() {
    const m = this.model;
    const probs = check(m);
    this._buildGrid();
    const badCells = new Set(probs.filter((p) => p.bad && p.r !== undefined).map((p) => p.r * 100 + p.c));
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < colsOf(m); c++) {
      const ch = m.map[r][c], d = this.cells[r][c];
      const t = TOOLS.find((x) => x.k === ch);
      d.className = 'ed-cell' + (r > groundRow(m) ? ' base' : platRows(m).includes(r) ? ' prow' : '') + (t && ch !== ' ' ? ` t-${t.cls}` : '') + (m.walls[r][c] ? ' wallc' : '') + (badCells.has(r * 100 + c) ? ' bad' : '');
      d.textContent = ch === '#' || ch === ' ' ? '' : (NAMES[ch] === 'start' ? '★' : NAMES[ch]);
    }
    $('ed-name').value = m.name; $('ed-world').value = m.world || 1; $('ed-cols').value = String(colsOf(m)); $('ed-theme').value = m.theme; $('ed-bridge').checked = m.bridge; $('ed-base').value = String(baseOf(m)); $('ed-peaceful').checked = !!m.peaceful;
    const counts = {}; for (const row of m.map) for (const ch of row) if (ENEMY.includes(ch)) counts[NAMES[ch]] = (counts[NAMES[ch]] || 0) + 1;
    const summary = Object.entries(counts).map(([k, v]) => `${v}× ${k}`).join(', ') || 'no enemies';
    $('ed-checks').innerHTML = `<div class="ed-sum">${summary}</div>` + (probs.length ? probs.map((p) => `<div class="${p.bad ? 'ed-bad' : 'ed-warn'}">${p.bad ? '✖' : '⚠'} ${p.msg}</div>`).join('') : '<div class="ed-ok">✔ Ready to play</div>');
    this._syncTools();
    this._syncSave();
  }

  open() {
    $('title').classList.add('hidden');
    this.el.classList.remove('hidden');
    this.sync();
  }

  close() {
    this.el.classList.add('hidden');
    $('title').classList.remove('hidden');
  }

  play() {
    const probs = check(this.model).filter((p) => p.bad);
    if (probs.length) { this.sync(); $('ed-checks').classList.add('shake'); setTimeout(() => $('ed-checks').classList.remove('shake'), 400); return; }
    this.el.classList.add('hidden');
    this.g.playCustom(toStage(this.model));
  }

  /** Fill the "Save to" list (levels marked * have saved changes) and the Revert button. */
  _syncSave() {
    const sel = $('ed-target'), i = this.model.src ?? 0;
    sel.innerHTML = slotOptions((k, st) => `${stageLabel(st)}${isSaved(k) ? ' *' : ''}`);
    sel.value = isX(i) && slotStage(i) ? i : String(Math.min(+i || 0, STAGES.length - 1));
    $('ed-revert').disabled = !slotSaved(sel.value);
  }

  /** Save the layout over the chosen level (in this browser); it plays from the level picker. */
  save() {
    const probs = check(this.model).filter((p) => p.bad);
    if (probs.length) { this.sync(); $('ed-checks').classList.add('shake'); setTimeout(() => $('ed-checks').classList.remove('shake'), 400); return; }
    const v = $('ed-target').value, i = isX(v) ? v : +v;
    const ok = isX(v) ? saveEditorStage(+v.slice(1), toStage(this.model)) : saveLevel(i, toStage(this.model));
    this._flash('ed-save', ok ? 'SAVED ✔' : 'NOT SAVED', '💾 SAVE');
    if (ok) { this.model.src = i; this._saveDraft(); this._refreshPicker(); }
    this._syncSave();
  }

  /** Put the chosen level back to its built-in layout (click twice to confirm). */
  revert() {
    const v = $('ed-target').value, i = isX(v) ? v : +v;
    if (!slotSaved(v)) return;
    if (!this._revertArm) { this._revertArm = true; this._flash('ed-revert', 'SURE?', 'REVERT', () => { this._revertArm = false; }); return; }
    this._revertArm = false;
    if (isX(v)) revertEditorStage(+v.slice(1)); else revertLevel(i);
    this.model = fromStage(slotStage(v)); this.model.src = i;
    this._saveDraft(); this._refreshPicker(); this.sync();
    this._flash('ed-revert', 'REVERTED', 'REVERT');
  }

  _flash(id, txt, back, done) {
    clearTimeout(this['_ft' + id]);
    $(id).textContent = txt;
    this['_ft' + id] = setTimeout(() => { $(id).textContent = back; if (done) done(); }, 1600);
  }

  /** Level names in the title picker and the Start-from list follow saved changes. */
  _refreshPicker() {
    const chips = document.querySelectorAll('#stage-select .chip');
    STAGES.forEach((st, k) => { if (chips[k]) chips[k].title = st.name; });
    $('ed-load').innerHTML = `<option value="">…</option>${slotOptions((k, st) => stageLabel(st))}<option value="blank">Blank</option>`;
  }

  copy() {
    const txt = stageText(toStage(this.model));
    const out = $('ed-out'); out.value = txt; out.classList.remove('hidden'); out.select();
    const done = () => { $('ed-copy').textContent = 'COPIED ✔'; setTimeout(() => { $('ed-copy').textContent = 'COPY LEVEL'; }, 1500); };
    try { navigator.clipboard.writeText(txt).then(done, () => { document.execCommand('copy'); done(); }); } catch { try { document.execCommand('copy'); done(); } catch { /* shown in the box */ } }
  }
}
