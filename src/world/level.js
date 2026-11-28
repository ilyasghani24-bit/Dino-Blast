import * as THREE from 'three';
import * as A from '../assets.js';
import { makeSagging, sagMaterial } from './bridge.js';

// 22 columns x 14 rows (since 5.7; was 20 - the walls moved out a tile each side so more of the backdrop shows). Row 13 is the floor (top y = 0). Platforms sit on rows
// 1/4/7/10 (tops y = 12/9/6/3). Markers stand on the tile row below them.
//   #  platform     P player    a basic alien   s shooter   m e4 (Mean)   r e3 (round)   B boss
// pillars: solid stone columns standing in the walking lane, [column, base y, height].
// They block players, aliens, eggs and shots, and their tops can be stood on.
// Layouts follow the concept art: staggered, asymmetric ledges of different
// lengths, linked by overlaps so every ledge is one jump from another.
export const STAGES = [
  {
    // 0-1 TUTORIAL (owner's layout): tips pop up as you go (see tutorial.js)
    name: '0-1', world: 1, theme: 0, bridge: false, base: 2, tutorial: true,
    map: [
      '                      ',
      '        a             ',
      '##################    ',
      '                      ',
      '            a         ',
      '######################',
      '                      ',
      '               a      ',
      '    #############     ',
      '                      ',
      ' P         a          ',
      '######################',
      '######################',
      '######################',
    ],
    pillars: [[9, 8, 2], [9, 5, 2], [9, 2, 2]],
  },
  {
    // 1-1 (owner's layout); its e3 stays on its own platform (no jumping or dropping to others)
    // golden eggs (fewest egg rolls to clear). Perfect run, aliens still where they spawn: 2 rolls (5 aliens).
    // 3 eggs <= 2 (set by play-testing), 2 eggs <= 4, 1 egg <= 5 (one roll per alien), more = none
    eggs: [2, 4, 5],
    name: '1-1', world: 1, theme: 0, e3Stay: true,
    map: [
      '      a  a            ',
      '   ##########         ',
      '                      ',
      '                      ',
      '#########   ######    ',
      '                      ',
      '             a        ',
      '        ##########    ',
      '                      ',
      '    r           a     ',
      '######################',
      '                      ',
      '          P           ',
      '######################',
    ],
    pillars: [[7, 3, 3], [9, 6, 3], [14, 3, 2], [17, 9, 2]],
  },
  {
    // 1-2 (owner's layout)
    // golden eggs (fewest egg rolls to clear). Perfect run, aliens still where they spawn: 2 rolls (12 aliens).
    // 3 eggs <= 2 (perfect), 2 eggs <= 4, 1 egg <= 12 (one roll per alien), more = none
    eggs: [2, 4, 12],
    name: '1-2', world: 1, theme: 0, bridge: false,
    map: [
      '                      ',
      '                      ',
      '                      ',
      '       a       a      ',
      '       #########      ',
      '                      ',
      '   a              a   ',
      '####      ####    ####',
      '                      ',
      '       a        a     ',
      '      ############    ',
      '                      ',
      '  a a a    P   aa a   ',
      '######################',
    ],
    pillars: [[10, 6, 2], [10, 3, 2], [10, 0, 2], [13, 6, 2], [13, 3, 2], [13, 0, 2]],
  },
  {
    // 1-3 COMBO ALLEY: long ledges with aliens lined up, so one good roll makes a big combo
    // golden eggs (fewest egg rolls to clear). Perfect run, aliens still where they spawn: 2 rolls (12 aliens).
    // 3 eggs <= 2 (perfect), 2 eggs <= 4, 1 egg <= 12 (one roll per alien), more = none
    eggs: [2, 4, 12],
    name: '1-3', world: 1, theme: 1,
    map: [
      '                      ',
      '                      ',
      '                      ',
      '     a  a   a  a      ',
      '   ################   ',
      '                      ',
      '   r             r    ',
      '########    #######   ',
      '                      ',
      '    a a a    a a a    ',
      '######################',
      '                      ',
      '          P           ',
      '######################',
    ],
    pillars: [],
  },
  {
    // 1-4 SNIPER LEDGES (owner's layout): the first e2 stage; hide behind the floor walls, then climb up and egg the turrets
    // golden eggs (fewest egg rolls to clear). Perfect run, aliens still where they spawn: 2 rolls (9 aliens).
    // 3 eggs <= 2 (perfect), 2 eggs <= 4, 1 egg <= 9 (one roll per alien), more = none
    eggs: [2, 4, 9],
    name: '1-4', world: 1, theme: 1,
    map: [
      '   s              s   ',
      '######          ######',
      '                      ',
      '        a  r          ',
      '      ##########      ',
      '                      ',
      '   a              a   ',
      '#######        #######',
      '                      ',
      '         s            ',
      '       ########       ',
      '                      ',
      '  P             a  a  ',
      '######################',
    ],
    pillars: [[7, 0, 2], [14, 0, 2]],
  },
  {
    // 1-5 WATERFALL CASCADE (owner's layout): kick the top-left egg right and it rolls ledge to ledge
    // golden eggs (fewest egg rolls to clear). 5.5: owner set 3 golden eggs at 2 rolls (13 aliens).
    // 3 eggs <= 2 (perfect), 2 eggs <= 5, 1 egg <= 13 (one roll per alien), more = none
    eggs: [2, 5, 13],
    name: '1-5', world: 1, theme: 0, bridge: false,
    map: [
      '                      ',
      '                      ',
      '                      ',
      '   a  a  a       s    ',
      '   ##########   ######',
      '                      ',
      '       r   a  a       ',
      '     #############    ',
      '                      ',
      '   a  r          a  a ',
      '########      ########',
      '                      ',
      '  P            a  a   ',
      '######################',
    ],
    pillars: [[11, 0, 5]],
  },
  {
    // 1-6 FIRST SPIN (owner's layout): one e4 between two floor walls, to learn its spin before 1-7
    // golden eggs (fewest egg rolls to clear). Perfect run, aliens still where they spawn: 2 rolls (8 aliens).
    // 3 eggs <= 2 (set by play-testing), 2 eggs <= 4, 1 egg <= 8 (one roll per alien), more = none
    eggs: [2, 4, 8],
    name: '1-6', world: 1, theme: 2, bridge: false,
    propPos: { alien_portal: [0, -0.75, 0.85] }, // on the open floor between the two floor walls (not cramped under the right ledge), forward onto the ground so it doesn't float in front of the lake
    map: [
      '                      ',
      '                      ',
      '                      ',
      '    a     a     a     ',
      '  #################   ',
      '                      ',
      '      r        r      ',
      '    ####      ####    ',
      '                      ',
      '   a              a   ',
      '#########    #########',
      '                      ',
      '  P         m         ',
      '######################',
    ],
    pillars: [[8, 0, 2], [13, 0, 2]],
  },
  {
    // 1-7 SPIN BUMPERS (owner's layout): e4s guard the top ledge; a rolling egg bounces off a spinning e4
    // golden eggs (fewest egg rolls to clear). Perfect run, aliens still where they spawn: 5 rolls (11 aliens).
    // 3 eggs <= 4 (set by play-testing), 2 eggs <= 6, 1 egg <= 11 (one roll per alien), more = none
    eggs: [4, 6, 11],
    name: '1-7', world: 1, theme: 2,
    map: [
      '                      ',
      '                      ',
      '                      ',
      '    m     P   m       ',
      '    ##############    ',
      '                      ',
      '    a      m     a    ',
      '######   ####   ######',
      '                      ',
      '   a              a   ',
      '#######        #######',
      '                      ',
      '   aa            aa   ',
      '######################',
    ],
    pillars: [[5, 6, 2], [9, 9, 2], [12, 9, 2], [16, 6, 2]],
  },
  {
    // 1-8 FINAL EXAM (owner's platforms): every World 1 skill, each with a combo reward: pairs by walls, a turret guarding a pair, e4 bumpers, two e3s
    // golden eggs (fewest egg rolls to clear). Perfect run, aliens still where they spawn: 3 rolls (13 aliens).
    // 3 eggs <= 4 (set by play-testing), 2 eggs <= 6, 1 egg <= 13 (one roll per alien), more = none
    eggs: [4, 6, 13],
    name: '1-8', world: 1, theme: 3,
    map: [
      '       a a  m         ',
      '      ##########      ',
      '                      ',
      '     a a s     a  m   ',
      '    ######  ##########',
      '                      ',
      '                  s   ',
      '   ##    #############',
      '                      ',
      '       a a            ',
      '      #############   ',
      '                      ',
      '      P    r     r    ',
      '######################',
    ],
    pillars: [[6, 3, 2], [11, 3, 2], [12, 6, 2]],
  },
  {
    // BOSS: GORGO, the end of World 1
    name: 'GORGO', world: 1, theme: 4, boss: 'monster', bridge: false,
    // owner's layout, 22 tiles wide (other stages are 20): three 4-tile shelves 5 up, a stone
    // block at each wall. The ground is raised 5 tiles on a solid
    // stone wall (base: 5), so the fight sits in the middle of the screen.
    base: 5,
    map: [
      '                      ',
      '                      ',
      '                      ',
      '   ####  ####  ####   ',
      '                      ',
      '                      ',
      '                      ',
      '   P                  ',
      '######################',
      '######################',
      '######################',
      '######################',
      '######################',
      '######################',
    ],
    pillars: [[0, 5, 3], [21, 5, 3]],
  },
];

// Levels taken out of the game for now (the owner will ask for them back). Not played or listed;
// move a block back into STAGES above to restore it.
export const SHELVED_STAGES = [
  // the owner's 1-5, 1-7 and 1-8 before the Nov 2026 redesign (same layouts, kept here)
  {
    // 1-5 (owner's layout)
    name: 'WATERFALL RUINS', theme: 0,
    map: [
      '                    ',
      '                    ',
      '                    ',
      '  a      ra        s',
      '######  ####  ######',
      '                    ',
      '       r      a     ',
      '     ######  ###  ##',
      '                    ',
      '                r   ',
      '#########    #######',
      '                    ',
      ' P             a  ra',
      '####################',
    ],
    pillars: [[9, 0, 5], [10, 6, 2], [11, 9, 2]],
  },
  {
    // 1-7 (owner's layout): the e4 stage
    name: 'SPIN FIELD', theme: 2,
    map: [
      '                    ',
      '                    ',
      '                    ',
      '   m     P      m   ',
      '   ##############   ',
      '                    ',
      '   a      m     a   ',
      '#####   ####   #####',
      '                    ',
      '   m            m   ',
      '######        ######',
      '                    ',
      '  aa            aa  ',
      '####################',
    ],
    pillars: [[4, 6, 2], [8, 9, 2], [11, 9, 2], [15, 6, 2]],
  },
  {
    // 1-8 (owner's layout)
    name: 'MIXED BAG', theme: 3,
    map: [
      '        a  m        ',
      '     ##########     ',
      '                    ',
      '     a  s      m    ',
      '   ######  #########',
      '                    ',
      '         a   a    s ',
      '  ##    ############',
      '                    ',
      '      a a           ',
      '     #############  ',
      '                    ',
      '     P           r  ',
      '####################',
    ],
    pillars: [[5, 3, 2], [10, 3, 2], [11, 6, 2]],
  },
  {
    name: 'CANOPY CLIMB', theme: 1,
    map: [
      '   a                ',
      ' ######    #######  ',
      '                    ',
      '           s        ',
      '     ########       ',
      '                    ',
      ' a             a    ',
      '####   ####   ######',
      '                    ',
      '    r      r    s   ',
      '  ##########    ### ',
      '                    ',
      '         P      a   ',
      '####################',
    ],
    pillars: [[1, 12, 2], [17, 12, 2], [19, 6, 2], [7, 3, 2]],
  },
  {
    // owner's sketch: a top ledge with a sunken middle where two e4s pace between walls,
    // shooter ledges below, an e1 corridor walled off on the left and a floor split by two walls
    name: 'SUNKEN GATE', theme: 2,
    map: [
      '  s            s    ',
      '######       #######',
      '                    ',
      '       m   m        ',
      '     #########      ',
      '                    ',
      ' s              s   ',
      '#########   ####### ',
      '                    ',
      '    a aa     r  aa  ',
      '################### ',
      '                    ',
      ' P    a a     s s   ',
      '####################',
    ],
    pillars: [[5, 9, 3], [13, 9, 3], [8, 3, 3], [4, 0, 3], [13, 0, 3]],
  },
  {
    // owner's sketch: an e3 hive - a full-width top ledge with two short walls, then three floors
    // split down the middle by one tall wall, rooms packed with bouncing e3s and e1 patrols
    name: 'BOUNCE HIVE', theme: 3, bridge: false,
    map: [
      '                    ',
      '                    ',
      '                    ',
      '  r    a aa a   r   ',
      '####################',
      '                    ',
      '  r r        r r  r ',
      '##########  ########',
      '                    ',
      '   r  rr    r r r   ',
      '##########  ########',
      '                    ',
      ' P   r r     aa a a ',
      '####################',
    ],
    pillars: [[5, 9, 2], [14, 9, 2], [6, 6, 3], [12, 6, 3], [10, 0, 9]],
  },
  {
    // from the owner's sketch: two walled vaults of e1s under a long top ledge guarded by e2s,
    // a row of small shooter perches with an e4 on the left ledge, two e4s patrolling the long
    // ledge and an e1 tunnel along the floor (drop through the ledge to get in)
    name: 'TWIN VAULTS', theme: 1,
    map: [
      '      s     s       ',
      '   ##############   ',
      '                    ',
      '  aaa          a aa ',
      '#######      #######',
      '                    ',
      ' m    s   s   s   s ',
      '###  ##  ##  ##  ###',
      '                    ',
      '     m         m    ',
      '####################',
      '                    ',
      ' P      a  a a  a   ',
      '####################',
    ],
    pillars: [[6, 9, 3], [13, 9, 3]],
  },
];

// Levels only the level editor offers (Start from / Save to); never played in ARCADE or listed on the title.
// peaceful: no enemies spawn, the level never clears and no Hunter Saucer comes, so you can just move around.
export const EDITOR_STAGES = [
  {
    // practice: platforms only, for trying out movement, jumps and drop-throughs
    name: '1-S', world: 1, theme: 0, peaceful: true,
    map: [
      '                    ',
      '   ##############   ',
      '                    ',
      '                    ',
      '#######      #######',
      '                    ',
      '                    ',
      '    ############    ',
      '                    ',
      '                    ',
      '#####   ####   #####',
      '                    ',
      '         P          ',
      '####################',
    ],
    pillars: [],
  },
];

export const COLS = 20, ROWS = 14;

// ---- levels saved from the level editor --------------------------------------------------------
// The editor can save a layout over one of the levels above. Saves are kept in this browser
// (localStorage), keyed by the built-in level's name, and replace that level when the game loads.
// To make a save permanent for everyone, COPY LEVEL in the editor and paste it into STAGES.
const SAVES_KEY = 'degb-level-saves';
const clone = (o) => JSON.parse(JSON.stringify(o));
// World 1 grew from 5 stages to 8 (Nov 2026): the old 1-4 and 1-5 are now 1-7 and 1-8, so move any
// editor saves made under the old names once, before the new 1-4 and 1-5 could pick them up
try {
  if (!localStorage.getItem('degb-saves-w1-8')) {
    const sv = JSON.parse(localStorage.getItem(SAVES_KEY) || '{}');
    const moved = {};
    for (const [k, v] of Object.entries(sv)) moved[{ '1-4': '1-7', '1-5': '1-8' }[k] || k] = v;
    localStorage.setItem(SAVES_KEY, JSON.stringify(moved));
    localStorage.setItem('degb-saves-w1-8', '1');
  }
} catch { /* storage blocked: nothing saved to move */ }
// Nov 2026: Sniper Ledges moved up to 1-3 and the owner's 1-3 moved to 1-5: swap any saves under those names once
try {
  if (!localStorage.getItem('degb-saves-swap35')) {
    const sv = JSON.parse(localStorage.getItem(SAVES_KEY) || '{}');
    const a = sv['1-3'], b = sv['1-5'];
    delete sv['1-3']; delete sv['1-5'];
    if (a) sv['1-5'] = a;
    if (b) sv['1-3'] = b;
    localStorage.setItem(SAVES_KEY, JSON.stringify(sv));
    localStorage.setItem('degb-saves-swap35', '1');
  }
} catch { /* storage blocked */ }
// Nov 2026 redesign of 1-5, 1-7 and 1-8: editor saves made on the old layouts are kept, under new names, so
// they don't replace the new levels (open them from the browser's storage if ever needed)
try {
  if (!localStorage.getItem('degb-saves-redesign578')) {
    const sv = JSON.parse(localStorage.getItem(SAVES_KEY) || '{}');
    for (const n of ['1-5', '1-7', '1-8']) if (sv[n]) { sv[n + ' (old save)'] = sv[n]; delete sv[n]; }
    localStorage.setItem(SAVES_KEY, JSON.stringify(sv));
    localStorage.setItem('degb-saves-redesign578', '1');
  }
} catch { /* storage blocked */ }
// then Combo Alley moved up to 1-3 and Sniper Ledges to 1-4: swap saves under those names once
try {
  if (!localStorage.getItem('degb-saves-swap34')) {
    const sv = JSON.parse(localStorage.getItem(SAVES_KEY) || '{}');
    const a = sv['1-3'], b = sv['1-4'];
    delete sv['1-3']; delete sv['1-4'];
    if (a) sv['1-4'] = a;
    if (b) sv['1-3'] = b;
    localStorage.setItem(SAVES_KEY, JSON.stringify(sv));
    localStorage.setItem('degb-saves-swap34', '1');
  }
} catch { /* storage blocked */ }
export const BUILTIN_STAGES = STAGES.map(clone);
function readSaves() { try { return JSON.parse(localStorage.getItem(SAVES_KEY) || '{}') || {}; } catch { return {}; } }
function writeSaves(sv) { try { localStorage.setItem(SAVES_KEY, JSON.stringify(sv)); return true; } catch { return false; } }
/** Has level i been changed in the editor (in this browser)? */
export function isSaved(i) { return !!BUILTIN_STAGES[i] && !!readSaves()[BUILTIN_STAGES[i].name]; }
/** Save a stage over level i. Returns false if the browser would not store it. */
export function saveLevel(i, stage) {
  if (!BUILTIN_STAGES[i]) return false;
  const sv = readSaves(); sv[BUILTIN_STAGES[i].name] = clone(stage);
  if (!writeSaves(sv)) return false;
  STAGES[i] = withBuiltin(i, clone(stage));
  return true;
}
/**
 * A saved layout keeps what the built-in level has that the layout itself doesn't carry: its boss,
 * and its arena width (an older, narrower save is widened to fit, ledges at the walls extended).
 */
function withBuiltin(i, st) {
  const b = BUILTIN_STAGES[i];
  if (b.boss && !st.boss) st.boss = b.boss;
  if (b.tutorial) st.tutorial = true;
  if (b.e3Stay && st.e3Stay === undefined) st.e3Stay = true; // saves made before the setting existed
  return widenStage(st, stageCols(b));
}
/** Widen a stage to `cols` columns, adding them evenly at both walls (tiles touching a wall carry on). */
export function widenStage(st, cols) {
  const w = stageCols(st);
  if (cols <= w) return st;
  const left = Math.floor((cols - w) / 2), right = cols - w - left;
  st.map = st.map.map((row) => {
    row = row.padEnd(w);
    return (row[0] === '#' ? '#' : ' ').repeat(left) + row + (row[w - 1] === '#' ? '#' : ' ').repeat(right);
  });
  st.pillars = (st.pillars || []).map(([c, y, h]) => [c + left, y, h]);
  return st;
}
/** Narrow a stage to `cols` columns, cutting evenly at both walls. */
export function narrowStage(st, cols) {
  const w = stageCols(st);
  if (cols >= w) return st;
  const left = Math.floor((w - cols) / 2);
  st.map = st.map.map((row) => row.padEnd(w).slice(left, left + cols));
  st.pillars = (st.pillars || []).filter(([c]) => c >= left && c < left + cols).map(([c, y, h]) => [c - left, y, h]);
  return st;
}
/** Put level i back to its built-in layout. */
export function revertLevel(i) {
  if (!BUILTIN_STAGES[i]) return;
  const sv = readSaves(); delete sv[BUILTIN_STAGES[i].name]; writeSaves(sv);
  STAGES[i] = clone(BUILTIN_STAGES[i]);
}
const BUILTIN_EDITOR = EDITOR_STAGES.map(clone);
/** Editor-only stage j: saved over in this browser? */
export function isEditorSaved(j) { return !!BUILTIN_EDITOR[j] && !!readSaves()[BUILTIN_EDITOR[j].name]; }
export function saveEditorStage(j, stage) {
  if (!BUILTIN_EDITOR[j]) return false;
  const sv = readSaves(); sv[BUILTIN_EDITOR[j].name] = clone(stage);
  if (!writeSaves(sv)) return false;
  EDITOR_STAGES[j] = withEditorBuiltin(j, clone(stage));
  return true;
}
export function revertEditorStage(j) {
  if (!BUILTIN_EDITOR[j]) return;
  const sv = readSaves(); delete sv[BUILTIN_EDITOR[j].name]; writeSaves(sv);
  EDITOR_STAGES[j] = clone(BUILTIN_EDITOR[j]);
}
function withEditorBuiltin(j, st) {
  if (BUILTIN_EDITOR[j].peaceful) st.peaceful = true;
  return st;
}
for (const [name, st] of Object.entries(readSaves())) {
  const j = BUILTIN_EDITOR.findIndex((b) => b.name === name);
  if (j >= 0 && st && Array.isArray(st.map)) EDITOR_STAGES[j] = withEditorBuiltin(j, st);
}
for (const [name, st] of Object.entries(readSaves())) {
  const i = BUILTIN_STAGES.findIndex((b) => b.name === name);
  if (i >= 0 && st && Array.isArray(st.map)) STAGES[i] = withBuiltin(i, st);
}

// world names: shown big on the stage intro, with the level's own name (e.g. 1-1) underneath
export const WORLD_NAMES = ['Jungle Dawn', '', '', '', '', ''];
// mutable: each Level sets x0/x1 for its own width (see Level)
export const ARENA = { x0: -10, x1: 10, top: 14.5 };
/** Width in tiles of a stage: 20, or more when its map rows are longer (wider arenas). */
export function stageCols(stage) {
  return Math.max(COLS, stage.cols || 0, ...(stage.map || []).map((r) => r.length));
}

export class Level {
  constructor(stage) {
    this.stage = stage;
    // most stages are 20 tiles wide; a stage can be wider (its map rows are longer), e.g. the boss
    // arena. The arena (walls, physics bounds) follows: x runs from -cols/2 to +cols/2.
    this.cols = stageCols(stage);
    const H = this.H = this.cols / 2;
    ARENA.x0 = -H; ARENA.x1 = H;
    this.segments = [];
    this.spawns = [];
    this.player = { x: 0, y: 0 };
    const map = stage.map;
    for (let r = 0; r < ROWS; r++) {
      const row = map[r] || '';
      let c = 0;
      while (c < this.cols) {
        const ch = row[c] || ' ';
        if (ch === '#') {
          let e = c;
          while (e + 1 < this.cols && row[e + 1] === '#') e++;
          const base = stage.base || 0; // rows of solid wall under a raised ground
          this.segments.push({ x0: c - H, x1: e + 1 - H, y: ROWS - 1 - r, floor: r >= ROWS - 1 - base, buried: r > ROWS - 1 - base, c0: c, c1: e });
          c = e + 1;
          continue;
        }
        const x = c - H + 0.5, y = ROWS - 2 - r;
        if (ch === 'P') this.player = { x, y };
        else if ('asmr'.includes(ch)) this.spawns.push({ type: { a: 'basic', s: 'shooter', m: 'mean', r: 'round' }[ch], x, y });
        c++;
      }
    }
    if (stage.peaceful) this.spawns = [];
    // solid pillars: a wall box in the lane, plus a standable top
    this.walls = [];
    // a wall painted up to just under a ledge (the editor paints the cells between two platforms)
    // is stretched the last tile into the ledge, so it reads as holding it up: no gap, no grass cap
    this.pillars = (stage.pillars || []).map(([c, y, h]) => {
      const top = y + h;
      const s = this.segments.find((q) => !q.floor && !q.pillar && q.y - top > 0.01 && q.y - top <= 1.01 && q.x0 <= c - H && q.x1 >= c - H + 1);
      return s ? [c, y, s.y - y] : [c, y, h];
    });
    for (const [c, y, h] of this.pillars) {
      const w = { x0: c - H, x1: c - H + 1, y0: y, y1: y + h };
      this.walls.push(w);
      // no standing spot on top when a ledge sits on it, or just above it (a wall ending under a ledge's
      // underside, one tile down, holds that ledge up: its top is hidden inside the ledge)
      if (!this.segments.some((s) => !s.floor && s.y > w.y1 - 0.01 && s.y < w.y1 + 1.05 && s.x0 <= w.x0 && s.x1 >= w.x1)) {
        this.segments.push({ x0: w.x0, x1: w.x1, y: w.y1, floor: false, pillar: true, c0: c, c1: c });
      }
    }
  }

  /** Solid pillar containing the point (x, y), if any. */
  wallAt(x, y, r = 0) {
    for (const w of this.walls) if (x + r > w.x0 && x - r < w.x1 && y + r > w.y0 && y - r < w.y1) return w;
    return null;
  }

  /**
   * Push a body {x, y, hw, h} out of the pillars after it moved from (px, py).
   * Returns -1/1 when it hit a pillar side (like the arena walls), else 0.
   */
  collideWalls(b, px, py) {
    let hit = 0;
    const h = b.h || 1;
    for (const w of this.walls) {
      if (!(b.x + b.hw > w.x0 && b.x - b.hw < w.x1 && b.y < w.y1 && b.y + h > w.y0)) continue;
      if (py >= w.y1 - 0.06) continue; // coming down onto the top: the landing test handles it
      if (py + h <= w.y0 + 0.06 && b.vy > 0) { b.y = w.y0 - h; b.vy = 0; continue; } // head bump
      if (px <= (w.x0 + w.x1) / 2) { b.x = w.x0 - b.hw; hit = 1; } else { b.x = w.x1 + b.hw; hit = -1; }
    }
    return hit;
  }

  /** One-way landing test for an entity that moved from prevY to y this frame. */
  land(x, hw, prevY, y, ignorePlatforms = false) {
    let best = null;
    for (const s of this.segments) {
      if (ignorePlatforms && !s.floor && !s.pillar) continue; // dropping through ledges, but wall tops stay solid
      if (x + hw * 0.7 <= s.x0 || x - hw * 0.7 >= s.x1) continue;
      if (prevY >= s.y - 0.001 && y <= s.y && (best === null || s.y > best)) best = s.y;
    }
    return best;
  }

  /** Is there ground at (x, y)? Used by AI for edge detection. */
  groundAt(x, y) {
    for (const s of this.segments) if (Math.abs(s.y - y) < 0.06 && x > s.x0 && x < s.x1) return s;
    return null;
  }

  /** Platform reachable above (for AI jumps). */
  platformAbove(x, y, minDy = 1.5, maxDy = 3.4) {
    for (const s of this.segments) {
      const dy = s.y - y;
      if (dy > minDy && dy < maxDy && x > s.x0 + 0.3 && x < s.x1 - 0.3) return s;
    }
    return null;
  }

  /** Build the visual platforms (merged into a few meshes). */
  buildMeshes() {
    const H = this.H;
    const raw = new THREE.Group();
    const bridgeRaw = new THREE.Group(); // planks: their own mesh, so the bridge can sag under weight
    const rnd = mulberry(this.stage.name.length * 977);
    const pick = (arr) => arr[(rnd() * arr.length) | 0];
    const range = (a, b) => a + rnd() * (b - a);
    const BLOCKS = ['BlockA', 'BlockB', 'BlockC', 'BlockD', 'BlockE', 'BlockV', 'BlockV2', 'BlockA', 'BlockC', 'BlockV'];
    const FLOOR = ['BlockA', 'BlockB', 'BlockC', 'BlockE'];
    const BOULDERS = ['Boulder1', 'Boulder2', 'Boulder3'];
    const decor = decorSet(this.stage);
    // every placed piece gets its own depth, tilt, offset and mirroring, so a
    // row of tiles never reads as one stamped, ruler-straight strip
    const vary = (o, k = 1) => {
      if (rnd() < 0.5) o.scale.x *= -1;
      o.scale.y *= 1 + (rnd() - 0.3) * 0.55 * k; // deeper or shallower; the top stays on the walk line
      o.scale.z *= 1 + (rnd() - 0.5) * 0.14 * k;
      o.position.y += (rnd() - 0.5) * 0.045 * k;
      o.position.z += (rnd() - 0.5) * 0.16 * k;
      o.rotation.y = (rnd() - 0.5) * 0.09 * k;
      o.rotation.z = (rnd() - 0.5) * 0.04 * k;
      return o;
    };
    const boulder = (x, y, z, s, name = pick(BOULDERS)) => {
      const b = decorTint(A.clone(name), decor);
      b.position.set(x, y, z);
      b.scale.set(s * range(0.85, 1.2), s * range(0.8, 1.15), s * range(0.85, 1.15));
      b.rotation.set(range(-0.3, 0.3), rnd() * 6.28, range(-0.25, 0.25));
      raw.add(b);
    };
    for (const s of this.segments) {
      if (s.pillar) continue;
      for (let c = s.c0; c <= s.c1; c++) {
        const x = c - H + 0.5;
        if (s.floor && c >= H - 3 && c <= H + 2 && this.stage.bridge !== false) {
          // rope bridge section of the floor
          for (let k = 0; k < 2; k++) {
            const p = A.clone('Plank');
            p.position.set(x - 0.25 + k * 0.5, s.y, 0);
            p.rotation.z = (rnd() - 0.5) * 0.06;
            p.rotation.y = (rnd() - 0.5) * 0.08;
            p.scale.set(1.15, 1, 1.25 + (rnd() - 0.5) * 0.15);
            bridgeRaw.add(p);
          }
          continue;
        }
        if (s.buried) continue; // the wall under a raised ground is built below, in one piece
        let b = vary(A.clone(s.floor ? pick(FLOOR) : pick(BLOCKS)), s.floor ? 0.7 : 1);
        // ledge tiles over a supporting wall (the wall's column and one each side) get one fixed,
        // mirrored look, so every wall meets its ledge the same way (the random pick above still
        // runs, keeping the rest of the level unchanged)
        const held = !s.floor && this.walls.find((w) => Math.abs(w.y1 - s.y) < 0.01 && Math.abs(w.x0 + 0.5 - x) < 1.1);
        if (held) {
          const off = Math.round(x - (held.x0 + 0.5)); // -1, 0, 1
          b = A.clone(off === 0 ? 'BlockA' : 'BlockC');
          if (off > 0) b.scale.x *= -1;
        }
        b.position.x += x;
        b.position.y += s.y;
        raw.add(b);
        if (s.floor && !this.stage.base) { // a raised ground has its stone wall underneath instead
          const deep = vary(A.clone(pick(FLOOR)), 1.2);
          deep.position.x += x;
          deep.position.y += s.y - 0.8;
          deep.position.z += 0.1;
          deep.scale.multiply(new THREE.Vector3(1, 1.2, 1.05));
          raw.add(deep);
        }
      }
      if (s.floor && !s.buried) {
        // the ground carries on under the border walls on both sides, so there's never a gap
        // between the floor and the wall (its own random sequence: the rest of the level stays put)
        const r2 = mulberry(this.stage.name.length * 131 + Math.round(s.y) * 7 + 3);
        const pk = (arr) => arr[(r2() * arr.length) | 0];
        for (const [edge, side] of [[s.c0 === 0, -1], [s.c1 === this.cols - 1, 1]]) {
          if (!edge) continue;
          for (let k = 0; k < 4; k++) {
            const x = side * (H + 0.5 + k * 0.85);
            const b = A.clone(pk(FLOOR));
            if (r2() < 0.5) b.scale.x *= -1;
            b.scale.y *= 1 + (r2() - 0.3) * 0.3;
            b.position.set(x, s.y + (r2() - 0.5) * 0.03, (r2() - 0.5) * 0.12);
            raw.add(b);
            if (!this.stage.base) {
              const deep = A.clone(pk(FLOOR));
              deep.position.set(x, s.y - 0.8, 0.1);
              deep.scale.multiply(new THREE.Vector3(r2() < 0.5 ? -1 : 1, 1.2, 1.05));
              raw.add(deep);
            }
          }
        }
      }
      if (!s.floor) {
        // ledges touching the arena edge carry on into the border wall
        for (const [edge, side] of [[s.c0 === 0, -1], [s.c1 === this.cols - 1, 1]]) {
          if (!edge) continue;
          for (let k = 0; k < 2; k++) {
            const b = vary(A.clone(pick(BLOCKS)), 0.6);
            b.position.x += side * (H + 0.5 + k * 0.9);
            b.position.y += s.y;
            b.position.z -= 0.1;
            raw.add(b);
          }
        }
        for (const [ex, side] of [[s.x1, 1], [s.x0, -1]]) {
          if ((side < 0 && s.c0 === 0) || (side > 0 && s.c1 === this.cols - 1)) continue;
          const cap = vary(A.clone(rnd() < 0.5 ? 'BlockCap' : 'BlockCap2'), 0.8);
          cap.scale.x = Math.abs(cap.scale.x) * side;
          cap.position.x += ex;
          cap.position.y += s.y;
          raw.add(cap);
          // a chunky boulder often props up the end of a ledge
          if (rnd() < 0.55) boulder(ex - side * range(0.1, 0.4), s.y - range(0.75, 1.0), range(-0.4, 0.1), range(0.38, 0.55));
        }
        // loose boulders wedged under the ledge break up its bottom edge
        const n = 1 + Math.floor((s.x1 - s.x0) / 2.6);
        for (let i = 0; i < n; i++) {
          const bx = range(s.x0 + 0.5, s.x1 - 0.5);
          if (this.walls.some((w) => Math.abs(w.y1 - s.y) < 0.01 && bx > w.x0 - 0.7 && bx < w.x1 + 0.7)) continue;
          boulder(bx, s.y - range(0.72, 1.0), range(-0.45, 0.15), range(0.28, 0.5));
        }
      }
    }
    // a raised ground stands on a wall of the same big stacked boulders as the side border walls,
    // laid in rows across the arena from below the waterline up to just under the walk line
    if (this.stage.base) {
      const top = Math.max(...this.segments.filter((q) => q.floor).map((q) => q.y)) - 0.9;
      for (let y = -2.2; y < top - 0.3;) {
        let sc = 1.05 + rnd() * 0.3;
        if (y + 1.45 * sc > top) sc = Math.max(0.5, (top - y) / 1.45); // the top row stops under the walk line
        // (keep laying stones until the last one reaches into the right border wall, as the first does on the left)
        for (let x = -H - 0.6 + range(0, 0.6); x < H + 1.25;) {
          const w = A.clone(rnd() < 0.5 ? 'Wall' : 'Wall2');
          const s2 = sc * (0.92 + rnd() * 0.16);
          w.position.set(x, y + range(-0.05, 0.05), 0.15 + range(-0.12, 0.12));
          w.scale.set((rnd() < 0.5 ? -1 : 1) * s2, s2 * (0.95 + rnd() * 0.15), 1.25 * (0.92 + rnd() * 0.15));
          w.rotation.set(0, (rnd() - 0.5) * 0.16, (rnd() - 0.5) * 0.12);
          raw.add(w);
          x += 1.25 * s2;
        }
        y += 1.4 * sc;
      }
    }
    // the floor: boulders along the waterline and flanking the bridge
    for (const x of [-3.5, 3.5]) boulder(x + range(-0.15, 0.15), -0.95, range(1.1, 1.3), range(0.55, 0.7), 'Boulder3');
    for (let i = 0; i < 8; i++) {
      const x = range(-H + 0.5, H - 0.5);
      if (Math.abs(x) < 4) continue;
      boulder(x, range(-1.8, -1.45), range(1.15, 1.6), range(0.4, 0.7));
    }
    // stone pillars behind the walking lane, crowned with grass
    for (const [c, y, h] of this.pillars || []) {
      const px = c - H + 0.5;
      // holding up a ledge: the ledge sits on the wall's top, or just above it (the wall ends under its underside)
      const holds = this.segments.some((s) => !s.pillar && !s.floor && s.y > y + h - 0.01 && s.y < y + h + 1.05 && s.x0 <= c - H && s.x1 >= c - H + 1);
      for (let k = 0; k < h; k++) {
        const pick2 = rnd() < 0.5, flip = rnd() < 0.5;
        const p = A.clone(holds || pick2 ? 'Pillar' : 'Pillar2'); // walls holding up a ledge all use the same stacked stone
        // jitter is always drawn (keeps the rest of the level's layout unchanged) but ignored for
        // walls that hold up a ledge: those are built identically every time
        const jx = range(-0.03, 0.03), jz = range(-0.05, 0.05), ry = range(-0.08, 0.08), sx = range(1.0, 1.06), sz = range(1.6, 1.75);
        if (holds) {
          // stones sized to fit the wall exactly, so the top one ends inside the ledge (1.03 each used to
          // add up on tall walls until the top stone poked out through the ledge's grass)
          const sy = Math.min(1.03, (h - 0.2) / h);
          p.position.set(px, y - 0.1 + k * sy, 0);
          p.scale.set(k % 2 ? -1.03 : 1.03, sy, 1.68);
        } else {
          p.position.set(px + jx, y - 0.1 + k * 1.03, jz);
          p.rotation.y = ry;
          p.scale.set((flip ? -1 : 1) * sx, 1.03, sz);
        }
        raw.add(p);
      }
      if (holds) continue; // its top sits inside the ledge: no grassy cap poking through
      const cap = A.clone('PillarCap');
      cap.position.set(px, y + h - 0.05, 0);
      cap.rotation.y = range(-0.1, 0.1);
      cap.scale.set(1, 1, 1.55);
      raw.add(cap);
    }
    // plants along the back edge of the ledges, in uneven clumps
    const PLANTS = (DECOR[decor] && DECOR[decor].plants) || [['Fern', 0.36, 0.6], ['Bush', 0.7, 1.1], ['Bush2', 0.7, 1.1], ['RedLeaf', 0.32, 0.5], ['Flower', 0.8, 1.3], ['FlowerRed', 0.8, 1.3]];
    for (const s of this.segments) {
      if (s.pillar || s.buried) continue;
      const n = s.floor ? 7 : Math.max(1, Math.round((s.x1 - s.x0) / 2.6));
      for (let i = 0; i < n; i++) {
        const x = s.x0 + 0.4 + rnd() * (s.x1 - s.x0 - 0.8);
        if (s.floor && x > -3.2 && x < 3.2 && this.stage.bridge !== false) continue;
        for (let k = 0; k < (rnd() < 0.4 ? 2 : 1); k++) {
          const [name, s0, s1] = pick(PLANTS);
          const f = decorTint(A.clone(name), decor);
          f.scale.setScalar(range(s0, s1));
          f.position.set(x + (k ? range(-0.5, 0.5) : 0), s.y, -0.66 - rnd() * 0.28);
          f.rotation.y = (rnd() - 0.5) * 1.4;
          raw.add(f);
        }
      }
    }
    const merged = A.mergeStatic(raw);
    if (bridgeRaw.children.length) merged.add(makeSagging(A.mergeStatic(bridgeRaw), 1));
    // bridge ropes (sag a little less than the planks)
    const ropeMat = sagMaterial(new THREE.MeshStandardMaterial({ color: 0xd9b77a, roughness: 0.9 }), 0.7);
    for (const z of this.stage.bridge === false ? [] : [-0.95, 0.95]) {
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        pts.push(new THREE.Vector3(-3 + t * 6, 0.35 - Math.sin(t * Math.PI) * 0.25, z));
      }
      const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.035, 6), ropeMat);
      rope.castShadow = true;
      merged.add(rope);
      for (const x of [-3, 3]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0x6e4424, roughness: 0.9 }));
        post.position.set(x, 0.25, z);
        post.castShadow = true;
        merged.add(post);
      }
    }
    return merged;
  }
}

/**
 * Every three levels the foreground dressing changes a little (same models, new mix and colours):
 *  0  1-1..1-3 (and the tutorial): the classic jungle
 *  1  1-4..1-6: deeper jungle, more ferns and bushes, orange and yellow flowers, mossy grey boulders
 *  2  1-7, 1-8 and GORGO: the alien invasion, glowing cyan and magenta flowers, purple leaves, purple-tinged rock
 */
export function decorSet(stage) {
  if (!stage) return 0;
  if (stage.boss) return 2;
  const m = /^(\d+)-(\d+)$/.exec(stage.name || '');
  if (!m || +m[1] < 1) return 0;
  return Math.min(2, Math.floor((+m[2] - 1) / 3));
}
const DECOR = [
  { plants: null, tint: {} },
  { plants: [['Fern', 0.4, 0.66], ['Fern', 0.4, 0.66], ['Bush', 0.75, 1.15], ['Bush2', 0.75, 1.15], ['RedLeaf', 0.32, 0.5], ['Flower', 0.8, 1.2], ['FlowerRed', 0.8, 1.2]],
    tint: { Stone_A: { mul: '#b4bea6' }, Stone_B: { mul: '#a8b29a' }, Stone_C: { mul: '#bcc4ac' }, Flower_Petal: { set: '#ff8a12' }, Flower_PetalRed: { set: '#ffd21e' } } },
  { plants: [['Fern', 0.36, 0.6], ['Bush', 0.7, 1.05], ['RedLeaf', 0.34, 0.52], ['RedLeaf', 0.34, 0.52], ['Flower', 0.85, 1.3], ['FlowerRed', 0.85, 1.3]],
    tint: { Stone_A: { mul: '#c6b0d0' }, Stone_B: { mul: '#b8a2c4' }, Stone_C: { mul: '#ccb6d6' }, RedLeaf_Mat: { set: '#7b2fe0' },
      Flower_Petal: { set: '#19d6ff', glow: 0.55 }, Flower_PetalRed: { set: '#ff2fd0', glow: 0.5 }, Flower_Center: { set: '#c8ff3a', glow: 0.4 } } },
];
const tintCache = new Map();
/** Recolour one decoration (its own materials, shared per set so they still merge into few meshes). */
function decorTint(o, set) {
  const T = DECOR[set] && DECOR[set].tint;
  if (!T) return o;
  o.traverse((c) => {
    if (!c.isMesh) return;
    const m = c.material, rule = T[m.name];
    if (!rule) return;
    const key = set + '|' + m.uuid;
    let n = tintCache.get(key);
    if (!n) {
      n = m.clone();
      n.onBeforeCompile = m.onBeforeCompile; n.customProgramCacheKey = m.customProgramCacheKey; // keep the detail shading
      n.userData = { ...m.userData };
      if (rule.mul) n.color.multiply(new THREE.Color(rule.mul));
      if (rule.set) n.color.set(rule.set);
      if (rule.glow && n.emissive) { n.emissive.set(rule.set); n.emissiveIntensity = rule.glow; }
      tintCache.set(key, n);
    }
    c.material = n;
  });
  return o;
}

export function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
