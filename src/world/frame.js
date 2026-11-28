import * as THREE from 'three';

// World-space window the fixed gameplay camera shows: floor waterline to the
// canopy arch, wall to wall. Shared by the game camera and the painted backdrop,
// which is projected from exactly this view.
// The top was raised by CANOPY_LIFT so there is open sky between the highest platform and the
// canopy arch; the floor line stays where it was (bottom = cy - halfH).
export const CANOPY_LIFT = 2.2;
export const FRAME = { cy: 7.1 + CANOPY_LIFT / 2, halfH: 8.6 + CANOPY_LIFT / 2, halfHWide: 8.0 + CANOPY_LIFT / 2, halfW: 12.4 };
/** A wider stage (arena half-width h > 10) widens the view on narrow screens so both walls fit. */
export function setFrameHalf(h) { FRAME.halfW = 12.4 + Math.max(0, h - 10) * 1.1; }
// Characters (dino, aliens, eggs, pickups) are drawn this much bigger than their original size,
// so they read well while the whole stage still fits on screen (the level itself is unchanged).
export const CHAR_SCALE = 1.14;
export const LIFT = 0.4; // camera sits a touch above its aim point: almost dead-on, like the concept art

/** Resting pose of the fixed camera for a given vertical FOV (degrees) and aspect. */
export function fixedView(fov, aspect) {
  const tanV = Math.tan((fov * Math.PI) / 360);
  // phones (very wide screens) crop a little sky and water so the playfield gets more of the screen
  const halfH = aspect > 1.9 ? FRAME.halfHWide : FRAME.halfH;
  const dist = Math.max(halfH / tanV, FRAME.halfW / (tanV * aspect));
  return {
    dist,
    pos: new THREE.Vector3(0, FRAME.cy + LIFT, dist),
    target: new THREE.Vector3(0, FRAME.cy + 0.2, 0),
  };
}
