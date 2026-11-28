import * as THREE from 'three';

// e3: a round, unrigged alien animated by moving its parts directly (body, two arms, two boots).
// The model (alien_e3.glb) is 1 unit tall, feet at y = 0, facing +Z. Parts are named meshes whose
// origins sit at their pivots: arms at the shoulder, boots at the top of the boot, body at the feet.
//
// rig(model)  -> regroups the parts: arms ride on the body so they follow its waddle and squash.
// pose(r, t, s) sets the pose for time t:
//   s.walk   0..1 how much of the walk cycle to show (0 = standing)
//   s.phase  walk phase in cycles (advance with speed)
//   s.stuck  0..1 flailing in egg goo
//   s.air    0..1 mid-jump/fall tuck

export function rigE3(model) {
  const get = (n) => model.getObjectByName(n);
  const body = get('body'), armL = get('armL'), armR = get('armR'), bootL = get('bootL'), bootR = get('bootR');
  const torso = new THREE.Group(); torso.name = 'torso';
  model.add(torso);
  for (const m of [body, armL, armR]) if (m) torso.add(m); // keep their positions (torso sits at the origin)
  const base = (o) => o && { p: o.position.clone(), r: o.rotation.clone() };
  return { torso, armL, armR, bootL, bootR, rest: { armL: base(armL), armR: base(armR), bootL: base(bootL), bootR: base(bootR) } };
}

export function poseE3(r, t, { walk = 0, phase = 0, stuck = 0, air = 0 } = {}) {
  const P = phase * Math.PI * 2;
  const s = Math.sin(P), c = Math.cos(P);
  const { torso, armL, armR, bootL, bootR, rest } = r;
  // body: bounce on each step, squash on landing, waddle side to side, slight forward lean when walking
  const bounce = Math.abs(s) * 0.045 * walk;
  const squash = 1 - 0.05 * Math.cos(2 * P) * walk + Math.sin(t * 2.2) * 0.012 * (1 - walk); // breathing when idle
  torso.position.y = bounce + air * 0.02;
  torso.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
  torso.rotation.z = s * 0.1 * walk + Math.sin(t * 27) * 0.08 * stuck;
  torso.rotation.x = 0.06 * walk + Math.sin(t * 19) * 0.05 * stuck;
  // boots: alternate steps, lifting and rocking toe-up/heel-up
  for (const [b, k, rs] of [[bootL, 1, rest.bootL], [bootR, -1, rest.bootR]]) {
    if (!b) continue;
    const ph = s * k;
    b.position.set(rs.p.x, rs.p.y + Math.max(0, ph) * 0.07 * walk + Math.max(0, Math.sin(t * 24 + k)) * 0.05 * stuck + air * 0.04, rs.p.z + ph * 0.06 * walk);
    b.rotation.set(-ph * 0.35 * walk + air * 0.3, 0, 0);
  }
  // arms: swing opposite to the boots, little flap outward; flail fast when stuck, up when airborne
  for (const [a, k, rs] of [[armL, 1, rest.armL], [armR, -1, rest.armR]]) {
    if (!a) continue;
    const sw = -s * k;
    a.rotation.set(sw * 0.55 * walk + Math.sin(t * 22 + k) * 0.5 * stuck, 0,
      k * (-0.15 + c * 0.08 * walk + (0.4 + Math.sin(t * 30 + k * 2) * 0.5) * stuck + 0.6 * air));
  }
}
