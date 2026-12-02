// Voxel characters: the player's rider, the shape-shifting guide cube, and the coaster car.
import * as THREE from '../vendor/three.module.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const mat = c => new THREE.MeshLambertMaterial({ color: c });
function cube(color, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(box, mat(color)); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; return m;
}

export const AVATAR_OPTIONS = {
  skin: [
    { id: 'skin1', label: 'Light', color: '#F3D2B3' }, { id: 'skin2', label: 'Warm', color: '#DDA77C' },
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
    { id: 's1', label: 'Sky', color: '#5B8DEF' }, { id: 's2', label: 'Coral', color: '#EF6F5E' }, { id: 's3', label: 'Mint', color: '#55C29A' },
    { id: 's4', label: 'Sun', color: '#F2C14E' }, { id: 's5', label: 'Lilac', color: '#A98BE0' }, { id: 's6', label: 'Ink', color: '#2E3A59' },
  ],
  hat: [
    { id: 'none', label: 'No hat' }, { id: 'cap', label: 'Cap' }, { id: 'beanie', label: 'Beanie' },
    { id: 'crown', label: 'Note crown', unlock: 'all-five' }, { id: 'headphones', label: 'Headphones', unlock: 'first-ride' },
  ],
};

export function defaultLook() { return { skin: 'skin2', hair: 'short', hairColor: 'h1', shirt: 's1', hat: 'none' }; }
const pick = (list, id) => (list.find(o => o.id === id) || list[0]);

export function buildAvatar(look = defaultLook()) {
  const g = new THREE.Group();
  const skin = pick(AVATAR_OPTIONS.skin, look.skin).color;
  const shirt = pick(AVATAR_OPTIONS.shirt, look.shirt).color;
  const hairC = pick(AVATAR_OPTIONS.hairColor, look.hairColor).color;
  // legs, body, arms, head
  g.add(cube('#33405f', 0.2, 0.45, 0.22, -0.12, 0.23, 0), cube('#33405f', 0.2, 0.45, 0.22, 0.12, 0.23, 0));
  g.add(cube(shirt, 0.56, 0.55, 0.32, 0, 0.72, 0));
  const armL = cube(shirt, 0.16, 0.5, 0.18, -0.37, 0.72, 0), armR = cube(shirt, 0.16, 0.5, 0.18, 0.37, 0.72, 0);
  g.add(armL, armR);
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
  g.userData = { armL, armR };
  return g;
}

// The guide: a cube with a face that changes shape to explain each idea.
export function buildGuide() {
  const g = new THREE.Group();
  const body = cube('#FFC845', 0.9, 0.9, 0.9, 0, 0, 0);
  g.add(body);
  const eyeL = cube('#1d1d1d', 0.12, 0.16, 0.02, -0.18, 0.1, 0.455), eyeR = cube('#1d1d1d', 0.12, 0.16, 0.02, 0.18, 0.1, 0.455);
  const mouth = cube('#c1585a', 0.26, 0.06, 0.02, 0, -0.16, 0.455);
  g.add(eyeL, eyeR, mouth);
  g.userData = { body, eyeL, eyeR, mouth };
  return g;
}

export function buildCar(color = '#FFC845') {
  const g = new THREE.Group();
  g.add(cube(color, 1.7, 0.5, 1.3, 0, 0.45, 0));
  g.add(cube('#ffffff', 0.2, 0.4, 1.3, 0.75, 0.85, 0));
  g.add(cube('#2E3A59', 0.25, 0.25, 0.25, -0.55, 0.15, 0.5), cube('#2E3A59', 0.25, 0.25, 0.25, 0.55, 0.15, 0.5));
  g.add(cube('#2E3A59', 0.25, 0.25, 0.25, -0.55, 0.15, -0.5), cube('#2E3A59', 0.25, 0.25, 0.25, 0.55, 0.15, -0.5));
  return g;
}
