// Theme-park dressing for the queue path: bunting, planters, benches, snack carts, balloons,
// and a Ferris wheel and carousel in the distance. Pure decoration for the park
// (the coaster itself only ever shows the music), kept off the path, the booths and the coaster.
import * as THREE from '../vendor/three.module.js';
import { roundBox, smat } from './soft.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const mats = new Map();
const mat = c => smat(c);
function B(g, w, h, d, color, x, y, z, shadow = true) {
  const m = new THREE.Mesh(roundBox(w, h, d), mat(color)); m.position.set(x, y, z);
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
    const spoke = B(wheel, 0.2, R, 0.2, 0xffffff, Math.cos(a) * R / 2, Math.sin(a) * R / 2, 0, false); spoke.rotation.z = a - Math.PI / 2;
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.28, 6, 32), mat(0xe4505d)); wheel.add(rim);
  const cabins = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, cab = new THREE.Group(); cab.position.set(Math.cos(a) * R, Math.sin(a) * R, 1.2);
    B(cab, 1.8, 1.6, 1.6, k === 0 ? 0xffd23a : [0xe4505d, 0x2fa37a, 0x4b78db, 0x9b6bd6, 0xff8fc7][k % 5], 0, -1.2, 0); if (k === 0) cab.scale.setScalar(1.3); cab.children[cab.children.length - 1].geometry = roundBox(1.8, 1.6, 1.6, 0.45); B(cab, 2, 0.2, 1.8, 0xffffff, 0, -0.35, 0);
    if (k === 0) { const star = B(cab, 0.5, 0.5, 0.5, 0xffffff, 0, 0.3, 0, false); star.rotation.z = Math.PI / 4; cab.userData.star = star; cab.visible = true; }
    wheel.add(cab); cabins.push(cab);
  }
  g.userData.myCabin = cabins[0];
  B(g, 1.2, 1.2, 4, 0x1b1540, 0, R + 3, 0);
  // rate speeds it up (the High or Low game turns it a step for every right answer).
  // target (an angle, or null to turn slowly): the Ferris wheel game turns your gold cabin to the height of a note.
  g.userData.rate = 1; g.userData.target = null; g.userData.angle = () => wheel.rotation.z;
  g.userData.spin = dt => {
    const t = g.userData.target;
    if (t == null) wheel.rotation.z += dt * 0.06 * g.userData.rate; else wheel.rotation.z += (t - wheel.rotation.z) * Math.min(1, dt * 2.2);
    for (const c of cabins) c.rotation.z = -wheel.rotation.z;
  };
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
  // rate: turns per beat follow the Carousel game's tempo; beat (when set) makes the horses bob on every beat.
  g.userData.rate = 1;
  g.userData.spin = (dt, t) => {
    top.rotation.y += dt * 0.25 * g.userData.rate;
    // On the music, horses rise on every beat and highest on the first beat of each bar (meter: beats in a bar).
    const bt = g.userData.beat, m = g.userData.meter || 4;
    horses.forEach((b, k) => {
      if (bt == null) { b.position.y = Math.sin(t * 2 + k) * 0.35; return; }
      const bb = Math.max(0, bt + (k % 2) * 0.5), strong = Math.floor(bb) % m === 0;
      b.position.y = Math.abs(Math.sin(Math.PI * bb)) * (strong ? 0.9 : 0.35) - 0.15;
    });
  };
  return g;
}
// world: the World instance (path curve, booth spots, text sprites). Returns { group, landmarks, spinners }.
export function dressPark(world, W) {
  const group = new THREE.Group(), landmarks = new THREE.Group(), spinners = [];
  const pts = world.pathPts, L = world.pathLen;
  const boothAt = world.spotS.slice(0, -1).map(s => { const p = world.pathPoint(s), n = world.normalAt(s), side = n.z < 0 ? 1 : -1; return new THREE.Vector3(p.x + n.x * 4.2 * side, 0, p.z + n.z * 4.2 * side); });
  // Clear of every stretch of path, of the booths and of the coaster's strip along z = 0.
  const clear = (x, z, r) => pts.every(p => (p.x - x) ** 2 + (p.z - z) ** 2 >= r * r) && boothAt.every(b => (b.x - x) ** 2 + (b.z - z) ** 2 >= 16) && z > 19;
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
  return { group, landmarks, spinners };
}

// A drop tower: the seat ring rides up the column (lift 0..1) and drops back down.
function dropTower() {
  const g = new THREE.Group();
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 26, 10), mat(0xfffdf6)); col.position.y = 13; col.castShadow = true; g.add(col);
  for (let k = 0; k < 6; k++) B(g, 2.4, 0.3, 2.4, FLAG[k], 0, 3 + k * 4, 0, false);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.4, 10), mat(0xe4505d)); cap.position.y = 27.2; g.add(cap);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4, 0.6, 12), mat(0xe2dcf5)); base.position.y = 0.3; base.receiveShadow = true; g.add(base);
  const ring = new THREE.Group(); g.add(ring);
  const r = new THREE.Mesh(new THREE.TorusGeometry(2, 0.45, 6, 16), mat(0x4b78db)); r.rotation.x = Math.PI / 2; ring.add(r);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; B(ring, 0.8, 0.9, 0.8, FLAG[k], Math.cos(a) * 2.5, -0.3, Math.sin(a) * 2.5); }
  g.userData.lift = 0; let y = 1.5;
  g.userData.spin = dt => {
    const target = 1.5 + g.userData.lift * 22; y += (target - y) * Math.min(1, dt * (target < y ? 9 : 2.5));
    ring.position.y = y; ring.rotation.y += dt * 0.3;
  };
  return g;
}
// Spinning teacups on a turntable. rate spins them faster.
function teacups() {
  const g = new THREE.Group(), table = new THREE.Group(); g.add(table);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(8, 8.3, 0.5, 18), mat(0xfff6e8)); base.position.y = 0.25; base.receiveShadow = true; g.add(base);
  const cups = [];
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2, cup = new THREE.Group(); cup.position.set(Math.cos(a) * 5, 0.5, Math.sin(a) * 5);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.0, 1.3, 12, 1, true), smat(FLAG[k], { side: THREE.DoubleSide })); bowl.position.y = 0.9; bowl.castShadow = true; cup.add(bowl);
    const saucer = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.2, 14), mat(0xffffff)); saucer.position.y = 0.2; cup.add(saucer);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.14, 6, 10, Math.PI), mat(FLAG[k])); handle.position.set(1.55, 1, 0); handle.rotation.z = -Math.PI / 2; cup.add(handle);
    table.add(cup); cups.push(cup);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 2.4, 10), mat(0xff8fc7)); hub.position.y = 1.4; g.add(hub);
  // boost[k]: the Teacups game spins one cup fast when its chord plays.
  g.userData.rate = 1; g.userData.boost = [0, 0, 0, 0, 0];
  g.userData.spin = dt => {
    table.rotation.y += dt * 0.3 * g.userData.rate;
    cups.forEach((c, k) => { const b = g.userData.boost[k] || 0; c.rotation.y += dt * ((0.8 + k * 0.15) * g.userData.rate + b * 7); c.position.y = 0.5 + b * 0.35; });
  };
  return g;
}
// A swing ride: chairs on chains from a spinning crown; they fly outward as it speeds up.
function swingRide() {
  const g = new THREE.Group();
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 12, 10), mat(0xfffdf6)); mast.position.y = 6; mast.castShadow = true; g.add(mast);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.4, 0.6, 14), mat(0xe2dcf5)); base.position.y = 0.3; g.add(base);
  const crown = new THREE.Group(); crown.position.y = 11.5; g.add(crown);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.6, 14), mat(0x2fa37a)); roof.position.y = 1.2; crown.add(roof);
  const arms = [];
  for (let k = 0; k < 10; k++) {
    const a = k / 10 * Math.PI * 2, arm = new THREE.Group(); arm.position.set(Math.cos(a) * 3.6, 0, Math.sin(a) * 3.6); arm.rotation.y = -a; crown.add(arm);
    const swing = new THREE.Group(); arm.add(swing);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 5, 4), mat(0x3d3a6b)); chain.position.y = -2.5; swing.add(chain);
    B(swing, 0.8, 0.25, 0.8, FLAG[k % FLAG.length], 0, -5.1, 0, false);
    arms.push(swing);
  }
  g.userData.rate = 1;
  // out (0 to 1, or null): in the Swing ride game, the louder the music, the faster it turns and the further the chairs fly.
  g.userData.out = null;
  g.userData.spin = dt => {
    const o = g.userData.out, speed = o == null ? 0.5 * g.userData.rate : 0.35 + o * 1.5, tilt = o == null ? Math.min(0.9, 0.25 * g.userData.rate) : 0.12 + o * 0.85;
    crown.rotation.y += dt * speed; for (const s of arms) s.rotation.x += (tilt - s.rotation.x) * Math.min(1, dt * 2);
  };
  return g;
}
// The rides of the park, in the order they open: two to start with, one more for every extra coaster you build.
// Where they stand is worked out by the park plan (world.js), on the plaza between the plots.
export const RIDES = [
  { id: 'carousel', name: 'Carousel', at: [-26, 48], make: carousel },
  { id: 'ferris', name: 'Ferris wheel', at: [98, 84], turn: -0.5, make: ferrisWheel },
  { id: 'drop', name: 'Drop tower', at: [30, 90], make: dropTower },
  { id: 'teacups', name: 'Teacups', at: [-78, 88], make: teacups },
  { id: 'swing', name: 'Swing ride', at: [170, 92], make: swingRide },
];
export { pennant, FLAG };
