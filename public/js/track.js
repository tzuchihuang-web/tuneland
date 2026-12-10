// Builds the coaster from music data. Forward (x) = beats, height (y) = pitch.
import * as THREE from '../vendor/three.module.js';
import { BEAT_LEN, SEMITONE_H, BASE_PITCH, TRACK_BASE, BEATS_PER_BAR, PALETTE, pitchStyle, CHORDS, VOICES } from './config.js';
import { totalBeats, silentSpans, voiceNotes, beatHits } from './song.js';

export const pitchY = midi => TRACK_BASE + (midi - BASE_PITCH) * SEMITONE_H;
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

// Height of the rail at a beat. The climb to a new note finishes exactly at the note's onset,
// so you reach the new height when you hear the new note. Rests hold the previous height.
export function heightAt(song, beat) {
  // While switching between Before and After the track morphs: heights blend from the old melody to the new one.
  if (song.morph) { const a = heightOf(song.morph.from, beat, pitchY), b = heightOf(song.melody, beat, pitchY); return a + (b - a) * song.morph.t; }
  return heightOf(song.melody, beat, pitchY);
}
// Same rule for any line of notes (melody or a voice), with its own pitch-to-height mapping.
export function heightOf(mel, beat, yOf) {
  if (!mel.length) return yOf(BASE_PITCH);
  let idx = -1;
  for (let i = 0; i < mel.length; i++) if (mel[i].start <= beat + 1e-6) idx = i;
  const cur = idx >= 0 ? mel[idx] : null;
  const next = mel[idx + 1];
  const curY = cur ? yOf(cur.midi) : yOf(mel[0].midi);
  if (next) {
    const gapBefore = cur ? next.start - cur.start : next.start;
    const ramp = Math.min(0.4, gapBefore * 0.6);
    const t0 = next.start - ramp;
    if (beat > t0) return curY + (yOf(next.midi) - curY) * smooth((beat - t0) / ramp);
  }
  return curY;
}
// Voices sit on their own tracks: the bass low over the ground on your left (same up = higher rule, on a compact scale),
// the harmony right beside the melody on your right, and the accompaniment far left above the bass, both on the melody's own scale.
export const VOICE_TRACK = {
  bass: { z: -4.4, y: m => 0.5 + (m - 28) * 0.12 },
  harmony: { z: 3.6, y: pitchY },
  chords: { z: -8.2, y: pitchY },
};

export function pointAt(song, beat) { return new THREE.Vector3(beat * BEAT_LEN, heightAt(song, beat), 0); }
export function tangentAt(song, beat) {
  const a = pointAt(song, beat - 0.05), b = pointAt(song, beat + 0.05);
  return b.sub(a).normalize();
}

import { roundBox, smat, own, rb, mesh, cyl, tube, ribbon } from './soft.js';
const STEP = 0.125; // beats per sample along the rail

// Symbol textures so the note colour always comes with a shape cue: a round sign with the symbol.
const symbolCache = new Map();
function symbolTexture(midi) {
  const st = pitchStyle(midi);
  if (symbolCache.has(st.symbol)) return symbolCache.get(st.symbol);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = st.color; g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,255,255,0.95)'; g.font = 'bold 74px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(st.symbol, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  symbolCache.set(st.symbol, t); return t;
}

const LAMP = {
  clap: { y: 0.85, size: 0.62, off: 0xd9cfa6, on: 0xffc21a },
  kick: { y: 0.7, size: 0.72, off: 0xc98f88, on: 0xff3b30 },
  snare: { y: 1.4, size: 0.52, off: 0xd8c98a, on: 0xffd23a },
  hat: { y: 2.0, size: 0.36, off: 0xa9bdd8, on: 0x5fd0ff, soft: true },
};
// Timbre: each instrument's track is built from different stuff.
const TRACK_LOOK = {
  piano: { tie: [0xc8925a, 0xb57f4b], rail: 0x3d3a6b, spine: 0xff7a59, thick: 0.18, width: 1.8 },
  xylophone: { tie: [0xa0522d, 0xc0773f], rail: 0x3d3a6b, spine: 0x3d3a6b, thick: 0.2, width: 2.1, keys: true },
  harp: { tie: [0xe8c15a], rail: 0xc99a2e, spine: 0xc99a2e, thick: 0.08, width: 1.9, strings: true },
  flute: { tie: [0xdfe9f7, 0xcfdcf0], rail: 0x8a93a8, spine: 0xb7c3d9, thick: 0.1, width: 1.7, hoops: true },
};

// Points along any line of notes, one per STEP.
function samples(len, at) { const out = []; for (let i = 0, n = Math.round(len / STEP); i <= n; i++) out.push(at(Math.min(len - 0.001, i * STEP))); return out; }
const DUMMY = new THREE.Object3D();
function place(inst, i, pos, tan, sx = 1, sy = 1, sz = 1) {
  DUMMY.position.copy(pos); DUMMY.rotation.set(0, 0, Math.atan2(tan.y, tan.x)); DUMMY.scale.set(sx, sy, sz); DUMMY.updateMatrix(); inst.setMatrixAt(i, DUMMY.matrix);
}
function instancedOf(geo, material, count) { const m = new THREE.InstancedMesh(geo, material, Math.max(1, count)); m.castShadow = true; m.receiveShadow = true; m.count = count; return m; }

// Voices station (its one feature): each voice gets its own track, with a partner riding it.
export function buildVoiceTrack(song, voice) {
  const notes = voiceNotes(song, voice); if (!notes.length) return null;
  const vt = VOICE_TRACK[voice], len = totalBeats(song);
  const g = new THREE.Group(); g.name = 'voice-' + voice;
  const at = b => new THREE.Vector3(b * BEAT_LEN, heightOf(notes, b, vt.y), vt.z);
  const base = new THREE.Color(VOICES[voice].color), pale = base.clone().lerp(new THREE.Color(0xffffff), 0.6);
  const pts = samples(len, at);
  const cols = pts.map((p, i) => { const b = i * STEP; return notes.some(n => b >= n.start && b < n.start + n.dur) ? base : pale; });
  g.add(ribbon(pts.map(p => p.clone().add(new THREE.Vector3(0, -0.08, 0))), 0.8, cols));
  for (const dz of [-0.36, 0.36]) g.add(tube(pts.map(p => p.clone().add(new THREE.Vector3(0, -0.02, dz))), 0.07, 0x3d3a6b, 5));
  g.add(tube(pts.map(p => p.clone().add(new THREE.Vector3(0, -0.28, 0))), 0.12, VOICES[voice].color, 5));
  // Posts down to the ground every bar.
  for (let bar = 0; bar <= song.bars; bar++) {
    const p = at(Math.min(len - 0.01, bar * BEATS_PER_BAR)), h = Math.max(0.2, p.y - 0.3);
    const post = cyl(0.12, 0.15, h, PALETTE.pillar, 7); post.position.set(p.x, h / 2, vt.z); g.add(post);
    const foot = cyl(0.32, 0.4, 0.2, 0xc9c3e6, 7); foot.position.set(p.x, 0.1, vt.z); g.add(foot);
  }
  g.userData = { notes, at };
  return g;
}

export function buildTrack(song, opts = {}) {
  const group = new THREE.Group(); group.name = 'track';
  const len = totalBeats(song);
  const look = TRACK_LOOK[song.instrument] || TRACK_LOOK.piano;
  const at = b => pointAt(song, b);
  const pts = samples(len, at);
  const off = (dy, dz) => pts.map(p => p.clone().add(new THREE.Vector3(0, dy, dz)));

  // Two round rails and a spine underneath.
  for (const dz of [-0.62, 0.62]) group.add(tube(off(0.05, dz), 0.1, look.rail, 6));
  group.add(tube(off(-0.34, 0), 0.18, look.spine, 6));
  // Centre strip: the note's colour while the note sounds, pale during rests.
  const rest = new THREE.Color(PALETTE.restStrip);
  const cols = pts.map((p, i) => { const b = i * STEP + STEP / 2, n = song.melody.find(n => b >= n.start && b < n.start + n.dur); return n ? new THREE.Color(pitchStyle(n.midi).color) : rest; });
  group.add(ribbon(pts, 0.7, cols, 0.0));
  // Ties: wooden planks (piano), bar keys with gaps (xylophone), thin gold (harp), pale (flute).
  const segs = Math.round(len / STEP), tieLen = STEP * BEAT_LEN * (look.keys ? 0.9 : 0.62);
  const tieMats = look.tie.map(c => smat(c));
  const ties = tieMats.map(m => instancedOf(roundBox(tieLen, look.thick, look.width, Math.min(0.06, look.thick * 0.4)), m, segs));
  const counts = ties.map(() => 0);
  for (let i = 0; i < segs; i++) {
    const b = i * STEP; if (look.keys && i % 4 === 3) continue;
    const a = at(b), c = at(b + STEP), mid = a.clone().add(c).multiplyScalar(0.5), tan = c.clone().sub(a).normalize();
    const k = Math.floor(b / (look.keys ? 0.5 : 1)) % tieMats.length;
    place(ties[k], counts[k]++, mid.add(new THREE.Vector3(0, -0.14, 0)), tan);
  }
  ties.forEach((t, k) => { t.count = counts[k]; group.add(t); });
  // Flute: the car rides through a row of thin silver hoops, one every beat, like air moving through a pipe.
  if (look.hoops) {
    const hoopGeo = new THREE.TorusGeometry(1.45, 0.06, 6, 24, Math.PI), hoopMat = smat(0xc9d3e6);
    for (let k = 0; k <= len; k++) {
      const a = at(Math.min(len - 0.001, k)), h = mesh(hoopGeo, hoopMat);
      h.rotation.y = Math.PI / 2; h.position.copy(a).add(new THREE.Vector3(0, 1.35, 0)); h.scale.set(0.8, 1.0, 1); group.add(h);
      for (const z of [-1.16, 1.16]) { const post = cyl(0.05, 0.05, 1.4, 0xc9d3e6, 5); post.position.copy(a).add(new THREE.Vector3(0, 0.65, z)); group.add(post); }
    }
  }
  // Harp: the track hangs between two golden cables, with a row of strings on each side, one every half beat.
  // The car rides between the two rows, so nothing crosses its path.
  if (look.strings) {
    for (const z of [-1.05, 1.05]) group.add(tube(off(3.0, z), 0.07, look.rail, 5));
    const strGeo = new THREE.CylinderGeometry(0.03, 0.03, 3.0, 5), strMat = smat(0xf2d27a);
    for (let k = 0; k <= len * 2; k++) {
      const a = at(Math.min(len - 0.001, k / 2));
      for (const z of [-1.05, 1.05]) { const s = mesh(strGeo, strMat); s.position.copy(a).add(new THREE.Vector3(0, 1.5, z)); group.add(s); }
    }
  }

  // Sleepers on every beat (the meter), heavier on the first beat of each bar.
  // Chords station: in a bar with a chord, the first sleeper carries three colour blocks, one per chord note.
  const color = new THREE.Color(); const lamps = [];
  for (let b = 0; b <= len; b++) {
    const a = at(Math.min(len - 0.001, b)), tan = tangentAt(song, Math.min(len - 0.001, b)), bar = b % BEATS_PER_BAR === 0;
    const sl = rb(bar ? 0.36 : 0.22, bar ? 0.3 : 0.2, bar ? 2.3 : 2.0, PALETTE.sleeper, a.x, a.y - 0.2, 0); sl.rotation.z = Math.atan2(tan.y, tan.x); group.add(sl);
    const chord = CHORDS[(song.chords || [])[Math.floor(b / BEATS_PER_BAR)]];
    if (chord && b < len && bar) chord.notes.forEach((midi, k) => {
      const st = rb(0.44, 0.3, 0.44, pitchStyle(midi).color, a.x, a.y - 0.1, 1.3 + k * 0.5); st.rotation.z = sl.rotation.z; group.add(st);
    });
  }
  // Beat station (its one feature): every clap or drum hit puts a lamp beside the track that lights as you hear it.
  // Drums stack on one post: kick (red, low), snare (yellow), hi-hat (blue, small, top; it only glows softly,
  // because it can play twice a beat and lamps must not flash more than three times a second).
  // In the starry world the same hits become a constellation instead (built by the world).
  const byBeat = new Map();
  if (opts.env !== 'stars') for (const h of beatHits(song)) { if (!byBeat.has(h.beat)) byBeat.set(h.beat, []); byBeat.get(h.beat).push(h); }
  const bulbGeo = new THREE.IcosahedronGeometry(0.5, 1);
  for (const [beat, hs] of byBeat) {
    const a = at(Math.min(len - 0.001, beat)), lamp = new THREE.Group(); lamp.position.set(a.x, 0, -2.6);
    const top = Math.max(...hs.map(h => LAMP[h.kind].y)), ph = a.y + top - 0.2;
    const post = cyl(0.07, 0.09, ph, 0x3d3a6b, 6); post.position.y = ph / 2; lamp.add(post);
    const foot = cyl(0.22, 0.28, 0.14, 0x3d3a6b, 6); foot.position.y = 0.07; lamp.add(foot);
    for (const h of hs) {
      const L = LAMP[h.kind], bulbMat = own(L.off, { emissive: 0x000000, roughness: 0.4 });
      const bulb = mesh(bulbGeo, bulbMat); bulb.scale.setScalar(L.size); bulb.position.y = a.y + L.y; lamp.add(bulb);
      lamps.push({ beat, mat: bulbMat, on: L.on, soft: !!L.soft });
    }
    group.add(lamp);
  }
  group.userData.lamps = lamps;

  // Loud & Soft: a rest longer than one beat runs through a tunnel exactly as long as the rest.
  // A rounded arch, tall and wide enough that the ride camera (behind and above the car) stays inside it.
  const tunnelMat = smat(0x7f74c4, { side: THREE.DoubleSide }), rimMat = smat(0x3d3a6b), mossMat = smat(0x7cc96b);
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffc21a, emissiveIntensity: 1.2, roughness: 0.5 });
  const tunnels = [];
  (opts.tunnels === false ? [] : silentSpans(song)).forEach(({ start, end }) => {
    const x0 = start * BEAT_LEN, w = (end - start) * BEAT_LEN, beats = Math.round((end - start) * 2) / 2;
    let y = 0; for (let k = start - 3; k <= end; k += 0.5) y = Math.max(y, heightAt(song, Math.min(len - 0.01, Math.max(0, k))));
    const half = 2.6, spring = y + 3.2, top = spring + half + 0.3; tunnels.push({ x0, x1: x0 + w, top, half, floor: y });
    const t = new THREE.Group(); t.position.set(x0 + w / 2, 0, 0);
    for (const z of [-half, half]) {
      // Walls start just below the rails, so the tunnel reads as a light shell on legs, not a solid block.
      const base = Math.max(0.3, y - 1.2), wh = spring - base;
      const wall = rb(w, wh, 0.45, tunnelMat, 0, base + wh / 2, z + Math.sign(z) * 0.22, 0.15); t.add(wall);
      for (const dx of [-w / 2 + 0.4, w / 2 - 0.4]) { const leg = cyl(0.2, 0.26, base, rimMat, 6); leg.position.set(dx, base / 2, z + Math.sign(z) * 0.22); t.add(leg); }
      for (let k = 0; k < Math.floor(beats); k++) {
        const lampM = mesh(new THREE.SphereGeometry(0.26, 8, 6), glowMat);
        lampM.position.set(-w / 2 + (k + 0.5) * BEAT_LEN, y + 1.4, z - Math.sign(z) * 0.05); t.add(lampM);
      }
    }
    // The vault: half a cylinder lying along the track.
    const vault = mesh(new THREE.CylinderGeometry(half + 0.5, half + 0.5, w, 14, 1, true, 0, Math.PI), tunnelMat);
    vault.geometry.rotateZ(Math.PI / 2); vault.position.y = spring; t.add(vault);
    const moss = mesh(new THREE.CylinderGeometry(half + 0.62, half + 0.62, w * 0.86, 14, 1, true, Math.PI * 0.3, Math.PI * 0.4), mossMat);
    moss.geometry.rotateZ(Math.PI / 2); moss.position.y = spring; t.add(moss);
    // A dark rounded rim around both openings so the portal reads clearly.
    for (const dx of [-w / 2, w / 2]) {
      const arch = mesh(new THREE.TorusGeometry(half + 0.55, 0.22, 6, 16, Math.PI), rimMat); arch.rotation.y = Math.PI / 2; arch.position.set(dx, spring, 0); t.add(arch);
      for (const z of [-half - 0.55, half + 0.55]) { const jh = spring - Math.max(0.3, y - 1.2), jamb = cyl(0.22, 0.22, jh, rimMat, 6); jamb.position.set(dx, spring - jh / 2, z); t.add(jamb); }
    }
    group.add(t);
  });
  group.userData.tunnels = tunnels;

  // Supports at every bar line, reaching down to the ground, with a soft footing.
  for (let bar = 0; bar <= song.bars; bar++) {
    const b = bar * BEATS_PER_BAR, y = heightAt(song, Math.min(b, len - 0.01)) - 0.45;
    const col = cyl(0.2, 0.24, y, PALETTE.pillar, 8); col.position.set(b * BEAT_LEN, y / 2, 0); group.add(col);
    const foot = cyl(0.55, 0.7, 0.3, 0xc9c3e6, 8); foot.position.set(b * BEAT_LEN, 0.15, 0); group.add(foot);
    const fork = rb(0.3, 0.26, 1.5, PALETTE.pillar, b * BEAT_LEN, y + 0.05, 0); group.add(fork);
  }

  // A note sign at each note onset: colour + symbol, its spacing shows the note lengths.
  const signGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.12, 20); signGeo.rotateX(Math.PI / 2);
  for (const n of song.melody) {
    const a = at(n.start), colr = pitchStyle(n.midi).color;
    const tile = new THREE.Mesh(signGeo, [smat(colr), new THREE.MeshStandardMaterial({ map: symbolTexture(n.midi), roughness: 0.7 }), new THREE.MeshStandardMaterial({ map: symbolTexture(n.midi), roughness: 0.7 })]);
    tile.position.set(a.x, a.y + 0.8, -1.15); tile.castShadow = true;
    const post = cyl(0.06, 0.06, 0.7, colr, 6); post.position.set(a.x, a.y + 0.2, -1.15);
    group.add(tile, post);
  }
  // Chords: under each bar with a chord, a carpet of tiny things lies almost flat on the ground, warm gold for
  // bright chords and cool blue for gentle ones: little flowers in the meadow, little ripples on the water,
  // little specks of light under the stars. The world makes the playing bar's carpet glow.
  const chordMarks = [], env = opts.env || 'meadow', { g: geo, center: centerGeo } = chordGeometry(env);
  const centerMat = centerGeo ? smat(0xfffbef) : null;
  for (let bar = 0; bar < song.bars; bar++) {
    const ch = CHORDS[(song.chords || [])[bar]]; if (!ch) continue;
    const bright = ch.mood === 'bright', x0 = bar * BEATS_PER_BAR * BEAT_LEN, w = BEATS_PER_BAR * BEAT_LEN;
    const col = bright ? (env === 'stars' ? 0xffd36b : 0xffb52e) : (env === 'stars' ? 0x9fb4ff : env === 'water' ? 0x2f3fc4 : 0x6688ff);
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: env === 'stars' ? 0.55 : 0.25, roughness: 0.8, side: THREE.DoubleSide });
    const N = env === 'water' ? 40 : 130, inst = new THREE.InstancedMesh(geo, mat, N); inst.receiveShadow = true;
    const dots = centerGeo ? new THREE.InstancedMesh(centerGeo, centerMat, N) : null;
    let seed = (bar + 1) * 9301 + (bright ? 49297 : 233280); const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      // Spread over the bar's width, on both sides of the track and under it, thinning out toward the edges.
      const z = (rnd() - 0.5) * 2 * (2 + 5 * Math.sqrt(rnd()));
      pos.set(x0 + 0.3 + rnd() * (w - 0.6), env === 'water' ? 0.02 : 0.02 + rnd() * 0.02, z);
      e.set(0, rnd() * Math.PI * 2, 0); q.setFromEuler(e);
      const k = env === 'water' ? 0.7 + rnd() * 0.6 : 0.6 + rnd() * 0.45; sc.set(k, k, k);
      inst.setMatrixAt(i, m4.compose(pos, q, sc)); if (dots) dots.setMatrixAt(i, m4);
    }
    group.add(inst); if (dots) group.add(dots); chordMarks.push({ bar, mat, bright, base: mat.emissiveIntensity });
  }
  group.userData.chordMarks = chordMarks;
  group.userData.length = len;
  return group;
}
// Small 3D shapes for the chord carpets (built once per environment).
const chordGeo = {};
function mergeGeos(geos) {
  const pos = [], nor = [], idx = []; let off = 0;
  for (const g of geos) { const p = g.attributes.position.array, n = g.attributes.normal.array; pos.push(...p); nor.push(...n); for (const i of g.index.array) idx.push(i + off); off += p.length / 3; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); out.setIndex(idx); return out;
}
function chordGeometry(env) {
  if (chordGeo[env]) return chordGeo[env];
  let g, center = null;
  if (env === 'water') {
    // A ripple: a few thin concentric rings raised just off the water, the inner ones a little higher.
    const rings = [[0.07, 0.016, 0.03], [0.15, 0.014, 0.022], [0.24, 0.012, 0.015]].map(([r, t, y]) => { const tg = new THREE.TorusGeometry(r, t, 4, 28); tg.rotateX(-Math.PI / 2); tg.translate(0, y, 0); return tg; });
    g = mergeGeos(rings);
  } else if (env === 'stars') {
    g = new THREE.SphereGeometry(0.05, 10, 8); g.translate(0, 0.06, 0);
  } else {
    // A tiny five-petal flower with a little thickness, petals tipped slightly up, and a white centre.
    const sh = new THREE.Shape();
    for (let i = 0; i <= 60; i++) { const th = i / 60 * Math.PI * 2, r = 0.17 * (0.45 + 0.55 * Math.abs(Math.cos(2.5 * th))); const x = Math.cos(th) * r, y = Math.sin(th) * r; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
    g = new THREE.ExtrudeGeometry(sh, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1, curveSegments: 6 });
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, p.getY(i) + (x * x + z * z) * 1.6); } // cupped
    g.computeVertexNormals(); g.translate(0, 0.03, 0);
    center = new THREE.SphereGeometry(0.055, 8, 6); center.scale(1, 0.7, 1); center.translate(0, 0.07, 0);
  }
  return (chordGeo[env] = { g, center });
}

export function disposeGroup(g) {
  g.traverse(o => {
    if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); }
    if (o.isInstancedMesh) o.dispose();
  });
}
