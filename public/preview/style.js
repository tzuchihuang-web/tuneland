// Art style preview: soft low-poly instead of voxels. Separate from the game.
import * as THREE from '../vendor/three.module.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 900);

// ---------- palette ----------
const C = {
  grass: '#86c96b', grass2: '#6fb65f', grassDark: '#5a9f55', sand: '#f2dcaa', curb: '#fff6e4',
  rail: '#fff6e8', spine: '#ff7a59', tie: '#3f3a6b', support: '#f3f0ff', foot: '#c9c3e6',
  car: '#ffd23a', carDark: '#e0a91f', trunk: '#b8714a', pine: '#3f9e7a', pine2: '#56b48a',
  leaf: '#7cc96b', leaf2: '#a6d65f', bush: '#5fae6a', cloud: '#ffffff',
  skin: '#e7b48f', hair: '#3a2a22', shirt: '#4f7be0', pants: '#2e3a59', ink: '#1b1540',
  awnA: '#ff7a59', awnB: '#fff6e8', deck: '#e8e2ff', lampOff: '#fff1c2', lampOn: '#ffd23a',
};
const mats = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, metalness: 0, ...opts }));
  return mats.get(key);
}
function mesh(geo, color, opts) { const m = new THREE.Mesh(geo, typeof color === 'string' ? mat(color, opts) : color); m.castShadow = true; m.receiveShadow = true; return m; }
// A box with softly bevelled edges, centred on the origin.
function roundBox(w, h, d, r = 0.12, seg = 2) {
  r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const s = new THREE.Shape(), x = -w / 2 + r, y = -h / 2 + r, iw = w - 2 * r, ih = h - 2 * r;
  s.moveTo(x, y); s.lineTo(x + iw, y); s.lineTo(x + iw, y + ih); s.lineTo(x, y + ih); s.lineTo(x, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: seg, steps: 1, curveSegments: 1 });
  g.translate(0, 0, -(d - 2 * r) / 2); g.computeVertexNormals(); return g;
}
const rand = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

// ---------- sky ----------
function skyTexture(top, mid, bottom) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, top); gr.addColorStop(0.55, mid); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const DAY = { sky: skyTexture('#3f86e6', '#8cc6f5', '#e7f6ff'), fog: '#d8eefc', hemiSky: '#e9f4ff', hemiGround: '#7aa86a', hemi: 1.3, sun: '#fff0d6', sunI: 2.6, exposure: 1.05 };
const NIGHT = { sky: skyTexture('#0d0b2e', '#2a2470', '#6b4f9e'), fog: '#3a3270', hemiSky: '#8d8cff', hemiGround: '#2a2350', hemi: 0.7, sun: '#b9c2ff', sunI: 0.9, exposure: 1.1 };
scene.fog = new THREE.Fog(DAY.fog, 90, 420);
const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemi); scene.add(hemi);
const sun = new THREE.DirectionalLight(DAY.sun, DAY.sunI);
sun.position.set(-30, 55, 40); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 50, bottom: -50, near: 1, far: 200 });
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = 4;
sun.target.position.set(30, 0, 0); scene.add(sun, sun.target);

// ---------- ground: gentle hills, flat where the park is ----------
{
  const geo = new THREE.PlaneGeometry(520, 420, 90, 72); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, cols = [];
  const g1 = new THREE.Color(C.grass), g2 = new THREE.Color(C.grass2), g3 = new THREE.Color(C.grassDark);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + 30, z = p.getZ(i);
    const flat = Math.max(0, Math.min(1, (Math.abs(z) - 30) / 40)) + Math.max(0, Math.min(1, (Math.abs(x - 32) - 60) / 40));
    const h = (Math.sin(x * 0.045) * Math.cos(z * 0.05) * 6 + Math.sin(x * 0.11 + z * 0.07) * 2.2 + 3) * Math.min(1, flat);
    p.setY(i, Math.max(0, h) + (rand() - 0.5) * 0.25 * Math.min(1, flat));
    p.setX(i, p.getX(i) + 30);
    const c = (h > 4 ? g3 : rand() > 0.5 ? g1 : g2).clone(); cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  ground.receiveShadow = true; scene.add(ground);
}

// ---------- the coaster: a short melody ----------
const BPM = 100, MELODY = [[0, 2, 60], [2, 1, 64], [3, 1, 67], [4, 2, 72], [6, 2, 69], [8, 1, 67], [9, 1, 65], [10, 2, 64], [12, 1, 62], [13, 1, 64], [14, 2, 60], [16, 2, 65], [18, 2, 69], [20, 4, 72], [24, 2, 67], [26, 2, 64], [28, 4, 60]];
const BEATS = 32, X = b => b * 2.2, Y = m => 3 + (m - 60) * 0.42;
// Height follows the notes: flat while a note holds, a smooth ramp between notes.
function heightAt(x) {
  const b = x / 2.2; let y = Y(60);
  for (let i = 0; i < MELODY.length; i++) {
    const [nb, len, m] = MELODY[i], prev = i ? Y(MELODY[i - 1][2]) : Y(60);
    if (b >= nb - 0.35) { const k = Math.min(1, (b - nb + 0.35) / 0.7); y = prev + (Y(m) - prev) * k * k * (3 - 2 * k); }
  }
  const end = MELODY[MELODY.length - 1]; if (b > end[0] + end[1]) { const k = Math.min(1, (b - end[0] - end[1]) / 1.5); y = Y(end[2]) + (Y(60) - Y(end[2])) * k * k * (3 - 2 * k); }
  return y;
}
const pts = [];
for (let x = -6; x <= X(BEATS) + 6; x += 0.3) pts.push(new THREE.Vector3(x, heightAt(x), 0));
const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5); curve.arcLengthDivisions = 2000;
const track = new THREE.Group(); scene.add(track);
const ups = [];
{
  const N = 600, frames = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const side = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3().crossVectors(side, tan).normalize();
    frames.push({ p, tan, up, side }); ups.push(up);
  }
  const offsetCurve = (dz, dy) => new THREE.CatmullRomCurve3(frames.map(f => f.p.clone().addScaledVector(f.up, dy).add(new THREE.Vector3(0, 0, dz))));
  for (const dz of [-0.62, 0.62]) track.add(mesh(new THREE.TubeGeometry(offsetCurve(dz, 0), 500, 0.12, 6, false), C.rail));
  track.add(mesh(new THREE.TubeGeometry(offsetCurve(0, -0.34), 500, 0.2, 5, false), C.spine));
  // ties
  const tieGeo = roundBox(0.22, 0.12, 1.5, 0.05, 1);
  const len = curve.getLength();
  for (let s = 0; s < len; s += 0.7) {
    const t = s / len, p = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const tie = mesh(tieGeo, C.tie); tie.position.copy(p).y -= 0.12; tie.rotation.z = Math.atan2(tan.y, tan.x); track.add(tie);
  }
  // supports with a soft footing
  const footGeo = new THREE.CylinderGeometry(0.55, 0.7, 0.35, 8);
  for (let x = -4; x < X(BEATS) + 5; x += 4.4) {
    const p = new THREE.Vector3(x, heightAt(x), 0), h = p.y - 0.5;
    const col = mesh(new THREE.CylinderGeometry(0.17, 0.2, h, 8), C.support); col.position.set(p.x, h / 2, 0); track.add(col);
    const foot = mesh(footGeo, C.foot); foot.position.set(p.x, 0.17, 0); track.add(foot);
    const fork = mesh(roundBox(0.25, 0.25, 1.4, 0.08, 1), C.support); fork.position.set(p.x, p.y - 0.55, 0); track.add(fork);
  }
}

// ---------- car and rider ----------
function buildRider() {
  const g = new THREE.Group();
  const body = mesh(new THREE.CapsuleGeometry(0.28, 0.35, 3, 8), C.shirt); body.position.y = 0.55; g.add(body);
  const head = mesh(new THREE.SphereGeometry(0.3, 10, 8), C.skin); head.position.y = 1.15; g.add(head);
  const hair = mesh(new THREE.SphereGeometry(0.32, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), C.hair); hair.position.y = 1.18; hair.rotation.z = 0.25; g.add(hair);
  for (const z of [-0.11, 0.11]) { const e = mesh(new THREE.SphereGeometry(0.045, 6, 4), C.ink); e.position.set(0.27, 1.18, z); g.add(e); }
  for (const z of [-0.36, 0.36]) { const a = mesh(new THREE.CapsuleGeometry(0.08, 0.35, 2, 6), C.skin); a.position.set(0.05, 0.85, z); a.rotation.x = z > 0 ? -0.5 : 0.5; g.add(a); }
  return g;
}
function buildCar() {
  const g = new THREE.Group();
  const shell = mesh(roundBox(2.0, 0.7, 1.45, 0.25, 3), C.car); shell.position.y = 0.45; g.add(shell);
  const nose = mesh(roundBox(0.5, 0.55, 1.35, 0.22, 3), C.carDark); nose.position.set(0.95, 0.6, 0); g.add(nose);
  const seat = mesh(roundBox(1.1, 0.2, 1.1, 0.08, 1), C.ink); seat.position.set(-0.2, 0.82, 0); g.add(seat);
  const bar = mesh(new THREE.TorusGeometry(0.42, 0.06, 6, 12, Math.PI), C.rail); bar.position.set(0.25, 0.95, 0); bar.rotation.y = Math.PI / 2; g.add(bar);
  for (const x of [-0.6, 0.6]) for (const z of [-0.62, 0.62]) { const w = mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.14, 8), C.ink); w.rotation.x = Math.PI / 2; w.position.set(x, 0.12, z); g.add(w); }
  const rider = buildRider(); rider.position.set(-0.2, 0.85, 0); rider.scale.setScalar(0.85); g.add(rider);
  return g;
}
const car = buildCar(); scene.add(car);

// ---------- the guide: a soft rounded cube with a face ----------
const guide = new THREE.Group();
{
  const body = mesh(roundBox(1.1, 1.1, 1.1, 0.28, 3), C.car); guide.add(body);
  for (const z of [-0.2, 0.2]) { const e = mesh(new THREE.CapsuleGeometry(0.06, 0.1, 2, 6), C.ink); e.position.set(0.56, 0.1, z); guide.add(e); }
  const smile = mesh(new THREE.TorusGeometry(0.14, 0.035, 4, 10, Math.PI), C.ink); smile.position.set(0.56, -0.15, 0); smile.rotation.set(0, Math.PI / 2, Math.PI); guide.add(smile);
  for (const z of [-0.36, 0.36]) { const ch = mesh(new THREE.SphereGeometry(0.08, 6, 4), '#ff9f8a'); ch.position.set(0.53, -0.05, z); ch.scale.x = 0.4; guide.add(ch); }
  guide.position.set(-4, 1.4, 7); guide.rotation.y = -2.2; scene.add(guide);
}

// ---------- station: platform, striped awning, steps ----------
{
  const st = new THREE.Group(); st.position.set(-9.5, 0, 0);
  const deck = mesh(roundBox(7, 1.2, 5.5, 0.2, 2), C.deck); deck.position.set(0, 0.6, 0.5); st.add(deck);
  for (let i = 0; i < 3; i++) { const s = mesh(roundBox(1.6, 0.4, 0.6, 0.1, 1), C.deck); s.position.set(-0.5, 0.2 + i * 0.4 - 0.4, 3.9 - i * 0.55); s.scale.y = 1; st.add(s); }
  for (const x of [-3, 3]) for (const z of [-1.8, 2.8]) { const p = mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.4, 8), C.rail); p.position.set(x, 2.9, z); st.add(p); }
  // A barrel-vault awning in alternating stripes.
  const n = 8;
  for (let i = 0; i < n; i++) {
    const seg = mesh(new THREE.CylinderGeometry(2.6, 2.6, 7, 3, 1, true, -Math.PI / 2 + (i / n) * Math.PI, Math.PI / n), i % 2 ? C.awnA : C.awnB, { side: THREE.DoubleSide });
    seg.rotation.z = Math.PI / 2; seg.position.set(0, 4.5, 0.5); seg.scale.set(1, 1, 0.75); st.add(seg);
  }
  const sign = mesh(roundBox(3.6, 0.9, 0.2, 0.15, 2), C.ink); sign.position.set(0, 7.0, 0.5); st.add(sign);
  scene.add(st);
}

// ---------- the path to the next station ----------
{
  const pathCurve = new THREE.CatmullRomCurve3([[-12, 9], [-2, 12], [12, 13.5], [26, 12], [40, 14], [56, 12.5], [70, 14], [84, 11]].map(([x, z]) => new THREE.Vector3(x, 0.06, z)));
  const N = 200, w = 2.2, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = pathCurve.getPointAt(t), tan = pathCurve.getTangentAt(t), n = new THREE.Vector3(-tan.z, 0, tan.x);
    for (const s of [-1, 1]) { const q = p.clone().addScaledVector(n, s * w); pos.push(q.x, 0.08, q.z); }
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const path = new THREE.Mesh(g, mat(C.sand, { side: THREE.DoubleSide })); path.receiveShadow = true; scene.add(path);
  const stone = new THREE.DodecahedronGeometry(0.28, 0);
  for (let i = 0; i <= 120; i++) {
    const t = i / 120, p = pathCurve.getPointAt(t), tan = pathCurve.getTangentAt(t), n = new THREE.Vector3(-tan.z, 0, tan.x);
    for (const s of [-1, 1]) { const m = mesh(stone, C.curb); m.position.copy(p).addScaledVector(n, s * (w + 0.2)); m.position.y = 0.1; m.scale.y = 0.6; m.rotation.y = rand() * 3; scene.add(m); }
  }
  // Benches and lamp posts along the path.
  for (const x of [8, 30, 52, 74]) {
    const t = Math.min(1, Math.max(0, (x + 12) / 96)), p = pathCurve.getPointAt(t);
    const bench = new THREE.Group();
    const seat = mesh(roundBox(2, 0.18, 0.6, 0.06, 1), C.trunk); seat.position.y = 0.5; bench.add(seat);
    const back = mesh(roundBox(2, 0.5, 0.14, 0.06, 1), C.trunk); back.position.set(0, 0.85, 0.28); bench.add(back);
    for (const bx of [-0.8, 0.8]) { const l = mesh(roundBox(0.12, 0.5, 0.5, 0.04, 1), C.ink); l.position.set(bx, 0.25, 0); bench.add(l); }
    bench.position.set(p.x, 0, p.z + 3.2); scene.add(bench);
  }
}

// ---------- beat lamps beside the track (one per beat) ----------
const lamps = [];
for (let b = 0; b < BEATS; b++) {
  const g = new THREE.Group();
  const post = mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.2, 6), C.ink); post.position.y = 1.1; g.add(post);
  const bulb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), new THREE.MeshStandardMaterial({ color: C.lampOff, emissive: C.lampOn, emissiveIntensity: 0.1, flatShading: true }));
  bulb.position.y = 2.35; g.add(bulb);
  g.position.set(X(b) + 1.1, 0, -3.2); scene.add(g); lamps.push(bulb);
}

// ---------- trees, bushes, rocks ----------
function pine(s = 1) {
  const g = new THREE.Group();
  const trunk = mesh(new THREE.CylinderGeometry(0.18, 0.24, 1, 6), C.trunk); trunk.position.y = 0.5; g.add(trunk);
  [[1.3, 1.6, 1.4], [1.05, 1.4, 2.3], [0.75, 1.2, 3.1]].forEach(([r, h, y], i) => { const c = mesh(new THREE.ConeGeometry(r, h, 7), i % 2 ? C.pine2 : C.pine); c.position.y = y; c.rotation.y = rand() * 3; g.add(c); });
  g.scale.setScalar(s); return g;
}
function roundTree(s = 1) {
  const g = new THREE.Group();
  const trunk = mesh(new THREE.CylinderGeometry(0.16, 0.26, 1.6, 6), C.trunk); trunk.position.y = 0.8; g.add(trunk);
  const crown = mesh(new THREE.IcosahedronGeometry(1.25, 0), rand() > 0.5 ? C.leaf : C.leaf2); crown.position.y = 2.4; crown.rotation.set(rand(), rand(), rand()); g.add(crown);
  const c2 = mesh(new THREE.IcosahedronGeometry(0.8, 0), C.leaf); c2.position.set(0.6, 2.0, 0.4); g.add(c2);
  g.scale.setScalar(s); return g;
}
function bush() { const m = mesh(new THREE.IcosahedronGeometry(0.6, 0), C.bush); m.scale.set(1.3, 0.8, 1); m.position.y = 0.35; m.rotation.y = rand() * 3; return m; }
const nearTrack = (x, z) => (Math.abs(z) < 5.5 && x > -16 && x < X(BEATS) + 10) || (z > 7 && z < 17.5 && x > -14 && x < 88) || (x > -14 && x < -4 && z > -4 && z < 6);
for (let i = 0; i < 170; i++) {
  const x = -40 + rand() * 150, z = (rand() > 0.5 ? 1 : -1) * (6 + rand() * 45);
  if (nearTrack(x, z)) continue;
  const r = rand(), t = r < 0.45 ? pine(0.8 + rand() * 0.6) : r < 0.8 ? roundTree(0.8 + rand() * 0.5) : bush();
  t.position.x = x; t.position.z = z; scene.add(t);
}

// ---------- a ferris wheel in the distance ----------
const wheel = new THREE.Group();
{
  const ring = mesh(new THREE.TorusGeometry(9, 0.3, 6, 24), C.awnA); wheel.add(ring);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const spoke = mesh(new THREE.CylinderGeometry(0.08, 0.08, 9, 4), C.rail); spoke.position.set(Math.cos(a) * 4.5, Math.sin(a) * 4.5, 0); spoke.rotation.z = a - Math.PI / 2; wheel.add(spoke);
    const cab = mesh(roundBox(1.3, 1.1, 1.3, 0.3, 2), i % 3 === 0 ? C.car : i % 3 === 1 ? '#7ab8ff' : '#b79cff'); cab.position.set(Math.cos(a) * 9, Math.sin(a) * 9 - 0.8, 0); cab.userData.a = a; wheel.add(cab);
  }
  wheel.position.set(70, 11, -40);
  const stand = new THREE.Group(); stand.position.set(70, 0, -40);
  for (const s of [-1, 1]) for (const z of [-1.4, 1.4]) { const leg = mesh(new THREE.CylinderGeometry(0.25, 0.35, 12, 6), C.support); leg.position.set(s * 3, 5.6, z); leg.rotation.z = -s * 0.28; stand.add(leg); }
  scene.add(wheel, stand);
}

// ---------- clouds ----------
const clouds = new THREE.Group(); scene.add(clouds);
for (let i = 0; i < 14; i++) {
  const c = new THREE.Group(), n = 3 + Math.floor(rand() * 3);
  for (let k = 0; k < n; k++) { const p = new THREE.Mesh(new THREE.IcosahedronGeometry(2 + rand() * 2.2, 1), mat(C.cloud, { roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.25 })); p.position.set(k * 2.6 - n, rand() * 1.4, rand() * 2); p.scale.y = 0.7; c.add(p); }
  c.position.set(-60 + rand() * 220, 28 + rand() * 18, -90 - rand() * 80); clouds.add(c);
}

// ---------- starry night: twinkling stars and a milky way ----------
const night = new THREE.Group(); night.visible = false; scene.add(night);
const twinkles = [];
{
  const geo = new THREE.OctahedronGeometry(0.5, 0);
  for (let i = 0; i < 70; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#fff7d6', transparent: true, fog: false }));
    m.position.set(-50 + rand() * 190, 10 + rand() * 40, -45 - rand() * 90); m.scale.set(1.1, 2.4, 1.1); m.userData.phase = rand() * 6;
    night.add(m); twinkles.push(m);
  }
  const N = 1800, pos = [];
  for (let i = 0; i < N; i++) { const t = rand(); pos.push(-80 + t * 260, 30 + t * 30 + (rand() - 0.5) * 14, -150 + (rand() - 0.5) * 10); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  night.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#d9d4ff', size: 0.5, transparent: true, opacity: 0.7, fog: false })));
}
function setMood(n) {
  const M = n ? NIGHT : DAY;
  scene.background = M.sky; scene.fog.color.set(M.fog); hemi.color.set(M.hemiSky); hemi.groundColor.set(M.hemiGround); hemi.intensity = M.hemi;
  sun.color.set(M.sun); sun.intensity = M.sunI; renderer.toneMappingExposure = M.exposure;
  night.visible = n; clouds.visible = !n;
}
setMood(false);

// ---------- camera: drag to orbit in park view; follow the car in ride view ----------
let view = 'park', yaw = -0.62, pitch = 0.36, dist = 44, dragging = null;
const target = new THREE.Vector3(10, 3, 3);
canvas.addEventListener('pointerdown', e => { dragging = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!dragging || view === 'ride') return;
  yaw -= (e.clientX - dragging.x) * 0.005; pitch = Math.max(0.08, Math.min(1.3, pitch + (e.clientY - dragging.y) * 0.004)); dragging = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', () => { dragging = null; });
canvas.addEventListener('wheel', e => { dist = Math.max(12, Math.min(110, dist * (1 + Math.sign(e.deltaY) * 0.08))); e.preventDefault(); }, { passive: false });
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
  const v = b.dataset.view;
  if (v === 'stars') { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); setMood(on); if (on && view === 'park') { pitch = 0.16; target.set(20, 9, 0); } else if (view === 'park') { pitch = 0.36; target.set(10, 3, 3); } return; }
  view = v; document.querySelectorAll('[data-view]:not([data-view=stars])').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
  if (v === 'side') { yaw = -Math.PI / 2 + 0.0001; pitch = 0.12; dist = 52; target.set(X(BEATS) / 2, 4, 0); }
  if (v === 'park') { yaw = -0.62; pitch = 0.36; dist = 44; target.set(10, 3, 3); }
}));
window.__preview = { setView: v => document.querySelector(`[data-view=${v}]`).click(), setT: t => { fixedT = t; } };
let fixedT = null;

function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const camPos = new THREE.Vector3(), look = new THREE.Vector3();
const clock = new THREE.Clock(); let time = 0;
const rideSeconds = (BEATS + 6) * 60 / BPM;
function frame() {
  const dt = Math.min(0.05, clock.getDelta()); time += dt;
  const t = fixedT ?? (reduce && view !== 'ride' ? 0.3 : (time % rideSeconds) / rideSeconds);
  const p = curve.getPointAt(t), tan = curve.getTangentAt(t);
  car.position.copy(p).y += 0.05; car.rotation.z = Math.atan2(tan.y, tan.x);
  const beat = (p.x / 2.2);
  lamps.forEach((l, i) => { const near = Math.max(0, 1 - Math.abs(beat - i - 0.5) * 1.2); l.material.emissiveIntensity = (night.visible ? 0.5 : 0.1) + near * (night.visible ? 2.4 : 1.6); });
  guide.position.y = 1.2 + (reduce ? 0 : Math.sin(time * 2) * 0.12);
  if (!reduce) { wheel.rotation.z = time * 0.08; wheel.children.forEach(c => { if (c.userData.a !== undefined) { const a = c.userData.a + wheel.rotation.z; c.position.set(Math.cos(a) * 9, Math.sin(a) * 9 - 0.8, 0); c.rotation.z = -wheel.rotation.z; } }); clouds.position.x = (time * 0.6) % 40; }
  twinkles.forEach(s => { const k = (time * 0.7 + s.userData.phase) % 3; s.material.opacity = 0.35 + 0.65 * Math.exp(-k * 3); s.scale.y = 1 + 0.8 * Math.exp(-k * 3); });
  if (view === 'ride') {
    const want = p.clone().add(new THREE.Vector3(-9.5, 4.6, -0.8)); camPos.lerp(want, Math.min(1, dt * 4));
    camera.position.copy(camPos); look.lerp(p.clone().add(new THREE.Vector3(5, 0.5, 0)), Math.min(1, dt * 8)); camera.lookAt(look);
  } else {
    camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(target); camPos.copy(camera.position); look.copy(target);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
