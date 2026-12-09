// Tuneland — shared constants.
// Every visual on the coaster is derived from music data using these rules.

export const GAME_NAME = 'Tuneland';

// Space rules (the core mapping): forward = time, up = pitch.
export const BEAT_LEN = 2;          // world units per beat, fixed for every tempo
export const SEMITONE_H = 0.42;     // world units per semitone of pitch
export const BASE_PITCH = 60;       // C4 sits at TRACK_BASE height
export const TRACK_BASE = 3;        // height of C4 above the ground
export const BEATS_PER_BAR = 4;     // 4/4 only

// Pitches available in the first round: C D E G A pentatonic, two octaves + top C.
export const SCALE = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84];
// After the first ride the grid opens up to all seven note names (adds F and B).
export const SCALE_FULL = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function noteName(midi) { return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1); }

// One fixed colour per pitch class, plus a symbol so colour is never the only cue (WCAG 1.4.1).
export const PITCH_STYLE = {
  0: { color: '#E4505D', symbol: '■', word: 'square' },   // C
  2: { color: '#F08A2C', symbol: '●', word: 'dot' },      // D
  4: { color: '#E8B923', symbol: '▲', word: 'triangle' }, // E
  7: { color: '#2FA37A', symbol: '✚', word: 'cross' },    // G
  9: { color: '#4B78DB', symbol: '◆', word: 'diamond' },  // A
  5: { color: '#9B6BD6', symbol: '✱', word: 'star' },     // F (chords only)
  11: { color: '#7D8799', symbol: '▼', word: 'down triangle' }, // B (chords only)
};
export function pitchStyle(midi) { return PITCH_STYLE[midi % 12] || { color: '#999999', symbol: '○', word: 'ring' }; }

export const TEMPO = { min: 60, max: 160, default: 96 };

// The common note values of 4/4 music, shortest first. The grid works in half beats, so the eighth note is the shortest.
export const LENGTHS = [
  { beats: 0.5, name: 'Eighth', detail: '½ beat' },
  { beats: 1, name: 'Quarter', detail: '1 beat' },
  { beats: 1.5, name: 'Dotted quarter', detail: '1½ beats' },
  { beats: 2, name: 'Half', detail: '2 beats' },
  { beats: 3, name: 'Dotted half', detail: '3 beats' },
  { beats: 4, name: 'Whole', detail: '4 beats' },
];

// Loud & Soft: one level per bar.
export const DYNAMICS = [
  null,
  { id: 1, name: 'Soft', mark: 'p', gain: 0.38 },
  { id: 2, name: 'Medium', mark: 'mf', gain: 0.7 },
  { id: 3, name: 'Loud', mark: 'f', gain: 1 },
];

// Chords: the six most common chords in C major. Notes sit below the melody.
export const CHORDS = {
  C: { name: 'C major', notes: [48, 52, 55], mood: 'bright' },
  Dm: { name: 'D minor', notes: [50, 53, 57], mood: 'gentle' },
  Em: { name: 'E minor', notes: [52, 55, 59], mood: 'gentle' },
  F: { name: 'F major', notes: [53, 57, 60], mood: 'bright' },
  G: { name: 'G major', notes: [55, 59, 62], mood: 'bright' },
  Am: { name: 'A minor', notes: [57, 60, 64], mood: 'gentle' },
};
export const CHORD_IDS = Object.keys(CHORDS);

// Melody instruments (Timbre station). Each one gives the melody track its own material and shape.
// `unlock` names the badge that opens it. Samples: VSCO-2-CE (CC0), see audio/CREDITS.txt.
export const INSTRUMENTS = {
  piano: { label: 'Piano', samples: [53, 57, 61, 65, 69, 73, 77, 81, 85, 89], dir: 'piano', release: 0.25, track: 'Wooden blocks', melody: true },
  xylophone: { label: 'Xylophone', samples: [55, 60, 67, 72, 79, 84], dir: 'xylophone', release: 0.12, track: 'Separate wooden keys', melody: true },
  harp: { label: 'Harp', samples: [45, 48, 52, 55, 59, 62, 65, 69, 72, 76, 79, 83, 86, 89, 93, 95, 98], dir: 'harp', release: 0.6, track: 'A gold rail between two rows of strings', melody: true, unlock: 'second-song' },
  flute: { label: 'Flute', samples: [60, 64, 69, 72, 76, 81, 84, 88, 93, 96], dir: 'flute', release: 0.15, track: 'Silver hoops, like air through a pipe', melody: true, unlock: 'full-scale' },
  bass: { label: 'Double bass', samples: [28, 30, 31, 34, 36, 38, 40, 42, 44, 45, 49, 52, 56, 59], dir: 'bass', release: 0.2 },
};
export const MELODY_INSTRUMENTS = Object.keys(INSTRUMENTS).filter(k => INSTRUMENTS[k].melody);

// Voices station: the usual parts of an arrangement besides the melody.
// Bass and accompaniment are made from the chords; the harmony line follows the melody.
// Each voice has its own ways of playing (styles). instrument null = the melody's own instrument.
export const VOICES = {
  bass: { label: 'Bass', instrument: 'bass', color: '#7A5232', side: 'low on your left',
    detail: 'The lowest part, on double bass. It plays the root of each chord, the note the chord is named after.',
    styles: {
      roots: { label: 'Roots', detail: 'the root, held for the whole bar' },
      fifths: { label: 'Root and fifth', detail: 'root on beats 1 and 3, the fifth on 2 and 4' },
      walking: { label: 'Walking', detail: 'a note on every beat, stepping toward the next chord' },
    } },
  chords: { label: 'Accompaniment', instrument: 'harp', color: '#E36FA8', side: 'on your far left, above the bass',
    detail: 'Your chords played in a rhythm on harp, instead of held. It takes over from the held chords.',
    styles: {
      arpeggio: { label: 'Arpeggio', detail: 'the chord notes one at a time, up and down, every half beat' },
      beat: { label: 'On the beat', detail: 'the whole chord, short, on every beat' },
      offbeat: { label: 'Off the beat', detail: 'the whole chord between the beats, like ska or reggae' },
    } },
  harmony: { label: 'Harmony', instrument: null, color: '#1E9AAE', side: 'right beside your melody',
    detail: 'A second tune that follows your melody a few notes away, on the same instrument.',
    styles: {
      below: { label: 'A third below', detail: 'two scale notes under each melody note' },
      above: { label: 'A third above', detail: 'two scale notes over each melody note' },
      octave: { label: 'An octave below', detail: 'the same tune, eight notes lower' },
    } },
};
export const VOICE_IDS = Object.keys(VOICES);

export const ENVIRONMENTS = {
  meadow: { label: 'Meadow', available: true },
  water: { label: 'On the water', available: true },
  stars: { label: 'Starry night', available: true, unlock: 'night-owl' },
};

// Palette (editable from the admin page later).
export const PALETTE = {
  // Soft low-poly look: clear blue sky fading to a warm horizon, green meadow, sandy paths.
  skyTop: 0x3f86e6, skyLow: 0x8cc6f5, haze: 0xffe2c4, sky: 0x6fb0f0, skyHorizon: 0xd8eefc,
  grass: 0x8fd16f, grassDark: 0x7fc767, soil: 0x8c7fc0,
  rail: 0x3d3a6b, plank: 0xd9a06a, sleeper: 0x4a4580, pillar: 0xf3f0ff, restStrip: 0xe2ddef,
  trunk: 0xb8714a, leaf: 0x3f9e7a, leafLight: 0x56b48a, stem: 0x2e8f7e, path: 0xf2dcaa, car: 0xffd23a,
};

// Accessibility: anything that flashes must stay at or below 3 flashes per second (WCAG 2.3.1).
export const MAX_FLASH_HZ = 3;

// Chords station: ready-made progressions that always sound good together. They repeat to fill the song.
export const PROGRESSIONS = [
  { id: 'pop', name: 'Pop', chords: ['C', 'G', 'Am', 'F'], note: 'the classic pop loop' },
  { id: 'fifties', name: '50s', chords: ['C', 'Am', 'F', 'G'], note: 'doo-wop and old ballads' },
  { id: 'minor-start', name: 'Moody', chords: ['Am', 'F', 'C', 'G'], note: 'starts gentle, ends bright' },
  { id: 'folk', name: 'Folk', chords: ['C', 'F', 'G', 'C'], note: 'simple and settled' },
  { id: 'jazz', name: 'Home again', chords: ['Dm', 'G', 'C', 'C'], note: 'a ii, V, I ending' },
  { id: 'rise', name: 'Rising', chords: ['C', 'Em', 'F', 'G'], note: 'steps upward' },
  { id: 'canon', name: 'Canon', chords: ['C', 'G', 'Am', 'Em', 'F', 'C', 'F', 'G'], note: 'eight bars, like Pachelbel' },
];
