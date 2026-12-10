// Song data model: the only source of truth for the coaster.
import { SCALE_FULL, TEMPO, BEATS_PER_BAR, CHORDS, INSTRUMENTS, ENVIRONMENTS, VOICES } from './config.js';

export function emptySong() {
  return { v: 3, title: '', bars: 8, bpm: TEMPO.default, instrument: 'piano', env: 'meadow', melody: [], dyn: Array(8).fill(2), claps: [], chords: Array(8).fill(''), voices: { bass: '', chords: '', harmony: '' }, beatSound: 'clap', drumMode: 'auto', drums: defaultDrums(), remixOf: '' };
}

// Original demo melody "Meadow Steps". Notes are {start, dur, midi} in beats.
export function demoSong() {
  const n = (start, dur, midi) => ({ start, dur, midi });
  return {
    ...emptySong(), title: 'Meadow Steps',
    melody: [
      n(0, 1, 60), n(1, 1, 64), n(2, 1, 67), n(3, 1, 69),
      n(4, 2, 67), n(6, 0.5, 64), n(6.5, 0.5, 62), n(7, 1, 60),
      n(8, 1, 62), n(9, 0.5, 64), n(9.5, 0.5, 67), n(10, 1, 69), n(11, 1, 72),
      n(12, 4, 69),
      n(16, 0.5, 72), n(16.5, 0.5, 74), n(17, 1, 76), n(18, 1, 74), n(19, 1, 72),
      n(20, 1, 69), n(21, 1, 67), n(22, 2, 64),
      n(24, 0.5, 67), n(24.5, 0.5, 69), n(25, 1, 72), n(27, 1, 76),
      n(28, 4, 72),
    ],
  };
}

export const totalBeats = song => song.bars * BEATS_PER_BAR;
export const secondsPerBeat = song => 60 / song.bpm;
export const durationSeconds = song => totalBeats(song) * secondsPerBeat(song);

export function sortMelody(song) { song.melody.sort((a, b) => a.start - b.start); return song; }

export function noteAt(song, beat) {
  return song.melody.find(n => beat >= n.start && beat < n.start + n.dur) || null;
}
export function noteStartingAt(song, beat) { return song.melody.find(n => n.start === beat) || null; }
function nextStartAfter(song, beat) {
  const later = song.melody.filter(n => n.start > beat).map(n => n.start);
  return later.length ? Math.min(...later) : totalBeats(song);
}

// Station 1: place, change or remove a note at a beat column.
export function setPitchAt(song, beat, midi, length = 1) {
  const covering = noteAt(song, beat);
  if (covering && covering.start === beat) {
    if (covering.midi === midi) { song.melody = song.melody.filter(n => n !== covering); return 'removed'; }
    covering.midi = midi; return 'changed';
  }
  if (covering) {
    const end = covering.start + covering.dur;
    covering.dur = beat - covering.start;
    song.melody.push({ start: beat, dur: Math.min(length, end - beat), midi });
    sortMelody(song); return 'split';
  }
  const room = nextStartAfter(song, beat) - beat;
  song.melody.push({ start: beat, dur: Math.min(length, room), midi });
  sortMelody(song); return 'added';
}

// Notes station: set a note's length. Longer notes trim the notes they run into; shorter ones leave a rest.
export function setLength(song, note, beats) {
  const max = totalBeats(song) - note.start;
  note.dur = Math.max(0.5, Math.min(beats, max));
  const end = note.start + note.dur;
  for (const other of [...song.melody]) {
    if (other === note || other.start <= note.start || other.start >= end) continue;
    const otherEnd = other.start + other.dur;
    if (otherEnd <= end) song.melody = song.melody.filter(n => n !== other);
    else { other.dur = otherEnd - end; other.start = end; }
  }
  sortMelody(song);
}

export function removeNote(song, note) { song.melody = song.melody.filter(n => n !== note); }

// Loud & Soft, Beat and Chords keep one entry per bar (or per beat) in step with the song length.
export function fitLayers(song) {
  const fit = (arr, fill) => Array.from({ length: song.bars }, (_, i) => (arr && arr[i] !== undefined ? arr[i] : fill));
  song.dyn = fit(song.dyn, 2).map(v => [1, 2, 3].includes(+v) ? +v : 2);
  song.chords = fit(song.chords, '').map(c => (CHORDS[c] ? c : ''));
  song.claps = [...new Set((song.claps || []).map(Number).filter(b => Number.isInteger(b) && b >= 0 && b < totalBeats(song)))].sort((a, b) => a - b);
  return song;
}
// A bar is silent when no melody note sounds anywhere in it: the coaster goes through a tunnel there.
export function silentBars(song) {
  return Array.from({ length: song.bars }, (_, bar) => !song.melody.some(n => n.start < (bar + 1) * BEATS_PER_BAR && n.start + n.dur > bar * BEATS_PER_BAR));
}
// Rests longer than one beat, where the melody is silent: the car rides through a tunnel for exactly that long.
// A rest of one beat or less is just a breath and gets no tunnel.
export function silentSpans(song) {
  if (!song.melody.length) return [];
  const notes = [...song.melody].sort((a, b) => a.start - b.start), out = [];
  let t = 0;
  for (const n of notes) { if (n.start - t > 1) out.push({ start: t, end: n.start }); t = Math.max(t, n.start + n.dur); }
  if (totalBeats(song) - t > 1) out.push({ start: t, end: totalBeats(song) });
  return out;
}
export const barOf = beat => Math.floor(beat / BEATS_PER_BAR);

export function setBars(song, bars) {
  song.bars = bars;
  fitLayers(song);
  const max = totalBeats(song);
  song.melody = song.melody.filter(n => n.start < max).map(n => ({ ...n, dur: Math.min(n.dur, max - n.start) }));
}

// Drum kit, "make my own": a one-bar pattern of 8 steps (half beats) for each drum, played in every bar.
export const DRUM_STEPS = 8;
export const defaultDrums = () => ({ kick: [0, 4], snare: [2, 6], hat: [0, 1, 2, 3, 4, 5, 6, 7] });
const cleanSteps = a => [...new Set((Array.isArray(a) ? a : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < DRUM_STEPS))].sort((x, y) => x - y);

// Every beat-layer hit in the song, for the sound and the visuals alike.
// Clap: one clap per clap beat. Drum kit following the claps: a kick on beats 1 and 3, a snare on 2 and 4.
// Drum kit, my own: the player's one-bar pattern in every bar.
export function beatHits(song) {
  const claps = song.claps || [];
  if (song.beatSound !== 'drums') return claps.map(b => ({ beat: b, kind: 'clap', gain: b % BEATS_PER_BAR === 0 ? 0.75 : 0.5 }));
  if (song.drumMode !== 'custom') return claps.map(b => ({ beat: b, kind: b % 2 === 0 ? 'kick' : 'snare', gain: b % BEATS_PER_BAR === 0 ? 0.8 : 0.6 }));
  const out = [], d = song.drums || defaultDrums();
  for (let bar = 0; bar < song.bars; bar++) for (const kind of ['kick', 'snare', 'hat']) for (const st of d[kind] || []) {
    out.push({ beat: bar * BEATS_PER_BAR + st / 2, kind, gain: kind === 'hat' ? (st % 2 ? 0.45 : 0.6) : st === 0 ? 0.8 : 0.65 });
  }
  return out.sort((a, b) => a.beat - b.beat);
}

export function clampSong(raw) {
  const s = { ...emptySong(), ...(raw || {}) };
  s.bars = s.bars === 16 ? 16 : 8;
  s.bpm = Math.round(Math.min(TEMPO.max, Math.max(TEMPO.min, Number(s.bpm) || TEMPO.default)));
  s.instrument = INSTRUMENTS[s.instrument]?.melody ? s.instrument : 'piano';
  s.env = ENVIRONMENTS[s.env] ? s.env : 'meadow';
  const v = s.voices || {};
  s.voices = migrateVoices(v);
  s.beatSound = s.beatSound === 'drums' ? 'drums' : 'clap';
  s.drumMode = s.drumMode === 'custom' ? 'custom' : 'auto';
  const dr = s.drums || defaultDrums(); s.drums = { kick: cleanSteps(dr.kick), snare: cleanSteps(dr.snare), hat: cleanSteps(dr.hat) };
  s.remixOf = String(s.remixOf || '').slice(0, 30);
  s.title = String(s.title || '').slice(0, 40);
  // The version from the last ride (compared after the next ride): clean it the same way, one level deep.
  if (s.lastRide && typeof s.lastRide === 'object' && !s.lastRide.lastRide) { const r = clampSong({ ...s.lastRide, lastRide: { lastRide: 1 } }); delete r.lastRide; delete r.title; delete r.remixOf; s.lastRide = r; } else delete s.lastRide;
  const max = s.bars * BEATS_PER_BAR;
  s.melody = (Array.isArray(s.melody) ? s.melody : [])
    .map(n => ({ start: Math.round(Number(n.start) * 2) / 2, dur: Math.round(Number(n.dur) * 2) / 2, midi: Number(n.midi) }))
    .filter(n => n.start >= 0 && n.start < max && n.dur >= 0.5 && SCALE_FULL.includes(n.midi))
    .map(n => ({ ...n, dur: Math.min(n.dur, max - n.start) }));
  sortMelody(s);
  // drop overlaps
  const out = [];
  for (const n of s.melody) { const prev = out.at(-1); if (prev && prev.start + prev.dur > n.start) prev.dur = n.start - prev.start; if (!prev || prev.dur > 0) out.push(n); }
  s.melody = out.filter(n => n.dur > 0);
  return fitLayers(s);
}

export const cloneSong = s => JSON.parse(JSON.stringify(s));

// Songs saved before the voices were reworked used long/broken/short for a chord-based bass and harmony.
const OLD_BASS = { long: 'roots', broken: 'fifths', short: 'roots' }, OLD_HARM = { long: 'beat', broken: 'arpeggio', short: 'beat' };
export function migrateVoices(v = {}) {
  const ok = (voice, style) => (VOICES[voice].styles[style] ? style : '');
  const old = !('chords' in v) && ['long', 'broken', 'short'].includes(v.harmony);
  return {
    bass: ok('bass', OLD_BASS[v.bass] || v.bass),
    chords: old ? OLD_HARM[v.harmony] : ok('chords', v.chords),
    harmony: old ? '' : ok('harmony', v.harmony),
  };
}

// Every C major note from C2 to C8, for moving a melody note by scale steps.
const MAJOR = []; for (let m = 36; m <= 108; m++) if ([0, 2, 4, 5, 7, 9, 11].includes(m % 12)) MAJOR.push(m);
const scaleStep = (m, k) => { const i = MAJOR.indexOf(m); return i < 0 ? m : MAJOR[Math.max(0, Math.min(MAJOR.length - 1, i + k))]; };

// Voices station. Bass and accompaniment are made from each bar's chord (a bar without one is a rest);
// the harmony line follows the melody. A note may carry `chord` (several notes struck together);
// its `midi` is then the middle note, which is what the track follows.
export function voiceNotes(song, voice) {
  const style = song.voices?.[voice]; if (!style) return [];
  if (voice === 'harmony') {
    return song.melody.map(n => ({ ...n, midi: style === 'octave' ? n.midi - 12 : scaleStep(n.midi, style === 'above' ? 2 : -2) }));
  }
  const out = [], chords = song.chords || [];
  chords.forEach((id, bar) => {
    const ch = CHORDS[id]; if (!ch) return;
    const b0 = bar * BEATS_PER_BAR, [r, t, f] = ch.notes;
    if (voice === 'bass') {
      const root = r - 12, fifth = f - 12;
      if (style === 'roots') out.push({ start: b0, dur: 4, midi: root });
      if (style === 'fifths') [root, fifth, root, fifth].forEach((m, k) => out.push({ start: b0 + k, dur: 1, midi: m }));
      if (style === 'walking') {
        const next = CHORDS[chords[bar + 1]], nr = next ? next.notes[0] - 12 : root;
        const approach = nr === root ? fifth : nr > root ? nr - 1 : nr + 1; // a half step before the next chord's root
        [root, t - 12, fifth, approach].forEach((m, k) => out.push({ start: b0 + k, dur: 1, midi: m }));
      }
    } else {
      const notes = [r, t, f];
      if (style === 'arpeggio') [r, t, f, r + 12, f, t, r, t].forEach((m, k) => out.push({ start: b0 + k / 2, dur: 0.5, midi: m }));
      if (style === 'beat') for (let k = 0; k < 4; k++) out.push({ start: b0 + k, dur: 0.5, midi: t, chord: notes });
      if (style === 'offbeat') for (let k = 0; k < 4; k++) out.push({ start: b0 + k + 0.5, dur: 0.5, midi: t, chord: notes });
    }
  });
  return out;
}

// Compact text form for share links: everything needed to rebuild the ride.
export function encodeSong(song, author) {
  const data = {
    t: song.title, b: song.bars, p: song.bpm, i: song.instrument, e: song.env,
    m: song.melody.map(n => [n.start * 2, n.dur * 2, n.midi]), a: author || null,
    d: song.dyn.join(''), k: song.claps, c: song.chords.join('.'),
    vb: song.voices?.bass || '', vc: song.voices?.chords || '', vm: song.voices?.harmony || '', bs: song.beatSound === 'drums' ? 'd' : '', r: song.remixOf || '',
    dm: song.drumMode === 'custom' ? [song.drums.kick, song.drums.snare, song.drums.hat].map(a => a.join('')).join('.') : '',
  };
  return toBase64Url(JSON.stringify(data));
}
export function decodeSong(text) {
  const d = JSON.parse(fromBase64Url(text));
  const song = clampSong({ title: d.t, bars: d.b, bpm: d.p, instrument: d.i, env: d.e, melody: (d.m || []).map(([s, l, m]) => ({ start: s / 2, dur: l / 2, midi: m })),
    dyn: d.d ? String(d.d).split('').map(Number) : undefined, claps: d.k || [], chords: d.c ? String(d.c).split('.') : undefined,
    voices: 'vh' in d ? { bass: d.vb || '', harmony: d.vh || '' } : { bass: d.vb || '', chords: d.vc || '', harmony: d.vm || '' }, beatSound: d.bs === 'd' ? 'drums' : 'clap', remixOf: d.r || '',
    drumMode: d.dm ? 'custom' : 'auto', drums: d.dm ? (([k, s, h]) => ({ kick: [...(k || '')].map(Number), snare: [...(s || '')].map(Number), hat: [...(h || '')].map(Number) }))(String(d.dm).split('.')) : undefined });
  return { song, author: d.a || null };
}

export function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64Url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
