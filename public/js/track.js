// Builds the coaster from music data. Forward (x) = beats, height (y) = pitch.
import * as THREE from '../vendor/three.module.js';
import { BEAT_LEN, SEMITONE_H, BASE_PITCH, TRACK_BASE, BEATS_PER_BAR, PALETTE, pitchStyle } from './config.js';
import { totalBeats } from './song.js';

export const pitchY = midi => TRACK_BASE + (midi - BASE_PITCH) * SEMITONE_H;
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

// Height of the rail at a beat. The climb to a new note finishes exactly at the note's onset,
// so you reach the new height when you hear the new note. Rests hold the previous height.
export function heightAt(song, beat) {
  const mel = song.melody;
  if (!mel.length) return pitchY(BASE_PITCH);
  let idx = -1;
  for (let i = 0; i < mel.length; i++) if (mel[i].start <= beat + 1e-6) idx = i;
  const cur = idx >= 0 ? mel[idx] : null;
  const next = mel[idx + 1];
  const curY = cur ? pitchY(cur.midi) : pitchY(mel[0].midi);
  if (next) {
    const gapBefore = cur ? next.start - cur.start : next.start;
    const ramp = Math.min(0.4, gapBefore * 0.6);
    const t0 = next.start - ramp;
    if (beat > t0) return curY + (pitchY(next.midi) - curY) * smooth((beat - t0) / ramp);
  }
  return curY;
}

export function pointAt(song, beat) { return new THREE.Vector3(beat * BEAT_LEN, heightAt(song, beat), 0); }
export function tangentAt(song, beat) {
  const a = pointAt(song, beat - 0.05), b = pointAt(song, beat + 0.05);
  return b.sub(a).normalize();
}

const box = new THREE.BoxGeometry(1, 1, 1);
const STEP = 0.125; // beats per plank

function instanced(material, count) {
  const m = new THREE.InstancedMesh(box, material, Math.max(1, count));
  m.castShadow = true; m.receiveShadow = true; m.count = count; return m;
}

// Symbol textures so the note colour always comes with a shape cue.
const symbolCache = new Map();
function symbolTexture(midi) {
  const st = pitchStyle(midi);
  if (symbolCache.has(st.symbol)) return symbolCache.get(st.symbol);
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = st.color; g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.92)'; g.font = 'bold 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(st.symbol, 32, 35);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  symbolCache.set(st.symbol, t); return t;
}

export function buildTrack(song) {
  const group = new THREE.Group(); group.name = 'track';
  const len = totalBeats(song);
  const steps = Math.round(len / STEP);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  const planks = instanced(new THREE.MeshLambertMaterial({ color: PALETTE.plank }), steps);
  const rails = instanced(new THREE.MeshLambertMaterial({ color: PALETTE.rail }), steps * 2);
  const strip = instanced(new THREE.MeshLambertMaterial({ color: 0xffffff }), steps);
  const color = new THREE.Color();

  for (let i = 0; i < steps; i++) {
    const b0 = i * STEP, b1 = b0 + STEP;
    const a = pointAt(song, b0), c = pointAt(song, b1);
    const mid = a.clone().add(c).multiplyScalar(0.5);
    const dir = c.clone().sub(a); const segLen = dir.length(); dir.normalize();
    q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    // plank (track bed)
    m4.compose(mid.clone().add(new THREE.Vector3(0, -0.12, 0)), q, s.set(segLen + 0.02, 0.22, 1.7)); planks.setMatrixAt(i, m4);
    // two rails
    for (let r = 0; r < 2; r++) {
      p.copy(mid).add(new THREE.Vector3(0, 0.05, r ? 0.62 : -0.62));
      m4.compose(p, q, s.set(segLen + 0.02, 0.16, 0.16)); rails.setMatrixAt(i * 2 + r, m4);
    }
    // centre strip: the note's colour while the note sounds, pale during rests
    const note = song.melody.find(n => b0 + STEP / 2 >= n.start && b0 + STEP / 2 < n.start + n.dur);
    m4.compose(mid.clone().add(new THREE.Vector3(0, 0.0, 0)), q, s.set(segLen + 0.01, 0.06, 0.7)); strip.setMatrixAt(i, m4);
    color.set(note ? pitchStyle(note.midi).color : PALETTE.restStrip); strip.setColorAt(i, color);
  }
  strip.instanceColor.needsUpdate = true;
  group.add(planks, rails, strip);

  // Sleepers on every beat (the meter), heavier on the first beat of each bar.
  const sleepers = instanced(new THREE.MeshLambertMaterial({ color: PALETTE.sleeper }), len + 1);
  for (let b = 0; b <= len; b++) {
    const a = pointAt(song, b); q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tangentAt(song, b));
    const bar = b % BEATS_PER_BAR === 0;
    m4.compose(a.add(new THREE.Vector3(0, -0.2, 0)), q, s.set(bar ? 0.36 : 0.22, bar ? 0.3 : 0.2, bar ? 2.3 : 2.0)); sleepers.setMatrixAt(b, m4);
  }
  group.add(sleepers);

  // Pillars at every bar line, reaching down to the ground.
  const pillars = instanced(new THREE.MeshLambertMaterial({ color: PALETTE.pillar }), song.bars + 1);
  for (let bar = 0; bar <= song.bars; bar++) {
    const b = bar * BEATS_PER_BAR, y = heightAt(song, Math.min(b, len - 0.01)) - 0.3;
    m4.compose(new THREE.Vector3(b * BEAT_LEN, y / 2, 0), q.identity(), s.set(0.5, y, 0.5)); pillars.setMatrixAt(bar, m4);
  }
  group.add(pillars);

  // A note gate at each note onset: colour + symbol, its spacing shows the note lengths.
  for (const n of song.melody) {
    const at = pointAt(song, n.start);
    const mat = new THREE.MeshLambertMaterial({ map: symbolTexture(n.midi) });
    const tile = new THREE.Mesh(box, mat);
    tile.position.set(at.x, at.y + 0.75, -1.15); tile.scale.set(0.7, 0.7, 0.12); tile.castShadow = true;
    const post = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: pitchStyle(n.midi).color }));
    post.position.set(at.x, at.y + 0.2, -1.15); post.scale.set(0.14, 0.7, 0.14);
    group.add(tile, post);
  }
  group.userData.length = len;
  return group;
}

export function disposeGroup(g) {
  g.traverse(o => {
    if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); }
    if (o.isInstancedMesh) o.dispose();
  });
}
