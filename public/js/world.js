// The 3D world: meadow, park path with station booths, and the player's coaster.
import * as THREE from '../vendor/three.module.js';
import { BEAT_LEN, BEATS_PER_BAR, PALETTE, TRACK_BASE, CHORDS, VOICES, VOICE_IDS } from './config.js';
import { buildTrack, buildVoiceTrack, disposeGroup, pointAt, tangentAt, heightAt } from './track.js';
import { buildAvatar, buildGuide, buildCar, stepGuide, buildPartner } from './avatar.js';
import { dressPark, pennant, FLAG } from './parkdecor.js';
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
// My coasters: every saved coaster stands in its own lane behind yours, each in the place it was built for.
// A walkway carries on past the boarding platform and runs along the start of every lane.
export const LANE = { first: -34, gap: 30, half: 15, walkX: -13.5 };
export const laneZ = i => LANE.first - LANE.gap * i;
const galleryPath = n => n ? [[-9.5, 7.2], [-13.5, 3], [-13.5, -8], ...Array.from({ length: n }, (_, i) => [LANE.walkX, laneZ(i) + 5]), [LANE.walkX, laneZ(n - 1) - 4]] : [];
// What each environment looks like. The music rules are the same everywhere.
const ENV_LOOK = {
  meadow: { floor: [0x8fd16f, 0x7fc767, 0x9bd879], hill: [0x6fb65f, 0x5a9f55], path: PALETTE.path, fog: PALETTE.skyHorizon, haze: PALETTE.haze, top: PALETTE.skyTop, low: PALETTE.skyLow, light: 1 },
  water: { floor: [0x4fa3e8, 0x5aaeee, 0x4699e0], hill: [0x4fa3e8, 0x4699e0], path: 0xf2dcaa, fog: PALETTE.skyHorizon, haze: PALETTE.haze, top: PALETTE.skyTop, low: PALETTE.skyLow, light: 1, flat: true },
  stars: { floor: [0x2f5a5a, 0x2a5254, 0x335f5c], hill: [0x26484c, 0x203f44], path: 0xcfc6f0, fog: 0x2a2466, haze: 0x7a5cc8, top: 0x120d3a, low: 0x2b2275, light: 0.6 },
};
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
    const geo = new THREE.PlaneGeometry(1600, 1400, 120, 105); geo.rotateX(-Math.PI / 2); geo.translate(120, 0, 20);
    const pos = geo.attributes.position, jit = seeded(3);
    this.terrainJ = []; this.terrainN = [];
    for (let i = 0; i < pos.count; i++) { this.terrainJ.push(jit()); this.terrainN.push(jit()); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3));
    this.terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
    this.terrain.receiveShadow = true; this.scene.add(this.terrain);
    this.lanes = []; this.shapeTerrain();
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
      const m = new THREE.Mesh(new THREE.ConeGeometry(w / 2, h, 6 + Math.floor(rnd() * 3), 2), smat(cols[Math.floor(cols.length / 2)])); m.position.y = h / 2; g.add(m);
      const side = new THREE.Mesh(new THREE.ConeGeometry(w * 0.32, h * 0.6, 6), smat(cols[cols.length - 1])); side.position.set(w * 0.3, h * 0.3, w * 0.1); g.add(side);
      if (snow) { const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.13, h * 0.26, 6 + Math.floor(rnd() * 3)), smat(0xf6f6f4)); cap.position.y = h * 0.87; g.add(cap); }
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

  // Ground heights: flat where the park, your coaster and the lanes of My coasters are, rolling hills beyond.
  shapeTerrain() {
    const pos = this.terrain.geometry.attributes.position, flatMin = this.lanes.length ? laneZ(this.lanes.length - 1) - 25 : -35;
    this.terrainH = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const out = Math.max(0, (z - 85) / 60) + Math.max(0, (flatMin - z) / 60) + Math.max(0, (x - 340) / 60) + Math.max(0, (-60 - x) / 60);
      const k = Math.min(1, out), h = (Math.sin(x * 0.03) * Math.cos(z * 0.035) * 7 + Math.sin(x * 0.07 + z * 0.05) * 3 + 6) * k * k;
      this.terrainH.push(Math.max(0, h) + (k > 0 ? (this.terrainJ[i] - 0.5) * 0.6 * k : 0));
    }
  }
  // Which environment the ground belongs to at depth z: your coaster's, or the lane's of a saved coaster.
  envAtZ(z) {
    if (z >= LANE.first + LANE.half || !this.lanes.length) return this.env;
    const i = Math.floor((LANE.first + LANE.half - z) / LANE.gap);
    return this.lanes[i]?.env || this.env;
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
    const OFF = [-7, -3.5, 0, 3.5, 7], sand = new THREE.Color(0xf2dcaa);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), n = this.terrainN[i], look = ENV_LOOK[this.envAtZ(z)] || ENV_LOOK.meadow;
      const h = look.flat ? 0 : this.terrainH[i];
      pos.setY(i, h);
      mix.setRGB(0, 0, 0); let water = 0;
      for (const o of OFF) {
        const lk = ENV_LOOK[this.envAtZ(z + o)] || ENV_LOOK.meadow; if (lk.flat) water++;
        c.setHex(h > 3 ? lk.hill[n > 0.5 ? 0 : 1] : lk.floor[Math.floor(n * lk.floor.length)]); mix.r += c.r / OFF.length; mix.g += c.g / OFF.length; mix.b += c.b / OFF.length;
      }
      if (water && water < OFF.length) mix.lerp(sand, look.flat ? 0.75 : 0.45); // the shore
      col.setXYZ(i, mix.r, mix.g, mix.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true; this.terrain.geometry.computeVertexNormals();
    // Wave crests wherever there is water, clear of every track.
    this.scene.remove(this.waves); this.waves = new THREE.Group(); this.scene.add(this.waves);
    const zMin = this.lanes.length ? laneZ(this.lanes.length - 1) - 30 : -110, span = Math.round(110 - zMin), xSpan = this.lanes.length ? 320 : 260;
    const count = Math.round(260 * span / 220 * xSpan / 260);
    for (let k = 0; k < count; k++) {
      const x = -90 + (k * 37) % xSpan, z = 110 - ((k * 53) % span);
      if (Math.abs(z) < 4 || this.lanes.some((l, i) => Math.abs(z - laneZ(i)) < 4) || !(ENV_LOOK[this.envAtZ(z)] || {}).flat) continue;
      const m = new THREE.Mesh(this.crestGeo, this.crest); m.scale.set(1.6, 0.15, 0.5); m.position.set(x, 0.02, z); m.rotation.y = k; this.waves.add(m);
    }
    const envs = [this.env, ...this.lanes.map(l => l.env)];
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
    if (this.parkBits) { this.park.remove(this.parkBits); this.scene.remove(this.landmarks); }
    const bits = new THREE.Group(); this.parkBits = bits; this.park.add(bits);
    const pts = [...PARK.path, ...galleryPath(this.lanes.length)].map(([x, z]) => new THREE.Vector3(x, 0.06, z));
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    this.pathLen = this.curve.getLength();
    this.pathPts = this.curve.getSpacedPoints(700);
    this.spotS = PARK.spots.map(([x, z]) => this.nearestS(x, z));
    this.galleryS = this.lanes.map((_, i) => this.nearestS(LANE.walkX, laneZ(i) + 5));
    // Path surface: a ribbon that follows the curve.
    const W = 1.7, pos = [], idx = [];
    this.pathPts.forEach((p, i) => {
      const n = this.normalAt(i / 700 * this.pathLen);
      pos.push(p.x + n.x * W, 0.06, p.z + n.z * W, p.x - n.x * W, 0.06, p.z - n.z * W);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const ribbon = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: (ENV_LOOK[this.env] || {}).path || PALETTE.path, side: THREE.DoubleSide, roughness: 1 })); ribbon.receiveShadow = true;
    bits.add(ribbon); this.pathMesh = ribbon;
    // Queue rails on both edges, and lamp posts, like a theme-park line.
    for (const [side, color] of [[1, 0x9be3a0], [-1, 0x7ab8ff]]) {
      const edge = this.pathPts.map((p, i) => { const n = this.normalAt(i / 700 * this.pathLen); return new THREE.Vector3(p.x + n.x * W * side, 0.75, p.z + n.z * W * side); });
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 500, 0.1, 6, false), lambert(color));
      tube.castShadow = true; bits.add(tube);
    }
    const postMat = lambert(0x3d3a6b), bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff1c2, emissive: 0xffc21a, emissiveIntensity: 0.35, roughness: 0.5 });
    const postGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.9, 6), bulbGeo = new THREE.IcosahedronGeometry(0.16, 1);
    for (let s = 1; s < this.pathLen - 4; s += 4) {
      if ([...this.spotS, ...this.galleryS].some(v => Math.abs(v - s) < 3.5)) continue;
      const p = this.curve.getPointAt(s / this.pathLen), n = this.normalAt(s);
      for (const side of [1, -1]) {
        const post = new THREE.Mesh(postGeo, postMat); post.position.set(p.x + n.x * W * side, 0.45, p.z + n.z * W * side);
        const bulb = new THREE.Mesh(bulbGeo, bulbMat); bulb.position.set(post.position.x, 1.0, post.position.z);
        bits.add(post, bulb);
      }
    }
    // Boarding platform beside the lift hill, with steps down to the end of the path.
    const deck = rb(9, LIFT.y - 0.2, 3.6, 0xf3f0ff, -5, (LIFT.y - 0.2) / 2, 2.4, 0.2);
    const edgeStripe = rb(9, 0.08, 0.3, 0xffd23a, -5, LIFT.y - 0.17, 0.75, 0.03);
    bits.add(deck, edgeStripe);
    for (let k = 0; k < 3; k++) { const h = (LIFT.y - 0.2) * (k + 1) / 4; bits.add(rb(2.4, h, 0.7, 0xe2dcf5, -4.5, h / 2, 4.55 + (2 - k) * 0.7, Math.min(0.1, h * 0.3))); }
    const sign = this.textSprite('Platform', '#2FA37A'); sign.position.set(-5, 4.6, 3.9); bits.add(sign);
    // Theme-park dressing along the path, plus a Ferris wheel and a carousel in the distance.
    const dressed = dressPark(this, W); bits.add(dressed.group); this.landmarks = dressed.landmarks; this.scene.add(dressed.landmarks); this.spinners = dressed.spinners;
  }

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
  fly(s, done) {
    const from = this.pathPoint(this.walkS).setY(0), to = this.pathPoint(s).setY(0), dist = from.distanceTo(to);
    if (dist < 0.5) { this.walkS = s; this.walkTarget = null; done && done(); return; }
    this.flight = { t: 0, s, from, to, done, h: Math.min(9, 2.5 + dist * 0.12), dur: this.reducedMotion ? 0.5 : Math.min(2.6, 1.2 + dist * 0.025) };
  }
  board(done) { this.boarding = { t: 0, done, from: this.walker.position.clone() }; }

  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  setLook(look) {
    if (this.rider) this.car.remove(this.rider);
    if (this.walker) this.scene.remove(this.walker);
    this.rider = buildAvatar(look); this.rider.position.set(-0.2, 0.55, 0); this.rider.rotation.y = Math.PI / 2; this.rider.scale.setScalar(0.85);
    this.car.add(this.rider);
    this.walker = buildAvatar(look); this.walker.position.copy(this.pathPoint(this.walkS)).setY(0); this.scene.add(this.walker);
  }

  // Rebuild everything that depends on the song.
  setSong(song) {
    this.song = song;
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

  // My coasters behind yours. songs: [{ key, title, song }]. Rebuilds only when something changed.
  setGallery(songs) {
    const key = songs.map(x => x.key).join('|');
    if (key === this.galleryKey) return; this.galleryKey = key;
    const resized = songs.length !== this.lanes.length;
    this.lanes = songs.map(x => ({ env: ENV_LOOK[x.song.env] ? x.song.env : 'meadow', song: x.song, title: x.title }));
    if (resized) {
      const wp = this.walker && this.walker.position.clone();
      this.shapeTerrain(); this.buildPark();
      if (wp && !this.flight) this.walkS = Math.min(this.pathLen, this.nearestS(wp.x, wp.z));
      if (this.walkTarget !== null) this.walkTarget = Math.min(this.walkTarget, this.pathLen);
    }
    this.paintGround();
    if (this.gallery) { disposeGroup(this.gallery); this.scene.remove(this.gallery); }
    this.gallery = new THREE.Group(); this.scene.add(this.gallery);
    this.lanes.forEach((l, i) => this.gallery.add(this.laneGroup(l, i)));
  }
  // One saved coaster, standing still in its lane: track, voice tracks, the park beside it, lift, platforms and a name sign.
  laneGroup(lane, i) {
    const { song, env } = lane, g = new THREE.Group(); g.position.z = laneZ(i);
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
    for (const [x, w] of [[-5, 9], [x0 + EXIT.stop, 9]]) g.add(rb(w, LIFT.y - 0.2, 3.6, 0xf3f0ff, x, (LIFT.y - 0.2) / 2, 2.4, 0.2), rb(w, 0.08, 0.3, 0xffd23a, x, LIFT.y - 0.17, 0.75, 0.03));
    const car = buildCar(); car.position.set(LIFT.x0 + 1, LIFT.y + 0.4, 0); g.add(car);
    const sign = this.textSprite(lane.title, '#7A5CC8'); sign.position.set(-5, 4.6, 3.9); g.add(sign);
    return g;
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
    this.boothList = stations.map((st, i) => {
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
      this.booths.add(g); return { ...st, group: g };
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
  update(dt, beat, opts = {}) {
    this.beat = beat;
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
    const focusEnv = this.mode === 'hub' && this.walker ? this.envAtZ(this.walker.position.z + this.hubView.pan.z) : this.env;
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

    // Walker + guide in the park, on the winding path.
    if (this.walker) {
      const u = this.walker.userData;
      let moving = 0;
      if (this.flight) {
        // Flying back along the route: you hold the guide with both hands and it carries you over the park.
        const f = this.flight; f.t = Math.min(1, f.t + dt / f.dur);
        const e = f.t < 0.5 ? 2 * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 2) / 2;
        const pos = f.from.clone().lerp(f.to, e); pos.y = Math.sin(Math.PI * f.t) * f.h;
        const dir = f.to.clone().sub(f.from); if (dir.lengthSq() > 1e-6) this.walker.rotation.y = Math.atan2(dir.x, dir.z);
        this.walker.position.copy(pos);
        u.armL.position.set(-0.26, 1.78, 0); u.armR.position.set(0.26, 1.78, 0); u.armL.rotation.x = u.armR.rotation.x = 0;
        if (f.t >= 1) {
          this.flight = null; this.walkS = f.s; this.walkTarget = null;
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
        } else if (this.mode === 'hub') { this.walker.rotation.y += (0 - this.walker.rotation.y) * Math.min(1, dt * 6); }
        this.walker.position.copy(this.pathPoint(this.walkS)).setY(0);
      }
      if (!this.flight) {
        const swing = this.reducedMotion ? 0 : Math.sin(performance.now() / 110) * 0.5 * moving;
        u.armL.rotation.x = swing; u.armR.rotation.x = -swing;
      }
    }
    // Walking (or flying) brings the camera back to you if you had slid it away.
    if (this.walkTarget !== null || this.flight) this.hubView.pan.multiplyScalar(Math.max(0, 1 - dt * 4));
    if (!this.reducedMotion) for (const spin of this.spinners || []) spin(dt, performance.now() / 1000);
    const bob = this.reducedMotion ? 0 : Math.sin(performance.now() / 500) * 0.12;
    {
      // The guide floats a little ahead of you on the path.
      const gp = this.pathPoint(Math.min(this.pathLen, this.walkS + 2.2)), n = this.normalAt(this.walkS + 2.2);
      this.guide.position.set(gp.x + n.x * 0.6, 1.9 + bob, gp.z + n.z * 0.6);
      if (this.boarding || this.mode !== 'hub') this.guide.position.set(-2.5, LIFT.y + 1.9 + bob, 3.4);
      if (this.flight && this.walker) this.guide.position.copy(this.walker.position).add(new THREE.Vector3(0, 2.45, 0));
    }
    const park = this.mode === 'hub' || this.mode === 'portrait';
    this.guide.visible = this.mode === 'hub' || !!this.guideDock;
    if (this.guideDock) this.guide.visible = true;
    stepGuide(this.guide, dt, this.reducedMotion);
    this.park.visible = park; if (this.walker) this.walker.visible = (park && !this.seated) || !!this.offCar;
    if (this.rider) this.rider.visible = (!park || !!this.seated) && !this.offCar;
    if (this.mode === 'portrait' && this.walker && !this.reducedMotion) this.walker.rotation.y = Math.sin(performance.now() / 1400) * 0.5;

    this.updateCamera(dt, b, len, opts);
    // Inside a tunnel the daylight fades, so only the tunnel lamps glow; it brightens again at the exit.
    const cx = this.car.position.x;
    const inTunnel = this.mode === 'ride' && this.carAt == null && (this.coaster.userData.tunnels || []).some(t => cx > t.x0 - 1 && cx < t.x1 - 0.5);
    this.light += ((inTunnel ? 0.22 : 1) - this.light) * (this.reducedMotion ? 1 : Math.min(1, dt * 5));
    this.hemi.intensity = 1.3 * this.light * (this.envLight || 1); this.sun.intensity = 2.4 * this.light * (this.envLight || 1);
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
  zoomBy(f) { this.hubView.zoom = Math.max(0.45, Math.min(7, this.hubView.zoom * f)); }
  orbitBy(dYaw, dPitch) { this.hubView.yaw += dYaw; this.hubView.pitch = Math.max(-0.2, Math.min(1.0, this.hubView.pitch + dPitch)); }
  panBy(dx, dy) {
    const y = this.hubView.yaw, k = 0.04 * this.hubView.zoom * 8;
    this.hubView.pan.x += (-dx * Math.cos(y) - dy * Math.sin(y)) * k; this.hubView.pan.z += (dx * Math.sin(y) - dy * Math.cos(y)) * k;
    this.hubView.pan.clampLength(0, 160);
  }
  resetView() { this.hubView.zoom = 1; this.hubView.yaw = 0; this.hubView.pitch = 0; this.hubView.pan.set(0, 0, 0); }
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
    if (this.mode === 'portrait' && this.walker) {
      const w = this.walker.position; pos.set(w.x + 0.6, 2.2, w.z + 5.5); look.set(w.x + 0.6, 1.1, w.z);
    } else if (this.mode === 'hub' && this.overview) {
      // Pull back to show the whole coaster behind the park.
      // Framed so the whole coaster fits and you and the guide stay in view at the bottom right.
      const span = len * BEAT_LEN, cx = span / 2 - 4;
      pos.set(cx, 30 + span * 0.12, 74 + span * 0.25); look.set(cx, 2, 10);
    } else if (this.mode === 'hub') {
      const w = this.seated ? this.car.position.clone().setY(0) : this.walker ? this.walker.position.clone().setY(this.boarding || this.flight ? this.walker.position.y * (this.flight ? 0.5 : 1) : 0) : this.pathPoint(this.walkS);
      // Default: behind and above you. Zoom, turn and slide come from hubView (mouse, touch, keys or the view buttons).
      const h = this.hubView, base = Math.hypot(6.5, 21), el = Math.max(0.08, Math.min(1.35, Math.atan2(6.5, 21) + h.pitch));
      const d = base * h.zoom;
      look.set(w.x + 2 + h.pan.x, 2.5 + w.y, w.z - 6 + h.pan.z);
      pos.set(look.x + Math.sin(h.yaw) * Math.cos(el) * d, look.y + Math.sin(el) * d, look.z + Math.cos(h.yaw) * Math.cos(el) * d);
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
    this.camPos.lerp(pos, k); this.camLook.lerp(look, k);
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
