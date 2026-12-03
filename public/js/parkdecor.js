// Theme-park dressing for the queue path: bunting, planters, benches, snack carts, balloons,
// an entrance gate, and a Ferris wheel and carousel in the distance. Pure decoration for the park
// (the coaster itself only ever shows the music), kept off the path, the booths and the coaster.
import * as THREE from '../vendor/three.module.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const mats = new Map();
const mat = c => { if (!mats.has(c)) mats.set(c, new THREE.MeshLambertMaterial({ color: c })); return mats.get(c); };
function B(g, w, h, d, color, x, y, z, shadow = true) {
  const m = new THREE.Mesh(box, mat(color)); m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true; g.add(m); return m;
}
const FLAG = [0xe4505d, 0xf08a2c, 0xe8b923, 0x2fa37a, 0x4b78db, 0x9b6bd6];
const FLOWER = [0xe4505d, 0xffd23a, 0xff8fc7, 0xffffff, 0x9b6bd6];

function planter(i) {
  const g = new THREE.Group();
  B(g, 1.5, 0.5, 0.7, 0xfffdf6, 0, 0.25, 0); B(g, 1.3, 0.12, 0.5, 0x3f8f4a, 0, 0.52, 0, false);
  for (let k = 0; k < 3; k++) B(g, 0.28, 0.28, 0.28, FLOWER[(i + k) % FLOWER.length], -0.45 + k * 0.45, 0.72, (k % 2 ? 0.08 : -0.08));
  return g;
}
function bench() {
  const g = new THREE.Group();
  B(g, 1.8, 0.14, 0.55, 0xc8925a, 0, 0.5, 0); B(g, 1.8, 0.5, 0.12, 0xc8925a, 0, 0.85, -0.25);
  for (const x of [-0.75, 0.75]) B(g, 0.12, 0.5, 0.5, 0x1b1540, x, 0.25, 0);
  return g;
}
function bin() { const g = new THREE.Group(); B(g, 0.6, 0.9, 0.6, 0x2fa37a, 0, 0.45, 0); B(g, 0.7, 0.12, 0.7, 0x1b1540, 0, 0.95, 0); return g; }
// A snack cart with a striped canopy: popcorn (red) or ice cream (teal).
function cart(kind) {
  const g = new THREE.Group(), body = kind ? 0x3fb8a0 : 0xe4505d;
  B(g, 1.8, 1.0, 1.0, body, 0, 0.75, 0); B(g, 1.8, 0.15, 1.0, 0xffffff, 0, 1.0, 0, false);
  for (const x of [-0.6, 0.6]) B(g, 0.25, 0.5, 0.25, 0x1b1540, x, 0.25, 0.4);
  for (const x of [-0.8, 0.8]) B(g, 0.1, 1.3, 0.1, 0xffffff, x, 1.9, 0);
  for (let k = 0; k < 6; k++) B(g, 0.36, 0.14, 1.3, k % 2 ? 0xffffff : body, -0.9 + k * 0.36, 2.6, 0);
  if (kind) { for (const [c, x] of [[0xff8fc7, -0.35], [0xfff3c4, 0], [0x8a5a3c, 0.35]]) B(g, 0.3, 0.3, 0.3, c, x, 1.3, 0); }
  else B(g, 0.9, 0.4, 0.6, 0xfff3c4, 0, 1.3, 0);
  return g;
}
function balloons(i) {
  const g = new THREE.Group();
  B(g, 0.6, 0.6, 0.6, 0x1b1540, 0, 0.3, 0); B(g, 0.08, 2.4, 0.08, 0xffffff, 0, 1.8, 0, false);
  const spots = [[0, 3.6, 0], [-0.55, 3.3, 0.2], [0.55, 3.35, -0.1], [-0.25, 4.1, -0.25], [0.3, 4.0, 0.3]];
  spots.forEach(([x, y, z], k) => { B(g, 0.02, y - 3, 0.02, 0xffffff, x / 2, 3 + (y - 3) / 2 - 0.1, z / 2, false); B(g, 0.5, 0.6, 0.5, FLAG[(i + k) % FLAG.length], x, y, z); });
  return g;
}
// A string of pennants across the path, between two poles.
function bunting(halfW, i) {
  const g = new THREE.Group();
  for (const z of [-halfW, halfW]) B(g, 0.16, 3.6, 0.16, 0xffffff, 0, 1.8, z);
  B(g, 0.04, 0.04, halfW * 2, 0x1b1540, 0, 3.5, 0, false);
  const n = 8;
  for (let k = 0; k < n; k++) {
    const z = -halfW + (k + 0.5) * (halfW * 2 / n), sag = Math.sin(Math.PI * (k + 0.5) / n) * 0.35;
    const f = B(g, 0.05, 0.45, 0.4, FLAG[(i + k) % FLAG.length], 0, 3.25 - sag, z, false); f.rotation.x = Math.PI / 4;
  }
  return g;
}
function pennant(color) {
  const g = new THREE.Group();
  B(g, 0.08, 1.2, 0.08, 0xffffff, 0, 0.6, 0, false);
  const f = B(g, 0.06, 0.4, 0.55, color, 0, 1.0, 0.3, false); f.rotation.x = 0.2;
  return g;
}
function ferrisWheel() {
  const g = new THREE.Group(), wheel = new THREE.Group(), R = 13;
  wheel.position.y = R + 3; g.add(wheel);
  for (const z of [-1.6, 1.6]) { // A-frame legs
    for (const s of [-1, 1]) { const leg = B(g, 0.6, R + 5, 0.6, 0xffffff, s * 4.2, (R + 3) / 2, z); leg.rotation.z = s * 0.3; }
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const spoke = B(wheel, 0.25, R, 0.25, 0xffffff, Math.cos(a) * R / 2, Math.sin(a) * R / 2, 0, false); spoke.rotation.z = a - Math.PI / 2;
    const rim = B(wheel, R * 0.42, 0.4, 0.4, 0xe4505d, Math.cos(a) * R, Math.sin(a) * R, 0, false); rim.rotation.z = a + Math.PI / 2;
  }
  const cabins = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, cab = new THREE.Group(); cab.position.set(Math.cos(a) * R, Math.sin(a) * R, 1.2);
    B(cab, 1.8, 1.6, 1.6, FLAG[k % FLAG.length], 0, -1.2, 0); B(cab, 2, 0.2, 1.8, 0xffffff, 0, -0.35, 0);
    wheel.add(cab); cabins.push(cab);
  }
  B(g, 1.2, 1.2, 4, 0x1b1540, 0, R + 3, 0);
  g.userData.spin = dt => { wheel.rotation.z += dt * 0.06; for (const c of cabins) c.rotation.z = -wheel.rotation.z; };
  return g;
}
function carousel() {
  const g = new THREE.Group(), top = new THREE.Group(); g.add(top);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(7, 7.4, 0.8, 12), mat(0xfffdf6)); base.position.y = 0.4; base.receiveShadow = true; g.add(base);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(8, 3.2, 12), mat(0xe4505d)); roof.position.y = 6.8; roof.castShadow = true; top.add(roof);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 0.8, 12), mat(0xffd23a)); band.position.y = 5; top.add(band);
  B(top, 0.7, 5, 0.7, 0xffffff, 0, 2.9, 0);
  const horses = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, h = new THREE.Group(); h.position.set(Math.cos(a) * 5, 0, Math.sin(a) * 5); h.rotation.y = -a;
    B(h, 0.12, 4.4, 0.12, 0xffd23a, 0, 2.8, 0, false);
    const body = new THREE.Group(); h.add(body);
    B(body, 0.6, 0.7, 1.6, FLAG[k % FLAG.length], 0, 2.2, 0); B(body, 0.5, 0.8, 0.5, FLAG[k % FLAG.length], 0, 2.7, 0.8);
    top.add(h); horses.push(body);
  }
  g.userData.spin = (dt, t) => { top.rotation.y += dt * 0.25; horses.forEach((b, k) => { b.position.y = Math.sin(t * 2 + k) * 0.35; }); };
  return g;
}
function gate(textSprite) {
  const g = new THREE.Group();
  for (const z of [-3.4, 3.4]) { B(g, 1.4, 6, 1.4, 0xfffdf6, 0, 3, z); B(g, 1.8, 0.8, 1.8, 0xe4505d, 0, 6.3, z); B(g, 0.9, 0.9, 0.9, 0xffd23a, 0, 7.1, z); }
  B(g, 1, 1, 8.2, 0x1b1540, 0, 5.4, 0);
  const sign = textSprite('Tuneland', '#E4505D', 1.4); sign.position.set(0.6, 6.6, 0); g.add(sign);
  return g;
}

// world: the World instance (path curve, booth spots, text sprites). Returns { group, landmarks, spinners }.
export function dressPark(world, W) {
  const group = new THREE.Group(), landmarks = new THREE.Group(), spinners = [];
  const pts = world.pathPts, L = world.pathLen;
  const boothAt = world.spotS.slice(0, -1).map(s => { const p = world.pathPoint(s), n = world.normalAt(s), side = n.z < 0 ? 1 : -1; return new THREE.Vector3(p.x + n.x * 4.2 * side, 0, p.z + n.z * 4.2 * side); });
  // Clear of every stretch of path, of the booths and of the coaster's strip along z = 0.
  const clear = (x, z, r) => pts.every(p => (p.x - x) ** 2 + (p.z - z) ** 2 >= r * r) && boothAt.every(b => (b.x - x) ** 2 + (b.z - z) ** 2 >= 16) && z > 9;
  const nearSpot = s => world.spotS.some(v => Math.abs(v - s) < 4.5);
  const face = (obj, n) => { obj.rotation.y = Math.atan2(n.x, n.z); };
  let k = 0;
  for (let s = 5; s < L - 5; s += 1) {
    const p = world.pathPoint(s), n = world.normalAt(s);
    // Bunting across the path every 11 steps, but not right at a stop where the booth sign sits.
    if (s % 11 === 0 && !nearSpot(s)) { const b = bunting(W + 0.35, k++); b.position.set(p.x, 0, p.z); b.rotation.y = Math.atan2(n.x, n.z); group.add(b); }
    // Planters, alternating sides.
    if (s % 6 === 3) {
      const side = (s / 6) % 2 < 1 ? 1 : -1, x = p.x + n.x * (W + 0.9) * side, z = p.z + n.z * (W + 0.9) * side;
      if (clear(x, z, W + 0.8)) { const pl = planter(k++); pl.position.set(x, 0, z); face(pl, n); group.add(pl); }
    }
    // Something to look at every 17 steps on the far side (tall things stay off the side nearer the camera).
    if (s % 17 === 8) {
      const side = n.z < 0 ? 1 : -1, x = p.x + n.x * (W + 2.6) * side, z = p.z + n.z * (W + 2.6) * side;
      if (clear(x, z, W + 2.1)) {
        const pick = k % 4, item = pick === 0 ? cart(0) : pick === 1 ? balloons(k) : pick === 2 ? cart(1) : bench();
        item.position.set(x, 0, z); face(item, n.clone().multiplyScalar(-side)); group.add(item); k++;
      }
    }
  }
  // Benches and a bin beside each booth, and pennants on the booth roofs come from setBooths.
  world.spotS.slice(0, -1).forEach((s, i) => {
    for (const ds of [-2.6, 2.6]) {
      const p = world.pathPoint(s + ds), n = world.normalAt(s + ds), side = n.z < 0 ? -1 : 1; // near side, low things only
      const x = p.x + n.x * (W + 1.2) * side, z = p.z + n.z * (W + 1.2) * side;
      if (!clear(x, z, W + 1.1)) continue;
      const item = ds < 0 ? bench() : bin(); item.position.set(x, 0, z); face(item, n.clone().multiplyScalar(-side)); group.add(item);
    }
  });
  // The entrance gate where the path begins.
  const g0 = world.pathPoint(0.5), n0 = world.normalAt(0.5), gt = gate((t, c, sc) => world.textSprite(t, c, sc));
  gt.position.set(g0.x, 0, g0.z); gt.rotation.y = Math.atan2(n0.x, n0.z); group.add(gt);
  // Landmarks far enough away to be seen from the park and from the ride.
  const fw = ferrisWheel(); fw.position.set(98, 0, 70); fw.rotation.y = -0.5; landmarks.add(fw); spinners.push(fw.userData.spin);
  const cr = carousel(); cr.position.set(-24, 0, 36); landmarks.add(cr); spinners.push(cr.userData.spin);
  return { group, landmarks, spinners };
}

export { pennant, FLAG };
