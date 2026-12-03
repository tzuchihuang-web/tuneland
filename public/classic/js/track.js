// Builds the coaster from music data. Forward (x) = beats, height (y) = pitch.
import * as THREE from '../vendor/three.module.js';
import { BEAT_LEN, SEMITONE_H, BASE_PITCH, TRACK_BASE, BEATS_PER_BAR, PALETTE, pitchStyle, CHORDS, VOICES } from './config.js';
import { totalBeats, silentSpans, voiceNotes, beatHits } from './song.js';

export const pitchY = midi => TRACK_BASE + (midi - BASE_PITCH) * SEMITONE_H;
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

// Height of the rail at a beat. The climb to a new note finishes exactly at the note's onset,
// so you reach the new height when you hear the new note. Rests hold the previous height.
export function heightAt(song, beat) { return heightOf(song.melody, beat, pitchY); }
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

const LAMP = {
  clap: { y: 0.85, size: 0.62, off: 0xbdb48f, on: 0xffc21a },
  kick: { y: 0.7, size: 0.72, off: 0xb0706a, on: 0xff3b30 },
  snare: { y: 1.4, size: 0.52, off: 0xbfae6a, on: 0xffd23a },
  hat: { y: 2.0, size: 0.36, off: 0x8fa6c4, on: 0x5fd0ff, soft: true },
};
const TRACK_LOOK = {
  piano: { plank: [0xc8925a, 0xb57f4b], rail: 0x1b1540, thick: 0.36, width: 1.8 },
  xylophone: { plank: [0xa0522d, 0xb8693c], rail: 0x1b1540, thick: 0.22, width: 2.2, keys: true },
  harp: { plank: [0xe8c15a], rail: 0xc99a2e, thick: 0.1, width: 1.9, strings: true },
  flute: { plank: [0xdfe9f7, 0xcfdcf0], rail: 0x8a93a8, thick: 0.14, width: 1.7, hoops: true },
};

// Voices station (its one feature): each voice gets its own track, with a partner riding it.
export function buildVoiceTrack(song, voice) {
  const notes = voiceNotes(song, voice); if (!notes.length) return null;
  const vt = VOICE_TRACK[voice], len = totalBeats(song), steps = Math.round(len / STEP);
  const g = new THREE.Group(); g.name = 'voice-' + voice;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), color = new THREE.Color();
  const bed = instanced(new THREE.MeshLambertMaterial({ color: 0xffffff }), steps);
  const rail = instanced(new THREE.MeshLambertMaterial({ color: 0x1b1540 }), steps);
  const at = b => new THREE.Vector3(b * BEAT_LEN, heightOf(notes, b, vt.y), vt.z);
  const base = new THREE.Color(VOICES[voice].color);
  for (let i = 0; i < steps; i++) {
    const b0 = i * STEP, a = at(b0), c = at(b0 + STEP), mid = a.clone().add(c).multiplyScalar(0.5);
    const dir = c.clone().sub(a); const L = dir.length(); q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    const sounding = notes.some(n => b0 + STEP / 2 >= n.start && b0 + STEP / 2 < n.start + n.dur);
    m4.compose(mid.clone().add(new THREE.Vector3(0, -0.1, 0)), q, s.set(L + 0.02, 0.18, 0.8)); bed.setMatrixAt(i, m4);
    bed.setColorAt(i, sounding ? base : color.copy(base).lerp(new THREE.Color(0xffffff), 0.6));
    m4.compose(mid.clone().add(new THREE.Vector3(0, 0.02, 0)), q, s.set(L + 0.02, 0.1, 0.12)); rail.setMatrixAt(i, m4);
  }
  bed.instanceColor.needsUpdate = true;
  // Posts down to the ground every bar.
  for (let bar = 0; bar <= song.bars; bar++) {
    const p = at(Math.min(len - 0.01, bar * BEATS_PER_BAR));
    const post = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: PALETTE.pillar })); post.scale.set(0.3, p.y, 0.3); post.position.set(p.x, p.y / 2 - 0.2, vt.z); g.add(post);
  }
  g.add(bed, rail);
  g.userData = { notes, at };
  return g;
}

export function buildTrack(song, opts = {}) {
  const group = new THREE.Group(); group.name = 'track';
  const len = totalBeats(song);
  const steps = Math.round(len / STEP);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  // Timbre station (its one feature): the instrument decides what the melody track is made of.
  const look = TRACK_LOOK[song.instrument] || TRACK_LOOK.piano;
  const planks = instanced(new THREE.MeshLambertMaterial({ color: 0xffffff }), steps);
  const rails = instanced(new THREE.MeshLambertMaterial({ color: look.rail }), steps * 2);
  // Flute: the car rides through a row of thin silver hoops, one every beat, like air moving through a pipe.
  const hoops = look.hoops ? instanced(new THREE.MeshLambertMaterial({ color: 0xc9d3e6 }), (Math.ceil(len * 2) + 1) * 3) : null;
  const cable = look.strings ? instanced(new THREE.MeshLambertMaterial({ color: look.rail }), steps * 2) : null;
  const strings = look.strings ? instanced(new THREE.MeshLambertMaterial({ color: 0xf2d27a }), (Math.ceil(len * 2) + 1) * 2) : null;
  const strip = instanced(new THREE.MeshLambertMaterial({ color: 0xffffff }), steps);
  const color = new THREE.Color();

  for (let i = 0; i < steps; i++) {
    const b0 = i * STEP, b1 = b0 + STEP;
    const a = pointAt(song, b0), c = pointAt(song, b1);
    const mid = a.clone().add(c).multiplyScalar(0.5);
    const dir = c.clone().sub(a); const segLen = dir.length(); dir.normalize();
    q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    // plank (track bed)
    const gap = look.keys && i % 4 === 3; // xylophone: a gap after every key (half a beat)
    m4.compose(mid.clone().add(new THREE.Vector3(0, -0.12 - (look.thick - 0.22) / 2, 0)), q, s.set(gap ? 0.0001 : segLen + 0.02, look.thick, look.width)); planks.setMatrixAt(i, m4);
    planks.setColorAt(i, color.set(look.plank[Math.floor(b0 / (look.keys ? 0.5 : 1)) % look.plank.length]));
    if (cable) for (const r of [0, 1]) { m4.compose(mid.clone().add(new THREE.Vector3(0, 3.0, r ? 1.05 : -1.05)), q, s.set(segLen + 0.02, 0.12, 0.12)); cable.setMatrixAt(i * 2 + r, m4); }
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
  strip.instanceColor.needsUpdate = true; planks.instanceColor.needsUpdate = true;
  group.add(planks, rails, strip);
  if (hoops) {
    for (let k = 0; k <= len; k++) {
      const a = pointAt(song, Math.min(len - 0.001, k)); q.identity();
      m4.compose(a.clone().add(new THREE.Vector3(0, 2.8, 0)), q, s.set(0.1, 0.1, 2.3)); hoops.setMatrixAt(k * 3, m4);
      for (const r of [1, 2]) { m4.compose(a.clone().add(new THREE.Vector3(0, 1.35, r === 1 ? 1.1 : -1.1)), q, s.set(0.1, 2.9, 0.1)); hoops.setMatrixAt(k * 3 + r, m4); }
    }
    group.add(hoops);
  }
  if (cable) {
    // Harp: the track hangs between two golden frames, with a row of strings on each side, one every half beat.
    // The car rides between the two rows, so nothing crosses its path.
    for (let k = 0; k <= len * 2; k++) {
      const a = pointAt(song, Math.min(len - 0.001, k / 2));
      [-1.05, 1.05].forEach((z, r) => { m4.compose(a.clone().add(new THREE.Vector3(0, 1.5, z)), q.identity(), s.set(0.06, 3.0, 0.06)); strings.setMatrixAt(k * 2 + r, m4); });
    }
    group.add(cable, strings);
  }

  // Sleepers on every beat (the meter), heavier on the first beat of each bar.
  // Beat station (its one feature): a clap puts a lamp beside the track that lights on the clap.
  // Chords station: in a bar with a chord, the first sleeper of the bar is striped with the colours of the chord's notes.
  const sleepers = instanced(new THREE.MeshLambertMaterial({ color: 0xffffff }), len + 1);
  const stripes = instanced(new THREE.MeshLambertMaterial({ color: 0xffffff }), (len + 1) * 3);
  let nStripe = 0; const lamps = [];
  for (let b = 0; b <= len; b++) {
    const a = pointAt(song, b); q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tangentAt(song, b));
    const bar = b % BEATS_PER_BAR === 0;
    m4.compose(a.clone().add(new THREE.Vector3(0, -0.2, 0)), q, s.set(bar ? 0.36 : 0.22, bar ? 0.3 : 0.2, bar ? 2.3 : 2.0)); sleepers.setMatrixAt(b, m4);
    sleepers.setColorAt(b, color.set(PALETTE.sleeper));
    const chord = CHORDS[(song.chords || [])[Math.floor(b / BEATS_PER_BAR)]];
    if (chord && b < len && bar) { // only on the first sleeper of the bar
      chord.notes.forEach((midi, k) => {
        // Three colour blocks on the sleeper's end, outside the rails, so they never hide the note colours on the track.
        m4.compose(a.clone().add(new THREE.Vector3(0, -0.1, 1.3 + k * 0.5)), q, s.set(0.44, 0.3, 0.48));
        stripes.setMatrixAt(nStripe, m4); stripes.setColorAt(nStripe++, color.set(pitchStyle(midi).color));
      });
    }
  }
  // Beat station (its one feature): every clap or drum hit puts a lamp beside the track that lights as you hear it.
  // Drums stack on one post: kick (red, low), snare (yellow), hi-hat (blue, small, top; it only glows softly,
  // because it can play twice a beat and lamps must not flash more than three times a second).
  // In the starry world the same hits become a constellation instead (built by the world).
  const byBeat = new Map();
  if (opts.env !== 'stars') for (const h of beatHits(song)) { if (!byBeat.has(h.beat)) byBeat.set(h.beat, []); byBeat.get(h.beat).push(h); }
  for (const [beat, hs] of byBeat) {
    const a = pointAt(song, Math.min(len - 0.001, beat)), lamp = new THREE.Group(); lamp.position.set(a.x, 0, -2.6);
    const top = Math.max(...hs.map(h => LAMP[h.kind].y));
    const post = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: PALETTE.rail })); post.scale.set(0.16, a.y + top - 0.2, 0.16); post.position.y = (a.y + top - 0.2) / 2;
    lamp.add(post);
    for (const h of hs) {
      const L = LAMP[h.kind], bulbMat = new THREE.MeshLambertMaterial({ color: L.off, emissive: 0x000000 });
      const bulb = new THREE.Mesh(box, bulbMat); bulb.scale.setScalar(L.size); bulb.position.y = a.y + L.y; lamp.add(bulb);
      lamps.push({ beat, mat: bulbMat, on: L.on, soft: !!L.soft });
    }
    group.add(lamp);
  }
  sleepers.instanceColor.needsUpdate = true;
  stripes.count = nStripe; if (nStripe) stripes.instanceColor.needsUpdate = true;
  group.add(sleepers, stripes);
  group.userData.lamps = lamps;

  // Loud & Soft: a rest longer than one beat runs through a tunnel exactly as long as the rest.
  // The tunnel is tall and wide enough that the ride camera (behind and above the car) stays inside it,
  // so the rider sees the lit tunnel around them instead of the outside of the roof.
  const tunnelMat = new THREE.MeshLambertMaterial({ color: 0x5a4f96 }), tunnelTop = new THREE.MeshLambertMaterial({ color: 0x6fd8c2 });
  const glowMat = new THREE.MeshLambertMaterial({ color: 0xffe9a8, emissive: 0xffc21a, emissiveIntensity: 1 });
  const rimMat = new THREE.MeshLambertMaterial({ color: 0x1b1540 }); const tunnels = [];
  (opts.tunnels === false ? [] : silentSpans(song)).forEach(({ start, end }) => {
    const x0 = start * BEAT_LEN, w = (end - start) * BEAT_LEN, beats = Math.round((end - start) * 2) / 2;
    let y = 0; for (let k = start - 3; k <= end; k += 0.5) y = Math.max(y, heightAt(song, Math.min(len - 0.01, Math.max(0, k))));
    const top = y + 6, half = 2.6; tunnels.push({ x0, x1: x0 + w, top, half, floor: y });
    const t = new THREE.Group(); t.position.set(x0 + w / 2, 0, 0);
    for (const z of [-half, half]) {
      const wall = new THREE.Mesh(box, tunnelMat); wall.scale.set(w, top, 0.6); wall.position.set(0, top / 2, z); wall.castShadow = true; t.add(wall);
      // Warm lamps along the inside of each wall, one per beat.
      for (let k = 0; k < Math.floor(beats); k++) {
        const lamp = new THREE.Mesh(box, glowMat); lamp.scale.set(0.5, 0.5, 0.12);
        lamp.position.set(-w / 2 + (k + 0.5) * BEAT_LEN, y + 1.4, z - Math.sign(z) * 0.36); t.add(lamp);
      }
    }
    const roof = new THREE.Mesh(box, tunnelMat); roof.scale.set(w, 0.6, half * 2 + 0.6); roof.position.y = top; roof.castShadow = true;
    const moss = new THREE.Mesh(box, tunnelTop); moss.scale.set(w * 0.8, 0.5, half * 2 - 0.6); moss.position.y = top + 0.5;
    t.add(roof, moss);
    // A dark rim around both openings so the portal reads clearly.
    for (const dx of [-w / 2, w / 2]) {
      const lintel = new THREE.Mesh(box, rimMat); lintel.scale.set(0.3, 0.5, half * 2 + 0.8); lintel.position.set(dx, top - 0.3, 0); t.add(lintel);
      for (const z of [-half, half]) { const jamb = new THREE.Mesh(box, rimMat); jamb.scale.set(0.3, top, 0.8); jamb.position.set(dx, top / 2, z); t.add(jamb); }
    }
    group.add(t);
  });

  group.userData.tunnels = tunnels;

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
