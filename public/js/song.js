// Song data model: the only source of truth for the coaster.
import { SCALE, TEMPO, BEATS_PER_BAR } from './config.js';

export function emptySong() {
  return { v: 1, title: '', bars: 8, bpm: TEMPO.default, instrument: 'piano', env: 'meadow', melody: [] };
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

// Station 2: set a note's length. Longer notes trim the notes they run into; shorter ones leave a rest.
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

export function setBars(song, bars) {
  song.bars = bars;
  const max = totalBeats(song);
  song.melody = song.melody.filter(n => n.start < max).map(n => ({ ...n, dur: Math.min(n.dur, max - n.start) }));
}

export function clampSong(raw) {
  const s = { ...emptySong(), ...(raw || {}) };
  s.bars = s.bars === 16 ? 16 : 8;
  s.bpm = Math.round(Math.min(TEMPO.max, Math.max(TEMPO.min, Number(s.bpm) || TEMPO.default)));
  s.instrument = ['piano', 'xylophone'].includes(s.instrument) ? s.instrument : 'piano';
  s.env = 'meadow';
  s.title = String(s.title || '').slice(0, 40);
  const max = s.bars * BEATS_PER_BAR;
  s.melody = (Array.isArray(s.melody) ? s.melody : [])
    .map(n => ({ start: Math.round(Number(n.start) * 2) / 2, dur: Math.round(Number(n.dur) * 2) / 2, midi: Number(n.midi) }))
    .filter(n => n.start >= 0 && n.start < max && n.dur >= 0.5 && SCALE.includes(n.midi))
    .map(n => ({ ...n, dur: Math.min(n.dur, max - n.start) }));
  sortMelody(s);
  // drop overlaps
  const out = [];
  for (const n of s.melody) { const prev = out.at(-1); if (prev && prev.start + prev.dur > n.start) prev.dur = n.start - prev.start; if (!prev || prev.dur > 0) out.push(n); }
  s.melody = out.filter(n => n.dur > 0);
  return s;
}

export const cloneSong = s => JSON.parse(JSON.stringify(s));

// Compact text form for share links: everything needed to rebuild the ride.
export function encodeSong(song, author) {
  const data = {
    t: song.title, b: song.bars, p: song.bpm, i: song.instrument, e: song.env,
    m: song.melody.map(n => [n.start * 2, n.dur * 2, n.midi]), a: author || null,
  };
  return toBase64Url(JSON.stringify(data));
}
export function decodeSong(text) {
  const d = JSON.parse(fromBase64Url(text));
  const song = clampSong({ title: d.t, bars: d.b, bpm: d.p, instrument: d.i, env: d.e, melody: (d.m || []).map(([s, l, m]) => ({ start: s / 2, dur: l / 2, midi: m })) });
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
