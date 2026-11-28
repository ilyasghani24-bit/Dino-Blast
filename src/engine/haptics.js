import { SETTINGS } from '../settings.js';

// Short phone vibrations on the big moments, paired with their sounds. Works on Android browsers;
// iPhones (Safari) don't let web pages vibrate, so there it simply does nothing. Options switch.
const can = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
export const HAPTICS_SUPPORTED = can;

const PATTERNS = {
  kill: (p) => [Math.min(45, 14 + 7 * ((p.combo || 1) - 1))], // a tiny tap, stronger with each combo
  hurt: () => [35, 45, 35],                                  // a firm double buzz
  bossstomp: () => [55],
  bosscrash: () => [80],
  bosshurt: () => [25],
  bossko: () => [140, 60, 220],                              // GORGO goes down: a long rumble
  extralife: () => [20, 40, 20],
  gameover: () => [220],
};

let last = 0;
export function haptic(name, p = {}) {
  if (!can || !SETTINGS.controls || SETTINGS.controls.haptics === false) return;
  const f = PATTERNS[name];
  if (!f) return;
  const now = performance.now();
  if (now - last < 60) return; // never a constant buzz
  last = now;
  try { navigator.vibrate(f(p)); } catch { /* not allowed yet (no tap so far): ignore */ }
}
