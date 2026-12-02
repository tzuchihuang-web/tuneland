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

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function noteName(midi) { return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1); }

// One fixed colour per pitch class, plus a symbol so colour is never the only cue (WCAG 1.4.1).
export const PITCH_STYLE = {
  0: { color: '#E4505D', symbol: '■', word: 'square' },   // C
  2: { color: '#F08A2C', symbol: '●', word: 'dot' },      // D
  4: { color: '#E8B923', symbol: '▲', word: 'triangle' }, // E
  7: { color: '#2FA37A', symbol: '✚', word: 'cross' },    // G
  9: { color: '#4B78DB', symbol: '◆', word: 'diamond' },  // A
};
export function pitchStyle(midi) { return PITCH_STYLE[midi % 12] || { color: '#999999', symbol: '○', word: 'ring' }; }

export const TEMPO = { min: 60, max: 160, default: 96 };

export const LENGTHS = [
  { beats: 0.5, name: 'Short', detail: 'half a beat' },
  { beats: 1, name: 'Beat', detail: 'one beat' },
  { beats: 2, name: 'Long', detail: 'two beats' },
  { beats: 4, name: 'Very long', detail: 'four beats' },
];

export const INSTRUMENTS = {
  piano: { label: 'Piano', samples: [53, 57, 61, 65, 69, 73, 77, 81, 85, 89], dir: 'piano', release: 0.25 },
  xylophone: { label: 'Xylophone', samples: [55, 60, 67, 72, 79, 84], dir: 'xylophone', release: 0.12 },
};

export const ENVIRONMENTS = {
  meadow: { label: 'Meadow', available: true },
  water: { label: 'On the water', available: false },
  stars: { label: 'Starry night', available: false },
};

// Palette (editable from the admin page later).
export const PALETTE = {
  sky: 0x7ea5fb, skyHorizon: 0xe3ebff, grass: 0x7cc46a, grassDark: 0x5fae55, soil: 0xb98a5e,
  rail: 0x5b4636, plank: 0xc98d55, sleeper: 0x8a5a3a, pillar: 0xe9e2d0, restStrip: 0xb9b2a4,
  trunk: 0x8a5a3a, leaf: 0x4fae5a, leafLight: 0x77c766, path: 0xe9d8b4, car: 0xffc845,
};

// Accessibility: anything that flashes must stay at or below 3 flashes per second (WCAG 2.3.1).
export const MAX_FLASH_HZ = 3;
