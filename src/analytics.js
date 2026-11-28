// Beta-test analytics: anonymous play events sent to the Dino Blast stats worker (Cloudflare), so we can see
// how far testers get, how long each stage takes, where they die and whether they replay for golden eggs.
//
// - No personal data: a random player id (kept on this device), a random id per visit, phone/PC, the game build.
// - Events are queued and sent in small batches (and when the page is hidden or closed) with sendBeacon,
//   a plain-text POST that needs no CORS preflight. If the stats worker is unreachable nothing breaks:
//   the events are simply dropped.
// - Add ?nostats to the address to play without sending anything (for your own testing).
import { isTouchDevice } from './engine/touch.js';

// The stats worker's address. If you name the Cloudflare worker something other than "dino-stats", change it here.
const ENDPOINT = 'https://dino-stats.ilyasghani24.workers.dev/e';
const BUILD = 'beta-2026-11-18';

const q = new URLSearchParams(location.search);
const url = q.get('stats') || ENDPOINT; // ?stats=<url> sends to another collector (testing)
const off = q.has('nostats');

const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const player = store.get('degb-an-player') || (() => { const id = rid(); store.set('degb-an-player', id); return id; })();
const session = rid();
const device = isTouchDevice() ? 'phone' : 'pc';
let queue = [];
let timer = 0;

// stages this player has cleared before (to spot replays of stages already beaten)
let cleared;
try { cleared = new Set(JSON.parse(store.get('degb-an-cleared') || '[]')); } catch { cleared = new Set(); }

function flush() {
  clearTimeout(timer); timer = 0;
  if (off || !queue.length) { queue = []; return; }
  const body = JSON.stringify({ p: player, s: session, v: BUILD, d: device, events: queue });
  queue = [];
  try {
    const blob = new Blob([body], { type: 'text/plain' });
    if (!(navigator.sendBeacon && navigator.sendBeacon(url, blob))) {
      fetch(url, { method: 'POST', body, mode: 'no-cors', keepalive: true }).catch(() => {});
    }
  } catch { /* never let stats break the game */ }
}

/** Record one event. type: session | stage_start | stage_clear | death | game_over | victory | quit */
export function track(type, data = {}) {
  if (off) return;
  queue.push({ type, ts: Date.now(), ...data });
  if (queue.length >= 12) flush();
  else if (!timer) timer = setTimeout(flush, 15000);
}

export function wasCleared(stage) { return cleared.has(stage); }
export function markCleared(stage) {
  if (cleared.has(stage)) return;
  cleared.add(stage);
  store.set('degb-an-cleared', JSON.stringify([...cleared]));
}
export { flush as flushStats };

// a closed tab or a phone switching apps: send what's queued now (the page may never come back)
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

track('session', { w: innerWidth, h: innerHeight });
