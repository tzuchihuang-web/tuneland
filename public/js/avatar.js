// Voxel characters: the player's rider, the shape-shifting guide cube, and the coaster car.
import * as THREE from '../vendor/three.module.js';
import { roundBox, smat } from './soft.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const mat = c => new THREE.MeshLambertMaterial({ color: c });
function cube(color, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(box, mat(color)); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; return m;
}

export const AVATAR_OPTIONS = {
  skin: [
    { id: 'skin0', label: 'Plain', color: '#E5F3FF' }, { id: 'skin1', label: 'Light', color: '#F3D2B3' }, { id: 'skin2', label: 'Warm', color: '#DDA77C' },
    { id: 'skin3', label: 'Tan', color: '#B07A4F' }, { id: 'skin4', label: 'Deep', color: '#6E4A33' },
  ],
  hair: [
    { id: 'short', label: 'Short' }, { id: 'tall', label: 'Tall' }, { id: 'bob', label: 'Bob' }, { id: 'none', label: 'None' },
  ],
  hairColor: [
    { id: 'h1', label: 'Black', color: '#2B2520' }, { id: 'h2', label: 'Brown', color: '#6B4428' },
    { id: 'h3', label: 'Blond', color: '#E1B85C' }, { id: 'h4', label: 'Pink', color: '#E98AB1' }, { id: 'h5', label: 'Blue', color: '#5A8BE0' },
  ],
  shirt: [
    { id: 's0', label: 'Plain', color: '#E5F3FF' }, { id: 's1', label: 'Sky', color: '#5B8DEF' }, { id: 's2', label: 'Coral', color: '#EF6F5E' }, { id: 's3', label: 'Mint', color: '#55C29A' },
    { id: 's4', label: 'Sun', color: '#F2C14E' }, { id: 's5', label: 'Lilac', color: '#A98BE0' }, { id: 's6', label: 'Ink', color: '#2E3A59' },
  ],
  top: [
    { id: 'tee', label: 'T-shirt' }, { id: 'hoodie', label: 'Hoodie' }, { id: 'jacket', label: 'Jacket' },
    { id: 'overalls', label: 'Overalls' }, { id: 'dress', label: 'Dress' }, { id: 'stripes', label: 'Striped tee' },
  ],
  pants: [
    { id: 'p0', label: 'Plain', color: '#E5F3FF' }, { id: 'p1', label: 'Navy', color: '#33405F' }, { id: 'p2', label: 'Denim', color: '#4A6FA5' }, { id: 'p3', label: 'Khaki', color: '#C9A66B' },
    { id: 'p4', label: 'Black', color: '#24242C' }, { id: 'p5', label: 'Plum', color: '#7A4A86' },
  ],
  hat: [
    { id: 'none', label: 'No hat' }, { id: 'cap', label: 'Cap' }, { id: 'beanie', label: 'Beanie' }, { id: 'bucket', label: 'Bucket hat' },
    { id: 'crown', label: 'Note crown', unlock: 'all-five' }, { id: 'headphones', label: 'Headphones', unlock: 'first-ride' },
  ],
  extra: [
    { id: 'none', label: 'Nothing' }, { id: 'glasses', label: 'Glasses' }, { id: 'shades', label: 'Sunglasses' },
    { id: 'scarf', label: 'Scarf' }, { id: 'backpack', label: 'Backpack' }, { id: 'bowtie', label: 'Bow tie' },
  ],
};

// The guide can be dressed too: its colour, its eyes and something on top.
export const GUIDE_OPTIONS = {
  color: [
    { id: 'sun', label: 'Sun', color: '#FFD23A' }, { id: 'mint', label: 'Mint', color: '#6FD8B0' }, { id: 'coral', label: 'Coral', color: '#FF8A72' },
    { id: 'sky', label: 'Sky', color: '#7AB8FF' }, { id: 'lilac', label: 'Lilac', color: '#B79CFF' }, { id: 'pink', label: 'Pink', color: '#FF9FCB' },
  ],
  eyes: [{ id: 'dots', label: 'Dots' }, { id: 'round', label: 'Round' }, { id: 'happy', label: 'Smiley' }, { id: 'sleepy', label: 'Sleepy' }],
  topper: [
    { id: 'none', label: 'Nothing' }, { id: 'antenna', label: 'Antenna' }, { id: 'bow', label: 'Bow' }, { id: 'leaf', label: 'Leaf' },
    { id: 'tophat', label: 'Top hat' }, { id: 'note', label: 'Music note' },
  ],
};
export function defaultGuide() { return { name: '', color: 'sun', eyes: 'dots', topper: 'none' }; }

export function defaultLook() { return { skin: 'skin0', hair: 'short', hairColor: 'h1', shirt: 's0', top: 'tee', pants: 'p0', hat: 'none', extra: 'none' }; }
const pick = (list, id) => (list.find(o => o.id === id) || list[0]);
const shade = hex => '#' + new THREE.Color(hex).multiplyScalar(0.78).getHexString();

export function buildAvatar(look = defaultLook()) {
  const g = new THREE.Group();
  const skin = pick(AVATAR_OPTIONS.skin, look.skin).color;
  const shirt = pick(AVATAR_OPTIONS.shirt, look.shirt).color;
  const hairC = pick(AVATAR_OPTIONS.hairColor, look.hairColor).color;
  const pants = pick(AVATAR_OPTIONS.pants, look.pants).color, top = look.top || 'tee';
  // legs, body, arms, head
  g.add(cube(pants, 0.2, 0.45, 0.22, -0.12, 0.23, 0), cube(pants, 0.2, 0.45, 0.22, 0.12, 0.23, 0));
  g.add(cube(top === 'overalls' ? pants : shirt, 0.56, 0.55, 0.32, 0, 0.72, 0));
  const armL = cube(shirt, 0.16, 0.5, 0.18, -0.37, 0.72, 0), armR = cube(shirt, 0.16, 0.5, 0.18, 0.37, 0.72, 0);
  g.add(armL, armR);
  // Outfit details, all on the front (+z) or around the body.
  if (top === 'overalls') g.add(cube(shirt, 0.56, 0.16, 0.33, 0, 0.92, 0), cube(pants, 0.08, 0.2, 0.02, -0.16, 0.92, 0.17), cube(pants, 0.08, 0.2, 0.02, 0.16, 0.92, 0.17), cube('#F2C14E', 0.06, 0.06, 0.02, -0.16, 0.86, 0.18), cube('#F2C14E', 0.06, 0.06, 0.02, 0.16, 0.86, 0.18));
  if (top === 'hoodie') g.add(cube(shirt, 0.5, 0.26, 0.12, 0, 0.98, -0.2), cube('#ffffff', 0.03, 0.16, 0.02, -0.07, 0.86, 0.17), cube('#ffffff', 0.03, 0.16, 0.02, 0.07, 0.86, 0.17), cube(shade(shirt), 0.32, 0.12, 0.02, 0, 0.58, 0.17));
  if (top === 'jacket') g.add(cube('#FFFDF6', 0.18, 0.5, 0.02, 0, 0.72, 0.17), cube(shade(shirt), 0.04, 0.5, 0.02, -0.11, 0.72, 0.172), cube(shade(shirt), 0.04, 0.5, 0.02, 0.11, 0.72, 0.172));
  if (top === 'dress') g.add(cube(shirt, 0.66, 0.26, 0.4, 0, 0.42, 0), cube(shade(shirt), 0.56, 0.06, 0.33, 0, 0.62, 0));
  if (top === 'stripes') for (const y of [0.56, 0.72, 0.88]) g.add(cube('#FFFDF6', 0.57, 0.06, 0.33, 0, y, 0));
  g.add(cube(skin, 0.58, 0.58, 0.52, 0, 1.3, 0));
  // face (front = +z)
  g.add(cube('#1d1d1d', 0.08, 0.1, 0.02, -0.13, 1.33, 0.265), cube('#1d1d1d', 0.08, 0.1, 0.02, 0.13, 1.33, 0.265));
  g.add(cube('#c1585a', 0.16, 0.04, 0.02, 0, 1.17, 0.265));
  const hair = look.hair;
  if (hair === 'short') g.add(cube(hairC, 0.62, 0.16, 0.56, 0, 1.64, 0), cube(hairC, 0.62, 0.3, 0.1, 0, 1.47, -0.24));
  if (hair === 'tall') g.add(cube(hairC, 0.62, 0.36, 0.56, 0, 1.74, 0), cube(hairC, 0.62, 0.3, 0.1, 0, 1.47, -0.24));
  if (hair === 'bob') g.add(cube(hairC, 0.66, 0.18, 0.58, 0, 1.64, 0), cube(hairC, 0.1, 0.5, 0.56, -0.33, 1.35, -0.02), cube(hairC, 0.1, 0.5, 0.56, 0.33, 1.35, -0.02), cube(hairC, 0.66, 0.5, 0.1, 0, 1.35, -0.26));
  const hat = look.hat;
  if (hat === 'cap') g.add(cube('#EF6F5E', 0.64, 0.18, 0.6, 0, 1.68, 0), cube('#EF6F5E', 0.5, 0.06, 0.3, 0, 1.6, 0.4));
  if (hat === 'beanie') g.add(cube('#55C29A', 0.66, 0.28, 0.6, 0, 1.7, 0), cube('#ffffff', 0.18, 0.12, 0.18, 0, 1.9, 0));
  if (hat === 'crown') { [['#E4505D', -0.24], ['#F08A2C', -0.12], ['#E8B923', 0], ['#2FA37A', 0.12], ['#4B78DB', 0.24]].forEach(([c, x]) => g.add(cube(c, 0.11, 0.26, 0.11, x, 1.74, 0.2))); g.add(cube('#E8B923', 0.62, 0.08, 0.56, 0, 1.62, 0)); }
  if (hat === 'headphones') g.add(cube('#2E3A59', 0.7, 0.08, 0.14, 0, 1.66, 0), cube('#2E3A59', 0.1, 0.24, 0.2, -0.33, 1.32, 0), cube('#2E3A59', 0.1, 0.24, 0.2, 0.33, 1.32, 0));
  if (hat === 'bucket') g.add(cube('#C9A66B', 0.62, 0.22, 0.58, 0, 1.7, 0), cube('#C9A66B', 0.8, 0.05, 0.76, 0, 1.6, 0));
  const extra = look.extra;
  if (extra === 'glasses' || extra === 'shades') {
    const c = extra === 'shades' ? '#1B1540' : '#2E3A59', lens = extra === 'shades' ? '#1B1540' : '#BFE3FF';
    g.add(cube(lens, 0.16, 0.12, 0.02, -0.13, 1.33, 0.272), cube(lens, 0.16, 0.12, 0.02, 0.13, 1.33, 0.272), cube(c, 0.5, 0.03, 0.02, 0, 1.385, 0.274));
  }
  if (extra === 'scarf') g.add(cube('#E4505D', 0.6, 0.12, 0.36, 0, 1.0, 0), cube('#E4505D', 0.12, 0.3, 0.04, 0.14, 0.85, 0.18));
  if (extra === 'backpack') g.add(cube('#E8B923', 0.42, 0.44, 0.16, 0, 0.74, -0.24), cube('#C99A1E', 0.3, 0.14, 0.04, 0, 0.64, -0.33));
  if (extra === 'bowtie') g.add(cube('#E4505D', 0.1, 0.1, 0.03, -0.07, 0.97, 0.17), cube('#E4505D', 0.1, 0.1, 0.03, 0.07, 0.97, 0.17), cube('#B8323F', 0.05, 0.06, 0.04, 0, 0.97, 0.175));
  g.userData = { armL, armR };
  return g;
}

// The guide: a cube with a face that changes shape to explain each idea.
// The guide is four voxel blocks plus a face. Each shape is a target layout for the blocks;
// stepGuide() eases the blocks toward the target, so the cube visibly reshapes itself.
const Q = (x, y, z, sx, sy, sz) => ({ p: [x, y, z], s: [sx, sy, sz] });
export const GUIDE_SHAPES = {
  cube: { blocks: [Q(-.225, 0, -.225, .45, .9, .45), Q(.225, 0, -.225, .45, .9, .45), Q(-.225, 0, .225, .45, .9, .45), Q(.225, 0, .225, .45, .9, .45)], face: Q(0, .1, .455, 1, 1, 1) },
  stairs: { blocks: [Q(-.6, -.25, 0, .38, .4, .6), Q(-.2, -.1, 0, .38, .7, .6), Q(.2, .05, 0, .38, 1, .6), Q(.6, .2, 0, .38, 1.3, .6)], face: Q(.6, .6, .305, .42, .42, 1) },
  long: { blocks: [Q(-.9, -.25, 0, .6, .4, .6), Q(-.3, -.25, 0, .6, .4, .6), Q(.3, -.25, 0, .6, .4, .6), Q(.9, -.25, 0, .6, .4, .6)], face: Q(0, -.25, .305, .6, .45, 1) },
  short: { blocks: [Q(-.75, -.3, 0, .26, .3, .5), Q(-.25, -.3, 0, .26, .3, .5), Q(.25, -.3, 0, .26, .3, .5), Q(.75, -.3, 0, .26, .3, .5)], face: Q(-.25, -.3, .255, .26, .3, 1) },
  fast: { blocks: [Q(-.35, .3, 0, 1.0, .14, .3), Q(-.55, 0, 0, 1.2, .14, .3), Q(-.25, -.3, 0, .8, .14, .3), Q(.65, 0, 0, .7, .7, .7)], face: Q(.65, .05, .355, .75, .75, 1) },
  slow: { blocks: [Q(-.35, -.22, -.225, .7, .45, .45), Q(.35, -.22, -.225, .7, .45, .45), Q(-.35, -.22, .225, .7, .45, .45), Q(.35, -.22, .225, .7, .45, .45)], face: Q(0, -.2, .455, .7, .55, 1) },
  ticket: { blocks: [Q(-.325, .3, 0, .65, .4, .16), Q(.325, .3, 0, .65, .4, .16), Q(-.325, -.1, 0, .65, .4, .16), Q(.325, -.1, 0, .65, .4, .16)], face: Q(0, .1, .085, .9, .9, 1) },
};
GUIDE_SHAPES.happy = GUIDE_SHAPES.cube;

export function buildGuide(opts = defaultGuide()) {
  const g = new THREE.Group();
  const body = pick(GUIDE_OPTIONS.color, opts.color).color;
  const blocks = GUIDE_SHAPES.cube.blocks.map(b => { const m = cube(body, ...b.s, ...b.p); g.add(m); return m; });
  const face = new THREE.Group(), ink = '#1B1540';
  let eyeL, eyeR;
  if (opts.eyes === 'round') { eyeL = cube(ink, 0.16, 0.16, 0.02, -0.18, 0.1, 0); eyeR = cube(ink, 0.16, 0.16, 0.02, 0.18, 0.1, 0); face.add(cube('#ffffff', 0.05, 0.05, 0.03, -0.15, 0.13, 0.005), cube('#ffffff', 0.05, 0.05, 0.03, 0.21, 0.13, 0.005)); }
  else if (opts.eyes === 'happy') { eyeL = new THREE.Group(); eyeR = new THREE.Group(); for (const [e, x] of [[eyeL, -0.18], [eyeR, 0.18]]) { e.add(cube(ink, 0.05, 0.05, 0.02, -0.06, 0.07, 0), cube(ink, 0.06, 0.05, 0.02, 0, 0.11, 0), cube(ink, 0.05, 0.05, 0.02, 0.06, 0.07, 0)); e.position.x = x; } }
  else if (opts.eyes === 'sleepy') { eyeL = cube(ink, 0.16, 0.04, 0.02, -0.18, 0.08, 0); eyeR = cube(ink, 0.16, 0.04, 0.02, 0.18, 0.08, 0); }
  else { eyeL = cube(ink, 0.12, 0.16, 0.02, -0.18, 0.1, 0); eyeR = cube(ink, 0.12, 0.16, 0.02, 0.18, 0.1, 0); }
  const mouth = cube(ink, 0.26, 0.05, 0.02, 0, -0.16, 0);
  face.add(eyeL, eyeR, mouth); face.position.set(0, 0.1, 0.455); g.add(face);
  // Something on top rides along with the face, so it stays on the guide whatever shape it takes.
  const top = new THREE.Group(); top.position.set(0, 0.36, -0.45); face.add(top);
  const t = opts.topper;
  if (t === 'antenna') top.add(cube('#2E3A59', 0.05, 0.3, 0.05, 0, 0.15, 0), cube('#E4505D', 0.14, 0.14, 0.14, 0, 0.34, 0));
  if (t === 'bow') top.add(cube('#E4505D', 0.2, 0.16, 0.1, -0.13, 0.08, 0.1), cube('#E4505D', 0.2, 0.16, 0.1, 0.13, 0.08, 0.1), cube('#B8323F', 0.08, 0.1, 0.12, 0, 0.08, 0.1));
  if (t === 'leaf') { top.add(cube('#6B4428', 0.05, 0.16, 0.05, 0, 0.08, 0)); const l = cube('#55C29A', 0.24, 0.08, 0.14, 0.1, 0.17, 0); l.rotation.z = 0.4; top.add(l); }
  if (t === 'tophat') top.add(cube('#1B1540', 0.5, 0.05, 0.5, 0, 0.03, 0), cube('#1B1540', 0.34, 0.32, 0.34, 0, 0.21, 0), cube('#E4505D', 0.35, 0.06, 0.35, 0, 0.09, 0));
  if (t === 'note') top.add(cube('#1B1540', 0.04, 0.34, 0.04, 0.06, 0.2, 0), cube('#1B1540', 0.14, 0.1, 0.1, 0, 0.04, 0), cube('#1B1540', 0.12, 0.05, 0.04, 0.12, 0.34, 0));
  g.userData = { blocks, face, eyeL, eyeR, mouth, shape: 'cube', t: 0 };
  return g;
}

export function stepGuide(g, dt, instant) {
  const u = g.userData, target = GUIDE_SHAPES[u.shape] || GUIDE_SHAPES.cube;
  const k = instant ? 1 : 1 - Math.exp(-dt * 9);
  target.blocks.forEach((b, i) => {
    const m = u.blocks[i];
    m.position.x += (b.p[0] - m.position.x) * k; m.position.y += (b.p[1] - m.position.y) * k; m.position.z += (b.p[2] - m.position.z) * k;
    m.scale.x += (b.s[0] - m.scale.x) * k; m.scale.y += (b.s[1] - m.scale.y) * k; m.scale.z += (b.s[2] - m.scale.z) * k;
  });
  const f = target.face;
  u.face.position.x += (f.p[0] - u.face.position.x) * k; u.face.position.y += (f.p[1] - u.face.position.y) * k; u.face.position.z += (f.p[2] - u.face.position.z) * k;
  u.face.scale.x += (f.s[0] - u.face.scale.x) * k; u.face.scale.y += (f.s[1] - u.face.scale.y) * k;
  // A happy guide smiles wider.
  const smile = u.shape === 'happy' ? 0.38 : 0.26;
  u.mouth.scale.x += (smile - u.mouth.scale.x) * k;
}

export function buildCar(color = '#FFD23A') {
  // Soft low-poly car: a rounded tub with walls high enough that the rider sits inside it.
  // The rider and the guide keep their block look.
  const g = new THREE.Group(), body = smat(color), trim = smat('#E0A91F');
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  add(roundBox(1.9, 0.34, 1.4, 0.14), body, 0, 0.32, 0);            // floor
  for (const z of [-0.62, 0.62]) add(roundBox(1.9, 0.78, 0.16, 0.07), body, 0, 0.78, z); // side walls
  add(roundBox(0.16, 0.78, 1.4, 0.07), body, -0.88, 0.78, 0);      // back wall
  add(roundBox(0.5, 0.95, 1.4, 0.22), trim, 0.78, 0.82, 0);        // rounded nose
  for (const z of [-0.62, 0.62]) add(roundBox(1.4, 0.1, 0.22, 0.04), trim, -0.15, 1.2, z); // top trim
  const wheel = new THREE.CylinderGeometry(0.16, 0.16, 0.14, 8), wm = smat('#2E3A59');
  for (const x of [-0.55, 0.55]) for (const z of [-0.6, 0.6]) { const w = add(wheel, wm, x, 0.12, z); w.rotation.x = Math.PI / 2; }
  return g;
}

// Voice partners: a small block character for each voice, sitting in its own little car.
export function buildPartner(color, voice) {
  const g = new THREE.Group();
  const cart = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color }));
  cart.scale.set(1.4, 0.5, 1.0); cart.position.y = 0.3; cart.castShadow = true;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xfffdf6 }));
  const size = voice === 'bass' ? 0.8 : 0.6;
  body.scale.setScalar(size); body.position.set(-0.1, 0.55 + size / 2, 0); body.castShadow = true;
  const eye = new THREE.MeshLambertMaterial({ color: 0x1b1540 });
  for (const z of [-0.14, 0.14]) { const e = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), eye); e.scale.set(0.04, 0.1, 0.08); e.position.set(-0.1 + size / 2 + 0.01, 0.6 + size * 0.6, z); g.add(e); }
  g.add(cart, body);
  return g;
}
