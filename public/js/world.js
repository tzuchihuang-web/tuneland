// The 3D world: meadow, park path with station booths, and the player's coaster.
import * as THREE from '../vendor/three.module.js';
import { BEAT_LEN, BEATS_PER_BAR, PALETTE, TRACK_BASE, CHORDS, VOICES, VOICE_IDS } from './config.js';
import { buildTrack, buildVoiceTrack, disposeGroup, pointAt, tangentAt, heightAt } from './track.js';
import { buildAvatar, buildGuide, buildCar, stepGuide, buildPartner } from './avatar.js';
import { dressPark, pennant, FLAG, RIDES } from './parkdecor.js';
import { totalBeats, beatHits } from './song.js';
import { roundBox, smat, own, rb, mesh, cyl, tube, starGeometry, seeded } from './soft.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const lambert = c => smat(c);
// The park: a winding queue path (x, z) like a theme-park line. It snakes past every station and
// ends at the boarding platform beside the coaster's lift hill.
export const PARK = {
  // Kept well back from the coaster (z = 0), so the trees and boats beside the track never reach it.
  path: [[72, 60], [60, 56], [46, 56], [32, 57], [19, 53], [13, 46], [20, 41], [33, 40.5], [46, 40], [60, 37], [64, 31.5], [53, 28], [41, 27.5], [28, 28], [16, 26], [6, 23], [-6, 20], [-7, 11.5], [-4.5, 6]],
  spots: [[60, 56], [13, 46], [33, 40.5], [60, 37], [53, 28], [28, 28], [9, 24], [-4.5, 6]],
};
// The whole park: every coaster is its own area (a plot), with its own path of stations, in the place it was built for.
// The plots stand in a ring around a central plaza, each turned so its entrance faces the middle, and the rides
// stand on the plaza between them. The plot you are building is always drawn at the origin, unturned, and the park
// is placed around it, so the coaster code never needs an offset.
export const MAX_PLOTS = 12;
// Turn (x, z) by angle a about the vertical axis, the way three.js turns an object by rotation.y = a.
export const rot2 = (a, x, z) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
// The ground a plot covers, around its coaster (x) and its path of stations (z).
export const plotRect = song => ({ x0: -42, x1: Math.max(96, totalBeats(song) * BEAT_LEN + 34), z0: -24, z1: 74 });
const rectDist = (r, x, z) => {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return dx || dz ? Math.hypot(dx, dz) : -Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z);
};
// How far (x, z) is from an area ({ rect, off, rot }); negative inside it.
const areaDist = (a, x, z) => { const [lx, lz] = rot2(-a.rot, x - a.off.x, z - a.off.z); return rectDist(a.rect, lx, lz); };
// A point of an area's own layout, placed in the park.
const areaPoint = (a, x, z) => { const [wx, wz] = rot2(a.rot, x, z); return new THREE.Vector3(wx + a.off.x, 0, wz + a.off.z); };
// Do two placed plots (rect turned by a, at x, z) come within gap of each other? Separating-axis test.
function boxesTouch(p, q, gap) {
  const corners = b => [[b.rect.x0 - gap / 2, b.rect.z0 - gap / 2], [b.rect.x1 + gap / 2, b.rect.z0 - gap / 2], [b.rect.x1 + gap / 2, b.rect.z1 + gap / 2], [b.rect.x0 - gap / 2, b.rect.z1 + gap / 2]].map(([x, z]) => { const [wx, wz] = rot2(b.a, x, z); return [b.x + wx, b.z + wz]; });
  const A = corners(p), B = corners(q);
  for (const b of [p, q]) for (const [ax, az] of [rot2(b.a, 1, 0), rot2(b.a, 0, 1)]) {
    const proj = pts => pts.map(([x, z]) => x * ax + z * az), pa = proj(A), pb = proj(B);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}
// Ride footprints (radius), for keeping them clear of each other and of the plots.
const RIDE_R = { carousel: 8.5, ferris: 10, drop: 5, teacups: 9, swing: 9 };
// The park plan, in park coordinates (the plaza at 0, 0). list: [{ plot, song }].
// Plots go round the ring in plot order; the ring grows so neighbouring plots never overlap.
// Each ride takes the spot on the plaza that is furthest from everything else.
export function parkLayout(list, rideIds) {
  const sorted = [...list].sort((a, b) => a.plot - b.plot), n = sorted.length;
  const hw = Math.max(...sorted.map(p => { const r = plotRect(p.song); return (r.x1 - r.x0) / 2; })) + 12;
  const R = n < 3 ? 56 : Math.max(56, hw / Math.tan(Math.PI / n));
  const poses = new Map();
  // A little randomness (the same every time for the same plot): each plot is nudged round the ring, out from
  // the plaza and turned a bit, so the park does not look like a perfect circle. If that makes two plots touch,
  // the nudges shrink until they don't.
  const rand = (k, salt) => { const x = Math.sin(k * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };
  const place = jit => {
    poses.clear();
    sorted.forEach((p, k) => {
      const ang = 2 * Math.PI * k / n + (n > 1 ? (rand(p.plot, 1) - 0.5) * 0.45 * Math.PI * 2 / n : 0) * jit, rad = R * (1 + 0.18 * jit) + (8 + rand(p.plot, 2) * 34) * jit;
      const ux = Math.sin(ang), uz = Math.cos(ang), a = Math.atan2(-ux, -uz) + (rand(p.plot, 3) - 0.5) * 0.5 * jit, r = plotRect(p.song);
      const [fx, fz] = rot2(a, (r.x0 + r.x1) / 2, r.z1);
      const pose = { x: rad * ux - fx, z: rad * uz - fz, a, rect: r };
      const [ex, ez] = rot2(a, PARK.path[0][0] - 2, PARK.path[0][1] + 12); pose.entrance = [pose.x + ex, pose.z + ez];
      poses.set(p.plot, pose);
    });
    const list = [...poses.values()];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (boxesTouch(list[i], list[j], 10)) return false;
    // Keep the plaza clear too.
    return list.every(q => { const [lx, lz] = rot2(-q.a, -q.x, -q.z); return rectDist(q.rect, lx, lz) > 30; });
  };
  for (const jit of [1, 0.8, 0.6, 0.4, 0.2, 0]) if (place(jit)) break;
  // How far every plot reaches from the plaza.
  let reach = 0;
  for (const q of poses.values()) for (const [cx, cz] of [[q.rect.x0, q.rect.z0], [q.rect.x1, q.rect.z0], [q.rect.x0, q.rect.z1], [q.rect.x1, q.rect.z1]]) { const [wx, wz] = rot2(q.a, cx, cz); reach = Math.max(reach, Math.hypot(q.x + wx, q.z + wz)); }
  // Rides: try spots all over the plaza and keep the one with the most room around it.
  const rides = [];
  for (const id of rideIds) {
    const rr = RIDE_R[id] || 8; let best = null;
    for (let k = 0; k < 120; k++) for (const f of [0.35, 0.5, 0.65, 0.8, 0.95]) {
      const ang = k / 120 * Math.PI * 2, rad = 16 + (R - 16) * f, x = Math.sin(ang) * rad, z = Math.cos(ang) * rad;
      let room = rad - 9 - rr; // the fountain in the middle
      for (const q of poses.values()) {
        const [lx, lz] = rot2(-q.a, x - q.x, z - q.z); room = Math.min(room, rectDist(q.rect, lx, lz) - rr - 3);
        room = Math.min(room, Math.hypot(x - q.entrance[0], z - q.entrance[1]) - rr - 10);
      }
      for (const o of rides) room = Math.min(room, Math.hypot(x - o.x, z - o.z) - rr - o.r - 3);
      if (!best || room > best.room + 0.01) best = { x, z, room, r: rr, id };
    }
    rides.push(best);
  }
  return { R, n, reach, poses, rides };
}
// What each environment looks like. The music rules are the same everywhere.
const ENV_LOOK = {
  meadow: { floor: [0x8fd16f, 0x7fc767, 0x9bd879], hill: [0x6fb65f, 0x5a9f55], path: PALETTE.path, fog: PALETTE.skyHorizon, haze: PALETTE.haze, top: PALETTE.skyTop, low: PALETTE.skyLow, light: 1 },
  water: { floor: [0x4fa3e8, 0x5aaeee, 0x4699e0], hill: [0x4fa3e8, 0x4699e0], path: 0xf2dcaa, fog: PALETTE.skyHorizon, haze: PALETTE.haze, top: PALETTE.skyTop, low: PALETTE.skyLow, light: 1, flat: true },
  stars: { floor: [0x2f5a5a, 0x2a5254, 0x335f5c], hill: [0x26484c, 0x203f44], path: 0xcfc6f0, fog: 0x2a2466, haze: 0x7a5cc8, top: 0x120d3a, low: 0x2b2275, light: 0.6 },
};
// Daylight colours for the Chords station: the light takes on the mood of the chord now playing.
const BASE_LIGHT = { sky: new THREE.Color(0xe9f4ff), sun: new THREE.Color(0xfff0d6) };
const WARM_LIGHT = { sky: new THREE.Color(0xffd48e), sun: new THREE.Color(0xffb45a) };
const COOL_LIGHT = { sky: new THREE.Color(0x9cb0ff), sun: new THREE.Color(0x8aa2ff) };
const LIFT = { x0: -9, x1: -0.5, y: 1.55 }; // boarding level and where the lift hill starts
const EXIT = { run: 14, stop: 19, end: 25 }; // past the last note: brake run length, where the car stops, track end

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.sky = skyTexture(); this.scene.background = this.sky.texture; this.haze = new THREE.Color(PALETTE.haze);
    this.scene.fog = new THREE.Fog(PALETTE.skyHorizon, 160, 820);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1600);
    this.mode = 'hub'; this.reducedMotion = false; this.song = null; this.beat = 0;
    this.camPos = new THREE.Vector3(0, 8, 30); this.camLook = new THREE.Vector3(0, 2, 0);
    this.lights(); this.ground();
    this.coaster = new THREE.Group(); this.scene.add(this.coaster);
    this.decor = new THREE.Group(); this.scene.add(this.decor);
    this.park = new THREE.Group(); this.scene.add(this.park);
    this.booths = new THREE.Group(); this.park.add(this.booths);
    this.lift = new THREE.Group(); this.scene.add(this.lift);
    this.buildPark();
    this.car = buildCar(); this.scene.add(this.car);
    this.rider = null; this.walker = null;
    this.guide = buildGuide(); this.scene.add(this.guide); this.hubView = { zoom: 1, yaw: 0, pitch: 0, pan: new THREE.Vector3() }; this.trees = []; this.critters = [];
    this.walkPos = new THREE.Vector3(); this.jumpY = 0; this.vy = 0; this.moveDir = null;
    this.walkS = 0; this.walkTarget = null; this.boarding = null; this.seated = false; this.carAt = 0;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  lights() {
    this.hemi = new THREE.HemisphereLight(0xe9f4ff, 0x7aa86a, 1.3); this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xfff0d6, 2.4); this.sun = sun; this.light = 1;
    sun.position.set(30, 50, 35); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 40, bottom: -40, near: 1, far: 160 });
    sun.target.position.set(40, 0, 0); this.scene.add(sun, sun.target);
  }

  ground() {
    // Soft low-poly ground: flat where the park and the coaster are, rolling hills beyond.
    const geo = new THREE.PlaneGeometry(2600, 2200, 210, 178); geo.rotateX(-Math.PI / 2); geo.translate(60, 0, 0);
    const pos = geo.attributes.position, jit = seeded(3);
    this.terrainJ = []; this.terrainN = [];
    for (let i = 0; i < pos.count; i++) { this.terrainJ.push(jit()); this.terrainN.push(jit()); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3));
    this.terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
    this.terrain.receiveShadow = true; this.scene.add(this.terrain);
    this.zones = []; this.song = null; this.shapeTerrain();
    // Wave crests, only on the water (built in paintGround).
    this.waves = new THREE.Group(); this.scene.add(this.waves);
    this.crest = smat(0xf2f7ff); this.crestGeo = new THREE.IcosahedronGeometry(0.6, 0);
    this.scenery();
    // Starry night: a dome of small stars far away (not affected by fog).
    const sp = [];
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 1400; k++) {
      const a = rnd() * Math.PI * 2, el = Math.asin(0.04 + rnd() * 0.96), r = 1100;
      sp.push(Math.cos(a) * Math.cos(el) * r + 35, Math.sin(el) * r, Math.sin(a) * Math.cos(el) * r);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.starField = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xfff6d8, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false }));
    this.scene.add(this.starField);
    // The Milky Way: a dense, pale band of stars across the sky. Its brightness follows Loud & Soft.
    const mw = [], mc = [];
    for (let k = 0; k < 5000; k++) {
      const a = rnd() * Math.PI * 2, off = (rnd() + rnd() + rnd() - 1.5) * 0.16, r = 1050;
      // A great circle tilted across the sky, thickened by a small random offset.
      const p = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.62 + off, Math.sin(a) * 0.78 - off * 0.5).normalize().multiplyScalar(r);
      if (p.y < 20) continue;
      mw.push(p.x + 35, p.y, p.z); const c = new THREE.Color().setHSL(0.68 + rnd() * 0.12, 0.6, 0.72 + rnd() * 0.25); mc.push(c.r, c.g, c.b);
    }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mw, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(mc, 3));
    this.milkyWay = new THREE.Points(mg, new THREE.PointsMaterial({ size: 2.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.5, fog: false, depthWrite: false }));
    this.scene.add(this.milkyWay);
    this.env = null; this.applyEnv('meadow');
  }

  // The world around the park: a ring of mountains on land, islands out at sea. Static, never driven by the music.
  scenery() {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cx = 35, cz = 15;
    const stack = (x, z, w, h, tiers, cols, snow) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rnd() * Math.PI;
      const segs = 6 + Math.floor(rnd() * 3);
      const m = new THREE.Mesh(new THREE.ConeGeometry(w / 2, h, segs, 2), smat(cols[Math.floor(cols.length / 2)])); m.position.y = h / 2; g.add(m);
      const side = new THREE.Mesh(new THREE.ConeGeometry(w * 0.32, h * 0.6, 6), smat(cols[cols.length - 1])); side.position.set(w * 0.3, h * 0.3, w * 0.1); g.add(side);
      // Snow cap: the same faces as the peak, set a little outside it, so the two never fight for the same pixels (no flicker).
      if (snow) {
        rnd(); const capMat = smat(0xf6f6f4); capMat.polygonOffset = true; capMat.polygonOffsetFactor = -4; capMat.polygonOffsetUnits = -4;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.13 * 1.08, h * 0.26 * 1.08, segs, 1, true), capMat); cap.position.y = h - h * 0.26 * 1.08 / 2 + h * 0.012; g.add(cap);
      }
      return g;
    };
    // Land: low rolling hills, then tall mountains, all the way around.
    this.mountains = new THREE.Group(); this.scene.add(this.mountains);
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2 + rnd() * 0.1, r = 470 + rnd() * 120;
      const h = 45 + rnd() * 45;
      this.mountains.add(stack(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 110 + rnd() * 70, h, 7, [0x9fb8d8, 0x93aed2, 0x88a4cc], h > 70));
    }
    for (let k = 0; k < 30; k++) {
      const a = (k / 30) * Math.PI * 2 + rnd() * 0.15, r = 300 + rnd() * 60;
      this.mountains.add(stack(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 60 + rnd() * 40, 10 + rnd() * 12, 4, [0x7fb98a, 0x6fae80, 0x64a377], false));
    }
    // Water: islands with sandy shores and green tops on the horizon.
    this.islands = new THREE.Group(); this.scene.add(this.islands);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + rnd() * 0.3, r = 300 + rnd() * 200;
      const w = 50 + rnd() * 60, h = 10 + rnd() * 22;
      const isl = new THREE.Group(); isl.position.set(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r);
      const sand = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.5, w * 0.56, 2, 9), smat(0xf2dcaa)); sand.position.y = 0.6; isl.add(sand);
      const hill = new THREE.Mesh(new THREE.IcosahedronGeometry(w * 0.38, 0), smat(0x5fae6a)); hill.scale.y = h / (w * 0.38) * 0.7; hill.position.y = 1.5; isl.add(hill);
      this.islands.add(isl);
    }
  }

  // Every plot in view: yours at the origin (your coaster's environment) and the others around it.
  get areas() {
    const mine = { rect: plotRect(this.song || { bars: 8 }), env: this.env || 'meadow', off: new THREE.Vector3(), rot: 0 };
    return [mine, ...this.zones];
  }
  // Ground heights: flat across the whole park, rolling hills beyond it.
  shapeTerrain() {
    const pos = this.terrain.geometry.attributes.position;
    // Flat across the whole round park, rolling hills beyond it.
    const c = this.plaza || new THREE.Vector3(30, 0, 25), flat = (this.layout ? this.layout.reach : 110) + 40; this.parkRound = { c, flat };
    this.terrainH = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const out = Math.max(0, Math.hypot(x - c.x, z - c.z) - flat) / 60;
      const k = Math.min(1, out), h = (Math.sin(x * 0.03) * Math.cos(z * 0.035) * 7 + Math.sin(x * 0.07 + z * 0.05) * 3 + 6) * k * k;
      this.terrainH.push(Math.max(0, h) + (k > 0 ? (this.terrainJ[i] - 0.5) * 0.6 * k : 0));
    }
    // The mountains and islands ring the whole park, however big it grows.
    const cx = c.x, cz = c.z, sc = Math.min(2.4, Math.max(1, (flat + 70) / 300));
    for (const g of [this.mountains, this.islands]) if (g) { g.scale.setScalar(sc); g.position.set(cx - 35 * sc, 0, cz - 15 * sc); }
  }
  // Which place the ground at (x, z) belongs to: the plot it is in, or the nearest one.
  envAt(x, z) {
    let best = this.env, bd = Infinity;
    for (const a of this.areas) { const d = areaDist(a, x, z); if (d < bd) { bd = d; best = a.env; } }
    return best;
  }

  // Meadow, water or starry night: the environment decides which things show the music, never what they show.
  applyEnv(env) {
    if (this.env === env) return;
    const first = !this.env; this.env = env;
    this.paintGround();
    if (first) this.blendSky(ENV_LOOK[env] || ENV_LOOK.meadow, 1);
  }
  // Paint the ground region by region. Where two places meet the colours blend over a few metres,
  // and where water meets land there is a strip of sand, so the places join up naturally.
  paintGround() {
    const pos = this.terrain.geometry.attributes.position, col = this.terrain.geometry.attributes.color, c = new THREE.Color(), mix = new THREE.Color();
    const OFF = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]], sand = new THREE.Color(0xf2dcaa);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), n = this.terrainN[i], look = ENV_LOOK[this.envAt(x, z)] || ENV_LOOK.meadow;
      const h = look.flat ? 0 : this.terrainH[i];
      pos.setY(i, h);
      mix.setRGB(0, 0, 0); let water = 0;
      for (const [ox, oz] of OFF) {
        const lk = ENV_LOOK[this.envAt(x + ox, z + oz)] || ENV_LOOK.meadow; if (lk.flat) water++;
        c.setHex(h > 3 ? lk.hill[n > 0.5 ? 0 : 1] : lk.floor[Math.floor(n * lk.floor.length)]); mix.r += c.r / OFF.length; mix.g += c.g / OFF.length; mix.b += c.b / OFF.length;
      }
      if (water && water < OFF.length) mix.lerp(sand, look.flat ? 0.75 : 0.45); // the shore
      col.setXYZ(i, mix.r, mix.g, mix.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true; this.terrain.geometry.computeVertexNormals();
    // Wave crests wherever there is water, clear of every track.
    this.scene.remove(this.waves); this.waves = new THREE.Group(); this.scene.add(this.waves);
    this.areas.forEach(a => {
      if (!(ENV_LOOK[a.env] || {}).flat) return;
      const r = a.rect;
      for (let j = 0; j < 150; j++) {
        const x = r.x0 - 10 + ((j * 37) % Math.round(r.x1 - r.x0 + 20)), z = r.z0 - 10 + ((j * 53) % Math.round(r.z1 - r.z0 + 20));
        if (Math.abs(z) < 4.5) continue; // clear of the track
        const m = new THREE.Mesh(this.crestGeo, this.crest); m.scale.set(1.6, 0.15, 0.5); m.position.copy(areaPoint(a, x, z)).setY(0.02); m.rotation.y = j; this.waves.add(m);
      }
    });
    const envs = this.areas.map(a => a.env);
    this.mountains.visible = envs.some(e => e !== 'water'); this.islands.visible = envs.includes('water');
    if (this.pathMesh) this.pathMesh.material.color.set((ENV_LOOK[this.env] || ENV_LOOK.meadow).path);
  }
  // Sky, fog and daylight ease toward the place you are looking at, so walking from a meadow lane into a
  // starry one brings the night in gently. k = 1 jumps straight there.
  blendSky(look, k) {
    const night = look === ENV_LOOK.stars ? 1 : 0;
    if (!this.skyNow) this.skyNow = { fog: new THREE.Color(look.fog), haze: new THREE.Color(look.haze), top: new THREE.Color(look.top), low: new THREE.Color(look.low), light: look.light, stars: night };
    const sn = this.skyNow, key = () => sn.top.getHex() + ':' + sn.low.getHex() + ':' + sn.haze.getHex(), before = key(), tmp = new THREE.Color();
    sn.fog.lerp(tmp.setHex(look.fog), k); sn.haze.lerp(tmp.setHex(look.haze), k); sn.top.lerp(tmp.setHex(look.top), k); sn.low.lerp(tmp.setHex(look.low), k);
    sn.light += (look.light - sn.light) * k; sn.stars += (night - sn.stars) * k;
    this.scene.fog.color.copy(sn.fog); this.envLight = sn.light;
    this.baseHaze = sn.haze.clone();
    if (k >= 1) this.haze.copy(this.baseHaze);
    if (k >= 1 || before !== key()) this.sky.paint(this.haze, sn.top.getHex(), sn.low.getHex());
    this.starField.visible = sn.stars > 0.02; this.starField.material.opacity = sn.stars;
    this.milkyWay.visible = sn.stars > 0.02; this.skyStars = sn.stars;
  }

  buildPark() {
    const bits = new THREE.Group(); this.parkBits = bits; this.park.add(bits);
    // tpl: the path, its rails and lamps, and the platform, shared with every other plot.
    const tpl = new THREE.Group(); this.pathTemplate = tpl; bits.add(tpl);
    const pts = PARK.path.map(([x, z]) => new THREE.Vector3(x, 0.06, z));
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    this.pathLen = this.curve.getLength();
    this.pathPts = this.curve.getSpacedPoints(700);
    this.spotS = PARK.spots.map(([x, z]) => this.nearestS(x, z));
    // Path surface: a ribbon that follows the curve.
    const W = 1.7, pos = [], idx = [];
    this.pathPts.forEach((p, i) => {
      const n = this.normalAt(i / 700 * this.pathLen);
      pos.push(p.x + n.x * W, 0.06, p.z + n.z * W, p.x - n.x * W, 0.06, p.z - n.z * W);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const ribbon = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: (ENV_LOOK[this.env] || {}).path || PALETTE.path, side: THREE.DoubleSide, roughness: 1 })); ribbon.receiveShadow = true;
    ribbon.name = 'ribbon'; tpl.add(ribbon); this.pathMesh = ribbon;
    // Queue rails on both edges, and lamp posts, like a theme-park line.
    for (const [side, color] of [[1, 0x9be3a0], [-1, 0x7ab8ff]]) {
      const edge = this.pathPts.map((p, i) => { const n = this.normalAt(i / 700 * this.pathLen); return new THREE.Vector3(p.x + n.x * W * side, 0.75, p.z + n.z * W * side); });
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 500, 0.1, 6, false), lambert(color));
      tube.castShadow = true; tpl.add(tube); this.railEdges = this.railEdges || []; this.railEdges.push(edge.map(p => [p.x, p.z]));
    }
    const postMat = lambert(0x3d3a6b), bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff1c2, emissive: 0xffc21a, emissiveIntensity: 0.35, roughness: 0.5 });
    const postGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.9, 6), bulbGeo = new THREE.IcosahedronGeometry(0.16, 1);
    for (let s = 1; s < this.pathLen - 4; s += 4) {
      if (this.spotS.some(v => Math.abs(v - s) < 3.5)) continue;
      const p = this.curve.getPointAt(s / this.pathLen), n = this.normalAt(s);
      for (const side of [1, -1]) {
        const post = new THREE.Mesh(postGeo, postMat); post.position.set(p.x + n.x * W * side, 0.45, p.z + n.z * W * side);
        const bulb = new THREE.Mesh(bulbGeo, bulbMat); bulb.position.set(post.position.x, 1.0, post.position.z);
        tpl.add(post, bulb);
      }
    }
    // Boarding platform beside the lift hill, with steps down to the end of the path.
    const deck = rb(9, LIFT.y - 0.2, 3.6, 0xf3f0ff, -5, (LIFT.y - 0.2) / 2, 2.4, 0.2);
    const edgeStripe = rb(9, 0.08, 0.3, 0xffd23a, -5, LIFT.y - 0.17, 0.75, 0.03);
    tpl.add(deck, edgeStripe);
    for (let k = 0; k < 3; k++) { const h = (LIFT.y - 0.2) * (k + 1) / 4; tpl.add(rb(2.4, h, 0.7, 0xe2dcf5, -4.5, h / 2, 4.55 + (2 - k) * 0.7, Math.min(0.1, h * 0.3))); }
    const sign = this.textSprite('Platform', '#2FA37A'); sign.position.set(-5, 4.6, 3.9); tpl.add(sign);
    // Theme-park dressing along the path, plus a Ferris wheel and a carousel in the distance.
    const dressed = dressPark(this, W); bits.add(dressed.group); this.landmarks = dressed.landmarks; this.scene.add(dressed.landmarks); this.spinners = dressed.spinners;
  }

  // Distance along your path. Setting it puts you on the path at that point.
  get walkS() { return this._walkS ?? 0; }
  set walkS(v) { this._walkS = v; if (this.curve && this.walkPos) this.walkPos.copy(this.pathPoint(v)).setY(0); }
  nearestS(x, z) {
    let best = 0, min = Infinity;
    this.pathPts.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < min) { min = d; best = i; } });
    return best / 700 * this.pathLen;
  }
  normalAt(s) { const t = this.curve.getTangentAt(Math.max(0, Math.min(1, s / this.pathLen))); return new THREE.Vector3(-t.z, 0, t.x).normalize(); }
  pathPoint(s) { return this.curve.getPointAt(Math.max(0, Math.min(1, s / this.pathLen))); }

  // The lift hill: from the platform up to the first note's height. The car waits here before a ride.
  buildLift(song) {
    disposeGroup(this.lift); this.scene.remove(this.lift); this.lift = new THREE.Group(); this.scene.add(this.lift);
    const top = pointAt(song, 0), steps = 24;
    this.liftPath = t => new THREE.Vector3(LIFT.x0 + (LIFT.x1 - LIFT.x0) * t, LIFT.y + 0.25 + (top.y - LIFT.y - 0.25) * (t < 0.45 ? 0 : (t - 0.45) / 0.55), 0);
    const pts = []; for (let i = 0; i <= steps; i++) pts.push(this.liftPath(i / steps));
    this.lift.add(...railSet(pts));
    const ph = Math.max(0.2, top.y - 0.5), pil = cyl(0.2, 0.24, ph, PALETTE.pillar); pil.position.set(-1.2, ph / 2, 0); this.lift.add(pil);
    this.buildExit(song);
  }

  // After the last note the track runs on: a brake run eases down (or up) to platform height and
  // ends at the exit platform, where you step out of the car.
  buildExit(song) {
    const len = totalBeats(song), x0 = len * BEAT_LEN, y0 = heightAt(song, len - 0.001), yP = LIFT.y + 0.25;
    const RUN = EXIT.run, END = EXIT.end;
    this.exitPath = u => { // u = distance past the last note
      const k = Math.min(1, u / RUN), e = k * k * (3 - 2 * k);
      return new THREE.Vector3(x0 + u, y0 + (yP - y0) * e, 0);
    };
    const steps = 40, pts = [];
    for (let i = 0; i <= steps; i++) pts.push(this.exitPath(i / steps * END));
    this.lift.add(...railSet(pts));
    for (let i = 0; i < steps; i += 4) { const mid = pts[i]; if (mid.y > 0.8) { const h = mid.y - 0.45, pil = cyl(0.15, 0.18, h, PALETTE.pillar); pil.position.set(mid.x, h / 2, 0); this.lift.add(pil); } }
    // Yellow brake fins between the rails on the run-in.
    for (let u = 2; u < RUN; u += 1.5) { const p = this.exitPath(u); this.lift.add(rb(1, 0.12, 0.2, 0xffd23a, p.x, p.y + 0.02, 0, 0.04)); }
    // The exit platform, the same deck as the boarding platform, with steps down at the far end.
    const px = x0 + EXIT.stop;
    this.lift.add(rb(9, LIFT.y - 0.2, 3.6, 0xf3f0ff, px, (LIFT.y - 0.2) / 2, 2.4, 0.2), rb(9, 0.08, 0.3, 0xffd23a, px, LIFT.y - 0.17, 0.75, 0.03));
    for (let k = 0; k < 3; k++) { const h = (LIFT.y - 0.2) * (k + 1) / 4; this.lift.add(rb(0.7, h, 2.4, 0xe2dcf5, px + 4.85 + (2 - k) * 0.7, h / 2, 2.4, Math.min(0.1, h * 0.3))); }
    const sign = this.textSprite('Exit', '#E4505D'); sign.position.set(px, 4.6, 3.9); this.lift.add(sign);
    this.exitInfo = { x0, px };
  }

  // The ride is over: the car rolls onto the exit platform and you step out. Calls done() once you stand on it.
  arrive(done) { this.exit = { t: 0, phase: 'roll', done }; this.offCar = false; }
  clearExit() { this.exit = null; this.offCar = false; }

  // Walk from the end of the path, up the platform steps and into the car. Calls done() when seated.
  // Fly from where you stand to distance s along the path (used by the route map).
  fly(s, done, point) {
    const from = this.walkPos.clone().setY(0), to = (point ? point.clone() : this.pathPoint(s)).setY(0), dist = from.distanceTo(to);
    if (dist < 0.5) { if (point) this.walkPos.copy(to); else this.walkS = s; this.walkTarget = null; done && done(); return; }
    const y0 = this.flyY0 || 0; this.flyY0 = 0;
    // A comfortable view for the flight: no ride framing, not zoomed far in or out, and the camera keeps a bit above you.
    const h = this.hubView; h.lift = 0; h.zoom = Math.max(0.8, Math.min(1.5, h.zoom)); h.pitch = Math.max(0, Math.min(0.6, h.pitch));
    this.flight = { t: 0, s, point: !!point, from, to, done, y0, h: Math.min(9, 2.5 + dist * 0.12), dur: this.reducedMotion ? 0.5 : Math.min(2.6, 1.2 + dist * 0.025) };
  }
  // Stand on the exit platform (where the ride left you), so the next flight takes off from there.
  fromExit() { if (!this.exitInfo) return; this.walkPos.set(this.exitInfo.px + 1, 0, 2.6); this.flyY0 = LIFT.y; }
  board(done) { this.boarding = { t: 0, done, from: this.walker.position.clone() }; }

  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // The title screen's moving park: extra cars full of riders behind yours, and every ride on the plaza.
  setAttract(looks) {
    for (const c of this.attractCars || []) { this.scene.remove(c); disposeGroup(c); }
    this.attractCars = [];
    this.attract = !!looks; this.minRides = looks ? RIDES.length : 0; this.attractPlaced = false; this.ridesKey = null;
    if (!looks) return;
    if (this.activeSign) { this.activeSign.parent?.remove(this.activeSign); this.activeSign = null; } // no coaster name on the title screen
    this.attractView = { yaw: 0.6, dist: 120, h: 42, mix: 0.62, lookY: 16, side: -14 };
    for (const look of looks) {
      const car = buildCar(['#FF6B8B', '#4B78DB', '#2FA37A'][this.attractCars.length % 3]);
      const r = buildAvatar(look); r.position.set(-0.2, 0.55, 0); r.rotation.y = Math.PI / 2; r.scale.setScalar(0.85); car.add(r);
      this.scene.add(car); this.attractCars.push(car);
    }
  }
  // On the title screen the rides stand where the picture wants them: given as points on the screen, found on the ground.
  placeAttractRides(pos, look) {
    const SPOTS = { ferris: [0.085, 0.62], carousel: [0.05, 0.85], drop: [0.215, 1.02], swing: [0.45, 0.68], teacups: [0.5, 0.87] };
    const cam = this.camera.clone(); cam.position.copy(pos); cam.lookAt(look); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
    this.landmarks.updateMatrixWorld(true);
    const camL = this.landmarks.worldToLocal(pos.clone());
    if (this.plazaGroup) this.plazaGroup.visible = false; // no fountain in the picture
    for (const r of this.rides) {
      const sp = SPOTS[r.id]; if (!sp) continue;
      ray.setFromCamera(new THREE.Vector2(sp[0] * 2 - 1, 1 - sp[1] * 2), cam);
      if (!ray.ray.intersectPlane(ground, hit)) continue;
      const l = this.landmarks.worldToLocal(hit.clone()); r.obj.position.set(l.x, 0, l.z); r.obj.scale.setScalar(0.55);
      if (r.id === 'ferris') r.obj.rotation.y = Math.atan2(camL.x - l.x, camL.z - l.z);
    }
  }
  setLook(look) {
    if (this.rider) this.car.remove(this.rider);
    if (this.walker) this.scene.remove(this.walker);
    this.rider = buildAvatar(look); this.rider.position.set(-0.2, 0.55, 0); this.rider.rotation.y = Math.PI / 2; this.rider.scale.setScalar(0.85);
    this.car.add(this.rider);
    this.walker = buildAvatar(look); this.walker.position.copy(this.walkPos).setY(0); this.scene.add(this.walker);
  }

  // Rebuild everything that depends on the song.
  setSong(song) {
    this.morph = null; this.pop = null;
    this.song = song; this.songVersion = (this.songVersion || 0) + 1;
    this.applyEnv(ENV_LOOK[song.env] ? song.env : 'meadow');
    disposeGroup(this.coaster); this.scene.remove(this.coaster);
    this.coaster = buildTrack(song, { tunnels: this.showTunnels !== false, env: ENV_LOOK[song.env] ? song.env : 'meadow' }); this.scene.add(this.coaster);
    this.buildLift(song);
    disposeGroup(this.decor); this.scene.remove(this.decor);
    this.decor = new THREE.Group(); this.scene.add(this.decor);
    this.trees = []; this.critters = [];
    const env = this.env;
    // Loud & Soft: each bar's level decides how busy the park is beside it.
    // Soft = no trees (or boats), medium = 1, loud = 5 plus rabbits (or fish) that hop on the beat.
    // Trees stand on both sides of the track, clear of the voice tracks; the park path keeps its distance.
    const spots = [[2, 7.5], [1, -11], [3, 10.5], [0.5, -14], [2.5, 13.5]];
    for (let bar = 0; bar < song.bars; bar++) {
      const level = song.dyn?.[bar] || 2, count = [0, 0, 1, 5][level];
      for (let k = 0; k < count; k++) {
        const [dx, z] = spots[k];
        const t = env === 'water' ? this.boat() : env === 'stars' ? this.star(k + bar) : this.tree(); t.position.set((bar * BEATS_PER_BAR + dx) * BEAT_LEN, 0, z);
        this.decor.add(t); this.trees.push(t);
      }
      if (level === 3) for (const z of [6, -6.3]) {
        const cr = env === 'water' ? this.fish() : env === 'stars' ? this.meteor() : this.rabbit(); cr.position.set((bar * BEATS_PER_BAR + (z > 0 ? 1 : 3)) * BEAT_LEN, 0, z);
        this.decor.add(cr); this.critters.push(cr);
      }
    }
    // Starry night, Beat station: every clap or drum hit is a star above the track, and the stars of each bar
    // are joined into a constellation. A star flares when its hit sounds and the line leading to it lights up.
    this.constellation = [];
    if (env === 'stars') {
      const Y = { clap: 5, kick: 4.2, snare: 5.4, hat: 6.6 }, len = totalBeats(song);
      let prev = null;
      for (const h of beatHits(song)) {
        const p = new THREE.Vector3(h.beat * BEAT_LEN, heightAt(song, Math.min(len - 0.001, h.beat)) + Y[h.kind], -3);
        const mat = own(0xfff3c4, { emissive: 0x000000, roughness: 0.4 });
        const s = new THREE.Mesh(starGeometry(), mat); s.scale.setScalar(h.kind === 'hat' ? 0.28 : 0.45); s.position.copy(p); this.decor.add(s);
        const item = { beat: h.beat, mat, soft: h.kind === 'hat', line: null };
        if (prev && Math.floor(prev.beat / BEATS_PER_BAR) === Math.floor(h.beat / BEATS_PER_BAR) && prev.p.distanceTo(p) > 0.01) {
          const d = p.clone().sub(prev.p), lineMat = new THREE.MeshBasicMaterial({ color: 0x8c86c9, fog: false });
          const line = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5).rotateZ(Math.PI / 2), lineMat); line.scale.set(d.length(), 1, 1); line.position.copy(prev.p).add(d.clone().multiplyScalar(0.5));
          line.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()); this.decor.add(line); item.line = lineMat;
        }
        this.constellation.push(item); prev = { beat: h.beat, p };
      }
    }
    // Voices: a track per voice, with a partner riding it.
    this.voiceRiders = [];
    for (const voice of VOICE_IDS) {
      const vt = buildVoiceTrack(song, voice); if (!vt) continue;
      this.decor.add(vt);
      const rider = buildPartner(VOICES[voice].color, voice); this.decor.add(rider);
      this.voiceRiders.push({ rider, at: vt.userData.at });
    }
  }

  // The other plots. zones: [{ plot, key, title, song }]; activePlot: the plot of the coaster you are building.
  // The park is laid out round its plaza, then placed so your plot sits at the origin. When you start building
  // another plot (or the ring grows), everything is placed again around the new one; you and the camera move with
  // the plot you stand in, so nothing seems to move.
  setPark(zones, activePlot) {
    const key = (this.minRides || 0) + '@' + activePlot + '#' + zones.map(x => x.plot + ':' + x.key).join('|') + '#' + (this.song ? totalBeats(this.song) : 0) + this.env + (this.song?.title || '');
    if (key === this.parkKey) return; this.parkKey = key;
    const nRides = Math.min(RIDES.length, Math.max(this.minRides || 0, zones.length + 2));
    const L = parkLayout([{ plot: activePlot, song: this.song || { bars: 8 } }, ...zones], RIDES.slice(0, nRides).map(r => r.id));
    const A = L.poses.get(activePlot);
    const rel = q => { const [ox, oz] = rot2(-A.a, q.x - A.x, q.z - A.z); return { off: new THREE.Vector3(ox, 0, oz), rot: q.a - A.a }; };
    // Remember which plot you stand in, and where in it.
    let anchor = null;
    if (this.layout) { const zi = this.zoneAtWalker(); anchor = zi < 0 ? { id: this.activePlot, was: { off: new THREE.Vector3(), rot: 0 } } : { id: this.zones[zi].plot, was: this.zones[zi] }; }
    this.activePlot = activePlot; this.layout = L;
    this.zones = zones.map(x => ({ ...x, env: ENV_LOOK[x.song.env] ? x.song.env : 'meadow', ...rel(L.poses.get(x.plot)), rect: plotRect(x.song) }));
    if (anchor) {
      const now = anchor.id === activePlot ? { off: new THREE.Vector3(), rot: 0 } : this.zones.find(z => z.plot === anchor.id);
      if (now && (Math.abs(now.rot - anchor.was.rot) > 1e-6 || now.off.distanceToSquared(anchor.was.off) > 1e-6)) this.reframe(anchor.was, now);
    }
    // The plaza, its rides and the paths out to every plot, in park coordinates.
    const [cx, cz] = rot2(-A.a, -A.x, -A.z); this.plaza = new THREE.Vector3(cx, 0, cz);
    this.landmarks.position.copy(this.plaza); this.landmarks.rotation.y = -A.a; this.landmarks.updateMatrixWorld(true);
    this.setRides(L.rides);
    this.buildPlaza(L);
    this.shapeTerrain(); this.paintGround(); this.buildZones(); this.buildFences();
    // Your own plot's name at its entrance.
    if (this.activeSign) { this.scene.remove(this.activeSign); this.activeSign = null; }
    if (this.song?.title && !this.attract) { const sg = this.textSprite(this.song.title, '#7A5CC8', 1.6); sg.position.set(PARK.path[0][0] + 2, 6.5, PARK.path[0][1] + 3); this.activeSign = sg; this.park.add(sg); }
  }
  // Move everything you carry from one placement of a plot (was) to its new one (now).
  reframe(was, now) {
    const d = now.rot - was.rot;
    const move = v => { if (!v) return; const [lx, lz] = rot2(-was.rot, v.x - was.off.x, v.z - was.off.z), [wx, wz] = rot2(now.rot, lx, lz); v.x = wx + now.off.x; v.z = wz + now.off.z; };
    for (const v of [this.walkPos, this.camPos, this.camLook, this.guideAt, this.flight?.from, this.flight?.to]) move(v);
    const [px, pz] = rot2(d, this.hubView.pan.x, this.hubView.pan.z); this.hubView.pan.set(px, 0, pz); this.hubView.yaw += d;
    if (this.walker) { this.walker.position.x = this.walkPos.x; this.walker.position.z = this.walkPos.z; this.walker.rotation.y += d; }
  }
  // The rides on the plaza, where the plan puts them.
  setRides(spots) {
    const key = spots.map(r => r.id + Math.round(r.x) + ',' + Math.round(r.z)).join('|');
    if (this.rides && this.ridesKey === key) return; this.ridesKey = key;
    for (const r of this.rides || []) this.landmarks.remove(r.obj);
    this.rides = spots.map(sp => {
      const def = RIDES.find(r => r.id === sp.id), obj = def.make(); obj.position.set(sp.x, 0, sp.z);
      obj.rotation.y = def.id === 'ferris' ? Math.atan2(-sp.x, -sp.z) : 0; // the wheel shows its face to the fountain
      this.landmarks.add(obj); return { ...def, obj };
    });
  }
  // The plaza: paving and a fountain in the middle.
  buildPlaza(L) {
    if (this.plazaGroup) { disposeGroup(this.plazaGroup); this.landmarks.remove(this.plazaGroup); }
    const g = new THREE.Group(); this.plazaGroup = g; this.landmarks.add(g);
    const pave = smat(0xf2e6c9), rim = smat(0xe2d3ae);
    const disc = mesh(new THREE.CylinderGeometry(15, 15, 0.12, 40), pave); disc.position.y = 0.05; disc.receiveShadow = true; disc.castShadow = false; g.add(disc);
    const basin = mesh(new THREE.CylinderGeometry(5.2, 5.6, 0.9, 24), rim); basin.position.y = 0.45; g.add(basin);
    const water = mesh(new THREE.CylinderGeometry(4.7, 4.7, 0.2, 24), smat(0x6fc3f0)); water.position.y = 0.85; g.add(water);
    const col = mesh(new THREE.CylinderGeometry(0.5, 0.7, 3, 10), rim); col.position.y = 2; g.add(col);
    const bowl = mesh(new THREE.CylinderGeometry(1.8, 0.6, 0.6, 16), rim); bowl.position.y = 3.4; g.add(bowl);
    const spout = mesh(new THREE.IcosahedronGeometry(0.7, 1), smat(0xbfe6ff)); spout.position.y = 4.2; g.add(spout); this.fountain = spout;
  }
  ride(id) { return (this.rides || []).find(r => r.id === id)?.obj; }
  // Frame a ride while its game is open: the whole ride in view, left of the game panel.
  frameRide(id) {
    const r = (this.rides || []).find(x => x.id === id); if (!r) return;
    const tall = id === 'ferris' || id === 'drop', c = this.ridePos(r), y = this.hubView.yaw, right = new THREE.Vector3(Math.cos(y), 0, -Math.sin(y));
    const look = c.add(right.multiplyScalar(tall ? 15 : 9));
    this.hubView.pan.set(look.x - (this.walkPos.x + 2), 0, look.z - (this.walkPos.z - 6));
    this.hubView.zoom = tall ? 2.4 : 1.7; this.hubView.pitch = tall ? 0 : 0.12; this.hubView.lift = tall ? 11 : 1;
  }
  // Where a ride stands in the park (around your plot).
  ridePos(r) { return r.obj.getWorldPosition(new THREE.Vector3()).setY(0); }
  // The ride you are standing beside, if any.
  rideNear() {
    const w = this.walkPos; let best = null;
    for (const r of this.rides || []) { const p = this.ridePos(r), d = Math.hypot(p.x - w.x, p.z - w.z); if (d < Math.max(13, (RIDE_R[r.id] || 8) + 5) && (!best || d < best.d)) best = { ...r, d }; }
    return best;
  }
  buildZones() {
    if (this.zoneGroup) { disposeGroup(this.zoneGroup); this.scene.remove(this.zoneGroup); }
    this.zoneGroup = new THREE.Group(); this.scene.add(this.zoneGroup);
    for (const z of this.zones) this.zoneGroup.add(this.staticZone(z));
  }
  // Fences you cannot walk through (but can jump over): both rails of every path.
  buildFences() {
    this.fences = [];
    for (const ar of this.areas) for (const edge of this.railEdges || []) {
      for (let i = 0; i < edge.length - 1; i += 2) { const a = areaPoint(ar, ...edge[i]), b = areaPoint(ar, ...edge[Math.min(edge.length - 1, i + 2)]); this.fences.push([a.x, a.z, b.x, b.z]); }
    }
  }
  // Another coaster's plot, standing still: its track, voice tracks, the park beside it, its path of stations,
  // lift, platforms and a name sign at the entrance.
  staticZone(zone) {
    const { song, env } = zone, g = new THREE.Group(); g.position.copy(zone.off); g.rotation.y = zone.rot;
    g.add(buildTrack(song, { tunnels: true, env }));
    for (const voice of VOICE_IDS) { const vt = buildVoiceTrack(song, voice); if (vt) g.add(vt); }
    const spots = [[2, 7.5], [1, -11], [3, 10.5], [0.5, -14], [2.5, 13.5]];
    for (let bar = 0; bar < song.bars; bar++) {
      const count = [0, 0, 1, 5][song.dyn?.[bar] || 2];
      for (let k = 0; k < count; k++) {
        const [dx, z] = spots[k], t = env === 'water' ? this.boat() : env === 'stars' ? this.star(k + bar) : this.tree();
        t.position.set((bar * BEATS_PER_BAR + dx) * BEAT_LEN, 0, z); g.add(t);
      }
    }
    // Lift hill up to the first note, and the brake run down to the exit platform.
    const top = pointAt(song, 0), lift = [];
    for (let k = 0; k <= 24; k++) { const t = k / 24; lift.push(new THREE.Vector3(LIFT.x0 + (LIFT.x1 - LIFT.x0) * t, LIFT.y + 0.25 + (top.y - LIFT.y - 0.25) * (t < 0.45 ? 0 : (t - 0.45) / 0.55), 0)); }
    g.add(...railSet(lift));
    const len = totalBeats(song), x0 = len * BEAT_LEN, y0 = heightAt(song, len - 0.001), yP = LIFT.y + 0.25, run = [];
    for (let k = 0; k <= 40; k++) { const u = k / 40 * EXIT.end, e = Math.min(1, u / EXIT.run); run.push(new THREE.Vector3(x0 + u, y0 + (yP - y0) * e * e * (3 - 2 * e), 0)); }
    g.add(...railSet(run));
    g.add(rb(9, LIFT.y - 0.2, 3.6, 0xf3f0ff, x0 + EXIT.stop, (LIFT.y - 0.2) / 2, 2.4, 0.2), rb(9, 0.08, 0.3, 0xffd23a, x0 + EXIT.stop, LIFT.y - 0.17, 0.75, 0.03));
    const car = buildCar(); car.position.set(LIFT.x0 + 0.2, LIFT.y + 0.4, 0); g.add(car);
    // Its own path of stations, platform and booths, like yours.
    if (this.pathTemplate) {
      const p = this.pathTemplate.clone(); const rib = p.getObjectByName('ribbon');
      if (rib) rib.material = new THREE.MeshStandardMaterial({ color: (ENV_LOOK[env] || ENV_LOOK.meadow).path, side: THREE.DoubleSide, roughness: 1 });
      g.add(p);
    }
    if (this.boothSpec) { const bg = new THREE.Group(); this.makeBooths(this.boothSpec, bg); g.add(bg); }
    const sign = this.textSprite(zone.title, '#7A5CC8', 1.6); sign.position.set(PARK.path[0][0] + 2, 6.5, PARK.path[0][1] + 3); g.add(sign);
    return g;
  }
  // Where you can step into each stop: on the path beside it, or at its booth (the platform: on or by the deck).
  stopSpots() {
    if (this._stopSpots) return this._stopSpots;
    return (this._stopSpots = this.spotS.map((s, i) => {
      const p = this.pathPoint(s), n = this.normalAt(s), side = n.z < 0 ? 1 : -1, last = i === this.spotS.length - 1;
      return last ? [[p.x, p.z, 4], [-5, 2.6, 6]] : [[p.x, p.z, 4], [p.x + n.x * 4.2 * side, p.z + n.z * 4.2 * side, 4.2]];
    }));
  }
  // Stations near you, in any plot: { zone: -1 for yours or the index of another plot, i: station index, d }.
  // grow widens every spot (used to find the stop you are walking from).
  stopNear(grow = 0) {
    const w = this.walkPos; let best = null;
    this.areas.forEach((a, k) => this.stopSpots().forEach((pts, i) => {
      for (const [x, z, r] of pts) {
        const p = areaPoint(a, x, z), d = Math.hypot(p.x - w.x, p.z - w.z);
        if (d < r + grow && (!best || d - r < best.d - best.r)) best = { zone: k - 1, i, d, r };
      }
    }));
    return best;
  }
  // Which plot you are standing in (or nearest to): -1 for yours.
  zoneAtWalker() {
    let best = -1, bd = Infinity;
    this.areas.forEach((a, k) => { const d = areaDist(a, this.walkPos.x, this.walkPos.z); if (d < bd) { bd = d; best = k - 1; } });
    return best;
  }
  // The plot you are inside, or null on the plaza: { zone, title }.
  plotHere() {
    const k = this.zoneAtWalker(), a = this.areas[k + 1];
    return a && areaDist(a, this.walkPos.x, this.walkPos.z) <= 0 ? { zone: k } : null;
  }
  stopPoint(zone, i) { const p = this.pathPoint(this.spotS[i]); return areaPoint(this.areas[zone + 1], p.x, p.z); }
  // A plot's entrance (the start of its path), just outside the gate.
  entrancePoint(zone) { return areaPoint(this.areas[zone + 1], PARK.path[0][0] - 2, PARK.path[0][1] + 12); }
  // The park plan for the map: plots and rides in park coordinates, and you.
  mapData() {
    const L = this.layout; if (!L) return null;
    const A = L.poses.get(this.activePlot), [wx, wz] = rot2(A.a, this.walkPos.x, this.walkPos.z);
    const plots = [...L.poses.entries()].map(([plot, q]) => {
      const z = plot === this.activePlot ? { env: this.env, title: this.song?.title || 'Your coaster', zone: -1 } : (() => { const k = this.zones.findIndex(x => x.plot === plot); return { env: this.zones[k].env, title: this.zones[k].title, zone: k }; })();
      const r = q.rect, corners = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]].map(([x, zz]) => { const [a, b] = rot2(q.a, x, zz); return [q.x + a, q.z + b]; });
      return { plot, ...z, corners, entrance: q.entrance };
    });
    return { R: L.R, reach: L.reach, S: L.reach + 24, plots, rides: L.rides.map(r => ({ id: r.id, x: r.x, z: r.z, name: RIDES.find(d => d.id === r.id).name })),
      me: { x: A.x + wx, z: A.z + wz, yaw: this.hubView.yaw + A.a } };
  }
  // A picture of the whole park seen from straight above, north (park -z) up, centred on the plaza and S units
  // to each side. Drawn once and kept until the park changes. Returns { canvas, S }.
  mapImage(size = 1024) {
    const L = this.layout; if (!L) return null;
    const key = this.parkKey + ':' + this.songVersion + ':' + this.ridesKey;
    if (this._map && this._map.key === key) return this._map;
    const A = L.poses.get(this.activePlot), S = L.reach + 24;
    const cam = new THREE.OrthographicCamera(-S, S, S, -S, 1, 2000);
    cam.position.set(this.plaza.x, 800, this.plaza.z);
    const [ux, uz] = rot2(-A.a, 0, -1); cam.up.set(ux, 0, uz); cam.lookAt(this.plaza.x, 0, this.plaza.z); cam.updateMatrixWorld();
    const hide = [this.walker, this.guide, this.starField, this.milkyWay, this.car].filter(Boolean), was = hide.map(o => o.visible), fog = this.scene.fog, park = this.park.visible;
    hide.forEach(o => { o.visible = false; }); this.scene.fog = null; this.park.visible = true;
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 }); rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.renderer.setRenderTarget(rt); this.renderer.render(this.scene, cam); this.renderer.setRenderTarget(null);
    const px = new Uint8Array(size * size * 4); this.renderer.readRenderTargetPixels(rt, 0, 0, size, size, px); rt.dispose();
    hide.forEach((o, i) => { o.visible = was[i]; }); this.scene.fog = fog; this.park.visible = park;
    const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4); // GL rows run bottom up
    g.putImageData(img, 0, 0);
    this._map = { key, canvas: c, S }; return this._map;
  }
  // Park coordinates to your current frame (for the map's "go there").
  fromPark(x, z) { const A = this.layout.poses.get(this.activePlot), [lx, lz] = rot2(-A.a, x - A.x, z - A.z); return new THREE.Vector3(lx, 0, lz); }
  onPath(max = 2.4) { let md = Infinity; for (const p of this.pathPts) md = Math.min(md, (p.x - this.walkPos.x) ** 2 + (p.z - this.walkPos.z) ** 2); return md < max * max; }
  jump() { if (this.jumpY > 0.001 || this.boarding || this.seated || this.flight || this.mode !== 'hub') return false; this.vy = 6.6; this.jumpY = 0.001; return true; }
  // Free walking: you can go anywhere, but the path rails stop you unless you jump over them.
  moveFree(dt) {
    const d = this.moveDir; if (!d) return 0;
    const w = this.walkPos, sp = (this.running ? 16 : 9) * dt, nx = w.x + d.x * sp, nz = w.z + d.z * sp;
    const blocked = (ax, az, bx, bz) => {
      if (this.jumpY > 0.55) return false;
      for (const f of this.fences || []) {
        if (Math.max(f[0], f[2]) < Math.min(ax, bx) - 0.5 || Math.min(f[0], f[2]) > Math.max(ax, bx) + 0.5 || Math.max(f[1], f[3]) < Math.min(az, bz) - 0.5 || Math.min(f[1], f[3]) > Math.max(az, bz) + 0.5) continue;
        if (segHit(ax, az, bx, bz, f[0], f[1], f[2], f[3])) return true;
      }
      return false;
    };
    if (!blocked(w.x, w.z, nx, nz)) { w.x = nx; w.z = nz; }
    else if (!blocked(w.x, w.z, nx, w.z)) w.x = nx;
    else if (!blocked(w.x, w.z, w.x, nz)) w.z = nz;
    if (this.walker) this.walker.rotation.y = Math.atan2(d.x, d.z);
    return 1;
  }

  // Starry night, Fast & Slow: a big star that twinkles once on every beat (a glint of light, not a lamp switching on).
  star(i = 0) {
    const g = new THREE.Group(), pivot = new THREE.Group(); g.add(pivot);
    pivot.position.y = 6 + (i % 3) * 1.6;
    const mat = own(0xfff3c4, { emissive: 0xffe08a, emissiveIntensity: 0.5, roughness: 0.4 });
    const core = new THREE.Mesh(starGeometry(), mat); core.scale.setScalar(0.85); pivot.add(core);
    // The glint: two thin crossed rays that flare on the beat.
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false });
    const glint = new THREE.Group(); for (const r of [Math.PI / 4, -Math.PI / 4]) { const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.2, 4).rotateZ(Math.PI / 2), glintMat); ray.rotation.z = r; glint.add(ray); }
    pivot.add(glint);
    g.userData = { pivot, mat, glint, kind: 'star' }; return g;
  }
  // Starry night, loud bars: shooting stars streak down across the sky on every beat.
  meteor() {
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })); body.add(head);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.26, 4, 8).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xbfd4ff, transparent: true, opacity: 0.55, fog: false })); tail.position.x = -2.1; body.add(tail);
    body.rotation.z = -0.5;
    g.userData = { body, kind: 'meteor' }; return g;
  }

  boat() {
    const g = new THREE.Group(), pivot = new THREE.Group(); g.add(pivot);
    const hull = rb(2.6, 0.6, 1.2, 0xfffdf6, 0, 0.3, 0, 0.26);
    const keel = rb(2.2, 0.22, 1.0, 0x3d3a6b, 0, 0.05, 0, 0.1);
    const mast = cyl(0.06, 0.06, 2.8, 0x3d3a6b, 6); mast.position.y = 2;
    const sailShape = new THREE.Shape(); sailShape.moveTo(0, 0); sailShape.lineTo(1.4, 0); sailShape.lineTo(0, 2.0); sailShape.lineTo(0, 0);
    const sail = mesh(new THREE.ExtrudeGeometry(sailShape, { depth: 0.06, bevelEnabled: false }), smat(0xff8fc7, { side: THREE.DoubleSide })); sail.position.set(0.08, 1.05, -0.03);
    pivot.add(hull, keel, mast, sail); g.userData.pivot = pivot; g.userData.sail = sail; return g;
  }
  rabbit() {
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const b = mesh(new THREE.SphereGeometry(0.34, 8, 6), smat(0xfffdf6)); b.scale.set(1.1, 0.85, 0.8); b.position.y = 0.32;
    const h = mesh(new THREE.SphereGeometry(0.22, 8, 6), smat(0xfffdf6)); h.position.set(0.36, 0.6, 0);
    const e1 = mesh(new THREE.CapsuleGeometry(0.05, 0.25, 2, 6), smat(0xffb8dc)); e1.position.set(0.34, 0.92, 0.08);
    const e2 = e1.clone(); e2.position.z = -0.08;
    body.add(b, h, e1, e2); g.userData.body = body; return g;
  }
  fish() {
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const b = mesh(new THREE.SphereGeometry(0.3, 8, 6), smat(0xffd23a)); b.scale.set(1.2, 0.65, 0.45); b.position.y = 0.2;
    const tail = mesh(new THREE.ConeGeometry(0.18, 0.3, 4).rotateZ(Math.PI / 2), smat(0xff8fc7)); tail.position.set(-0.44, 0.2, 0);
    body.add(b, tail); g.userData.body = body; return g;
  }

  // Two tree shapes, both low-poly: a tiered pine and a round leafy tree.
  tree() {
    const g = new THREE.Group(), pivot = new THREE.Group(); g.add(pivot);
    this.treeN = (this.treeN || 0) + 1;
    if (this.treeN % 2) {
      const trunk = cyl(0.22, 0.3, 1.4, PALETTE.trunk, 6); trunk.position.y = 0.7; pivot.add(trunk);
      [[1.7, 2.0, 1.9], [1.35, 1.8, 3.0], [0.95, 1.5, 4.0]].forEach(([r, h, y], i) => { const c = mesh(new THREE.ConeGeometry(r, h, 7), smat(i % 2 ? PALETTE.leafLight : PALETTE.leaf)); c.position.y = y; c.rotation.y = i; pivot.add(c); });
    } else {
      const trunk = cyl(0.2, 0.32, 2.2, PALETTE.trunk, 6); trunk.position.y = 1.1; pivot.add(trunk);
      const crown = mesh(new THREE.IcosahedronGeometry(1.6, 0), smat(0x7cc96b)); crown.position.y = 3.2; crown.rotation.set(0.4, this.treeN, 0.2); pivot.add(crown);
      const c2 = mesh(new THREE.IcosahedronGeometry(1.0, 0), smat(0xa6d65f)); c2.position.set(0.8, 2.7, 0.5); pivot.add(c2);
    }
    g.userData.pivot = pivot; return g;
  }

  setBooths(stations) {
    disposeGroup(this.booths); this.park.remove(this.booths); this.booths = new THREE.Group(); this.park.add(this.booths);
    this.boothSpec = stations; this.boothList = this.makeBooths(stations, this.booths);
    if (this.zones.length) this.buildZones();
  }
  makeBooths(stations, into) {
    return stations.map((st, i) => {
      const s = this.spotS[i]; st = { ...st, s };
      if (st.id === 'platform') return st; // the platform is built into the park
      const p = this.pathPoint(s), n = this.normalAt(s);
      const side = n.z < 0 ? 1 : -1; // put the booth on the far side of the path, so it faces the camera
      const g = new THREE.Group(); g.position.set(p.x + n.x * 4.2 * side, 0, p.z + n.z * 4.2 * side);
      const base = rb(4.4, 0.3, 3.2, 0xf3f0ff, 0, 0.15, 0, 0.12);
      const roof = awning(4.9, 3.7, st.color, 0, 3.15, 0);
      const p1 = cyl(0.14, 0.14, 2.9, 0xfff6e8); p1.position.set(-2, 1.6, 1.3);
      const p2 = p1.clone(); p2.position.x = 2;
      const sign = this.textSprite(st.short, st.color); sign.position.set(0, 5.6, 0.6);
      g.add(base, roof, p1, p2, sign);
      for (const x of [-2.2, 2.2]) { const f = pennant(FLAG[(i * 2 + (x > 0 ? 1 : 0)) % FLAG.length]); f.position.set(x, 4.2, -1.5); g.add(f); }
      if (!st.open) { const gate = rb(4, 0.25, 0.25, 0x3d3a6b, 0, 1.1, 1.5, 0.1); g.add(gate); }
      if (st.done) { const star = this.textSprite('✓ Done', '#2FA37A', 0.6); star.position.set(0, 2.2, 1.6); g.add(star); }
      into.add(g); return { ...st, group: g };
    });
  }

  textSprite(text, color, scale = 1) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#FFF8EC'; g.strokeStyle = color; g.lineWidth = 10;
    g.beginPath(); g.roundRect(6, 6, 500, 116, 22); g.fill(); g.stroke();
    g.fillStyle = '#1F2A44'; g.font = 'bold 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t })); s.scale.set(4 * scale, 1 * scale, 1); return s;
  }

  // Where the guide's head is on screen, for the speech bubble.
  guideScreen() {
    const r = this.canvas.getBoundingClientRect();
    const toScreen = v => { v.project(this.camera); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, z: v.z }; };
    if (this.guideDock) {
      // In a station the bubble sits just right of the guide's corner box, level with its head.
      const { x, y, size } = this.guideBox;
      return { x: r.left + x + size * 0.82, y: r.top + r.height - y - size * 0.62, visible: true };
    }
    // Use the guide's resting height (not its bob) so the speech bubble stays still and is easy to click.
    const v = toScreen(new THREE.Vector3(this.guide.position.x, 1.9 + 0.8, this.guide.position.z));
    return { x: v.x, y: v.y, visible: v.z < 1 && this.guide.visible };
  }

  // ---- per frame ----
  // Before / After in a station: show another version of the song. When only the melody differs the track
  // morphs from the old shape into the new one; otherwise the new version rises into place.
  morphTo(target, from) {
    this.morph = null; this.setSong(target);
    if (this.reducedMotion) return;
    if (!from || from.bars !== target.bars || JSON.stringify(from.melody) === JSON.stringify(target.melody)) { this.pop = { t: 0 }; return; }
    this.morph = { from: from.melody, target, t: 0, next: 0 }; this.morphStep(0);
  }
  morphStep(t) {
    const tmp = { ...this.morph.target, morph: { from: this.morph.from, t } };
    disposeGroup(this.coaster); this.scene.remove(this.coaster);
    this.coaster = buildTrack(tmp, { tunnels: this.showTunnels !== false, env: ENV_LOOK[tmp.env] ? tmp.env : 'meadow' }); this.scene.add(this.coaster);
    this.song = tmp;
  }
  update(dt, beat, opts = {}) {
    this.beat = beat;
    if (this.morph) {
      const m = this.morph; m.t = Math.min(1, m.t + dt / 0.9);
      if (m.t >= 1) { this.morph = null; this.setSong(m.target); }
      else if (performance.now() >= m.next) { m.next = performance.now() + 60; this.morphStep(m.t * m.t * (3 - 2 * m.t)); }
    }
    if (this.pop) {
      const q = this.pop; q.t = Math.min(1, q.t + dt / 0.55);
      const e = 1 + 2.2 * Math.pow(q.t - 1, 3) + 1.2 * Math.pow(q.t - 1, 2); // ease out with a small overshoot
      this.coaster.scale.y = 0.55 + 0.45 * e; if (q.t >= 1) { this.coaster.scale.y = 1; this.pop = null; }
    }
    const song = this.song; if (!song) return;
    const len = totalBeats(song);
    const b = Math.max(0, Math.min(beat, len - 0.001));
    // Car follows the rail: forward = time, up = pitch.
    const p = pointAt(song, b), t = tangentAt(song, b);
    if (this.exit || this.offCar) {
      // Rolling onto the exit platform, slowing to a stop; then you step out onto the deck.
      const ex = this.exit;
      if (ex && ex.phase === 'roll') {
        ex.t = Math.min(1, ex.t + dt / (this.reducedMotion ? 0.6 : 3.4));
        if (ex.t >= 1) { ex.phase = 'step'; ex.t = 0; this.offCar = true; this.walker.position.copy(this.car.position); }
      }
      const e = ex && ex.phase === 'roll' ? 1 - Math.pow(1 - ex.t, 2.2) : 1;
      const u = EXIT.stop * e, a = this.exitPath(u), c = this.exitPath(u + 0.05);
      this.car.position.copy(a).add(new THREE.Vector3(0, 0.15, 0));
      this.car.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), c.sub(a).normalize());
    } else if (this.attract) {
      // Title screen: a train of riders loops the demo coaster (it holds still with Reduce motion on).
      const at = this.reducedMotion ? len * 0.42 : (performance.now() / 1000 * song.bpm / 60) % len;
      const place = (car, bb) => { const q = pointAt(song, bb); car.position.copy(q).add(new THREE.Vector3(0, 0.15, 0)); car.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tangentAt(song, bb)); };
      place(this.car, at);
      this.attractCars.forEach((c, i) => { const bb = at - (i + 1) * 2.2 / BEAT_LEN; c.visible = bb > 0; if (bb > 0) place(c, bb); });
    } else if (this.carAt !== null && this.carAt !== undefined && this.liftPath) {
      // Before a ride the car waits on the lift (carAt 0 = platform, 1 = top of the lift).
      const a = this.liftPath(this.carAt), c = this.liftPath(Math.min(1, this.carAt + 0.02));
      this.car.position.copy(a).add(new THREE.Vector3(0, 0.15, 0));
      const dir = c.sub(a); this.car.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.lengthSq() > 1e-8 ? dir.normalize() : new THREE.Vector3(1, 0, 0));
    } else {
      this.car.position.copy(p).add(new THREE.Vector3(0, 0.15, 0));
      this.car.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), t);
    }

    // Fast & Slow: trees (and boats) sway once per beat, so a faster tempo means a faster sway.
    const amp = this.reducedMotion ? 0.03 : 0.09;
    // Starry night: the stars twinkle on every beat instead (a quick glint that fades; at most 160 BPM, under 3 a second).
    const ph = beat - Math.floor(beat), glow = this.reducedMotion ? 0.3 : Math.exp(-5 * ph);
    for (const tr of this.trees) {
      const u = tr.userData;
      if (u.kind === 'star') { u.mat.emissiveIntensity = 0.35 + 0.9 * glow; u.glint.scale.setScalar(0.25 + 0.9 * glow); u.glint.rotation.z = this.reducedMotion ? 0 : ph * 0.4; }
      else u.pivot.rotation.z = amp * Math.sin(Math.PI * beat);
    }
    // Loud & Soft: in loud bars, rabbits hop (fish jump) on every beat.
    for (const cr of this.critters) {
      const u = cr.userData;
      if (u.kind === 'meteor') { const f = this.reducedMotion ? 0.3 : ph; u.body.position.set(f * 7, 15 - f * 4, 0); u.body.visible = f < 0.75; }
      else u.body.position.y = this.reducedMotion ? 0 : Math.abs(Math.sin(Math.PI * beat)) * 0.6;
    }
    for (const c of this.constellation || []) {
      const on = beat >= c.beat && beat < c.beat + 0.3;
      c.mat.emissive.setHex(on ? (c.soft ? 0x7fa8d8 : 0xfff0a0) : 0x2a2550);
      if (c.line) c.line.color.setHex(beat >= c.beat && beat < c.beat + 0.5 ? 0xfff0a0 : 0x8c86c9);
    }
    // The Milky Way brightens in loud bars and fades in soft ones.
    // The sky follows the place you are looking at: in the park, the lane you stand beside; elsewhere, your coaster's.
    const focusEnv = this.mode === 'hub' ? this.envAt(this.walkPos.x + this.hubView.pan.x, this.walkPos.z + this.hubView.pan.z) : this.env;
    this.blendSky(ENV_LOOK[focusEnv] || ENV_LOOK.meadow, this.reducedMotion ? 1 : Math.min(1, dt * 1.2));
    { const lv = this.env === 'stars' && this.mode !== 'hub' ? this.song.dyn?.[Math.floor(b / BEATS_PER_BAR)] || 2 : 2, target = [0.3, 0.3, 0.55, 1][lv] * (this.skyStars ?? 0); this.milkyWay.material.opacity += (target - this.milkyWay.material.opacity) * Math.min(1, dt * 3); }
    // Beat station lamps: each one lights when its clap sounds.
    for (const l of this.coaster.userData.lamps || []) {
      const on = beat >= l.beat && beat < l.beat + (l.soft ? 0.3 : 0.35);
      l.mat.emissive.setHex(on ? l.on : 0x000000); l.mat.emissiveIntensity = l.soft ? 0.45 : 1;
    }

    // Voice partners ride their own tracks in time with the music.
    for (const v of this.voiceRiders || []) { const p = v.at(b), q2 = v.at(Math.min(len, b + 0.05)); v.rider.position.copy(p).add(new THREE.Vector3(0, 0.1, 0)); const d = q2.sub(p); if (d.lengthSq() > 1e-8) v.rider.rotation.z = Math.atan2(d.y, d.x); }
    // Chords: the haze low in the sky follows the chord now playing. Bright chords warm it, gentle (minor) ones cool it.
    const ch = CHORDS[song.chords?.[Math.floor(b / BEATS_PER_BAR)]];
    const hazeTarget = !ch || this.mode === 'hub' ? this.baseHaze : new THREE.Color(ch.mood === 'bright' ? (this.env === 'stars' ? 0xd08cff : 0xffc98a) : (this.env === 'stars' ? 0x4f6bff : 0x9fb4ff));
    const before = this.haze.getHex(); this.haze.lerp(hazeTarget, this.reducedMotion ? 1 : Math.min(1, dt * 2.5));
    if (this.haze.getHex() !== before) this.sky.paint(this.haze);
    // The bar now playing: its carpet of flowers, waves or specks glows (one smooth change per bar, never a flash).
    // The daylight takes the chord's mood too: warm sunlight for bright chords, cool blue light for gentle ones.
    const playBar = Math.floor(b / BEATS_PER_BAR), live = this.mode !== 'hub', ease = this.reducedMotion ? 1 : Math.min(1, dt * 4);
    for (const m of this.coaster.userData.chordMarks || []) {
      const on = live && m.bar === playBar;
      m.mat.emissiveIntensity += ((on ? 0.95 : m.base) - m.mat.emissiveIntensity) * ease;
    }
    const lightTo = ch && live ? (ch.mood === 'bright' ? WARM_LIGHT : COOL_LIGHT) : BASE_LIGHT, k2 = this.reducedMotion ? 1 : Math.min(1, dt * 2.5);
    this.hemi.color.lerp(lightTo.sky, k2); this.sun.color.lerp(lightTo.sun, k2); this.chordLight = (this.chordLight ?? 1) + ((ch && live ? (ch.mood === 'bright' ? 1.15 : 0.78) : 1) - (this.chordLight ?? 1)) * k2;

    // Walker + guide in the park, on the winding path.
    if (this.walker) {
      const u = this.walker.userData;
      let moving = 0;
      if (this.flight) {
        // Flying back along the route: you hold the guide with both hands and it carries you over the park.
        const f = this.flight; f.t = Math.min(1, f.t + dt / f.dur);
        const e = f.t < 0.5 ? 2 * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 2) / 2;
        const pos = f.from.clone().lerp(f.to, e); pos.y = Math.sin(Math.PI * f.t) * f.h + f.y0 * (1 - e);
        const dir = f.to.clone().sub(f.from); if (dir.lengthSq() > 1e-6) this.walker.rotation.y = Math.atan2(dir.x, dir.z);
        this.walker.position.copy(pos);
        u.armL.position.set(-0.26, 1.78, 0); u.armR.position.set(0.26, 1.78, 0); u.armL.rotation.x = u.armR.rotation.x = 0;
        if (f.t >= 1) {
          this.flight = null; if (f.point) this.walkPos.copy(f.to); else this.walkS = f.s; this.walkTarget = null;
          u.armL.position.set(-0.37, 0.72, 0); u.armR.position.set(0.37, 0.72, 0);
          f.done && f.done();
        }
      } else if (this.offCar) {
        // Out of the car, across to the middle of the platform, then turn to face the park.
        const ex = this.exit, from = this.car.position.clone().setY(LIFT.y), to = new THREE.Vector3(this.exitInfo.px + 1, LIFT.y, 2.6);
        if (ex && ex.phase === 'step') {
          ex.t = Math.min(1, ex.t + dt / (this.reducedMotion ? 0.4 : 1.3));
          const k = ex.t, pos = from.clone().lerp(to, k); pos.y = LIFT.y + 0.15 + Math.sin(Math.PI * Math.min(1, k * 2)) * 0.35 * (k < 0.5 ? 1 : 0);
          this.walker.position.copy(pos); this.walker.rotation.y = Math.atan2(to.x - from.x, to.z - from.z); moving = 1;
          if (ex.t >= 1) { const done = ex.done; this.exit = null; done && done(); }
        } else { this.walker.position.copy(to); this.walker.rotation.y += (0 - this.walker.rotation.y) * Math.min(1, dt * 4); }
      } else if (this.boarding) {
        // Up the steps, across the platform, into the car.
        const bd = this.boarding; bd.t = Math.min(1, bd.t + dt / (this.reducedMotion ? 0.6 : 2.2));
        const seat = this.car.position.clone(), stepTop = new THREE.Vector3(-4.5, LIFT.y, 3.2);
        const pos = bd.t < 0.55 ? bd.from.clone().lerp(stepTop, bd.t / 0.55) : stepTop.clone().lerp(seat, (bd.t - 0.55) / 0.45);
        if (bd.t < 0.55) pos.y = LIFT.y * Math.min(1, Math.max(0, (bd.t / 0.55 - 0.3) / 0.7));
        const dir = pos.clone().sub(this.walker.position); if (dir.lengthSq() > 1e-6) this.walker.rotation.y = Math.atan2(dir.x, dir.z);
        this.walker.position.copy(pos); moving = 1;
        if (bd.t >= 1) { this.boarding = null; this.seated = true; bd.done && bd.done(); }
      } else {
        if (this.walkTarget !== null) {
          const d = this.walkTarget - this.walkS, step = Math.sign(d) * Math.min(Math.abs(d), dt * 7);
          this.walkS += step; if (Math.abs(d) < 0.01) this.walkTarget = null;
          moving = Math.min(1, Math.abs(d));
          const ahead = this.pathPoint(this.walkS + Math.sign(d) * 0.5), here = this.pathPoint(this.walkS);
          this.walker.rotation.y = Math.atan2(ahead.x - here.x, ahead.z - here.z);
        } else if (this.mode === 'hub' && this.moveDir) moving = this.moveFree(dt);
        // Jumping: up and back down again.
        if (this.jumpY > 0) { this.vy -= 20 * dt; this.jumpY = Math.max(0, this.jumpY + this.vy * dt); if (!this.jumpY) this.vy = 0; }
        this.walker.position.set(this.walkPos.x, this.jumpY, this.walkPos.z);
      }
      if (!this.flight) {
        const swing = this.reducedMotion ? 0 : Math.sin(performance.now() / 110) * 0.5 * moving;
        u.armL.rotation.x = swing; u.armR.rotation.x = -swing;
      }
    }
    // Walking (or flying) brings the camera back to you if you had slid it away.
    if (this.walkTarget !== null || this.flight || this.moveDir) this.hubView.pan.multiplyScalar(Math.max(0, 1 - dt * 4));
    if (!this.reducedMotion) for (const spin of this.spinners || []) spin(dt, performance.now() / 1000);
    for (const r of this.rides || []) if (!this.reducedMotion || r.obj.userData.beat != null || r.id === 'drop') r.obj.userData.spin(dt, performance.now() / 1000);
    const bob = this.reducedMotion ? 0 : Math.sin(performance.now() / 500) * 0.12;
    {
      // The guide floats beside you, a little to the right and ahead as the camera sees it.
      const y = this.hubView.yaw, w = this.walkPos, gx = w.x + Math.cos(y) * 1.7 - Math.sin(y) * 1.4, gz = w.z - Math.sin(y) * 1.7 - Math.cos(y) * 1.4;
      if (!this.guideAt) this.guideAt = new THREE.Vector3(gx, 0, gz);
      this.guideAt.lerp(new THREE.Vector3(gx, 0, gz), this.reducedMotion ? 1 : Math.min(1, dt * 5));
      this.guide.position.set(this.guideAt.x, 1.9 + bob + this.jumpY * 0.5, this.guideAt.z);
      if (this.boarding || this.mode !== 'hub') this.guide.position.set(-2.5, LIFT.y + 1.9 + bob, 3.4);
      if (this.flight && this.walker) { this.guide.position.copy(this.walker.position).add(new THREE.Vector3(0, 2.45, 0)); this.guideAt.set(this.walker.position.x, 0, this.walker.position.z); } // lands with you, not from where you took off
    }
    const park = this.mode === 'hub' || this.mode === 'portrait';
    this.guide.visible = this.mode === 'hub' || !!this.guideDock;
    if (this.guideDock) this.guide.visible = true;
    stepGuide(this.guide, dt, this.reducedMotion);
    this.park.visible = park; if (this.walker) this.walker.visible = (park && !this.seated) || !!this.offCar;
    if (this.rider) this.rider.visible = ((!park || !!this.seated) && !this.offCar) || !!this.attract;
    if (this.mode === 'portrait' && this.walker && !this.reducedMotion) this.walker.rotation.y = Math.sin(performance.now() / 1400) * 0.5;

    this.updateCamera(dt, b, len, opts);
    // Inside a tunnel the daylight fades, so only the tunnel lamps glow; it brightens again at the exit.
    const cx = this.car.position.x;
    const inTunnel = this.mode === 'ride' && this.carAt == null && (this.coaster.userData.tunnels || []).some(t => cx > t.x0 - 1 && cx < t.x1 - 0.5);
    this.light += ((inTunnel ? 0.22 : 1) - this.light) * (this.reducedMotion ? 1 : Math.min(1, dt * 5));
    this.hemi.intensity = 1.3 * this.light * (this.envLight || 1) * (this.chordLight ?? 1); this.sun.intensity = 2.4 * this.light * (this.envLight || 1) * (this.chordLight ?? 1);
    this.renderer.render(this.scene, this.camera);
    if (this.guideDock) this.renderDockedGuide();
    else if (this.guide.parent !== this.scene) { this.scene.add(this.guide); this.guide.rotation.set(0, 0, 0); }
  }

  setGuideShape(s) { this.guide.userData.shape = s; }
  get THREE() { return THREE; }
  makeAvatar(look) { return buildAvatar(look); }
  makeGuide(opts) { const g = buildGuide(opts); stepGuide(g, 0, true); return g; }
  // Rebuild the guide with new clothes, keeping its shape, place and parent scene.
  setGuide(opts) {
    const old = this.guide, g = buildGuide(opts);
    g.userData.shape = old.userData.shape; g.position.copy(old.position); g.rotation.copy(old.rotation);
    const parent = old.parent; if (parent) { parent.remove(old); parent.add(g); }
    disposeGroup(old); this.guide = g; stepGuide(g, 0, true);
  }
  // Park camera: zoom, turn around you and slide across the park. resetView() goes back to the usual view.
  zoomBy(f) { this.hubView.zoom = Math.max(0.45, Math.min(24, this.hubView.zoom * f)); } // far enough out to see the whole park
  orbitBy(dYaw, dPitch) { this.hubView.yaw += dYaw; this.hubView.pitch = Math.max(-0.2, Math.min(1.0, this.hubView.pitch + dPitch)); }
  panBy(dx, dy) {
    const y = this.hubView.yaw, k = 0.04 * this.hubView.zoom * 8;
    this.hubView.pan.x += (-dx * Math.cos(y) - dy * Math.sin(y)) * k; this.hubView.pan.z += (dx * Math.sin(y) - dy * Math.cos(y)) * k;
    this.hubView.pan.clampLength(0, 420);
  }
  resetView() { this.hubView.lift = 0; this.hubView.zoom = 1; this.hubView.yaw = 0; this.hubView.pitch = 0; this.hubView.pan.set(0, 0, 0); }
  get viewChanged() { const h = this.hubView; return Math.abs(h.zoom - 1) > 0.01 || Math.abs(h.yaw) > 0.01 || Math.abs(h.pitch) > 0.01 || h.pan.lengthSq() > 0.01; }

  // In a station the guide is drawn in its own little scene in the preview's lower-left corner,
  // so a wide preview never stretches it.
  get guideBox() { const size = Math.min(170, (this.canvas.clientHeight || 300) * 0.45); return { x: 16, y: (this.canvas.clientWidth || 1000) <= 760 ? 112 : 64, size }; }
  renderDockedGuide() {
    if (!this.guideScene) {
      this.guideScene = new THREE.Scene();
      this.guideScene.add(new THREE.HemisphereLight(0xffffff, 0x8c7fc0, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(3, 5, 6); this.guideScene.add(sun);
      this.guideCam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); this.guideCam.position.set(0, 0.45, 4.4); this.guideCam.lookAt(0, 0.15, 0);
    }
    if (this.guide.parent !== this.guideScene) this.guideScene.add(this.guide);
    const bob = this.reducedMotion ? 0 : Math.sin(performance.now() / 500) * 0.06;
    this.guide.position.set(0, bob, 0); this.guide.rotation.set(0, -0.35, 0);
    const { x, y, size } = this.guideBox;
    const r = this.renderer; r.autoClear = false; r.clearDepth();
    r.setScissorTest(true); r.setScissor(x, y, size, size); r.setViewport(x, y, size, size);
    r.render(this.guideScene, this.guideCam);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    r.setScissorTest(false); r.setViewport(0, 0, w, h); r.autoClear = true;
  }

  updateCamera(dt, b, len, opts) {
    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    if (this.mode !== 'hub') { this.scene.fog.near = 160; this.scene.fog.far = 820; }
    if (this.mode === 'portrait' && this.walker) {
      const w = this.walker.position; pos.set(w.x + 0.6, 2.2, w.z + 5.5); look.set(w.x + 0.6, 1.1, w.z);
    } else if (this.attract && this.plaza) {
      // Title screen: the plaza and its rides on the left, your coaster's land on the right, drifting very slowly.
      const v = this.attractView, span = len * BEAT_LEN, c = new THREE.Vector3(span * 0.5, 0, 14);
      const yaw = v.yaw + (this.reducedMotion ? 0 : Math.sin(performance.now() / 9000) * 0.05);
      look.copy(this.plaza).lerp(c, v.mix).setY(v.lookY).add(new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(v.side || 0));
      pos.set(look.x + Math.sin(yaw) * v.dist, v.h, look.z + Math.cos(yaw) * v.dist);
      this.scene.fog.near = 260; this.scene.fog.far = 1100;
      if (!this.attractPlaced && this.rides?.length) { this.attractPlaced = true; this.placeAttractRides(pos, look); }
    } else if (this.mode === 'hub' && this.overview) {
      // Pull back to show the whole coaster behind the park.
      // Framed so the whole coaster fits and you and the guide stay in view at the bottom right.
      const span = len * BEAT_LEN, cx = span / 2 - 4;
      pos.set(cx, 30 + span * 0.12, 74 + span * 0.25); look.set(cx, 2, 10);
    } else if (this.mode === 'hub') {
      const w = this.seated ? this.car.position.clone().setY(0) : this.walker ? this.walker.position.clone().setY(this.boarding || this.flight ? this.walker.position.y * (this.flight ? 0.5 : 1) : 0) : this.walkPos.clone();
      // Default: behind and above you. Zoom, turn and slide come from hubView (mouse, touch, keys or the view buttons).
      const h = this.hubView, base = Math.hypot(6.5, 21), el = Math.max(0.08, Math.min(1.35, Math.atan2(6.5, 21) + h.pitch));
      const d = base * h.zoom;
      look.set(w.x + 2 + h.pan.x, 2.5 + w.y + (h.lift || 0), w.z - 6 + h.pan.z);
      pos.set(look.x + Math.sin(h.yaw) * Math.cos(el) * d, look.y + Math.sin(el) * d, look.z + Math.cos(h.yaw) * Math.cos(el) * d);
      // Pulled far back, the haze moves back too, so the whole park stays clear.
      this.scene.fog.near = 160 + d; this.scene.fog.far = 820 + d * 1.5;
    } else if (this.mode === 'side') {
      const dist = 42, halfW = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * dist * this.camera.aspect;
      const span = len * BEAT_LEN;
      let x = this.car.position.x;
      // In a station the left part of the view belongs to the guide, so the track shifts right.
      const pad = this.guideDock ? halfW * 0.42 : 0, room = halfW * 2 - pad;
      x = span < room ? span / 2 - pad / 2 : Math.max(halfW - 2 - pad, Math.min(span - halfW + 2, x));
      const yMid = this.song.melody.length ? (Math.max(...this.song.melody.map(n => heightAt(this.song, n.start))) + 2) / 2 + 1 : 4;
      pos.set(x, yMid + 3, dist); look.set(x, yMid, 0);
    } else if (this.offCar && this.exitInfo) {
      // On the exit platform: a three-quarter view of you beside the parked car.
      const x = this.exitInfo.px; pos.set(x - 6, LIFT.y + 6, 13); look.set(x, LIFT.y + 0.8, 1.6);
    } else { // ride: third person, behind and above the car
      // Aim at the car itself (not the track far ahead), so a steep drop never leaves the car out of frame.
      // The camera sits just left of the melody track, high enough to see the voice tracks on both sides,
      // and never lower than the rail behind it, so it does not clip through the track on a climb.
      const c = this.car.position, BACK = 9;
      const railBehind = c.x - BACK > 0 && c.x - BACK < len * BEAT_LEN ? heightAt(this.song, (c.x - BACK) / BEAT_LEN) : c.y;
      pos.set(c.x - BACK, Math.max(c.y + 5.2, railBehind + 2.6), -0.6);
      look.set(c.x + 4.5, c.y + 0.4, -0.6);
      // Near a tunnel (car about to enter, inside, or the camera still inside after the car leaves),
      // keep the camera under the roof so the roof never fills the view.
      this.camCeil = Infinity;
      for (const t of this.coaster.userData.tunnels || []) if (pos.x < t.x1 + 1 && c.x > t.x0 - 3) this.camCeil = Math.min(this.camCeil, t.top - 1.3);
      pos.y = Math.min(pos.y, this.camCeil);
    }
    if (this.mode === 'ride' && !opts.snap && !this.reducedMotion) {
      // Position follows gently; the aim follows fast, so the car stays in view even when it drops quickly.
      this.camPos.lerp(pos, Math.min(1, dt * 3)); this.camLook.lerp(look, Math.min(1, dt * 9));
      if (!this.offCar) this.camPos.y = Math.min(this.camPos.y, this.camCeil ?? Infinity);
      this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
      const fov = this.offCar ? 42 : 55; if (Math.abs(this.camera.fov - fov) > 0.1) { this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3); this.camera.updateProjectionMatrix(); }
      return;
    }
    if (this.camera.fov !== (this.mode === 'ride' ? 55 : 42)) { this.camera.fov = this.mode === 'ride' ? 55 : 42; this.camera.updateProjectionMatrix(); }
    const k = opts.snap || this.reducedMotion ? 1 : Math.min(1, dt * 4);
    if (this.mode === 'hub' && this.flight) {
      // In flight the camera is locked to you and the guide (only the angle eases), so you never leave the frame.
      const off = this.camPos.clone().sub(this.camLook).lerp(pos.clone().sub(look), k);
      this.camLook.copy(look); this.camPos.copy(look).add(off);
    } else { this.camPos.lerp(pos, k); this.camLook.lerp(look, k); }
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
  }
}

// Vertical sky gradient, cobalt at the top fading to light sky with a pink haze low down.
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const hex = n => '#' + n.toString(16).padStart(6, '0');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sky = { top: PALETTE.skyTop, low: PALETTE.skyLow };
  const paint = (haze, top, low) => {
    if (top !== undefined) { sky.top = top; sky.low = low; }
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, hex(sky.top)); grad.addColorStop(0.55, hex(sky.low)); grad.addColorStop(1, '#' + haze.getHexString());
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256); t.needsUpdate = true;
  };
  paint(new THREE.Color(PALETTE.haze));
  return { texture: t, paint };
}

// Rails, a spine and ties along a list of points (lift hill and brake run).
function railSet(pts) {
  const out = [];
  for (const dz of [-0.62, 0.62]) out.push(tube(pts.map(p => p.clone().add(new THREE.Vector3(0, 0.05, dz))), 0.1, PALETTE.rail, 6));
  out.push(tube(pts.map(p => p.clone().add(new THREE.Vector3(0, -0.34, 0))), 0.18, 0xff7a59, 6));
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], c = pts[i + 1], mid = a.clone().add(c).multiplyScalar(0.5), d = c.clone().sub(a);
    const t = rb(0.34, 0.16, 1.7, i % 2 ? PALETTE.plank : 0xb98352, mid.x, mid.y - 0.14, 0, 0.05); t.rotation.z = Math.atan2(d.y, d.x); out.push(t);
  }
  return out;
}
// A striped barrel-vault awning: w along x, d along z, top at y.
function awning(w, d, color, x, y, z) {
  const g = new THREE.Group(), n = 8, r = d / 2;
  for (let i = 0; i < n; i++) {
    const seg = mesh(new THREE.CylinderGeometry(r, r, w, 2, 1, true, (i / n) * Math.PI, Math.PI / n), smat(i % 2 ? color : 0xfff6e8, { side: THREE.DoubleSide }));
    seg.rotation.z = Math.PI / 2; g.add(seg);
  }
  g.scale.set(1, 0.55, 1); g.position.set(x, y - r * 0.55, z); return g;
}

// Do segments a-b and c-d cross?
function segHit(ax, az, bx, bz, cx, cz, dx, dz) {
  const o = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return o(ax, az, bx, bz, cx, cz) !== o(ax, az, bx, bz, dx, dz) && o(cx, cz, dx, dz, ax, az) !== o(cx, cz, dx, dz, bx, bz);
}
