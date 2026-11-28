// Player-adjustable visual settings, saved in the browser between sessions.
// Everything that reads these does so every frame, so changes apply live.

export const DEFAULTS = {
  dof: { on: false, strength: 0, focus: 0.2 },  // background blur removed (always off)        // strength: blur radius in screen px for the farthest layer; focus: 0 near .. 1 far
  wind: { on: true, strength: 1, speed: 1, direction: 0 }, // direction in degrees: 0 = blowing right, 90 = up, 180 = left
  grade: { on: true, strength: 1 },                   // colour palette grade: pulls the 3D world and the painting into one palette
  graphics: { mode: 'auto', fps30: null },            // mode: 'auto' | 'high' | 'medium' | 'low' | 'saver' (see engine/perf.js); fps30: 30 FPS mode (null = automatic)
  controls: { quickDrop: false, haptics: true },      // quickDrop: one tap of DOWN (standing still) drops through a ledge; haptics: phone vibration
};

const KEY = 'degb-settings';
const clone = (o) => JSON.parse(JSON.stringify(o));

function load() {
  const s = clone(DEFAULTS);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) for (const g of Object.keys(s)) Object.assign(s[g], saved[g] || {});
  } catch { /* storage blocked or corrupt: use defaults */ }
  return s;
}

export const SETTINGS = load();

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(SETTINGS)); } catch { /* storage blocked */ }
}

export function resetSettings() {
  const d = clone(DEFAULTS);
  for (const g of Object.keys(d)) Object.assign(SETTINGS[g], d[g]);
  saveSettings();
}

/** Wind as a horizontal/vertical unit vector plus overall strength (0 when switched off). */
export function windVector() {
  const w = SETTINGS.wind;
  const a = (w.direction * Math.PI) / 180;
  return { x: Math.cos(a), y: Math.sin(a), strength: w.on ? w.strength : 0, speed: w.speed };
}
