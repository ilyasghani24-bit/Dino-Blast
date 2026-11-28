// Graphics profiles and automatic quality for phones.
//
// Phones run hot and lag mostly from three things: too many pixels (high-DPI screens), full-screen
// post effects (bloom, colour grade, anti-aliasing) and running faster than needed (120 Hz screens).
// Each profile trades those off. 'auto' picks a starting profile from the device and steps down
// while the game runs if it still cannot hold its frame rate.
//
//   maxPR / minPR  render resolution range (device pixels per CSS pixel); the game moves inside it
//   msaa           anti-aliasing samples on the main render target (0 = off)
//   bloom          bloom resolution scale (0 = no bloom)
//   post           'full' = bloom + colour grade passes, 'direct' = draw straight to the screen
//   shadow         shadow map size; shadowEvery = redraw shadows every N frames
//   fps            frame-rate cap, 0 = none (phones are capped: 120/144 Hz screens would otherwise draw 2x as often)
//   pixels         most pixels ever drawn per frame: big monitors and very sharp phones stop at this budget
//   grass          share of grass tufts kept
import { isTouchDevice } from './touch.js';

export const PROFILES = {
  // Quality (what PCs use): no frame-rate cap, so 144 Hz monitors get their full smoothness (a cap read as lag);
  // the pixel budget is what keeps big monitors from overworking the graphics card
  high: { label: 'Quality', maxPR: 2, minPR: 1, msaa: 4, bloom: 1, post: 'full', shadow: 2048, shadowEvery: 1, fps: 0, grass: 1, pixels: 2.2e6 },
  medium: { label: 'Balanced', maxPR: 1.25, minPR: 0.85, msaa: 0, bloom: 0.5, post: 'full', shadow: 1024, shadowEvery: 2, fps: 60, grass: 1, pixels: 0.9e6 },
  low: { label: 'Performance', maxPR: 1.1, minPR: 0.7, msaa: 0, bloom: 0, post: 'direct', shadow: 512, shadowEvery: 2, fps: 60, grass: 0.5, pixels: 0.6e6 },
  saver: { label: 'Battery saver', maxPR: 1.0, minPR: 0.7, msaa: 0, bloom: 0, post: 'direct', shadow: 512, shadowEvery: 2, fps: 30, grass: 0.5, pixels: 0.45e6 },
};
export const ORDER = ['high', 'medium', 'low', 'saver'];

// mobile GPUs that struggle with the full look: start them on 'low'
const WEAK_GPU = /mali-(g31|g51|g52|g57|g68|g71|g72|g76|t\d)|adreno \(tm\) ([2-5]\d\d|6[0-1]\d)|powervr|sgx|videocore|apple a(9|10|11)\b/i;

/** The GPU's name, when the browser shares it. */
export function gpuName(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  } catch { return ''; }
}

/** Starting profile for 'auto'. */
export function detectProfile(renderer) {
  const q = new URLSearchParams(location.search).get('gfx');
  if (q && PROFILES[q]) return q;
  if (!isTouchDevice()) return 'high';
  const gpu = gpuName(renderer);
  // iPhones and iPads: Safari hides the real core count and memory (it reports a low, fixed number), so those
  // can't tell a new iPhone from an old one. Start them on Balanced; Auto still steps down if one can't keep up.
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (apple) return /apple a(9|10|11)\b/i.test(gpu) ? 'low' : 'medium';
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  if (WEAK_GPU.test(gpu) || mem <= 3 || cores <= 4) return 'low';
  return 'medium';
}

/**
 * 5.5: the profile as a phone runs it.
 *  - no bloom on phones (a full-screen glow drawn several extra times a frame; the colour grade stays)
 *  - never uncapped: even Quality draws at most 60 frames a second (120 Hz phone screens would double the work)
 *  - the resolution never drops below one pixel per screen point: when a hot phone slows down, Auto turns
 *    effects off (the next profile down) instead of blurring the picture
 */
export function forDevice(P, phone) {
  if (!phone) return P;
  return { ...P, bloom: 0, fps: P.fps || 60, minPR: Math.max(P.minPR, 1), maxPR: Math.max(P.maxPR, 1) };
}

/** Grass share for the current profile (read when a level's grass is built). */
export const PERF = { grass: 1 };
