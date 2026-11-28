// Golden eggs, Overcooked style: every level has three targets for how FEW egg rolls it takes to clear it
// (an egg roll = a captured egg the dino hits; an egg set rolling by another rolling egg, a chain, is free).
//   rolls <= eggs[0]: 3 golden eggs   rolls <= eggs[1]: 2   rolls <= eggs[2]: 1   more: none
// The targets are set per level in level.js (`eggs: [3-egg, 2-egg, 1-egg]`): eggs[0] should be the fewest
// rolls the level can really be cleared in. A level without its own gets an estimate from its alien count.
const KEY = 'degb-golden-eggs-v2';

export function eggPar(stage, aliens) {
  if (!stage || stage.tutorial || stage.boss || stage.peaceful || !aliens) return null;
  if (stage.eggs) return stage.eggs.slice(0, 3);
  const g3 = Math.ceil(aliens / 2), step = Math.max(2, Math.round(g3 * 0.4));
  return [g3, g3 + step, g3 + step * 2];
}

export function eggRating(par, used) { return used <= par[0] ? 3 : used <= par[1] ? 2 : used <= par[2] ? 1 : 0; }

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }

/** Best result saved for a level: { r: golden eggs, used: fewest rolls }, or null. */
export function bestFor(name) { return load()[name] || null; }

/** Saves a result if it beats the best (fewer rolls). Returns true when it's a new best. */
export function saveResult(name, r, used) {
  const all = load(), old = all[name];
  if (old && old.used <= used) return false;
  all[name] = { r, used };
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode */ }
  return true;
}
