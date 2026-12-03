// Soft low-poly look: bevelled boxes, flat-shaded standard materials, tubes along curves.
import * as THREE from '../vendor/three.module.js';

const geoCache = new Map(), matCache = new Map();

// A box with softly rounded edges, centred on the origin. Cached by size.
export function roundBox(w, h, d, r) {
  r = r ?? Math.min(0.18, Math.min(w, h, d) * 0.28);
  r = Math.max(0.005, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
  const key = [w, h, d, r].map(v => v.toFixed(3)).join('|');
  if (geoCache.has(key)) return geoCache.get(key);
  const s = new THREE.Shape(), x = -w / 2 + r, y = -h / 2 + r, iw = w - 2 * r, ih = h - 2 * r;
  s.moveTo(x, y); s.lineTo(x + iw, y); s.lineTo(x + iw, y + ih); s.lineTo(x, y + ih); s.lineTo(x, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 2, steps: 1, curveSegments: 1 });
  g.translate(0, 0, -(d - 2 * r) / 2); g.computeVertexNormals();
  geoCache.set(key, g); return g;
}
// Flat-shaded standard material (shared when the options match).
export function smat(color, opts = {}) {
  const key = String(color) + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.82, metalness: 0, ...opts }));
  return matCache.get(key);
}
// A fresh (unshared) material, for things that change colour per frame.
export const own = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8, metalness: 0, ...opts });
export function rb(w, h, d, color, x = 0, y = 0, z = 0, r) {
  const m = new THREE.Mesh(roundBox(w, h, d, r), typeof color === 'object' && color.isMaterial ? color : smat(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m;
}
export function mesh(geo, material) { const m = new THREE.Mesh(geo, material); m.castShadow = true; m.receiveShadow = true; return m; }
export function cyl(rTop, rBot, h, color, seg = 8) { return mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), typeof color === 'object' && color.isMaterial ? color : smat(color)); }
// A tube through a list of points.
export function tube(points, radius, color, radial = 6) {
  const c = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.1);
  return mesh(new THREE.TubeGeometry(c, Math.max(8, points.length * 2), radius, radial, false), typeof color === 'object' && color.isMaterial ? color : smat(color));
}
// A flat ribbon along points (in the x/y plane, width along z), coloured per point.
export function ribbon(points, width, colors, lift = 0) {
  const pos = [], col = [], idx = [];
  points.forEach((p, i) => {
    pos.push(p.x, p.y + lift, p.z - width / 2, p.x, p.y + lift, p.z + width / 2);
    const c = colors[i]; col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide })); m.receiveShadow = true; return m;
}
// A five-pointed star, extruded a little, for the starry world.
let starGeo;
export function starGeometry() {
  if (starGeo) return starGeo;
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
  starGeo = new THREE.ExtrudeGeometry(s, { depth: 0.25, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
  starGeo.translate(0, 0, -0.125); return starGeo;
}
export const seeded = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
